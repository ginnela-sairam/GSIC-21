/**
 * ============================================================================
 *  GSIC-21 · GSpec — the Requirements Contract Language (Language #11)
 * ============================================================================
 *  The requirements are the law.
 *
 *  GSpec is the industry language of the GSIC family: a requirements
 *  document that a professional team writes BEFORE the chip ships — and the
 *  GSIC gate then CHECKS, deterministically, against real silicon:
 *
 *      contract  →  parseGspec()  →  GsContract  (the law, nothing else)
 *                  →  runGate()    →  verdicts    (measured on the Machine)
 *
 *  Three frozen properties (all proven by scripts/test-gspec.ts):
 *
 *   1. THE CONTRACT IS THE LAW — canonicalGspec(x) is a normalized text of
 *      the same meaning, and parseGspec(canonicalGspec(x)) === x. The same
 *      contract text hashes to the same contractHash forever (SHA-256 over
 *      the canonical form).
 *   2. EVERY CLAIM IS MEASURED — each assertion evaluates against facts
 *      measured on the REAL Machine (cycles from CYCLE, energy from EREG,
 *      UART from the drained TX journal, pins/mem/xins from the die). An
 *      assertion that cannot be measured is an ERROR, never a pass.
 *   3. THE GATE NEVER LIES — same contract + same evidence = same verdicts,
 *      same gateHash, forever. In CI the gate exits nonzero on the first
 *      violated requirement: red is red on every machine on Earth.
 *
 *  A contract:
 *
 *      # comments start with # or //
 *      gspec SENSOR-HUB/1.0
 *      by "ACME Robotics"
 *      program "sensor-hub"
 *      chip WEATHER-1
 *
 *      world {
 *          feed "hello"
 *          pin 3 on
 *      }
 *
 *      require LATENCY "the hub must answer within 240 cycles"
 *          cycles <= 240
 *      end
 *
 *      require POWER "and stay cool doing it"
 *          energy <= 500 nJ
 *      end
 *
 *  Assertion forms (one per line, inside a require block):
 *      cycles  <= 240            energy  <= 500 nJ        exit  == 0
 *      state   == halted         state   != fault
 *      pins in >= 4              pins out >= 2            mem >= 1024 words
 *      uart emits "OK"           uart empty
 *      xins AVG exists           xins AVG cycles <= 4     xins AVG energy <= 8 nJ
 *      reg R1 == 1975
 *
 *  Errors (frozen catalog GSC-E01..GSC-E16) — see GSC_ERRORS below.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { assemble } from "./assembler";
import { Machine } from "./simulator";
import type { ChipDefinition } from "./isa-spec";

export const GSPEC_VERSION = "GSpec 1.0";
export const GSPEC_TOOL = "GSIC-21 INDUSTRY 1.0";
export const GSC_FORMAT = "GSC-1";
export const GSC_HASH_DOMAIN = "GSIC-GSPEC-V1";

/* ------------------------------ error catalog ----------------------------- */

export const GSC_ERRORS: Record<string, string> = {
  "GSC-E01": "A contract must open by naming itself: 'gspec NAME/MAJOR.MINOR'.",
  "GSC-E02": "Contract names are UPPER-CASE letters/digits/dashes (2-24 chars) and versions are MAJOR.MINOR (0..999 each).",
  "GSC-E03": "Duplicate clause — the contract already has one of these.",
  "GSC-E04": "Unrecognized line — GSpec could not turn this into law.",
  "GSC-E05": "A requirement must be: require ID \"why it matters\" — UPPER-CASE id, 2-16 chars.",
  "GSC-E06": "Unreadable assertion — see the thirteen assertion forms in the GSpec spec.",
  "GSC-E07": "A number in an assertion must fit 0..2147483647 (and registers/pins have their own ranges).",
  "GSC-E08": "Strings (intent, program, vendor, uart) must be double-quoted.",
  "GSC-E09": "A require block must be closed by 'end'.",
  "GSC-E10": "An empty requirement proves nothing — add at least one assertion.",
  "GSC-E11": "Comparison operators are exactly: ==  !=  <=  >=  <  >",
  "GSC-E12": "The target chip does not bind an extension by that name.",
  "GSC-E13": "Too much law — limits: 32 requires, 64 assertions each, 16 world pins, one feed.",
  "GSC-E14": "'end' or '}' without an open block.",
  "GSC-E15": "Duplicate requirement id — each require id must be unique in the contract.",
  "GSC-E16": "Evidence not found — the named program or chip cannot be resolved for this gate run.",
};

