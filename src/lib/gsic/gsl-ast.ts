/**
 * ============================================================================
 *  GSIC-21 · GSL AST — the shape of a chip, as text
 * ============================================================================
 *  GSL (GSIC Specification Language) is Language #2 of the GSIC-21 family.
 *  This module defines the abstract syntax tree produced by the parser and
 *  consumed by the semantic checker and the runtime interpreter.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

/** A diagnostic with a source position (1-based line / column). */
export interface GslError {
  line: number;
  col: number;
  message: string;
  excerpt?: string;
}

export interface GslWarning {
  line: number;
  message: string;
}

/* ------------------------------ expressions ------------------------------- */

export type BinaryOp =
  | "+" | "-" | "*" | "/" | "%"
  | "&" | "|" | "^"
  | "<<" | ">>" | ">>>"
  | "==" | "!=" | "<" | "<=" | ">" | ">="
  | "&&" | "||";

export interface Pos {
  line: number;
  col: number;
}

export type Expr =
  | (Pos & { kind: "int"; value: number; text: string })
  | (Pos & { kind: "name"; name: string })
  | (Pos & { kind: "unary"; op: "-" | "~" | "!"; expr: Expr })
  | (Pos & { kind: "binary"; op: BinaryOp; left: Expr; right: Expr })
  | (Pos & { kind: "ternary"; cond: Expr; then: Expr; other: Expr })
  | (Pos & { kind: "slice"; expr: Expr; hi: number; lo: number })
  | (Pos & { kind: "call"; fn: string; args: Expr[] })
  | (Pos & { kind: "mem"; index: Expr })
  | (Pos & { kind: "pin_in"; index: Expr })
  | (Pos & { kind: "pin_out"; index: Expr });

/** Assignment targets (writable locations). */
export type Lvalue =
  | (Pos & { kind: "name"; name: string })
  | (Pos & { kind: "mem"; index: Expr })
  | (Pos & { kind: "pin_out"; index: Expr });

/* ------------------------------- statements -------------------------------- */

export type Stmt =
  | (Pos & { kind: "assign"; target: Lvalue; expr: Expr })
  | (Pos & { kind: "let"; name: string; expr: Expr })
  | (Pos & { kind: "if"; cond: Expr; then: Stmt[]; other: Stmt[] | null })
  | (Pos & { kind: "while"; cond: Expr; body: Stmt[] })
  | (Pos & { kind: "repeat"; count: Expr; body: Stmt[] })
  | (Pos & { kind: "emit"; expr: Expr })
  | (Pos & { kind: "fault"; message: string });

/* ------------------------------ chip declaration ---------------------------- */

export interface PinBankDecl {
  line: number;
  name: string;
  size: Expr;
}

export interface RegDecl {
  line: number;
  name: string;
  width: 8 | 16 | 32;
  init: Expr;
}

export interface XinsDecl {
  line: number;
  /** Uppercase extension name, e.g. MULH. */
  name: string;
  /** Operand roles used by the body: subset of rd, rs, rt. */
  operands: string[];
  cycles: Expr;
  energy: Expr;
  /** Optional one-line doc string shown in the Foundry. */
  doc: string | null;
  body: Stmt[];
}

/** Full parse of one GSL source file. */
export interface GslChipAst {
  line: number;
  name: string;
  version: string | null;
  vendor: string | null;
  desc: string | null;
  core: string;
  coreLine: number;
  banksIn: PinBankDecl[];
  banksOut: PinBankDecl[];
  memWords: Expr | null;
  regs: RegDecl[];
  xins: XinsDecl[];
  /** Self-certification vectors (Iteration 3 "FABRIC"). */
  vectors: VectorDecl[];
}

/* ------------------------- semantic-check results --------------------------- */

/** An XINS declaration that passed the semantic checker. */
export interface CheckedXins {
  name: string;
  /** Assigned XINS opcode slot (declaration order, 0..15). */
  slot: number;
  operands: string[];
  cycles: number;
  energy: number;
  doc: string | null;
  body: Stmt[];
}

/** A self-certification test vector, as written by the author (Iteration 3). */
export interface VectorDecl {
  line: number;
  /** Extension under test (UPPER-CASE name). */
  ext: string;
  /** Operand expressions (rs, rt). */
  rs: Expr;
  rt: Expr;
  /** Expected rd value; null for FAULT vectors. */
  expect: Expr | null;
  expectFault: boolean;
}

/** A vector that passed the semantic checker — runnable by the Fabric. */
export interface CheckedVector {
  ext: string;
  slot: number;
  rs: number;
  rt: number;
  /** int32 value rd must hold afterwards; null when expectFault. */
  expect: number | null;
  expectFault: boolean;
  line: number;
}

/** A chip that passed the semantic checker — ready to become a ChipDefinition. */
export interface CheckedChip {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  pinsInCount: number;
  pinsOutCount: number;
  banksIn: { name: string; count: number }[];
  banksOut: { name: string; count: number }[];
  memWords: number;
  regs: { name: string; width: 8 | 16 | 32; init: number }[];
  xins: CheckedXins[];
  /** Self-certification vectors — the chip carries its own proof (Iteration 3). */
  vectors: CheckedVector[];
}
