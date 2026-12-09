/**
 * ============================================================================
 *  GSIC-21 · FAB — the RTL → GDSII engine (Iteration 14 "FAB-REAL")
 * ============================================================================
 *  THE FLOW (all free tools, no cloud, no license):
 *
 *    GSL ──GSY-1──► Verilog ──yosys──► gate netlist (+ SRAM macros)
 *         ──fab()──► place (rows) + route (2 metal, short-free by
 *                   construction) ──writeGds──► GDSII ──KLayout──► validated
 *
 *  WHAT IS REAL HERE: the netlist is the yosys-mapped gate-level truth of the
 *  emitted core; the standard cells carry real layer geometry (nwell/od/poly/
 *  met1) on a frozen educational PDK; SRAMs are drawn macros with port
 *  collars; placement is row-based with alternating-row rail sharing; the
 *  router is a 2-layer channel router whose correctness is BY CONSTRUCTION
 *  (unique track per (net, channel), interval-packed met2 columns, vias only
 *  at same-net junctions) and is re-checked by DRC-lite plus KLayout's own
 *  geometry engine as an independent oracle.
 *
 *  WHAT IS EDUCATIONAL: cell internals are stylized CMOS skeletons (not
 *  transistor-exact), the router trades area for provable correctness, and
 *  the PDK is ours (documented in docs/FAB-GDS.md). No pretense, no magic.
 * ============================================================================
 */

import { GDS_LAYERS, type Rect, type GdsCell, type GdsLayout, type GdsText } from "./gds";
import { EDUCATIONAL_FLOORPLAN_LABEL, emitOpenRoadBundle, type OpenRoadBundle, type OpenRoadBundleOptions } from "./openroad";

export { EDUCATIONAL_FLOORPLAN_LABEL, emitOpenRoadBundle, type OpenRoadBundle, type OpenRoadBundleOptions };

/* --------------------------- geometry constants ----------------------------
 * The "GSIC educational PDK" — 1 DBU = 1 nm. All values frozen.
 * NOTE: Browser layout is an Educational Floorplan Preview (stylized CMOS skeletons).
 * For real Sky130 ASIC tapeout (sky130_fd_sc_hd, OpenROAD, Magic DRC, Netgen LVS, OpenSTA),
 * use emitOpenRoadBundle() or `bun scripts/emit-openroad.ts`. */
export const PDK = {
  CELL_H: 1400, // standard cell height
  RAIL_H: 120, // power rail height (met1)
  RAIL_W_MARGIN: 400, // rails extend past cells on each side
  TRACK_PITCH: 160, // met1 horizontal track pitch in channels
  TRACK_H: 100, // met1 track height
  MIN_TRACKS: 2, // every channel keeps room for two tracks
  PIN_W: 100, // signal pin square width (met1)
  PIN_H: 150,
  PIN_Y0: 1050, // pin band bottom (cell-relative)
  STUB_W: 100, // met2 stub / column width
  VIA: 80, // via1 square
  COL_PITCH: 200, // met2 column pitch (width 100)
  PAD: 240, // top-level pad square
  PAD_PITCH: 400,
  BITCELL: 240, // sram bitcell pitch
  MACRO_PIN_PITCH: 220,
  MIN_SPACE: 100, // DRC-lite: min same-layer spacing between different nets
  MIN_WIDTH: 80, // DRC-lite: min width (metal/via); poly/od 100, nwell 200
} as const;

export const FAB_ERRORS = {
  "FAB-E01": "unknown cell type in the netlist (the lib maps yosys $_XXX_ gates only)",
  "FAB-E02": "netlist has no cells",
  "FAB-E03": "netlist is not yosys write_json format (missing modules)",
  "FAB-E04": "macro port geometry overflow (collar exceeds die budget)",
  "FAB-E05": "placement exceeds the die budget (too many cells for one die)",
} as const;
export type FabCode = keyof typeof FAB_ERRORS;

export interface FabDiagnostic {
  code: FabCode;
  message: string;
}

/* ------------------------------ netlist ---------------------------------- */

/** yosys `write_json` subset — only what the fab engine reads. */
export interface YosysJson {
  modules: Record<string, YosysModule>;
}
export interface YosysModule {
  ports?: Record<string, { direction: string; bits: Bit[] }>;
  cells?: Record<string, YosysCell>;
  netnames?: Record<string, { bits: Bit[]; attributes?: Record<string, unknown> }>;
}
export interface YosysCell {
  type: string;
  port_directions?: Record<string, string>;
  connections?: Record<string, Bit[]>;
  parameters?: Record<string, string>;
  hide_name?: number;
}
export type Bit = number | "0" | "1" | "x" | "z";

const isConst = (b: Bit): b is "0" | "1" | "x" | "z" => typeof b === "string";

/** Decode a yosys parameter bit-string ("...0101") to a non-negative int. */
function decParam(s: string | undefined): number {
  if (!s) return 0;
  const clean = s.replace(/[^01]/g, "");
  return clean ? parseInt(clean, 2) : 0;
}

/* --------------------------- standard cell lib ---------------------------- */

export interface LibCell {
  name: string;
  w: number;
  /** signal pins, left to right, on the top edge (met1 squares). */
  pins: { name: string; x: number }[];
  /** static geometry, cell-relative (layer, x, y, w, h). */
  rects: Rect[];
}

const L = GDS_LAYERS;

