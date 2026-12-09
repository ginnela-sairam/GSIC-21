/**
 * ============================================================================
 *  GSIC-21 · GQuery — Parser (Language #9)
 * ============================================================================
 *  Recursive-descent parser: tokens → AST. One statement kind per keyword;
 *  clauses (`where`, `over`, `every`, `limit`) are order-tolerant but each
 *  may appear at most once (GQ-E05).
 *
 *  Errors (frozen catalog — parser part):
 *    GQ-E03  unexpected token (expected X)
 *    GQ-E04  malformed OVER range
 *    GQ-E05  duplicate clause
 *    GQ-E06  unknown statement keyword
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { exprLabel, type GqExpr, type GqPos, type GqProgram, type GqRange, type GqStmt } from "./gquery-ast";
import type { GqLexError } from "./gquery-lexer";
import { lexGq } from "./gquery-lexer";

export interface GqParseError {
  code: "GQ-E03" | "GQ-E04" | "GQ-E05" | "GQ-E06";
  message: string;
  line: number;
  col: number;
}

export interface GqParseResult {
  ok: boolean;
  program?: GqProgram;
  errors: (GqParseError | GqLexError)[];
}

/** Statement-start keywords: after clauses, one of these implicitly begins
 *  the next statement — GQuery is newline-friendly (`;` optional). */
const STMT_KEYWORDS = new Set([
  "select", "timeline", "count", "heatmap", "energy", "diff",
  "first", "last", "argmax", "argmin", "watch",
]);

export class GqParser {
  private toks: { kind: string; text: string; line: number; col: number }[] = [];
  private idx = 0;
  private errors: (GqParseError | GqLexError)[] = [];
  private panicLine = -1; // suppress error cascades on the same line

  parse(source: string): GqParseResult {
    const lex = lexGq(source);
    this.errors = [...lex.errors];
    this.toks = lex.tokens;
    this.idx = 0;
    const stmts: GqStmt[] = [];

    while (this.idx < this.toks.length && this.errors.length < 20) {
      if (this.atPunct(";")) { this.idx++; continue; }
      const stmt = this.parseStmt();
      if (stmt) stmts.push(stmt);
      if (this.errors.length >= 20) break;
      // statement boundary: `;`, EOF, or the next statement keyword
      if (this.idx < this.toks.length && !this.atPunct(";")) {
        const t = this.toks[this.idx];
        const isStmtStart = t.kind === "ident" && STMT_KEYWORDS.has(t.text);
        if (!isStmtStart) {
          if (t.line !== this.panicLine) {
            this.err("GQ-E03", `Expected ";" (or a new statement) , found ${JSON.stringify(t.text)}.`, t.line, t.col);
            this.panicLine = t.line;
          }
          this.idx++;
        }
      }
    }

    return { ok: this.errors.length === 0 && stmts.length > 0, program: stmts.length ? { stmts } : undefined, errors: this.errors };
  }

  /* ------------------------------ primitives ----------------------------- */

  private peek(offset = 0) {
    return this.toks[this.idx + offset];
  }
  private next() {
    return this.toks[this.idx++];
  }
  private err(code: GqParseError["code"], message: string, line: number, col: number) {
    this.errors.push({ code, message, line, col });
  }
  private pos(t: { line: number; col: number }): GqPos {
    return { line: t.line, col: t.col };
  }
  private atPunct(p: string, offset = 0) {
    const t = this.peek(offset);
    return !!t && t.kind === "punct" && t.text === p;
  }
  private atStmtStart(offset = 0) {
    const t = this.peek(offset);
    return !!t && t.kind === "ident" && STMT_KEYWORDS.has(t.text);
  }
  private atOp(o: string, offset = 0) {
    const t = this.peek(offset);
    return !!t && t.kind === "op" && t.text === o;
  }
  private atKw(word: string, offset = 0) {
    const t = this.peek(offset);
    return !!t && t.kind === "ident" && t.text === word;
  }
  private expectPunct(p: string) {
    const t = this.peek();
    if (!t || t.kind !== "punct" || t.text !== p) {
      this.err("GQ-E03", `Expected "${p}"${t ? `, found ${JSON.stringify(t.text)}` : ", found end of query"}.`, t?.line ?? 0, t?.col ?? 0);
      return null;
    }
    return this.next();
  }
  private expectInt(): number | null {
    const t = this.peek();
    if (t && t.kind === "int") { this.next(); return parseInt(t.text, 10); }
    if (t && t.kind === "hex") { this.next(); return parseInt(t.text.slice(2), 16); }
    this.err("GQ-E03", `Expected a number${t ? `, found ${JSON.stringify(t.text)}` : ", found end of query"}.`, t?.line ?? 0, t?.col ?? 0);
    return null;
  }

