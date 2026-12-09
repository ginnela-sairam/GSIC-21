/**
 * ============================================================================
 *  GSIC-21 · AISC-1 "PRAGATI" — Instruction Set Architecture Specification
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  PHILOSOPHY — "Beyond CISC and RISC":
 *    CISC  (1970s) gave us complexity: rich instructions, complex decode.
 *    RISC  (1980s) gave us discipline: fixed encoding, load/store purity.
 *    AISC  (2020s) gives us EVOLUTION: a compact deterministic base ISA
 *          plus an architectural extension opcode (XINS) that executes
 *          chip-defined custom instructions. A GSIC chip is a LIVING
 *          artifact — its instruction set grows with its community,
 *          without forking the standard.
 *
 *  This file is the SINGLE SOURCE OF TRUTH for the assembler, the
 *  simulator, the disassembler and the in-app ISA reference.
 * ============================================================================
 */

/** Instruction operand formats (determine the 32-bit word encoding). */
export type InstrFormat = "R" | "I" | "B" | "X" | "S";

/** Operand kinds used for validation and for the reference documentation. */
export type OperandKind =
  | "rd"    // destination register
  | "rs"    // source register
  | "rt"    // second source register
  | "imm"   // signed/unsigned 16-bit immediate
  | "addr"  // 16-bit word address (label or number)
  | "pin"   // virtual pin index 0..31
  | "xcode" // extension opcode 0..15
  | "none"; // no operands

export interface InstructionDef {
  /** Assembly mnemonic, uppercase. */
  mnemonic: string;
  /** Numeric opcode (0..255). */
  opcode: number;
  /** Encoding format. */
  format: InstrFormat;
  /** Operand signature, in assembly order. */
  operands: OperandKind[];
  /** Base latency in clock cycles (deterministic). */
  cycles: number;
  /** Energy cost in nano-joules per execution (EREG accounting). */
  nanoJoules: number;
  /** Functional category for the reference page. */
  category:
    | "Data Movement"
    | "Arithmetic"
    | "Logic & Shift"
    | "Compare & Branch"
    | "Control Flow"
    | "Virtual Pin I/O"
    | "Serial I/O"
    | "Architecture Introspection"
    | "AISC Extension"
    | "System";
  /** One-line semantics. */
  summary: string;
}

/* -------------------------------------------------------------------------
 * Machine model constants
 * ---------------------------------------------------------------------- */

export const MACHINE = {
  wordBits: 32,
  wordBytes: 4,
  /** Unified program + data memory, in 32-bit words. */
  memWords: 16384, // 64 KiB — "the cloud die"
  memAddrMax: 16383,
  numRegs: 16,
  /** Virtual pin banks — the chip's window to the physical world. */
  pinsIn: 32,
  pinsOut: 32,
  /** UART byte FIFO depth (each direction). */
  uartFifoDepth: 1024,
  /** Stack occupies the top of memory, growing downward. */
  stackTop: 16383,
  /** Default energy cost of one ordinary cycle, in nJ. */
  cycleNanoJoules: 1.0,
  /** Energy cost per SLEEP cycle, in nJ. */
  sleepNanoJoules: 0.1,
} as const;

/** Register conventions (register file itself is fully general purpose). */
export const REG_CONVENTIONS: Record<number, string> = {
  13: "GP / frame base (convention)",
  14: "LR — link register (CALL saves return address here)",
  15: "SP — stack pointer (grows downward from word 16383)",
};

export const SPECIAL_REGISTERS = [
  { name: "PC", description: "Program counter (word-addressed, 0..16383)" },
  { name: "FLAGS", description: "Z (zero) · N (negative) · C (carry/borrow) · V (overflow)" },
  { name: "CYCLE", description: "Deterministic retired-cycle counter — read with RDCY" },
  { name: "EREG", description: "Energy accumulator in nano-joules — read with RDER" },
  { name: "PINSI", description: "Live image of the 32 virtual input pins — read with PINRB" },
  { name: "PINSO", description: "Live image of the 32 virtual output pins — write with PINWB" },
] as const;

/* -------------------------------------------------------------------------
 * Opcode map — AISC-1 v1.0 "PRAGATI"
 * ---------------------------------------------------------------------- */

export const ISA_VERSION = "AISC-1 v1.0 \u201CPRAGATI\u201D";