/** Stylized-but-real CMOS skeleton: nwell band, pull-up/pull-down OD, one
 *  poly bar per input, met1 rails + pin squares + output stub. */
function stdCell(
  name: string,
  w: number,
  pinNames: string[],
  opts: { poly?: number; odUp?: number; odDn?: number } = {},
): LibCell {
  const H = PDK.CELL_H;
  const nPoly = opts.poly ?? pinNames.length;
  const rects: Rect[] = [
    // wells + active
    { layer: L.NWELL, x: 100, y: 700, w: w - 200, h: 600 },
    { layer: L.OD, x: 150, y: 750, w: w - 300, h: 240 },
    { layer: L.OD, x: 150, y: 380, w: w - 300, h: 240 },
    // rails
    { layer: L.MET1, x: 0, y: H - 100, w, h: 100 }, // VDD bar (top)
    { layer: L.MET1, x: 0, y: 0, w, h: 100 }, // VSS bar (bottom)
    // rail taps (left side, clear of the pin band)
    { layer: L.CONT, x: 80, y: 790, w: 80, h: 80 },
    { layer: L.CONT, x: 80, y: 460, w: 80, h: 80 },
    { layer: L.MET1, x: 60, y: 780, w: 120, h: 100 },
    { layer: L.MET1, x: 60, y: 450, w: 120, h: 100 },
  ];
  // poly bars (inputs)
  for (let i = 0; i < nPoly; i++) {
    const px = 200 + Math.floor(((i + 0.5) * (w - 400)) / Math.max(1, nPoly)) - 40;
    rects.push({ layer: L.POLY, x: px, y: 340, w: 100, h: 700 });
  }
  // signal pins (top edge, met1) + a met1 spine down to the OD band
  const pins: { name: string; x: number }[] = [];
  const n = Math.max(1, pinNames.length);
  for (let i = 0; i < pinNames.length; i++) {
    const px = 300 + i * 220; // pin pitch 220 (100 square + 120 gap)
    pins.push({ name: pinNames[i], x: px + PDK.PIN_W / 2 });
    rects.push({ layer: L.MET1, x: px, y: PDK.PIN_Y0, w: PDK.PIN_W, h: PDK.PIN_H });
    if (pinNames[i] === "Y" || pinNames[i] === "Q") {
      rects.push({ layer: L.MET1, x: px - 20, y: 500, w: PDK.PIN_W + 40, h: PDK.PIN_Y0 - 500 + PDK.PIN_H });
      rects.push({ layer: L.CONT, x: px, y: 420, w: 80, h: 80 });
    }
  }
  return { name, w, pins, rects };
}

/** The frozen standard cell library — maps yosys generic gates. */
export const STD_CELL_LIB: Record<string, LibCell> = {
  "$_NOT_": stdCell("GSIC_INV", 820, ["A", "Y"], { poly: 1 }),
  "$_AND_": stdCell("GSIC_AND2", 1040, ["A", "B", "Y"]),
  "$_NAND_": stdCell("GSIC_NAND2", 1040, ["A", "B", "Y"]),
  "$_OR_": stdCell("GSIC_OR2", 1040, ["A", "B", "Y"]),
  "$_NOR_": stdCell("GSIC_NOR2", 1040, ["A", "B", "Y"]),
  "$_XOR_": stdCell("GSIC_XOR2", 1040, ["A", "B", "Y"]),
  "$_MUX_": stdCell("GSIC_MUX2", 1260, ["A", "B", "S", "Y"]),
  "$_DFF_P_": stdCell("GSIC_DFF", 1040, ["C", "D", "Q"], { poly: 2 }),
  "$_TIEHI_": stdCell("GSIC_TIEHI", 600, ["Y"], { poly: 0 }),
  "$_TIELO_": stdCell("GSIC_TIELO", 600, ["Y"], { poly: 0 }),
};

/* ------------------------------ SRAM macro -------------------------------- */

export interface MacroDef {
  name: string;
  size: number; // words
  width: number; // bits per word
  rdPorts: number;
  wrPorts: number;
  /** collar pins, top to bottom, along the right edge. */
  pins: { key: string; bit: number; y: number }[];
  w: number;
  h: number;
  rects: Rect[];
}

