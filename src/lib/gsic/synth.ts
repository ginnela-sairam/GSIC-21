/**
 * ============================================================================
 *  GSIC-21 · SYNTH — GSY-1: GSL → Synthesizable Verilog (types & catalog)
 * ============================================================================
 *  Iteration 13 "SYNTH" — the bridge to physical silicon.
 *
 *  THE CONTRACT (frozen):
 *    A GSIC chip designed in GSL (or the frozen built-ins) is emitted as ONE
 *    synthesizable Verilog-2001 module — gsic_core_<NAME> — implementing the
 *    AISC-1 "PRAGATI" ISA bit-exactly against the golden model
 *    (src/lib/gsic/simulator.ts). The emitted netlist is then:
 *      1. SYNTHESIZABLE  — proven by Yosys (hierarchy/proc/opt/memory/stat),
 *      2. TWIN-PROVEN    — proven by SAT bounded model checking that running
 *          the real program image retires with EXACTLY the architectural
 *          state the TypeScript golden model computed (per-signal
 *          `sat -prove` queries, with tamper negative-controls), and
 *      3. FLASHABLE      — an FPGA bring-up kit (top wrapper, .pcf template,
 *          Makefile, Yosys script) targets iCE40/ECP5 boards.
 *
 *  MICROARCHITECTURE (the honest one):
 *    - Multicycle in-order core: FETCH (decode + 1-cycle execute) → EXEC
 *      (multi-cycle base instructions) → SLEEP → XINS (extension window).
 *    - Wall-clock == architectural cycle for every non-SLEEP instruction
 *      (each instruction occupies exactly `cycles` clock edges; SLEEP n
 *      occupies n edges and charges n cycles at 0.1 nJ each).
 *    - Energy is accounted in 0.1 nJ (deci-nJ) integer units — RDER reads
 *      (deci + 5) / 10, matching Math.round of the golden model.
 *    - CYCLE / EREG / RETIRED are charged at RETIREMENT, never on fault —
 *      exactly like the golden model.
 *    - The ISA tables (latency, energy) are emitted from isa-spec.ts — the
 *      single source of truth drives both the simulator and the silicon.
 *
 *  XINS LOWERING (three paths, honestly labeled):
 *    1. CURATED silicon models for the frozen seed extension packs
 *       (PRAGATI-G1 CRC8/SENS/PACK, ARYABHATA-G1 MULH/SQRT/POPC/CLZ/BSWAP,
 *       GAGAN-C1 SYNC/PKTIN/ACTOUT/TELEM) — hand-designed hardware,
 *       bit-exactly matched, each proven by the twin proofs.
 *    2. AUTO-LOWERED combinational hardware for loop-free GSL bodies
 *       (SSA lowering with read-after-write forwarding, fault accumulation,
 *       memory/pin guard checks — the general path, exercised by the
 *       SYNTH-PROOF-1 reference chip).
 *    3. REFUSED with a frozen diagnostic when a body needs constructs v1
 *       does not lower (loops in non-curated bodies, aliasing memory
 *       read-after-write, division by non-literal, multi-emit bandwidth).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { INSTRUCTIONS, type ChipDefinition } from "./isa-spec";
import type { CheckedChip, Expr, Stmt } from "./gsl-ast";
import { compileGsl } from "./gsl";
import { Machine } from "./simulator";

/* Re-exported for emitProofTop (defined here so tests/tools can build goldens). */
export interface GoldenTrace {
  regs: number[];
  pc: number;
  flags: { z: boolean; n: boolean; c: boolean; v: boolean };
  cycle: number;
  retired: number;
  halted: boolean;
  brk: boolean;
  exitCode: number | null;
  faultCode: number;
  pinsOut: number;
  txBytes: number[];
  txHash: number;
  txCount: number;
  eregDeci: number;
}

/* -------------------------------------------------------------------------
 *  Formats & identity
 * ---------------------------------------------------------------------- */