export interface GsError {
  code: keyof typeof GSC_ERRORS;
  message: string;
  line: number;
}

export const GSC_LIMITS = {
  nameMax: 24,
  verSegMax: 999,
  idMax: 16,
  maxRequires: 32,
  maxAssertions: 64,
  maxWorldPins: 16,
  maxInstr: 2_000_000,
  numberMax: 2_147_483_647,
} as const;

/* --------------------------------- the AST -------------------------------- */

export type GsCmp = "==" | "!=" | "<=" | ">=" | "<" | ">";

export type GsAssertionKind =
  | "cycles"
  | "energy"
  | "exit"
  | "state"
  | "pinsIn"
  | "pinsOut"
  | "mem"
  | "uartEmits"
  | "uartEmpty"
  | "xinsExists"
  | "xinsCycles"
  | "xinsEnergy"
  | "reg";

export interface GsAssertion {
  kind: GsAssertionKind;
  op: GsCmp | null;
  /** Numeric bound, state name, or emitted text — by kind. */
  value: number | string;
  /** Register index (reg) or extension name (xins*). */
  reg?: number;
  xins?: string;
  text: string;
  line: number;
}

export interface GsRequire {
  id: string;
  intent: string;
  assertions: GsAssertion[];
  line: number;
}

export interface GsWorld {
  feed: string | null;
  pins: { index: number; on: boolean }[];
}

export interface GsContract {
  name: string;
  major: number;
  minor: number;
  vendor: string;
  program: string;
  /** Chip id for the evidence; null means "the reference chip" (pragati). */
  chip: string | null;
  world: GsWorld;
  requires: GsRequire[];
}

export const GS_DEFAULTS = {
  vendor: "unspecified",
  program: "main",
  chip: null,
} as const;

/* ------------------------------- the parser ------------------------------- */

/** Strip a comment (# or //) — quote-aware so '#' inside strings survives. */
function stripComment(src: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (c === '"') { inStr = !inStr; out += c; continue; }
    if (!inStr && c === "#") break;
    if (!inStr && c === "/" && src[i + 1] === "/") break;
    out += c;
  }
  return out;
}

const NAME_RE = /^[A-Z0-9][A-Z0-9-]{1,23}$/;
const ID_RE = /^[A-Z][A-Z0-9_]{1,15}$/;
const XINS_RE = /^[A-Z][A-Z0-9_]{0,15}$/;
const OPS: GsCmp[] = ["==", "!=", "<=", ">=", "<", ">"];

function numInRange(n: number, lo: number, hi: number): boolean {
  return Number.isInteger(n) && n >= lo && n <= hi;
}

/**
 * Parse GSpec source into a contract. Deterministic and total: every input
 * either yields a contract or a frozen-catalog error — never a crash.
 */
