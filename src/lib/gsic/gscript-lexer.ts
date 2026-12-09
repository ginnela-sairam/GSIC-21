/**
 * ============================================================================
 *  GSIC-21 · GScript Lexer  (Language #5, stage 1 of 4)
 * ============================================================================
 *  Significant-whitespace tokenizer: emits NEWLINE / INDENT / DEDENT like
 *  Python, so the parser sees an explicit block structure. Spaces only —
 *  tabs are an error (one true indent character, like Python 3).
 *
 *  Diagnostics carry real line numbers and catalog codes (GS-E01..).
 * ============================================================================
 */

import { KEYWORDS, GS_ERRORS, GSCRIPT_LIMITS, type GsError, type Token, type Keyword } from "./gscript-ast";

const TWO_CHAR_OPS = new Set([
  "==", "!=", "<=", ">=", "//", "<<", ">>",
  "+=", "-=", "*=", "%=", "&=", "|=", "^=", "**",
]);
const THREE_CHAR_OPS = new Set(["//=", "**=", "<<=", ">>="]);
const ONE_CHAR_OPS = new Set([
  "+", "-", "*", "%", "&", "|", "^", "~",
  "<", ">", "=", "(", ")", "[", "]", ",", ":",
]);

function isIdentStart(c: string): boolean {
  return /[A-Za-z_]/.test(c);
}
function isIdentChar(c: string): boolean {
  return /[A-Za-z0-9_]/.test(c);
}

export interface LexResult {
  ok: boolean;
  tokens: Token[];
  errors: GsError[];
}

/**
 * Tokenize GScript source. The token stream always ends with NEWLINE? EOF:
 * a trailing NEWLINE is synthesized so the parser can close statements
 * uniformly, then DEDENTs close open blocks, then EOF.
 */
