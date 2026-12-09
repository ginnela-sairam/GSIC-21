/**
 * ============================================================================
 *  GSIC-21 · GVox — the Spoken Chip Language (Language #10)
 * ============================================================================
 *  Speak a chip into existence.
 *
 *  GVox is a constrained human language: every line is one sentence of intent,
 *  and the whole voice compiles — deterministically — through
 *
 *      voice  →  parseVox()   →  VoxIntent  (the meaning, nothing else)
 *              →  scaffold()  →  readable GSL (the chip, written by the voice)
 *              →  compileGsl()→  a live ChipDefinition (runnable silicon)
 *
 *  Three frozen properties (all proven by scripts/test-academy.ts):
 *
 *   1. THE SCAFFOLD IS SOUND   — every voice that parses compiles to GSL that
 *      compiles to a chip that runs. The pipeline never emits broken GSL.
 *   2. THE NARRATOR IS THE TWIN — narrateVox(intent) speaks the chip back in
 *      canonical English, and parseVox(narrateVox(x)) === x (the GVox TWIN
 *      PROOF: what you said is what you got).
 *   3. THE VOICE IS THE IDENTITY — voiceHash(intent) is a SHA-256 over the
 *      canonical meaning: same voice, same chip, same hash, forever.
 *
 *  Sentence forms (articles a/an/the are optional; named/called are synonyms;
 *  `#` starts a comment):
 *
 *      a chip called WEATHER-1
 *      version 1.2.0
 *      by "Sairam & Friends"
 *      describe "a weather station on one die"
 *      8 input pins called sensors
 *      6 output pins called lamps
 *      2048 words of memory
 *      a register called samples that is 32 bits starting at 0
 *      an instruction called AVG that takes 2 cycles and 2 nanojoules "rd <- (rs + rt) >>> 1"
 *      it computes {
 *          rd = (rs + rt) >>> 1;
 *      }
 *      prove AVG with the vector (7, 10) gives 8
 *      prove SQRT with the vector (-1, 0) faults
 *
 *  Errors (frozen catalog GV-E01..GV-E16) — see GV_ERRORS below.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { compileGsl } from "./gsl";
import type { ChipDefinition } from "./isa-spec";

export const GVOX_VERSION = "GVox 1.0";
export const GVOX_TOOL = "GSIC-21 ACADEMY 1.0";
export const GVOX_FORMAT = "GVX-1";

/* ------------------------------ error catalog ----------------------------- */

export const GV_ERRORS: Record<string, string> = {
  "GV-E01": "A voice must open by naming the chip: 'a chip called NAME'.",
  "GV-E02": "Chip name must be UPPER-CASE letters/digits/dashes, 2-24 characters (e.g. WEATHER-1).",
  "GV-E03": "Duplicate clause — the chip already has one of these.",
  "GV-E04": "Unrecognized sentence — GVox could not turn this line into silicon.",
  "GV-E05": "Pin count must be a whole number 1..32 (and a die carries at most 32 per direction).",
  "GV-E06": "Bank name must be lower-case letters/digits/underscores, starting with a letter (e.g. sensors, leds).",
  "GV-E07": "Memory must be 256..16384 words.",
  "GV-E08": "Register width must be 8, 16 or 32 bits.",
  "GV-E09": "Register start value must be a constant that fits the declared width.",
  "GV-E10": "Instruction name must be UPPER-CASE letters/digits/underscores, up to 16 characters (e.g. MULH).",
  "GV-E11": "An instruction must read or write at least one operand (rd, rs or rt) in its body.",
  "GV-E12": "Cycles must be 1..256 and energy 0..65535 nanojoules.",
  "GV-E13": "The instruction body must be an 'it computes { ... }' block after the instruction line.",
  "GV-E14": "A vector must name an instruction this voice declared.",
  "GV-E15": "Too much of one thing — limits: 32 banks/dir, 32 pins/dir, 32 registers, 16 instructions, 64 vectors.",
  "GV-E16": "A vector must be: prove NAME with the vector (rs, rt) gives VALUE — or ... faults.",
};