export function parseGspec(source: string): {
  ok: boolean;
  contract?: GsContract;
  errors: GsError[];
  warnings: string[];
} {
  const errors: GsError[] = [];
  const warnings: string[] = [];
  const lines = source.split("\n");

  const err = (code: keyof typeof GSC_ERRORS, line: number, detail?: string) => {
    errors.push({ code, message: GSC_ERRORS[code] + (detail ? ` (${detail})` : ""), line });
  };

  type Block = null | { type: "require"; req: GsRequire } | { type: "world" };
  let block: Block = null;

  let name = "";
  let major = -1;
  let minor = -1;
  let vendor: string | null = null;
  let program: string | null = null;
  let chip: string | null = null;
  const world: GsWorld = { feed: null, pins: [] };
  const requires: GsRequire[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = stripComment(lines[i]).trim();
    if (raw.length === 0) continue;

    /* ---- inside a require block: assertions only ---- */
    if (block?.type === "require") {
      if (raw === "end") {
        if (block.req.assertions.length === 0) err("GSC-E10", block.req.line, `require ${block.req.id}`);
        block = null;
        continue;
      }
      const a = parseAssertion(raw, lineNo, err);
      if (a) {
        if (block.req.assertions.length >= GSC_LIMITS.maxAssertions) {
          err("GSC-E13", lineNo, "64 assertions per require");
        } else {
          block.req.assertions.push(a);
        }
      }
      continue;
    }

    /* ---- inside a world block ---- */
    if (block?.type === "world") {
      if (raw === "}") { block = null; continue; }
      const feed = raw.match(/^feed\s+"(.*)"$/);
      if (feed) {
        if (world.feed !== null) err("GSC-E03", lineNo, "feed");
        else world.feed = feed[1];
        continue;
      }
      const pin = raw.match(/^pin\s+(\d+)\s+(on|off)$/);
      if (pin) {
        const idx = parseInt(pin[1], 10);
        if (!numInRange(idx, 0, 31)) err("GSC-E07", lineNo, "pin 0..31");
        else if (world.pins.length >= GSC_LIMITS.maxWorldPins) err("GSC-E13", lineNo, "16 world pins");
        else world.pins.push({ index: idx, on: pin[2] === "on" });
        continue;
      }
      err("GSC-E04", lineNo);
      continue;
    }

    /* ---- top level ---- */
    if (raw === "end" || raw === "}") { err("GSC-E14", lineNo); continue; }

    if (raw.startsWith("gspec ")) {
      if (name !== "") { err("GSC-E03", lineNo, "gspec"); continue; }
      const m = raw.slice(6).trim().match(/^([A-Za-z0-9-]+)\/(\d+)\.(\d+)$/);
      if (!m) { err("GSC-E01", lineNo); continue; }
      if (!NAME_RE.test(m[1]) || !numInRange(parseInt(m[2], 10), 0, 999) || !numInRange(parseInt(m[3], 10), 0, 999)) {
        err("GSC-E02", lineNo, m[1]);
        continue;
      }
      name = m[1];
      major = parseInt(m[2], 10);
      minor = parseInt(m[3], 10);
      continue;
    }

    if (raw.startsWith("by ")) {
      if (vendor !== null) { err("GSC-E03", lineNo, "by"); continue; }
      const m = raw.slice(3).trim().match(/^"(.*)"$/);
      if (!m) { err("GSC-E08", lineNo, "by"); continue; }
      vendor = m[1];
      continue;
    }

    if (raw.startsWith("program ")) {
      if (program !== null) { err("GSC-E03", lineNo, "program"); continue; }
      const m = raw.slice(8).trim().match(/^"(.*)"$/);
      if (!m) { err("GSC-E08", lineNo, "program"); continue; }
      program = m[1];
      continue;
    }

    if (raw.startsWith("chip ")) {
      if (chip !== null) { err("GSC-E03", lineNo, "chip"); continue; }
      const c = raw.slice(5).trim();
      if (!NAME_RE.test(c) && !/^[a-z0-9-]+$/.test(c)) { err("GSC-E02", lineNo, c); continue; }
      chip = c;
      continue;
    }

    if (raw === "world {") {
      if (world.feed !== null || world.pins.length > 0) { err("GSC-E03", lineNo, "world"); continue; }
      block = { type: "world" };
      continue;
    }

    if (raw.startsWith("require ")) {
      const m = raw.slice(8).trim().match(/^([A-Za-z0-9_]+)\s+"(.*)"$/);
      if (!m || !ID_RE.test(m[1])) { err("GSC-E05", lineNo); continue; }
      if (seenIds.has(m[1])) { err("GSC-E15", lineNo, m[1]); continue; }
      if (requires.length >= GSC_LIMITS.maxRequires) { err("GSC-E13", lineNo, "32 requires"); continue; }
      seenIds.add(m[1]);
      const req: GsRequire = { id: m[1], intent: m[2], assertions: [], line: lineNo };
      requires.push(req);
      block = { type: "require", req };
      continue;
    }

    err("GSC-E04", lineNo);
  }

  if (block?.type === "require") err("GSC-E09", block.req.line, `require ${block.req.id}`);
  if (block?.type === "world") err("GSC-E09", 1, "world");

  if (name === "") err("GSC-E01", 1);
  if (program === null) {
    program = GS_DEFAULTS.program;
    warnings.push(`No program named — defaulting to "${GS_DEFAULTS.program}" (the gate will fail to resolve it unless one exists).`);
  }

  if (errors.length > 0) return { ok: false, errors, warnings };

  const contract: GsContract = {
    name,
    major,
    minor,
    vendor: vendor ?? GS_DEFAULTS.vendor,
    program,
    chip,
    world,
    requires,
  };
  return { ok: true, contract, errors: [], warnings };
}

/* ---------------------------- assertion parsing --------------------------- */

const cmpOf = (tok: string): GsCmp | null => (OPS.includes(tok as GsCmp) ? (tok as GsCmp) : null);