export const GSY_FORMAT = "GSY-1";
export const SYNTH_TOOL = "GSIC-21 SYNTH 1.0";
export const GSY_AUTHORS = ["Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)", "Z.AI"];
export const GSY_LICENSE = "Apache-2.0";

/** Verilog generation format tag (stamped in every emitted file). */
export const GSY_VERILOG_TAG = "gsic-gsy-v1";

/* -------------------------------------------------------------------------
 *  Frozen diagnostic catalog — GSY-E01..GSY-E12
 * ---------------------------------------------------------------------- */

export const GSY_ERRORS = {
  "GSY-E01": "unknown chip geometry (memory words must be a power of two, 256..16384)",
  "GSY-E02": "chip has no extension at XINS slot (unbound xcode cannot be lowered)",
  "GSY-E03": "extension body references 'ereg' (float-nJ reads are not lowered in GSY-1; use RDER)",
  "GSY-E04": "extension body uses a while/repeat loop (loops require a curated model or FSM lowering, planned iteration 15)",
  "GSY-E05": "TypeScript-behavior extension has no silicon source and no curated model",
  "GSY-E06": "extension body writes memory more than once (single write port in GSY-1)",
  "GSY-E07": "memory read may alias an earlier write in the same body (read-after-write forwarding is not statically provable)",
  "GSY-E08": "division or modulo by a non-literal divisor (a zero divisor cannot be guarded in expression lowering)",
  "GSY-E09": "extension body emits more than one byte (one tx port, one byte per retirement in GSY-1)",
  "GSY-E10": "pin index expression is not statically bounded (variable pin indices need a curated model)",
  "GSY-E11": "chip register identifier is not lowerable to a Verilog identifier",
  "GSY-E12": "curated model signature mismatch (declared cycles/energy disagree with the frozen silicon model)",
} as const;

export type GsyCode = keyof typeof GSY_ERRORS;

export interface SynthDiagnostic {
  code: GsyCode;
  message: string;
  /** GSL source line when the subject came from GSL (1-based), else 0. */
  line: number;
  subject: string;
}

/* -------------------------------------------------------------------------
 *  Fault codes — the silicon fault catalog (GSY-FC-1)
 *  The golden model faults with a message string; silicon faults with a
 *  code. The mapping is frozen; twin proofs compare code + pc + state.
 * ---------------------------------------------------------------------- */

export const GSY_FAULT_CODES = {
  0: "running (no fault)",
  1: "illegal opcode",
  2: "division by zero",
  3: "modulo by zero",
  4: "memory address out of range",
  5: "stack overflow (PSH below word 0)",
  6: "stack underflow (POP above the die)",
  7: "input pin does not exist",
  8: "output pin does not exist",
  9: "XINS slot not bound on this chip",
  10: "GSL extension fault",
  11: "XINS internal error",
} as const;

/** Map a golden-model fault message to the silicon fault code. */
export function faultCodeFromFault(fault: string | null): number {
  if (fault === null) return 0;
  if (fault.startsWith("Illegal opcode")) return 1;
  if (fault.startsWith("Division by zero")) return 2;
  if (fault.startsWith("Modulo by zero")) return 3;
  if (fault.includes("out of range")) return 4;
  if (fault.startsWith("Stack overflow")) return 5;
  if (fault.startsWith("Stack underflow")) return 6;
  if (fault.includes("Input pin") && fault.includes("does not exist")) return 7;
  if (fault.includes("Output pin") && fault.includes("does not exist")) return 8;
  if (fault.includes("does not bind extension opcode")) return 9;
  if (fault.startsWith("GSL") || fault.includes("faulted") || fault.includes("SQRT of a negative")) return 10;
  if (fault.includes("internal error")) return 11;
  return 10; // any GSL-context fault maps to the GSL fault code
}

/* -------------------------------------------------------------------------
 *  The synthesizable chip model (what the emitter consumes)
 * ---------------------------------------------------------------------- */

