/**
 * ============================================================================
 *  GSIC-21 · GTest — Language #6: Verification & Formal Properties
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  ITERATION 9 "VERIFY". Trustworthy silicon, community-grade cost:
 *
 *    A test file describes a SUBJECT (a built-in program, inline GASM or
 *    inline GScript), then TESTS it:
 *
 *        subject program "add2"
 *
 *        test "the sum lands in memory"
 *          run
 *          expect mem[512] == 3996
 *          expect uart == "3996\n"
 *          expect exit == 0
 *        end
 *
 *        test "within the performance envelope"
 *          run
 *          expect cycles <= 800
 *          expect energy <= 6000
 *        end
 *
 *    PROPERTIES run the same subject over deterministic random worlds:
 *
 *        property "doubling is exact" cases 32 seed 7
 *          pins = rand
 *          run
 *          expect mem[600] == (pins_in & 15) * 2
 *        end
 *
 *  Every suite automatically produces:
 *    · COVERAGE   — which instructions, words and source lines executed
 *    · THE DETERMINISM PROOF — the whole suite runs twice; both passes
 *      must produce identical state hashes, or the suite fails.
 *
 *  The runner never sleeps, never skips, never flakes: same file, same
 *  verdict, forever. Diagnostics carry line numbers (GT-E01..GT-E20).
 * ============================================================================
 */

import { assemble, type AsmResult } from "./assembler";
import { buildGscript } from "./gscript";
import { Machine } from "./simulator";
import { BY_OPCODE, INSTRUCTION_COUNT, pragatiG1, type ChipDefinition } from "./isa-spec";
import { PROGRAMS } from "./programs";
import { CHIP_ENTRIES, getBuiltinChip } from "./chips";
import { stateHashOf } from "./gsp";

/* ========================================================================== *
 *  Diagnostics — the frozen GTest catalog
 * ========================================================================== */

export interface GtError {
  line: number;
  code: string;
  message: string;
}

export const GT_ERRORS: Record<string, string> = {
  "GT-E01": "unrecognized token",
  "GT-E02": "unterminated string literal",
  "GT-E03": "malformed number",
  "GT-E04": "a string literal is required here",
  "GT-E05": "unknown statement",
  "GT-E06": "statement only allowed inside a test or property",
  "GT-E07": "missing 'end' for this block",
  "GT-E08": "duplicate test or property name",
  "GT-E09": "unknown name in expression",
  "GT-E10": "register expected R0..R15",
  "GT-E11": "comparison operator expected",
  "GT-E12": "memory index out of range 0..16383",
  "GT-E13": "pin index out of range 0..31",
  "GT-E14": "cases must be 1..4096",
  "GT-E15": "seed must be 0..2147483647",
  "GT-E16": "no subject defined before the first test",
  "GT-E17": "unknown built-in program id",
  "GT-E18": "the subject failed to assemble or compile",
  "GT-E19": "'rand' is only allowed in property setup lines",
  "GT-E20": "steps must be 1..250000",
};

/* ========================================================================== *
 *  Lexer — line oriented, with raw subject blocks
 * ========================================================================== */

type TokKind = "word" | "number" | "string" | "op";

interface Token {
  kind: TokKind;
  text: string;
  value?: number;
}

function lexLine(src: string, line: number): Token[] {
  const toks: Token[] = [];
  let i = 0;
  const s = src;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\r") { i++; continue; }
    if (ch === "#") break; // comment runs to end of line
    if (ch === '"') {
      let j = i + 1;
      let out = "";
      let closed = false;
      while (j < s.length) {
        const c = s[j];
        if (c === "\\") {
          const n = s[j + 1];
          if (n === "n") out += "\n";
          else if (n === "t") out += "\t";
          else if (n === "r") out += "\r";
          else if (n === "\\") out += "\\";
          else if (n === '"') out += '"';
          else if (n === "x") {
            const hex = s.slice(j + 2, j + 4);
            if (/^[0-9a-fA-F]{2}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); j += 4; continue; }
            out += "x";
          } else out += n;
          j += 2;
          continue;
        }
        if (c === '"') { closed = true; j++; break; }
        out += c;
        j++;
      }
      if (!closed) throw new GtSyntaxError(line, "GT-E02", `line ${line}: ${GT_ERRORS["GT-E02"]}.`);
      toks.push({ kind: "string", text: out });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const rest = s.slice(i);
      const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+)/.exec(rest);
      // 0x/0b prefixes that don't complete are malformed numbers, not two tokens
      if (!m || (/^0[xXbB]/.test(rest) && m[1].length < 3)) {
        const badTok = /^[^\s#]*/.exec(rest)![0];
        throw new GtSyntaxError(line, "GT-E03", `line ${line}: ${GT_ERRORS["GT-E03"]} '${badTok}'.`);
      }
      const t = m[1];
      const v = t.startsWith("0x") || t.startsWith("0X") ? parseInt(t.slice(2), 16)
        : t.startsWith("0b") || t.startsWith("0B") ? parseInt(t.slice(2), 2)
        : parseInt(t, 10);
      if (!Number.isFinite(v)) throw new GtSyntaxError(line, "GT-E03", `line ${line}: ${GT_ERRORS["GT-E03"]} '${t}'.`);
      toks.push({ kind: "number", text: t, value: v });
      i += t.length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(s.slice(i))!;
      toks.push({ kind: "word", text: m[0] });
      i += m[0].length;
      continue;
    }
    // operators
    const two = s.slice(i, i + 2);
    if (two === "==" || two === "!=" || two === "<=" || two === ">=" || two === "//" || two === "<<" || two === ">>") {
      toks.push({ kind: "op", text: two });
      i += 2;
      continue;
    }
    if ("<>+-*%()[],&|^~=".includes(ch)) {
      toks.push({ kind: "op", text: ch });
      i++;
      continue;
    }
    throw new GtSyntaxError(line, "GT-E01", `line ${line}: ${GT_ERRORS["GT-E01"]} '${ch}'.`);
  }
  return toks;
}