function parseAssertion(
  raw: string,
  line: number,
  err: (code: keyof typeof GSC_ERRORS, line: number, detail?: string) => void,
): GsAssertion | null {
  const mk = (a: Partial<GsAssertion> & { kind: GsAssertionKind; text: string }): GsAssertion =>
    ({ op: null, value: 0, ...a, line }) as GsAssertion;

  let m: RegExpMatchArray | null;

  if ((m = raw.match(/^cycles\s*(==|!=|<=|>=|<|>)\s*(\d+)$/))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, GSC_LIMITS.numberMax)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "cycles", op, value: v, text: `cycles ${op} ${v}` });
  }

  if ((m = raw.match(/^energy\s*(==|!=|<=|>=|<|>)\s*(\d+)(\s*nJ)?$/i))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, GSC_LIMITS.numberMax)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "energy", op, value: v, text: `energy ${op} ${v} nJ` });
  }

  if ((m = raw.match(/^exit\s*(==|!=)\s*(\d+)$/))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, 65535)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "exit", op, value: v, text: `exit ${op} ${v}` });
  }

  if ((m = raw.match(/^state\s*(==|!=)\s*(halted|fault|breakpoint|running)$/))) {
    const op = cmpOf(m[1])!;
    return mk({ kind: "state", op, value: m[2], text: `state ${op} ${m[2]}` });
  }

  if ((m = raw.match(/^pins\s+in\s*(==|!=|<=|>=|<|>)\s*(\d+)$/))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, 32)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "pinsIn", op, value: v, text: `pins in ${op} ${v}` });
  }

  if ((m = raw.match(/^pins\s+out\s*(==|!=|<=|>=|<|>)\s*(\d+)$/))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, 32)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "pinsOut", op, value: v, text: `pins out ${op} ${v}` });
  }

  if ((m = raw.match(/^mem\s*(==|!=|<=|>=|<|>)\s*(\d+)(\s+words)?$/))) {
    const op = cmpOf(m[1])!;
    const v = parseInt(m[2], 10);
    if (!numInRange(v, 0, 65535)) { err("GSC-E07", line, m[2]); return null; }
    return mk({ kind: "mem", op, value: v, text: `mem ${op} ${v} words` });
  }

  if ((m = raw.match(/^uart\s+emits\s+"(.+)"$/))) {
    return mk({ kind: "uartEmits", value: m[1], text: `uart emits "${m[1]}"` });
  }

  if (/^uart\s+empty$/.test(raw)) {
    return mk({ kind: "uartEmpty", text: "uart empty" });
  }

  if ((m = raw.match(/^xins\s+([A-Za-z0-9_]+)\s+exists$/))) {
    if (!XINS_RE.test(m[1])) { err("GSC-E06", line, raw); return null; }
    return mk({ kind: "xinsExists", xins: m[1], text: `xins ${m[1]} exists` });
  }

  if ((m = raw.match(/^xins\s+([A-Za-z0-9_]+)\s+cycles\s*(==|!=|<=|>=|<|>)\s*(\d+)$/))) {
    const op = cmpOf(m[2])!;
    const v = parseInt(m[3], 10);
    if (!XINS_RE.test(m[1]) || !numInRange(v, 0, 65535)) { err("GSC-E07", line, raw); return null; }
    return mk({ kind: "xinsCycles", op, value: v, xins: m[1], text: `xins ${m[1]} cycles ${op} ${v}` });
  }

  if ((m = raw.match(/^xins\s+([A-Za-z0-9_]+)\s+energy\s*(==|!=|<=|>=|<|>)\s*(\d+)(\s*nJ)?$/i))) {
    const op = cmpOf(m[2])!;
    const v = parseInt(m[3], 10);
    if (!XINS_RE.test(m[1]) || !numInRange(v, 0, 65535)) { err("GSC-E07", line, raw); return null; }
    return mk({ kind: "xinsEnergy", op, value: v, xins: m[1], text: `xins ${m[1]} energy ${op} ${v} nJ` });
  }

  if ((m = raw.match(/^reg\s+R(\d+)\s*(==|!=|<=|>=|<|>)\s*(-?\d+)$/))) {
    const op = cmpOf(m[2])!;
    const r = parseInt(m[1], 10);
    const v = parseInt(m[3], 10);
    if (!numInRange(r, 0, 15)) { err("GSC-E07", line, `R${r}`); return null; }
    if (!numInRange(v, -2147483648, 2147483647)) { err("GSC-E07", line, m[3]); return null; }
    return mk({ kind: "reg", op, value: v, reg: r, text: `reg R${r} ${op} ${v}` });
  }

  /* distinguish a few near-miss shapes for crisper diagnostics */
  if (/^(cycles|energy|exit|state|mem|uart|pins|xins|reg)\b/.test(raw)) {
    if (raw.includes("=") && !OPS.some((o) => raw.includes(o))) err("GSC-E11", line, raw);
    else if (/uart\s+emits/.test(raw) || /"(?:.*)"/.test(raw) === false) err("GSC-E06", line, raw);
    else err("GSC-E06", line, raw);
  } else {
    err("GSC-E06", line, raw);
  }
  return null;
}

