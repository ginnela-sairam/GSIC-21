/**
 * ============================================================================
 *  GSIC-21 · GQuery — Semantic Checker (Language #9)
 * ============================================================================
 *  Validates a parsed program against the frozen AISC-1 ISA and the GQuery
 *  context contract. The checker is machine-agnostic: it validates identifiers
 *  against the CONTEXT VOCABULARY and mnemonics against the ISA table.
 *
 *  Errors (frozen catalog — checker part):
 *    GQ-E07  unknown identifier
 *    GQ-E08  unknown mnemonic literal
 *    GQ-E09  string used in a numeric context
 *    GQ-E10  pin index literal out of 0..63
 *    GQ-E11  LIMIT / EVERY out of 1..10000
 *    GQ-E12  expression must be numeric (timeline / argmax / argmin / energy / diff)
 *    GQ-E15  too many select / watch expressions (max 6)
 *    GQ-E16  reserved keyword used as an identifier
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import type { GqExpr, GqProgram, GqRange, GqStmt } from "./gquery-ast";
import { isaTable } from "./synth";
import { GQ_KEYWORDS } from "./gquery-lexer";

export interface GqCheckError {
  code: "GQ-E04" | "GQ-E07" | "GQ-E08" | "GQ-E09" | "GQ-E10" | "GQ-E11" | "GQ-E12" | "GQ-E15" | "GQ-E16";
  message: string;
  line: number;
  col: number;
}

export interface GqCheckResult {
  ok: boolean;
  program?: GqProgram;
  errors: GqCheckError[];
}

/** Context identifiers available in every row expression. */
export const GQ_CONTEXT_IDENTS = new Set([
  "pc", "cycle", "ereg", "retired", "mnemonic", "halt", "fault", "exit", "tx",
  "pins_in", "pins_out",
]);

/** Deterministic ISA mnemonic set (from the frozen ISA table). */
export const GQ_MNEMONICS: ReadonlySet<string> = new Set(isaTable().map((i) => i.mnemonic));

export const GQ_LIMITS = {
  /** Hard trace horizon (cycles). Recording past this is GQ-E14 at runtime. */
  maxTraceCycles: 65536,
  maxColumns: 6,
  maxLimit: 10000,
  defaultSelectLimit: 1000,
  defaultTimelineLimit: 512,
  defaultWatchLimit: 128,
  pins: 64,
} as const;

/** `every` / `limit` literal bounds (checker-level). */