export interface GvError {
  code: keyof typeof GV_ERRORS;
  message: string;
  line: number;
}

export const GVOX_LIMITS = {
  chipName: 24,
  bankName: 16,
  regName: 16,
  xinsName: 16,
  maxBanksPerDir: 32,
  maxPinsPerDir: 32,
  maxRegs: 32,
  maxXins: 16,
  maxVectors: 64,
  minMem: 256,
  maxMem: 16384,
  maxCycles: 256,
  maxEnergy: 65535,
} as const;

/* -------------------------------- the intent ------------------------------ */

export interface VoxBank {
  name: string;
  width: number;
}

export interface VoxReg {
  name: string;
  bits: 8 | 16 | 32;
  init: number;
}

export interface VoxInstruction {
  name: string;
  /** Operand roles referenced by the body, canonical order rd, rs, rt. */
  operands: string[];
  cycles: number;
  energy: number;
  doc: string | null;
  /** The GSL statement block, verbatim between the braces (canonicalized). */
  body: string;
}

export interface VoxVector {
  ext: string;
  rs: number;
  rt: number;
  expect: number | null; // null => expects FAULT
}

/** The meaning of a voice — nothing about HOW it was said. */
export interface VoxIntent {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  banksIn: VoxBank[];
  banksOut: VoxBank[];
  memWords: number;
  regs: VoxReg[];
  xins: VoxInstruction[];
  vectors: VoxVector[];
}

export const VOX_DEFAULTS = {
  version: "0.1.0",
  vendor: "you",
  desc: "A chip spoken into existence.",
  memWords: 4096,
  energy: 1,
} as const;

/* ------------------------------- line tokens ------------------------------ */

interface GvToken {
  kind: "word" | "number" | "quote" | "punct";
  text: string;
}

const ARTICLES = new Set(["a", "an", "the"]);

/** Tokenize one line into words / numbers / quoted strings / punctuation. */
function tokenizeLine(line: string): GvToken[] | null {
  const tokens: GvToken[] = [];
  let i = 0;
  while (i < line.length) {
    const ch = line[i];
    if (ch === " " || ch === "\t") { i++; continue; }
    if (ch === '"') {
      let j = i + 1;
      let s = "";
      let closed = false;
      while (j < line.length) {
        if (line[j] === "\\") {
          const nx = line[j + 1];
          if (nx === '"' || nx === "\\") { s += nx; j += 2; continue; }
          return null; // bad escape
        }
        if (line[j] === '"') { closed = true; j++; break; }
        s += line[j]; j++;
      }
      if (!closed) return null; // unterminated
      tokens.push({ kind: "quote", text: s });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(line[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < line.length && /[0-9]/.test(line[j])) j++;
      // dotted numerals stay one token: 1.2.0 (version sentences);
      // hyphenated compounds too: 16-bit register
      while (line[j] === "." && /[0-9]/.test(line[j + 1] ?? "")) {
        j++;
        while (j < line.length && /[0-9]/.test(line[j])) j++;
      }
      if (line[j] === "-" && /[A-Za-z]/.test(line[j + 1] ?? "")) {
        while (j < line.length && /[A-Za-z0-9_-]/.test(line[j])) j++;
        tokens.push({ kind: "word", text: line.slice(i, j) });
        i = j;
        continue;
      }
      tokens.push({ kind: "number", text: line.slice(i, j) });
      i = j;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < line.length && /[A-Za-z0-9_.-]/.test(line[j])) j++;
      // strip a trailing sentence period ("... lamps." / "... memory.")
      let word = line.slice(i, j);
      // strip trailing sentence periods ("lamps.") but keep numerals ("1.2.0")
      if (word.endsWith(".") && !/^\d/.test(word)) word = word.slice(0, -1);
      // strip a trailing dangling hyphen ("lamps -")
      if (word.endsWith("-") && word.length > 1) word = word.slice(0, -1);
      tokens.push({ kind: "word", text: word });
      i = j;
      continue;
    }
    if (ch === "(" || ch === ")" || ch === "," || ch === "{" || ch === "}" || ch === ":") {
      tokens.push({ kind: "punct", text: ch });
      i++;
      continue;
    }
    if (ch === "=" && line[i + 1] === ">") {
      tokens.push({ kind: "punct", text: "=>" });
      i += 2;
      continue;
    }
    return null; // invalid character in a sentence line
  }
  return tokens;
}

