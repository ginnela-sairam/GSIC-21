/**
 * ============================================================================
 *  GSIC-21 · GScript Parser  (Language #5, stage 2 of 4)
 * ============================================================================
 *  Recursive-descent parser over the INDENT/DEDENT token stream.
 *  Grammar (GScript 1.0):
 *
 *    program    := { statement }
 *    statement  := simple | compound
 *    simple     := assign | return | break | continue | pass | exprstmt
 *    assign     := target ("=" | augop) expr
 *    compound   := if | while | for | funcdef | arraydecl
 *    if         := "if" expr ":" block { "elif" expr ":" block } ["else" ":" block]
 *    while      := "while" expr ":" block
 *    for        := "for" NAME "in" "range" "(" args ")" ":" block
 *    funcdef    := "def" NAME "(" [params] ")" ":" block
 *    arraydecl  := "array" NAME "[" NUMBER "]" [ "=" numlist ]
 *    block      := NEWLINE INDENT { statement } DEDENT
 *                | simple NEWLINE                       (one-liner form)
 *
 *  Expression precedence (low → high):
 *    or · and · not · comparisons · | · ^ · & · << >> · + - · * // % ·
 *    unary - + ~ · ** (right-assoc) · atoms
 * ============================================================================
 */

import {
  GS_ERRORS,
  GSCRIPT_LIMITS,
  type AugOp,
  type BinaryOp,
  type Expr,
  type GsError,
  type GsProgram,
  type Stmt,
  type Token,
} from "./gscript-ast";
import type { LexResult } from "./gscript-lexer";

export interface ParseResult {
  ok: boolean;
  program: GsProgram | null;
  errors: GsError[];
}

const AUG_OPS = new Set<string>([
  "+=", "-=", "*=", "//=", "%=", "**=", "&=", "|=", "^=", "<<=", ">>=",
]);
const CMP_OPS = new Set<string>(["==", "!=", "<", "<=", ">", ">="]);