/** One XINS extension, ready for silicon. */
export interface SynthExtension {
  /** XINS slot 0..15. */
  slot: number;
  /** Upper-case extension name (e.g. "MULH"). */
  name: string;
  /** Declared latency in cycles (charged at retirement). */
  cycles: number;
  /** Declared energy in nJ (charged at retirement). */
  energy: number;
  /** Lowering path chosen for this extension. */
  path: "curated" | "auto";
  /** Curated model key (path === "curated"): "CHIP|NAME". */
  curated?: string;
  /** GSL body statements (path === "auto"). */
  body?: Stmt[];
  /** Source line of the declaration (diagnostics), 0 for built-ins. */
  line: number;
}

/** A chip, lowered to exactly what silicon needs. */
export interface SynthChip {
  /** Chip name (upper case, e.g. "PRAGATI-G1"). */
  name: string;
  /** Verilog-safe identifier (e.g. "PRAGATI_G1"). */
  ident: string;
  desc: string;
  memWords: number;
  pinsInCount: number;
  pinsOutCount: number;
  regs: { name: string; ident: string; width: 8 | 16 | 32; init: number }[];
  extensions: SynthExtension[];
  /** True when the SENS LCG register must exist (PRAGATI-G1). */
  hasSens: boolean;
  /** True when the SQRT search FSM must exist (ARYABHATA-G1). */
  hasSqrt: boolean;
  origin: "builtin" | "gsl";
}

/* -------------------------------------------------------------------------
 *  Curated silicon models — the frozen seed packs
 *  Keyed "CHIP|EXT". Each model's declared (cycles, energy) MUST match the
 *  chip definition or the emitter refuses (GSY-E12).
 * ---------------------------------------------------------------------- */

export interface CuratedModel {
  /** Declared cycles the model is pinned to. */
  cycles: number;
  /** Declared energy (nJ) the model is pinned to. */
  energy: number;
  /** Human note shown in the report. */
  note: string;
}

export const CURATED_MODELS: Record<string, CuratedModel> = {
  // PRAGATI-G1 — the Iteration-1 demo pack (TypeScript behaviors, curated silicon)
  "PRAGATI-G1|CRC8": { cycles: 1, energy: 2, note: "combinational reflected CRC-8 (poly 0x8C), 8 unrolled fold steps" },
  "PRAGATI-G1|SENS": { cycles: 2, energy: 3, note: "LCG register (seed 0x2EC911A7, reset with the machine), sample = (state>>>16) mod span" },
  "PRAGATI-G1|PACK": { cycles: 1, energy: 1, note: "wire concat {rs[15:0], rt[15:0]}" },
  // ARYABHATA-G1 — the math pack
  "ARYABHATA-G1|MULH": { cycles: 4, energy: 4, note: "signed 32x32 multiply, high word (64-bit product wire)" },
  "ARYABHATA-G1|SQRT": { cycles: 16, energy: 9, note: "digit-by-digit restoring isqrt FSM, one bit-pair probe per clock, exactly 16 clocks" },
  "ARYABHATA-G1|POPC": { cycles: 1, energy: 1, note: "combinational 32-bit population count (function loop, unrolled)" },
  "ARYABHATA-G1|CLZ": { cycles: 1, energy: 1, note: "combinational count-leading-zeros (function loop, unrolled)" },
  "ARYABHATA-G1|BSWAP": { cycles: 1, energy: 1, note: "byte lane rewire" },
  // GAGAN-C1 — the CMIO pack
  "GAGAN-C1|SYNC": { cycles: 2, energy: 2, note: "phase delta from the latched pre-window cycle counter" },
  "GAGAN-C1|PKTIN": { cycles: 3, energy: 3, note: "LCG packet seed step + live sensor nibble + telemetry noise nibble" },
  "GAGAN-C1|ACTOUT": { cycles: 2, energy: 2, note: "actuator bank drive from rt bits 5:0 + deadline capture" },
  "GAGAN-C1|TELEM": { cycles: 1, energy: 1, note: "snapshot word {pins_out[7:0], cycle[15:0]}" },
};

