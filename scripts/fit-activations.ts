/**
 * Fit + freeze the MANAS activation functions:
 *   tanh(x) = x · g(x²), g piecewise-quadratic in t=x² (odd function preserved)
 *   sigmoid via tanh(x/2);  exp(x) on [-8,0] piecewise-quadratic in x (softmax, TS-side)
 *
 * All coefficients rounded to Q16.16; the ERROR measured through the EXACT
 * integer pipeline (limb qmul + int32 ops) that will ship in silicon.
 */
const Q = 16;
const ONE = 1 << Q;

function qmul(a: number, b: number): number {
  const a0 = a & 0xffff, a1 = a >>> 16;
  const b0 = b & 0xffff, b1 = b >>> 16;
  const p00 = ((a0 * b0) >>> 0), p01 = ((a0 * b1) >>> 0);
  const p10 = ((a1 * b0) >>> 0), p11 = ((a1 * b1) >>> 0);
  const c = (p01 & 0xffff) + (p10 & 0xffff) >= 65536 ? 1 : 0;
  const sLo = (p01 + p10) & 0xffff;
  const sHi = ((p01 / 65536) | 0) + ((p10 / 65536) | 0) + c;
  const t = (((p11 << 16) + (sHi << 16) + sLo + ((p00 / 65536) | 0)) | 0);
  const na = a < 0 ? 1 : 0, nb = b < 0 ? 1 : 0;
  const corr = (na * (b & 0xffff) + nb * (a & 0xffff)) & 0xffff;
  return (t - (corr << 16)) | 0;
}
const toQ = (v: number) => Math.round(v * ONE);

/* ---- least-squares quadratic fit of y over grid (exact, deterministic) ----
 * Uses a NORMALIZED abscissa u = x/xmax ∈ [0,1] to keep the normal matrix
 * well-conditioned, then rescales coefficients back. Optional relative
 * weighting w[i] (fit y·w ≈ p(u)·w) for percentage-accurate fits. */
function fitQuadratic(xs: number[], ys: number[], ws?: number[]): [number, number, number] {
  const xmax = Math.max(...xs.map(Math.abs)) || 1;
  const us = xs.map((x) => x / xmax);
  let S0 = 0, S1 = 0, S2 = 0, S3 = 0, S4 = 0, T0 = 0, T1 = 0, T2 = 0;
  for (let i = 0; i < us.length; i++) {
    const u = us[i], y = ys[i], w = ws ? ws[i] : 1;
    const u2 = u * u;
    S0 += w; S1 += w * u; S2 += w * u2; S3 += w * u2 * u; S4 += w * u2 * u2;
    T0 += w * y; T1 += w * u * y; T2 += w * u2 * y;
  }
  // solve 3x3 by Cramer
  const m = [[S0, S1, S2], [S1, S2, S3], [S2, S3, S4]];
  const rhs = [T0, T1, T2];
  const det = (M: number[][]) =>
    M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) -
    M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) +
    M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
  const D = det(m);
  const swap = (col: number) => {
    const M = m.map((r) => [...r]);
    M[0][col] = rhs[0]; M[1][col] = rhs[1]; M[2][col] = rhs[2];
    return M;
  };
  const [A, B, C] = [det(swap(0)) / D, det(swap(1)) / D, det(swap(2)) / D];
  return [A, B / xmax, C / (xmax * xmax)]; // rescale: u = x/xmax
}

/* ================= TANH: g(t) = tanh(x)/x per |x| segment ================= */
// segment bounds on |x| (real); |x| >= 3.75 clamps to ±1
const TANH_BOUNDS = [0.7, 1.4, 2.4, 3.75];
const CLAMP_HI = toQ(3.75);

interface Seg { a: number; b: number; c: number; lo: number; hi: number }
const segs: Seg[] = [];
let lo = 0;
for (const hi of TANH_BOUNDS) {
  const xs: number[] = [], ys: number[] = [];
  const steps = 200;
  for (let i = 0; i <= steps; i++) {
    const x = lo + (hi - lo) * (i / steps);
    xs.push(x * x);
    ys.push(x === 0 ? 1 : Math.tanh(x) / x);   // g(0) = 1 by limit
  }
  const [a, b, c] = fitQuadratic(xs, ys);
  segs.push({ a, b, c, lo, hi });
  lo = hi;
}