export const INSTRUCTIONS: InstructionDef[] = [
  /* ---- Data Movement ---------------------------------------------- */
  { mnemonic: "LDI",   opcode: 0x01, format: "I", operands: ["rd", "imm"],    cycles: 1, nanoJoules: 1, category: "Data Movement", summary: "rd \u2190 sign-extended 16-bit immediate." },
  { mnemonic: "LDIH",  opcode: 0x02, format: "I", operands: ["rd", "imm"],    cycles: 1, nanoJoules: 1, category: "Data Movement", summary: "rd \u2190 (imm16 << 16) | (rd & 0xFFFF) — build 32-bit constants with LDI+LDIH." },
  { mnemonic: "MOV",   opcode: 0x03, format: "R", operands: ["rd", "rs"],     cycles: 1, nanoJoules: 1, category: "Data Movement", summary: "rd \u2190 rs." },
  { mnemonic: "LD",    opcode: 0x04, format: "I", operands: ["rd", "rs", "imm"], cycles: 2, nanoJoules: 2, category: "Data Movement", summary: "rd \u2190 MEM[rs + imm] (word load)." },
  { mnemonic: "ST",    opcode: 0x05, format: "I", operands: ["rs", "imm", "rt"], cycles: 2, nanoJoules: 2, category: "Data Movement", summary: "MEM[rs + imm] \u2190 rt (word store). Note operand order: base, offset, source." },
  { mnemonic: "PSH",   opcode: 0x06, format: "R", operands: ["rs"],           cycles: 2, nanoJoules: 2, category: "Data Movement", summary: "SP \u2190 SP-1; MEM[SP] \u2190 rs (push)." },
  { mnemonic: "POP",   opcode: 0x07, format: "R", operands: ["rd"],           cycles: 2, nanoJoules: 2, category: "Data Movement", summary: "rd \u2190 MEM[SP]; SP \u2190 SP+1 (pop)." },

  /* ---- Arithmetic -------------------------------------------------- */
  { mnemonic: "ADD",   opcode: 0x10, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rs + rt (sets Z N C V)." },
  { mnemonic: "ADDI",  opcode: 0x11, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rs + imm (sets Z N C V)." },
  { mnemonic: "SUB",   opcode: 0x12, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rs - rt (sets Z N C V)." },
  { mnemonic: "SUBI",  opcode: 0x13, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rs - imm (sets Z N C V)." },
  { mnemonic: "MUL",   opcode: 0x14, format: "R", operands: ["rd", "rs", "rt"], cycles: 3, nanoJoules: 5, category: "Arithmetic", summary: "rd \u2190 low 32 bits of rs \u00D7 rt (sets Z N)." },
  { mnemonic: "DIV",   opcode: 0x15, format: "R", operands: ["rd", "rs", "rt"], cycles: 8, nanoJoules: 12, category: "Arithmetic", summary: "rd \u2190 rs \u00F7 rt signed; FAULT if rt = 0 (sets Z N)." },
  { mnemonic: "MOD",   opcode: 0x16, format: "R", operands: ["rd", "rs", "rt"], cycles: 8, nanoJoules: 12, category: "Arithmetic", summary: "rd \u2190 rs mod rt signed; FAULT if rt = 0 (sets Z N)." },
  { mnemonic: "INC",   opcode: 0x17, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rd + 1 (sets Z N C V)." },
  { mnemonic: "DEC",   opcode: 0x18, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 rd - 1 (sets Z N C V)." },
  { mnemonic: "NEG",   opcode: 0x19, format: "R", operands: ["rd", "rs"],     cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 -rs." },
  { mnemonic: "ABS",   opcode: 0x1A, format: "R", operands: ["rd", "rs"],     cycles: 1, nanoJoules: 1, category: "Arithmetic", summary: "rd \u2190 |rs|." },

  /* ---- Logic & Shift ------------------------------------------------ */
  { mnemonic: "AND",   opcode: 0x20, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs AND rt (sets Z N)." },
  { mnemonic: "ANDI",  opcode: 0x21, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs AND imm (sets Z N)." },
  { mnemonic: "OR",    opcode: 0x22, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs OR rt (sets Z N)." },
  { mnemonic: "ORI",   opcode: 0x23, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs OR imm (sets Z N)." },
  { mnemonic: "XOR",   opcode: 0x24, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs XOR rt (sets Z N)." },
  { mnemonic: "XORI",  opcode: 0x25, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs XOR imm (sets Z N)." },
  { mnemonic: "NOT",   opcode: 0x26, format: "R", operands: ["rd", "rs"],     cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 ~rs (sets Z N)." },
  { mnemonic: "SHL",   opcode: 0x27, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs << (rt & 31) (sets Z N C)." },
  { mnemonic: "SHLI",  opcode: 0x28, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs << (imm & 31)." },
  { mnemonic: "SHR",   opcode: 0x29, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs >>> (rt & 31), logical zero-fill (sets Z N C)." },
  { mnemonic: "SHRI",  opcode: 0x2A, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs >>> (imm & 31), logical zero-fill." },
  { mnemonic: "SAR",   opcode: 0x2B, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs >> (rt & 31), arithmetic sign-fill (sets Z N C)." },
  { mnemonic: "SARI",  opcode: 0x2C, format: "I", operands: ["rd", "rs", "imm"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs >> (imm & 31), arithmetic sign-fill." },
  { mnemonic: "ROL",   opcode: 0x2D, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs rotate-left by (rt & 31)." },
  { mnemonic: "ROR",   opcode: 0x2E, format: "R", operands: ["rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "Logic & Shift", summary: "rd \u2190 rs rotate-right by (rt & 31)." },

  /* ---- Compare & Branch ---------------------------------------------- */
  { mnemonic: "CMP",   opcode: 0x30, format: "R", operands: ["rs", "rt"],     cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "Set Z N C V from rs - rt (discard result)." },
  { mnemonic: "CMPI",  opcode: 0x31, format: "I", operands: ["rs", "imm"],    cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "Set Z N C V from rs - imm (discard result)." },
  { mnemonic: "TST",   opcode: 0x32, format: "R", operands: ["rs", "rt"],     cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "Set Z from rs AND rt." },
  { mnemonic: "JMP",   opcode: 0x38, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Control Flow", summary: "PC \u2190 addr (unconditional)." },
  { mnemonic: "JZ",    opcode: 0x39, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if Z = 1." },
  { mnemonic: "JNZ",   opcode: 0x3A, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if Z = 0." },
  { mnemonic: "JGT",   opcode: 0x3B, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if N = 0 and Z = 0 (signed greater)." },
  { mnemonic: "JLT",   opcode: 0x3C, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if N = 1 (signed less)." },
  { mnemonic: "JGE",   opcode: 0x3D, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if N = 0 (signed greater-or-equal)." },
  { mnemonic: "JLE",   opcode: 0x3E, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if N = 1 or Z = 1." },
  { mnemonic: "JCN",   opcode: 0x3F, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if C = 1 (unsigned carry)." },
  { mnemonic: "JNC",   opcode: 0x40, format: "B", operands: ["addr"],         cycles: 1, nanoJoules: 1, category: "Compare & Branch", summary: "PC \u2190 addr if C = 0 (unsigned no-carry)." },

  /* ---- Control Flow --------------------------------------------------- */
  { mnemonic: "CALL",  opcode: 0x48, format: "B", operands: ["addr"],         cycles: 2, nanoJoules: 2, category: "Control Flow", summary: "R14 \u2190 PC; PC \u2190 addr (subroutine call)." },
  { mnemonic: "RET",   opcode: 0x49, format: "S", operands: [],              cycles: 2, nanoJoules: 2, category: "Control Flow", summary: "PC \u2190 R14 (return from subroutine)." },
  { mnemonic: "NOP",   opcode: 0x4A, format: "S", operands: [],              cycles: 1, nanoJoules: 1, category: "Control Flow", summary: "No operation; burns exactly 1 cycle." },
  { mnemonic: "HALT",  opcode: 0x4B, format: "I", operands: ["imm"],         cycles: 1, nanoJoules: 1, category: "System", summary: "Stop the core and emit an exit packet carrying imm as the exit code." },
  { mnemonic: "BRK",   opcode: 0x4C, format: "S", operands: [],              cycles: 1, nanoJoules: 1, category: "System", summary: "Halt and signal BREAKPOINT (debugging)." },
  { mnemonic: "SLEEP", opcode: 0x4D, format: "I", operands: ["imm"],         cycles: 1, nanoJoules: 1, category: "System", summary: "Idle the core for imm cycles at 10% energy (SLEEP wakes with CYCLE advanced by imm)." },

  /* ---- Virtual Pin I/O — the chip's window to the physical world ------- */
  { mnemonic: "PINR",  opcode: 0x50, format: "I", operands: ["rd", "pin"],    cycles: 1, nanoJoules: 1, category: "Virtual Pin I/O", summary: "rd \u2190 IN[pin] — sample one virtual input pin (0 or 1)." },
  { mnemonic: "PINW",  opcode: 0x51, format: "I", operands: ["rs", "pin"],   cycles: 1, nanoJoules: 1, category: "Virtual Pin I/O", summary: "OUT[pin] \u2190 rs bit 0 — drive one virtual output pin." },
  { mnemonic: "PINRB", opcode: 0x52, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Virtual Pin I/O", summary: "rd \u2190 full 32-bit input pin bank image." },
  { mnemonic: "PINWB", opcode: 0x53, format: "R", operands: ["rs"],           cycles: 1, nanoJoules: 1, category: "Virtual Pin I/O", summary: "Full 32-bit output pin bank \u2190 rs." },

  /* ---- Serial I/O ------------------------------------------------------ */
  { mnemonic: "TXP",   opcode: 0x58, format: "R", operands: ["rs"],           cycles: 1, nanoJoules: 1, category: "Serial I/O", summary: "Enqueue rs (low byte) to the TX stream — the chip speaks." },
  { mnemonic: "RXP",   opcode: 0x59, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Serial I/O", summary: "Dequeue one byte from the RX stream into rd; sets Z = 1 when the stream is empty (non-blocking)." },

  /* ---- Architecture Introspection — accountability by design ------------ */
  { mnemonic: "RDCY",  opcode: 0x60, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Architecture Introspection", summary: "rd \u2190 CYCLE — deterministic retired-cycle counter." },
  { mnemonic: "RDER",  opcode: 0x61, format: "R", operands: ["rd"],           cycles: 1, nanoJoules: 1, category: "Architecture Introspection", summary: "rd \u2190 EREG — energy consumed so far, in nano-joules." },

  /* ---- AISC Extension — the living instruction set --------------------- */
  { mnemonic: "XINS",  opcode: 0x70, format: "X", operands: ["xcode", "rd", "rs", "rt"], cycles: 1, nanoJoules: 1, category: "AISC Extension", summary: "Execute chip-defined extension instruction #xcode with (rd, rs, rt). The base ISA stays frozen; the chip keeps evolving. Latency & energy are declared by the extension." },
];

/** Fast lookup: mnemonic (uppercase) -> definition. */
export const BY_MNEMONIC: Record<string, InstructionDef> = Object.fromEntries(
  INSTRUCTIONS.map((i) => [i.mnemonic, i])
);

/** Fast lookup: opcode -> definition. */
export const BY_OPCODE: Record<number, InstructionDef> = Object.fromEntries(
  INSTRUCTIONS.map((i) => [i.opcode, i])
);

export const INSTRUCTION_COUNT = INSTRUCTIONS.length;

/** Categories in canonical display order. */
export const ISA_CATEGORIES = [
  "Data Movement",
  "Arithmetic",
  "Logic & Shift",
  "Compare & Branch",
  "Control Flow",
  "Virtual Pin I/O",
  "Serial I/O",
  "Architecture Introspection",
  "AISC Extension",
  "System",
] as const;

/* -------------------------------------------------------------------------
 * AISC-1 chip extension model — XINS dispatch table
 * A GSIC chip definition registers extensions here; the base ISA never
 * changes, yet every chip can grow its own instructions.
 * ---------------------------------------------------------------------- */

export interface ExtensionDef {
  /** XINS opcode selector 0..15. */
  xcode: number;
  /** Human name, e.g. "CRC8". */
  name: string;
  /** Operand roles used in docs. */
  signature: string;
  /** Declared latency in cycles (charged by the core). */
  cycles: number;
  /** Declared energy in nano-joules (charged by the core). */
  nanoJoules: number;
  /** Semantic description. */
  summary: string;
  /** Behavioral model (TypeScript built-ins): returns the value written to rd (null if rd untouched). */
  behavior?: (ctx: {
    rs: number;
    rt: number;
    rd: number;
    getLcg?: () => number;
    setLcg?: (v: number) => void;
  }) => number | null;
  /** Behavioral model (GSL-compiled chips): mutates the machine through the context. */
  execute?: (ctx: XinsContextLike) => void;
}

/** The machine window a GSL extension executes against (built by the simulator). */
export interface XinsContextLike {
  readonly rs: number;
  readonly rt: number;
  readonly rd: number;
  setRd(v: number): void;
  getChipReg(name: string): number;
  setChipReg(name: string, v: number): void;
  readMem(addr: number): number;
  writeMem(addr: number, v: number): void;
  pinIn(i: number): number;
  pinOut(i: number): number;
  setPinOut(i: number, v: number): void;
  emitByte(b: number): void;
  raiseFault(message: string): void;
  readonly cycle: number;
  readonly ereg: number;
  readonly memAddrMax: number;
  readonly pinsInCount: number;
  readonly pinsOutCount: number;
  readonly faulted: boolean;
  readonly faultMessage: string | null;
}

/** A named bank of virtual pins — how a chip faces the physical world. */
export interface PinBank {
  name: string;
  count: number;
}

/** A chip-defined architectural register (CSR-style extension state). */
export interface ChipRegDef {
  name: string;
  width: 8 | 16 | 32;
  init: number;
}

/** What it means to BE a chip in GSIC-21 (Iteration 2). */
export interface ChipDefinition {
  /** Upper-case chip name, e.g. "PRAGATI-G1". */
  name: string;
  version: string;
  vendor: string;
  desc: string;
  /** Where this definition came from. */
  origin: "builtin" | "gsl";
  /** Virtual input pins (0..32). */
  pinsInCount: number;
  /** Virtual output pins (0..32). */
  pinsOutCount: number;
  /** Named pin groups for the Pin Board UI. */
  banksIn: PinBank[];
  banksOut: PinBank[];
  /** Unified memory size in 32-bit words (256..16384). */
  memWords: number;
  /** Chip-defined architectural registers. */
  regs: ChipRegDef[];
  /** The XINS extension pack — the living part of the instruction set. */
  extensions: Map<number, ExtensionDef>;
  /** Extension name → XINS opcode slot (for symbolic assembly: XINS MULH, …). */
  extNames: Map<string, number>;
  /** The GSL source this chip was compiled from, when origin === "gsl". */
  gslSource?: string;
}

/**
 * The reference chip of Iteration 1: "PRAGATI-G1".
 * Ships with three demo extensions that showcase AISC:
 *   X0 CRC8  — hardware checksum in one instruction
 *   X1 SENS  — synthetic environmental sensor (deterministic LCG)
 *   X2 PACK  — pack two 16-bit halves into one 32-bit word
 */
/** Standard CRC-8/MAXIM (reflected polynomial 0x8C) single-byte update. */
export function crc8Update(crcIn: number, byteIn: number): number {
  let crc = crcIn & 0xff;
  let byte = byteIn & 0xff;
  for (let i = 0; i < 8; i++) {
    const mix = (crc ^ byte) & 0x01;
    crc >>= 1;
    if (mix) crc ^= 0x8c;
    byte >>>= 1;
  }
  return crc & 0xff;
}

export const PRAGATI_G1_EXTENSIONS: ExtensionDef[] = [
  {
    xcode: 0,
    name: "CRC8",
    signature: "XINS 0, rd, rs, rt  ·  rd \u2190 crc8_update(rs, rt & 0xFF)",
    cycles: 1,
    nanoJoules: 2,
    summary: "One-cycle CRC-8 (reflected, poly 0x8C behind the scenes) update: fold byte rt into running CRC rs.",
    behavior: ({ rs, rt }) => crc8Update(rs, rt),
  },
  {
    xcode: 1,
    name: "SENS",
    signature: "XINS 1, rd, rs, rt  ·  rd \u2190 synthetic_sensor(0..rt-1)",
    cycles: 2,
    nanoJoules: 3,
    summary: "Deterministic pseudo-random sensor sample (LCG) — stands in for a physical sensor during cloud execution. rt selects the range (rt = 0 \u2192 0..1023).",
    behavior: ({ rt, getLcg, setLcg }) => {
      const prev = getLcg ? getLcg() : 0x2ec9_11a7;
      const next = (Math.imul(prev, 1664525) + 1013904223) >>> 0;
      if (setLcg) setLcg(next);
      const raw = next >>> 16;
      const span = rt === 0 ? 1024 : rt;
      return raw % span;
    },
  },
  {
    xcode: 2,
    name: "PACK",
    signature: "XINS 2, rd, rs, rt  ·  rd \u2190 (rs << 16) | (rt & 0xFFFF)",
    cycles: 1,
    nanoJoules: 1,
    summary: "Pack two 16-bit halves into one 32-bit word.",
    behavior: ({ rs, rt }) => (((rs & 0xffff) << 16) | (rt & 0xffff)) >>> 0,
  },
];

/**
 * The frozen PRAGATI-G1 reference chip — TypeScript definition (Iteration 1).
 * 32 in / 32 out pins, 64 KiB cloud die, three demo extensions.
 */
export function pragatiG1(): ChipDefinition {
  const extensions = new Map(PRAGATI_G1_EXTENSIONS.map((e) => [e.xcode, e]));
  return {
    name: "PRAGATI-G1",
    version: "1.0.0",
    vendor: "GSIC Community",
    desc: "The Iteration-1 reference chip — frozen forever. 32 in / 32 out pins, 64 KiB cloud die, three demo extensions (CRC8, SENS, PACK).",
    origin: "builtin",
    pinsInCount: 32,
    pinsOutCount: 32,
    banksIn: [{ name: "world", count: 32 }],
    banksOut: [{ name: "world", count: 32 }],
    memWords: 16384,
    regs: [],
    extensions,
    extNames: new Map([...extensions.values()].map((e) => [e.name, e.xcode])),
  };
}