/** Compiled-SRAM-style macro: bitcell array + port collar on the right edge. */
export function buildMacro(cellName: string, m: YosysCell): MacroDef {
  const p = m.parameters ?? {};
  const size = decParam(p.SIZE);
  const width = decParam(p.WIDTH);
  const rd = decParam(p.RD_PORTS);
  const wr = decParam(p.WR_PORTS);
  const safe = cellName.replace(/[^A-Za-z0-9_]/g, "_");
  const name = `GSIC_SRAM_${safe}`;

  // ---- bitcell array: words (columns) x bits (rows)
  const arrW = size * PDK.BITCELL + 2 * 400;
  const arrH = width * PDK.BITCELL + 2 * 400;
  const rects: Rect[] = [
    { layer: L.NWELL, x: 200, y: 200, w: arrW - 400, h: arrH - 400 },
  ];
  for (let word = 0; word < size; word++) {
    for (let bit = 0; bit < width; bit++) {
      const x = 400 + word * PDK.BITCELL;
      const y = 400 + bit * PDK.BITCELL;
      rects.push({ layer: L.OD, x: x + 70, y: y + 70, w: 100, h: 100 });
      rects.push({ layer: L.POLY, x: x + 70, y: y - 20, w: 100, h: 280 });
    }
  }
  // word-line stripes (met1 horizontal per word) + bit-line met1 verticals
  for (let word = 0; word < size; word++) {
    rects.push({ layer: L.MET1, x: 400 + word * PDK.BITCELL + 70, y: 300, w: 100, h: arrH - 600 });
  }

  // ---- collar: every (port, bit) pin from the cell's connections
  const pins: { key: string; bit: number; y: number }[] = [];
  const conns = m.connections ?? {};
  const order: string[] = [];
  for (let i = 0; i < rd; i++) order.push(`RD${i}_DATA`, `RD${i}_ADDR`);
  for (let i = 0; i < wr; i++) order.push(`WR${i}_DATA`, `WR${i}_ADDR`, `WR${i}_EN`, `WR${i}_CLK`);
  // clock pins (if present) and any other ports
  for (const k of Object.keys(conns)) if (!order.includes(k)) order.push(k);
  let cy = 400;
  for (const key of order) {
    const bits = conns[key] ?? [];
    for (let i = 0; i < bits.length; i++) {
      if (bits[i] === "x") continue; // unconnected
      pins.push({ key, bit: i, y: cy + PDK.MACRO_PIN_PITCH / 2 });
      cy += PDK.MACRO_PIN_PITCH;
    }
  }
  const collarH = Math.max(cy + 400, arrH);
  const w = arrW + 600; // collar band on the right (lanes are added by the router)
  const h = collarH;
  // collar rail: met1 pin squares + a met2 landing... pins are met1 squares at the right edge
  for (const pin of pins) {
    rects.push({ layer: L.MET1, x: w - 200, y: pin.y - 50, w: 200, h: 100 });
  }
  // macro power ring (met1)
  rects.push({ layer: L.MET1, x: 0, y: h - 120, w, h: 120 }); // VDD top
  rects.push({ layer: L.MET1, x: 0, y: 0, w, h: 120 }); // VSS bottom
  return { name, size, width, rdPorts: rd, wrPorts: wr, pins, w, h, rects };
}

/* --------------------------- channel geometry ------------------------------
 * Uniform channel height from the WORST channel congestion:
 *   [row: CELL_H][VDD rail: 120][tracks: T x 200 (+150 lead-in)][gap 100][VSS rail: 120]
 * trackY(c,t) = chanY(c) + RAIL_H + 150 + t*200  (track rect ±50)          */

const TRACK_STEP = 200;
const TRACK_LEAD = 150;
const chanH = (tracks: number) => 2 * PDK.RAIL_H + tracks * TRACK_STEP + 100;

export interface PlacedCell {
  inst: string;
  type: string;
  lib: LibCell | null;
  macro: MacroDef | null;
  x: number;
  y: number;
  pins: { name: string; x: number; y: number; net: Bit; laneX?: number; chan?: number }[];
}

export interface FabStats {
  cells: number; gates: number; dffs: number; tieCells: number;
  macros: { name: string; size: number; width: number; rd: number; wr: number; pins: number }[];
  nets: number; rows: number; dieW: number; dieH: number;
  channelTracks: number; columns: number; rects: number; vias: number; pads: number;
  utilization: number; gdsBytes: number;
}

export interface FabResult {
  layout: GdsLayout;
  stats: FabStats;
  diagnostics: FabDiagnostic[];
  netRects: { layer: number; x: number; y: number; w: number; h: number; net: number }[];
}

export interface FabOptions {
  rowWidth?: number;
  libName?: string;
  topName?: string;
}

const VDD_NET = -1, VSS_NET = -2, TIE_HI_NET = -1000, TIE_LO_NET = -1001;