class GtSyntaxError extends Error {
  constructor(public line: number, public code: string, message: string) {
    super(message);
  }
}

/* ========================================================================== *
 *  AST
 * ========================================================================== */

export type ExprNode =
  | { k: "num"; v: number }
  | { k: "str"; v: string }
  | { k: "reg"; r: number }
  | { k: "view"; name: string }
  | { k: "mem"; idx: ExprNode }
  | { k: "un"; op: "-" | "+" | "~"; a: ExprNode }
  | { k: "bin"; op: "+" | "-" | "*" | "//" | "%" | "&" | "|" | "^" | "<<" | ">>"; a: ExprNode; b: ExprNode };

interface ExpectStmt {
  s: "expect";
  a: ExprNode;
  op: "==" | "!=" | "<=" | ">=" | "<" | ">" | "contains";
  b: ExprNode;
  line: number;
}
interface PinsStmt { s: "pins"; pin: ExprNode | null; value: ExprNode; line: number; }
interface MemStmt { s: "mem"; addr: ExprNode; value: ExprNode; line: number; }
interface FeedStmt { s: "feed"; text: string; line: number; }
interface RunStmt { s: "run"; steps: ExprNode | null; line: number; }

type BodyStmt = ExpectStmt | PinsStmt | MemStmt | FeedStmt | RunStmt;

export interface TestDecl {
  kind: "test" | "property";
  name: string;
  cases: number;
  seed: number;
  body: BodyStmt[];
  line: number;
}

export interface SubjectDecl {
  kind: "program" | "gasm" | "gscript";
  programId?: string;
  code?: string;
  line: number;
}

export interface GtestFile {
  subject: SubjectDecl;
  chipName: string | null;
  tests: TestDecl[];
}

export interface GtestCompileResult {
  ok: boolean;
  errors: GtError[];
  file: GtestFile | null;
}

/* ========================================================================== *
 *  Parser
 * ========================================================================== */

class Parser {
  private lines: { n: number; text: string }[];
  private pos = 0;
  subject: SubjectDecl | null = null;
  chipName: string | null = null;
  tests: TestDecl[] = [];
  names = new Set<string>();

  constructor(source: string) {
    this.lines = source.split("\n").map((t, i) => ({ n: i + 1, text: t }));
  }

  private err(line: number, code: string, extra = ""): never {
    throw new GtSyntaxError(line, code, `line ${line}: ${GT_ERRORS[code]}${extra ? " " + extra : ""}.`);
  }

  parse(): void {
    while (this.pos < this.lines.length) {
      const { n, text } = this.lines[this.pos];
      const trimmed = text.trim();
      if (trimmed === "" || trimmed.startsWith("#")) { this.pos++; continue; }
      const head = lexLine(text, n);
      if (head.length === 0) { this.pos++; continue; }
      const first = head[0];
      if (first.kind !== "word") this.err(n, "GT-E05", `— statements start with a keyword`);
      switch (first.text) {
        case "subject": {
          if (this.subject) this.err(n, "GT-E05", "— only one subject per file");
          this.subject = this.parseSubject(n, head);
          break;
        }
        case "chip": {
          const arg = head[1];
          if (!arg || arg.kind !== "string") this.err(n, "GT-E04");
          this.chipName = arg.text;
          if (head.length > 2) this.err(n, "GT-E05", "— nothing follows the chip name");
          break;
        }
        case "test":
        case "property": {
          const t = this.parseTest(first.text as "test" | "property", n, head);
          if (this.names.has(t.name)) this.err(n, "GT-E08", `'${t.name}'`);
          this.names.add(t.name);
          this.tests.push(t);
          break;
        }
        default: {
          const BODY_KEYWORDS = new Set(["pins", "mem", "feed", "run", "expect"]);
          if (BODY_KEYWORDS.has(first.text)) this.err(n, "GT-E06", `— '${first.text}' belongs inside a test or property`);
          this.err(n, "GT-E05", `'${first.text}'`);
        }
      }
      this.pos++;
    }
    if (!this.subject) this.err(this.lines.length, "GT-E16");
    for (const t of this.tests) {
      if (t.body.length === 0) this.err(t.line, "GT-E05", `— '${t.name}' has an empty body`);
    }
  }

  private parseSubject(line: number, head: Token[]): SubjectDecl {
    const kindTok = head[1];
    if (!kindTok || kindTok.kind !== "word") this.err(line, "GT-E05", "— subject program | gasm | gscript");
    if (kindTok.text === "program") {
      const arg = head[2];
      if (!arg || arg.kind !== "string") this.err(line, "GT-E04");
      if (head.length > 3) this.err(line, "GT-E05", "— nothing follows the program id");
      return { kind: "program", programId: arg.text, line };
    }
    if (kindTok.text === "gasm" || kindTok.text === "gscript") {
      if (head.length > 2) this.err(line, "GT-E05", `— nothing follows 'subject ${kindTok.text}'`);
      const code: string[] = [];
      this.pos++;
      while (this.pos < this.lines.length) {
        const l = this.lines[this.pos];
        if (l.text.trim() === "end") break;
        code.push(l.text);
        this.pos++;
      }
      if (this.pos >= this.lines.length) this.err(line, "GT-E07");
      return { kind: kindTok.text as "gasm" | "gscript", code: code.join("\n"), line };
    }
    this.err(line, "GT-E05", `— unknown subject kind '${kindTok.text}'`);
  }