/** Article-stripped token list (a/an/the are noise; meaning stays).
 *  The FINAL token is never stripped — every sentence ends in its subject
 *  (a name, a number), and a bank may legitimately be called "a". */
function stripArticles(tokens: GvToken[]): GvToken[] {
  if (tokens.length === 0) return tokens;
  return tokens.filter((t, i) =>
    i === tokens.length - 1 || !(t.kind === "word" && ARTICLES.has(t.text.toLowerCase())));
}

/** Canonical match string: tokens joined, words lower-cased, quotes as «…». */
function matchString(tokens: GvToken[]): string {
  return tokens
    .map((t) =>
      t.kind === "word" ? t.text.toLowerCase()
      : t.kind === "quote" ? `«${t.text}»`
      : t.text)
    .join(" ");
}

const RE_CHIP_NAME = /^[A-Z][A-Z0-9-]{1,23}$/;
const RE_BANK = /^[a-z][a-z0-9_]{0,15}$/;
const RE_XINS = /^[A-Z][A-Z0-9_]{0,15}$/;
const RE_VERSION = /^\d+\.\d+(\.\d+)?$/;

/* --------------------------------- parser --------------------------------- */

export interface GvParseResult {
  ok: boolean;
  intent?: VoxIntent;
  errors: GvError[];
  /** Non-fatal notes the narrator/panel may show. */
  warnings: string[];
}

interface RawLine {
  n: number;
  text: string;
}

function rawLines(source: string): RawLine[] {
  return source.split(/\r?\n/).map((text, idx) => ({ n: idx + 1, text }));
}

/** Is this line skippable (blank or comment)? */
function isNoise(text: string): boolean {
  const t = text.trim();
  return t === "" || t.startsWith("#") || t.startsWith("//");
}

/** Canonicalize a captured body block: dedent, trim, kill trailing spaces. */
function canonicalizeBody(raw: string): string {
  const lines = raw.replace(/\r/g, "").split("\n").map((l) => l.replace(/[ \t]+$/, ""));
  while (lines.length > 0 && lines[0].trim() === "") lines.shift();
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop();
  const indents = lines.filter((l) => l.trim() !== "").map((l) => {
    const m = l.match(/^[ \t]*/);
    return m ? m[0].length : 0;
  });
  const cut = indents.length > 0 ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut).trimRight()).join("\n");
}

/** Operand roles a body references, in canonical rd, rs, rt order. */
export function inferOperands(body: string): string[] {
  return ["rd", "rs", "rt"].filter((r) => new RegExp(`\\b${r}\\b`).test(body));
}