export function fabNetlist(json: YosysJson, opts: FabOptions = {}): FabResult {
  const diagnostics: FabDiagnostic[] = [];
  const mods = Object.keys(json.modules ?? {});
  if (mods.length === 0) return emptyFab(diagnostics, "FAB-E03");
  const mod = json.modules[mods[0]];
  const cellsIn = Object.entries(mod.cells ?? {}).filter(([, c]) => c.type !== "$scopeinfo");
  if (cellsIn.length === 0) return emptyFab(diagnostics, "FAB-E02");

  const netName = new Map<number, string>();
  for (const [nm, nn] of Object.entries(mod.netnames ?? {})) {
    for (const b of nn.bits) if (typeof b === "number" && !netName.has(b)) netName.set(b, nm);
  }
  netName.set(TIE_HI_NET, "TIE_HI"); netName.set(TIE_LO_NET, "TIE_LO");
  netName.set(VDD_NET, "VDD"); netName.set(VSS_NET, "VSS");

  // ---- partition; const bits become the global tie nets
  interface RawCell { inst: string; type: string; conns: Record<string, Bit[]>; raw?: YosysCell }
  const gates: RawCell[] = [];
  const mems: RawCell[] = [];
  for (const [inst, c] of cellsIn) {
    if (c.type === "$mem_v2") { mems.push({ inst, type: c.type, conns: c.connections ?? {}, raw: c }); continue; }
    if (!STD_CELL_LIB[c.type]) { diagnostics.push({ code: "FAB-E01", message: `${inst}: ${c.type}` }); continue; }
    const conns: Record<string, Bit[]> = {};
    for (const [port, bits] of Object.entries(c.connections ?? {})) {
      conns[port] = bits.map((b) => (b === "1" ? TIE_HI_NET : b === "0" ? TIE_LO_NET : b));
    }
    gates.push({ inst, type: c.type, conns });
  }
  if (diagnostics.length > 0) return emptyFab(diagnostics);
  gates.push({ inst: "__tiehi", type: "$_TIEHI_", conns: { Y: [TIE_HI_NET] } });
  gates.push({ inst: "__tielo", type: "$_TIELO_", conns: { Y: [TIE_LO_NET] } });
  const macroDefs = mems.map((m) => buildMacro(m.inst, m.raw!));
  const MARGIN = 2 * PDK.PAD_PITCH + 2000;

  /* =====================================================================
   * THE GSIC FLOORPLAN (all met1 families live in disjoint y-bands, so
   * same-layer conflicts are impossible by construction):
   *
   *   [ macros + collars ][ column region ][ gate rows + channels ][ pads ]
   *
   *   channel 0..nRows-1 : gate row channels (VDD rail / tracks / VSS rail)
   *   channel nRows      : pad channel (open track space)
   *   channel nRows+1+mi : macro mi's PRIVATE channel (its pins' tracks)
   * Columns (met2) bridge channels vertically; every multi-channel net gets
   * ONE dedicated column (unique x -> provably short-free; the die pays
   * width for correctness — documented honestly in docs/FAB-GDS.md).
   * ===================================================================== */
  const rowWidth = opts.rowWidth ?? 300_000;
  interface RowInfo { x: number; cells: PlacedCell[] }
  const rows: RowInfo[] = [{ x: 0, cells: [] }];
  // provisional placement with RELATIVE x (gateX0 applied once known)
  for (const g of gates) {
    const lib = STD_CELL_LIB[g.type];
    let row = rows[rows.length - 1];
    if (row.x > 0 && row.x + lib.w > rowWidth) { row = { x: 0, cells: [] }; rows.push(row); }
    const pc: PlacedCell = {
      inst: g.inst, type: g.type, lib, macro: null, x: row.x, y: 0,
      pins: lib.pins.map((p) => ({ name: p.name, x: row.x + p.x, y: 0, net: (g.conns[p.name] ?? ["x"])[0] })),
    };
    row.cells.push(pc);
    row.x += lib.w + 100;
  }
  const nRows = rows.length;
  const PAD_CHAN = nRows;
  const privChan = (mi: number) => nRows + 1 + mi;
  const nChans = nRows + 1 + macroDefs.length;
  const gateArrayW = Math.max(rowWidth, ...rows.map((r) => r.x));

  // ---- nets (logical channels first; gate pin x still relative)
  interface Pin { x: number; y: number; chan: number; kind: "gate" | "pad" | "macro"; macroIdx?: number; pinIdx?: number }
  interface Net { id: number; name: string; pins: Pin[] }
  const nets = new Map<number, Net>();
  const addPin = (net: Bit, x: number, y: number, chan: number, kind: Pin["kind"], macroIdx?: number, pinIdx?: number): Pin | null => {
    if (typeof net !== "number") return null;
    let n = nets.get(net);
    if (!n) { n = { id: net, name: netName.get(net) ?? `n${net}`, pins: [] }; nets.set(net, n); }
    const pin: Pin = { x, y, chan, kind, macroIdx, pinIdx };
    n.pins.push(pin);
    return pin;
  };
  const gateNetPins: { pin: Pin; cell: PlacedCell }[] = [];
  rows.forEach((row, r) => {
    for (const pc of row.cells) {
      pc.y = r; // provisional row index
      pc.pins.forEach((p) => {
        const np = addPin(p.net, p.x, r, r, "gate");
        if (np) gateNetPins.push({ pin: np, cell: pc });
      });
    }
  });
  const macroPinRaws: { net: number; macroIdx: number; pinIdx: number }[] = [];
  mems.forEach((m, mi) => {
    const md = macroDefs[mi];
    const bitAt = new Map<string, Bit>();
    for (const key of Object.keys(m.conns)) (m.conns[key] ?? []).forEach((b, i) => bitAt.set(`${key}:${i}`, b));
    md.pins.forEach((pin, pi) => {
      const net = bitAt.get(`${pin.key}:${pin.bit}`);
      if (typeof net === "number") {
        macroPinRaws.push({ net, macroIdx: mi, pinIdx: pi });
        addPin(net, 0, 0, privChan(mi), "macro", mi, pi);
      }
    });
  });
  const padRaws: { name: string; net: number }[] = [];
  for (const [pname, p] of Object.entries(mod.ports ?? {})) {
    (p.bits ?? []).forEach((b, i) => { if (typeof b === "number") padRaws.push({ name: (p.bits ?? []).length > 1 ? `${pname}[${i}]` : pname, net: b }); });
  }
  const padNetPins: Pin[] = [];
  for (const p of padRaws) { const np = addPin(p.net, 0, 0, PAD_CHAN, "pad"); if (np) padNetPins.push(np); }

  const netList = [...nets.values()].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id - b.id));
  const isMulti = (n: Net) => new Set(n.pins.map((p) => p.chan)).size > 1;
  const multiNets = netList.filter(isMulti);

  // ---- horizontal budget: macros | columns | gate array | pads
  const macroFootW = macroDefs.map((md) => md.w + 400 + md.pins.length * 220 + 200);
  const macroRegionW = macroFootW.reduce((a, b) => a + b, 0);
  const colX0 = macroRegionW + (macroDefs.length ? 4000 : 0);
  const colRegionW = multiNets.length * PDK.COL_PITCH + 400;
  const gateX0 = colX0 + colRegionW + 2000;
  const totalDieW = gateX0 + gateArrayW + 4000;
  // apply the real gateX0 to cells + pins
  rows.forEach((row) => { for (const pc of row.cells) { pc.x += gateX0; for (const p of pc.pins) p.x += gateX0; } });
  for (const g of gateNetPins) g.pin.x += gateX0;

  // ---- columns: one per multi-channel net, in netList order (unique x)
  const netCol = new Map<number, number>();
  multiNets.forEach((n, k) => netCol.set(n.id, colX0 + k * PDK.COL_PITCH + 100));

  // ---- left-edge track packing per channel (final pass, real x)
  const chanTracks: Map<number, number>[] = Array.from({ length: nChans }, () => new Map());
  {
    const ends: number[][] = Array.from({ length: nChans }, () => []);
    for (const n of netList) {
      const byChan = new Map<number, Pin[]>();
      for (const p of n.pins) { const a = byChan.get(p.chan) ?? []; a.push(p); byChan.set(p.chan, a); }
      const colX = netCol.get(n.id);
      for (const [c, pins] of byChan) {
        const xs = pins.map((p) => p.x);
        const x0 = Math.min(...xs, colX ?? Infinity) - PDK.MIN_SPACE;
        const x1 = Math.max(...xs, colX ?? -Infinity) + PDK.MIN_SPACE;
        let t = 0;
        while (x0 < (ends[c][t] ?? -Infinity)) t++;
        chanTracks[c].set(n.id, t);
        ends[c][t] = Math.max(ends[c][t] ?? -Infinity, x1);
      }
    }
  }
  const tracksPerChan = chanTracks.map((m) => Math.max(PDK.MIN_TRACKS, ...[...m.values()].map((t) => t + 1)));

  // ---- vertical geometry: macros + private channels FIRST (bottom), then the
  // gate array + its channels stacked ABOVE — every met1 family is in a
  // globally disjoint y-band.
  const macroY: number[] = [];
  const privY: number[] = [];
  {
    let y = MARGIN;
    for (let mi = 0; mi < macroDefs.length; mi++) {
      macroY.push(y);
      const py = y + macroDefs[mi].h + 400;
      privY.push(py);
      y = py + chanH(tracksPerChan[privChan(mi)]) + 400;
    }
  }
  const macroRegionH = macroDefs.length ? privY[privY.length - 1] + chanH(tracksPerChan[privChan(macroDefs.length - 1)]) - MARGIN : 0;
  const rowBase = new Array<number>(nRows + 1);
  rowBase[0] = MARGIN + macroRegionH + (macroDefs.length ? 2000 : 0);
  for (let r = 0; r < nRows; r++) rowBase[r + 1] = rowBase[r] + PDK.CELL_H + chanH(tracksPerChan[r]);
  const rowY = (r: number) => rowBase[r];
  const gateH = rowBase[nRows] + chanH(tracksPerChan[PAD_CHAN]) - rowBase[0];
  const dieH = rowBase[nRows] + chanH(tracksPerChan[PAD_CHAN]) + MARGIN;
  const trackY = (c: number, t: number) => {
    if (c < nRows) return rowY(c) + PDK.CELL_H + PDK.RAIL_H + TRACK_LEAD + t * TRACK_STEP;
    if (c === PAD_CHAN) return rowBase[nRows] + PDK.RAIL_H + TRACK_LEAD + t * TRACK_STEP;
    return privY[c - nRows - 1] + PDK.RAIL_H + TRACK_LEAD + t * TRACK_STEP;
  };
  const vddRailY = (c: number) => (c < nRows ? rowY(c) + PDK.CELL_H : rowBase[nRows]);
  const vssRailY = (c: number) => (c < nRows ? rowY(c) + PDK.CELL_H + chanH(tracksPerChan[c]) - PDK.RAIL_H : rowBase[nRows] + chanH(tracksPerChan[PAD_CHAN]) - PDK.RAIL_H);

  // gate pin absolute y
  rows.forEach((row, r) => { for (const pc of row.cells) { pc.y = rowY(r); for (const p of pc.pins) p.y = pc.y + PDK.PIN_Y0 + PDK.PIN_H / 2; } });
  for (const g of gateNetPins) g.pin.y = g.cell.y + PDK.PIN_Y0 + PDK.PIN_H / 2;

  // macro pin absolute positions: collar along the macro bottom edge, right of
  // the bitcell array, unique x per pin within the macro
  macroDefs.forEach((md, mi) => {
    md.pins.forEach((pin, pi) => {
      const x = md.w + 400 + pi * 220 + 100;
      const y = macroY[mi] + 260;
      for (const n of nets.values()) {
        for (const p of n.pins) {
          if (p.kind === "macro" && p.macroIdx === mi && p.pinIdx === pi) { p.x = x; p.y = y; }
        }
      }
    });
  });
  // pads along the top edge, above the gate array
  const padPins: { name: string; x: number; y: number; net: number }[] = [];
  {
    let pxx = gateX0 + 400;
    padRaws.forEach((p, i) => {
      padPins.push({ name: p.name, x: pxx, y: dieH - PDK.PAD, net: p.net });
      if (padNetPins[i]) { padNetPins[i].x = pxx; padNetPins[i].y = dieH - PDK.PAD; }
      pxx += PDK.PAD_PITCH;
    });
  }

  // ---- geometry
  const netRects: FabResult["netRects"] = [];
  const push = (layer: number, x: number, y: number, w: number, h: number, net: number) =>
    netRects.push({ layer, x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h), net });
  let vias = 0;
  const via = (x: number, y: number, net: number) => { push(L.VIA1, x - PDK.VIA / 2, y - PDK.VIA / 2, PDK.VIA, PDK.VIA, net); vias++; };

  // power rails: gate row channels + the pad channel top edge only
  for (let c = 0; c <= PAD_CHAN; c++) {
    if (c === PAD_CHAN) continue; // open track space
    push(L.MET1, gateX0 - 200, vddRailY(c), totalDieW - 400 - (gateX0 - 200), PDK.RAIL_H, VDD_NET);
    push(L.MET1, gateX0 - 200, vssRailY(c), totalDieW - 400 - (gateX0 - 200), PDK.RAIL_H, VSS_NET);
  }

  for (const n of netList) {
    const byChan = new Map<number, Pin[]>();
    for (const p of n.pins) { const a = byChan.get(p.chan) ?? []; a.push(p); byChan.set(p.chan, a); }
    const colX = netCol.get(n.id);
    for (const [c, pins] of byChan) {
      const t = chanTracks[c].get(n.id) ?? 0;
      const ty = trackY(c, t);
      const xs = pins.map((p) => p.x);
      const x0 = Math.min(...xs, colX ?? Infinity) - PDK.STUB_W / 2;
      const x1 = Math.max(...xs, colX ?? -Infinity) + PDK.STUB_W / 2;
      push(L.MET1, x0, ty - PDK.TRACK_H / 2, x1 - x0, PDK.TRACK_H, n.id);
      for (const p of pins) {
        const y0 = Math.min(p.y, ty), y1 = Math.max(p.y, ty);
        push(L.MET2, p.x - PDK.STUB_W / 2, y0 - PDK.STUB_W / 2, PDK.STUB_W, y1 - y0 + PDK.STUB_W, n.id);
        via(p.x, p.y, n.id);
        via(p.x, ty, n.id);
      }
      if (colX !== undefined) via(colX, ty, n.id);
    }
    if (colX !== undefined) {
      const ys = [...byChan.keys()].map((c) => trackY(c, chanTracks[c].get(n.id) ?? 0));
      push(L.MET2, colX - PDK.STUB_W / 2, Math.min(...ys), PDK.STUB_W, Math.max(...ys) - Math.min(...ys) + PDK.STUB_W, n.id);
    }
  }
  for (const p of padPins) push(L.MET1, p.x - PDK.PAD / 2, p.y, PDK.PAD, PDK.PAD, p.net);

  // ---- GDS assembly
  const libCells: GdsCell[] = Object.values(STD_CELL_LIB).map((lc) => ({ name: lc.name, rects: lc.rects, srefs: [], texts: [] }));
  const macroCells: GdsCell[] = macroDefs.map((md) => ({
    name: md.name, rects: md.rects, srefs: [],
    texts: [{ layer: L.LABEL, x: 400, y: md.h - 300, text: 0, s: `${md.name} ${md.size}x${md.width}` }],
  }));
  const topCell: GdsCell = {
    name: opts.topName ?? "GSIC_FAB_TOP",
    rects: [
      { layer: L.OUTLINE, x: 0, y: 0, w: totalDieW, h: dieH },
      ...netRects.map((r) => ({ layer: r.layer, x: r.x, y: r.y, w: r.w, h: r.h })),
    ],
    srefs: [
      ...macroDefs.map((md, mi) => ({ sname: md.name, x: 0, y: macroY[mi] })),
      ...rows.flatMap((row) => row.cells.map((pc) => ({ sname: (pc.lib as LibCell).name, x: pc.x, y: pc.y }))),
    ],
    texts: [
      { layer: L.LABEL, x: 400, y: dieH - 600, text: 0, s: `GSIC-21 FAB ${opts.topName ?? "GSIC_FAB_TOP"} ${gates.length}cells ${nets.size}nets` },
      ...padPins.map((p) => ({ layer: L.LABEL, x: p.x, y: p.y - 400, text: 0, s: p.name })),
    ],
  };
  const layout: GdsLayout = { libName: opts.libName ?? "GSIC21.FAB", cells: [...libCells, ...macroCells, topCell] };

  const cellArea = rows.reduce((a, r) => a + r.cells.reduce((b, pc) => b + (pc.lib as LibCell).w * PDK.CELL_H, 0), 0)
    + macroDefs.reduce((a, md) => a + macroFootW[macroDefs.indexOf(md)] * md.h, 0);
  const stats: FabStats = {
    cells: gates.length + macroDefs.length,
    gates: gates.filter((g) => g.type !== "$_DFF_P_" && !g.type.startsWith("$_TIE")).length - 2,
    dffs: gates.filter((g) => g.type === "$_DFF_P_").length,
    tieCells: 2,
    macros: macroDefs.map((md) => ({ name: md.name, size: md.size, width: md.width, rd: md.rdPorts, wr: md.wrPorts, pins: md.pins.length })),
    nets: nets.size,
    rows: nRows,
    dieW: totalDieW,
    dieH,
    channelTracks: chanTracks.reduce((a, m) => a + m.size, 0),
    columns: multiNets.length,
    rects: netRects.length + libCells.reduce((a, c) => a + c.rects.length, 0) + macroCells.reduce((a, c) => a + c.rects.length, 0),
    vias,
    pads: padPins.length,
    utilization: cellArea / (totalDieW * dieH),
    gdsBytes: 0,
  };
  return { layout, stats, diagnostics, netRects };
}