  private parseTest(kind: "test" | "property", line: number, head: Token[]): TestDecl {
    const nameTok = head[1];
    if (!nameTok || nameTok.kind !== "string") this.err(line, "GT-E04");
    const decl: TestDecl = { kind, name: nameTok.text, cases: 1, seed: 1, body: [], line };
    let i = 2;
    if (kind === "property") {
      // property "name" cases N [seed S]
      const casesTok = head[i];
      if (!casesTok || casesTok.kind !== "word" || casesTok.text !== "cases") this.err(line, "GT-E05", "— properties declare 'cases N'");
      const nTok = head[i + 1];
      if (!nTok || nTok.kind !== "number") this.err(line, "GT-E03");
      if (nTok.value! < 1 || nTok.value! > 4096) this.err(line, "GT-E14");
      decl.cases = nTok.value!;
      i += 2;
      if (head[i] && head[i].kind === "word" && head[i].text === "seed") {
        const sTok = head[i + 1];
        if (!sTok || sTok.kind !== "number") this.err(line, "GT-E03");
        if (sTok.value! < 0 || sTok.value! > 2147483647) this.err(line, "GT-E15");
        decl.seed = sTok.value!;
        i += 2;
      }
    }
    if (head.length > i) this.err(line, "GT-E05", "— unexpected trailing tokens");
    // body lines until 'end'
    this.pos++;
    while (this.pos < this.lines.length) {
      const l = this.lines[this.pos];
      const trimmed = l.text.trim();
      if (trimmed === "") { this.pos++; continue; }
      if (trimmed.startsWith("#")) { this.pos++; continue; }
      if (trimmed === "end") {
        this.checkRandUsage(decl);
        return decl;
      }
      decl.body.push(this.parseBodyLine(l.n, l.text));
      this.pos++;
    }
    this.err(line, "GT-E07");
  }

  /** Body-level semantic checks: GT-E19 (rand placement) and GT-E20 (steps range). */
  private checkRandUsage(decl: TestDecl): void {
    const usesRand = (e: ExprNode | null): boolean => {
      if (!e) return false;
      if (e.k === "view" && e.name === "rand") return true;
      if (e.k === "un") return usesRand(e.a);
      if (e.k === "bin") return usesRand(e.a) || usesRand(e.b);
      if (e.k === "mem") return usesRand(e.idx);
      return false;
    };
    const literalOf = (e: ExprNode | null): number | null => {
      if (e && e.k === "un" && e.op === "-") { const v = literalOf(e.a); return v === null ? null : -v; }
      return e && e.k === "num" ? e.v : null;
    };
    for (const st of decl.body) {
      // GT-E19 — rand only in property setup lines (pins/mem values)
      const randChecks: ExprNode[] = [];
      if (st.s === "pins") { randChecks.push(st.pin ?? st.value, st.value); }
      else if (st.s === "mem") { randChecks.push(st.addr, st.value); }
      else if (st.s === "run" && st.steps !== null) randChecks.push(st.steps);
      else if (st.s === "expect") { randChecks.push(st.a, st.b); }
      const isSetup = st.s === "pins" || st.s === "mem";
      if (usesRand(randChecks[0]) || usesRand(randChecks[1])) {
        if (decl.kind !== "property" || !isSetup) this.err(st.line, "GT-E19");
      }
      // GT-E20 — literal step counts stay inside the safety cap
      if (st.s === "run" && st.steps !== null) {
        const v = literalOf(st.steps);
        if (v !== null && (v < 1 || v > 250000)) this.err(st.line, "GT-E20");
      }
    }
  }

  private parseBodyLine(line: number, text: string): BodyStmt {
    const toks = lexLine(text, line);
    if (toks.length === 0) throw new GtSyntaxError(line, "GT-E05", `line ${line}: empty statement.`);
    const head = toks[0];
    if (head.kind !== "word") this.err(line, "GT-E05");
    const p = new ExprParser(toks, line);
    switch (head.text) {
      case "pins": {
        // pins N = expr | pins = expr
        p.next(); // consume 'pins'
        let pin: ExprNode | null = null;
        if (p.peekOp("=")) {
          p.next();
        } else {
          pin = p.parseExpr();
          p.expectOp("=");
        }
        const value = p.parseExpr();
        p.expectEnd();
        return { s: "pins", pin, value, line };
      }
      case "mem": {
        p.next();
        const addr = p.parseExpr();
        p.expectOp("=");
        const value = p.parseExpr();
        p.expectEnd();
        return { s: "mem", addr, value, line };
      }
      case "feed": {
        p.next();
        const t = p.peek();
        if (!t || t.kind !== "string") this.err(line, "GT-E04");
        p.next();
        p.expectEnd();
        return { s: "feed", text: t.text, line };
      }
      case "run": {
        p.next();
        if (p.atEnd()) return { s: "run", steps: null, line };
        const kw = p.peek();
        if (!kw || kw.kind !== "word" || kw.text !== "steps") this.err(line, "GT-E05", "— 'run' or 'run steps N'");
        p.next();
        const steps = p.parseExpr();
        p.expectEnd();
        return { s: "run", steps, line };
      }
      case "expect": {
        p.next();
        const a = p.parseExpr();
        const opTok = p.peek();
        const OPS: Record<string, ExpectStmt["op"]> = {
          "==": "==", "!=": "!=", "<=": "<=", ">=": ">=", "<": "<", ">": ">", "contains": "contains",
        };
        let op: ExpectStmt["op"];
        if (opTok && opTok.kind === "op" && OPS[opTok.text]) { op = OPS[opTok.text]; p.next(); }
        else if (opTok && opTok.kind === "word" && opTok.text === "contains") { op = "contains"; p.next(); }
        else this.err(line, "GT-E11");
        const b = p.parseExpr();
        p.expectEnd();
        return { s: "expect", a, op, b, line };
      }
      default:
        this.err(line, "GT-E05", `'${head.text}'`);
    }
  }
}

/* ---------------------------- expression parser --------------------------- */

const VIEWS = new Set([
  "cycle", "cycles", "energy", "instr", "exit", "pins_in", "pins_out",
  "case", "seed", "rand", "uart", "state",
]);

class ExprParser {
  private i = 0;
  constructor(private toks: Token[], private line: number) {}

