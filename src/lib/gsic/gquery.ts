/**
 * ============================================================================
 *  GSIC-21 · GQuery — the Observation Engine (Language #9)
 * ============================================================================
 *  The telescope over time. Three capabilities, one deterministic core:
 *
 *  1. THE FLIGHT RECORDER — `recordTrace()` runs a program on the golden
 *     Machine and captures a full per-cycle state matrix (GTR-1 trace):
 *     every register, pc, flags, pins, energy and UART byte at every cycle.
 *     The recorder is a pure observer (Observer Neutrality is proven).
 *
 *  2. TIME TRAVEL — `stateAt(trace, N)` is the exact machine state at any
 *     past cycle; `diff A vs B` puts two moments side by side. Granularity
 *     is the instruction boundary (the ISA model materializes state only
 *     there; a cycle inside a multi-cycle instruction shows the machine's
 *     last materialized state — the Time-Travel Twin Proof validates the
 *     model against fresh replays of the golden Machine).
 *
 *  3. THE QUERY LANGUAGE — select / timeline / count / heatmap / energy /
 *     diff / first / last / argmax / argmin / watch, compiled through
 *     lexer → parser → checker and executed over the trace. `watch` plans
 *     also run LIVE during recording (LiveProbe) — and LIVE == PAST is
 *     proven: the probe hits during a live run are bit-identical to the
 *     same plan executed over the recorded trace.
 *
 *  Row model (frozen): row N (0..horizon) is the machine state at the END
 *  of cycle N. Row 0 is the pre-run state (after load, before the first
 *  step). A multi-cycle instruction lands all of its effects — and its
 *  retirement — on the FINAL cycle of its span; intermediate cycles repeat
 *  the previous row with retired = 0.
 *
 *  Write semantics (honest, documented): `memwrite` events are EVERY store
 *  that reaches the die (captured at the memory port); `regwrite` events
 *  are register state transitions (a write that changed the value).
 *
 *  Errors GQ-E13 / GQ-E14 are runtime (executor / recorder); the compile
 *  pipeline reports the frozen GQ-E01..GQ-E16 catalog (see the docs).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import type { GqExpr, GqProgram, GqStmt } from "./gquery-ast";
import { parseGq } from "./gquery-parser";
import { checkGq, GQ_LIMITS } from "./gquery-check";

// one import surface for the language
export { GQ_LIMITS } from "./gquery-check";
export { GQ_CONTEXT_IDENTS, GQ_MNEMONICS } from "./gquery-check";
export { GQ_KEYWORDS } from "./gquery-lexer";
import { sha256Hex } from "./sha256";
import { Machine } from "./simulator";
import type { ChipDefinition } from "./isa-spec";
import { getBuiltinChip } from "./chips";
import { isaTable } from "./synth";

export const GQ_VERSION = "GQuery 1.0";
export const GQ_TOOL = "GSIC-21 OBSERVE 1.0";
export const GTR_FORMAT = "GTR-1";

/** Row width: 16 regs, pc, 4 flags, pinsIn, pinsOut, eregDeci, retired, opcode. */
const ROW = 26;
const R_REGS = 0; // +0..15
const R_PC = 16;
const R_FZ = 17, R_FN = 18, R_FC = 19, R_FV = 20;
const R_PINS_IN = 21, R_PINS_OUT = 22;
const R_EREG_DECI = 23;
const R_RETIRED = 24;
const R_OPCODE = 25;

/* ------------------------------ error catalog ----------------------------- */

export const GQ_ERRORS: Record<string, string> = {
  "GQ-E01": "Lexer: invalid character.",
  "GQ-E02": "Lexer: unterminated string literal.",
  "GQ-E03": "Parser: unexpected token.",
  "GQ-E04": "Malformed or inverted OVER range.",
  "GQ-E05": "Parser: duplicate clause.",
  "GQ-E06": "Parser: unknown statement.",
  "GQ-E07": "Checker: unknown identifier.",
  "GQ-E08": "Checker: unknown mnemonic literal.",
  "GQ-E09": "Checker: string/number type violation.",
  "GQ-E10": "Checker: pin index literal out of 0..63.",
  "GQ-E11": "Checker: limit/every out of 1..10000.",
  "GQ-E12": "Checker: expression must be numeric.",
  "GQ-E13": "Exec: diff bound is not constant or is beyond the trace horizon.",
  "GQ-E14": `Recorder: trace horizon exceeded (max ${GQ_LIMITS.maxTraceCycles} cycles).`,
  "GQ-E15": "Checker: too many expressions (max 6).",
  "GQ-E16": "Checker: reserved keyword used as an identifier.",
};

export interface GqEngineError {
  code: keyof typeof GQ_ERRORS;
  message: string;
  line: number;
  col: number;
}

/* -------------------------------- compile --------------------------------- */

export interface GqCompileResult {
  ok: boolean;
  program?: GqProgram;
  errors: GqEngineError[];
}

export function compileGq(source: string): GqCompileResult {
  const parsed = parseGq(source);
  if (!parsed.ok || !parsed.program) {
    return { ok: false, errors: parsed.errors as GqEngineError[] };
  }
  const checked = checkGq(parsed.program);
  if (!checked.ok) {
    return { ok: false, errors: checked.errors as GqEngineError[] };
  }
  return { ok: true, program: checked.program, errors: [] };
}

/* --------------------------------- trace ---------------------------------- */

export interface GqStep {
  /** First elapsed cycle of the step's span. */
  fromCycle: number;
  /** Final cycle of the span — where all effects land. */
  toCycle: number;
  /** Fetch pc. */
  pc: number;
  /** Post-step pc (next fetch / branch target) — the observable pc. */
  pcPost: number;
  opcode: number;
  mnemonic: string;
  /** True when the instruction retired (false on fault). */
  retired: boolean;
  /** Cumulative EREG (deci-nJ) after this step — the machine's own value. */
  eregDeci: number;
}

export interface GqTrace {
  chip: string;
  entry: number;
  image: number[];
  /** Die state right after load. */
  initialMem: Int32Array;
  memWords: number;
  /** Cycle budget used at record time (truncation point). */
  budget: number;
  /** Rows 0..horizon. Row N = machine state at end of cycle N. */
  horizon: number;
  states: Int32Array; // (horizon+1) * ROW
  /** Cumulative tx bytes at end of cycle N. */
  txCounts: Uint32Array;
  steps: GqStep[];
  /** Every store that reached the die: [cycle, addr, value]. */
  memWrites: Array<[number, number, number]>;
  /** Register state transitions: [cycle, reg, value]. */
  regWrites: Array<[number, number, number]>;
  /** Flag transitions: [cycle, z, n, c, v] — the full post value when changed. */
  flagEvents: Array<[number, number, number, number, number]>;
  /** Pin transitions: [cycle, dir(0=in,1=out), bit, up(1/0)]. */
  pinEvents: Array<[number, number, number, number]>;
  /** TX bytes in order: [cycle, byte]. */
  txEvents: Array<[number, number]>;
  endState: "halted" | "fault" | "breakpoint" | "running";
  exitCode: number | null;
  fault: string | null;
  instrRetired: number;
  eregDeci: number;
  traceHash: string;
}