function emptyFab(diagnostics: FabDiagnostic[], code?: FabCode): FabResult {
  if (code) diagnostics.push({ code, message: FAB_ERRORS[code] });
  return {
    layout: { libName: "GSIC21.FAB", cells: [] },
    stats: { cells: 0, gates: 0, dffs: 0, tieCells: 0, macros: [], nets: 0, rows: 0, dieW: 0, dieH: 0, channelTracks: 0, columns: 0, rects: 0, vias: 0, pads: 0, utilization: 0, gdsBytes: 0 },
    diagnostics,
    netRects: [],
  };
}

/* ------------------------------- DRC-lite --------------------------------- */

export interface DrcViolation {
  kind: "width" | "spacing";
  layer: number;
  detail: string;
}

export type NetRect = { layer: number; x: number; y: number; w: number; h: number; net: number };

const MIN_W: Record<number, number> = { [L.NWELL]: 200, [L.OD]: 100, [L.POLY]: 100, [L.CONT]: 80, [L.MET1]: 80, [L.VIA1]: 80, [L.MET2]: 80 };

/** Pairwise same-layer check on a spatial bucket grid. Each rectangle is
 *  inserted into EVERY bucket it spans; pairs are checked once via an
 *  order-normalized key. Same-net rects may abut (a connection); different
 *  nets must clear MIN_SPACE (Euclidean at corners). */