  peek(): Token | undefined { return this.toks[this.i]; }
  next(): Token | undefined { return this.toks[this.i++]; }
  atEnd(): boolean { return this.i >= this.toks.length; }
  peekOp(op: string): boolean {
    const t = this.peek();
    return !!t && t.kind === "op" && t.text === op;
  }
  expectOp(op: string): void {
    if (!this.peekOp(op)) this.fail("GT-E05", `expected '${op}'`);
    this.i++;
  }
  expectEnd(): void {
    if (!this.atEnd()) this.fail("GT-E05", "unexpected trailing tokens");
  }
  private fail(code: string, extra: string): never {
    throw new GtSyntaxError(this.line, code, `line ${this.line}: ${GT_ERRORS[code]} — ${extra}.`);
  }

  parseExpr(): ExprNode {
    // precedence ladder (loosest → tightest), matching GScript exactly:
    //   |   ^   &   << >>   + -   * // %
    let a = this.parseXor();
    while (this.peekOp("|")) {
      this.next();
      a = { k: "bin", op: "|", a, b: this.parseXor() };
    }
    return a;
  }
  private parseXor(): ExprNode {
    let a = this.parseAnd();
    while (this.peekOp("^")) {
      this.next();
      a = { k: "bin", op: "^", a, b: this.parseAnd() };
    }
    return a;
  }
  private parseAnd(): ExprNode {
    let a = this.parseShift();
    while (this.peekOp("&")) {
      this.next();
      a = { k: "bin", op: "&", a, b: this.parseShift() };
    }
    return a;
  }
  private parseShift(): ExprNode {
    let a = this.parseAdd();
    while (this.peekOp("<<") || this.peekOp(">>")) {
      const op = this.next()!.text as "<<" | ">>";
      a = { k: "bin", op, a, b: this.parseAdd() };
    }
    return a;
  }
  private parseAdd(): ExprNode {
    let a = this.parseTerm();
    while (this.peekOp("+") || this.peekOp("-")) {
      const op = this.next()!.text as "+" | "-";
      a = { k: "bin", op, a, b: this.parseTerm() };
    }
    return a;
  }
  private parseTerm(): ExprNode {
    let a = this.parseUnary();
    while (this.peekOp("*") || this.peekOp("//") || this.peekOp("%")) {
      const op = this.next()!.text as "*" | "//" | "%";
      a = { k: "bin", op, a, b: this.parseUnary() };
    }
    return a;
  }
  private parseUnary(): ExprNode {
    if (this.peekOp("-")) { this.next(); return { k: "un", op: "-", a: this.parseUnary() }; }
    if (this.peekOp("+")) { this.next(); return this.parseUnary(); }
    if (this.peekOp("~")) { this.next(); return { k: "un", op: "~", a: this.parseUnary() }; }
    return this.parsePrimary();
  }
  private parsePrimary(): ExprNode {
    const t = this.peek();
    if (!t) this.fail("GT-E05", "expression ends unexpectedly");
    if (t.kind === "number") { this.next(); return { k: "num", v: t.value! }; }
    if (t.kind === "string") { this.next(); return { k: "str", v: t.text }; }
    if (t.kind === "op" && t.text === "(") {
      this.next();
      const e = this.parseExpr();
      this.expectOp(")");
      return e;
    }
    if (t.kind === "op" && t.text === "[") this.fail("GT-E05", "expected a value before '['");
    if (t.kind === "word") {
      const reg = /^R([0-9]|1[0-5])$/.exec(t.text);
      if (reg) { this.next(); return { k: "reg", r: parseInt(reg[1], 10) }; }
      const lower = t.text.toLowerCase();
      if (VIEWS.has(lower)) { this.next(); return { k: "view", name: lower }; }
      // mem[...]
      if (t.text === "mem") {
        this.next();
        this.expectOp("[");
        const idx = this.parseExpr();
        this.expectOp("]");
        return { k: "mem", idx };
      }
      this.fail("GT-E09", `'${t.text}' is not a register, view or mem[...]`);
    }
    this.fail("GT-E05", `unexpected token '${t.text}'`);
  }
}

export function compileGtest(source: string): GtestCompileResult {
  const p = new Parser(source);
  try {
    p.parse();
    return { ok: true, errors: [], file: { subject: p.subject!, chipName: p.chipName, tests: p.tests } };
  } catch (e) {
    if (e instanceof GtSyntaxError) {
      return { ok: false, errors: [{ line: e.line, code: e.code, message: e.message }], file: null };
    }
    return { ok: false, errors: [{ line: 0, code: "GT-E01", message: String(e) }], file: null };
  }
}

/* ========================================================================== *
 *  Subject loading — shared with GPower (Iteration 10)
 * ========================================================================== */

export interface LoadedSubject {
  ok: boolean;
  error: { code: string; message: string } | null;
  kind: "gasm" | "gscript";
  /** GASM text actually assembled (for gscript: the compiled output). */
  gasm: string;
  asm: AsmResult | null;
  /** GScript line by GASM line (gscript subjects only). */
  gsLineByAsmLine: Record<number, number> | null;
  chip: ChipDefinition;
  label: string;
}

export function resolveChip(name: string | null, fallbackId?: string): ChipDefinition {
  if (!name) {
    if (fallbackId) {
      const prog = PROGRAMS.find((p) => p.id === fallbackId);
      if (prog?.chip) return getBuiltinChip(prog.chip);
    }
    return pragatiG1();
  }
  const upper = name.toUpperCase();
  const hit = CHIP_ENTRIES.find((e) => e.label.toUpperCase() === upper || e.id.toLowerCase() === name.toLowerCase());
  return hit ? hit.make() : pragatiG1();
}

