/**
 * ============================================================================
 *  GSIC-21 · GQuery — Lexer (Language #9)
 * ============================================================================
 *  Deterministic, dependency-free tokenizer. Significant characters only —
 *  GQuery is line-insensitive; whitespace and `#` comments separate tokens.
 *
 *  Errors (frozen catalog):
 *    GQ-E01  invalid character
 *    GQ-E02  unterminated string literal
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

export interface GqToken {
  kind: GqTokenKind;
  /** Source text of the token (normalized for keywords: lowercase). */
  text: string;
  line: number;
  col: number;
}

export type GqTokenKind =
  | "int" // 42
  | "hex" // 0x2A
  | "string" // "LDI"
  | "ident" // r3, pc, cycle, myvar…
  | "punct" // ( ) [ ] , ; ..
  | "op"; // == != <= >= < > + - * & | ^ << >> =

/** Keywords are recognized case-insensitively and stored lowercase. */
export const GQ_KEYWORDS = new Set([
  "select", "timeline", "count", "heatmap", "energy", "diff", "vs",
  "first", "last", "argmax", "argmin", "watch",
  "where", "over", "cycles", "all", "every", "limit",
  "retired", "txbytes", "faults",
  "mnemonic", "opcode", "regwrite", "memwrite", "pin",
  "and", "or", "not", "true", "false",
]);

export interface GqLexError {
  code: "GQ-E01" | "GQ-E02";
  message: string;
  line: number;
  col: number;
}

export interface GqLexResult {
  tokens: GqToken[];
  errors: GqLexError[];
}

const PUNCT = new Set(["(", ")", "[", "]", ",", ";", "."]);
const MULTI_OPS = ["==", "!=", "<=", ">=", "<<", ">>", ".."];
const SINGLE_OPS = new Set(["<", ">", "+", "-", "*", "&", "|", "^", "="]);

export function lexGq(source: string): GqLexResult {
  const tokens: GqToken[] = [];
  const errors: GqLexError[] = [];
  let i = 0;
  let line = 1;
  let col = 0;

  const push = (kind: GqTokenKind, text: string, l: number, c: number) =>
    tokens.push({ kind, text, line: l, col: c });

  while (i < source.length) {
    const ch = source[i];

    // newline / whitespace / comments
    if (ch === "\n") { i++; line++; col = 0; continue; }
    if (ch === " " || ch === "\t" || ch === "\r") { i++; col++; continue; }
    if (ch === "#") {
      while (i < source.length && source[i] !== "\n") i++;
      continue; // the newline is handled above
    }

    const startCol = col;
    const startLine = line;

    // string literal
    if (ch === '"') {
      i++; col++;
      let s = "";
      let closed = false;
      while (i < source.length) {
        const c2 = source[i];
        if (c2 === "\\") {
          // minimal escapes: \" \\ \n
          const nx = source[i + 1];
          if (nx === '"' || nx === "\\") { s += nx; i += 2; col += 2; continue; }
          if (nx === "n") { s += "\n"; i += 2; col += 2; continue; }
          errors.push({ code: "GQ-E02", message: `Unknown escape \\${nx ?? ""} in string literal.`, line: startLine, col: startCol });
          i += 2; col += 2; continue;
        }
        if (c2 === '"') { closed = true; i++; col++; break; }
        if (c2 === "\n") break; // no multiline strings
        s += c2; i++; col++;
      }
      if (!closed) {
        errors.push({ code: "GQ-E02", message: "Unterminated string literal.", line: startLine, col: startCol });
      }
      push("string", s, startLine, startCol);
      continue;
    }

    // hex literal
    if (ch === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
      let j = i + 2;
      while (j < source.length && /[0-9a-fA-F]/.test(source[j])) j++;
      const text = source.slice(i, j);
      if (j === i + 2) {
        errors.push({ code: "GQ-E01", message: `Invalid hex literal "${source.slice(i, Math.min(j + 1, source.length))}" — at least one hex digit required.`, line: startLine, col: startCol });
      } else {
        push("hex", text, startLine, startCol);
      }
      col += j - i; i = j; continue;
    }

    // decimal integer
    if (/[0-9]/.test(ch)) {
      let j = i;
      while (j < source.length && /[0-9]/.test(source[j])) j++;
      push("int", source.slice(i, j), startLine, startCol);
      col += j - i; i = j; continue;
    }

    // identifier / keyword
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) j++;
      const raw = source.slice(i, j);
      const lower = raw.toLowerCase();
      push("ident", lower, startLine, startCol); // keywords stay `ident` tokens; the parser decides
      col += j - i; i = j; continue;
    }

    // multi-char operators (before single-char, so ".." beats ".")
    const two = source.slice(i, i + 2);
    if (MULTI_OPS.includes(two)) {
      push("op", two, startLine, startCol);
      i += 2; col += 2; continue;
    }

    if (PUNCT.has(ch)) {
      push("punct", ch, startLine, startCol);
      i++; col++; continue;
    }

    if (SINGLE_OPS.has(ch)) {
      push("op", ch, startLine, startCol);
      i++; col++; continue;
    }

    errors.push({
      code: "GQ-E01",
      message: `Invalid character ${JSON.stringify(ch)} in query.`,
      line: startLine,
      col: startCol,
    });
    i++; col++;
  }

  return { tokens, errors };
}