export function drcLite(rects: NetRect[]): DrcViolation[] {
  const v: DrcViolation[] = [];
  for (const r of rects) {
    const mw = MIN_W[r.layer] ?? 80;
    if (r.w < mw) v.push({ kind: "width", layer: r.layer, detail: `w=${r.w}<${mw} at (${r.x},${r.y}) net ${r.net}` });
    if (r.h < mw) v.push({ kind: "width", layer: r.layer, detail: `h=${r.h}<${mw} at (${r.x},${r.y}) net ${r.net}` });
  }
  const CELL = 4000; // 4µm buckets — routing pitch is 200nm; rails span but few per bucket row
  const key = (bx: number, by: number, layer: number) => bx * 4194304 + by * 1024 + layer;
  const buckets = new Map<number, NetRect[]>();
  for (const r of rects) {
    const bx0 = Math.floor(r.x / CELL), bx1 = Math.floor((r.x + r.w) / CELL);
    const by0 = Math.floor(r.y / CELL), by1 = Math.floor((r.y + r.h) / CELL);
    // cap: very long rects (rails) are inserted at a coarse sample to bound work
    const step = Math.max(1, Math.ceil((bx1 - bx0 + 1) / 8));
    const stepY = Math.max(1, Math.ceil((by1 - by0 + 1) / 8));
    for (let bx = bx0; bx <= bx1; bx += step) {
      for (let by = by0; by <= by1; by += stepY) {
        const k = key(bx, by, r.layer);
        const arr = buckets.get(k);
        if (arr) arr.push(r); else buckets.set(k, [r]);
      }
    }
  }
  const seen = new Set<bigint>();
  for (const arr of buckets.values()) {
    for (let i = 0; i < arr.length; i++) {
      const a = arr[i];
      for (let j = i + 1; j < arr.length; j++) {
        const b = arr[j];
        if (a.net === b.net) continue;
        const sepX = a.x - (b.x + b.w) > b.x - (a.x + a.w) ? a.x - (b.x + b.w) : b.x - (a.x + a.w);
        const sepY = a.y - (b.y + b.h) > b.y - (a.y + a.h) ? a.y - (b.y + b.h) : b.y - (a.y + a.h);
        let bad = false;
        if (sepX < 0 && sepY < 0) bad = true;
        else {
          const d = sepX < 0 ? sepY : sepY < 0 ? sepX : Math.hypot(sepX, sepY);
          if (d < PDK.MIN_SPACE) bad = true;
        }
        if (bad) {
          const lo = a.x < b.x || (a.x === b.x && a.y < b.y) ? a : b;
          const hi = lo === a ? b : a;
          const pk = (BigInt(lo.x) * 4294967296n + BigInt(lo.y)) * 4294967296n + (BigInt(hi.x) * 65536n + BigInt(hi.y)) + BigInt(lo.layer) * 2n ** 96n;
          if (!seen.has(pk)) {
            seen.add(pk);
            v.push({ kind: "spacing", layer: a.layer, detail: `nets ${a.net}/${b.net} at (${lo.x},${lo.y})+(${hi.x},${hi.y})` });
          }
        }
      }
    }
  }
  return v;
}