/** EXACT integer tanh — the algorithm that ships (TS + GSL identical). */
function manasTanh(x: number): number {
  const s = x < 0 ? -1 : 1;
  const a = x < 0 ? -x : x;
  if (a >= CLAMP_HI) return s * ONE;
  let seg = segs.length - 1;
  for (let i = 0; i < segs.length; i++) if (a < toQ(segs[i].hi)) { seg = i; break; }
  const g = segs[seg];
  const t = qmul(a, a);                              // t = a² (Q16.16)
  const t2 = qmul(t, t);
  const gg = (toQ(g.a) + qmul(toQ(g.b), t) + qmul(toQ(g.c), t2)) | 0;
  const y = qmul(a, gg);
  return s < 0 ? -y : y;
}

// measure true error through the integer pipeline
let maxErr = 0, errAt = 0;
for (let xi = -toQ(6); xi <= toQ(6); xi += 7) {
  const ref = Math.tanh(xi / ONE);
  const got = manasTanh(xi) / ONE;
  if (!Number.isFinite(got)) { console.log("NON-FINITE at", xi); break; }
  const e = Math.abs(ref - got);
  if (e > maxErr) { maxErr = e; errAt = xi / ONE; }
}
console.log("TANH max abs err =", maxErr.toFixed(6), "at x =", errAt.toFixed(3));
console.log("TANH segments (real coeffs):");
segs.forEach((s, i) => console.log(`  seg${i} [${s.lo.toFixed(2)}, ${s.hi.toFixed(2)}): a=${s.a.toFixed(6)} b=${s.b.toFixed(6)} c=${s.c.toFixed(6)}  → Q16.16 ${toQ(s.a)} ${toQ(s.b)} ${toQ(s.c)}`));

// range safety of intermediate values
let maxT2 = 0, maxGG = 0;
for (let xi = -CLAMP_HI; xi <= CLAMP_HI; xi++) {
  const a = Math.abs(xi);
  const t = qmul(a, a); const t2 = qmul(t, t);
  if (Math.abs(t2) > maxT2) maxT2 = Math.abs(t2);
  let seg = segs.length - 1;
  for (let i = 0; i < segs.length; i++) if (a < toQ(segs[i].hi)) { seg = i; break; }
  const g = segs[seg];
  const gg = (toQ(g.a) + qmul(toQ(g.b), t) + qmul(toQ(g.c), t2)) | 0;
  if (Math.abs(gg) > maxGG) maxGG = Math.abs(gg);
}
console.log("tanh(0) check:", manasTanh(0), " tanh(1.0)≈", manasTanh(ONE), " tanh(-2)=", manasTanh(-2 * ONE));
console.log("range: max|t²| =", maxT2, " max|g| =", maxGG, " (int32 limit 2147483647)");

// sigmoid through the same path: σ(x) = 0.5 + 0.5·tanh(x/2)
let maxSigErr = 0;
for (let xi = -toQ(8); xi <= toQ(8); xi += 5) {
  const ref = 1 / (1 + Math.exp(-xi / ONE));
  const xh = xi >> 1;                 // x/2 via arithmetic shift (frozen)
  const t = manasTanh(xh);
  const got = (32768 + (t >> 1)) / ONE;
  maxSigErr = Math.max(maxSigErr, Math.abs(ref - got));
}
console.log("SIGMOID max abs err =", maxSigErr.toFixed(6));

/* ================= EXP on [-8, 0] (softmax, TS-side) =================
 * Weighted (relative) fit + finer segments: softmax confidences deserve % accuracy. */