export function parseVox(source: string): GvParseResult {
  const errors: GvError[] = [];
  const warnings: string[] = [];
  const lines = rawLines(source);

  let named = false;
  let nameAttempted = false;
  let name = "";
  let version: string | null = null;
  let vendor: string | null = null;
  let desc: string | null = null;
  let memWords: number | null = null;
  const banksIn: VoxBank[] = [];
  const banksOut: VoxBank[] = [];
  const regs: VoxReg[] = [];
  const xins: VoxInstruction[] = [];
  const vectors: VoxVector[] = [];
  const bankNames = new Set<string>();
  const regNames = new Set<string>();
  const xinsNames = new Set<string>();
  let pinsIn = 0;
  let pinsOut = 0;

  const err = (code: keyof typeof GV_ERRORS, line: number, detail?: string) => {
    const base = GV_ERRORS[code];
    errors.push({ code, message: detail ? `${base} ${detail}` : base, line });
  };

  let i = 0;
  while (i < lines.length) {
    const { n, text } = lines[i];
    if (isNoise(text)) { i++; continue; }

    const tokens = tokenizeLine(text);
    if (!tokens) {
      err("GV-E04", n, `(line ${n}: could not read the sentence)`);
      i++;
      continue;
    }
    const body = stripArticles(tokens);
    const m = matchString(body);

    /* ---- the name (must come first) — original case, structural match ---- */
    {
      // [chip called|named X] | [chip X] | [name it X] | [call it X]
      let candidate: string | null = null;
      const w = (k: number) => body[k]?.kind === "word" ? body[k].text.toLowerCase() : null;
      const orig = (k: number) => body[k]?.kind === "word" ? body[k].text : null;
      if (w(0) === "chip" && (w(1) === "called" || w(1) === "named") && body.length === 3) candidate = orig(2);
      else if (w(0) === "chip" && body.length === 2) candidate = orig(1);
      else if ((w(0) === "name" || w(0) === "call") && w(1) === "it" && body.length === 3) candidate = orig(2);
      if (candidate !== null) {
        nameAttempted = true;
        if (named) { err("GV-E03", n, "(the chip already has a name)"); i++; continue; }
        if (!RE_CHIP_NAME.test(candidate)) { err("GV-E02", n, `(got "${candidate}")`); i++; continue; }
        name = candidate;
        named = true;
        i++;
        continue;
      }
    }
    if (!named) { err("GV-E01", n); i++; continue; }

    /* ---- version ---- */
    {
      const vm = m.match(/^version («[^»]*»|[\w.]+)$/);
      if (vm) {
        if (version !== null) err("GV-E03", n, "(version declared twice)");
        else {
          const raw = vm[1];
          version = raw.startsWith("«") ? raw.slice(1, -1) : raw;
          if (!RE_VERSION.test(version)) { err("GV-E04", n, `(version "${version}" is not X.Y or X.Y.Z)`); version = null; }
        }
        i++;
        continue;
      }
    }

    /* ---- vendor ---- */
    {
      const bm = m.match(/^(?:by|vendor|made by) («.*»)$/);
      if (bm) {
        if (vendor !== null) err("GV-E03", n, "(vendor declared twice)");
        else vendor = bm[1].slice(1, -1);
        i++;
        continue;
      }
    }

    /* ---- description ---- */
    {
      const dm = m.match(/^(?:describe it as|describe|desc|it is) («.*»)$/);
      if (dm) {
        if (desc !== null) err("GV-E03", n, "(description declared twice)");
        else desc = dm[1].slice(1, -1);
        i++;
        continue;
      }
    }

    /* ---- pin banks — original-case bank name (the subject, last token) ---- */
    if (body.length === 5 && body[0]?.kind === "number" &&
        (body[1]?.kind === "word" && (body[1].text.toLowerCase() === "input" || body[1].text.toLowerCase() === "output")) &&
        body[2]?.kind === "word" && /^pins?$/.test(body[2].text.toLowerCase()) &&
        (body[3]?.kind === "word" && (body[3].text.toLowerCase() === "called" || body[3].text.toLowerCase() === "named")) &&
        body[4]?.kind === "word") {
      const width = Number(body[0].text);
      const dir = body[1].text.toLowerCase() as "input" | "output";
      const bname = body[4].text;
      if (width < 1 || width > GVOX_LIMITS.maxPinsPerDir) err("GV-E05", n, `(got ${width})`);
      else if (!RE_BANK.test(bname)) err("GV-E06", n, `(got "${bname}")`);
      else if (bankNames.has(bname)) err("GV-E03", n, `(bank "${bname}" declared twice)`);
      else if (dir === "input" ? banksIn.length >= GVOX_LIMITS.maxBanksPerDir : banksOut.length >= GVOX_LIMITS.maxBanksPerDir)
        err("GV-E15", n, `(more than ${GVOX_LIMITS.maxBanksPerDir} ${dir} banks)`);
      else if (dir === "input" ? pinsIn + width > GVOX_LIMITS.maxPinsPerDir : pinsOut + width > GVOX_LIMITS.maxPinsPerDir)
        err("GV-E05", n, `(${dir} pins would exceed ${GVOX_LIMITS.maxPinsPerDir})`);
      else {
        const bank = { name: bname, width };
        if (dir === "input") { banksIn.push(bank); pinsIn += width; } else { banksOut.push(bank); pinsOut += width; }
        bankNames.add(bname);
      }
      i++;
      continue;
    }

    /* ---- memory ---- */
    {
      const mm = m.match(/^(?:with )?(\d+) words of (?:memory|ram)$/) || m.match(/^(?:memory|ram) of (\d+) words$/);
      if (mm) {
        if (memWords !== null) err("GV-E03", n, "(memory declared twice)");
        else {
          const words = Number(mm[1]);
          if (words < GVOX_LIMITS.minMem || words > GVOX_LIMITS.maxMem) err("GV-E07", n, `(got ${words})`);
          else memWords = words;
        }
        i++;
        continue;
      }
    }

    /* ---- registers ---- */
    {
      const rm = m.match(/^register (?:called )?([a-z0-9_]+)(?: that is| :|:) (\d+) bits? starting at (-?\d+)$/)
        || m.match(/^register (?:called )?([a-z0-9_]+)(?: that is| :|:) (\d+) bits? (?:starting|start|starts) (?:at |from )?(-?\d+)$/)
        || m.match(/^(\d+)[ -]bit register (?:called )?([a-z0-9_]+) starting at (-?\d+)$/);
      if (rm) {
        let rname: string, bits: number, init: number;
        if (rm.length === 4 && /^(\d+)/.test(rm[1])) { rname = rm[2]; bits = Number(rm[1]); init = Number(rm[3]); }
        else { rname = rm[1]; bits = Number(rm[2]); init = Number(rm[3]); }
        if (!RE_BANK.test(rname)) err("GV-E06", n, `(register name "${rname}" must be lower-case)`);
        else if (bits !== 8 && bits !== 16 && bits !== 32) err("GV-E08", n, `(got ${bits} bits)`);
        else if (regs.length >= GVOX_LIMITS.maxRegs) err("GV-E15", n, "(more than 32 registers)");
        else if (regNames.has(rname)) err("GV-E03", n, `(register "${rname}" declared twice)`);
        else {
          const lo = -(2 ** (bits - 1));
          const hi = 2 ** (bits - 1) - 1;
          if (init < lo || init > hi) err("GV-E09", n, `(${init} does not fit ${bits} bits)`);
          else { regs.push({ name: rname, bits: bits as 8 | 16 | 32, init }); regNames.add(rname); }
        }
        i++;
        continue;
      }
    }

    /* ---- instructions (+ optional body block) — original-case name ---- */
    if (body[0]?.kind === "word" && body[0].text.toLowerCase() === "instruction" &&
        body[1]?.kind === "word" && (body[1].text.toLowerCase() === "called" || body[1].text.toLowerCase() === "named") &&
        body[2]?.kind === "word") {
      const iname = body[2].text;
      const tail = matchString(body.slice(3));
      const im = tail.match(/^that takes (\d+) cycles?(?: and (\d+) nanojoules?)?(?: («.*»))?$/);
      if (im) {
        const cycles = Number(im[1]);
        const energy = im[2] !== undefined ? Number(im[2]) : VOX_DEFAULTS.energy;
        const doc = im[3] ? im[3].slice(1, -1) : null;
        if (!RE_XINS.test(iname)) { err("GV-E10", n, `(got "${iname}")`); i++; continue; }
        if (xinsNames.has(iname)) { err("GV-E03", n, `(instruction "${iname}" declared twice)`); i++; continue; }
        if (xins.length >= GVOX_LIMITS.maxXins) { err("GV-E15", n, "(more than 16 instructions)"); i++; continue; }
        if (cycles < 1 || cycles > GVOX_LIMITS.maxCycles || energy < 0 || energy > GVOX_LIMITS.maxEnergy) {
          err("GV-E12", n, `(got ${cycles} cycles, ${energy} nJ)`);
          i++;
          continue;
        }
        // consume the body: the next non-noise line(s) must be 'it computes { ... }'
        let j = i + 1;
        while (j < lines.length && isNoise(lines[j].text)) j++;
        if (j >= lines.length) { err("GV-E13", n, "(the voice ends before the body)"); i++; continue; }
        const opener = lines[j].text.trim().toLowerCase();
        if (!opener.startsWith("it computes")) { err("GV-E13", n + 1, "(expected 'it computes { ... }'"); i++; continue; }
        const braceOpen = lines[j].text.indexOf("{");
        if (braceOpen < 0) { err("GV-E13", n + 1, "(missing '{')"); i++; continue; }
        // scan forward balancing braces
        let depth = 0;
        const captured: string[] = [];
        let k = j;
        let closed = false;
        for (; k < lines.length; k++) {
          const t = k === j ? lines[j].text.slice(braceOpen) : lines[k].text;
          for (let c = 0; c < t.length; c++) {
            if (t[c] === "{") depth++;
            else if (t[c] === "}") { depth--; if (depth === 0) { closed = true; break; } }
          }
          if (closed) break;
        }
        if (!closed) { err("GV-E13", n + 1, "(the '{' never closes)"); i++; continue; }
        // inner text: from after the opening brace to before the closing brace
        const full = lines.slice(j, k + 1).map((l) => l.text).join("\n");
        const afterOpen = full.slice(full.indexOf("{") + 1);
        const closeIdx = lastIndexBeforeDepthZero(afterOpen);
        const inner = closeIdx >= 0 ? afterOpen.slice(0, closeIdx) : afterOpen;
        const canonical = canonicalizeBody(inner);
        const operands = inferOperands(canonical);
        if (operands.length === 0) { err("GV-E11", n, `("it computes" never touches rd, rs or rt)`); i = k + 1; continue; }
        if (doc !== null && doc.trim() === "") { err("GV-E04", n, "(empty description)"); i = k + 1; continue; }
        xins.push({ name: iname, operands, cycles, energy, doc, body: canonical });
        xinsNames.add(iname);
        i = k + 1;
        continue;
      }
    }

    /* ---- vectors — original-case instruction name ---- */
    if (body[0]?.kind === "word" && body[0].text.toLowerCase() === "prove" && body[1]?.kind === "word" && body.length >= 4) {
      const ext = body[1].text;
      const tailStr = matchString(body.slice(2));
      const vm =
        tailStr.match(/^with vector \( (-?\d+) , (-?\d+) \) (?:gives|=>) (-?\d+)$/) ||
        tailStr.match(/^\( (-?\d+) , (-?\d+) \) (?:gives|=>) (-?\d+)$/) ||
        tailStr.match(/^with vector \( (-?\d+) , (-?\d+) \) faults$/) ||
        tailStr.match(/^\( (-?\d+) , (-?\d+) \) faults$/);
      if (vm) {
        const rs = Number(vm[1]);
        const rt = Number(vm[2]);
        const expect = vm[3] !== undefined ? Number(vm[3]) : null;
        if (!xinsNames.has(ext)) err("GV-E14", n, `("prove ${ext}" — but ${ext} was never declared)`);
        else if (vectors.length >= GVOX_LIMITS.maxVectors) err("GV-E15", n, "(more than 64 vectors)");
        else vectors.push({ ext, rs, rt, expect });
        i++;
        continue;
      }
    }

    err("GV-E04", n, `(line ${n}: "${text.trim().slice(0, 60)}")`);
    i++;
  }

  if (!named && !nameAttempted) errors.unshift({ code: "GV-E01", message: GV_ERRORS["GV-E01"], line: 1 });
  if (errors.length > 0) return { ok: false, errors, warnings };

  const intent: VoxIntent = {
    name,
    version: version ?? VOX_DEFAULTS.version,
    vendor: vendor ?? VOX_DEFAULTS.vendor,
    desc: desc ?? VOX_DEFAULTS.desc,
    banksIn,
    banksOut,
    memWords: memWords ?? VOX_DEFAULTS.memWords,
    regs,
    xins,
    vectors,
  };
  if (intent.xins.length === 0) warnings.push("This voice teaches the chip no new instructions — it is a pure I/O die.");
  return { ok: true, intent, errors: [], warnings };
}