  /* ----------------------------- statements ------------------------------ */

  private parseStmt(): GqStmt | null {
    const t = this.peek();
    if (!t) return null;
    if (t.kind !== "ident") {
      this.err("GQ-E03", `Expected a statement keyword, found ${JSON.stringify(t.text)}.`, t.line, t.col);
      this.idx++;
      return null;
    }
    const pos = this.pos(t);
    switch (t.text) {
      case "select": return this.parseSelect();
      case "timeline": return this.parseTimeline();
      case "count": return this.parseCount();
      case "heatmap": return this.parseHeatmap();
      case "energy": return this.parseEnergy();
      case "diff": return this.parseDiff();
      case "first":
      case "last":
      case "argmax":
      case "argmin": return this.parseSearch(t.text as "first" | "last" | "argmax" | "argmin");
      case "watch": return this.parseWatch();
      default:
        this.err("GQ-E06", `Unknown statement "${t.text}" — expected select, timeline, count, heatmap, energy, diff, first, last, argmax, argmin or watch.`, t.line, t.col);
        this.idx++;
        return null;
    }
  }

  /** Shared clause parsing: `where <expr>`, `over <range>`, `every <n>`, `limit <n>`. */
  private parseClauses(
    pos: GqPos,
    allow: { where: boolean; over: boolean; every: boolean; limit: boolean }
  ): { where?: GqExpr; over?: GqRange; every?: number; limit?: number } {
    let where: GqExpr | undefined;
    let over: GqRange | undefined;
    let every: number | undefined;
    let limit: number | undefined;

    for (let guard = 0; guard < 8; guard++) {
      if (this.atKw("where")) {
        if (!allow.where) { const t = this.next(); this.err("GQ-E03", `Clause "where" is not allowed here.`, t.line, t.col); break; }
        if (where !== undefined) { const t = this.next(); this.err("GQ-E05", `Duplicate "where" clause.`, t.line, t.col); break; }
        this.next();
        where = this.parseExpr() ?? undefined;
      } else if (this.atKw("over")) {
        if (!allow.over) { const t = this.next(); this.err("GQ-E03", `Clause "over" is not allowed here.`, t.line, t.col); break; }
        if (over !== undefined) { const t = this.next(); this.err("GQ-E05", `Duplicate "over" clause.`, t.line, t.col); break; }
        this.next();
        over = this.parseRange(pos);
      } else if (this.atKw("every")) {
        if (!allow.every) { const t = this.next(); this.err("GQ-E03", `Clause "every" is not allowed here.`, t.line, t.col); break; }
        if (every !== undefined) { const t = this.next(); this.err("GQ-E05", `Duplicate "every" clause.`, t.line, t.col); break; }
        this.next();
        every = this.expectInt() ?? undefined;
      } else if (this.atKw("limit")) {
        if (!allow.limit) { const t = this.next(); this.err("GQ-E03", `Clause "limit" is not allowed here.`, t.line, t.col); break; }
        if (limit !== undefined) { const t = this.next(); this.err("GQ-E05", `Duplicate "limit" clause.`, t.line, t.col); break; }
        this.next();
        limit = this.expectInt() ?? undefined;
      } else break;
    }
    return { where, over, every, limit };
  }