const EXP_BOUNDS = [-6, -4, -2.5, -1.2];
const esegs: Seg[] = [];
let elo = -8;
for (const ehi of [...EXP_BOUNDS, 0]) {
  const xs: number[] = [], ys: number[] = [], ws: number[] = [];
  for (let i = 0; i <= 300; i++) {
    const x = elo + (ehi - elo) * (i / 300);
    xs.push(x); ys.push(Math.exp(x));
    ws.push(1 / Math.max(Math.exp(x), 0.02)); // relative weighting
  }
  const [a, b, c] = fitQuadratic(xs, ys, ws);
  esegs.push({ a, b, c, lo: elo, hi: ehi });
  elo = ehi;
}
function manasExp(x: number): number {
  if (x >= 0) return ONE;
  if (x <= -toQ(8)) return 0;
  let seg = esegs.length - 1;
  for (let i = 0; i < esegs.length; i++) if (x < toQ(esegs[i].hi)) { seg = i; break; }
  const g = esegs[seg];
  return (toQ(g.a) + qmul(toQ(g.b), x) + qmul(toQ(g.c), qmul(x, x))) | 0;
}
let maxExpErr = 0, maxExpRel = 0;
for (let xi = -toQ(8); xi <= 0; xi += 3) {
  const ref = Math.exp(xi / ONE);
  const got = manasExp(xi) / ONE;
  maxExpErr = Math.max(maxExpErr, Math.abs(ref - got));
  if (ref > 0.01) maxExpRel = Math.max(maxExpRel, Math.abs(ref - got) / ref);
}
// negative outputs are impossible — clamp at 0
console.log("exp negative outputs?", manasExp(-toQ(5)), manasExp(-toQ(3)), manasExp(-ONE));
console.log("EXP max abs err =", maxExpErr.toFixed(6), " max rel err (e^x>0.01) =", maxExpRel.toFixed(4));
console.log("EXP segments:");
esegs.forEach((s, i) => console.log(`  seg${i} [${s.lo}, ${s.hi}]: a=${s.a.toFixed(6)} b=${s.b.toFixed(6)} c=${s.c.toFixed(6)} → Q16.16 ${toQ(s.a)} ${toQ(s.b)} ${toQ(s.c)}`));

// argmax-stability check for softmax: does integer softmax ever flip argmax vs float?
function softmaxQ(logits: number[]): number[] {
  let mx = -2147483648;
  for (const v of logits) if (v > mx) mx = v;
  const es = logits.map((v) => manasExp((v - mx) | 0));
  let S = 0; for (const e of es) S = (S + e) | 0;
  return es.map((e) => (S <= 0 ? 0 : qdivSafe(e, S)));
}
function qdivSafe(a: number, b: number): number { return Math.floor((a * 65536) / b) | 0; }
let flips = 0;
for (let trial = 0; trial < 20000; trial++) {
  const seedL = (Math.imul(trial + 1, 2654435761) >>> 0) | 0;
  const l = [0, 0, 0].map((_, k) => ((Math.imul(seedL, 1664525 + k) + 1013904223) >>> 0) % (2 * ONE) - ONE);
  const fq = softmaxQ(l).indexOf(Math.max(...softmaxQ(l)));
  const fl = l.map((v) => Math.exp((v - Math.max(...l)) / ONE));
  const ref = fl.indexOf(Math.max(...fl));
  if (fq !== ref && Math.abs(l[ref] - l[fq]) < 0.05) flips++;
}
console.log("softmax argmax flips (near-ties < 0.05 apart):", flips, "/20000");

// dump Q16.16 coefficient tables for the source file
console.log("\n--- frozen constants ---");
console.log("TANH_BOUNDS_Q =", TANH_BOUNDS.map(toQ).join(", "));
console.log("TANH_SEG_A =", segs.map((s) => toQ(s.a)).join(", "));
console.log("TANH_SEG_B =", segs.map((s) => toQ(s.b)).join(", "));
console.log("TANH_SEG_C =", segs.map((s) => toQ(s.c)).join(", "));
console.log("EXP_BOUNDS_Q =", EXP_BOUNDS.map(toQ).join(", "));
console.log("EXP_SEG_A =", esegs.map((s) => toQ(s.a)).join(", "));
console.log("EXP_SEG_B =", esegs.map((s) => toQ(s.b)).join(", "));
console.log("EXP_SEG_C =", esegs.map((s) => toQ(s.c)).join(", "));