/* ------------------------------- the recorder ------------------------------ */

export interface RecordOptions {
  /** Cycle budget; default GQ_LIMITS.maxTraceCycles. */
  maxCycles?: number;
  /** Live probes to evaluate at every instruction boundary. */
  probes?: LiveProbe[];
}

export interface RecordResult {
  ok: boolean;
  trace?: GqTrace;
  error?: GqEngineError;
  /** Steps executed (instructions attempted). */
  steps: number;
}

interface BoundaryState {
  regs: Int32Array;
  pc: number;
  flags: [number, number, number, number];
  pinsIn: number;
  pinsOut: number;
  eregDeci: number;
  cycle: number;
}

function boundaryOf(m: Machine): BoundaryState {
  return {
    regs: Int32Array.from(m.regs),
    pc: m.pc,
    flags: [m.flags.z ? 1 : 0, m.flags.n ? 1 : 0, m.flags.c ? 1 : 0, m.flags.v ? 1 : 0],
    pinsIn: m.pinsIn >>> 0,
    pinsOut: m.pinsOut >>> 0,
    eregDeci: Math.round(m.ereg * 10),
    cycle: m.cycle,
  };
}

function writeRow(states: Int32Array, rowIdx: number, b: BoundaryState, retired: number, opcode: number): void {
  const o = rowIdx * ROW;
  for (let r = 0; r < 16; r++) states[o + R_REGS + r] = b.regs[r];
  states[o + R_PC] = b.pc;
  states[o + R_FZ] = b.flags[0];
  states[o + R_FN] = b.flags[1];
  states[o + R_FC] = b.flags[2];
  states[o + R_FV] = b.flags[3];
  states[o + R_PINS_IN] = b.pinsIn;
  states[o + R_PINS_OUT] = b.pinsOut;
  states[o + R_EREG_DECI] = b.eregDeci;
  states[o + R_RETIRED] = retired;
  states[o + R_OPCODE] = opcode;
}

const MNEMONIC_BY_OPCODE: Map<number, string> = new Map(isaTable().map((i) => [i.opcode, i.mnemonic]));

/** Fetched word → mnemonic: the base ISA by opcode; XINS instructions
 *  decode their xcode field against the chip's extension pack (the opcode
 *  alone is always 0x70 — the extension identity lives in the operand). */
function mnemonicOf(chip: ChipDefinition, opcode: number, word: number): string {
  if (opcode === 0x70) {
    const xcode = (word >>> 20) & 0xf;
    const ext = chip.extensions.get(xcode);
    return ext ? ext.name : "XINS";
  }
  const base = MNEMONIC_BY_OPCODE.get(opcode);
  if (base) return base;
  return `OP_0x${opcode.toString(16)}`;
}

/**
 * Run `image` on a fresh Machine of `chip` and record the full trace.
 * Pure program run: no world inputs (world journals belong to GSP-1/GBP-1).
 * The recorder never touches machine behavior — Observer Neutrality is a
 * proven property (see the test battery).
 */
export function recordTrace(
  chip: ChipDefinition,
  image: number[],
  entry: number,
  opts: RecordOptions = {}
): RecordResult {
  const budget = Math.min(opts.maxCycles ?? GQ_LIMITS.maxTraceCycles, GQ_LIMITS.maxTraceCycles);
  const m = new Machine(chip);
  m.load(image, entry);

  // --- memory port watcher: EVERY store that reaches the die ---
  const memWrites: Array<[number, number, number]> = [];
  const realMem = m.mem;
  const cycleRef = { current: 0 };
  const watchedMem = new Proxy(realMem, {
    set(target: Int32Array, prop: string | symbol, value: any, _receiver: any): boolean {
      const addr = Number(prop);
      if (Number.isInteger(addr) && addr >= 0 && addr < target.length) {
        memWrites.push([cycleRef.current, addr, value | 0]);
      }
      (target as any)[prop] = value;
      return true;
    },
  });
  (m as any).mem = watchedMem;
  cycleRef.current = m.cycle; // 0

  const initialMem = Int32Array.from(realMem);
  const steps: GqStep[] = [];
  const regWrites: Array<[number, number, number]> = [];
  const flagEvents: Array<[number, number, number, number, number]> = [];
  const pinEvents: Array<[number, number, number, number]> = [];
  const txEvents: Array<[number, number]> = [];

  // dynamic row storage (grows by doubling; capped at budget+1 rows)
  let cap = 1024;
  let states = new Int32Array(cap * ROW);
  const txCounts: number[] = [];
  let rows = 0;
  const ensureRow = () => {
    while (rows + 1 > cap) {
      const nextCap = Math.min(cap * 2, budget + 1);
      if (nextCap === cap) {
        // cannot grow further — the caller's budget is the hard wall; the
        // overshoot check below fires before this can matter
        break;
      }
      const ns = new Int32Array(nextCap * ROW);
      ns.set(states.subarray(0, rows * ROW));
      states = ns;
      cap = nextCap;
    }
  };

  // row 0 — the pre-run state
  let prev = boundaryOf(m);
  ensureRow();
  writeRow(states, rows, prev, 0, -1);
  txCounts.push(0);
  rows++;

  // live probes: establish the PRE-RUN baseline (row 0) so LIVE == PAST
  const probes = opts.probes ?? [];
  const view: LiveView = {
    machine: m, chip, initialMem, memWrites, memWords: chip.memWords,
    txTotal: 0, lastStep: null,
  };
  for (const p of probes) p.attachView(view);
  for (const p of probes) p.observeBoundary(view);

  let txTotal = 0;
  let stepsTaken = 0;

  while (m.state === "running" && m.cycle < budget) {
    const fromCycle = m.cycle + 1;
    const mwBase = memWrites.length; // stores pushed during this step get patched below
    const info = m.step();
    stepsTaken++;
    if (m.cycle > budget) {
      return {
        ok: false,
        steps: stepsTaken,
        error: {
          code: "GQ-E14",
          message: `Trace horizon exceeded: the machine reached cycle ${m.cycle} against a budget of ${budget} (a multi-cycle instruction cannot be split). Raise maxCycles (≤ ${GQ_LIMITS.maxTraceCycles}).`,
          line: 0, col: 0,
        },
      };
    }
    // attribute every store of this step to its retirement cycle
    for (let i = mwBase; i < memWrites.length; i++) memWrites[i][0] = m.cycle;
    cycleRef.current = m.cycle;

    const post = boundaryOf(m);
    const retired = info.retired ? 1 : 0;

    for (let r = 0; r < 16; r++) {
      if (post.regs[r] !== prev.regs[r]) regWrites.push([m.cycle, r, post.regs[r]]);
    }
    if (
      post.flags[0] !== prev.flags[0] || post.flags[1] !== prev.flags[1] ||
      post.flags[2] !== prev.flags[2] || post.flags[3] !== prev.flags[3]
    ) {
      flagEvents.push([m.cycle, post.flags[0], post.flags[1], post.flags[2], post.flags[3]]);
    }
    const xo = (prev.pinsOut ^ post.pinsOut) >>> 0;
    for (let bit = 0; bit < 32; bit++) if ((xo >>> bit) & 1) pinEvents.push([m.cycle, 1, bit, (post.pinsOut >>> bit) & 1]);
    const xi = (prev.pinsIn ^ post.pinsIn) >>> 0;
    for (let bit = 0; bit < 32; bit++) if ((xi >>> bit) & 1) pinEvents.push([m.cycle, 0, bit, (post.pinsIn >>> bit) & 1]);

    const bytes = m.drainTx();
    for (const b of bytes) {
      txTotal++;
      txEvents.push([m.cycle, b & 0xff]);
    }

    const fetchWord = realMem[info.pc & (chip.memWords - 1)] >>> 0;
    const mnemonic = info.retired ? mnemonicOf(chip, info.opcode, fetchWord) : "";
    const step: GqStep = {
      fromCycle,
      toCycle: m.cycle,
      pc: info.pc,
      pcPost: m.pc,
      opcode: info.opcode,
      mnemonic,
      retired: info.retired,
      eregDeci: post.eregDeci,
    };
    steps.push(step);

    // fill the span's rows: intermediate cycles repeat `prev`; the final
    // cycle carries `post` (+ the retirement)
    const prevTx = txCounts[rows - 1];
    for (let c = fromCycle; c <= m.cycle; c++) {
      ensureRow();
      if (c === m.cycle) {
        writeRow(states, rows, post, retired, info.opcode);
        txCounts.push(txTotal);
      } else {
        writeRow(states, rows, prev, 0, -1);
        txCounts.push(prevTx);
      }
      rows++;
    }

    prev = post;

    // live probes observe the boundary (post state, after tx drain)
    view.txTotal = txTotal;
    view.lastStep = step;
    for (const p of probes) p.observeBoundary(view);
  }

  const endState: GqTrace["endState"] =
    m.state === "halted" ? "halted" :
    m.state === "fault" ? "fault" :
    m.state === "breakpoint" ? "breakpoint" : "running";
  const trace: GqTrace = {
    chip: chip.name,
    entry,
    image: [...image],
    initialMem,
    memWords: chip.memWords,
    budget,
    horizon: rows - 1,
    states: states.subarray(0, rows * ROW),
    txCounts: new Uint32Array(txCounts),
    steps,
    memWrites,
    regWrites,
    flagEvents,
    pinEvents,
    txEvents,
    endState,
    exitCode: m.exitCode,
    fault: m.fault,
    instrRetired: m.instrRetired,
    eregDeci: Math.round(m.ereg * 10),
    traceHash: "",
  };
  trace.traceHash = foldTraceHash(trace);
  return { ok: true, trace, steps: stepsTaken };
}

