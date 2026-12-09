/**
 * ============================================================================
 *  GSIC-21 · TEJAS-1 — THE POST-GPU COMPUTE FABRIC (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  WHY THE GPU GETS ITS END CARD
 *  -----------------------------
 *  A GPU is a FIXED machine: thousands of identical lanes marching in lockstep
 *  behind one instruction stream. It punishes divergence, burns energy on
 *  instruction fetch/decode for every data element, and fights the memory
 *  wall with caches it cannot program.
 *
 *  TEJAS ("radiance", Sanskrit — fitting for fire 🔥) is a SOFTWARE-DEFINED
 *  SPATIAL FABRIC: an R×C grid of Processing Elements (PEs) that you
 *  CONFIGURE per kernel. The kernel becomes the hardware. Data flows; a PE
 *  fires the moment its tokens arrive (dataflow activation). There is no
 *  instruction stream inside the compute loop — nothing to fetch, nothing
 *  to decode, nowhere to diverge.
 *
 *  THE THREE CONTRACTS OF TEJAS (inherited from GSIC-21):
 *    1. DETERMINISM IS SACRED — same config + same streams = same CYCLE,
 *       same EREG, same outputs. Forever, everywhere.
 *    2. HONEST DATA MOVEMENT — DMA cycles and energy are COUNTED, never
 *       hidden. We do not market like GPU vendors; we measure like
 *       scientists.
 *    3. A BLOCK, NOT A PRISON — TEJAS is an MMIO-mapped block inside
 *       composite systems (see composite.ts / profiles.ts): P-cores,
 *       E-cores and fabric in one deterministic machine.
 *
 *  EXECUTION MODEL (dataflow waves)
 *  --------------------------------
 *  A kernel configuration is a list of WAVES. Each wave assigns up to R×C
 *  PEs. Within a wave, PEs form a static dataflow graph: a PE fires one
 *  cycle after its furthest producer's END (plus Manhattan hops). MACC
 *  chains fire `steps` times inside one PE, accumulating in the PE's local
 *  accumulator — the systolic trick, done in the open. Values that cross
 *  wave boundaries live in the WAVE BUFFER (deterministic spill slots).
 *  A PE may MULTICAST: its result can fill several wave-buffer slots and
 *  drain to the output stream in the same wave. Stream data enters through
 *  two input DMA channels and leaves through one drain channel — every
 *  word accounted.
 * ============================================================================
 */

/* ========================================================================== *
 *  Fabric geometry & cost model — "CLOUD-180 FABRIC" virtual process
 * ========================================================================== */

export const TEJAS_VERSION = "TEJAS-1 v1.0";
export const TEJAS_PROCESS = "CLOUD-180-FAB";

/** Default grid: 8 columns × 4 rows = 32 processing elements. */
export const TEJAS_DEFAULT_ROWS = 4;
export const TEJAS_DEFAULT_COLS = 8;
export const TEJAS_PE_COUNT = TEJAS_DEFAULT_ROWS * TEJAS_DEFAULT_COLS;

/** Deterministic energy model, nano-joules per firing (CLOUD-180-FAB). */
export const PE_ENERGY_NJ: Record<PeOp, number> = {
  ADD: 0.4,
  SUB: 0.4,
  MUL: 1.2,
  MAC: 1.3,
  AND: 0.3,
  OR: 0.3,
  XOR: 0.3,
  SHL: 0.3,
  SHR: 0.3,
  MIN: 0.4,
  MAX: 0.4,
  DELAY: 0.1,
  CONST: 0.05,
  SRC: 0.2,
  SNK: 0.2,
  IDLE: 0.0,
};

/** Energy per DMA word moved (either direction). */
export const DMA_WORD_NJ = 0.15;
/** Fabric cycles consumed per DMA word moved. */
export const DMA_WORD_CYCLES = 1;

/** Wave-buffer capacity (cross-wave spill slots). */
export const WAVE_BUFFER_SLOTS = 512;

/* ========================================================================== *
 *  Configuration types — "the fabric bitstream"
 * ========================================================================== */

export type PeOp =
  | "ADD" | "SUB" | "MUL" | "MAC"
  | "AND" | "OR" | "XOR" | "SHL" | "SHR"
  | "MIN" | "MAX"
  | "DELAY" | "CONST" | "SRC" | "SNK" | "IDLE";