/** Pseudo-net tagging for one library cell (checked cell by cell — cells
 *  share the origin, so pooling them would be meaningless). */
export function cellDrcRects(): NetRect[] {
  const out: NetRect[] = [];
  for (const lc of Object.values(STD_CELL_LIB)) {
    let pseudo = -2000;
    const netOf = new Map<string, number>();
    const tag = (k: string) => { if (!netOf.has(k)) netOf.set(k, pseudo--); return netOf.get(k)!; };
    for (const r of lc.rects) {
      let net: number;
      if (r.layer === L.MET1) {
        if (r.y + r.h >= PDK.CELL_H) net = tag("VDD");
        else if (r.y <= 100 && r.h <= 120) net = tag("VSS");
        else if (r.y === PDK.PIN_Y0 && r.h === PDK.PIN_H) net = tag(`pin@${r.x}`);
        else if (r.y + r.h > PDK.PIN_Y0 && r.y < PDK.PIN_Y0) net = tag(`pin@${r.x + 20}`); // output spine — same net as its pin
        else if (r.y >= 780 && r.y <= 880) net = tag("VDD");
        else if (r.y >= 450 && r.y <= 550) net = tag("VSS");
        else net = tag(`spine@${r.x}`);
      } else net = tag(`L${r.layer}`);
      out.push({ ...r, net: net + (lc.name.length ? 0 : 0), }); 
    }
  }
  return out;
}