export function loadSubject(decl: SubjectDecl, chipName: string | null): LoadedSubject {
  if (decl.kind === "program") {
    const prog = PROGRAMS.find((p) => p.id === decl.programId);
    if (!prog) {
      return { ok: false, error: { code: "GT-E17", message: `unknown built-in program '${decl.programId}'` }, kind: "gasm", gasm: "", asm: null, gsLineByAsmLine: null, chip: pragatiG1(), label: decl.programId ?? "?" };
    }
    const chip = chipName ? resolveChip(chipName) : resolveChip(null, prog.id);
    const asm = assemble(prog.code, chip.extNames);
    if (!asm.ok) {
      return { ok: false, error: { code: "GT-E18", message: `program '${prog.id}' failed to assemble: ${asm.errors[0]?.message ?? "?"}` }, kind: "gasm", gasm: prog.code, asm: null, gsLineByAsmLine: null, chip, label: prog.name };
    }
    return { ok: true, error: null, kind: "gasm", gasm: prog.code, asm, gsLineByAsmLine: null, chip, label: prog.name };
  }
  if (decl.kind === "gasm") {
    const chip = resolveChip(chipName);
    const asm = assemble(decl.code ?? "", chip.extNames);
    if (!asm.ok) {
      return { ok: false, error: { code: "GT-E18", message: `inline GASM failed to assemble: ${asm.errors[0]?.message ?? "?"}` }, kind: "gasm", gasm: decl.code ?? "", asm: null, gsLineByAsmLine: null, chip, label: "inline GASM" };
    }
    return { ok: true, error: null, kind: "gasm", gasm: decl.code ?? "", asm, gsLineByAsmLine: null, chip, label: "inline GASM" };
  }
  // gscript
  const chip = resolveChip(chipName);
  const b = buildGscript(decl.code ?? "");
  if (!b.ok || !b.asm || !b.asm.ok) {
    const msg = !b.ok
      ? `inline GScript failed to compile: ${b.errors[0]?.message ?? "?"}`
      : `inline GScript produced invalid GASM: ${b.asm?.errors[0]?.message ?? "?"}`;
    return { ok: false, error: { code: "GT-E18", message: msg }, kind: "gscript", gasm: b.gasm ?? "", asm: null, gsLineByAsmLine: null, chip, label: "inline GScript" };
  }
  return { ok: true, error: null, kind: "gscript", gasm: b.gasm, asm: b.asm, gsLineByAsmLine: b.gsLineByAsmLine, chip, label: "inline GScript" };
}

/* ========================================================================== *
 *  Runner
 * ========================================================================== */

export interface ExpectOutcome {
  line: number;
  text: string;
  pass: boolean;
  detail: string;
}

export interface TestOutcome {
  name: string;
  kind: "test" | "property";
  pass: boolean;
  outcomes: ExpectOutcome[];
  ran: number;            // cases run (properties) / 1 (tests)
  failedAt: number | null;// first failing case index (properties)
  runtimeError: string | null;
  cycle: number;
  energy: number;
  instr: number;
  state: string;
  hash: string | null;
}

export interface MnemonicStat {
  mnemonic: string;
  count: number;
  cycles: number;
  nJ: number;
}

export interface CoverageReport {
  mnemonicKinds: number;
  isaTotal: number;
  byMnemonic: MnemonicStat[];
  wordsExecuted: number;
  wordsTotal: number;
  asmLinesCovered: number;
  asmLinesTotal: number;
  gs: { covered: number; total: number; missing: number[] } | null;
}

export interface GtestRunResult {
  ok: boolean;
  compiled: boolean;
  errors: GtError[];
  suiteLabel: string;
  subjectLabel: string;
  chipName: string;
  tests: TestOutcome[];
  coverage: CoverageReport;
  determinism: { proven: boolean; detail: string } | null;
  totals: { passed: number; failed: number; cycles: number; energy: number };
}

const RUN_INSTR_CAP = 250_000;
const RUN_CYCLE_CAP = 4_000_000;

/** Deterministic per-(seed, case) LCG — the property world generator. */
function caseRng(seed: number, caseIdx: number): () => number {
  let state = (Math.imul(seed ^ (caseIdx + 1), 2654435761) ^ 0x9e3779b9) >>> 0;
  if (state === 0) state = 0x12345678;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 1; // 31-bit non-negative
  };
}

interface TraceCounts {
  addrCount: Map<number, number>;
  mnemonic: Map<string, MnemonicStat>;
}

function newTrace(): TraceCounts {
  return { addrCount: new Map(), mnemonic: new Map() };
}

function runMachine(m: Machine, trace: TraceCounts, steps: number | null): { error: string | null } {
  let instr = 0;
  const cap = steps ?? RUN_INSTR_CAP;
  while (m.state === "running" && instr < cap) {
    if (m.cycle > RUN_CYCLE_CAP) return { error: `subject exceeded the ${RUN_CYCLE_CAP} cycle safety cap — use 'run steps N'` };
    const pc0 = m.pc;
    const e0 = m.ereg;
    const info = m.step();
    if (!info.retired) break;
    instr++;
    trace.addrCount.set(pc0, (trace.addrCount.get(pc0) ?? 0) + 1);
    const def = BY_OPCODE[info.opcode];
    if (def) {
      const st = trace.mnemonic.get(def.mnemonic) ?? { mnemonic: def.mnemonic, count: 0, cycles: 0, nJ: 0 };
      st.count++;
      st.cycles += info.cycles;
      st.nJ = Math.round((st.nJ + (m.ereg - e0)) * 100) / 100;
      trace.mnemonic.set(def.mnemonic, st);
    }
  }
  if (steps === null && m.state === "running") {
    return { error: `subject did not halt within ${RUN_INSTR_CAP} instructions — endless programs need 'run steps N'` };
  }
  return { error: null };
}

/** Values available to expressions while a test executes. */
interface EvalCtx {
  m: Machine;
  uart: string;
  caseIdx: number;
  seed: number;
  rand: (() => number) | null;
  inPropertySetup: boolean;
}

