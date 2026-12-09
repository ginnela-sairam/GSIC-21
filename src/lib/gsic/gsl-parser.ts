/**
 * ============================================================================
 *  GSIC-21 · GSL Parser — tokens to a chip AST
 * ============================================================================
 *  Recursive-descent parser for the GSIC Specification Language.
 *  Grammar (informal):
 *
 *    chip     := "chip" IDENT "{" item* "}"
 *    item     := "version" STRING | "vendor" STRING | "desc" STRING
 *              | "core" IDENT | pins | mem | regs | xins | vectors
 *    pins     := "pins" "{" (("in"|"out") IDENT "[" expr "]")* "}"
 *    mem      := "mem" "{" ("ram" expr "words")? "}"
 *    regs     := "regs" "{" (IDENT ":" ("u8"|"u16"|"u32") "=" expr)* "}"
 *    xins     := "xins" "{" decl* "}"
 *    decl     := IDENT (IDENT ("," IDENT)*)? "cycles" expr "energy" expr
 *                STRING? "{" stmt* "}"
 *    vectors  := "vectors" "{" vec* "}"                    (Iteration 3)
 *    vec      := IDENT "(" expr "," expr ")" "=>" (expr | "FAULT") ";"
 *    stmt     := lvalue "=" expr ";" | "let" IDENT "=" expr ";"
 *              | "if" "(" expr ")" block ("else" (if | block))?
 *              | "while" "(" expr ")" block
 *              | "repeat" "(" expr ")" block
 *              | "emit" "(" expr ")" ";" | "fault" "(" STRING ")" ";"
 *    expr     := C-style precedence: ?: || && | ^ & == != < <= > >=
 *                << >> >>> + - * / % unary(- ~ !) postfix([hi:lo]) primary
 *    primary  := INT | IDENT | IDENT "(" args ")" | "(" expr ")"
 *              | "mem" "[" expr "]" | "pin_in" "[" expr "]"
 *              | "pin_out" "[" expr "]"
 * ============================================================================
 */

import type {
  BinaryOp, Expr, GslChipAst, Lvalue, PinBankDecl, RegDecl, Stmt, VectorDecl, XinsDecl,
} from "./gsl-ast";
import type { Token } from "./gsl-lexer";
import type { GslError } from "./gsl-ast";

const MAX_DEPTH = 100;

export interface ParseResult {
  ast: GslChipAst | null;
  errors: GslError[];
}

class Parser {
  private pos = 0;
  private depth = 0;
  readonly errors: GslError[] = [];

  constructor(private readonly tokens: Token[]) {}

  /* ------------------------------ helpers ------------------------------- */

  /** Current token index (for the trailing-content check). */
  getTokenIndex(): number {
    return this.pos;
  }

  atEnd(): boolean {
    return this.pos >= this.tokens.length;
  }

  private peek(offset = 0): Token | null {
    return this.tokens[this.pos + offset] ?? null;
  }

  private next(): Token | null {
    return this.tokens[this.pos++] ?? null;
  }

  private isKw(tok: Token | null, kw: string): boolean {
    return tok !== null && tok.type === "ident" && tok.text === kw;
  }

  private expectPunct(text: string, what: string): Token {
    const t = this.peek();
    if (t && t.type === "punct" && t.text === text) {
      this.pos++;
      return t;
    }
    this.err(t, `Expected '${text}' ${what}.`);
    return { type: "punct", text, line: t?.line ?? 0, col: t?.col ?? 0 };
  }

  private expectKw(kw: string, what: string): Token {
    const t = this.peek();
    if (t !== null && this.isKw(t, kw)) {
      this.pos++;
      return t;
    }
    this.err(t, `Expected '${kw}' ${what}.`);
    return { type: "ident", text: kw, line: t?.line ?? 0, col: t?.col ?? 0 };
  }

  private expectOp(text: string, what: string): Token {
    const t = this.peek();
    if (t && t.type === "op" && t.text === text) {
      this.pos++;
      return t;
    }
    this.err(t, `Expected '${text}' ${what}.`);
    return { type: "op", text, line: t?.line ?? 0, col: t?.col ?? 0 };
  }

  private expectIdent(what: string): Token {
    const t = this.peek();
    if (t && t.type === "ident") {
      this.pos++;
      return t;
    }
    this.err(t, `Expected an identifier ${what}.`);
    return { type: "ident", text: "?", line: t?.line ?? 0, col: t?.col ?? 0 };
  }

  private expectInt(what: string): Token {
    const t = this.peek();
    if (t && t.type === "int") {
      this.pos++;
      return t;
    }
    this.err(t, `Expected an integer literal ${what}.`);
    return { type: "int", text: "0", value: 0, line: t?.line ?? 0, col: t?.col ?? 0 };
  }