export function lexGscript(source: string): LexResult {
  const errors: GsError[] = [];
  const tokens: Token[] = [];
  const lines = source.split("\n");

  if (lines.length > GSCRIPT_LIMITS.maxLines) {
    errors.push({
      line: GSCRIPT_LIMITS.maxLines + 1,
      message: `Program exceeds ${GSCRIPT_LIMITS.maxLines} lines — split it up.`,
      code: GS_ERRORS.E30,
    });
    return { ok: false, tokens, errors };
  }

  const indents: number[] = [0];
  let atLineStart = true;
  let emittedAnything = false; // suppress NEWLINE for blank/comment-only lines

  const err = (line: number, code: string, message: string) => {
    errors.push({ line, message, code });
  };

  for (let li = 0; li < lines.length; li++) {
    const raw = lines[li];
    const lineNo = li + 1;
    let i = 0;

    /* ---- measure the indentation ---- */
    if (atLineStart) {
      let width = 0;
      while (i < raw.length && (raw[i] === " " || raw[i] === "\t")) {
        if (raw[i] === "\t") {
          err(lineNo, GS_ERRORS.E02, "Tabs are not allowed in GScript — indent with spaces.");
        }
        width++;
        i++;
      }
      const blankOrComment = i >= raw.length || raw[i] === "#";
      if (!blankOrComment) {
        const cur = indents[indents.length - 1];
        if (width > cur) {
          indents.push(width);
          tokens.push({ kind: "INDENT", text: "", line: lineNo });
        } else if (width < cur) {
          while (indents[indents.length - 1] > width) {
            indents.pop();
            tokens.push({ kind: "DEDENT", text: "", line: lineNo });
          }
          if (indents[indents.length - 1] !== width) {
            err(lineNo, GS_ERRORS.E03, `Inconsistent dedent to column ${width} — no open block matches this indentation.`);
          }
        }
      }
    }

    /* ---- tokenize the rest of the line ---- */
    while (i < raw.length) {
      const c = raw[i];

      // comment — rest of line
      if (c === "#") break;

      // whitespace
      if (c === " " || c === "\t" || c === "\r") { i++; continue; }

      // string literal (single-line, escapes)
      if (c === '"' || c === "'") {
        const quote = c;
        let j = i + 1;
        let value = "";
        let closed = false;
        while (j < raw.length) {
          const d = raw[j];
          if (d === "\\") {
            const e = raw[j + 1];
            if (e === "n") value += "\n";
            else if (e === "t") value += "\t";
            else if (e === "r") value += "\r";
            else if (e === "\\") value += "\\";
            else if (e === '"') value += '"';
            else if (e === "'") value += "'";
            else if (e === "0") value += "\x00";
            else {
              err(lineNo, GS_ERRORS.E04, `Unknown escape '\\${e ?? ""}' in string.`);
              value += e ?? "";
            }
            j += 2;
            continue;
          }
          if (d === quote) { closed = true; j++; break; }
          value += d;
          j++;
        }
        if (!closed) {
          err(lineNo, GS_ERRORS.E04, "Unterminated string literal (GScript 1.0 strings are single-line).");
        }
        if (value.length > GSCRIPT_LIMITS.maxStringBytes) {
          err(lineNo, GS_ERRORS.E05, `String longer than ${GSCRIPT_LIMITS.maxStringBytes} bytes.`);
        }
        tokens.push({ kind: "STRING", text: value, line: lineNo });
        i = j;
        emittedAnything = true;
        continue;
      }

      // number: decimal / hex / binary
      if (/[0-9]/.test(c)) {
        let j = i;
        let value: number;
        if (c === "0" && (raw[i + 1] === "x" || raw[i + 1] === "X")) {
          j = i + 2;
          while (j < raw.length && /[0-9a-fA-F]/.test(raw[j])) j++;
          const text = raw.slice(i, j);
          if (text.length <= 2) {
            err(lineNo, GS_ERRORS.E01, "Malformed hex literal.");
          }
          value = parseInt(text, 16);
        } else if (c === "0" && (raw[i + 1] === "b" || raw[i + 1] === "B")) {
          j = i + 2;
          while (j < raw.length && /[01]/.test(raw[j])) j++;
          const text = raw.slice(i, j);
          if (text.length <= 2) {
            err(lineNo, GS_ERRORS.E01, "Malformed binary literal.");
          }
          value = parseInt(text.slice(2), 2);
        } else {
          while (j < raw.length && /[0-9]/.test(raw[j])) j++;
          value = parseInt(raw.slice(i, j), 10);
        }
        // range check: int32 or uint32 pattern
        if (value > 4294967295 || value < -2147483648) {
          err(lineNo, GS_ERRORS.E06, `Literal ${raw.slice(i, j)} outside 32-bit range (-2147483648 .. 4294967295).`);
        }
        tokens.push({ kind: "NUMBER", text: raw.slice(i, j), line: lineNo, value });
        i = j;
        emittedAnything = true;
        continue;
      }

      // name / keyword
      if (isIdentStart(c)) {
        let j = i;
        while (j < raw.length && isIdentChar(raw[j])) j++;
        const word = raw.slice(i, j);
        if (word.startsWith("_")) {
          err(lineNo, GS_ERRORS.E29, `Identifiers may not start with '_' (the '__gs_' label namespace is reserved for the compiler).`);
        }
        if (KEYWORDS.has(word)) {
          tokens.push({ kind: "KW", text: word, line: lineNo, kw: word as Keyword });
        } else {
          tokens.push({ kind: "NAME", text: word, line: lineNo });
        }
        i = j;
        emittedAnything = true;
        continue;
      }

      // operators — longest match first
      const three = raw.slice(i, i + 3);
      if (THREE_CHAR_OPS.has(three)) {
        tokens.push({ kind: "OP", text: three, line: lineNo });
        i += 3;
        emittedAnything = true;
        continue;
      }
      const two = raw.slice(i, i + 2);
      if (TWO_CHAR_OPS.has(two)) {
        tokens.push({ kind: "OP", text: two, line: lineNo });
        i += 2;
        emittedAnything = true;
        continue;
      }
      if (ONE_CHAR_OPS.has(c)) {
        tokens.push({ kind: "OP", text: c, line: lineNo });
        i += 1;
        emittedAnything = true;
        continue;
      }

      err(lineNo, GS_ERRORS.E01, `Unexpected character '${c}' (ASCII ${c.charCodeAt(0)}).`);
      i++;
    }

    // end of line
    if (emittedAnything) {
      tokens.push({ kind: "NEWLINE", text: "", line: lineNo });
    }
    atLineStart = true;
    emittedAnything = false;
  }

  // close any open blocks, then the stream
  while (indents.length > 1) {
    indents.pop();
    tokens.push({ kind: "DEDENT", text: "", line: lines.length });
  }
  tokens.push({ kind: "EOF", text: "", line: lines.length });

  return { ok: errors.length === 0, tokens, errors };
}