/* ------------------------- canonical form + hashing ------------------------ */

/** The canonical text of one assertion — DERIVED from the fields, never
 *  trusted from storage: a tampered value changes the canonical text and
 *  therefore the contractHash. */
export function assertionTextOf(a: GsAssertion): string {
  switch (a.kind) {
    case "cycles": return `cycles ${a.op} ${a.value}`;
    case "energy": return `energy ${a.op} ${a.value} nJ`;
    case "exit": return `exit ${a.op} ${a.value}`;
    case "state": return `state ${a.op} ${a.value}`;
    case "pinsIn": return `pins in ${a.op} ${a.value}`;
    case "pinsOut": return `pins out ${a.op} ${a.value}`;
    case "mem": return `mem ${a.op} ${a.value} words`;
    case "uartEmits": return `uart emits "${a.value}"`;
    case "uartEmpty": return "uart empty";
    case "xinsExists": return `xins ${a.xins} exists`;
    case "xinsCycles": return `xins ${a.xins} cycles ${a.op} ${a.value}`;
    case "xinsEnergy": return `xins ${a.xins} energy ${a.op} ${a.value} nJ`;
    case "reg": return `reg R${a.reg} ${a.op} ${a.value}`;
  }
}

/**
 * THE CONTRACT IS THE LAW: canonicalGspec emits the normalized text of the
 * same meaning; parseGspec(canonicalGspec(x)) === x (proven by the battery).
 */
export function canonicalGspec(c: GsContract): string {
  const out: string[] = [];
  out.push(`gspec ${c.name}/${c.major}.${c.minor}`);
  out.push(`by "${c.vendor}"`);
  out.push(`program "${c.program}"`);
  if (c.chip !== null) out.push(`chip ${c.chip}`);
  if (c.world.feed !== null || c.world.pins.length > 0) {
    out.push("world {");
    if (c.world.feed !== null) out.push(`    feed "${c.world.feed}"`);
    for (const p of c.world.pins) out.push(`    pin ${p.index} ${p.on ? "on" : "off"}`);
    out.push("}");
  }
  for (const r of c.requires) {
    out.push("");
    out.push(`require ${r.id} "${r.intent}"`);
    for (const a of r.assertions) out.push(`    ${assertionTextOf(a)}`);
    out.push("end");
  }
  return out.join("\n") + "\n";
}

/** SHA-256 over the canonical meaning — same contract, same hash, forever. */
export function contractHash(c: GsContract): string {
  return sha256Hex(GSC_HASH_DOMAIN + "\n" + canonicalGspec(c));
}

/**
 * Meaning equality: two contracts are the same law when their canonical
 * forms match. Source line numbers are provenance, never meaning —
 * parseGspec(canonicalGspec(x)) is the same CONTRACT as x (line fields
 * aside, which canonicalization deliberately does not carry).
 */
export function sameContract(a: GsContract, b: GsContract): boolean {
  return canonicalGspec(a) === canonicalGspec(b);
}

export function contractIdOf(c: GsContract): string {
  return `${c.name}/${c.major}.${c.minor}@${contractHash(c).slice(0, 8)}`;
}

/* ------------------------------ GSC-1 packs ------------------------------- */

export interface GscPack {
  gsc: { format: string; tool: string; version: string };
  contract: GsContract;
  integrity: { algorithm: string; contractHash: string };
}

/** Serialize a contract as a self-verifying GSC-1 JSON file. */
export function serializeContract(c: GsContract): string {
  const pack: GscPack = {
    gsc: { format: GSC_FORMAT, tool: GSPEC_TOOL, version: GSPEC_VERSION },
    contract: c,
    integrity: { algorithm: "gsic-sha256-v1", contractHash: contractHash(c) },
  };
  return JSON.stringify(pack, null, 2);
}