/* -------------------------------------------------------------------------
 *  Helpers
 * ---------------------------------------------------------------------- */

/** ceil(log2(x)) for powers of two ≥ 1. */
export function clog2(x: number): number {
  if (x < 1) throw new Error(`GSY: clog2 of ${x}`);
  let n = 0;
  while (1 << n < x) n++;
  return n;
}

/** Verilog-safe identifier: upper-case, [A-Z0-9_] only. */
export function verilogIdent(name: string): string {
  const id = name.toUpperCase().replace(/[^A-Z0-9_]/g, "_");
  if (!/^[A-Z_]/.test(id)) return `X_${id}`;
  return id;
}

function checkGeometry(memWords: number, diags: SynthDiagnostic[], subject: string): boolean {
  const pow2 = memWords >= 256 && memWords <= 16384 && (memWords & (memWords - 1)) === 0;
  if (!pow2) {
    diags.push({
      code: "GSY-E01",
      message: `${subject}: memWords=${memWords} (need a power of two in 256..16384)`,
      line: 0,
      subject,
    });
    return false;
  }
  return true;
}

/* -------------------------------------------------------------------------
 *  Chip builders
 * ---------------------------------------------------------------------- */

/**
 * Build a SynthChip from a semantic-checked GSL chip.
 * Curated models take precedence for the frozen seed packs; loop-free bodies
 * auto-lower; anything else is refused with a frozen diagnostic.
 */
export function buildSynthChipFromChecked(checked: CheckedChip): { chip?: SynthChip; diagnostics: SynthDiagnostic[] } {
  const diagnostics: SynthDiagnostic[] = [];
  if (!checkGeometry(checked.memWords, diagnostics, checked.name)) {
    return { diagnostics };
  }

  const chipName = checked.name;
  const extensions: SynthExtension[] = [];
  let hasSens = false;
  let hasSqrt = false;

  for (const x of checked.xins) {
    const curatedKey = `${chipName}|${x.name}`;
    const curated = CURATED_MODELS[curatedKey];
    if (curated) {
      if (curated.cycles !== x.cycles || curated.energy !== x.energy) {
        diagnostics.push({
          code: "GSY-E12",
          message: `${curatedKey}: declaration says cycles=${x.cycles} energy=${x.energy}, curated silicon model is pinned to cycles=${curated.cycles} energy=${curated.energy}`,
          line: 0,
          subject: curatedKey,
        });
        continue;
      }
      extensions.push({
        slot: x.slot,
        name: x.name,
        cycles: x.cycles,
        energy: x.energy,
        path: "curated",
        curated: curatedKey,
        line: 0,
      });
      if (x.name === "SENS") hasSens = true;
      if (x.name === "SQRT") hasSqrt = true;
      continue;
    }
    // Auto-lowering: analyze the body (loops, ereg reads, multi-writes…)
    const bodyDiags = analyzeBody(x.body, x.name);
    if (bodyDiags.length > 0) {
      diagnostics.push(...bodyDiags.map((d) => ({ ...d, subject: `${chipName}|${x.name}` })));
      continue;
    }
    extensions.push({
      slot: x.slot,
      name: x.name,
      cycles: x.cycles,
      energy: x.energy,
      path: "auto",
      body: x.body,
      line: 0,
    });
  }

  if (diagnostics.length > 0) return { diagnostics };

  return {
    chip: {
      name: chipName,
      ident: verilogIdent(chipName),
      desc: checked.desc,
      memWords: checked.memWords,
      pinsInCount: checked.pinsInCount,
      pinsOutCount: checked.pinsOutCount,
      regs: checked.regs.map((r) => ({
        name: r.name,
        ident: `cr_${verilogIdent(r.name)}`,   // lowercase cr_ prefix — the curated silicon arms speak this ident
        width: r.width,
        init: r.init | 0,
      })),
      extensions,
      hasSens,
      hasSqrt,
      origin: "gsl",
    },
    diagnostics,
  };
}