/** Where a PE operand comes from. */
export type PeSrc =
  | { k: "stream"; idx: 0 | 1; off: number }   // input stream buffer, fixed offset
  | { k: "wb"; slot: number }                   // wave buffer (cross-wave spill)
  | { k: "pe"; r: number; c: number }           // same-wave producer PE
  | { k: "const"; v: number };

/** Where a PE result goes (multicast: several destinations allowed). */
export type PeDst =
  | { k: "out"; idx: number }                   // output stream slot
  | { k: "wb"; slot: number };                  // wave buffer slot

/** One MACC-chain step operand: a stream word or a constant. */
export type StepAddr = { s: 0 | 1; off: number } | { c: number };

/** One PE assignment inside one wave. */
export interface PeAssign {
  r: number;
  c: number;
  op: PeOp;
  a: PeSrc;
  b: PeSrc;
  dsts: PeDst[];
  /** MACC chains: number of sequential firings (acc carries across them). */
  steps?: number;
  /** MACC chains: operand A source on firing t. */
  aAddr?: StepAddr[];
  /** MACC chains: operand B source on firing t. */
  bAddr?: StepAddr[];
  /** MACC chains: constant folded into acc at firing 0 (the `acc = 0` init). */
  init?: number;
  /** DELAY: pipeline register depth (1..8). */
  depth?: number;
}

export interface TejasWave {
  /** Human label, e.g. "W0 · 32×MACC". */
  label: string;
  pes: PeAssign[];
}

export interface TejasConfig {
  format: "TEJAS-CFG-1";
  kernel: string;
  desc?: string;
  rows: number;
  cols: number;
  /** Input stream buffer lengths (words). */
  aLen: number;
  bLen: number;
  outLen: number;
  waves: TejasWave[];
}

/* ========================================================================== *
 *  Execution report
 * ========================================================================== */

export interface WaveStat {
  label: string;
  start: number;
  latency: number;
  firings: number;
}

export interface TejasReport {
  kernel: string;
  /** Full output stream, outLen words. */
  out: Int32Array;
  /** Fabric compute cycles (waves only, DMA excluded). */
  computeCycles: number;
  /** DMA cycles: aLen + bLen loads + outLen stores. */
  dmaCycles: number;
  /** Total = compute + DMA. The honest number. */
  cycles: number;
  /** Fabric compute energy, nJ (waves only). */
  computeEnergy: number;
  /** DMA energy, nJ. */
  dmaEnergy: number;
  /** Total energy, nJ. */
  energy: number;
  /** Total PE firings. */
  firings: number;
  /** Per-PE firing counts [r][c] — the utilization heat map. */
  peHeat: number[][];
  /** PE op labels [r][c] of the LAST non-empty wave (for the grid legend). */
  peOps: PeOp[][];
  waveStats: WaveStat[];
}

/** Deterministic fold over a report — the fabric's state attestation. */
export function tejasAttestation(rep: TejasReport): string {
  const h = (x: number) => Math.round(x * 100).toString(36);
  let acc = 0x811c9dc5;
  const mix = (s: string) => {
    for (let i = 0; i < s.length; i++) {
      acc ^= s.charCodeAt(i);
      acc = Math.imul(acc, 0x01000193) >>> 0;
    }
  };
  mix(rep.kernel);
  mix(`c${rep.computeCycles}d${rep.dmaCycles}`);
  mix(`e${h(rep.energy)}f${rep.firings}`);
  for (let i = 0; i < rep.out.length; i++) mix((rep.out[i] >>> 0).toString(36) + ".");
  for (const w of rep.waveStats) mix(`${w.start}:${w.latency}:${w.firings};`);
  for (const row of rep.peHeat) for (const v of row) mix(v.toString(36) + ",");
  return acc.toString(16).padStart(8, "0");
}

/* ========================================================================== *
 *  The Fabric
 * ========================================================================== */

export class TejasFabric {
  readonly cfg: TejasConfig;
  readonly rows: number;
  readonly cols: number;

  private streamA = new Int32Array(0);
  private streamB = new Int32Array(0);
  private out: Int32Array;
  private waveBuffer = new Int32Array(WAVE_BUFFER_SLOTS);
  private lastReport: TejasReport | null = null;

  /** Total fabric cycles since construction (composite system accounting). */
  totalCycles = 0;
  /** Total fabric energy (nJ) since construction. */
  totalEnergy = 0;
  /** Number of kernels fired since construction. */
  runs = 0;