/* ------------------------------ trace hashing ------------------------------ */

/** Canonical event stream + end block, folded with SHA-256 (GTR-1). */
export function foldTraceHash(t: GqTrace): string {
  const parts: string[] = [
    `gtr1 ${t.chip} entry=${t.entry} budget=${t.budget} words=${t.image.length}`,
    `mem ${t.image.join(",")}`,
  ];
  for (const s of t.steps) parts.push(`s ${s.fromCycle} ${s.toCycle} ${s.pc} ${s.pcPost} ${s.opcode} ${s.mnemonic} ${s.retired ? 1 : 0} ${s.eregDeci}`);
  for (const w of t.memWrites) parts.push(`mw ${w[0]} ${w[1]} ${w[2]}`);
  for (const w of t.regWrites) parts.push(`rw ${w[0]} ${w[1]} ${w[2]}`);
  for (const f of t.flagEvents) parts.push(`fl ${f[0]} ${f[1]} ${f[2]} ${f[3]} ${f[4]}`);
  for (const p of t.pinEvents) parts.push(`pe ${p[0]} ${p[1]} ${p[2]} ${p[3]}`);
  for (const x of t.txEvents) parts.push(`tx ${x[0]} ${x[1]}`);
  parts.push(`end ${t.endState} ${t.exitCode ?? "null"} ${t.instrRetired} ${t.eregDeci} ${t.horizon}`);
  return sha256Hex(parts.join("\n"));
}

/* ------------------------------- time travel ------------------------------- */

export interface StateAt {
  cycle: number;
  regs: number[];
  pc: number;
  flags: { z: boolean; n: boolean; c: boolean; v: boolean };
  pinsIn: number;
  pinsOut: number;
  eregDeci: number;
  retired: boolean;
  mnemonic: string;
  txCount: number;
  /** Words of memory that differ from the pre-run image (addr → value). */
  memChanged: Array<[number, number]>;
}

/** The exact machine state at end-of-cycle N (0 = pre-run). */
export function stateAt(t: GqTrace, cycle: number): StateAt {
  if (cycle < 0 || cycle > t.horizon) throw new Error(`cycle ${cycle} out of trace horizon 0..${t.horizon}`);
  const o = cycle * ROW;
  const s = t.states;
  const writes = new Map<number, number>();
  for (const [c, addr, value] of t.memWrites) {
    if (c > cycle) break;
    writes.set(addr, value);
  }
  const memChanged: Array<[number, number]> = [];
  for (const [addr, value] of writes) {
    if (t.initialMem[addr] !== value) memChanged.push([addr, value]);
  }
  memChanged.sort((a, b) => a[0] - b[0]);
  const step = t.steps.find((st) => st.toCycle === cycle && st.retired);
  return {
    cycle,
    regs: Array.from(s.subarray(o + R_REGS, o + R_REGS + 16)),
    pc: s[o + R_PC],
    flags: { z: s[o + R_FZ] === 1, n: s[o + R_FN] === 1, c: s[o + R_FC] === 1, v: s[o + R_FV] === 1 },
    pinsIn: s[o + R_PINS_IN] >>> 0,
    pinsOut: s[o + R_PINS_OUT] >>> 0,
    eregDeci: s[o + R_EREG_DECI],
    retired: s[o + R_RETIRED] === 1,
    mnemonic: step ? step.mnemonic : "",
    txCount: t.txCounts[cycle],
    memChanged,
  };
}

/* ------------------------------ GTR-1 artifacts ---------------------------- */