/* ---- bound search: minimize max error over candidate segmentations ---- */
function tryBounds(bounds: number[]): { err: number; segs: Seg[] } {
  const ss: Seg[] = [];
  let lo0 = 0;
  for (const hi0 of bounds) {
    const xs: number[] = [], ys: number[] = [];
    for (let i = 0; i <= 200; i++) {
      const x = lo0 + (hi0 - lo0) * (i / 200);
      xs.push(x * x);
      ys.push(x === 0 ? 1 : Math.tanh(x) / x);
    }
    const [a, b, c] = fitQuadratic(xs, ys);
    ss.push({ a, b, c, lo: lo0, hi: hi0 });
    lo0 = hi0;
  }
  let err = 0;
  for (let xi = -toQ(3.75); xi <= toQ(3.75); xi++) {
    const a = Math.abs(xi);
    let seg = ss.length - 1;
    for (let i = 0; i < ss.length; i++) if (a < toQ(ss[i].hi)) { seg = i; break; }
    const g = ss[seg];
    const t = qmul(a, a), t2 = qmul(t, t);
    const gg = (toQ(g.a) + qmul(toQ(g.b), t) + qmul(toQ(g.c), t2)) | 0;
    const y = qmul(a, gg) / ONE;
    err = Math.max(err, Math.abs(Math.tanh(Math.abs(xi) / ONE) - y));
  }
  return { err, segs: ss };
}
const candidates = [
  [0.7, 1.4, 2.4, 3.75],
  [0.6, 1.2, 2.0, 3.0, 3.75],
  [0.5, 1.0, 1.6, 2.3, 3.0, 3.75],
  [0.6, 1.1, 1.7, 2.4, 3.1, 3.75],
  [0.55, 1.05, 1.65, 2.35, 3.05, 3.75],
  [0.45, 0.9, 1.4, 2.0, 2.6, 3.2, 3.75],
  [0.5, 0.95, 1.5, 2.1, 2.7, 3.3, 3.75],
];
for (const c of candidates) {
  const r = tryBounds(c);
  console.log(`bounds [${c.join(", ")}] → max err ${r.err.toFixed(6)}`);
}

/* ---- FINAL FREEZE: 6 segments ---- */
const FINAL_BOUNDS = [0.5, 0.95, 1.5, 2.1, 2.7, 3.3, 3.75];
const fin = tryBounds(FINAL_BOUNDS);
console.log("\nFINAL 6-segment tanh: max err", fin.err.toFixed(6));
console.log("TANH_SEG_A =", fin.segs.map((s) => toQ(s.a)).join(", "));
console.log("TANH_SEG_B =", fin.segs.map((s) => toQ(s.b)).join(", "));
console.log("TANH_SEG_C =", fin.segs.map((s) => toQ(s.c)).join(", "));
console.log("TANH_BOUNDS_Q =", FINAL_BOUNDS.slice(0, -1).map(toQ).join(", "));
// also verify sigmoid through final
function tanhFin(x: number): number {
  const s = x < 0 ? -1 : 1;
  const a = x < 0 ? -x : x;
  if (a >= toQ(3.75)) return s < 0 ? -ONE : ONE;
  let seg = fin.segs.length - 1;
  for (let i = 0; i < fin.segs.length; i++) if (a < toQ(fin.segs[i].hi)) { seg = i; break; }
  const g = fin.segs[seg];
  const t = qmul(a, a), t2 = qmul(t, t);
  const gg = (toQ(g.a) + qmul(toQ(g.b), t) + qmul(toQ(g.c), t2)) | 0;
  const y = qmul(a, gg);
  return s < 0 ? -y : y;
}
let se = 0;
for (let xi = -toQ(8); xi <= toQ(8); xi += 5) {
  const ref = 1 / (1 + Math.exp(-xi / ONE));
  const got = (32768 + (tanhFin(xi >> 1) >> 1)) / ONE;
  se = Math.max(se, Math.abs(ref - got));
}
console.log("FINAL sigmoid max err:", se.toFixed(6));
export {};