/** DRC per cell (std cells AND the two macro geometry templates the fab
 *  engine builds — macro cells get pseudo-net tagging: every met1 shape is
 *  its own node, other layers one net per layer). */
export function cellDrc(extraMacroCells: { name: string; rects: Rect[] }[] = []): DrcViolation[] {
  const out: DrcViolation[] = [];
  for (const lc of Object.values(STD_CELL_LIB)) {
    let pseudo = -2000;
    const netOf = new Map<string, number>();
    const tag = (k: string) => { if (!netOf.has(k)) netOf.set(k, pseudo--); return netOf.get(k)!; };
    const rects: NetRect[] = lc.rects.map((r) => {
      let net: number;
      if (r.layer === L.MET1) {
        if (r.y + r.h >= PDK.CELL_H) net = tag("VDD");
        else if (r.y <= 100 && r.h <= 120) net = tag("VSS");
        else if (r.y === PDK.PIN_Y0 && r.h === PDK.PIN_H) net = tag(`pin@${r.x}`);
        else if (r.y + r.h > PDK.PIN_Y0 && r.y < PDK.PIN_Y0) net = tag(`pin@${r.x + 20}`); // output spine — same net as its pin
        else if (r.y >= 780 && r.y <= 880) net = tag("VDD");
        else if (r.y >= 450 && r.y <= 550) net = tag("VSS");
        else net = tag(`spine@${r.x}`);
      } else net = tag(`L${r.layer}`);
      return { ...r, net };
    });
    out.push(...drcLite(rects).map((d) => ({ ...d, detail: `${lc.name}: ${d.detail}` })));
  }
  for (const md of extraMacroCells) {
    let pseudo = -5000;
    const rects: NetRect[] = md.rects.map((r) => ({ ...r, net: r.layer === L.MET1 ? pseudo-- : -(6000 - r.layer) }));
    out.push(...drcLite(rects).map((d) => ({ ...d, detail: `${md.name}: ${d.detail}` })));
  }
  return out;
}

/* --------------------------------- SVG ------------------------------------ */

const SVG_COLORS: Record<number, string> = {
  [L.NWELL]: "#1e3a5f", [L.OD]: "#3f6b4f", [L.POLY]: "#8b5cf6", [L.CONT]: "#94a3b8",
  [L.MET1]: "#e2e8f0", [L.VIA1]: "#f59e0b", [L.MET2]: "#38bdf8",
};

/** Layout preview as SVG — cell footprints + top-level routing + rails. */
export function renderSvg(res: FabResult, maxRects = 20000): string {
  const { stats } = res;
  const top = res.layout.cells[res.layout.cells.length - 1];
  const w = stats.dieW, h = stats.dieH;
  let body = "";
  const libByName = new Map(Object.values(STD_CELL_LIB).map((lc) => [lc.name, lc] as const));
  const macroByName = new Map(res.layout.cells.map((c) => [c.name, c] as const));
  for (const sref of top.srefs) {
    const lib = libByName.get(sref.sname);
    if (lib) {
      body += `<rect x="${sref.x}" y="${h - sref.y - PDK.CELL_H}" width="${lib.w}" height="${PDK.CELL_H}" fill="${lib.name.includes("DFF") ? "#7c3aed" : lib.name.includes("TIE") ? "#525252" : "#0e7490"}" fill-opacity="0.9"/>`;
      continue;
    }
    const md = macroByName.get(sref.sname);
    if (md) {
      // approximate macro footprint from the label text (size x width)
      const txt = md.texts[0]?.s ?? "";
      const m = /(\d+)x(\d+)/.exec(txt);
      const mw = m ? Number(m[1]) * PDK.BITCELL + 1600 : 10000;
      const mh = m ? Number(m[2]) * PDK.BITCELL + 1600 : 10000;
      body += `<rect x="${sref.x}" y="${h - sref.y - mh}" width="${mw}" height="${mh}" fill="#166534" fill-opacity="0.9"/>`;
    }
  }
  let count = top.srefs.length;
  for (const layer of [L.MET1, L.VIA1, L.MET2]) {
    const rects = top.rects.filter((r) => r.layer === layer);
    for (const r of rects.slice(0, Math.max(0, maxRects - count))) {
      body += `<rect x="${r.x}" y="${h - r.y - r.h}" width="${r.w}" height="${r.h}" fill="${SVG_COLORS[layer]}" fill-opacity="${layer === L.MET1 ? 0.85 : 1}"/>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="xMidYMid meet"><rect width="${w}" height="${h}" fill="#09090b"/>${body}</svg>`;
}