function evalInt(e: ExprNode, ctx: EvalCtx): number {
  switch (e.k) {
    case "num": return e.v;
    case "un": { const v = evalInt(e.a, ctx); return e.op === "-" ? -v : e.op === "~" ? ~v : v; }
    case "bin": {
      const a = evalInt(e.a, ctx);
      const b = evalInt(e.b, ctx);
      if (e.op === "+") return a + b;
      if (e.op === "-") return a - b;
      if (e.op === "*") return a * b;
      if (e.op === "//") return b === 0 ? NaN : Math.trunc(a / b);
      if (e.op === "%") return b === 0 ? NaN : a % b;
      if (e.op === "&") return a & b;
      if (e.op === "|") return a | b;
      if (e.op === "^") return a ^ b;
      if (e.op === "<<") return a << b;
      return a >> b;
    }
    case "reg": return ctx.m.regs[e.r] | 0;
    case "mem": {
      const a = evalInt(e.idx, ctx);
      if (a < 0 || a > ctx.m.memAddrMax) return NaN;
      return ctx.m.mem[a] | 0;
    }
    case "str": return NaN;
    case "view": {
      switch (e.name) {
        case "cycle":
        case "cycles": return ctx.m.cycle;
        case "energy": return Math.round(ctx.m.ereg * 100) / 100;
        case "instr": return ctx.m.instrRetired;
        case "exit": return ctx.m.exitCode === null ? NaN : ctx.m.exitCode;
        case "pins_in": return ctx.m.pinsIn >>> 0;
        case "pins_out": return ctx.m.pinsOut >>> 0;
        case "case": return ctx.caseIdx;
        case "seed": return ctx.seed;
        case "rand": {
          if (!ctx.rand || !ctx.inPropertySetup) return NaN;
          return ctx.rand();
        }
        default: return NaN;
      }
    }
  }
}

function evalStr(e: ExprNode, ctx: EvalCtx): string | null {
  if (e.k === "str") return e.v;
  if (e.k === "view" && e.name === "uart") return ctx.uart;
  if (e.k === "view" && e.name === "state") return ctx.m.state;
  return null;
}

function exprToText(e: ExprNode): string {
  switch (e.k) {
    case "num": return String(e.v);
    case "str": return JSON.stringify(e.v);
    case "reg": return `R${e.r}`;
    case "view": return e.name;
    case "mem": return `mem[${exprToText(e.idx)}]`;
    case "un": return `${e.op}${exprToText(e.a)}`;
    case "bin": return `${exprToText(e.a)} ${e.op} ${exprToText(e.b)}`;
  }
}

function fmtVal(v: number | string | null): string {
  if (v === null) return "null";
  if (typeof v === "string") return JSON.stringify(v);
  if (Number.isNaN(v)) return "undefined";
  return String(Math.round(v * 100) / 100);
}

/** Execute one case of a test/property. Returns outcomes + machine for hashing. */
function execCase(
  decl: TestDecl,
  subject: LoadedSubject,
  caseIdx: number,
  trace: TraceCounts,
): { outcomes: ExpectOutcome[]; runtimeError: string | null; m: Machine; uart: string } {
  const m = new Machine(subject.chip);
  m.load(subject.asm!.image, subject.asm!.entryAddr);
  let uart = "";
  const rand = decl.kind === "property" ? caseRng(decl.seed, caseIdx) : null;
  const outcomes: ExpectOutcome[] = [];
  let runtimeError: string | null = null;

  for (const st of decl.body) {
    if (runtimeError) break;
    const ctx: EvalCtx = { m, uart, caseIdx, seed: decl.seed, rand, inPropertySetup: true };
    switch (st.s) {
      case "pins": {
        if (st.pin !== null) {
          const p = evalInt(st.pin, ctx);
          if (p < 0 || p > 31) { runtimeError = `line ${st.line}: pin index ${p} out of range 0..31 [GT-E13]`; continue; }
          const v = evalInt(st.value, ctx);
          m.setPin(p, (v & 1) === 1);
        } else {
          const v = evalInt(st.value, ctx);
          for (let i = 0; i < m.pinsInCount && i < 32; i++) m.setPin(i, ((v >>> i) & 1) === 1);
        }
        break;
      }
      case "mem": {
        const a = evalInt(st.addr, ctx);
        const v = evalInt(st.value, ctx);
        if (a < 0 || a > m.memAddrMax) { runtimeError = `line ${st.line}: memory index ${a} out of range 0..${m.memAddrMax} [GT-E12]`; continue; }
        m.mem[a] = v | 0;
        break;
      }
      case "feed": {
        m.feedRx(st.text);
        break;
      }
      case "run": {
        if (m.state === "breakpoint") m.resumeFromBreakpoint(); // 'run' resumes from BRK
        const steps = st.steps === null ? null : Math.max(1, Math.trunc(evalInt(st.steps, ctx)));
        const r = runMachine(m, trace, steps);
        if (r.error) runtimeError = `line ${st.line}: ${r.error}`;
        uart += String.fromCharCode(...m.drainTx());
        break;
      }
      case "expect": {
        const ectx: EvalCtx = { m, uart, caseIdx, seed: decl.seed, rand, inPropertySetup: false };
        const sa = evalStr(st.a, ectx);
        const sb = evalStr(st.b, ectx);
        let pass = false;
        let detail = "";
        const text = `expect ${exprToText(st.a)} ${st.op} ${exprToText(st.b)}`;
        if (sa !== null || sb !== null) {
          // string comparison
          const left = sa ?? exprToText(st.a);
          const right = sb ?? exprToText(st.b);
          if (st.op === "contains") {
            if (sa === null) { pass = false; detail = `'contains' needs uart on the left (got ${fmtVal(left)})`; }
            else { pass = (sb !== null) && left.includes(right); detail = `${JSON.stringify(left)} ${pass ? "contains" : "does not contain"} ${JSON.stringify(right)}`; }
          } else if (st.op === "==") { pass = sa !== null && sb !== null && sa === sb; detail = `got ${fmtVal(sa)} , want ${fmtVal(sb)}`; }
          else if (st.op === "!=") { pass = !(sa !== null && sb !== null && sa === sb); detail = `got ${fmtVal(sa)}`; }
          else { pass = false; detail = `'${st.op}' is not defined for strings`; }
        } else {
          const a = evalInt(st.a, ectx);
          const b = evalInt(st.b, ectx);
          switch (st.op) {
            case "==": pass = a === b; break;
            case "!=": pass = a !== b; break;
            case "<=": pass = a <= b; break;
            case ">=": pass = a >= b; break;
            case "<": pass = a < b; break;
            case ">": pass = a > b; break;
            case "contains": pass = false; detail = "'contains' is only defined for uart"; break;
          }
          if (!detail) {
            if (st.a.k === "view" && st.a.name === "exit" && ctx.m.exitCode === null) {
              detail = `machine has not halted (state '${ctx.m.state}') — exit is undefined`;
            } else {
              detail = `got ${fmtVal(a)} , want ${st.op} ${fmtVal(b)}`;
            }
          }
        }
        outcomes.push({ line: st.line, text, pass, detail });
        break;
      }
    }
  }
  // drain anything left
  uart += String.fromCharCode(...m.drainTx());
  return { outcomes, runtimeError, m, uart };
}