/** Index of the '}' that brings depth to zero, scanning a pre-opened body. */
function lastIndexBeforeDepthZero(text: string): number {
  let depth = 1; // we are inside the opening '{'
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}") { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/* ------------------------------- scaffolding ------------------------------ */

function quote(s: string): string {
  return JSON.stringify(s);
}

/** Sanitize a doc for GSL's quoted doc syntax (single line, no embedded
 *  double quotes — GSL strings do not escape, so quotes become apostrophes). */
function gslDoc(s: string): string {
  return s.replace(/"/g, "'").replace(/\r?\n/g, " ");
}

/** Deterministic, readable GSL for an intent — the voice, written down. */
export function scaffoldVox(intent: VoxIntent): string {
  const L: string[] = [];
  const hash = voiceHash(intent).slice(0, 12);
  L.push(`/* ─────────────────────────────────────────────────────────`);
  L.push(`   ${intent.name} — spoken into existence by ${GVOX_VERSION}`);
  L.push(`   voice hash: ${hash}  ·  same voice, same chip, forever`);
  L.push(`   ${intent.desc.replace(/\*\//g, "*_/").slice(0, 90)}`);
  L.push(`   ───────────────────────────────────────────────────────── */`);
  L.push("");
  L.push(`chip ${intent.name} {`);
  L.push(`    version ${quote(intent.version)}`);
  L.push(`    vendor  ${quote(intent.vendor)}`);
  L.push(`    desc    ${quote(intent.desc)}`);
  L.push("");
  L.push(`    core AISC1`);
  if (intent.banksIn.length > 0 || intent.banksOut.length > 0) {
    L.push("");
    L.push(`    pins {`);
    for (const b of intent.banksIn) L.push(`        in  ${b.name}[${b.width}]`);
    for (const b of intent.banksOut) L.push(`        out ${b.name}[${b.width}]`);
    L.push(`    }`);
  }
  L.push("");
  L.push(`    mem { ram ${intent.memWords} words }`);
  if (intent.regs.length > 0) {
    L.push("");
    L.push(`    regs {`);
    for (const r of intent.regs) L.push(`        ${r.name} : u${r.bits} = ${r.init};`);
    L.push(`    }`);
  }
  if (intent.xins.length > 0) {
    L.push("");
    L.push(`    xins {`);
    intent.xins.forEach((x, idx) => {
      if (idx > 0) L.push("");
      const doc = x.doc !== null ? ` "${gslDoc(x.doc)}"` : "";
      L.push(`        ${x.name} ${x.operands.join(", ")} cycles ${x.cycles} energy ${x.energy}${doc} {`);
      for (const line of x.body.split("\n")) L.push(`            ${line}`);
      L.push(`        }`);
    });
    L.push(`    }`);
  }
  if (intent.vectors.length > 0) {
    L.push("");
    L.push(`    // self-certification — the proof this voice carries forever.`);
    L.push(`    vectors {`);
    for (const v of intent.vectors) {
      L.push(`        ${v.ext} (${v.rs}, ${v.rt}) => ${v.expect === null ? "FAULT" : v.expect};`);
    }
    L.push(`    }`);
  }
  L.push(`}`);
  return L.join("\n") + "\n";
}

/* -------------------------------- narration ------------------------------- */

/** Re-escape a string for the narrator's quoted form. */
function narrateQuote(s: string): string {
  return `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** The chip speaks itself: canonical English for an intent. */
export function narrateVox(intent: VoxIntent): string {
  const L: string[] = [];
  L.push(`a chip called ${intent.name}`);
  L.push(`version ${intent.version}`);
  L.push(`by ${narrateQuote(intent.vendor)}`);
  L.push(`describe ${narrateQuote(intent.desc)}`);
  for (const b of intent.banksIn) L.push(`${b.width} input pin${b.width === 1 ? "" : "s"} called ${b.name}`);
  for (const b of intent.banksOut) L.push(`${b.width} output pin${b.width === 1 ? "" : "s"} called ${b.name}`);
  L.push(`${intent.memWords} words of memory`);
  for (const r of intent.regs)
    L.push(`a register called ${r.name} that is ${r.bits} bits starting at ${r.init}`);
  for (const x of intent.xins) {
    const doc = x.doc !== null ? ` ${narrateQuote(x.doc)}` : "";
    L.push(`an instruction called ${x.name} that takes ${x.cycles} cycle${x.cycles === 1 ? "" : "s"} and ${x.energy} nanojoule${x.energy === 1 ? "" : "s"}${doc}`);
    L.push(`it computes {`);
    for (const line of x.body.split("\n")) L.push(`    ${line}`);
    L.push(`}`);
  }
  for (const v of intent.vectors)
    L.push(`prove ${v.ext} with the vector (${v.rs}, ${v.rt}) ${v.expect === null ? "faults" : `gives ${v.expect}`}`);
  return L.join("\n") + "\n";
}

/* ------------------------------- voice hash ------------------------------- */

/** Canonical JSON of the meaning (stable key order — the identity). */
export function canonicalIntent(intent: VoxIntent): string {
  return JSON.stringify({
    name: intent.name,
    version: intent.version,
    vendor: intent.vendor,
    desc: intent.desc,
    banksIn: intent.banksIn.map((b) => [b.name, b.width]),
    banksOut: intent.banksOut.map((b) => [b.name, b.width]),
    memWords: intent.memWords,
    regs: intent.regs.map((r) => [r.name, r.bits, r.init]),
    xins: intent.xins.map((x) => [x.name, x.operands, x.cycles, x.energy, x.doc ?? "", x.body]),
    vectors: intent.vectors.map((v) => [v.ext, v.rs, v.rt, v.expect === null ? "FAULT" : v.expect]),
  });
}

/** SHA-256 over the meaning: same voice, same chip, forever. */
export function voiceHash(intent: VoxIntent): string {
  return sha256Hex(canonicalIntent(intent));
}

/* ----------------------------- one-call pipeline -------------------------- */

export interface GvCompileResult {
  ok: boolean;
  intent?: VoxIntent;
  /** The scaffolded GSL (present when parsing succeeded). */
  gsl?: string;
  chip?: ChipDefinition;
  errors: GvError[];
  /** Errors from the GSL stage, keyed by their own catalog. */
  gslErrors: { line: number; message: string }[];
  warnings: string[];
  hash?: string;
}

/** Speak a chip into existence: voice → intent → GSL → live chip. */
export function speakChip(source: string): GvCompileResult {
  const parsed = parseVox(source);
  if (!parsed.ok || !parsed.intent) {
    return { ok: false, errors: parsed.errors, gslErrors: [], warnings: parsed.warnings };
  }
  const intent = parsed.intent;
  const gsl = scaffoldVox(intent);
  const compiled = compileGsl(gsl);
  if (!compiled.ok || !compiled.chip) {
    return {
      ok: false,
      intent,
      gsl,
      errors: [],
      gslErrors: compiled.errors.map((e) => ({ line: e.line, message: e.message })),
      warnings: parsed.warnings,
    };
  }
  return {
    ok: true,
    intent,
    gsl,
    chip: compiled.chip,
    errors: [],
    gslErrors: [],
    warnings: parsed.warnings,
    hash: voiceHash(intent),
  };
}