/** Parse + verify a GSC-1 pack: the hash must match the canonical meaning. */
export function parseContractPack(text: string): { ok: boolean; contract?: GsContract; error?: string } {
  let pack: GscPack;
  try {
    pack = JSON.parse(text) as GscPack;
  } catch (e) {
    return { ok: false, error: `not JSON: ${String(e)}` };
  }
  if (!pack || pack.gsc?.format !== GSC_FORMAT || !pack.contract || !pack.integrity?.contractHash) {
    return { ok: false, error: "not a GSC-1 pack (missing gsc.format / contract / integrity)" };
  }
  // The embedded contract must itself be a legal contract.
  const round = parseGspec(canonicalOfParsed(pack.contract));
  if (!round.ok || !round.contract) {
    return { ok: false, error: `embedded contract does not round-trip: ${round.errors[0]?.message ?? "?"}` };
  }
  const h = contractHash(round.contract);
  if (h !== pack.integrity.contractHash) {
    return { ok: false, error: `contractHash mismatch: pack says ${pack.integrity.contractHash.slice(0, 12)}…, meaning hashes ${h.slice(0, 12)}…` };
  }
  return { ok: true, contract: round.contract };
}

/** Canonicalize an already-parsed contract coming from JSON (field order, strings). */
function canonicalOfParsed(c: GsContract): string {
  const rebuilt: GsContract = {
    name: String(c.name),
    major: Number(c.major),
    minor: Number(c.minor),
    vendor: String(c.vendor ?? GS_DEFAULTS.vendor),
    program: String(c.program ?? GS_DEFAULTS.program),
    chip: c.chip === null || c.chip === undefined ? null : String(c.chip),
    world: {
      feed: c.world?.feed ?? null,
      pins: (c.world?.pins ?? []).map((p) => ({ index: Number(p.index), on: Boolean(p.on) })),
    },
    requires: (c.requires ?? []).map((r) => ({
      id: String(r.id),
      intent: String(r.intent),
      line: Number(r.line ?? 0),
      assertions: (r.assertions ?? []).map((a) => ({
        kind: a.kind,
        op: a.op ?? null,
        value: a.value,
        reg: a.reg,
        xins: a.xins,
        text: assertionTextOf({
          kind: a.kind,
          op: a.op ?? null,
          value: a.value,
          reg: a.reg,
          xins: a.xins,
          text: String(a.text ?? ""),
          line: 0,
        } as GsAssertion),
        line: Number(a.line ?? 0),
      })) as GsAssertion[],
    })),
  };
  return canonicalGspec(rebuilt);
}

/* --------------------------------- the gate -------------------------------- */

/** The evidence a contract is checked against. */
export interface GsEvidence {
  chip: ChipDefinition;
  /** GASM source, assembled against the evidence chip. */
  asmSource: string;
}

/** Every fact the gate can measure — all from one deterministic run. */
export interface GsMeasured {
  /** The evidence chip's own name (for honest reports). */
  chipName: string;
  cycles: number;
  energy: number;
  exit: number | null;
  state: string;
  pinsIn: number;
  pinsOut: number;
  memWords: number;
  uartText: string;
  regs: number[];
  instrRetired: number;
  fault: string | null;
  /** Extension table of the evidence chip: name -> declared (cycles, nJ). */
  xins: { name: string; cycles: number; energy: number }[];
  /** True when the instruction cap was hit while still running. */
  capped: boolean;
}

export interface GsAssertionVerdict {
  text: string;
  pass: boolean;
  required: string;
  measured: string;
  note?: string;
}

export interface GsRequireVerdict {
  id: string;
  intent: string;
  pass: boolean;
  assertions: GsAssertionVerdict[];
}

export interface GsGateResult {
  ok: boolean;
  /** false when the gate could not run at all (bad program, missing evidence). */
  runnable: boolean;
  error?: { code: string; message: string };
  measured?: GsMeasured;
  verdicts: GsRequireVerdict[];
  allPass: boolean;
  contractHash: string;
  gateHash: string;
}