function hashOfTest(m: Machine, uart: string): string {
  const s = m.snapshot();
  return stateHashOf({
    regs: s.regs,
    pc: s.pc,
    flags: s.flags,
    cycle: s.cycle,
    ereg: s.ereg,
    pinsIn: s.pinsIn,
    pinsOut: s.pinsOut,
    machineState: s.state,
    exitCode: s.exitCode,
    fault: s.fault,
    instrRetired: s.instrRetired,
    chipRegs: s.chipRegs,
    mem: Array.from(m.mem),
    txAccum: Array.from(uart).map((c) => c.charCodeAt(0) & 0xff),
  });
}

/** Run one full pass of the suite (used twice — the determinism proof). */
function runPass(file: GtestFile, subject: LoadedSubject): { tests: TestOutcome[]; trace: TraceCounts } {
  const trace = newTrace();
  const tests: TestOutcome[] = [];
  for (const decl of file.tests) {
    const nCases = decl.kind === "property" ? decl.cases : 1;
    let runtimeError: string | null = null;
    let failedAt: number | null = null;
    let displayOutcomes: ExpectOutcome[] = [];
    let lastCycle = 0;
    let lastEnergy = 0;
    let lastInstr = 0;
    let lastState = "idle";
    let hash: string | null = null;
    let ran = 0;
    for (let c = 0; c < nCases; c++) {
      const r = execCase(decl, subject, c, trace);
      ran = c + 1;
      const snap = r.m.snapshot();
      lastCycle = snap.cycle;
      lastEnergy = snap.ereg;
      lastInstr = snap.instrRetired;
      lastState = snap.state;
      hash = hashOfTest(r.m, r.uart);
      if (c === 0) displayOutcomes = r.outcomes;
      if (r.runtimeError) { runtimeError = r.runtimeError; failedAt = c; break; }
      const bad = r.outcomes.find((o) => !o.pass);
      if (bad) {
        displayOutcomes = r.outcomes;
        failedAt = c;
        break;
      }
    }
    const pass = runtimeError === null && failedAt === null;
    tests.push({
      name: decl.name,
      kind: decl.kind,
      pass,
      outcomes: displayOutcomes,
      ran,
      failedAt,
      runtimeError,
      cycle: lastCycle,
      energy: lastEnergy,
      instr: lastInstr,
      state: lastState,
      hash,
    });
  }
  return { tests, trace };
}

function buildCoverage(file: GtestFile, subject: LoadedSubject, trace: TraceCounts): CoverageReport {
  const asm = subject.asm!;
  const byMnemonic = [...trace.mnemonic.values()].sort((a, b) => b.nJ - a.nJ || b.count - a.count);
  const wordsTotal = asm.image.length;
  let wordsExecuted = 0;
  for (const addr of trace.addrCount.keys()) {
    if (addr >= asm.entryAddr && addr < asm.entryAddr + wordsTotal) wordsExecuted++;
  }
  // source-line coverage via lineByAddr
  const lineTotals = new Set<number>();
  for (const [addrStr, line] of Object.entries(asm.lineByAddr)) {
    const addr = Number(addrStr);
    if (addr >= asm.entryAddr && addr < asm.entryAddr + wordsTotal) lineTotals.add(line);
    void line;
  }
  const linesHit = new Set<number>();
  for (const addr of trace.addrCount.keys()) {
    const l = asm.lineByAddr[addr];
    if (l !== undefined) linesHit.add(l);
  }
  let gs: CoverageReport["gs"] = null;
  if (subject.gsLineByAsmLine) {
    const addrToGs = new Map<number, number>();
    for (const addr of Object.keys(asm.lineByAddr).map(Number)) {
      const asmLine = asm.lineByAddr[addr];
      const gsLine = subject.gsLineByAsmLine[asmLine];
      if (gsLine !== undefined && gsLine > 0) addrToGs.set(addr, gsLine);
    }
    const gsTotals = new Set<number>();
    for (const g of addrToGs.values()) gsTotals.add(g);
    const gsHit = new Set<number>();
    for (const addr of trace.addrCount.keys()) {
      const g = addrToGs.get(addr);
      if (g !== undefined) gsHit.add(g);
    }
    const missing = [...gsTotals].filter((g) => !gsHit.has(g)).sort((a, b) => a - b);
    gs = { covered: gsHit.size, total: gsTotals.size, missing };
  }
  return {
    mnemonicKinds: trace.mnemonic.size,
    isaTotal: INSTRUCTION_COUNT,
    byMnemonic,
    wordsExecuted,
    wordsTotal,
    asmLinesCovered: linesHit.size,
    asmLinesTotal: lineTotals.size,
    gs,
  };
}

