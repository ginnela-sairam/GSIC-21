/**
 * ============================================================================
 *  GSIC-21 · GScript — AST, Tokens & Language Contract  (Language #5)
 * ============================================================================
 *  GScript is the high-level Python of silicon: it compiles through GASM
 *  into AISC-1 machine words and runs on the same deterministic core as
 *  hand-written assembly. Same source → same GASM → same CYCLE/EREG.
 *
 *  This file holds the shared vocabulary of the toolchain:
 *    - token kinds (incl. INDENT/DEDENT from the significant-whitespace lexer)
 *    - the AST node types
 *    - the error contract (GS-E01.. catalog codes)
 *    - the hard limits of GScript 1.0
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

/* ------------------------------- tokens ---------------------------------- */

export type TokenKind =
  | "NEWLINE"
  | "INDENT"
  | "DEDENT"
  | "NAME"
  | "NUMBER"
  | "STRING"
  | "KW" // keyword (subkind in Token.kw)
  | "OP"
  | "EOF";

/** GScript 1.0 keywords. `range` is contextual (only inside for-headers). */
export const KEYWORDS = new Set([
  "def", "if", "elif", "else", "while", "for", "in", "return",
  "break", "continue", "pass", "and", "or", "not", "True", "False",
  "array",
]);

export type Keyword =
  | "def" | "if" | "elif" | "else" | "while" | "for" | "in" | "return"
  | "break" | "continue" | "pass" | "and" | "or" | "not" | "True" | "False"
  | "array";

export interface Token {
  kind: TokenKind;
  /** Raw text (for NAME/NUMBER/OP/STRING as written). */
  text: string;
  /** 1-based source line. */
  line: number;
  /** Keyword subkind when kind === "KW". */
  kw?: Keyword;
  /** Numeric value when kind === "NUMBER". */
  value?: number;
}

/* --------------------------------- AST ----------------------------------- */

export type Expr =
  | { tag: "num"; line: number; value: number }
  | { tag: "str"; line: number; value: string }
  | { tag: "bool"; line: number; value: boolean }
  | { tag: "name"; line: number; name: string }
  | { tag: "unary"; line: number; op: "-" | "+" | "~"; expr: Expr }
  | { tag: "not"; line: number; expr: Expr }
  | { tag: "binary"; line: number; op: BinaryOp; left: Expr; right: Expr }
  | { tag: "and"; line: number; left: Expr; right: Expr }
  | { tag: "or"; line: number; left: Expr; right: Expr }
  | { tag: "power"; line: number; base: Expr; exp: Expr }
  | { tag: "call"; line: number; name: string; args: Expr[] }
  | { tag: "index"; line: number; name: string; index: Expr }
  | { tag: "paren"; line: number; expr: Expr };

export type BinaryOp =
  | "+" | "-" | "*" | "//" | "%"
  | "==" | "!=" | "<" | "<=" | ">" | ">="
  | "&" | "|" | "^" | "<<" | ">>";

export type AugOp =
  | "+=" | "-=" | "*=" | "//=" | "%=" | "**="
  | "&=" | "|=" | "^=" | "<<=" | ">>=";

export type Stmt =
  | { tag: "assign"; line: number; target: Expr; op: "=" | AugOp; value: Expr }
  | { tag: "if"; line: number; branches: { cond: Expr; body: Stmt[] }[]; orelse: Stmt[] | null }
  | { tag: "while"; line: number; cond: Expr; body: Stmt[] }
  | { tag: "for"; line: number; var: string; start: Expr; stop: Expr; step: Expr | null; body: Stmt[] }
  | { tag: "return"; line: number; value: Expr | null }
  | { tag: "break"; line: number }
  | { tag: "continue"; line: number }
  | { tag: "pass"; line: number }
  | { tag: "exprstmt"; line: number; expr: Expr }
  | { tag: "funcdef"; line: number; name: string; params: string[]; body: Stmt[] }
  | { tag: "arraydecl"; line: number; name: string; size: number; inits: number[] };

export interface GsProgram {
  /** Top-level statements in source order (funcdefs + arraydecls + code). */
  body: Stmt[];
}

/* ------------------------------ error contract --------------------------- */

export interface GsError {
  /** 1-based GScript source line. */
  line: number;
  /** Human-readable message. */
  message: string;
  /** Catalog code, e.g. "GS-E04". */
  code: string;
}