  private parseRange(stmtPos: GqPos): GqRange {
    const t = this.peek();
    if (t && t.kind === "ident" && t.text === "all") {
      this.next();
      return { pos: stmtPos, all: true };
    }
    if (t && t.kind === "ident" && t.text === "cycles") {
      this.next();
      const from = this.parseExpr();
      if (!this.atOp("..")) {
        const t2 = this.peek();
        this.err("GQ-E04", `Expected ".." in "cycles <from>..<to>"${t2 ? `, found ${JSON.stringify(t2.text)}` : ""}.`, t2?.line ?? 0, t2?.col ?? 0);
        return { pos: stmtPos, all: true };
      }
      this.next(); // ..
      const to = this.parseExpr();
      return { pos: stmtPos, all: false, from: from ?? undefined, to: to ?? undefined };
    }
    this.err("GQ-E04", `Expected "all" or "cycles <from>..<to>" after "over"${t ? `, found ${JSON.stringify(t.text)}` : ""}.`, t?.line ?? 0, t?.col ?? 0);
    if (t) this.idx++;
    return { pos: stmtPos, all: true };
  }

  private parseSelect(): GqStmt | null {
    const t = this.next()!; // select
    const pos = this.pos(t);
    const columns: GqExpr[] = [];
    const labels: string[] = [];
    for (let guard = 0; guard < 12; guard++) {
      if (this.atKw("where") || this.atKw("over") || this.atKw("every") || this.atKw("limit") || this.atStmtStart() || this.atPunct(";") || this.idx >= this.toks.length) break;
      const e = this.parseExpr();
      if (!e) break;
      columns.push(e);
      labels.push(exprLabel(e));
      if (this.atPunct(",")) { this.next(); continue; }
      break;
    }
    if (columns.length === 0) {
      this.err("GQ-E03", `"select" needs at least one expression.`, pos.line, pos.col);
      return null;
    }
    const cl = this.parseClauses(pos, { where: true, over: true, every: true, limit: true });
    return { kind: "select", pos, columns, labels, ...cl };
  }

  private parseTimeline(): GqStmt | null {
    const t = this.next()!; // timeline
    const pos = this.pos(t);
    const value = this.parseExpr();
    if (!value) { this.err("GQ-E03", `"timeline" needs an expression.`, pos.line, pos.col); return null; }
    const cl = this.parseClauses(pos, { where: true, over: true, every: true, limit: false });
    return { kind: "timeline", pos, value, label: exprLabel(value), ...cl };
  }

  private parseCount(): GqStmt | null {
    const t = this.next()!; // count
    const pos = this.pos(t);
    const whatTok = this.peek();
    let what: "retired" | "cycles" | "faults" | "txbytes";
    if (whatTok && whatTok.kind === "ident" && ["retired", "cycles", "faults", "txbytes"].includes(whatTok.text)) {
      what = whatTok.text as "retired" | "cycles" | "faults" | "txbytes";
      this.next();
    } else {
      this.err("GQ-E03", `"count" expects retired, cycles, faults or txbytes${whatTok ? `, found ${JSON.stringify(whatTok.text)}` : ""}.`, whatTok?.line ?? 0, whatTok?.col ?? 0);
      what = "retired";
      if (whatTok) this.idx++;
    }
    const cl = this.parseClauses(pos, { where: true, over: true, every: false, limit: false });
    return { kind: "count", pos, what, ...cl };
  }

  private parseHeatmap(): GqStmt | null {
    const t = this.next()!; // heatmap
    const pos = this.pos(t);
    const keyTok = this.peek();
    let key: "mnemonic" | "opcode" | "regwrite" | "memwrite" | "pin";
    if (keyTok && keyTok.kind === "ident" && ["mnemonic", "opcode", "regwrite", "memwrite", "pin"].includes(keyTok.text)) {
      key = keyTok.text as "mnemonic" | "opcode" | "regwrite" | "memwrite" | "pin";
      this.next();
    } else {
      this.err("GQ-E03", `"heatmap" expects mnemonic, opcode, regwrite, memwrite or pin${keyTok ? `, found ${JSON.stringify(keyTok.text)}` : ""}.`, keyTok?.line ?? 0, keyTok?.col ?? 0);
      key = "mnemonic";
      if (keyTok) this.idx++;
    }
    const cl = this.parseClauses(pos, { where: true, over: true, every: false, limit: false });
    return { kind: "heatmap", pos, key, ...cl };
  }

  private parseEnergy(): GqStmt | null {
    const t = this.next()!; // energy
    const pos = this.pos(t);
    const cl = this.parseClauses(pos, { where: true, over: true, every: false, limit: false });
    return { kind: "energy", pos, ...cl };
  }