/** Build a SynthChip from a GSL source text (parse + check + lower). */
export function buildSynthChipFromGsl(source: string): { chip?: SynthChip; diagnostics: SynthDiagnostic[] } {
  const res = compileGsl(source);
  if (!res.checked) {
    return {
      diagnostics: res.errors.map((e) => ({
        code: "GSY-E11" as GsyCode,
        message: `GSL did not compile: ${e.message}`,
        line: e.line,
        subject: "gsl-source",
      })),
    };
  }
  return buildSynthChipFromChecked(res.checked);
}

/**
 * Build a SynthChip from a built-in TypeScript-defined chip (e.g. the frozen
 * PRAGATI-G1). Every extension must have a curated silicon model — a
 * TypeScript closure has no silicon source (GSY-E05).
 */
export function buildSynthChipFromDefinition(chip: ChipDefinition): { chip?: SynthChip; diagnostics: SynthDiagnostic[] } {
  const diagnostics: SynthDiagnostic[] = [];
  if (!checkGeometry(chip.memWords, diagnostics, chip.name)) {
    return { diagnostics };
  }
  const extensions: SynthExtension[] = [];
  let hasSens = false;
  let hasSqrt = false;

  for (const ext of chip.extensions.values()) {
    const curatedKey = `${chip.name}|${ext.name}`;
    const curated = CURATED_MODELS[curatedKey];
    if (!curated) {
      diagnostics.push({
        code: "GSY-E05",
        message: `${curatedKey}: TypeScript-behavior extension has no curated silicon model — behavior closures cannot be synthesized`,
        line: 0,
        subject: curatedKey,
      });
      continue;
    }
    if (curated.cycles !== ext.cycles || curated.energy !== ext.nanoJoules) {
      diagnostics.push({
        code: "GSY-E12",
        message: `${curatedKey}: definition says cycles=${ext.cycles} energy=${ext.nanoJoules}, curated silicon model is pinned to cycles=${curated.cycles} energy=${curated.energy}`,
        line: 0,
        subject: curatedKey,
      });
      continue;
    }
    extensions.push({
      slot: ext.xcode,
      name: ext.name,
      cycles: ext.cycles,
      energy: ext.nanoJoules,
      path: "curated",
      curated: curatedKey,
      line: 0,
    });
    if (ext.name === "SENS") hasSens = true;
    if (ext.name === "SQRT") hasSqrt = true;
  }

  if (diagnostics.length > 0) return { diagnostics };

  return {
    chip: {
      name: chip.name,
      ident: verilogIdent(chip.name),
      desc: chip.desc,
      memWords: chip.memWords,
      pinsInCount: chip.pinsInCount,
      pinsOutCount: chip.pinsOutCount,
      regs: chip.regs.map((r) => ({
        name: r.name,
        ident: `cr_${verilogIdent(r.name)}`,   // lowercase cr_ prefix — the curated silicon arms speak this ident
        width: r.width,
        init: r.init | 0,
      })),
      extensions,
      hasSens,
      hasSqrt,
      origin: chip.origin,
    },
    diagnostics,
  };
}

/* -------------------------------------------------------------------------
 *  Static body analysis for the auto-lowering path
 * ---------------------------------------------------------------------- */

/** Literal integer value of an expression, if statically known. */
export function literalOf(e: Expr): number | null {
  if (e.kind === "int") return e.value;
  if (e.kind === "unary" && e.op === "-") {
    const v = literalOf(e.expr);
    return v === null ? null : -v;
  }
  return null;
}