  /**
   * Chip names are dashed identifiers: PRAGATI-GSL, ARYABHATA-G1.
   * The lexer splits on '-', so we re-join ident ('-' ident|int)* here.
   */
  private parseDashedIdent(what: string): Token {
    const first = this.expectIdent(what);
    let text = first.text;
    for (;;) {
      const dash = this.peek();
      const after = this.peek(1);
      if (dash?.type === "op" && dash.text === "-"
        && after && (after.type === "ident" || after.type === "int")) {
        text += "-" + after.text;
        this.pos += 2;
        continue;
      }
      break;
    }
    return { type: "ident", text, line: first.line, col: first.col };
  }

  private err(tok: Token | null, message: string): void {
    this.errors.push({
      line: tok?.line ?? (this.tokens[this.tokens.length - 1]?.line ?? 1),
      col: tok?.col ?? 1,
      message,
      excerpt: tok?.text,
    });
  }

  private enter(): boolean {
    if (this.depth >= MAX_DEPTH) {
      const t = this.peek();
      this.err(t, `Nesting deeper than ${MAX_DEPTH} levels — GSL keeps chips shallow on purpose.`);
      return false;
    }
    this.depth++;
    return true;
  }

  private leave(): void {
    this.depth--;
  }

  /* -------------------------------- chip -------------------------------- */