  private parseDiff(): GqStmt | null {
    const t = this.next()!; // diff
    const pos = this.pos(t);
    const a = this.parseExpr();
    if (!a) { this.err("GQ-E03", `"diff" needs two cycle numbers.`, pos.line, pos.col); return null; }
    const vsTok = this.peek();
    if (!vsTok || vsTok.kind !== "ident" || vsTok.text !== "vs") {
      this.err("GQ-E03", `Expected "vs" in "diff <cycleA> vs <cycleB>"${vsTok ? `, found ${JSON.stringify(vsTok.text)}` : ""}.`, vsTok?.line ?? 0, vsTok?.col ?? 0);
      return null;
    }
    this.next();
    const b = this.parseExpr();
    if (!b) return null;
    return { kind: "diff", pos, a, b };
  }

  private parseSearch(op: "first" | "last" | "argmax" | "argmin"): GqStmt | null {
    const t = this.next()!;
    const pos = this.pos(t);
    const value = this.parseExpr();
    if (!value) { this.err("GQ-E03", `"${op}" needs an expression.`, pos.line, pos.col); return null; }
    const cl = this.parseClauses(pos, { where: true, over: true, every: false, limit: false });
    return { kind: "search", pos, op, value, label: exprLabel(value), ...cl };
  }

  private parseWatch(): GqStmt | null {
    const t = this.next()!; // watch
    const pos = this.pos(t);
    const columns: GqExpr[] = [];
    const labels: string[] = [];
    for (let guard = 0; guard < 12; guard++) {
      if (this.atKw("where") || this.atKw("limit") || this.atStmtStart() || this.atPunct(";") || this.idx >= this.toks.length) break;
      const e = this.parseExpr();
      if (!e) break;
      columns.push(e);
      labels.push(exprLabel(e));
      if (this.atPunct(",")) { this.next(); continue; }
      break;
    }
    if (columns.length === 0) {
      this.err("GQ-E03", `"watch" needs at least one expression.`, pos.line, pos.col);
      return null;
    }
    const cl = this.parseClauses(pos, { where: true, over: false, every: false, limit: true });
    return { kind: "watch", pos, columns, labels, ...cl };
  }

  /* ----------------------------- expressions ----------------------------- */

  private parseExpr(): GqExpr | null {
    return this.parseOr();
  }