export function parseGscript(lex: LexResult): ParseResult {
  const errors: GsError[] = [...lex.errors];
  const toks = lex.tokens;
  let pos = 0;

  const peek = (): Token => toks[pos];
  const next = (): Token => toks[pos++];
  const at = (kind: Token["kind"], text?: string): boolean => {
    const t = peek();
    return t.kind === kind && (text === undefined || t.text === text);
  };
  const atKw = (kw: string): boolean => peek().kind === "KW" && peek().kw === kw;
  const atOp = (text: string): boolean => peek().kind === "OP" && peek().text === text;

  const err = (line: number, code: string, message: string): void => {
    if (errors.length < 50) errors.push({ line, code, message });
  };

  /** Stop-of-parse guard: never run past EOF. */
  const poison = () => errors.some((e) => e.code === "__poison");
  const markPoison = () => { if (!poison()) errors.push({ line: peek().line, code: "__poison", message: "internal: unrecoverable parse state" }); };

  const expectOp = (text: string, what: string): boolean => {
    if (atOp(text)) { next(); return true; }
    err(peek().line, GS_ERRORS.E07, `Expected '${text}' ${what}, found ${describe(peek())}.`);
    return false;
  };

  const expectNewline = (): void => {
    if (at("NEWLINE")) { next(); return; }
    if (at("EOF")) return;
    err(peek().line, GS_ERRORS.E07, `Expected end of line, found ${describe(peek())}.`);
    // resync: skip to end of line
    while (!at("NEWLINE") && !at("EOF")) next();
    if (at("NEWLINE")) next();
  };

  function describe(t: Token): string {
    if (t.kind === "EOF") return "end of file";
    if (t.kind === "NEWLINE") return "end of line";
    if (t.kind === "INDENT") return "an indent";
    if (t.kind === "DEDENT") return "a dedent";
    return `'${t.text}'`;
  }

  /* ------------------------------ blocks -------------------------------- */

  function parseBlock(): Stmt[] {
    // form A: one-liner  ':' simple NEWLINE
    if (at("NEWLINE")) {
      next();
      if (!at("INDENT")) {
        err(peek().line, GS_ERRORS.E08, "Expected an indented block — GScript blocks are indented by spaces.");
        // resync to DEDENT/EOF
        while (!at("DEDENT") && !at("EOF")) next();
        if (at("DEDENT")) next();
        return [];
      }
      next(); // consume INDENT
      const body: Stmt[] = [];
      while (!at("DEDENT") && !at("EOF")) {
        if (at("NEWLINE")) { next(); continue; }
        const s = parseStatement();
        if (s) body.push(s);
      }
      if (at("DEDENT")) next();
      return body;
    }
    // form B: ':' simple NEWLINE
    const s = parseSimple();
    if (s) {
      expectNewline();
      return [s];
    }
    return [];
  }

  function parseStatement(): Stmt | null {
    if (at("EOF")) return null;
    if (at("KW")) {
      switch (peek().kw) {
        case "if": return parseIf();
        case "while": return parseWhile();
        case "for": return parseFor();
        case "def": return parseDef();
        case "array": return parseArrayDecl();
        default: return parseSimple();
      }
    }
    return parseSimple();
  }

  function parseSimple(): Stmt | null {
    const t = peek();
    if (t.kind === "KW") {
      switch (t.kw) {
        case "return": {
          next();
          if (at("NEWLINE") || at("EOF")) {
            return { tag: "return", line: t.line, value: null };
          }
          const v = parseExpr();
          return { tag: "return", line: t.line, value: v };
        }
        case "break":
          next();
          return { tag: "break", line: t.line };
        case "continue":
          next();
          return { tag: "continue", line: t.line };
        case "pass":
          next();
          return { tag: "pass", line: t.line };
        default:
          err(t.line, GS_ERRORS.E07, `Keyword '${t.text}' cannot start a statement here.`);
          next();
          expectNewline();
          return null;
      }
    }
    if (t.kind === "NAME") {
      // assignment or expression statement — parse an expression, check for '='
      const expr = parseExpr();
      if (at("OP", "=") || (peek().kind === "OP" && AUG_OPS.has(peek().text))) {
        const opTok = next();
        if (expr.tag !== "name" && expr.tag !== "index") {
          err(t.line, GS_ERRORS.E09, "Assignment target must be a variable or an array element.");
        }
        const value = parseExpr();
        return {
          tag: "assign",
          line: t.line,
          target: expr,
          op: opTok.text as "=" | AugOp,
          value,
        };
      }
      return { tag: "exprstmt", line: t.line, expr };
    }
    err(t.line, GS_ERRORS.E07, `Expected a statement, found ${describe(t)}.`);
    // resync
    while (!at("NEWLINE") && !at("DEDENT") && !at("EOF")) next();
    if (at("NEWLINE")) next();
    markPoison();
    return null;
  }

  function parseIf(): Stmt {
    const t = next(); // 'if'
    const cond = parseExpr();
    expectOp(":", "after the if condition");
    const first = parseBlock();
    const branches: { cond: Expr; body: Stmt[] }[] = [{ cond, body: first }];
    let orelse: Stmt[] | null = null;
    for (;;) {
      if (atKw("elif")) {
        next();
        const c = parseExpr();
        expectOp(":", "after the elif condition");
        const b = parseBlock();
        branches.push({ cond: c, body: b });
        continue;
      }
      if (atKw("else")) {
        next();
        expectOp(":", "after 'else'");
        orelse = parseBlock();
      }
      break;
    }
    return { tag: "if", line: t.line, branches, orelse };
  }

  function parseWhile(): Stmt {
    const t = next(); // 'while'
    const cond = parseExpr();
    expectOp(":", "after the while condition");
    const body = parseBlock();
    return { tag: "while", line: t.line, cond, body };
  }

  function parseFor(): Stmt {
    const t = next(); // 'for'
    if (!at("NAME")) {
      err(peek().line, GS_ERRORS.E07, "Expected a loop variable name after 'for'.");
      markPoison();
      return { tag: "pass", line: t.line };
    }
    const varTok = next();
    if (!atKw("in")) {
      err(peek().line, GS_ERRORS.E07, `Expected 'in' after the loop variable, found ${describe(peek())}.`);
      markPoison();
      return { tag: "pass", line: t.line };
    }
    next(); // 'in'
    // range(...) — 'range' is the only GScript 1.0 iterator
    if (!(peek().kind === "NAME" && peek().text === "range")) {
      err(peek().line, GS_ERRORS.E10, "GScript 1.0 loops iterate over range(...) only.");
      markPoison();
      return { tag: "pass", line: t.line };
    }
    next(); // 'range'
    expectOp("(", "after 'range'");
    const args: Expr[] = [];
    if (!atOp(")")) {
      args.push(parseExpr());
      while (atOp(",")) {
        next();
        args.push(parseExpr());
      }
    }
    expectOp(")", "to close range(...)");
    if (args.length < 1 || args.length > 3) {
      err(t.line, GS_ERRORS.E10, "range() takes 1..3 arguments: range(stop) or range(start, stop[, step]).");
    }
    expectOp(":", "after the for header");
    const body = parseBlock();
    // range(stop) → start=0, stop=args[0]; range(start, stop[, step])
    const oneArg = args.length === 1;
    const start: Expr = oneArg ? { tag: "num", line: t.line, value: 0 } : (args[0] ?? { tag: "num", line: t.line, value: 0 });
    const stop: Expr = oneArg ? (args[0] ?? { tag: "num", line: t.line, value: 0 }) : (args[1] ?? { tag: "num", line: t.line, value: 0 });
    const step: Expr | null = args.length === 3 ? args[2] : null;
    return {
      tag: "for",
      line: t.line,
      var: varTok.text,
      start,
      stop,
      step,
      body,
    };
  }

  function parseDef(): Stmt {
    const t = next(); // 'def'
    if (!at("NAME")) {
      err(peek().line, GS_ERRORS.E07, "Expected a function name after 'def'.");
      markPoison();
      return { tag: "pass", line: t.line };
    }
    const nameTok = next();
    if (!expectOp("(", "after the function name")) {
      markPoison();
      return { tag: "pass", line: t.line };
    }
    const params: string[] = [];
    const seen = new Set<string>();
    if (!atOp(")")) {
      for (;;) {
        if (!at("NAME")) {
          err(peek().line, GS_ERRORS.E07, "Expected a parameter name.");
          markPoison();
          break;
        }
        const p = next();
        if (seen.has(p.text)) {
          err(p.line, GS_ERRORS.E12, `Duplicate parameter '${p.text}'.`);
        }
        seen.add(p.text);
        params.push(p.text);
        if (atOp(",")) { next(); continue; }
        break;
      }
    }
    expectOp(")", "to close the parameter list");
    expectOp(":", "after the function header");
    const body = parseBlock();
    return { tag: "funcdef", line: t.line, name: nameTok.text, params, body };
  }

  function parseArrayDecl(): Stmt {
    const t = next(); // 'array'
    if (!at("NAME")) {
      err(peek().line, GS_ERRORS.E07, "Expected an array name after 'array'.");
      markPoison();
      return { tag: "pass", line: t.line };
    }
    const nameTok = next();
    expectOp("[", "after the array name");
    if (!at("NUMBER")) {
      err(peek().line, GS_ERRORS.E19, "Array size must be a literal number.");
      markPoison();
      return { tag: "pass", line: t.line };
    }
    const sizeTok = next();
    expectOp("]", "to close the array size");
    let inits: number[] = [];
    if (atOp("=")) {
      next();
      inits = [];
      for (;;) {
        let neg = false;
        if (atOp("-")) { next(); neg = true; }
        if (!at("NUMBER")) {
          err(peek().line, GS_ERRORS.E19, "Array initializers must be literal numbers.");
          break;
        }
        const n = next();
        inits.push(neg ? -(n.value ?? 0) : (n.value ?? 0));
        if (atOp(",")) { next(); continue; }
        break;
      }
    }
    return { tag: "arraydecl", line: t.line, name: nameTok.text, size: sizeTok.value ?? 0, inits };
  }

  /* ----------------------------- expressions ----------------------------- */

  function parseExpr(): Expr {
    return parseOr();
  }

  function parseOr(): Expr {
    let left = parseAnd();
    while (atKw("or")) {
      const t = next();
      const right = parseAnd();
      left = { tag: "or", line: t.line, left, right };
    }
    return left;
  }

  function parseAnd(): Expr {
    let left = parseNot();
    while (atKw("and")) {
      const t = next();
      const right = parseNot();
      left = { tag: "and", line: t.line, left, right };
    }
    return left;
  }

  function parseNot(): Expr {
    if (atKw("not")) {
      const t = next();
      return { tag: "not", line: t.line, expr: parseNot() };
    }
    return parseComparison();
  }

  function parseComparison(): Expr {
    let left = parseBitOr();
    if (peek().kind === "OP" && CMP_OPS.has(peek().text)) {
      const opTok = next();
      const right = parseBitOr();
      left = { tag: "binary", line: opTok.line, op: opTok.text as BinaryOp, left, right };
      if (peek().kind === "OP" && CMP_OPS.has(peek().text)) {
        err(peek().line, GS_ERRORS.E09, "Chained comparisons are not supported in GScript 1.0 — use 'and'.");
      }
    }
    return left;
  }

  function parseBitOr(): Expr {
    let left = parseBitXor();
    while (atOp("|")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: "|", left, right: parseBitXor() };
    }
    return left;
  }

  function parseBitXor(): Expr {
    let left = parseBitAnd();
    while (atOp("^")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: "^", left, right: parseBitAnd() };
    }
    return left;
  }

  function parseBitAnd(): Expr {
    let left = parseShift();
    while (atOp("&")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: "&", left, right: parseShift() };
    }
    return left;
  }

  function parseShift(): Expr {
    let left = parseAdditive();
    while (atOp("<<") || atOp(">>")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: t.text as BinaryOp, left, right: parseAdditive() };
    }
    return left;
  }

  function parseAdditive(): Expr {
    let left = parseTerm();
    while (atOp("+") || atOp("-")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: t.text as BinaryOp, left, right: parseTerm() };
    }
    return left;
  }

  function parseTerm(): Expr {
    let left = parseUnary();
    while (atOp("*") || atOp("//") || atOp("%")) {
      const t = next();
      left = { tag: "binary", line: t.line, op: t.text as BinaryOp, left, right: parseUnary() };
    }
    return left;
  }

  function parseUnary(): Expr {
    if (atOp("-") || atOp("+") || atOp("~")) {
      const t = next();
      return { tag: "unary", line: t.line, op: t.text as "-" | "+" | "~", expr: parseUnary() };
    }
    return parsePower();
  }

  function parsePower(): Expr {
    const base = parseAtom();
    if (atOp("**")) {
      const t = next();
      const exp = parseUnary(); // right-assoc, allows 2 ** -3
      return { tag: "power", line: t.line, base, exp };
    }
    return base;
  }

  function parseAtom(): Expr {
    const t = peek();
    if (t.kind === "NUMBER") {
      next();
      return { tag: "num", line: t.line, value: t.value ?? 0 };
    }
    if (t.kind === "STRING") {
      next();
      return { tag: "str", line: t.line, value: t.text };
    }
    if (t.kind === "KW" && (t.kw === "True" || t.kw === "False")) {
      next();
      return { tag: "bool", line: t.line, value: t.kw === "True" };
    }
    if (t.kind === "NAME") {
      next();
      // call
      if (atOp("(")) {
        next();
        const args: Expr[] = [];
        if (!atOp(")")) {
          args.push(parseExpr());
          while (atOp(",")) {
            next();
            args.push(parseExpr());
          }
        }
        expectOp(")", "to close the call");
        if (args.length > GSCRIPT_LIMITS.maxArgs) {
          err(t.line, GS_ERRORS.E28, `Too many arguments (max ${GSCRIPT_LIMITS.maxArgs}).`);
        }
        return { tag: "call", line: t.line, name: t.text, args };
      }
      // index
      if (atOp("[")) {
        next();
        const index = parseExpr();
        expectOp("]", "to close the index");
        return { tag: "index", line: t.line, name: t.text, index };
      }
      return { tag: "name", line: t.line, name: t.text };
    }
    if (atOp("(")) {
      next();
      const e = parseExpr();
      expectOp(")", "to close the parenthesis");
      return { tag: "paren", line: t.line, expr: e };
    }
    err(t.line, GS_ERRORS.E07, `Expected an expression, found ${describe(t)}.`);
    // don't consume blindly — but we must make progress
    if (!at("NEWLINE") && !at("EOF") && !at("DEDENT")) next();
    markPoison();
    return { tag: "num", line: t.line, value: 0 };
  }

  /* ------------------------------- drive --------------------------------- */

  const body: Stmt[] = [];
  while (!at("EOF")) {
    if (at("NEWLINE")) { next(); continue; }
    if (at("DEDENT")) {
      err(peek().line, GS_ERRORS.E03, "Unexpected dedent — no open block matches this indentation.");
      next();
      continue;
    }
    if (at("INDENT")) {
      err(peek().line, GS_ERRORS.E03, "Unexpected indent.");
      next();
      while (!at("DEDENT") && !at("EOF")) next();
      if (at("DEDENT")) next();
      continue;
    }
    const s = parseStatement();
    if (s) body.push(s);
  }

  const clean = errors.filter((e) => e.code !== "__poison");
  return { ok: clean.length === 0 && !poison(), program: { body }, errors: clean };
}