export function runGtest(source: string): GtestRunResult {
  const empty: GtestRunResult = {
    ok: false, compiled: false, errors: [], suiteLabel: "?", subjectLabel: "?", chipName: "?",
    tests: [], coverage: { mnemonicKinds: 0, isaTotal: INSTRUCTION_COUNT, byMnemonic: [], wordsExecuted: 0, wordsTotal: 0, asmLinesCovered: 0, asmLinesTotal: 0, gs: null },
    determinism: null, totals: { passed: 0, failed: 0, cycles: 0, energy: 0 },
  };
  const c = compileGtest(source);
  if (!c.ok || !c.file) return { ...empty, errors: c.errors };

  const subject = loadSubject(c.file.subject, c.file.chipName);
  if (!subject.ok || !subject.asm) {
    return { ...empty, errors: [{ line: c.file.subject.line, code: subject.error?.code ?? "GT-E18", message: `line ${c.file.subject.line}: ${subject.error?.message}` }] };
  }

  const pass1 = runPass(c.file, subject);
  const pass2 = runPass(c.file, subject);

  const determinism = {
    proven: pass1.tests.length === pass2.tests.length && pass1.tests.every((t, i) => t.hash === pass2.tests[i]?.hash),
    detail: "",
  };
  determinism.detail = determinism.proven
    ? `two full passes produced ${pass1.tests.length} identical state hashes — LOCAL == RE-RUN, forever`
    : "two passes of the same suite disagreed — this is a determinism violation and must be reported";

  const coverage = buildCoverage(c.file, subject, pass1.trace);
  const passed = pass1.tests.filter((t) => t.pass).length;
  const failed = pass1.tests.length - passed;
  const cycles = pass1.tests.reduce((s, t) => s + t.cycle, 0);
  const energy = Math.round(pass1.tests.reduce((s, t) => s + t.energy, 0) * 100) / 100;

  return {
    ok: failed === 0 && determinism.proven,
    compiled: true,
    errors: [],
    suiteLabel: `${pass1.tests.length} ${pass1.tests.length === 1 ? "check" : "checks"} · ${subject.label}`,
    subjectLabel: subject.label,
    chipName: subject.chip.name,
    tests: pass1.tests,
    coverage,
    determinism,
    totals: { passed, failed, cycles, energy },
  };
}

/* ========================================================================== *
 *  Samples — the showcase suites
 * ========================================================================== */

export interface GtSample {
  id: string;
  name: string;
  blurb: string;
  tryIt: string;
  code: string;
}

export const GTEST_SAMPLES: GtSample[] = [
  {
    id: "add2-regression",
    name: "01 · Add-Two Regression",
    blurb: "The Iteration-1 program, verified like industry silicon: memory contract, UART contract, exit code, cycle & energy bounds.",
    tryIt: "Press RUN SUITE — every expect line turns green. Then raise your eye at 'expect energy <= 1' and watch it fail honestly.",
    code: `# GTest — regression suite for the built-in "add2" program.
# The subject is the Iteration-1 showcase: 1975 + 2021 -> MEM[512].

subject program "add2"

test "the sum lands in memory"
  run
  expect mem[512] == 3996
  expect exit == 0
  expect state == "halted"
end

test "the console contract"
  run
  expect uart == "3996\\n"
  expect uart contains "99"
end

test "the performance envelope"
  run
  expect cycles <= 800
  expect cycles > 100
  expect energy <= 6000
  expect instr >= 20
end
`,
  },
  {
    id: "sensor-properties",
    name: "02 · Sensor Gate Properties",
    blurb: "Property-based verification: 32 deterministic random worlds feed IN0..IN3, and the gate's arithmetic must hold in every one.",
    tryIt: "RUN SUITE — the property re-runs the chip 32 times from one seed. Change seed to 99 and the worlds change, the verdict does not.",
    code: `# GTest — properties over the physical-world window.
# Inline GASM subject: read IN0..IN3, double the nibble, store at 600.

subject gasm
  PINRB R1            ; full input bank
  ANDI R1, R1, 15     ; keep IN0..IN3
  SHLI R2, R1, 1      ; double
  LDI  R3, 600
  ST   R3, 0, R2      ; MEM[600] = 2 * sensor
  HALT 0
end

test "zero world"
  run
  expect mem[600] == 0
end

property "doubling is exact in every world" cases 32 seed 7
  pins = rand
  run
  expect mem[600] == (pins_in & 15) * 2
end

property "never overflows the nibble" cases 64 seed 21
  pins = rand
  run
  expect mem[600] <= 30
  expect mem[600] >= 0
end
`,
  },
  {
    id: "gscript-fib",
    name: "03 · GScript Fibonacci Suite",
    blurb: "High-level subject, high-level verification: recursive fib compiled through GASM, checked by value, by console and by line coverage.",
    tryIt: "RUN SUITE, then read the coverage panel — GScript line coverage is measured through the compiled GASM markers.",
    code: `# GTest — verifying a GScript subject (compiled through GASM).

subject gscript
def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)

for i in range(12):
    print("fib", i, fib(i))
end

test "the twelfth fibonacci"
  run
  expect uart contains "fib 11 89"
  expect uart contains "fib 10 55"
  expect exit == 0
end

test "recursion stays inside the envelope"
  run
  expect cycles <= 40000
  expect energy <= 60000
end
`,
  },
  {
    id: "echo-world",
    name: "04 · Feeding the World In",
    blurb: "The journal direction that matters: feed bytes into RX before the run, then prove the chip answered on TX.",
    tryIt: "RUN SUITE — the echo subject speaks only when spoken to. The feed line is the world, journaled.",
    code: `# GTest — world inputs through feed, answers through expect uart.

subject gasm
  LDI  R2, 8          ; count
loop:
  RXP  R1             ; next byte (0 + Z=1 when empty)
  JZ   done
  TXP  R1             ; echo it back
  DEC  R2
  JNZ  loop
done:
  HALT 0
end

test "echoes five bytes"
  feed "GSIC!"
  run
  expect uart == "GSIC!"
  expect exit == 0
end

test "stays quiet when the world is quiet"
  run
  expect uart == ""
end
`,
  },
];