  constructor(cfg: TejasConfig) {
    this.cfg = cfg;
    this.rows = cfg.rows;
    this.cols = cfg.cols;
    this.out = new Int32Array(cfg.outLen);
    const maxPes = Math.max(0, ...cfg.waves.map((w) => w.pes.length));
    if (maxPes > cfg.rows * cfg.cols) {
      throw new Error(
        `TEJAS config error: a wave assigns ${maxPes} PEs but the grid holds ${cfg.rows * cfg.cols}.`,
      );
    }
    for (const w of cfg.waves) {
      for (const pe of w.pes) {
        if (pe.r < 0 || pe.r >= cfg.rows || pe.c < 0 || pe.c >= cfg.cols) {
          throw new Error(`TEJAS config error: PE (${pe.r},${pe.c}) outside the grid.`);
        }
      }
    }
  }

  /** Host (or composite system) loads the input streams. */
  loadStreams(a: number[] | Int32Array, b: number[] | Int32Array): void {
    if (a.length !== this.cfg.aLen || b.length !== this.cfg.bLen) {
      throw new Error(
        `TEJAS stream length mismatch: expected A=${this.cfg.aLen}, B=${this.cfg.bLen}; ` +
          `got A=${a.length}, B=${b.length}.`,
      );
    }
    this.streamA = Int32Array.from(a);
    this.streamB = Int32Array.from(b);
  }

  private streamWord(idx: 0 | 1, off: number): number {
    const buf = idx === 0 ? this.streamA : this.streamB;
    if (off < 0 || off >= buf.length) {
      throw new Error(`TEJAS stream read out of range: S${idx}[${off}] (len ${buf.length}).`);
    }
    return buf[off];
  }

  private stepWord(addr: StepAddr): number {
    if ("c" in addr) return addr.c;
    return this.streamWord(addr.s, addr.off);
  }

  /** Evaluate one operand of a non-MAC PE (single firing). */
  private evalSrc(src: PeSrc, producers: Map<string, number>): number {
    switch (src.k) {
      case "stream": return this.streamWord(src.idx, src.off);
      case "wb": return this.waveBuffer[src.slot];
      case "const": return src.v;
      case "pe": {
        const v = producers.get(`${src.r}:${src.c}`);
        if (v === undefined) throw new Error(`TEJAS internal: missing producer (${src.r},${src.c}).`);
        return v;
      }
    }
  }