/** True when the expression can never be negative (statically, conservatively false). */
function provablyNonNegative(e: Expr): boolean {
  if (e.kind === "int") return e.value >= 0;
  if (e.kind === "binary" && (e.op === "&" || e.op === "|" || e.op === "^" || e.op === ">>>")) return true;
  if (e.kind === "slice") return true;
  if (e.kind === "call" && e.fn === "zext") return true;
  return false;
}

/**
 * Conservative static analysis of a loop-free GSL body:
 *   - reject while/repeat                    (GSY-E04)
 *   - reject `ereg` reads                    (GSY-E03)
 *   - reject >1 memory write                 (GSY-E06)
 *   - reject memory read that may alias an earlier write (GSY-E07)
 *   - reject / or % by non-literal           (GSY-E08)
 *   - reject >1 emit                         (GSY-E09)
 *   - reject variable pin indices            (GSY-E10)
 */
export function analyzeBody(body: Stmt[], extName: string): SynthDiagnostic[] {
  const diags: SynthDiagnostic[] = [];
  let memWrites = 0;
  let emits = 0;

  const walkExpr = (e: Expr, afterMemWrite: boolean): void => {
    switch (e.kind) {
      case "int":
      case "name":
        if (e.kind === "name" && e.name === "ereg") {
          diags.push({ code: "GSY-E03", message: `${extName}: body reads 'ereg' (float nJ) — not lowered in GSY-1`, line: e.line, subject: extName });
        }
        return;
      case "unary":
        walkExpr(e.expr, afterMemWrite);
        return;
      case "binary": {
        walkExpr(e.left, afterMemWrite);
        walkExpr(e.right, afterMemWrite);
        if (e.op === "/" || e.op === "%") {
          const div = literalOf(e.right);
          if (div === null || div === 0) {
            diags.push({ code: "GSY-E08", message: `${extName}: division/modulo by non-literal (or zero) divisor cannot be guarded in expression lowering`, line: e.line, subject: extName });
          }
        }
        return;
      }
      case "ternary":
        walkExpr(e.cond, afterMemWrite);
        walkExpr(e.then, afterMemWrite);
        walkExpr(e.other, afterMemWrite);
        return;
      case "slice":
        walkExpr(e.expr, afterMemWrite);
        return;
      case "call":
        e.args.forEach((a) => walkExpr(a, afterMemWrite));
        return;
      case "mem": {
        walkExpr(e.index, afterMemWrite);
        if (afterMemWrite) {
          const idx = literalOf(e.index);
          if (idx === null) {
            diags.push({ code: "GSY-E07", message: `${extName}: memory read after a write with a non-literal index — aliasing cannot be statically ruled out`, line: e.line, subject: extName });
          }
        }
        return;
      }
      case "pin_in":
      case "pin_out": {
        const idx = literalOf(e.index);
        if (idx === null) {
          diags.push({ code: "GSY-E10", message: `${extName}: variable pin index — needs a curated model in GSY-1`, line: e.line, subject: extName });
        } else {
          walkExpr(e.index, afterMemWrite);
        }
        return;
      }
    }
  };

  const walkStmt = (s: Stmt): { memWrote: boolean } => {
    let memWrote = false;
    switch (s.kind) {
      case "assign": {
        if (s.target.kind === "mem") {
          memWrites++;
          memWrote = true;
          if (memWrites > 1) {
            diags.push({ code: "GSY-E06", message: `${extName}: body writes memory more than once (single write port in GSY-1)`, line: s.line, subject: extName });
          }
          walkExpr(s.target.index, false);
          walkExpr(s.expr, false);
        } else if (s.target.kind === "pin_out") {
          const idx = literalOf(s.target.index);
          if (idx === null) {
            diags.push({ code: "GSY-E10", message: `${extName}: variable pin write index — needs a curated model in GSY-1`, line: s.line, subject: extName });
          }
          walkExpr(s.expr, false);
        } else {
          walkExpr(s.expr, false);
        }
        return { memWrote };
      }
      case "let":
        walkExpr(s.expr, false);
        return { memWrote };
      case "if": {
        const t = s.then.map(walkStmt).some((r) => r.memWrote);
        const o = (s.other ?? []).map(walkStmt).some((r) => r.memWrote);
        walkExpr(s.cond, false);
        return { memWrote: t || o };
      }
      case "while":
      case "repeat":
        diags.push({ code: "GSY-E04", message: `${extName}: loop bodies need a curated model (FSM lowering is planned for a future iteration)`, line: s.line, subject: extName });
        return { memWrote };
      case "emit":
        emits++;
        if (emits > 1) {
          diags.push({ code: "GSY-E09", message: `${extName}: more than one emit per body (one tx byte per retirement in GSY-1)`, line: s.line, subject: extName });
        }
        walkExpr(s.expr, false);
        return { memWrote };
      case "fault":
        return { memWrote };
    }
  };

  // First pass: structure (loops, emits, writes) — walk with mem-write tracking
  let wroteMem = false;
  for (const s of body) {
    const r = walkStmt(s);
    wroteMem = wroteMem || r.memWrote;
  }
  // Second pass: expression-level checks with aliasing awareness
  const walkAgain = (stmts: Stmt[], after: boolean) => {
    let a = after;
    for (const s of stmts) {
      if (s.kind === "assign" && s.target.kind === "mem") {
        walkExpr(s.expr, a);
        a = true;
      } else if (s.kind === "if") {
        walkExpr(s.cond, a);
        walkAgain(s.then, a);
        walkAgain(s.other ?? [], a);
      } else if (s.kind === "assign" || s.kind === "let" || s.kind === "emit") {
        const e = s.kind === "assign" ? s.expr : s.kind === "let" ? s.expr : (s as { expr: Expr }).expr;
        walkExpr(e, a);
      }
    }
  };
  walkAgain(body, false);
  void provablyNonNegative;
  return diags;
}