  private parseOr(): GqExpr | null {
    let a = this.parseAnd();
    if (!a) return null;
    while (this.atKw("or")) {
      const t = this.next()!;
      const b = this.parseAnd();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "or", a, b };
    }
    return a;
  }

  private parseAnd(): GqExpr | null {
    let a = this.parseNot();
    if (!a) return null;
    while (this.atKw("and")) {
      const t = this.next()!;
      const b = this.parseNot();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "and", a, b };
    }
    return a;
  }

  private parseNot(): GqExpr | null {
    if (this.atKw("not")) {
      const t = this.next()!;
      const a = this.parseNot();
      if (!a) return null;
      return { kind: "unary", pos: this.pos(t), op: "not", a };
    }
    return this.parseCmp();
  }

  private parseCmp(): GqExpr | null {
    const a = this.parseBitOr();
    if (!a) return null;
    const t = this.peek();
    if (t && t.kind === "op" && ["==", "!=", "<", "<=", ">", ">="].includes(t.text)) {
      this.next();
      const b = this.parseBitOr();
      if (!b) return null;
      return { kind: "binary", pos: this.pos(t), op: t.text as "==" | "!=" | "<" | "<=" | ">" | ">=", a, b };
    }
    return a;
  }

  private parseBitOr(): GqExpr | null {
    let a = this.parseBitXor();
    if (!a) return null;
    while (this.atOp("|")) {
      const t = this.next()!;
      const b = this.parseBitXor();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "|", a, b };
    }
    return a;
  }

  private parseBitXor(): GqExpr | null {
    let a = this.parseBitAnd();
    if (!a) return null;
    while (this.atOp("^")) {
      const t = this.next()!;
      const b = this.parseBitAnd();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "^", a, b };
    }
    return a;
  }

  private parseBitAnd(): GqExpr | null {
    let a = this.parseShift();
    if (!a) return null;
    while (this.atOp("&")) {
      const t = this.next()!;
      const b = this.parseShift();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "&", a, b };
    }
    return a;
  }

  private parseShift(): GqExpr | null {
    let a = this.parseAdd();
    if (!a) return null;
    while (this.atOp("<<") || this.atOp(">>")) {
      const t = this.next()!;
      const b = this.parseAdd();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: t.text as "<<" | ">>", a, b };
    }
    return a;
  }

  private parseAdd(): GqExpr | null {
    let a = this.parseMul();
    if (!a) return null;
    while (this.atOp("+") || this.atOp("-")) {
      const t = this.next()!;
      const b = this.parseMul();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: t.text as "+" | "-", a, b };
    }
    return a;
  }

  private parseMul(): GqExpr | null {
    let a = this.parseUnary();
    if (!a) return null;
    while (this.atOp("*")) {
      const t = this.next()!;
      const b = this.parseUnary();
      if (!b) return null;
      a = { kind: "binary", pos: this.pos(t), op: "*", a, b };
    }
    return a;
  }

  private parseUnary(): GqExpr | null {
    if (this.atOp("-")) {
      const t = this.next()!;
      const a = this.parseUnary();
      if (!a) return null;
      return { kind: "unary", pos: this.pos(t), op: "-", a };
    }
    return this.parsePrimary();
  }

  private parsePrimary(): GqExpr | null {
    const t = this.peek();
    if (!t) {
      this.err("GQ-E03", "Expected an expression, found end of query.", 0, 0);
      return null;
    }
    const pos = this.pos(t);

    if (t.kind === "int" || t.kind === "hex") {
      this.next();
      const v = t.kind === "int" ? parseInt(t.text, 10) : parseInt(t.text.slice(2), 16);
      return { kind: "int", pos, value: v };
    }
    if (t.kind === "string") {
      this.next();
      return { kind: "str", pos, value: t.text };
    }
    if (t.kind === "punct" && t.text === "(") {
      this.next();
      const e = this.parseExpr();
      if (!e) return null;
      if (!this.expectPunct(")")) return null;
      return e;
    }
    if (t.kind === "ident") {
      // true / false
      if (t.text === "true") { this.next(); return { kind: "int", pos, value: 1 }; }
      if (t.text === "false") { this.next(); return { kind: "int", pos, value: 0 }; }
      // register r0..r15
      if (/^r([0-9]|1[0-5])$/.test(t.text)) {
        this.next();
        return { kind: "reg", pos, index: parseInt(t.text.slice(1), 10) };
      }
      // flag.z / flag.n / flag.c / flag.v
      if (t.text === "flag" && this.peek(1)?.kind === "punct" && this.peek(1)?.text === ".") {
        const w = this.peek(2);
        if (w && w.kind === "ident" && ["z", "n", "c", "v"].includes(w.text)) {
          this.next(); this.next(); this.next();
          return { kind: "flag", pos, which: w.text as "z" | "n" | "c" | "v" };
        }
        this.err("GQ-E03", `Expected z, n, c or v after "flag."${w ? `, found ${JSON.stringify(w.text)}` : ""}.`, w?.line ?? t.line, w?.col ?? t.col);
        return null;
      }
      // functions
      if (t.text === "mem") {
        this.next();
        if (!this.expectPunct("[")) return null;
        const idx = this.parseExpr();
        if (!idx) return null;
        if (!this.expectPunct("]")) return null;
        return { kind: "mem", pos, index: idx };
      }
      if (t.text === "pin_in" || t.text === "pin_out") {
        const which = t.text as "pin_in" | "pin_out";
        this.next();
        if (!this.expectPunct("(")) return null;
        const idx = this.parseExpr();
        if (!idx) return null;
        if (!this.expectPunct(")")) return null;
        return { kind: which === "pin_in" ? "pinin" : "pinout", pos, index: idx };
      }
      // plain context identifier
      this.next();
      return { kind: "ident", pos, name: t.text };
    }

    this.err("GQ-E03", `Expected an expression, found ${JSON.stringify(t.text)}.`, t.line, t.col);
    this.idx++;
    return null;
  }
}

export function parseGq(source: string): GqParseResult {
  return new GqParser().parse(source);
}
