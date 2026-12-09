/**
 * ============================================================================
 *  GSIC-21 · GSL Lexer — text to tokens
 * ============================================================================
 *  Deterministic tokenizer for the GSIC Specification Language.
 *  Numbers are 32-bit: decimal, 0x hex, 0b binary. Values above 0x7FFFFFFF
 *  are kept as their int32 bit pattern (e.g. 0xFFFFFFFF === -1), matching
 *  the machine's two's-complement world.
 * ============================================================================
 */

import type { GslError } from "./gsl-ast";

export type TokenType = "ident" | "int" | "string" | "punct" | "op";

export interface Token {
  type: TokenType;
  /** Raw text (for ident/int/string payload). */
  text: string;
  /** Numeric value for int tokens (int32 bit pattern). */
  value?: number;
  line: number;
  col: number;
}

export const GSL_KEYWORDS = new Set([
  "chip", "version", "vendor", "desc", "core",
  "pins", "mem", "ram", "words", "regs", "xins",
  "cycles", "energy",
  "let", "if", "else", "while", "repeat", "emit", "fault",
  "in", "out", "u8", "u16", "u32",
]);

export interface LexResult {
  tokens: Token[];
  errors: GslError[];
}

const OPS_3 = [">>>"];
const OPS_2 = ["<<", ">>", "==", "!=", "<=", ">=", "&&", "||", "=>"];
const OPS_1 = "+-*/%&|^~!<>";
const PUNCT_1 = "{}[]():;,?=";

export function lexGsl(source: string): LexResult {
  const tokens: Token[] = [];
  const errors: GslError[] = [];
  let i = 0;
  let line = 1;
  let col = 1;

  while (i < source.length) {
    const c = source[i];

    // whitespace
    if (c === "\n") { line++; col = 1; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; col++; continue; }

    // comments
    if (c === "/" && source[i + 1] === "/") {
      while (i < source.length && source[i] !== "\n") { i++; col++; }
      continue;
    }
    if (c === "/" && source[i + 1] === "*") {
      const startLine = line;
      const startCol = col;
      i += 2; col += 2;
      let closed = false;
      while (i < source.length) {
        if (source[i] === "*" && source[i + 1] === "/") { i += 2; col += 2; closed = true; break; }
        if (source[i] === "\n") { line++; col = 1; } else { col++; }
        i++;
      }
      if (!closed) {
        errors.push({ line: startLine, col: startCol, message: "Unterminated block comment." });
      }
      continue;
    }

    // string literal (no escape sequences — metadata only)
    if (c === '"') {
      const startLine = line;
      const startCol = col;
      let j = i + 1;
      let text = "";
      while (j < source.length && source[j] !== '"' && source[j] !== "\n") {
        text += source[j];
        j++;
      }
      if (j >= source.length || source[j] === "\n") {
        errors.push({ line: startLine, col: startCol, message: "Unterminated string literal." });
        return { tokens, errors };
      }
      tokens.push({ type: "string", text, line: startLine, col: startCol });
      i = j + 1;
      col = startCol + text.length + 2;
      continue;
    }

    // numbers: decimal / 0x hex / 0b binary
    if (/[0-9]/.test(c)) {
      const startCol = col;
      let digits = "";
      let prefixLen = 0;
      let value: number;

      if (c === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
        let j = i + 2;
        while (j < source.length && /[0-9a-fA-F]/.test(source[j])) { digits += source[j]; j++; }
        if (digits.length === 0) {
          errors.push({ line, col: startCol, message: "Hex literal 0x needs at least one digit." });
          return { tokens, errors };
        }
        value = parseInt(digits, 16);
        prefixLen = 2;
      } else if (c === "0" && (source[i + 1] === "b" || source[i + 1] === "B")) {
        let j = i + 2;
        while (j < source.length && /[01]/.test(source[j])) { digits += source[j]; j++; }
        if (digits.length === 0) {
          errors.push({ line, col: startCol, message: "Binary literal 0b needs at least one digit." });
          return { tokens, errors };
        }
        value = parseInt(digits, 2);
        prefixLen = 2;
      } else {
        let j = i;
        while (j < source.length && /[0-9]/.test(source[j])) { digits += source[j]; j++; }
        value = parseInt(digits, 10);
        prefixLen = 0;
      }

      const totalLen = digits.length + prefixLen;
      if (value > 0xffffffff) {
        errors.push({
          line, col: startCol,
          message: `Literal exceeds 32 bits: ${source.slice(i, i + totalLen)}. GSL works in 32-bit two's complement.`,
        });
        value = value | 0;
      }
      tokens.push({
        type: "int",
        text: source.slice(i, i + totalLen),
        value: value | 0,
        line,
        col: startCol,
      });
      i += totalLen;
      col += totalLen;
      continue;
    }

    // identifiers / keywords
    if (/[A-Za-z_]/.test(c)) {
      let j = i;
      let text = "";
      while (j < source.length && /[A-Za-z0-9_]/.test(source[j])) { text += source[j]; j++; }
      tokens.push({ type: "ident", text, line, col });
      i = j;
      col += text.length;
      continue;
    }

    // operators — longest match first
    const three = source.slice(i, i + 3);
    if (OPS_3.includes(three)) {
      tokens.push({ type: "op", text: three, line, col });
      i += 3; col += 3;
      continue;
    }
    const two = source.slice(i, i + 2);
    if (OPS_2.includes(two)) {
      tokens.push({ type: "op", text: two, line, col });
      i += 2; col += 2;
      continue;
    }
    if (OPS_1.includes(c)) {
      tokens.push({ type: "op", text: c, line, col });
      i++; col++;
      continue;
    }
    if (PUNCT_1.includes(c)) {
      tokens.push({ type: "punct", text: c, line, col });
      i++; col++;
      continue;
    }

    errors.push({ line, col, message: `Unexpected character '${c}'.`, excerpt: c });
    i++; col++;
  }

  return { tokens, errors };
}