/** Measure the evidence on the real Machine — one run, all facts. */
export function measureEvidence(
  evidence: GsEvidence,
  world: GsWorld,
  maxInstr = GSC_LIMITS.maxInstr,
): { ok: boolean; measured?: GsMeasured; error?: { code: string; message: string } } {
  const asm = assemble(evidence.asmSource, evidence.chip.extNames);
  if (!asm.ok) {
    return {
      ok: false,
      error: {
        code: "GSC-E16",
        message: `Evidence program does not assemble: ${asm.errors[0]?.message ?? "?"} (line ${asm.errors[0]?.line ?? "?"})`,
      },
    };
  }
  const m = new Machine(evidence.chip);
  m.load(asm.image, asm.entryAddr);
  if (world.feed !== null) m.feedRx(world.feed);
  for (const p of world.pins) m.setPin(p.index, p.on);
  const summary = m.runBatch(maxInstr);
  const snap = m.snapshot();
  const capped = summary.state === "running";
  const xinsList: GsMeasured["xins"] = [];
  evidence.chip.extensions.forEach((ext) => {
    xinsList.push({ name: ext.name, cycles: ext.cycles, energy: ext.nanoJoules });
  });
  xinsList.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  return {
    ok: true,
    measured: {
      chipName: evidence.chip.name,
      cycles: snap.cycle,
      energy: Math.round(snap.ereg * 100) / 100,
      exit: snap.exitCode,
      state: snap.state,
      pinsIn: evidence.chip.pinsInCount,
      pinsOut: evidence.chip.pinsOutCount,
      memWords: evidence.chip.memWords,
      uartText: String.fromCharCode(...m.drainTx()),
      regs: snap.regs,
      instrRetired: snap.instrRetired,
      fault: snap.fault,
      xins: xinsList,
      capped,
    },
  };
}

function cmp(op: GsCmp, a: number, b: number): boolean {
  switch (op) {
    case "==": return a === b;
    case "!=": return a !== b;
    case "<=": return a <= b;
    case ">=": return a >= b;
    case "<": return a < b;
    case ">": return a > b;
  }
}

/** Evaluate every assertion of a contract against measured facts. */
export function evaluateContract(c: GsContract, f: GsMeasured): GsRequireVerdict[] {
  return c.requires.map((r) => {
    const assertions = r.assertions.map((a): GsAssertionVerdict => {
      const v = judgeAssertion(a, f);
      return v;
    });
    return {
      id: r.id,
      intent: r.intent,
      pass: assertions.every((v) => v.pass),
      assertions,
    };
  });
}

function judgeAssertion(a: GsAssertion, f: GsMeasured): GsAssertionVerdict {
  const fail = (measured: string, note?: string): GsAssertionVerdict => ({
    text: a.text, pass: false, required: requiredOf(a), measured, note,
  });
  const ok = (measured: string): GsAssertionVerdict => ({ text: a.text, pass: true, required: requiredOf(a), measured });

  switch (a.kind) {
    case "cycles": {
      const note = f.capped ? `instruction cap hit (${GSC_LIMITS.maxInstr}) while still running — the measured cycles are a lower bound` : undefined;
      return cmp(a.op!, f.cycles, a.value as number) ? ok(String(f.cycles)) : fail(String(f.cycles), note);
    }
    case "energy": {
      const note = f.capped ? "instruction cap hit — the measured energy is a lower bound" : undefined;
      return cmp(a.op!, f.energy, a.value as number) ? ok(`${f.energy} nJ`) : fail(`${f.energy} nJ`, note);
    }
    case "exit": {
      const m = f.exit === null ? `no exit code (${f.state})` : String(f.exit);
      return cmp(a.op!, f.exit === null ? -1 : f.exit, a.value as number) && f.exit !== null ? ok(m) : fail(m);
    }
    case "state": {
      const actual = f.capped ? "running" : f.state;
      return cmp(a.op!, actual === a.value ? 1 : 0, 1) ? ok(actual) : fail(actual);
    }
    case "pinsIn":
      return cmp(a.op!, f.pinsIn, a.value as number) ? ok(String(f.pinsIn)) : fail(String(f.pinsIn));
    case "pinsOut":
      return cmp(a.op!, f.pinsOut, a.value as number) ? ok(String(f.pinsOut)) : fail(String(f.pinsOut));
    case "mem":
      return cmp(a.op!, f.memWords, a.value as number) ? ok(`${f.memWords} words`) : fail(`${f.memWords} words`);
    case "uartEmits": {
      const want = String(a.value);
      return f.uartText.includes(want) ? ok(JSON.stringify(f.uartText)) : fail(JSON.stringify(f.uartText));
    }
    case "uartEmpty":
      return f.uartText.length === 0 ? ok("0 bytes") : fail(`${f.uartText.length} bytes: ${JSON.stringify(f.uartText.slice(0, 40))}`);
    case "xinsExists": {
      const hit = f.xins.find((x) => x.name === a.xins);
      return hit ? ok(hit.name) : fail(f.xins.map((x) => x.name).join(", ") || "none");
    }
    case "xinsCycles":
    case "xinsEnergy": {
      const hit = f.xins.find((x) => x.name === a.xins);
      if (!hit) return fail(f.xins.map((x) => x.name).join(", ") || "none", "extension not bound by the evidence chip");
      const actual = a.kind === "xinsCycles" ? hit.cycles : hit.energy;
      return cmp(a.op!, actual, a.value as number)
        ? ok(a.kind === "xinsCycles" ? `${actual} cycles` : `${actual} nJ`)
        : fail(a.kind === "xinsCycles" ? `${actual} cycles` : `${actual} nJ`);
    }
    case "reg": {
      const actual = f.regs[a.reg!] ?? 0;
      return cmp(a.op!, actual, a.value as number) ? ok(`R${a.reg} = ${actual}`) : fail(`R${a.reg} = ${actual}`);
    }
  }
}