export interface GtrArtifact {
  format: "GTR-1";
  tool: string;
  chip: string;
  entry: number;
  image: number[];
  budget: number;
  events: {
    steps: Array<[number, number, number, number, number, string, number, number]>;
    memWrites: Array<[number, number, number]>;
    regWrites: Array<[number, number, number]>;
    flagEvents: Array<[number, number, number, number, number]>;
    pinEvents: Array<[number, number, number, number]>;
    txEvents: Array<[number, number]>;
    /** endState, exit|null, retired, eregDeci, horizon. */
    end: [string, string, number, number, number];
  };
  traceHash: string;
}

export function serializeTrace(t: GqTrace): string {
  const art: GtrArtifact = {
    format: "GTR-1",
    tool: GQ_TOOL,
    chip: t.chip,
    entry: t.entry,
    image: t.image,
    budget: t.budget,
    events: {
      steps: t.steps.map((s) => [s.fromCycle, s.toCycle, s.pc, s.pcPost, s.opcode, s.mnemonic, s.retired ? 1 : 0, s.eregDeci]),
      memWrites: t.memWrites,
      regWrites: t.regWrites,
      flagEvents: t.flagEvents,
      pinEvents: t.pinEvents,
      txEvents: t.txEvents,
      end: [t.endState, t.exitCode === null ? "null" : String(t.exitCode), t.instrRetired, t.eregDeci, t.horizon],
    },
    traceHash: t.traceHash,
  };
  return JSON.stringify(art, null, 2);
}

export type ChipResolver = (name: string) => ChipDefinition;

function builtinResolver(name: string): ChipDefinition {
  return getBuiltinChip(name);
}

/** Rebuild a trace from its artifact: matrix reconstruction + hash check. */
export function parseTrace(
  text: string,
  resolver: ChipResolver = builtinResolver
): { ok: boolean; trace?: GqTrace; error?: string } {
  let art: GtrArtifact;
  try {
    art = JSON.parse(text);
  } catch (e) {
    return { ok: false, error: `Not JSON: ${(e as Error).message}` };
  }
  if (art.format !== "GTR-1" || !art.events || !Array.isArray(art.image)) {
    return { ok: false, error: "Not a GTR-1 trace artifact." };
  }
  let chip: ChipDefinition;
  try {
    chip = resolver(art.chip);
  } catch (e) {
    return { ok: false, error: `Unknown chip "${art.chip}" — pass a resolver that knows it.` };
  }
  if (chip.memWords !== undefined && art.budget !== undefined) {
    // geometry sanity: the image must fit the die
    if (art.entry + art.image.length > chip.memWords) {
      return { ok: false, error: `Image (entry ${art.entry} + ${art.image.length} words) does not fit the ${chip.memWords}-word die.` };
    }
  }

  const t: GqTrace = {
    chip: art.chip,
    entry: art.entry,
    image: art.image,
    initialMem: new Int32Array(chip.memWords),
    memWords: chip.memWords,
    budget: art.budget ?? GQ_LIMITS.maxTraceCycles,
    horizon: art.events.end[4],
    states: new Int32Array((art.events.end[4] + 1) * ROW),
    txCounts: new Uint32Array(art.events.end[4] + 1),
    steps: art.events.steps.map((s) => ({
      fromCycle: s[0], toCycle: s[1], pc: s[2], pcPost: s[3], opcode: s[4],
      mnemonic: s[5], retired: s[6] === 1, eregDeci: s[7],
    })),
    memWrites: art.events.memWrites,
    regWrites: art.events.regWrites,
    flagEvents: art.events.flagEvents,
    pinEvents: art.events.pinEvents,
    txEvents: art.events.txEvents,
    endState: art.events.end[0] as GqTrace["endState"],
    exitCode: art.events.end[1] === "null" ? null : Number(art.events.end[1]),
    fault: art.events.end[0] === "fault" ? "fault" : null,
    instrRetired: art.events.end[2],
    eregDeci: art.events.end[3],
    traceHash: "",
  };

  for (let i = 0; i < art.image.length; i++) t.initialMem[(art.entry + i) % chip.memWords] = art.image[i] | 0;

  rebuildMatrix(t);
  const folded = foldTraceHash(t);
  if (folded !== art.traceHash) {
    return {
      ok: false,
      error: `Trace hash mismatch: artifact says ${art.traceHash.slice(0, 12)}… but the events fold to ${folded.slice(0, 12)}… — the artifact was tampered with (or corrupted).`,
    };
  }
  t.traceHash = folded;
  return { ok: true, trace: t };
}

/** Rebuild the state matrix from the event stream (one chronological pass). */
function rebuildMatrix(t: GqTrace): void {
  const H = t.horizon;
  const regs = new Int32Array(16);
  const b0 = initialBoundary(t);
  regs.set(b0.regs);
  let pc = b0.pc;
  let flags = b0.flags;
  let pinsIn = 0, pinsOut = 0, eregDeci = 0, txCount = 0;

  const stepAtCycle = new Map<number, GqStep>();
  for (const s of t.steps) stepAtCycle.set(s.toCycle, s);

  const rwAt = new Map<number, Array<[number, number]>>();
  for (const [c, r, v] of t.regWrites) {
    if (!rwAt.has(c)) rwAt.set(c, []);
    rwAt.get(c)!.push([r, v]);
  }
  const flAt = new Map<number, [number, number, number, number]>();
  for (const f of t.flagEvents) flAt.set(f[0], [f[1], f[2], f[3], f[4]]);
  const peAt = new Map<number, Array<[number, number, number]>>();
  for (const [c, d, b, u] of t.pinEvents) {
    if (!peAt.has(c)) peAt.set(c, []);
    peAt.get(c)!.push([d, b, u]);
  }
  const txAt = new Map<number, number>();
  for (const [c] of t.txEvents) txAt.set(c, (txAt.get(c) ?? 0) + 1);

  writeRow(t.states, 0, { regs: Int32Array.from(regs), pc, flags, pinsIn, pinsOut, eregDeci, cycle: 0 }, 0, -1);
  t.txCounts[0] = 0;

  for (let c = 1; c <= H; c++) {
    const step = stepAtCycle.get(c);
    if (step) pc = step.pcPost;
    const rws = rwAt.get(c);
    if (rws) for (const [r, v] of rws) regs[r] = v | 0;
    const fl = flAt.get(c);
    if (fl) flags = fl;
    const pes = peAt.get(c);
    if (pes) for (const [d, b, u] of pes) {
      if (d === 1) pinsOut = u ? (pinsOut | (1 << b)) >>> 0 : (pinsOut & ~(1 << b)) >>> 0;
      else pinsIn = u ? (pinsIn | (1 << b)) >>> 0 : (pinsIn & ~(1 << b)) >>> 0;
    }
    const txs = txAt.get(c);
    if (txs) txCount += txs;
    if (step) eregDeci = step.eregDeci;

    writeRow(
      t.states, c,
      { regs: Int32Array.from(regs), pc, flags: [flags[0], flags[1], flags[2], flags[3]], pinsIn, pinsOut, eregDeci, cycle: c },
      step && step.retired ? 1 : 0,
      step ? step.opcode : -1
    );
    t.txCounts[c] = txCount;
  }
}