/* -------------------------------------------------------------------------
 *  The ISA tables (single source of truth: isa-spec.ts drives silicon)
 * ---------------------------------------------------------------------- */

/** Base-ISA latency + energy per opcode — emitted into the Verilog. */
export function isaTable(): { mnemonic: string; opcode: number; cycles: number; nanoJoules: number }[] {
  return INSTRUCTIONS.map((i) => ({ mnemonic: i.mnemonic, opcode: i.opcode, cycles: i.cycles, nanoJoules: i.nanoJoules }));
}

/** mnemonics that execute on the FETCH edge (single-cycle). */
export const FETCH_EXEC_MNEMONICS = new Set(
  INSTRUCTIONS.filter((i) => i.cycles === 1 && i.mnemonic !== "SLEEP" && i.mnemonic !== "XINS").map((i) => i.mnemonic),
);

/** mnemonics that go through the EXEC stage (multi-cycle base instructions). */
export const EXEC_STAGE_MNEMONICS = new Set(
  INSTRUCTIONS.filter((i) => i.cycles > 1 && i.mnemonic !== "XINS").map((i) => i.mnemonic),
);

/** FNV-1a-32 over tx bytes — the proof wrapper's tx fingerprint. */
export function fnv1a32(bytes: number[]): number {
  let h = 2166136261; // the FNV-1a-32 offset basis (0x811C9DC5) — decimal, NOT 0x2166136261
  for (const b of bytes) {
    h = (h ^ (b & 0xff)) >>> 0;
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

/* -------------------------------------------------------------------------
 *  Golden traces — the reference the silicon must equal (Iteration 13)
 *  The TypeScript Machine is the golden model; every emitted core is proven
 *  equal to it by SAT (yosys) and co-simulation (iverilog).
 * ---------------------------------------------------------------------- */

/** Clone a chip definition onto a smaller proof die (twin proofs use 256 words). */
export function withProofDie(chip: ChipDefinition, memWords: number): ChipDefinition {
  return {
    ...chip,
    memWords,
    extensions: new Map(chip.extensions),
    extNames: new Map(chip.extNames),
    regs: chip.regs.map((r) => ({ ...r })),
    banksIn: chip.banksIn.map((b) => ({ ...b })),
    banksOut: chip.banksOut.map((b) => ({ ...b })),
  };
}

/** Run the golden model to completion and capture the full architectural trace. */
export function goldenOf(
  chip: ChipDefinition,
  image: number[],
  opts: { entry?: number; pinsIn?: number; maxCycles?: number } = {},
): { trace: GoldenTrace; steps: number } {
  const m = new Machine(chip);
  const pinsIn = opts.pinsIn ?? 0;
  for (let p = 0; p < chip.pinsInCount && p < 32; p++) {
    m.setPin(p, ((pinsIn >>> p) & 1) === 1);
  }
  m.load(image, opts.entry ?? 0);
  const cap = opts.maxCycles ?? 200_000;
  let steps = 0;
  while (m.state === "running" && steps < cap) {
    m.step();
    steps++;
  }
  const txBytes = m.drainTx();
  const trace: GoldenTrace = {
    regs: Array.from(m.regs),
    pc: m.pc,
    flags: { ...m.flags },
    cycle: m.cycle,
    retired: m.instrRetired,
    halted: m.state === "halted",
    brk: m.state === "breakpoint",
    exitCode: m.exitCode,
    faultCode: faultCodeFromFault(m.fault),
    pinsOut: m.pinsOut >>> 0,
    txBytes,
    txHash: fnv1a32(txBytes),
    txCount: txBytes.length,
    eregDeci: Math.round(m.ereg * 10),
  };
  return { trace, steps };
}

/** SAT horizon for a golden trace: 1 reset edge + architectural cycles + slack. */
export function proofHorizon(trace: GoldenTrace): number {
  return 1 + trace.cycle + 3;
}

/* -------------------------------------------------------------------------
 *  SYNTH-PROOF-1 — the auto-lowering reference chip (Iteration 13)
 *  One loop-free MIX extension that exercises EVERY construct the general
 *  lowering path supports: memory read + single write, chip-register writes
 *  (including inside an if), ternary, bit ops, pin_out drive (literal index),
 *  rd result, one emit. Runs on the golden model exactly as lowered.
 * ---------------------------------------------------------------------- */
export const GSL_SOURCE_SYNTH_PROOF_1 = `/*
 * SYNTH-PROOF-1 — the GSY-1 auto-lowering reference chip.
 * Every construct the general (non-curated) lowering path supports,
 * in one extension, proven bit-exact against the golden model.
 */
chip SYNTH-PROOF-1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "The SYNTH reference chip: one loop-free MIX extension exercising every auto-lowering construct - memory, pins, chip registers, ternary, emit."

    core AISC1

    pins {
        in  world[8]     // IN0..IN7  - the world speaks
        out world[8]     // OUT0..OUT7 - the chip answers
    }

    mem { ram 256 words }

    regs {
        acc16 : u16 = 0x1234;   // counts MIX calls
        marks : u8  = 0xA5;     // folded into every result
    }

    xins {
        MIX rd, rs, rt cycles 2 energy 2
            "Read MEM[rs], scale and clip it, fold in the chip registers, write it back, drive OUT3 and speak one byte."
        {
            let base = mem[rs & 0xFF];          // read BEFORE the write (no aliasing)
            let scaled = (base << 2) + rt + marks;
            let clipped = scaled > 900 ? 900 : scaled;
            acc16 = acc16 + 1;
            if (clipped > 450) {
                marks = marks ^ 0x5A;           // conditional chip-register write
            }
            mem[rs & 0xFF] = clipped;           // the single memory write
            pin_out[3] = clipped & 1;           // literal pin index
            rd = clipped;
            emit(clipped & 0xFF);
        }
    }

    vectors {
        MIX (8, 40)   => 173;
    }
}`;