  /**
   * Fire the fabric. Deterministic dataflow wave execution.
   * Returns the full honest report (compute + DMA both counted).
   */
  run(): TejasReport {
    if (this.streamA.length !== this.cfg.aLen) {
      throw new Error("TEJAS: streams not loaded — call loadStreams() first.");
    }
    this.out.fill(0);
    this.waveBuffer.fill(0);

    const peHeat: number[][] = Array.from({ length: this.rows }, () =>
      new Array(this.cols).fill(0),
    );
    const peOps: PeOp[][] = Array.from({ length: this.rows }, () =>
      new Array(this.cols).fill("IDLE" as PeOp),
    );

    let computeCycles = 0;
    let computeEnergy = 0;
    let firings = 0;
    const waveStats: WaveStat[] = [];

    for (const wave of this.cfg.waves) {
      // END-time of each PE in this wave (self-timed dataflow; a MACC chain
      // occupies its PE for `steps` cycles, so dependents start after END).
      const endAt = new Map<string, number>();
      const producers = new Map<string, number>();
      // Operand readiness of a PE = latest of its producers' (end + hops).
      const ready = (pe: PeAssign): number => {
        let t = 0;
        const seen = (s: PeSrc) => {
          if (s.k === "pe") {
            const ft = endAt.get(`${s.r}:${s.c}`);
            if (ft === undefined) return; // cross-wave value must not appear as 'pe'
            const d = Math.abs(s.r - pe.r) + Math.abs(s.c - pe.c);
            t = Math.max(t, ft + Math.max(1, d));
          } else if (s.k === "wb") {
            t = Math.max(t, 1); // wave-buffer read port: 1 cycle after wave start
          }
        };
        seen(pe.a);
        if (pe.op !== "CONST") seen(pe.b);
        if (pe.op === "DELAY") t += pe.depth ?? 1;
        return t;
      };

      for (const pe of wave.pes) {
        peOps[pe.r][pe.c] = pe.op;
        const t0 = ready(pe);
        const steps = pe.steps ?? 1;

        // Execute the firings sequentially (deterministic order).
        let acc = pe.init ?? 0;
        for (let s = 0; s < steps; s++) {
          const a =
            pe.op === "MAC"
              ? pe.aAddr
                ? this.stepWord(pe.aAddr[s])
                : this.evalSrc(pe.a, producers)
              : pe.op === "CONST"
                ? 0
                : this.evalSrc(pe.a, producers);
          const b =
            pe.op === "MAC"
              ? pe.bAddr
                ? this.stepWord(pe.bAddr[s])
                : this.evalSrc(pe.b, producers)
              : pe.op === "CONST"
                ? 0
                : this.evalSrc(pe.b, producers);
          switch (pe.op) {
            case "ADD": acc = (a + b) | 0; break;
            case "SUB": acc = (a - b) | 0; break;
            case "MUL": acc = Math.imul(a, b); break;
            case "MAC": acc = (acc + Math.imul(a, b)) | 0; break;
            case "AND": acc = a & b; break;
            case "OR":  acc = a | b; break;
            case "XOR": acc = a ^ b; break;
            case "SHL": acc = a << (b & 31); break;
            case "SHR": acc = a >>> (b & 31); break;
            case "MIN": acc = Math.min(a, b); break;
            case "MAX": acc = Math.max(a, b); break;
            case "DELAY": acc = a; break;
            case "CONST": acc = (pe.a as { v: number }).v; break;
            case "SRC": acc = a; break;
            case "SNK": acc = a; break;
            case "IDLE": acc = 0; break;
          }
          peHeat[pe.r][pe.c]++;
          firings++;
          computeEnergy += PE_ENERGY_NJ[pe.op];
        }

        // Publish the result: multicast to every destination.
        for (const d of pe.dsts) {
          if (d.k === "out") {
            if (d.idx < 0 || d.idx >= this.out.length) {
              throw new Error(`TEJAS drain out of range: out[${d.idx}] (len ${this.out.length}).`);
            }
            this.out[d.idx] = acc;
          } else {
            if (d.slot >= WAVE_BUFFER_SLOTS) {
              throw new Error(`TEJAS wave-buffer slot ${d.slot} out of range.`);
            }
            this.waveBuffer[d.slot] = acc;
          }
        }

        // Record end-time & value for same-wave dependents.
        endAt.set(`${pe.r}:${pe.c}`, t0 + steps);
        producers.set(`${pe.r}:${pe.c}`, acc);
      }

      const waveLatency = wave.pes.length
        ? Math.max(...wave.pes.map((pe) => endAt.get(`${pe.r}:${pe.c}`) ?? 0))
        : 0;
      computeCycles += waveLatency;
      waveStats.push({
        label: wave.label,
        start: computeCycles - waveLatency,
        latency: waveLatency,
        firings: wave.pes.reduce((n, pe) => n + (pe.steps ?? 1), 0),
      });
    }

    const dmaCycles = DMA_WORD_CYCLES * (this.cfg.aLen + this.cfg.bLen + this.cfg.outLen);
    const dmaEnergy = DMA_WORD_NJ * (this.cfg.aLen + this.cfg.bLen + this.cfg.outLen);

    const report: TejasReport = {
      kernel: this.cfg.kernel,
      out: Int32Array.from(this.out),
      computeCycles,
      dmaCycles,
      cycles: computeCycles + dmaCycles,
      computeEnergy: Math.round(computeEnergy * 100) / 100,
      dmaEnergy: Math.round(dmaEnergy * 100) / 100,
      energy: Math.round((computeEnergy + dmaEnergy) * 100) / 100,
      firings,
      peHeat,
      peOps,
      waveStats,
    };

    this.totalCycles += report.cycles;
    this.totalEnergy += report.energy;
    this.runs++;
    this.lastReport = report;
    return report;
  }

  /** Last report (for UIs that poll). */
  report(): TejasReport | null {
    return this.lastReport;
  }
}

/* ========================================================================== *
 *  Grid helpers for UIs
 * ========================================================================== */

export function emptyHeat(rows: number, cols: number): number[][] {
  return Array.from({ length: rows }, () => new Array<number>(cols).fill(0));
}

/** Max firings in a heat map — for normalized coloring. */
export function heatMax(heat: number[][]): number {
  let m = 0;
  for (const row of heat) for (const v of row) if (v > m) m = v;
  return m === 0 ? 1 : m;
}