/** Pre-run boundary: zeros, SP at top of die, pc at entry (matches load()). */
function initialBoundary(t: GqTrace): BoundaryState {
  const regs = new Int32Array(16);
  regs[15] = t.memWords - 1;
  return { regs, pc: t.entry & (t.memWords - 1), flags: [0, 0, 0, 0], pinsIn: 0, pinsOut: 0, eregDeci: 0, cycle: 0 };
}

/** Verify a GTR-1 artifact end-to-end: fold check + golden-machine replay. */
export interface VerifyTraceResult {
  ok: boolean;
  hashOk: boolean;
  replayOk: boolean;
  detail: string;
}

export function verifyTrace(text: string, resolver: ChipResolver = builtinResolver): VerifyTraceResult {
  const parsed = parseTrace(text, resolver);
  if (!parsed.ok || !parsed.trace) {
    return { ok: false, hashOk: false, replayOk: false, detail: parsed.error ?? "unparseable" };
  }
  const t = parsed.trace;
  let chip: ChipDefinition;
  try {
    chip = resolver(t.chip);
  } catch (e) {
    return { ok: false, hashOk: true, replayOk: false, detail: `Unknown chip "${t.chip}" — cannot replay-verify.` };
  }
  const rec = recordTrace(chip, t.image, t.entry, { maxCycles: t.budget });
  if (!rec.ok || !rec.trace) {
    return { ok: false, hashOk: true, replayOk: false, detail: "Replay failed to record." };
  }
  const same = rec.trace.traceHash === t.traceHash;
  return {
    ok: same,
    hashOk: true,
    replayOk: same,
    detail: same
      ? `Replay reproduces the trace bit-exactly (hash ${t.traceHash.slice(0, 12)}…).`
      : `Replay diverges: fresh hash ${rec.trace.traceHash.slice(0, 12)}… ≠ artifact ${t.traceHash.slice(0, 12)}…`,
  };
}

/* ------------------------------- the executor ------------------------------ */

export interface GqStats {
  scanned: number;
  matched: number;
  horizon: number;
  resultHash: string;
  truncated?: boolean;
}

export type GqValue = number | string;

export type GqResult =
  | { kind: "select"; columns: string[]; rows: Array<{ cycle: number; values: GqValue[] }>; stats: GqStats }
  | { kind: "timeline"; label: string; points: Array<{ cycle: number; value: number }>; stats: GqStats }
  | { kind: "count"; what: string; value: number; stats: GqStats }
  | { kind: "heatmap"; key: string; buckets: Array<{ name: string; count: number }>; stats: GqStats }
  | { kind: "energy"; totalDeci: number; perMnemonic: Array<{ name: string; deci: number }>; cycles: number; stats: GqStats }
  | {
      kind: "diff"; a: number; b: number;
      regs: Array<{ reg: string; from: number; to: number }>;
      pc: { from: number; to: number };
      flags: { name: string; from: number; to: number }[];
      eregDeci: { from: number; to: number };
      pinsOut: { from: number; to: number };
      mem: Array<{ addr: number; from: number; to: number }>;
      stats: GqStats;
    }
  | { kind: "search"; op: string; label: string; cycle: number | null; value: number | null; stats: GqStats }
  | { kind: "watch"; labels: string[]; hits: Array<{ cycle: number; values: GqValue[] }>; stats: GqStats };

export interface GqRunResult {
  ok: boolean;
  results: GqResult[];
  errors: GqEngineError[];
}

/* ------------------------- row evaluation context -------------------------- */

/**
 * The evaluation context — one row at a time. Both data sources build it:
 * the trace executor (row N of the matrix) and the LiveProbe (the live
 * machine's current boundary). One evalExpr, two worlds, one semantics.
 */
interface RowCtx {
  /** Real cycle number (live: the machine's cycle). */
  cycle: number;
  /** Offset of this row inside `states`. */
  rowOff: number;
  states: Int32Array;
  txCount: number;
  exitCode: number | null;
  endState: GqTrace["endState"];
  isTerminal: boolean;
  /** The row's retired mnemonic ("" when none). */
  mnemonic: string;
  /** Memory value at this row's cycle (prebuilt index or live die). */
  mem: (addr: number) => number;
  memWords: number;
}

function evalConst(e: GqExpr): number | string | null {
  switch (e.kind) {
    case "int": return e.value;
    case "str": return e.value;
    case "unary": {
      const a = evalConst(e.a);
      if (a === null || typeof a === "string") return null;
      return e.op === "-" ? (-a) | 0 : a === 0 ? 1 : 0;
    }
    case "binary": {
      const a = evalConst(e.a);
      const b = evalConst(e.b);
      if (a === null || b === null) return null;
      if (typeof a === "string" || typeof b === "string") return null;
      return applyBin(e.op, a, b);
    }
    default: return null; // row-dependent
  }
}

function applyBin(op: string, a: number, b: number): number {
  switch (op) {
    case "+": return (a + b) | 0;
    case "-": return (a - b) | 0;
    case "*": return Math.imul(a, b) | 0;
    case "&": return (a & b) | 0;
    case "|": return (a | b) | 0;
    case "^": return (a ^ b) | 0;
    case "<<": return (a << (b & 31)) | 0;
    case ">>": return (a >> (b & 31)) | 0;
    case "==": return a === b ? 1 : 0;
    case "!=": return a !== b ? 1 : 0;
    case "<": return a < b ? 1 : 0;
    case "<=": return a <= b ? 1 : 0;
    case ">": return a > b ? 1 : 0;
    case ">=": return a >= b ? 1 : 0;
    case "and": return a !== 0 && b !== 0 ? 1 : 0;
    case "or": return a !== 0 || b !== 0 ? 1 : 0;
    default: return 0;
  }
}