function requiredOf(a: GsAssertion): string {
  return a.text;
}

/** Canonical JSON of the verdicts (for gateHash). */
function verdictsCanonical(verdicts: GsRequireVerdict[], f: GsMeasured): string {
  const core = { cycles: f.cycles, energy: f.energy, exit: f.exit, state: f.state, uart: f.uartText, retired: f.instrRetired };
  return JSON.stringify({ core, verdicts: verdicts.map((v) => ({ id: v.id, pass: v.pass, a: v.assertions.map((x) => [x.text, x.pass]) })) });
}

/**
 * THE GATE: contract + evidence → verdicts. Deterministic forever:
 * same contract, same evidence, same verdicts, same gateHash.
 */
export function runGate(c: GsContract, evidence: GsEvidence): GsGateResult {
  const h = contractHash(c);
  const measured = measureEvidence(evidence, c.world);
  if (!measured.ok || !measured.measured) {
    return {
      ok: false,
      runnable: false,
      error: measured.error,
      verdicts: [],
      allPass: false,
      contractHash: h,
      gateHash: sha256Hex(`${GSC_HASH_DOMAIN}/gate\n${h}\nUNRUNNABLE\n${measured.error?.message ?? ""}`),
    };
  }
  const f = measured.measured;
  const verdicts = evaluateContract(c, f);
  const allPass = verdicts.every((v) => v.pass);
  return {
    ok: true,
    runnable: true,
    measured: f,
    verdicts,
    allPass,
    contractHash: h,
    gateHash: sha256Hex(`${GSC_HASH_DOMAIN}/gate\n${h}\n${verdictsCanonical(verdicts, f)}`),
  };
}

/* ------------------------------ CI rendering ------------------------------- */

/** Human/CI report of a gate run — the text a build log shows. */
export function renderGateReport(c: GsContract, r: GsGateResult): string {
  const lines: string[] = [];
  lines.push(`GSpec gate · ${c.name}/${c.major}.${c.minor}`);
  lines.push(`  contract ${contractIdOf(c)}`);
  lines.push(`  evidence: program "${c.program}" on chip ${r.measured ? r.measured.chipName : c.chip ?? "pragati"}`);
  if (!r.runnable) {
    lines.push(`  ✗ GATE UNRUNNABLE — ${r.error?.code}: ${r.error?.message}`);
    lines.push("");
    lines.push("RESULT: FAIL (no verdicts — fix the evidence)");
    return lines.join("\n");
  }
  const f = r.measured!;
  lines.push(`  measured: ${f.cycles} cycles · ${f.energy} nJ · state ${f.state}${f.exit !== null ? ` · exit ${f.exit}` : ""} · ${f.instrRetired} instr · uart ${JSON.stringify(f.uartText.slice(0, 60))}${f.uartText.length > 60 ? "…" : ""}`);
  lines.push("");
  for (const v of r.verdicts) {
    lines.push(`${v.pass ? "✓" : "✗"} require ${v.id} — "${v.intent}"`);
    for (const a of v.assertions) {
      lines.push(`    ${a.pass ? "✓" : "✗"} ${a.text}   (measured: ${a.measured})${a.note ? ` — ${a.note}` : ""}`);
    }
  }
  lines.push("");
  lines.push(`RESULT: ${r.allPass ? "PASS" : "FAIL"} · gateHash ${r.gateHash.slice(0, 16)}…`);
  return lines.join("\n");
}
