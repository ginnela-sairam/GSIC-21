/**
 * ============================================================================
 *  GSIC-21 · GQuery — Abstract Syntax Tree (Language #9)
 * ============================================================================
 *  GQuery is the telescope over time: a small, frozen, deterministic query
 *  language over RECORDED machine time (GTR-1 traces) and LIVE telemetry.
 *
 *  The AST is the parser's output and the checker's input. It is fully
 *  serializable (plain data) and carries source positions for diagnostics.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

/** Source position (1-based line, 0-based column) attached to every node. */
export interface GqPos {
  line: number;
  col: number;
}

/* ------------------------------ expressions ------------------------------ */

export type GqExpr =
  | { kind: "int"; pos: GqPos; value: number }
  | { kind: "str"; pos: GqPos; value: string }
  | { kind: "reg"; pos: GqPos; index: number }
  | { kind: "ident"; pos: GqPos; name: string } // pc | cycle | ereg | retired | mnemonic | halt | fault | exit | tx
  | { kind: "flag"; pos: GqPos; which: "z" | "n" | "c" | "v" }
  | { kind: "pinin"; pos: GqPos; index: GqExpr }
  | { kind: "pinout"; pos: GqPos; index: GqExpr }
  | { kind: "mem"; pos: GqPos; index: GqExpr }
  | { kind: "unary"; pos: GqPos; op: "-" | "not"; a: GqExpr }
  | { kind: "binary"; pos: GqPos; op: GqBinOp; a: GqExpr; b: GqExpr };

export type GqBinOp =
  | "+"
  | "-"
  | "*"
  | "&"
  | "|"
  | "^"
  | "<<"
  | ">>"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "and"
  | "or";

/* ---------------------------- range & clauses ---------------------------- */

export interface GqRange {
  pos: GqPos;
  /** `all` or an inclusive cycle window [from, to]. */
  all: boolean;
  from?: GqExpr;
  to?: GqExpr;
}

/* ------------------------------ statements ------------------------------- */

export type GqStmt =
  | {
      kind: "select";
      pos: GqPos;
      columns: GqExpr[];
      labels: string[];
      where?: GqExpr;
      over?: GqRange;
      every?: number;
      limit?: number;
    }
  | {
      kind: "timeline";
      pos: GqPos;
      value: GqExpr;
      label: string;
      where?: GqExpr;
      over?: GqRange;
      every?: number;
    }
  | {
      kind: "count";
      pos: GqPos;
      what: "retired" | "cycles" | "faults" | "txbytes";
      where?: GqExpr;
      over?: GqRange;
    }
  | {
      kind: "heatmap";
      pos: GqPos;
      key: "mnemonic" | "opcode" | "regwrite" | "memwrite" | "pin";
      where?: GqExpr;
      over?: GqRange;
    }
  | {
      kind: "energy";
      pos: GqPos;
      where?: GqExpr;
      over?: GqRange;
    }
  | {
      kind: "diff";
      pos: GqPos;
      a: GqExpr;
      b: GqExpr;
    }
  | {
      kind: "search";
      pos: GqPos;
      op: "first" | "last" | "argmax" | "argmin";
      value: GqExpr;
      label: string;
      where?: GqExpr;
      over?: GqRange;
    }
  | {
      kind: "watch";
      pos: GqPos;
      columns: GqExpr[];
      labels: string[];
      where?: GqExpr;
      limit?: number;
    };

/** A parsed GQuery program: one or more statements separated by `;`. */
export interface GqProgram {
  stmts: GqStmt[];
}

/** Human-readable rendering of an expression (used for column labels). */
export function exprLabel(e: GqExpr): string {
  switch (e.kind) {
    case "int":
      return e.value < 0 ? `-0x${(-e.value).toString(16)}` : `0x${e.value.toString(16)}`;
    case "str":
      return JSON.stringify(e.value);
    case "reg":
      return `r${e.index}`;
    case "ident":
      return e.name;
    case "flag":
      return `flag.${e.which}`;
    case "pinin":
      return `pin_in(${exprLabel(e.index)})`;
    case "pinout":
      return `pin_out(${exprLabel(e.index)})`;
    case "mem":
      return `mem[${exprLabel(e.index)}]`;
    case "unary":
      return e.op === "not" ? `not ${exprLabel(e.a)}` : `-${exprLabel(e.a)}`;
    case "binary": {
      const ops: Record<GqBinOp, string> = {
        "+": "+", "-": "-", "*": "*", "&": "&", "|": "|", "^": "^",
        "<<": "<<", ">>": ">>", "==": "==", "!=": "!=", "<": "<",
        "<=": "<=", ">": ">", ">=": ">=", and: "and", or: "or",
      };
      return `(${exprLabel(e.a)} ${ops[e.op]} ${exprLabel(e.b)})`;
    }
  }
}