function evalExpr(e: GqExpr, ctx: RowCtx): GqValue {
  switch (e.kind) {
    case "int": return e.value;
    case "str": return e.value;
    case "reg": return ctx.states[ctx.rowOff + R_REGS + e.index];
    case "flag": {
      const off = e.which === "z" ? R_FZ : e.which === "n" ? R_FN : e.which === "c" ? R_FC : R_FV;
      return ctx.states[ctx.rowOff + off];
    }
    case "ident": {
      switch (e.name) {
        case "cycle": return ctx.cycle;
        case "pc": return ctx.states[ctx.rowOff + R_PC];
        case "ereg": return ctx.states[ctx.rowOff + R_EREG_DECI]; // deci-nJ (integer-honest)
        case "retired": return ctx.states[ctx.rowOff + R_RETIRED];
        case "mnemonic": return ctx.mnemonic;
        case "halt": return ctx.isTerminal && ctx.endState === "halted" ? 1 : 0;
        case "fault": return ctx.isTerminal && ctx.endState === "fault" ? 1 : 0;
        case "exit": return ctx.exitCode ?? -1;
        case "tx": return ctx.txCount;
        case "pins_in": return ctx.states[ctx.rowOff + R_PINS_IN];
        case "pins_out": return ctx.states[ctx.rowOff + R_PINS_OUT];
        default: return 0;
      }
    }
    case "pinin":
    case "pinout": {
      const idx = evalExpr(e.index, ctx);
      const bit = typeof idx === "number" ? idx : -1;
      if (bit < 0 || bit > 63) return 0;
      const word = ctx.states[ctx.rowOff + (e.kind === "pinin" ? R_PINS_IN : R_PINS_OUT)];
      return bit < 32 ? (word >>> bit) & 1 : 0;
    }
    case "mem": {
      const idx = evalExpr(e.index, ctx);
      if (typeof idx !== "number") return 0;
      const addr = ((idx % ctx.memWords) + ctx.memWords) % ctx.memWords;
      return ctx.mem(addr);
    }
    case "unary": {
      const a = evalExpr(e.a, ctx);
      if (typeof a === "string") return 0;
      return e.op === "-" ? (-a) | 0 : a === 0 ? 1 : 0;
    }
    case "binary": {
      const a = evalExpr(e.a, ctx);
      const b = evalExpr(e.b, ctx);
      if (typeof a === "string" || typeof b === "string") {
        if (e.op === "==") return String(a) === String(b) ? 1 : 0;
        if (e.op === "!=") return String(a) !== String(b) ? 1 : 0;
        return 0;
      }
      return applyBin(e.op, a, b);
    }
  }
}

/** Prebuilt per-run indexes over the trace (shared by every statement). */
interface TraceIndexes {
  stepByCycle: Map<number, GqStep>;
  memByAddr: Map<number, Array<[number, number]>>;
}

function buildIndexes(t: GqTrace): TraceIndexes {
  const stepByCycle = new Map<number, GqStep>();
  for (const s of t.steps) stepByCycle.set(s.toCycle, s);
  const memByAddr = new Map<number, Array<[number, number]>>();
  for (const [c, a, v] of t.memWrites) {
    let list = memByAddr.get(a);
    if (!list) { list = []; memByAddr.set(a, list); }
    list.push([c, v]);
  }
  return { stepByCycle, memByAddr };
}

function memAtIndexed(t: GqTrace, idx: TraceIndexes, addr: number, cycle: number): number {
  const list = idx.memByAddr.get(addr);
  if (list) {
    // binary search: last write with cycle' ≤ cycle
    let lo = 0, hi = list.length - 1, best = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (list[mid][0] <= cycle) { best = mid; lo = mid + 1; } else hi = mid - 1;
    }
    if (best >= 0) return list[best][1];
  }
  return t.initialMem[addr];
}

/** Build the evaluation context for trace row `cycle`. */
function traceCtx(t: GqTrace, idx: TraceIndexes, cycle: number): RowCtx {
  const step = idx.stepByCycle.get(cycle);
  return {
    cycle,
    rowOff: cycle * ROW,
    states: t.states,
    txCount: t.txCounts[cycle],
    exitCode: t.exitCode,
    endState: t.endState,
    isTerminal: cycle === t.horizon && t.endState !== "running",
    mnemonic: step && step.retired ? step.mnemonic : "",
    mem: (addr) => memAtIndexed(t, idx, addr, cycle),
    memWords: t.memWords,
  };
}

type OverRange = { all: boolean; from?: GqExpr; to?: GqExpr } | undefined;

/** Range resolution: constant bounds; clamped to [0, horizon]. */
function resolveRange(over: OverRange, horizon: number): { from: number; to: number } {
  if (!over || over.all) return { from: 0, to: horizon };
  const f = evalConst(over.from!);
  const t = evalConst(over.to!);
  const from = typeof f === "number" ? Math.max(0, Math.floor(f)) : 0;
  const rawTo = typeof t === "number" ? Math.floor(t) : horizon;
  return { from, to: Math.min(horizon, Math.max(from, rawTo)) };
}

const hashRow = (r: { cycle: number; values: GqValue[] }) =>
  `${r.cycle}:${r.values.map((v) => (typeof v === "string" ? `"${v}"` : v)).join(",")}`;

/** The watch fire rule — the ONE algorithm shared by live probes and
 *  trace playback (this is what makes LIVE == PAST a theorem). */
function watchFires(values: GqValue[], last: GqValue[] | null, whereTruthy: boolean): boolean {
  if (last === null || !whereTruthy) return false;
  return values.some((v, i) => v !== last![i]);
}

/** Execute a checked program over a trace. Deterministic: same program +
 *  same trace → same results (including every resultHash). */