export function checkGq(program: GqProgram): GqCheckResult {
  const errors: GqCheckError[] = [];
  const mnemonics = GQ_MNEMONICS;

  /** Fold a constant expression to a literal (ints only); null if not constant. */
  const literalOf = (e: GqExpr): number | null => {
    if (e.kind === "int") return e.value;
    if (e.kind === "unary" && e.op === "-") {
      const a = literalOf(e.a);
      return a === null ? null : -a;
    }
    if (e.kind === "binary" && ["+", "-", "*", "&", "|", "^", "<<", ">>"].includes(e.op)) {
      const a = literalOf(e.a);
      const b = literalOf(e.b);
      if (a === null || b === null) return null;
      switch (e.op) {
        case "+": return (a + b) | 0;
        case "-": return (a - b) | 0;
        case "*": return Math.imul(a, b) | 0;
        case "&": return a & b;
        case "|": return a | b;
        case "^": return a ^ b;
        case "<<": return (a << (b & 31)) | 0;
        case ">>": return (a >> (b & 31)) | 0;
      }
    }
    return null;
  };

  const err = (code: GqCheckError["code"], message: string, line: number, col: number) =>
    errors.push({ code, message, line, col });

  /** Type inference: "int" | "str". Unknown → error already recorded. */
  const checkExpr = (e: GqExpr, numericRequired: boolean): "int" | "str" | "bad" => {
    switch (e.kind) {
      case "int":
        return "int";
      case "str": {
        // string literals are mnemonic names — validate against the ISA
        if (!mnemonics.has(e.value)) {
          err("GQ-E08", `Unknown mnemonic ${JSON.stringify(e.value)} — not in the AISC-1 ISA.`, e.pos.line, e.pos.col);
          return "bad";
        }
        return "str";
      }
      case "reg":
        return "int";
      case "flag":
        return "int";
      case "ident": {
        if (GQ_KEYWORDS.has(e.name) && !GQ_CONTEXT_IDENTS.has(e.name)) {
          err("GQ-E16", `"${e.name}" is a reserved keyword — it cannot be used as an identifier.`, e.pos.line, e.pos.col);
          return "bad";
        }
        if (!GQ_CONTEXT_IDENTS.has(e.name)) {
          err("GQ-E07", `Unknown identifier "${e.name}" — the row context is: r0..r15, pc, cycle, ereg, retired, mnemonic, halt, fault, exit, tx, pins_in, pins_out, flag.z|n|c|v, mem[i], pin_in(i), pin_out(i).`, e.pos.line, e.pos.col);
          return "bad";
        }
        return e.name === "mnemonic" ? "str" : "int";
      }
      case "pinin":
      case "pinout": {
        const t = checkExpr(e.index, true);
        // literal bound check (covers plain and negated literal indices)
        const lit = literalOf(e.index);
        if (lit !== null && (lit < 0 || lit >= GQ_LIMITS.pins)) {
          err("GQ-E10", `Pin index ${lit} out of range 0..${GQ_LIMITS.pins - 1}.`, e.pos.line, e.pos.col);
        }
        if (t === "str" || t === "bad") {
          err("GQ-E09", `Pin index must be numeric.`, e.pos.line, e.pos.col);
          return "bad";
        }
        return "int";
      }
      case "mem": {
        const t = checkExpr(e.index, true);
        if (t === "str" || t === "bad") {
          if (t === "str") err("GQ-E09", `Memory index must be numeric.`, e.pos.line, e.pos.col);
          return "bad";
        }
        return "int";
      }
      case "unary": {
        const t = checkExpr(e.a, numericRequired);
        if (t === "str") {
          err("GQ-E09", `Operator "${e.op}" needs a numeric operand, found a string.`, e.pos.line, e.pos.col);
          return "bad";
        }
        return t === "bad" ? "bad" : "int";
      }
      case "binary": {
        const ta = checkExpr(e.a, numericRequired);
        const tb = checkExpr(e.b, numericRequired);
        if (ta === "bad" || tb === "bad") return "bad";
        const cmp = ["==", "!=", "<", "<=", ">", ">="].includes(e.op);
        if (ta === "str" || tb === "str") {
          if (cmp && ta === tb) return "int"; // string == string is fine
          err(
            "GQ-E09",
            `Operator "${e.op}" cannot mix strings and numbers${ta !== tb ? " (string vs number)" : " (strings only support == and !=)"}.`,
            e.pos.line,
            e.pos.col
          );
          return "bad";
        }
        return "int";
      }
    }
  };

  const checkWhere = (stmt: GqStmt, where?: GqExpr) => {
    if (!where) return;
    const t = checkExpr(where, false);
    if (t === "str") {
      err("GQ-E09", `"where" must be a numeric (truthy) condition, found a string.`, where.pos.line, where.pos.col);
    }
  };

  const checkRange = (stmt: GqStmt, over?: GqRange) => {
    if (!over || over.all) return;
    const tf = checkExpr(over.from!, true);
    if (tf === "str") err("GQ-E12", `Range bounds must be numeric.`, over.pos.line, over.pos.col);
    const tt = checkExpr(over.to!, true);
    if (tt === "str") err("GQ-E12", `Range bounds must be numeric.`, over.pos.line, over.pos.col);
    // literal ordering sanity (non-literal bounds are validated at run time)
    if (over.from!.kind === "int" && over.to!.kind === "int" && over.to!.value < over.from!.value) {
      err("GQ-E04", `Range end ${over.to!.value} is before its start ${over.from!.value}.`, over.pos.line, over.pos.col);
    }
  };

  const checkLimitish = (label: string, v: number | undefined, pos: { line: number; col: number }) => {
    if (v === undefined) return;
    if (!Number.isInteger(v) || v < 1 || v > GQ_LIMITS.maxLimit) {
      err("GQ-E11", `${label} must be an integer between 1 and ${GQ_LIMITS.maxLimit}.`, pos.line, pos.col);
    }
  };

  for (const stmt of program.stmts) {
    switch (stmt.kind) {
      case "select": {
        if (stmt.columns.length > GQ_LIMITS.maxColumns) {
          err("GQ-E15", `"select" takes at most ${GQ_LIMITS.maxColumns} expressions, found ${stmt.columns.length}.`, stmt.pos.line, stmt.pos.col);
        }
        for (const c of stmt.columns) checkExpr(c, false);
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        checkLimitish("every", stmt.every, stmt.pos);
        checkLimitish("limit", stmt.limit, stmt.pos);
        break;
      }
      case "timeline": {
        const t = checkExpr(stmt.value, true);
        if (t === "str") err("GQ-E12", `"timeline" needs a numeric expression (strings are not orderable).`, stmt.pos.line, stmt.pos.col);
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        checkLimitish("every", stmt.every, stmt.pos);
        break;
      }
      case "count": {
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        break;
      }
      case "heatmap": {
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        break;
      }
      case "energy": {
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        break;
      }
      case "diff": {
        const ta = checkExpr(stmt.a, true);
        if (ta === "str") err("GQ-E12", `"diff" cycle numbers must be numeric.`, stmt.pos.line, stmt.pos.col);
        const tb = checkExpr(stmt.b, true);
        if (tb === "str") err("GQ-E12", `"diff" cycle numbers must be numeric.`, stmt.pos.line, stmt.pos.col);
        break;
      }
      case "search": {
        const t = checkExpr(stmt.value, true);
        if (t === "str") err("GQ-E12", `"${stmt.op}" needs a numeric expression.`, stmt.pos.line, stmt.pos.col);
        checkWhere(stmt, stmt.where);
        checkRange(stmt, stmt.over);
        break;
      }
      case "watch": {
        if (stmt.columns.length > GQ_LIMITS.maxColumns) {
          err("GQ-E15", `"watch" takes at most ${GQ_LIMITS.maxColumns} expressions, found ${stmt.columns.length}.`, stmt.pos.line, stmt.pos.col);
        }
        for (const c of stmt.columns) checkExpr(c, false);
        checkWhere(stmt, stmt.where);
        checkLimitish("limit", stmt.limit, stmt.pos);
        break;
      }
    }
  }

  return { ok: errors.length === 0, program: errors.length === 0 ? program : undefined, errors };
}