/** The GScript 1.0 error catalog (frozen — diagnostics are part of the spec). */
export const GS_ERRORS = {
  E01: "GS-E01", E02: "GS-E02", E03: "GS-E03", E04: "GS-E04", E05: "GS-E05",
  E06: "GS-E06", E07: "GS-E07", E08: "GS-E08", E09: "GS-E09", E10: "GS-E10",
  E11: "GS-E11", E12: "GS-E12", E13: "GS-E13", E14: "GS-E14", E15: "GS-E15",
  E16: "GS-E16", E17: "GS-E17", E18: "GS-E18", E19: "GS-E19", E20: "GS-E20",
  E21: "GS-E21", E22: "GS-E22", E23: "GS-E23", E24: "GS-E24", E25: "GS-E25",
  E26: "GS-E26", E27: "GS-E27", E28: "GS-E28", E29: "GS-E29", E30: "GS-E30",
} as const;

/* -------------------------------- limits --------------------------------- */

/** Hard limits of GScript 1.0 — the honest edges of the v1 runtime. */
export const GSCRIPT_LIMITS = {
  /** Max parameters per function. */
  maxParams: 8,
  /** Max locals per function (assigned names beyond params). */
  maxLocals: 16,
  /** Max call arguments (user functions and builtins). */
  maxArgs: 8,
  /** Max global scalar variables. */
  maxGlobals: 128,
  /** Max global arrays. */
  maxArrays: 32,
  /** Max words per array. */
  maxArrayWords: 1024,
  /** Max functions per program. */
  maxFunctions: 64,
  /** Max string literal length in bytes. */
  maxStringBytes: 256,
  /** Max source lines. */
  maxLines: 2000,
} as const;

export const GSCRIPT_VERSION = "GScript 1.0";

/** The built-in GS standard library: name → arity (min, max) + pin/halt rules. */
export interface BuiltinDef {
  name: string;
  arityMin: number;
  arityMax: number;
  /** Argument positions that must be integer LITERALS (ISA addressing). */
  literalArgs?: number[];
  summary: string;
}

export const GS_BUILTINS: BuiltinDef[] = [
  { name: "print", arityMin: 0, arityMax: 8, summary: "UART: strings raw, integers as signed decimal, args joined by one space, newline at end." },
  { name: "put", arityMin: 1, arityMax: 8, summary: "UART like print() but with no trailing newline." },
  { name: "pin_read", arityMin: 1, arityMax: 1, literalArgs: [0], summary: "Read one virtual input pin (literal pin index 0..31) → 0 or 1." },
  { name: "pin_write", arityMin: 2, arityMax: 2, literalArgs: [0], summary: "Drive one virtual output pin (literal index) with value bit 0." },
  { name: "pins_read", arityMin: 0, arityMax: 0, summary: "Read the full 32-bit input pin bank." },
  { name: "pins_write", arityMin: 1, arityMax: 1, summary: "Drive the full 32-bit output pin bank." },
  { name: "uart_send", arityMin: 1, arityMax: 1, summary: "Transmit one byte (low 8 bits) on the UART stream." },
  { name: "uart_recv", arityMin: 0, arityMax: 0, summary: "Receive one byte → value, or -1 when the stream is empty (non-blocking)." },
  { name: "cycle", arityMin: 0, arityMax: 0, summary: "The deterministic CYCLE counter (cycles retired so far)." },
  { name: "energy", arityMin: 0, arityMax: 0, summary: "EREG — energy consumed so far, in nano-joules." },
  { name: "sleep", arityMin: 1, arityMax: 1, summary: "Idle the core for n cycles at 10% energy (literal n emits one SLEEP)." },
  { name: "halt", arityMin: 0, arityMax: 1, literalArgs: [0], summary: "Stop the core with an exit code (literal 0..255; default 0)." },
  { name: "abs", arityMin: 1, arityMax: 1, summary: "Absolute value." },
  { name: "min", arityMin: 2, arityMax: 2, summary: "Smaller of two values." },
  { name: "max", arityMin: 2, arityMax: 2, summary: "Larger of two values." },
];

export const GS_BUILTIN_NAMES = new Set(GS_BUILTINS.map((b) => b.name));