export function runQuery(t: GqTrace, sourceOrProgram: string | GqProgram): GqRunResult {
  let program: GqProgram;
  if (typeof sourceOrProgram === "string") {
    const c = compileGq(sourceOrProgram);
    if (!c.ok || !c.program) return { ok: false, results: [], errors: c.errors };
    program = c.program;
  } else {
    program = sourceOrProgram;
  }

  const idx = buildIndexes(t);
  const results: GqResult[] = [];
  const errors: GqEngineError[] = [];
  const H = t.horizon;

  const stats = (scanned: number, matched: number, truncated = false): GqStats => ({
    scanned, matched, horizon: H, truncated: truncated || undefined, resultHash: "",
  });

  const wherePasses = (stmt: { where?: GqExpr }, ctx: RowCtx): boolean => {
    const w = stmt.where ? evalExpr(stmt.where, ctx) : 1;
    return !(w === 0 || typeof w === "string");
  };

  for (const stmt of program.stmts) {
    switch (stmt.kind) {
      case "select": {
        const limit = stmt.limit ?? GQ_LIMITS.defaultSelectLimit;
        const every = stmt.every ?? 1;
        const { from, to } = resolveRange(stmt.over, H);
        const rows: Array<{ cycle: number; values: GqValue[] }> = [];
        let scanned = 0, matched = 0;
        for (let c = from; c <= to; c++) {
          scanned++;
          if (every > 1 && c % every !== 0) continue;
          const ctx = traceCtx(t, idx, c);
          if (!wherePasses(stmt, ctx)) continue;
          matched++;
          if (rows.length < limit) rows.push({ cycle: c, values: stmt.columns.map((e) => evalExpr(e, ctx)) });
        }
        const st = stats(scanned, matched, matched > rows.length);
        st.resultHash = sha256Hex(`select|${stmt.labels.join(",")}|${rows.map(hashRow).join(";")}`);
        results.push({ kind: "select", columns: stmt.labels, rows, stats: st });
        break;
      }
      case "timeline": {
        const every = stmt.every ?? 1;
        const { from, to } = resolveRange(stmt.over, H);
        const points: Array<{ cycle: number; value: number }> = [];
        let scanned = 0, matched = 0;
        for (let c = from; c <= to; c++) {
          scanned++;
          if (every > 1 && c % every !== 0) continue;
          const ctx = traceCtx(t, idx, c);
          if (!wherePasses(stmt, ctx)) continue;
          const v = evalExpr(stmt.value, ctx);
          if (typeof v === "string") continue;
          matched++;
          if (points.length < GQ_LIMITS.defaultTimelineLimit) points.push({ cycle: c, value: v });
        }
        const st = stats(scanned, matched, matched > points.length);
        st.resultHash = sha256Hex(`timeline|${stmt.label}|${points.map((p) => `${p.cycle}:${p.value}`).join(";")}`);
        results.push({ kind: "timeline", label: stmt.label, points, stats: st });
        break;
      }
      case "count": {
        const { from, to } = resolveRange(stmt.over, H);
        let value = 0, scanned = 0;
        for (let c = from; c <= to; c++) {
          scanned++;
          const ctx = traceCtx(t, idx, c);
          if (!wherePasses(stmt, ctx)) continue;
          switch (stmt.what) {
            case "retired": value += t.states[c * ROW + R_RETIRED]; break;
            case "cycles": value += 1; break;
            case "faults": value += t.endState === "fault" && c === H ? 1 : 0; break;
            case "txbytes": value += t.txCounts[c] - (c > 0 ? t.txCounts[c - 1] : 0); break;
          }
        }
        const st = stats(scanned, value);
        st.resultHash = sha256Hex(`count|${stmt.what}|${value}`);
        results.push({ kind: "count", what: stmt.what, value, stats: st });
        break;
      }
      case "heatmap": {
        const { from, to } = resolveRange(stmt.over, H);
        const counts = new Map<string, number>();
        let scanned = 0;
        const inRange = (c: number) => c >= from && c <= to;
        if (stmt.key === "mnemonic" || stmt.key === "opcode") {
          scanned = to - from + 1;
          for (const s of t.steps) {
            if (!inRange(s.toCycle) || !s.retired) continue;
            const ctx = traceCtx(t, idx, s.toCycle);
            if (!wherePasses(stmt, ctx)) continue;
            const k = stmt.key === "mnemonic" ? s.mnemonic : `0x${s.opcode.toString(16).padStart(2, "0")}`;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        } else if (stmt.key === "regwrite") {
          for (const [c, r] of t.regWrites) {
            if (!inRange(c)) continue;
            scanned = Math.max(scanned, c - from + 1);
            const ctx = traceCtx(t, idx, c);
            if (!wherePasses(stmt, ctx)) continue;
            counts.set(`r${r}`, (counts.get(`r${r}`) ?? 0) + 1);
          }
        } else if (stmt.key === "memwrite") {
          for (const [c, a] of t.memWrites) {
            if (!inRange(c)) continue;
            scanned = Math.max(scanned, c - from + 1);
            const ctx = traceCtx(t, idx, c);
            if (!wherePasses(stmt, ctx)) continue;
            const k = `mem[${a}]`;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        } else {
          for (const [c, d, b, u] of t.pinEvents) {
            if (!inRange(c)) continue;
            scanned = Math.max(scanned, c - from + 1);
            const ctx = traceCtx(t, idx, c);
            if (!wherePasses(stmt, ctx)) continue;
            const k = `${d === 1 ? "out" : "in"}${b}:${u ? "^" : "v"}`;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
        }
        const buckets = [...counts.entries()]
          .map(([name, count]) => ({ name, count }))
          .sort((x, y) => y.count - x.count || (x.name < y.name ? -1 : x.name > y.name ? 1 : 0));
        const st = stats(scanned, buckets.reduce((s, b) => s + b.count, 0));
        st.resultHash = sha256Hex(`heatmap|${stmt.key}|${buckets.map((b) => `${b.name}:${b.count}`).join(";")}`);
        results.push({ kind: "heatmap", key: stmt.key, buckets, stats: st });
        break;
      }
      case "energy": {
        const { from, to } = resolveRange(stmt.over, H);
        const perM = new Map<string, number>();
        let totalDeci = 0, cycles = 0, scanned = 0;
        for (let c = Math.max(1, from); c <= to; c++) {
          scanned++;
          const ctx = traceCtx(t, idx, c);
          if (!wherePasses(stmt, ctx)) continue;
          cycles++;
          const delta = t.states[c * ROW + R_EREG_DECI] - t.states[(c - 1) * ROW + R_EREG_DECI];
          totalDeci += delta;
          if (delta !== 0) {
            const s = idx.stepByCycle.get(c);
            const k = s && s.retired ? s.mnemonic : "?";
            perM.set(k, (perM.get(k) ?? 0) + delta);
          }
        }
        const perMnemonic = [...perM.entries()]
          .map(([name, deci]) => ({ name, deci }))
          .sort((x, y) => y.deci - x.deci || (x.name < y.name ? -1 : 1));
        const st = stats(scanned, cycles);
        st.resultHash = sha256Hex(`energy|${totalDeci}|${perMnemonic.map((p) => `${p.name}:${p.deci}`).join(";")}`);
        results.push({ kind: "energy", totalDeci, perMnemonic, cycles, stats: st });
        break;
      }
      case "diff": {
        const av = evalConst(stmt.a);
        const bv = evalConst(stmt.b);
        if (typeof av !== "number" || typeof bv !== "number") {
          errors.push({ code: "GQ-E13", message: "diff bounds must be constant expressions (numbers only).", line: stmt.pos.line, col: stmt.pos.col });
          continue;
        }
        if (av < 0 || av > H || bv < 0 || bv > H) {
          errors.push({ code: "GQ-E13", message: `diff cycles ${av} / ${bv} out of trace horizon 0..${H}.`, line: stmt.pos.line, col: stmt.pos.col });
          continue;
        }
        const A = stateAt(t, av);
        const B = stateAt(t, bv);
        const regs: Array<{ reg: string; from: number; to: number }> = [];
        for (let r = 0; r < 16; r++) {
          if (A.regs[r] !== B.regs[r]) regs.push({ reg: `r${r}`, from: A.regs[r], to: B.regs[r] });
        }
        const flags: { name: string; from: number; to: number }[] = [];
        const fl: Array<[string, boolean, boolean]> = [
          ["z", A.flags.z, B.flags.z], ["n", A.flags.n, B.flags.n],
          ["c", A.flags.c, B.flags.c], ["v", A.flags.v, B.flags.v],
        ];
        for (const [n, x, y] of fl) if (x !== y) flags.push({ name: n, from: x ? 1 : 0, to: y ? 1 : 0 });
        const touchedAddrs = new Set<number>();
        for (const [addr] of A.memChanged) touchedAddrs.add(addr);
        for (const [addr] of B.memChanged) touchedAddrs.add(addr);
        const mem: Array<{ addr: number; from: number; to: number }> = [];
        for (const addr of touchedAddrs) {
          const from = memOf(t, addr, av);
          const to = memOf(t, addr, bv);
          if (from !== to) mem.push({ addr, from, to });
        }
        mem.sort((x, y) => x.addr - y.addr);
        const st = stats(2, 2);
        st.resultHash = sha256Hex(`diff|${av}|${bv}|${JSON.stringify({ regs, flags, mem })}`);
        results.push({
          kind: "diff", a: av, b: bv, regs,
          pc: { from: A.pc, to: B.pc },
          flags, eregDeci: { from: A.eregDeci, to: B.eregDeci },
          pinsOut: { from: A.pinsOut, to: B.pinsOut },
          mem, stats: st,
        });
        break;
      }
      case "search": {
        const { from, to } = resolveRange(stmt.over, H);
        let scanned = 0;
        let hit: { cycle: number; value: number } | null = null;
        for (let c = from; c <= to; c++) {
          scanned++;
          const ctx = traceCtx(t, idx, c);
          if (!wherePasses(stmt, ctx)) continue;
          const v = evalExpr(stmt.value, ctx);
          if (typeof v === "string") continue;
          if (stmt.op === "first") {
            if (v !== 0 && !hit) hit = { cycle: c, value: v };
          } else if (stmt.op === "last") {
            if (v !== 0) hit = { cycle: c, value: v };
          } else if (stmt.op === "argmax") {
            if (!hit || v > hit.value) hit = { cycle: c, value: v };
          } else if (stmt.op === "argmin") {
            if (!hit || v < hit.value) hit = { cycle: c, value: v };
          }
        }
        const st = stats(scanned, hit ? 1 : 0);
        st.resultHash = sha256Hex(`search|${stmt.op}|${stmt.label}|${hit ? `${hit.cycle}:${hit.value}` : "null"}`);
        results.push({ kind: "search", op: stmt.op, label: stmt.label, cycle: hit?.cycle ?? null, value: hit?.value ?? null, stats: st });
        break;
      }
      case "watch": {
        const hits = runWatchRows(t, idx, stmt, 0, H);
        const st = stats(H + 1, hits.length);
        st.resultHash = sha256Hex(`watch|${stmt.labels.join(",")}|${hits.map(hashRow).join(";")}`);
        results.push({ kind: "watch", labels: stmt.labels, hits, stats: st });
        break;
      }
    }
  }

  return { ok: errors.length === 0, results, errors };
}

/** Memory value at end of cycle N (linear — used by diff/stateAt paths). */
function memOf(t: GqTrace, addr: number, cycle: number): number {
  let value: number | null = null;
  for (const [c, a, v] of t.memWrites) {
    if (c > cycle) break;
    if (a === addr) value = v;
  }
  return value === null ? t.initialMem[addr] : value;
}

/** The watch algorithm over recorded rows — the PAST half of LIVE == PAST. */
export function runWatchRows(
  t: GqTrace,
  idx: TraceIndexes,
  stmt: Extract<GqStmt, { kind: "watch" }>,
  from: number,
  to: number
): Array<{ cycle: number; values: GqValue[] }> {
  const limit = stmt.limit ?? GQ_LIMITS.defaultWatchLimit;
  const hits: Array<{ cycle: number; values: GqValue[] }> = [];
  let last: GqValue[] | null = null;
  for (let c = from; c <= to && hits.length < limit; c++) {
    const ctx = traceCtx(t, idx, c);
    const values = stmt.columns.map((e) => evalExpr(e, ctx));
    const w = stmt.where ? evalExpr(stmt.where, ctx) : 1;
    const whereTruthy = !(w === 0 || typeof w === "string");
    if (watchFires(values, last, whereTruthy)) hits.push({ cycle: c, values: [...values] });
    last = values;
  }
  return hits;
}

/* ------------------------------- live probes ------------------------------- */

/** What a LiveProbe sees of a recording run. */
export interface LiveView {
  machine: Machine;
  chip: ChipDefinition;
  initialMem: Int32Array;
  memWrites: Array<[number, number, number]>;
  memWords: number;
  txTotal: number;
  lastStep: GqStep | null;
}

/**
 * A LiveProbe evaluates a watch plan at every instruction boundary of a
 * running machine — the LIVE half of OBSERVE. The fire rule is the shared
 * `watchFires` (baseline at the pre-run state, then every boundary), so a
 * probe's hits during a live run are EXACTLY the hits the same plan yields
 * over the recorded trace: LIVE == PAST, provable and proven.
 */
export class LiveProbe {
  private last: GqValue[] | null = null;
  private view: LiveView | null = null;
  private row = new Int32Array(ROW);
  readonly hits: Array<{ cycle: number; values: GqValue[] }> = [];
  constructor(
    public readonly plan: Extract<GqStmt, { kind: "watch" }>,
    private readonly limit: number = plan.limit ?? GQ_LIMITS.defaultWatchLimit
  ) {}

  attachView(view: LiveView): void {
    this.view = view;
  }

  /** Evaluate the current machine boundary (called by the recorder). */
  observeBoundary(view: LiveView): void {
    if (this.hits.length >= this.limit) return;
    const m = view.machine;
    const b: BoundaryState = {
      regs: Int32Array.from(m.regs),
      pc: m.pc,
      flags: [m.flags.z ? 1 : 0, m.flags.n ? 1 : 0, m.flags.c ? 1 : 0, m.flags.v ? 1 : 0],
      pinsIn: m.pinsIn >>> 0,
      pinsOut: m.pinsOut >>> 0,
      eregDeci: Math.round(m.ereg * 10),
      cycle: m.cycle,
    };
    const step = view.lastStep;
    const retiredHere = step && step.retired && step.toCycle === m.cycle ? 1 : 0;
    const opcodeHere = step && step.toCycle === m.cycle ? step.opcode : -1;
    writeRow(this.row, 0, b, retiredHere, opcodeHere);
    const isTerminal = m.state !== "running" && m.state !== "idle";
    const ctx: RowCtx = {
      cycle: m.cycle,
      rowOff: 0,
      states: this.row,
      txCount: view.txTotal,
      exitCode: m.exitCode,
      endState:
        m.state === "halted" ? "halted" :
        m.state === "fault" ? "fault" :
        m.state === "breakpoint" ? "breakpoint" : "running",
      isTerminal,
      mnemonic: step && step.retired && step.toCycle === m.cycle ? step.mnemonic : "",
      mem: (addr) => {
        // live die: current machine memory (writes already landed)
        return m.mem[addr] | 0;
      },
      memWords: view.memWords,
    };
    const values = this.plan.columns.map((e) => evalExpr(e, ctx));
    const w = this.plan.where ? evalExpr(this.plan.where, ctx) : 1;
    const whereTruthy = !(w === 0 || typeof w === "string");
    if (watchFires(values, this.last, whereTruthy)) {
      this.hits.push({ cycle: m.cycle, values: [...values] });
    }
    this.last = values;
  }
}
