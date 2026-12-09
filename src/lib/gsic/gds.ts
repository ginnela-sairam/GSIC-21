/**
 * ============================================================================
 *  GSIC-21 · GDS — a pure TypeScript GDSII writer + reader (Iteration 14)
 * ============================================================================
 *  STREAM FORMAT, the real one: big-endian records
 *    [u16 length (incl. header)][u16 record type][data...]
 *  Dates are FIXED (the GSIC epoch) so the same layout → byte-identical
 *  file, forever. Determinism is sacred.
 *
 *  Layer table (the "GSIC educational 50nm-ish PDK", frozen):
 *    1/0 NWELL   2/0 OD   3/0 POLY   4/0 CONT   5/0 MET1
 *    6/0 VIA1    7/0 MET2  8/0 LABEL(text)  200/0 OUTLINE
 *
 *  Units: DBU = 1 nm; user unit = 1 µm.
 * ============================================================================
 */

export const GDS_LAYERS = {
  NWELL: 1,
  OD: 2,
  POLY: 3,
  CONT: 4,
  MET1: 5,
  VIA1: 6,
  MET2: 7,
  LABEL: 8,
  OUTLINE: 200,
} as const;

/** A rectangle, DBU integer coordinates. */
export interface Rect {
  layer: number;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface GdsText {
  layer: number;
  x: number;
  y: number;
  text: number; // texttype
  s: string;
}

export interface GdsSref {
  sname: string;
  x: number;
  y: number;
  /** STRANS bit15: reflect about X axis (y -> -y before translate). */
  reflectX?: boolean;
}

export interface GdsCell {
  name: string;
  rects: Rect[];
  srefs: GdsSref[];
  texts: GdsText[];
}

export interface GdsLayout {
  libName: string;
  cells: GdsCell[];
}

/* ------------------------------- writer ---------------------------------- */

const REC = {
  HEADER: 0x0002, BGNLIB: 0x0102, LIBNAME: 0x0206, UNITS: 0x0305, ENDLIB: 0x0400,
  BGNSTR: 0x0502, ENDSTR: 0x0700, BOUNDARY: 0x0800, SREF: 0x0a00, TEXT: 0x0c00,
  LAYER: 0x0d02, DATATYPE: 0x0e02, XY: 0x1003, ENDEL: 0x1100, SNAME: 0x1206,
  STRNAME: 0x0606, TEXTTYPE: 0x1602, STRING: 0x1906, STRANS: 0x1a01,
} as const;

class Buf {
  private b: Buffer;
  private n = 0;
  constructor(cap = 1 << 20) { this.b = Buffer.alloc(cap); }
  private ensure(k: number) {
    if (this.n + k <= this.b.length) return;
    let cap = this.b.length;
    while (cap < this.n + k) cap *= 2;
    const nb = Buffer.alloc(cap);
    this.b.copy(nb, 0, 0, this.n);
    this.b = nb;
  }
  u8(v: number) { this.ensure(1); this.b.writeUInt8(v & 0xff, this.n); this.n += 1; }
  u16(v: number) { this.ensure(2); this.b.writeUInt16BE(v & 0xffff, this.n); this.n += 2; }
  i32(v: number) { this.ensure(4); this.b.writeInt32BE(v | 0, this.n); this.n += 4; }
  f64(v: number) { this.ensure(8); this.b.writeDoubleBE(v, this.n); this.n += 8; }
  /** GDSII 8-byte real: sign + 7-bit base-16 excess-64 exponent + 56-bit mantissa. */
  gdsReal(v: number) {
    this.ensure(8);
    const b = this.b;
    const off = this.n;
    if (v === 0) { for (let i = 0; i < 8; i++) b.writeUInt8(0, off + i); this.n += 8; return; }
    const sign = v < 0 ? 0x80 : 0x00;
    const av = Math.abs(v);
    // value = 0.m × 16^E, with 1/16 <= 0.m < 1
    let e = Math.floor(Math.log(av) / Math.log(16)) + 1;
    let m = av / Math.pow(16, e); // [1/16, 1)
    if (m >= 1) { m /= 16; e += 1; }
    if (m < 1 / 16) { m *= 16; e -= 1; }
    // 56-bit mantissa: m × 2^56, rounded
    let frac = Math.round(m * 72057594037927936); // 2^56
    if (frac >= 72057594037927936) { frac = 36028797018963968; e += 1; } // 2^55 renormalize
    const exp = e + 64;
    if (exp < 0 || exp > 127) throw new Error(`gdsReal out of range: ${v}`);
    b.writeUInt8(sign | exp, off);
    for (let i = 6; i >= 0; i--) {
      b.writeUInt8(frac & 0xff, off + 1 + i);
      frac = Math.floor(frac / 256);
    }
    this.n += 8;
  }
  ascii(s: string) {
    const bytes = Buffer.from(s, "ascii");
    this.ensure(bytes.length + (bytes.length & 1));
    bytes.copy(this.b, this.n);
    this.n += bytes.length;
    if (bytes.length & 1) { this.b.writeUInt8(0, this.n); this.n += 1; } // pad to even
  }
  bytes(v: Uint8Array) { this.ensure(v.length); Buffer.from(v).copy(this.b, this.n); this.n += v.length; }
  done(): Buffer { return this.b.subarray(0, this.n); }
}

function rec(b: Buf, type: number, data: (bb: Buf) => void) {
  const d = new Buf(256);
  data(d);
  const body = d.done();
  b.u16(body.length + 4);
  b.u16(type);
  b.bytes(body);
}

/** The fixed GSIC epoch — 2026-11-27 00:00:00 (deterministic output). */
const EPOCH = [2026, 11, 27, 0, 0, 0, 0, 0, 0, 0, 0, 0];

function rectPoints(r: Rect): [number, number][] {
  return [
    [r.x, r.y],
    [r.x + r.w, r.y],
    [r.x + r.w, r.y + r.h],
    [r.x, r.y + r.h],
    [r.x, r.y],
  ];
}

export function writeGds(layout: GdsLayout): Buffer {
  const b = new Buf(1 << 22);
  rec(b, REC.HEADER, (d) => d.u16(600)); // GDSII release 6.0
  rec(b, REC.BGNLIB, (d) => EPOCH.forEach((v) => d.u16(v)));
  rec(b, REC.LIBNAME, (d) => d.ascii(layout.libName));
  rec(b, REC.UNITS, (d) => { d.gdsReal(0.001); d.gdsReal(1e-9); }); // user unit (mm-grid: 0.001m? no: 1µm in DBU terms) — see docs
  for (const cell of layout.cells) {
    rec(b, REC.BGNSTR, (d) => EPOCH.forEach((v) => d.u16(v)));
    rec(b, REC.STRNAME, (d) => d.ascii(cell.name));
    for (const s of cell.srefs) {
      rec(b, REC.SREF, () => {});
      if (s.reflectX) rec(b, REC.STRANS, (d) => { d.u8(0x80); d.u8(0x00); });
      rec(b, REC.SNAME, (d) => d.ascii(s.sname));
      rec(b, REC.XY, (d) => { d.i32(s.x); d.i32(s.y); });
      rec(b, REC.ENDEL, () => {});
    }
    for (const r of cell.rects) {
      rec(b, REC.BOUNDARY, () => {});
      rec(b, REC.LAYER, (d) => d.u16(r.layer));
      rec(b, REC.DATATYPE, (d) => d.u16(0));
      const pts = rectPoints(r);
      rec(b, REC.XY, (d) => { for (const [x, y] of pts) { d.i32(x); d.i32(y); } });
      rec(b, REC.ENDEL, () => {});
    }
    for (const t of cell.texts) {
      rec(b, REC.TEXT, () => {});
      rec(b, REC.LAYER, (d) => d.u16(t.layer));
      rec(b, REC.TEXTTYPE, (d) => d.u16(t.text));
      rec(b, REC.XY, (d) => { d.i32(t.x); d.i32(t.y); });
      rec(b, REC.STRING, (d) => d.ascii(t.s));
      rec(b, REC.ENDEL, () => {});
    }
    rec(b, REC.ENDSTR, () => {});
  }
  rec(b, REC.ENDLIB, () => {});
  return b.done();
}

/* ------------------------------- reader ---------------------------------- */

export interface ParsedGds {
  libName: string;
  cells: { name: string; boundaries: { layer: number; points: number }[]; srefs: { sname: string; reflectX: boolean }[]; texts: string[] }[];
  units: [number, number] | null;
  bytes: number;
}

/** Decode an 8-byte GDSII REAL8 (IBM System/360 excess-64 base-16 float). */
export function readGdsReal(buf: Uint8Array, offset = 0): number {
  let mant = 0n;
  for (let k = 1; k < 8; k++) {
    mant = (mant << 8n) | BigInt(buf[offset + k] ?? 0);
  }
  if (mant === 0n) return 0;
  const b0 = buf[offset] ?? 0;
  const sign = (b0 & 0x80) !== 0 ? -1 : 1;
  const exp16 = (b0 & 0x7f) - 64;
  const frac = Number(mant) / Math.pow(2, 56);
  return sign * frac * Math.pow(16, exp16);
}

/** Minimal GDSII stream reader — enough to round-trip validate our own output
 *  and to be checked against KLayout's independent parse. */
export function parseGds(buf: Buffer): ParsedGds {
  let i = 0;
  const cells: ParsedGds["cells"] = [];
  let libName = "";
  let units: [number, number] | null = null;
  let cur: ParsedGds["cells"][number] | null = null;
  let curBoundary: { layer: number; points: number } | null = null;
  let curTextLayer = 0;
  let curTextX = 0;
  let curTextY = 0;
  let curSref: ParsedGds["cells"][number]["srefs"][number] | null = null;
  while (i + 4 <= buf.length) {
    const len = buf.readUInt16BE(i);
    const type = buf.readUInt16BE(i + 2);
    if (len < 4 || i + len > buf.length) throw new Error(`bad record at ${i}`);
    const data = buf.subarray(i + 4, i + len);
    const str = () => data.toString("ascii").replace(/\0+$/, "");
    switch (type) {
      case REC.LIBNAME: libName = str(); break;
      case REC.UNITS: units = [readGdsReal(data, 0), readGdsReal(data, 8)]; break;
      case REC.BGNSTR: cur = { name: "", boundaries: [], srefs: [], texts: [] }; break;
      case REC.STRNAME: if (cur) cur.name = str(); break;
      case REC.ENDSTR: if (cur) cells.push(cur); cur = null; break;
      case REC.BOUNDARY: curBoundary = { layer: 0, points: 0 }; break;
      case REC.LAYER: if (curBoundary) curBoundary.layer = data.readInt16BE(0); else if (curTextLayer === 0 && cur && !curBoundary) curTextLayer = 0; break;
      case REC.XY: if (curBoundary) curBoundary.points = (len - 4) / 8; break;
      case REC.ENDEL:
        if (curBoundary && cur) cur.boundaries.push(curBoundary);
        if (curSref && cur) cur.srefs.push(curSref);
        curBoundary = null;
        curSref = null;
        break;
      case REC.SREF: curSref = { sname: "", reflectX: false }; break;
      case REC.SNAME: if (curSref) curSref.sname = str(); else if (cur) cur.name = str(); break;
      case REC.STRANS: if (curSref) curSref.reflectX = (data[0] & 0x80) !== 0; break;
      case REC.TEXT: curTextLayer = 0; break;
      case REC.TEXTTYPE: curTextLayer = data.readInt16BE(0); break;
      case REC.STRING: if (cur) { cur.texts.push(`${curTextLayer}:${str()}@${curTextX},${curTextY}`); } break;
      default: break;
    }
    i += len;
  }
  return { libName, cells, units, bytes: buf.length };
}

/** Count total SREF placements in the whole hierarchy (top-level srefs only
 *  count each cell once — full expansion is the caller's job with the lib map). */
export function gdsStats(p: ParsedGds): {
  cells: number; boundaries: number; srefs: number; texts: number; layers: number[];
} {
  const layers = new Set<number>();
  let boundaries = 0, srefs = 0, texts = 0;
  for (const c of p.cells) {
    boundaries += c.boundaries.length;
    srefs += c.srefs.length;
    texts += c.texts.length;
    for (const b of c.boundaries) layers.add(b.layer);
  }
  return { cells: p.cells.length, boundaries, srefs, texts, layers: [...layers].sort((a, b) => a - b) };
}