  parseChip(): GslChipAst | null {
    this.expectKw("chip", "at the very top of the file to open a chip definition");
    const nameTok = this.parseDashedIdent("(the chip name, e.g. ARYABHATA-G1)");
    this.expectPunct("{", "to open the chip body");

    const ast: GslChipAst = {
      line: nameTok.line,
      name: nameTok.text,
      version: null,
      vendor: null,
      desc: null,
      core: "",
      coreLine: 0,
      banksIn: [],
      banksOut: [],
      memWords: null,
      regs: [],
      xins: [],
      vectors: [],
    };

    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 2000) {
        this.err(this.peek(), "Chip body too long.");
        break;
      }
      const t = this.peek();
      if (t?.type !== "ident") {
        this.err(t, "Expected a chip section (version, vendor, desc, core, pins, mem, regs, xins).");
        this.pos++; // resync
        continue;
      }
      switch (t.text) {
        case "version": {
          this.pos++;
          const s = this.next();
          if (s?.type === "string") ast.version = s.text;
          else this.err(s, "Expected a quoted string after 'version'.");
          break;
        }
        case "vendor": {
          this.pos++;
          const s = this.next();
          if (s?.type === "string") ast.vendor = s.text;
          else this.err(s, "Expected a quoted string after 'vendor'.");
          break;
        }
        case "desc": {
          this.pos++;
          const s = this.next();
          if (s?.type === "string") ast.desc = s.text;
          else this.err(s, "Expected a quoted string after 'desc'.");
          break;
        }
        case "core": {
          this.pos++;
          const id = this.expectIdent("(the base core — Iteration 2 supports AISC1)");
          ast.core = id.text;
          ast.coreLine = id.line;
          break;
        }
        case "pins":
          this.pos++;
          this.parsePins(ast);
          break;
        case "mem":
          this.pos++;
          this.parseMem(ast);
          break;
        case "regs":
          this.pos++;
          this.parseRegs(ast);
          break;
        case "xins":
          this.pos++;
          this.parseXins(ast);
          break;
        case "vectors":
          this.pos++;
          this.parseVectors(ast);
          break;
        default:
          this.err(t, `Unknown chip section '${t.text}'. Expected version, vendor, desc, core, pins, mem, regs, xins or vectors.`);
          this.pos++;
      }
    }
    this.expectPunct("}", "to close the chip body");
    return ast;
  }

  private parsePins(ast: GslChipAst): void {
    this.expectPunct("{", "to open the pins block");
    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 200) {
        this.err(this.peek(), "Too many pin banks.");
        break;
      }
      const dir = this.peek();
      if (this.isKw(dir, "in") || this.isKw(dir, "out")) {
        this.pos++;
        const name = this.expectIdent("(the bank name, e.g. sensors)");
        this.expectPunct("[", "after the bank name to declare its width");
        const size = this.parseExpr();
        this.expectPunct("]", "after the bank width");
        const bank: PinBankDecl = { line: name.line, name: name.text, size };
        if (dir?.text === "in") ast.banksIn.push(bank);
        else ast.banksOut.push(bank);
      } else {
        this.err(dir, "Expected 'in' or 'out' inside the pins block.");
        this.pos++;
      }
    }
    this.expectPunct("}", "to close the pins block");
  }

  private parseMem(ast: GslChipAst): void {
    this.expectPunct("{", "to open the mem block");
    if (this.isKw(this.peek(), "ram")) {
      this.pos++;
      ast.memWords = this.parseExpr();
      this.expectKw("words", "after the ram size, e.g.  ram 4096 words");
    }
    this.expectPunct("}", "to close the mem block");
  }

  private parseRegs(ast: GslChipAst): void {
    this.expectPunct("{", "to open the regs block");
    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 256) {
        this.err(this.peek(), "Too many chip registers.");
        break;
      }
      const name = this.expectIdent("(the register name)");
      this.expectPunct(":", "after the register name");
      const w = this.peek();
      let width: 8 | 16 | 32;
      if (this.isKw(w, "u8")) { width = 8; this.pos++; }
      else if (this.isKw(w, "u16")) { width = 16; this.pos++; }
      else if (this.isKw(w, "u32")) { width = 32; this.pos++; }
      else {
        this.err(w, "Expected a width: u8, u16 or u32.");
        width = 32;
        this.pos++;
      }
      this.expectPunct("=", "before the register's initial value");
      const init = this.parseExpr();
      this.expectPunct(";", "after the register declaration");
      ast.regs.push({ line: name.line, name: name.text, width, init });
    }
    this.expectPunct("}", "to close the regs block");
  }

  private parseXins(ast: GslChipAst): void {
    this.expectPunct("{", "to open the xins block");
    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 64) {
        this.err(this.peek(), "Too many extension declarations.");
        break;
      }
      const name = this.expectIdent("(the extension name, e.g. MULH)");
      const operands: string[] = [];
      // optional operand role list
      if (this.peek()?.type === "ident" && !this.isKw(this.peek(), "cycles")) {
        operands.push(this.expectIdent("(an operand role: rd, rs or rt)").text);
        while (this.peek()?.type === "punct" && this.peek()?.text === ",") {
          this.pos++;
          operands.push(this.expectIdent("(an operand role: rd, rs or rt)").text);
        }
      }
      this.expectKw("cycles", "in the extension header, e.g.  MULH rd, rs, rt cycles 4 energy 4");
      const cycles = this.parseExpr();
      this.expectKw("energy", "after the cycles value");
      const energy = this.parseExpr();
      // optional doc string
      let doc: string | null = null;
      if (this.peek()?.type === "string") {
        doc = (this.next() as Token).text;
      }
      this.expectPunct("{", "to open the extension body");
      const body = this.parseStmts();
      this.expectPunct("}", "to close the extension body");
      ast.xins.push({ line: name.line, name: name.text, operands, cycles, energy, doc, body });
    }
    this.expectPunct("}", "to close the xins block");
  }

  /* ------------------------- vectors (Iteration 3) ------------------------ */

  /**
   * Self-certification vectors — the proof a chip carries with it forever:
   *
   *   vectors {
   *       MULH (123, 456) => 0;
   *       SQRT (-1, 0)     => FAULT;
   *   }
   */
  private parseVectors(ast: GslChipAst): void {
    this.expectPunct("{", "to open the vectors block");
    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 64) {
        this.err(this.peek(), "Too many test vectors (max 64).");
        break;
      }
      const name = this.expectIdent("(the extension under test, e.g. MULH)");
      this.expectPunct("(", "after the extension name");
      const rs = this.parseExpr();
      this.expectPunct(",", "between the rs and rt operands");
      const rt = this.parseExpr();
      this.expectPunct(")", "after the operands");
      this.expectOp("=>", "between the vector and its expected result");
      let expect: Expr | null = null;
      let expectFault = false;
      if (this.isKw(this.peek(), "FAULT")) {
        this.pos++;
        expectFault = true;
      } else {
        expect = this.parseExpr();
      }
      this.expectPunct(";", "after the test vector");
      ast.vectors.push({ line: name.line, ext: name.text, rs, rt, expect, expectFault });
    }
    this.expectPunct("}", "to close the vectors block");
  }

  /* ----------------------------- statements ----------------------------- */

  private parseStmts(): Stmt[] {
    const out: Stmt[] = [];
    let guard = 0;
    while (!this.atEnd() && !(this.peek()?.type === "punct" && this.peek()?.text === "}")) {
      if (++guard > 4000) {
        this.err(this.peek(), "Extension body too long.");
        break;
      }
      out.push(this.parseStmt());
    }
    return out;
  }

  private parseBlock(): Stmt[] {
    this.expectPunct("{", "to open the block");
    const body = this.parseStmts();
    this.expectPunct("}", "to close the block");
    return body;
  }

  private parseStmt(): Stmt {
    const t = this.peek();
    const line = t?.line ?? 0;
    const col = t?.col ?? 0;

    if (this.isKw(t, "let")) {
      this.pos++;
      const name = this.expectIdent("(the local name)");
      this.expectPunct("=", "after the local name");
      const expr = this.parseExpr();
      this.expectPunct(";", "after the let statement");
      return { kind: "let", line, col, name: name.text, expr };
    }
    if (this.isKw(t, "if")) {
      this.pos++;
      this.expectPunct("(", "after 'if'");
      const cond = this.parseExpr();
      this.expectPunct(")", "after the if condition");
      const then = this.parseBlock();
      let other: Stmt[] | null = null;
      if (this.isKw(this.peek(), "else")) {
        this.pos++;
        if (this.isKw(this.peek(), "if")) {
          other = [this.parseStmt()];
        } else {
          other = this.parseBlock();
        }
      }
      return { kind: "if", line, col, cond, then, other };
    }
    if (this.isKw(t, "while")) {
      this.pos++;
      this.expectPunct("(", "after 'while'");
      const cond = this.parseExpr();
      this.expectPunct(")", "after the while condition");
      const body = this.parseBlock();
      return { kind: "while", line, col, cond, body };
    }
    if (this.isKw(t, "repeat")) {
      this.pos++;
      this.expectPunct("(", "after 'repeat'");
      const count = this.parseExpr();
      this.expectPunct(")", "after the repeat count");
      const body = this.parseBlock();
      return { kind: "repeat", line, col, count, body };
    }
    if (this.isKw(t, "emit")) {
      this.pos++;
      this.expectPunct("(", "after 'emit'");
      const expr = this.parseExpr();
      this.expectPunct(")", "after the emit value");
      this.expectPunct(";", "after the emit statement");
      return { kind: "emit", line, col, expr };
    }
    if (this.isKw(t, "fault")) {
      this.pos++;
      this.expectPunct("(", "after 'fault'");
      const s = this.next();
      this.expectPunct(")", "after the fault message");
      this.expectPunct(";", "after the fault statement");
      if (s?.type !== "string") {
        this.err(s, "fault needs a quoted message:  fault(\"reason\");");
        return { kind: "fault", line, col, message: "GSL fault" };
      }
      return { kind: "fault", line, col, message: s.text };
    }

    // assignment — starts with a name, mem[ or pin_out[
    if (t?.type === "ident") {
      const target = this.parseLvalue();
      this.expectPunct("=", `after the assignment target '${describeLvalue(target)}'`);
      const expr = this.parseExpr();
      this.expectPunct(";", "after the assignment");
      return { kind: "assign", line, col, target, expr };
    }

    this.err(t, "Expected a statement (assignment, let, if, while, repeat, emit or fault).");
    this.pos++;
    return { kind: "fault", line, col, message: "unparseable statement" };
  }

  private parseLvalue(): Lvalue {
    const t = this.expectIdent("(an assignment target)");
    const line = t.line;
    const col = t.col;

    if (t.text === "mem" && this.peek()?.type === "punct" && this.peek()?.text === "[") {
      this.pos++;
      const index = this.parseExpr();
      this.expectPunct("]", "after the memory index");
      return { kind: "mem", line, col, index };
    }
    if (t.text === "pin_out" && this.peek()?.type === "punct" && this.peek()?.text === "[") {
      this.pos++;
      const index = this.parseExpr();
      this.expectPunct("]", "after the pin index");
      return { kind: "pin_out", line, col, index };
    }
    return { kind: "name", line, col, name: t.text };
  }

  /* ----------------------------- expressions ----------------------------- */

  parseExpr(): Expr {
    if (!this.enter()) return { kind: "int", line: this.peek()?.line ?? 0, col: this.peek()?.col ?? 0, value: 0, text: "0" };
    try {
      return this.parseTernary();
    } finally {
      this.leave();
    }
  }

  private parseTernary(): Expr {
    const cond = this.parseBinary(0);
    const t = this.peek();
    if (t?.type === "punct" && t.text === "?") {
      this.pos++;
      const then = this.parseTernary();
      this.expectPunct(":", "in the ternary expression");
      const other = this.parseTernary();
      return { kind: "ternary", line: t.line, col: t.col, cond, then, other };
    }
    return cond;
  }

  /** Binary operator precedence tiers, loosest first. */
  private static readonly TIERS: readonly (readonly string[])[] = [
    ["||"],
    ["&&"],
    ["|"],
    ["^"],
    ["&"],
    ["==", "!="],
    ["<", "<=", ">", ">="],
    ["<<", ">>", ">>>"],
    ["+", "-"],
    ["*", "/", "%"],
  ];

  private parseBinary(tier: number): Expr {
    if (tier >= Parser.TIERS.length) return this.parseUnary();
    let left = this.parseBinary(tier + 1);
    for (;;) {
      const t = this.peek();
      if (t?.type === "op" && Parser.TIERS[tier].includes(t.text)) {
        this.pos++;
        if (!this.enter()) return left;
        try {
          const right = this.parseBinary(tier + 1);
          left = { kind: "binary", line: t.line, col: t.col, op: t.text as BinaryOp, left, right };
        } finally {
          this.leave();
        }
      } else {
        return left;
      }
    }
  }

  private parseUnary(): Expr {
    const t = this.peek();
    if (t?.type === "op" && (t.text === "-" || t.text === "~" || t.text === "!")) {
      this.pos++;
      if (!this.enter()) return { kind: "int", line: t.line, col: t.col, value: 0, text: "0" };
      try {
        const expr = this.parseUnary();
        return { kind: "unary", line: t.line, col: t.col, op: t.text, expr };
      } finally {
        this.leave();
      }
    }
    return this.parsePostfix();
  }

  private parsePostfix(): Expr {
    let e = this.parsePrimary();
    // bit slice: expr[hi:lo]
    if (this.peek()?.type === "punct" && this.peek()?.text === "[") {
      this.pos++;
      const hi = this.expectInt("(the high bit of a slice, e.g. x[7:0])");
      this.expectPunct(":", "between the slice bounds");
      const lo = this.expectInt("(the low bit of a slice)");
      this.expectPunct("]", "to close the bit slice");
      e = { kind: "slice", line: hi.line, col: hi.col, expr: e, hi: hi.value ?? 0, lo: lo.value ?? 0 };
    }
    return e;
  }

  private parsePrimary(): Expr {
    const t = this.peek();
    if (!t) {
      this.err(null, "Unexpected end of file inside an expression.");
      return { kind: "int", line: 0, col: 0, value: 0, text: "0" };
    }
    const line = t.line;
    const col = t.col;

    if (t.type === "int") {
      this.pos++;
      return { kind: "int", line, col, value: t.value ?? 0, text: t.text };
    }

    if (t.type === "punct" && t.text === "(") {
      this.pos++;
      if (!this.enter()) return { kind: "int", line, col, value: 0, text: "0" };
      try {
        const e = this.parseTernary();
        this.expectPunct(")", "to close the parenthesised expression");
        return e;
      } finally {
        this.leave();
      }
    }

    if (t.type === "ident") {
      this.pos++;
      // array-style primaries
      if ((t.text === "mem" || t.text === "pin_in" || t.text === "pin_out")
        && this.peek()?.type === "punct" && this.peek()?.text === "[") {
        this.pos++;
        const index = this.parseExpr();
        this.expectPunct("]", `after the ${t.text} index`);
        if (t.text === "mem") return { kind: "mem", line, col, index };
        if (t.text === "pin_in") return { kind: "pin_in", line, col, index };
        return { kind: "pin_out", line, col, index };
      }
      // function call
      if (this.peek()?.type === "punct" && this.peek()?.text === "(") {
        this.pos++;
        const args: Expr[] = [];
        if (!(this.peek()?.type === "punct" && this.peek()?.text === ")")) {
          args.push(this.parseExpr());
          while (this.peek()?.type === "punct" && this.peek()?.text === ",") {
            this.pos++;
            args.push(this.parseExpr());
          }
        }
        this.expectPunct(")", "to close the function call");
        return { kind: "call", line, col, fn: t.text, args };
      }
      return { kind: "name", line, col, name: t.text };
    }

    this.err(t, `Unexpected '${t.text}' in an expression.`);
    this.pos++;
    return { kind: "int", line, col, value: 0, text: "0" };
  }
}

function describeLvalue(lv: Lvalue): string {
  if (lv.kind === "mem") return "mem[…]";
  if (lv.kind === "pin_out") return "pin_out[…]";
  return lv.name;
}

export function parseGsl(tokens: Token[]): ParseResult {
  const p = new Parser(tokens);
  const ast = p.parseChip();
  if (p.errors.length === 0 && !p.atEnd()) {
    const t = tokens[p.getTokenIndex()];
    p.errors.push({
      line: t?.line ?? 1,
      col: t?.col ?? 1,
      message: `Unexpected '${t?.text ?? "?"}' after the chip definition. One file, one chip.`,
      excerpt: t?.text,
    });
  }
  return { ast, errors: p.errors };
}
