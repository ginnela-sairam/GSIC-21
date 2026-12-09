/**
 * ============================================================================
 *  GSIC-21 · GSec — Language #8: Security Policy for Chips & Artifacts
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  ITERATION 11 "SHIELD". Three years of silicon history say the same thing:
 *  the moment chips travel, someone will send you a chip that lies about
 *  what it is and what it touches. GSec answers with a policy language —
 *  law written in text, enforced by the machine:
 *
 *      policy "sensor node · locked down"
 *      subject gasm
 *        XINS SYNC, R1, R0, R0
 *        HALT 0
 *      end
 *      chip "GAGAN-C1"
 *
 *      identity "foundry-alpha" seed "…"
 *      sign chip
 *      require signature
 *
 *      pin out 0..5 allow
 *      pin in 0..3 allow
 *      uart deny
 *
 *      sandbox xins
 *      xins allow SYNC, PKTIN, ACTOUT
 *      xins mem deny
 *
 *  THE THREE PILLARS:
 *
 *  1. SIGNED ARTIFACTS. A GSec identity is a real Ed25519 keypair (RFC 8032,
 *     dependency-free, in ed25519.ts) derived deterministically from seed
 *     material. `sign chip` signs the canonical chip manifest; `require
 *     signature` refuses to execute until a signature verifies. Tamper with
 *     one byte of the chip — the signature dies, the run refuses.
 *
 *  2. CAPABILITY-SCOPED PINS. The die starts DARK: no input pin, no output
 *     pin, no UART, nothing. The policy grants exactly what the program
 *     needs — `pin out 0 allow` and nothing more. Every PINW/PINR/PINWB/
 *     PINRB/TXP/RXP is checked before it executes; violations fault (or
 *     safe-halt) with a full audit trail.
 *
 *  3. SANDBOXED XINS. The living instruction set behind bars. `sandbox xins`
 *     means NO extension runs unless allowed; every allowed extension's GSL
 *     body is statically analyzed (real AST reachability, not probing) for
 *     the surfaces it touches — memory, pins, UART — and denied surfaces
 *     are a policy error BEFORE a single cycle runs. Declared budgets cap
 *     cycles and energy per op.
 *
 *  THE AUDIT NEVER LIES. Every decision — grants, signatures, violations,
 *  verdicts — lands in a deterministic, ordered audit log. Same policy +
 *  same subject = the same audit, forever. Determinism is sacred.
 *
 *  Diagnostics carry line numbers (GS-E01..GS-E21, frozen catalog).
 * ============================================================================
 */

import { BY_OPCODE, pragatiG1, type ChipDefinition, type ExtensionDef } from "./isa-spec";
import { Machine } from "./simulator";
import { loadSubject, type SubjectDecl, type LoadedSubject } from "./gtest";
import { compileGsl } from "./gsl";
import type { Expr, Stmt } from "./gsl-ast";
import { canonicalJson } from "./fabric";
import { sha256Hex } from "./sha256";
import { assemble, type AsmResult } from "./assembler";
import { CHIP_ENTRIES } from "./chips";
import {
  ed25519Keygen,
  ed25519Sign,
  ed25519Verify,
  bytesToHex,
  hexToBytes,
  type Ed25519KeyPair,
} from "./ed25519";

/* ========================================================================== *
 *  Diagnostics — the frozen GSec catalog
 * ========================================================================== */

export interface GsError {
  line: number;
  code: string;
  message: string;
}

export const GS_ERRORS: Record<string, string> = {
  "GS-E01": "unrecognized token",
  "GS-E02": "unterminated string literal",
  "GS-E03": "malformed number",
  "GS-E04": "a string literal is required here",
  "GS-E05": "unknown statement",
  "GS-E06": "duplicate statement",
  "GS-E07": "missing 'end' for this block",
  "GS-E08": "'allow' or 'deny' expected",
  "GS-E09": "index out of range for this chip",
  "GS-E10": "unknown extension name",
  "GS-E11": "no subject defined",
  "GS-E12": "the subject failed to assemble or compile",
  "GS-E13": "the policy name is required",
  "GS-E14": "inverted range (from > to)",
  "GS-E15": "sandbox conflict: the extension touches a denied surface",
  "GS-E16": "unknown pin bank",
  "GS-E17": "malformed signature (128 hex characters expected)",
  "GS-E18": "'in', 'out' or 'bank' expected",
  "GS-E19": "the identity seed material is required",
  "GS-E20": "the violation action must be 'fault' or 'halt'",
  "GS-E21": "value out of range",
};

/* ========================================================================== *
 *  AST
 * ========================================================================== */

export interface PinRule {
  line: number;
  order: number;
  dir: "in" | "out";
  from: number;
  to: number;
  allow: boolean;
}

export interface BankRule {
  line: number;
  order: number;
  bank: string;
  allow: boolean;
}

export interface MemRule {
  line: number;
  order: number;
  from: number;
  to: number;
  allow: boolean;
}

export interface GsecFile {
  policyName: string;
  subject: SubjectDecl;
  chipName: string | null;
  identity: { name: string; seedMaterial: string | null; pubkeyHex: string | null; line: number } | null;
  signChip: boolean;
  signLine: number;
  verifySig: string | null;
  verifyLine: number;
  requireSignature: boolean;
  pinRules: PinRule[];
  bankRules: BankRule[];
  memRules: MemRule[];
  uartAllowed: boolean;
  hasUartStmt: boolean;
  sandbox: boolean;
  xinsAllow: { name: string; line: number }[];
  xinsBudgetCycles: number | null;
  xinsBudgetEnergy: number | null;
  xinsMem: boolean;
  xinsPins: boolean;
  xinsUart: boolean;
  violationAction: "fault" | "halt";
  windowCycles: number;
}

export interface GsecCompileResult {
  ok: boolean;
  errors: GsError[];
  file: GsecFile | null;
}

/* ========================================================================== *
 *  Parser — line oriented, raw subject blocks (same grammar family as
 *  GTest/GPower)
 * ========================================================================== */

class GsSyntaxError extends Error {
  constructor(public line: number, public code: string, message: string) {
    super(message);
  }
}

function gsErr(line: number, code: string, extra = ""): never {
  throw new GsSyntaxError(line, code, `line ${line}: ${GS_ERRORS[code]}${extra ? " " + extra : ""}.`);
}

type Tok = { kind: "word" | "string" | "number" | "range"; text: string; value?: number };

/** Tokenize one directive line: word, string, number, <=, .. */
function gsLex(src: string, line: number): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  const s = src;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\r") { i++; continue; }
    if (ch === ",") { i++; continue; } // list separator in 'xins allow A, B'
    if (ch === "#") break;
    if (ch === '"') {
      let j = i + 1;
      let out = "";
      let closed = false;
      while (j < s.length) {
        if (s[j] === "\\") { out += s[j + 1] ?? ""; j += 2; continue; }
        if (s[j] === '"') { closed = true; j++; break; }
        out += s[j];
        j++;
      }
      if (!closed) gsErr(line, "GS-E02");
      toks.push({ kind: "string", text: out });
      i = j;
      continue;
    }
    if (ch === "." && s[i + 1] === ".") {
      toks.push({ kind: "range", text: ".." });
      i += 2;
      continue;
    }
    if (ch === "-" && /[0-9]/.test(s[i + 1] ?? "")) {
      const m = /^-(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+(?:\.[0-9]+)?)/.exec(s.slice(i));
      if (!m) gsErr(line, "GS-E03", `'${s.slice(i, i + 8)}'`);
      const after = s.slice(i + m[0].length, i + m[0].length + 1);
      if (/[A-Za-z0-9_]/.test(after) || m[1].length === 0) gsErr(line, "GS-E03", `'${m[0]}${after}'`);
      const raw = m[1];
      const mag = raw.startsWith("0x") || raw.startsWith("0X") ? parseInt(raw.slice(2), 16)
        : raw.startsWith("0b") || raw.startsWith("0B") ? parseInt(raw.slice(2), 2)
        : parseFloat(raw);
      const v = -mag;
      if (!Number.isFinite(v)) gsErr(line, "GS-E03", `'${m[0]}'`);
      toks.push({ kind: "number", text: m[0], value: v });
      i += m[0].length;
      continue;
    }
    if (/[0-9]/.test(ch)) {
      const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+(?:\.[0-9]+)?)/.exec(s.slice(i))!;
      const after = s.slice(i + m[1].length, i + m[1].length + 1);
      if (/[A-Za-z0-9_]/.test(after) || m[1].length === 0) gsErr(line, "GS-E03", `'${m[1]}${after}'`);
      const v = m[1].startsWith("0x") || m[1].startsWith("0X") ? parseInt(m[1].slice(2), 16)
        : m[1].startsWith("0b") || m[1].startsWith("0B") ? parseInt(m[1].slice(2), 2)
        : parseFloat(m[1]);
      if (!Number.isFinite(v)) gsErr(line, "GS-E03", `'${m[1]}'`);
      toks.push({ kind: "number", text: m[1], value: v });
      i += m[1].length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(s.slice(i))!;
      toks.push({ kind: "word", text: m[0] });
      i += m[0].length;
      continue;
    }
    if (ch === "<") {
      if (s[i + 1] !== "=") gsErr(line, "GS-E01", `'${ch}' — budgets use '<='`);
      toks.push({ kind: "word", text: "<=" });
      i += 2;
      continue;
    }
    gsErr(line, "GS-E01", `'${ch}'`);
  }
  return toks;
}

export function compileGsec(source: string): GsecCompileResult {
  const lines = source.split("\n").map((t, i) => ({ n: i + 1, text: t }));
  let policyName: string | null = null;
  let subject: SubjectDecl | null = null;
  let chipName: string | null = null;
  let identity: GsecFile["identity"] = null;
  let signChip = false;
  let signLine = 0;
  let verifySig: string | null = null;
  let verifyLine = 0;
  let requireSignature = false;
  let hasRequire = false;
  const pinRules: PinRule[] = [];
  const bankRules: BankRule[] = [];
  const memRules: MemRule[] = [];
  let uartAllowed = false;
  let hasUartStmt = false;
  let sandbox = false;
  const xinsAllow: { name: string; line: number }[] = [];
  let xinsBudgetCycles: number | null = null;
  let xinsBudgetEnergy: number | null = null;
  let xinsMem = true;
  let xinsPins = true;
  let xinsUart = true;
  let hasXinsMem = false;
  let hasXinsPins = false;
  let hasXinsUart = false;
  let violationAction: "fault" | "halt" = "fault";
  let hasAction = false;
  let windowCycles = 100_000;
  let hasWindow = false;
  let order = 0;

  const wantAllowDeny = (t: Tok | undefined, line: number): boolean => {
    if (!t || t.kind !== "word" || (t.text !== "allow" && t.text !== "deny")) gsErr(line, "GS-E08");
    return t.text === "allow";
  };

  const wantNumber = (t: Tok | undefined, line: number): number => {
    if (!t || t.kind !== "number") gsErr(line, "GS-E03");
    return t.value!;
  };

  try {
    let i = 0;
    while (i < lines.length) {
      const { n, text } = lines[i];
      const trimmed = text.trim();
      if (trimmed === "" || trimmed.startsWith("#")) { i++; continue; }
      const toks = gsLex(text, n);
      if (toks.length === 0) { i++; continue; }
      const head = toks[0];
      if (head.kind !== "word") gsErr(n, "GS-E05");
      switch (head.text) {
        case "policy": {
          if (policyName !== null) gsErr(n, "GS-E06", "— one policy per file");
          const arg = toks[1];
          if (arg && arg.kind !== "string") gsErr(n, "GS-E04");
          if (!arg || arg.text === "") gsErr(n, "GS-E13");
          if (toks.length > 2) gsErr(n, "GS-E05", "— nothing follows the policy name");
          policyName = arg.text;
          break;
        }
        case "subject": {
          if (subject) gsErr(n, "GS-E06", "— one subject per policy");
          const kind = toks[1];
          if (!kind || kind.kind !== "word") gsErr(n, "GS-E05", "— subject program | gasm | gscript");
          if (kind.text === "program") {
            const arg = toks[2];
            if (!arg || arg.kind !== "string") gsErr(n, "GS-E04");
            if (toks.length > 3) gsErr(n, "GS-E05");
            subject = { kind: "program", programId: arg.text, line: n };
          } else if (kind.text === "gasm" || kind.text === "gscript") {
            if (toks.length > 2) gsErr(n, "GS-E05", `— nothing follows 'subject ${kind.text}'`);
            const code: string[] = [];
            i++;
            while (i < lines.length && lines[i].text.trim() !== "end") {
              code.push(lines[i].text);
              i++;
            }
            if (i >= lines.length) gsErr(n, "GS-E07");
            subject = { kind: kind.text as "gasm" | "gscript", code: code.join("\n"), line: n };
          } else {
            gsErr(n, "GS-E05", `— unknown subject kind '${kind.text}'`);
          }
          break;
        }
        case "chip": {
          if (chipName !== null) gsErr(n, "GS-E06");
          const arg = toks[1];
          if (!arg || arg.kind !== "string") gsErr(n, "GS-E04");
          if (toks.length > 2) gsErr(n, "GS-E05");
          chipName = arg.text;
          break;
        }
        case "identity": {
          if (identity) gsErr(n, "GS-E06", "— one identity per policy");
          const name = toks[1];
          if (!name || name.kind !== "string" || name.text === "") gsErr(n, "GS-E04", "— the identity name");
          const kw = toks[2];
          if (!kw || kw.kind !== "word" || (kw.text !== "seed" && kw.text !== "pubkey")) {
            gsErr(n, "GS-E05", "— 'identity \"name\" seed \"material\"' or 'identity \"name\" pubkey \"<64-hex>\"'");
          }
          const material = toks[3];
          if (!material || material.kind !== "string") gsErr(n, "GS-E04", `— the ${kw.text} material`);
          if (material.text === "") gsErr(n, "GS-E19");
          if (toks.length > 4) gsErr(n, "GS-E05");
          if (kw.text === "pubkey") {
            if (!/^[0-9a-fA-F]{64}$/.test(material.text)) gsErr(n, "GS-E17", `— public key must be 64 hex characters (got ${material.text.length})`);
            identity = { name: name.text, seedMaterial: null, pubkeyHex: material.text.toLowerCase(), line: n };
          } else {
            identity = { name: name.text, seedMaterial: material.text, pubkeyHex: null, line: n };
          }
          break;
        }
        case "sign": {
          if (signChip) gsErr(n, "GS-E06");
          const what = toks[1];
          if (!what || what.kind !== "word" || what.text !== "chip") gsErr(n, "GS-E05", "— 'sign chip'");
          if (toks.length > 2) gsErr(n, "GS-E05");
          signChip = true;
          signLine = n;
          break;
        }
        case "verify": {
          if (verifySig !== null) gsErr(n, "GS-E06");
          const arg = toks[1];
          if (!arg || arg.kind !== "string") gsErr(n, "GS-E04", "— the signature as 128 hex characters");
          if (toks.length > 2) gsErr(n, "GS-E05");
          if (!/^[0-9a-fA-F]+$/.test(arg.text) || arg.text.length !== 128) gsErr(n, "GS-E17", `(${arg.text.length} chars)`);
          verifySig = arg.text.toLowerCase();
          verifyLine = n;
          break;
        }
        case "require": {
          if (hasRequire) gsErr(n, "GS-E06");
          const kw = toks[1];
          if (!kw || kw.kind !== "word" || kw.text !== "signature") gsErr(n, "GS-E05", "— 'require signature'");
          if (toks.length > 2) gsErr(n, "GS-E05");
          requireSignature = true;
          hasRequire = true;
          break;
        }
        case "pin": {
          const what = toks[1];
          if (!what || what.kind !== "word") gsErr(n, "GS-E18");
          if (what.text === "bank") {
            const name = toks[2];
            if (!name || name.kind !== "string" || name.text === "") gsErr(n, "GS-E04", "— the bank name");
            const allow = wantAllowDeny(toks[3], n);
            if (toks.length > 4) gsErr(n, "GS-E05");
            bankRules.push({ line: n, order: order++, bank: name.text, allow });
          } else if (what.text === "in" || what.text === "out") {
            const dir = what.text as "in" | "out";
            const from = wantNumber(toks[2], n);
            let to = from;
            let next = 3;
            if (toks[3] && toks[3].kind === "range") {
              to = wantNumber(toks[4], n);
              next = 5;
            }
            if (from > to) gsErr(n, "GS-E14", `(${from} > ${to})`);
            const allow = wantAllowDeny(toks[next], n);
            if (toks.length > next + 1) gsErr(n, "GS-E05");
            if (!Number.isInteger(from) || !Number.isInteger(to)) gsErr(n, "GS-E03", "— pin indexes are integers");
            pinRules.push({ line: n, order: order++, dir, from, to, allow });
          } else {
            gsErr(n, "GS-E18", `('${what.text}')`);
          }
          break;
        }
        case "uart": {
          if (hasUartStmt) gsErr(n, "GS-E06");
          uartAllowed = wantAllowDeny(toks[1], n);
          if (toks.length > 2) gsErr(n, "GS-E05");
          hasUartStmt = true;
          break;
        }
        case "mem": {
          const from = wantNumber(toks[1], n);
          let to = from;
          let next = 2;
          if (toks[2] && toks[2].kind === "range") {
            to = wantNumber(toks[3], n);
            next = 4;
          }
          if (from > to) gsErr(n, "GS-E14", `(${from} > ${to})`);
          const allow = wantAllowDeny(toks[next], n);
          if (toks.length > next + 1) gsErr(n, "GS-E05");
          if (!Number.isInteger(from) || !Number.isInteger(to)) gsErr(n, "GS-E03", "— memory addresses are integers");
          memRules.push({ line: n, order: order++, from, to, allow });
          break;
        }
        case "sandbox": {
          if (sandbox) gsErr(n, "GS-E06");
          const kw = toks[1];
          if (!kw || kw.kind !== "word" || kw.text !== "xins") gsErr(n, "GS-E05", "— 'sandbox xins'");
          if (toks.length > 2) gsErr(n, "GS-E05");
          sandbox = true;
          break;
        }
        case "xins": {
          const kw = toks[1];
          if (!kw || kw.kind !== "word") gsErr(n, "GS-E05");
          if (kw.text === "allow") {
            const names = toks.slice(2);
            if (names.length === 0) gsErr(n, "GS-E10", "— at least one extension name");
            for (const nm of names) {
              if (nm.kind !== "word") gsErr(n, "GS-E10");
              if (names.filter((x) => x.text === nm.text).length > 1) gsErr(n, "GS-E06", `— extension ${nm.text} allowed twice`);
              xinsAllow.push({ name: nm.text.toUpperCase(), line: n });
            }
          } else if (kw.text === "budget") {
            const kind = toks[2];
            if (!kind || kind.kind !== "word" || (kind.text !== "cycles" && kind.text !== "energy")) {
              gsErr(n, "GS-E05", "— 'xins budget cycles <= N' or 'xins budget energy <= N'");
            }
            const le = toks[3];
            if (!le || le.kind !== "word" || le.text !== "<=") gsErr(n, "GS-E01", "— budgets use '<='");
            const num = wantNumber(toks[4], n);
            if (num <= 0 || !Number.isFinite(num)) gsErr(n, "GS-E21", "— budgets are positive");
            if (toks.length > 5) gsErr(n, "GS-E05");
            if (kind.text === "cycles") {
              if (xinsBudgetCycles !== null) gsErr(n, "GS-E06", "— one cycles budget");
              xinsBudgetCycles = num;
            } else {
              if (xinsBudgetEnergy !== null) gsErr(n, "GS-E06", "— one energy budget");
              xinsBudgetEnergy = num;
            }
          } else if (kw.text === "mem" || kw.text === "pins" || kw.text === "uart") {
            const allow = wantAllowDeny(toks[2], n);
            if (toks.length > 3) gsErr(n, "GS-E05");
            if (kw.text === "mem") {
              if (hasXinsMem) gsErr(n, "GS-E06");
              xinsMem = allow;
              hasXinsMem = true;
            } else if (kw.text === "pins") {
              if (hasXinsPins) gsErr(n, "GS-E06");
              xinsPins = allow;
              hasXinsPins = true;
            } else {
              if (hasXinsUart) gsErr(n, "GS-E06");
              xinsUart = allow;
              hasXinsUart = true;
            }
          } else {
            gsErr(n, "GS-E05", `— 'xins allow …', 'xins budget …', 'xins mem|pins|uart …'`);
          }
          break;
        }
        case "on": {
          if (hasAction) gsErr(n, "GS-E06");
          const kw = toks[1];
          if (!kw || kw.kind !== "word" || kw.text !== "violation") gsErr(n, "GS-E05", "— 'on violation fault|halt'");
          const act = toks[2];
          if (!act || act.kind !== "word" || (act.text !== "fault" && act.text !== "halt")) gsErr(n, "GS-E20");
          if (toks.length > 3) gsErr(n, "GS-E05");
          violationAction = act.text as "fault" | "halt";
          hasAction = true;
          break;
        }
        case "window": {
          if (hasWindow) gsErr(n, "GS-E06");
          const num = wantNumber(toks[1], n);
          if (num < 100 || num > 2000000) gsErr(n, "GS-E21", "— windows are 100..2000000 cycles");
          if (toks.length > 2) gsErr(n, "GS-E05");
          windowCycles = num;
          hasWindow = true;
          break;
        }
        default:
          gsErr(n, "GS-E05", `'${head.text}'`);
      }
      i++;
    }

    if (!policyName) gsErr(Math.max(1, lines.length), "GS-E13");
    if (!subject) gsErr(Math.max(1, lines.length), "GS-E11");
    return {
      ok: true,
      errors: [],
      file: {
        policyName, subject, chipName, identity, signChip, signLine, verifySig, verifyLine,
        requireSignature, pinRules, bankRules, memRules, uartAllowed, hasUartStmt,
        sandbox, xinsAllow, xinsBudgetCycles, xinsBudgetEnergy,
        xinsMem, xinsPins, xinsUart, violationAction, windowCycles,
      },
    };
  } catch (e) {
    if (e instanceof GsSyntaxError) {
      return { ok: false, errors: [{ line: e.line, code: e.code, message: e.message }], file: null };
    }
    return { ok: false, errors: [{ line: 0, code: "GS-E01", message: String(e) }], file: null };
  }
}

/* ========================================================================== *
 *  Identity — GSec identity derivation v1 (FROZEN)
 *
 *    seedBytes = SHA-256("GSIC-GSEC-IDENTITY-V1\n" + name + "\n" + material)
 *    (sk, pk)  = ed25519Keygen(seedBytes)
 *
 *  The name participates: two identities sharing material are still different
 *  keys. The derivation is deterministic on every machine — document your
 *  seeds; production custody belongs in hardware. The FORMAT is what a
 *  hardware signer emits; only custody changes.
 * ========================================================================== */

export const GSEC_IDENTITY_DOMAIN = "GSIC-GSEC-IDENTITY-V1";
export const GSEC_SIGN_DOMAIN = "GSIC-GSEC-SIGN-V1";

export function gsecIdentityKeyPair(name: string, seedMaterial: string): Ed25519KeyPair {
  const seedHex = sha256Hex(`${GSEC_IDENTITY_DOMAIN}\n${name}\n${seedMaterial}`);
  const seed = hexToBytes(seedHex);
  if (!seed) throw new Error("gsec: identity seed derivation failed");
  return ed25519Keygen(seed);
}

/* ========================================================================== *
 *  The chip & policy bundle manifest — what a signature actually signs
 * ========================================================================== */

export interface GsecBundleContext {
  subjectImage?: number[];
  entryAddr?: number;
  policy?: GsecFile;
}

/** Canonical AST digest of a chip's GSL source (if compiled from GSL). */
function chipGslAstDigest(chip: ChipDefinition): string | null {
  if (!chip.gslSource) return null;
  const compiled = compileGsl(chip.gslSource);
  if (!compiled.ok || !compiled.checked) return null;
  return sha256Hex(canonicalJson(compiled.checked.xins));
}

/** The canonical manifest a GSec signature covers (chip + GSL source + AST + optional binary & policy). */
export function gsecChipManifest(chip: ChipDefinition, bundle?: GsecBundleContext): unknown {
  const xins = [...chip.extensions.values()]
    .sort((a, b) => a.xcode - b.xcode)
    .map((x) => ({ slot: x.xcode, name: x.name, cycles: x.cycles, energy: x.nanoJoules }));
  const base: Record<string, unknown> = {
    format: "GSIC-CHIP-1",
    name: chip.name,
    version: chip.version,
    vendor: chip.vendor,
    pinsIn: chip.pinsInCount,
    pinsOut: chip.pinsOutCount,
    memWords: chip.memWords,
    regs: chip.regs.map((r) => ({ name: r.name, width: r.width, init: r.init })),
    xins,
    gslSourceHash: chip.gslSource ? sha256Hex(chip.gslSource) : null,
    gslAstHash: chipGslAstDigest(chip),
  };
  if (bundle?.subjectImage) {
    base.binaryHash = sha256Hex(canonicalJson({
      entryAddr: bundle.entryAddr ?? 0,
      image: bundle.subjectImage.map((w) => w >>> 0),
    }));
  }
  if (bundle?.policy) {
    const p = bundle.policy;
    base.policyHash = sha256Hex(canonicalJson({
      policyName: p.policyName,
      pinRules: p.pinRules.map((r) => ({ order: r.order, dir: r.dir, from: r.from, to: r.to, allow: r.allow })),
      bankRules: p.bankRules.map((r) => ({ order: r.order, bank: r.bank, allow: r.allow })),
      memRules: p.memRules.map((r) => ({ order: r.order, from: r.from, to: r.to, allow: r.allow })),
      uartAllowed: p.uartAllowed,
      sandbox: p.sandbox,
      xinsAllow: p.xinsAllow.map((x) => x.name),
      xinsBudgetCycles: p.xinsBudgetCycles,
      xinsBudgetEnergy: p.xinsBudgetEnergy,
      xinsMem: p.xinsMem,
      xinsPins: p.xinsPins,
      xinsUart: p.xinsUart,
      violationAction: p.violationAction,
    }));
  }
  return base;
}

/** The signed message: domain-separated canonical manifest (chip or full bundle). */
export function gsecSignMessage(chip: ChipDefinition, bundle?: GsecBundleContext): Uint8Array {
  return new TextEncoder().encode(`${GSEC_SIGN_DOMAIN}\n${canonicalJson(gsecChipManifest(chip, bundle))}`);
}

/** Chip fingerprint: SHA-256 of the canonical manifest (the "what it is"). */
export function gsecChipFingerprint(chip: ChipDefinition, bundle?: GsecBundleContext): string {
  return sha256Hex(canonicalJson(gsecChipManifest(chip, bundle)));
}

/* ========================================================================== *
 *  Sandbox reachability — REAL static analysis of the extension AST
 *
 *  A semantic claim, frozen: these are ALL the ways a GSL extension can
 *  observe or mutate the world. Adding a world-touching capability to the
 *  XinsContext requires extending this analyzer in the same commit (the
 *  SIDE_EFFECTS lesson from GPower, applied to security).
 * ========================================================================== */

export interface XinsReach {
  readsMem: boolean;
  writesMem: boolean;
  readsPinsIn: boolean;
  readsPinsOut: boolean;
  writesPinsOut: boolean;
  emitsUart: boolean;
  raisesFault: boolean;
}

function emptyReach(): XinsReach {
  return {
    readsMem: false, writesMem: false,
    readsPinsIn: false, readsPinsOut: false, writesPinsOut: false,
    emitsUart: false, raisesFault: false,
  };
}

function walkExpr(e: Expr, r: XinsReach): void {
  switch (e.kind) {
    case "mem": r.readsMem = true; walkExpr(e.index, r); break;
    case "pin_in": r.readsPinsIn = true; walkExpr(e.index, r); break;
    case "pin_out": r.readsPinsOut = true; walkExpr(e.index, r); break;
    case "unary": walkExpr(e.expr, r); break;
    case "binary": walkExpr(e.left, r); walkExpr(e.right, r); break;
    case "ternary": walkExpr(e.cond, r); walkExpr(e.then, r); walkExpr(e.other, r); break;
    case "slice": walkExpr(e.expr, r); break;
    case "call": for (const a of e.args) walkExpr(a, r); break;
    default: break; // int, name — pure
  }
}

function walkStmt(s: Stmt, r: XinsReach): void {
  switch (s.kind) {
    case "assign":
      if (s.target.kind === "mem") {
        r.writesMem = true;
        walkExpr(s.target.index, r);
      }
      if (s.target.kind === "pin_out") {
        r.writesPinsOut = true;
        walkExpr(s.target.index, r);
      }
      walkExpr(s.expr, r);
      break;
    case "let":
      walkExpr(s.expr, r);
      break;
    case "if":
      walkExpr(s.cond, r);
      for (const t of s.then) walkStmt(t, r);
      if (s.other) for (const t of s.other) walkStmt(t, r);
      break;
    case "while":
      walkExpr(s.cond, r);
      for (const t of s.body) walkStmt(t, r);
      break;
    case "repeat":
      walkExpr(s.count, r);
      for (const t of s.body) walkStmt(t, r);
      break;
    case "emit":
      walkExpr(s.expr, r);
      r.emitsUart = true;
      break;
    case "fault":
      r.raisesFault = true;
      break;
  }
}

/** Per-chip reach cache (chips are memoized by the registry already). */
const reachCache = new WeakMap<ChipDefinition, Map<string, XinsReach>>();

/**
 * Static reach of one extension. TypeScript-behavior extensions (the built-in
 * chips) only ever see scalars (rs/rt/rd) — no world surfaces by construction.
 * GSL extensions are analyzed through their AST — every branch, every path.
 */
export function xinsReachOf(chip: ChipDefinition, ext: ExtensionDef): XinsReach {
  let byChip = reachCache.get(chip);
  if (!byChip) {
    byChip = new Map();
    reachCache.set(chip, byChip);
  }
  const cached = byChip.get(ext.name);
  if (cached) return cached;

  let reach = emptyReach();
  if (ext.execute && chip.gslSource) {
    const compiled = compileGsl(chip.gslSource);
    if (compiled.ok && compiled.checked) {
      const decl = compiled.checked.xins.find((x) => x.name === ext.name);
      if (decl) {
        reach = emptyReach();
        for (const s of decl.body) walkStmt(s, reach);
      }
    }
  }
  byChip.set(ext.name, reach);
  return reach;
}

/* ========================================================================== *
 *  Capability state — the die starts dark
 * ========================================================================== */

export interface CapabilityState {
  inAllowed: boolean[];
  outAllowed: boolean[];
  uartAllowed: boolean;
  /** Last matching rule wins; default allow. */
  memAllowed(addr: number): boolean;
}

function buildCaps(file: GsecFile, chip: ChipDefinition): CapabilityState {
  const inAllowed = new Array(chip.pinsInCount).fill(false);
  const outAllowed = new Array(chip.pinsOutCount).fill(false);
  let uartAllowed = false;

  // unified ordered rule stream: pin rules and bank rules in source order
  type Applied = { order: number; apply: () => void };
  const stream: Applied[] = [];

  for (const b of file.bankRules) {
    stream.push({
      order: b.order,
      apply: () => {
        // a bank rule touches every bank (in AND out) carrying this name
        let inOff = 0;
        for (const bank of chip.banksIn) {
          if (bank.name === b.bank) {
            for (let i = 0; i < bank.count; i++) {
              if (inOff + i < inAllowed.length) inAllowed[inOff + i] = b.allow;
            }
          }
          inOff += bank.count;
        }
        let outOff = 0;
        for (const bank of chip.banksOut) {
          if (bank.name === b.bank) {
            for (let i = 0; i < bank.count; i++) {
              if (outOff + i < outAllowed.length) outAllowed[outOff + i] = b.allow;
            }
          }
          outOff += bank.count;
        }
      },
    });
  }
  for (const p of file.pinRules) {
    stream.push({
      order: p.order,
      apply: () => {
        const arr = p.dir === "in" ? inAllowed : outAllowed;
        for (let i = p.from; i <= Math.min(p.to, arr.length - 1); i++) arr[i] = p.allow;
      },
    });
  }
  stream.sort((a, b) => a.order - b.order);
  for (const s of stream) s.apply();

  uartAllowed = file.uartAllowed;

  const memRules = [...file.memRules].sort((a, b) => a.order - b.order);
  const memAllowed = (addr: number): boolean => {
    for (let i = memRules.length - 1; i >= 0; i--) {
      if (addr >= memRules[i].from && addr <= memRules[i].to) return memRules[i].allow;
    }
    return true; // memory is granted by default; policies carve out denials
  };

  return { inAllowed, outAllowed, uartAllowed, memAllowed };
}

/* ========================================================================== *
 *  Static policy validation — the law must be satisfiable BEFORE running
 * ========================================================================== */

export function checkGsecPolicy(file: GsecFile, chip: ChipDefinition): GsError[] {
  const errors: GsError[] = [];

  /* pin / mem ranges vs chip geometry */
  for (const p of file.pinRules) {
    const max = p.dir === "in" ? chip.pinsInCount - 1 : chip.pinsOutCount - 1;
    if (p.from < 0 || p.to > max) {
      errors.push({
        line: p.line,
        code: "GS-E09",
        message: `line ${p.line}: ${GS_ERRORS["GS-E09"]} — pin ${p.dir} ${p.from}..${p.to} but the chip has 0..${max}.`,
      });
    }
  }
  for (const m of file.memRules) {
    if (m.from < 0 || m.to > chip.memWords - 1) {
      errors.push({
        line: m.line,
        code: "GS-E09",
        message: `line ${m.line}: ${GS_ERRORS["GS-E09"]} — mem ${m.from}..${m.to} but the chip has 0..${chip.memWords - 1}.`,
      });
    }
  }

  /* bank names */
  const knownBanks = new Set<string>([
    ...chip.banksIn.map((b) => b.name),
    ...chip.banksOut.map((b) => b.name),
  ]);
  for (const b of file.bankRules) {
    if (!knownBanks.has(b.bank)) {
      errors.push({
        line: b.line,
        code: "GS-E16",
        message: `line ${b.line}: ${GS_ERRORS["GS-E16"]} — '${b.bank}' is not a bank of ${chip.name} (known: ${[...knownBanks].join(", ")}).`,
      });
    }
  }

  /* extension names + budgets + surface conflicts */
  const allowSet = new Set(file.xinsAllow.map((x) => x.name));
  for (const a of file.xinsAllow) {
    if (!chip.extNames.has(a.name)) {
      errors.push({
        line: a.line,
        code: "GS-E10",
        message: `line ${a.line}: ${GS_ERRORS["GS-E10"]} — '${a.name}' is not an extension of ${chip.name} (known: ${[...chip.extNames.keys()].join(", ")}).`,
      });
      allowSet.delete(a.name);
    }
  }
  if (file.sandbox) {
    for (const name of allowSet) {
      const xcode = chip.extNames.get(name)!;
      const ext = chip.extensions.get(xcode)!;
      if (file.xinsBudgetCycles !== null && ext.cycles > file.xinsBudgetCycles) {
        errors.push({
          line: file.xinsAllow.find((x) => x.name === name)!.line,
          code: "GS-E21",
          message: `line ${file.xinsAllow.find((x) => x.name === name)!.line}: ${GS_ERRORS["GS-E21"]} — extension ${name} declares ${ext.cycles} cycles, over the sandbox budget of ${file.xinsBudgetCycles}.`,
        });
      }
      if (file.xinsBudgetEnergy !== null && ext.nanoJoules > file.xinsBudgetEnergy) {
        errors.push({
          line: file.xinsAllow.find((x) => x.name === name)!.line,
          code: "GS-E21",
          message: `line ${file.xinsAllow.find((x) => x.name === name)!.line}: ${GS_ERRORS["GS-E21"]} — extension ${name} declares ${ext.nanoJoules} nJ, over the sandbox budget of ${file.xinsBudgetEnergy}.`,
        });
      }
      const reach = xinsReachOf(chip, ext);
      if (!file.xinsMem && (reach.readsMem || reach.writesMem)) {
        errors.push({
          line: file.xinsAllow.find((x) => x.name === name)!.line,
          code: "GS-E15",
          message: `line ${file.xinsAllow.find((x) => x.name === name)!.line}: ${GS_ERRORS["GS-E15"]} — ${name} ${reach.writesMem ? "writes" : "reads"} memory, but 'xins mem deny' is in force.`,
        });
      }
      if (!file.xinsPins && (reach.readsPinsIn || reach.readsPinsOut || reach.writesPinsOut)) {
        errors.push({
          line: file.xinsAllow.find((x) => x.name === name)!.line,
          code: "GS-E15",
          message: `line ${file.xinsAllow.find((x) => x.name === name)!.line}: ${GS_ERRORS["GS-E15"]} — ${name} touches pins, but 'xins pins deny' is in force.`,
        });
      }
      if (!file.xinsUart && reach.emitsUart) {
        errors.push({
          line: file.xinsAllow.find((x) => x.name === name)!.line,
          code: "GS-E15",
          message: `line ${file.xinsAllow.find((x) => x.name === name)!.line}: ${GS_ERRORS["GS-E15"]} — ${name} emits on the serial port, but 'xins uart deny' is in force.`,
        });
      }
    }
  }

  /* signing requires an identity with seed material; verification requires seed or pubkey */
  if ((file.signChip || file.verifySig !== null) && !file.identity) {
    errors.push({
      line: file.signChip ? file.signLine : file.verifyLine,
      code: "GS-E04",
      message: `line ${file.signChip ? file.signLine : file.verifyLine}: signing and verification need an 'identity \"name\" seed|pubkey \"…\"' statement first.`,
    });
  } else if (file.signChip && file.identity && !file.identity.seedMaterial) {
    errors.push({
      line: file.signLine,
      code: "GS-E19",
      message: `line ${file.signLine}: 'sign chip' requires an identity with 'seed' material (pubkey-only identities can only verify).`,
    });
  }

  return errors;
}

/* ========================================================================== *
 *  The runner — one policy, one subject, one audit that never lies
 * ========================================================================== */

export interface GsecViolation {
  seq: number;
  cycle: number;
  pc: number;
  mnemonic: string;
  rule: "pin-out" | "pin-in" | "uart" | "mem" | "xins-allow";
  detail: string;
  action: "fault" | "halt";
}

export interface GsecAuditEvent {
  seq: number;
  kind: "policy" | "identity" | "grant" | "sandbox" | "signed" | "verified" | "rejected" | "violation" | "safe-halt" | "verdict";
  detail: string;
  cycle: number | null;
}

export interface GsecRunResult {
  ok: boolean;
  compiled: boolean;
  errors: GsError[];
  policyName: string;
  subjectLabel: string;
  chipName: string;
  identity: { name: string; publicKeyHex: string } | null;
  signing: { chipId: string; payloadHash: string; signatureHex: string } | null;
  verification: { signatureHex: string; verified: boolean } | null;
  requireSignature: boolean;
  signatureVerified: boolean | null;
  capabilities: {
    pinsInCount: number;
    pinsOutCount: number;
    inAllowed: number;
    outAllowed: number;
    inMask: string;
    outMask: string;
    uartAllowed: boolean;
    memRules: { from: number; to: number; allow: boolean }[];
  };
  sandbox: {
    enabled: boolean;
    allowed: { name: string; slot: number; cycles: number; energy: number; reach: XinsReach }[];
    denied: { name: string; slot: number }[];
    budgetCycles: number | null;
    budgetEnergy: number | null;
    surfaces: { mem: boolean; pins: boolean; uart: boolean };
  };
  run: {
    executed: boolean;
    halted: boolean;
    windowed: boolean;
    exitCode: number | null;
    fault: string | null;
    cycles: number;
    instr: number;
    txBytes: number;
  };
  violations: GsecViolation[];
  audit: GsecAuditEvent[];
  verdict: "SECURE" | "VIOLATIONS" | "REFUSED" | "POLICY-ERROR";
}

export function runGsec(source: string): GsecRunResult {
  const emptyRun = {
    executed: false, halted: false, windowed: false,
    exitCode: null as number | null, fault: null as string | null,
    cycles: 0, instr: 0, txBytes: 0,
  };
  const empty: GsecRunResult = {
    ok: false, compiled: false, errors: [], policyName: "?", subjectLabel: "?", chipName: "?",
    identity: null, signing: null, verification: null,
    requireSignature: false, signatureVerified: null,
    capabilities: {
      pinsInCount: 0, pinsOutCount: 0, inAllowed: 0, outAllowed: 0,
      inMask: "0x0", outMask: "0x0", uartAllowed: false, memRules: [],
    },
    sandbox: {
      enabled: false, allowed: [], denied: [],
      budgetCycles: null, budgetEnergy: null,
      surfaces: { mem: true, pins: true, uart: true },
    },
    run: emptyRun,
    violations: [],
    audit: [],
    verdict: "POLICY-ERROR",
  };

  /* ---- compile ---- */
  const c = compileGsec(source);
  if (!c.ok || !c.file) return { ...empty, errors: c.errors };
  const file = c.file;

  /* ---- subject ---- */
  const subject: LoadedSubject = loadSubject(file.subject, file.chipName);
  if (!subject.ok || !subject.asm) {
    return {
      ...empty,
      errors: [{
        line: file.subject.line,
        code: "GS-E12",
        message: `line ${file.subject.line}: ${GS_ERRORS["GS-E12"]} — ${subject.error?.message ?? "?"}`,
      }],
    };
  }
  const chip = subject.chip;
  const asm = subject.asm;

  /* ---- static policy validation ---- */
  const staticErrors = checkGsecPolicy(file, chip);
  if (staticErrors.length > 0) {
    return { ...empty, compiled: true, errors: staticErrors, policyName: file.policyName, chipName: chip.name, subjectLabel: subject.label };
  }

  /* ---- capabilities ---- */
  const caps = buildCaps(file, chip);
  const inAllowedCount = caps.inAllowed.filter(Boolean).length;
  const outAllowedCount = caps.outAllowed.filter(Boolean).length;
  let inMask = 0;
  caps.inAllowed.forEach((a, i) => { if (a) inMask |= 1 << i; });
  let outMask = 0;
  caps.outAllowed.forEach((a, i) => { if (a) outMask |= 1 << i; });

  /* ---- audit ---- */
  const audit: GsecAuditEvent[] = [];
  let seq = 0;
  const log = (kind: GsecAuditEvent["kind"], detail: string, cycle: number | null = null) => {
    audit.push({ seq: seq++, kind, detail, cycle });
  };
  log("policy", `policy "${file.policyName}" — subject ${subject.label} on ${chip.name} (${chip.pinsInCount} in / ${chip.pinsOutCount} out pins)`);

  /* ---- identity ---- */
  let keypair: Ed25519KeyPair | null = null;
  let pubkeyBytes: Uint8Array | null = null;
  let pubkeyHexStr: string | null = null;
  if (file.identity) {
    if (file.identity.seedMaterial !== null) {
      keypair = gsecIdentityKeyPair(file.identity.name, file.identity.seedMaterial);
      pubkeyBytes = keypair.publicKey;
      pubkeyHexStr = bytesToHex(keypair.publicKey);
    } else if (file.identity.pubkeyHex !== null) {
      pubkeyBytes = hexToBytes(file.identity.pubkeyHex);
      pubkeyHexStr = file.identity.pubkeyHex;
    }
    log("identity", `identity "${file.identity.name}" — public key ${(pubkeyHexStr ?? "").slice(0, 16)}…`);
  }

  /* ---- signing & verification ---- */
  const bundleCtx: GsecBundleContext = {
    subjectImage: asm.image,
    entryAddr: asm.entryAddr,
    policy: file,
  };
  const chipSignMsg = gsecSignMessage(chip);
  const fullSignMsg = gsecSignMessage(chip, bundleCtx);
  const payloadHash = gsecChipFingerprint(chip);
  const chipId = `${chip.name}@${payloadHash.slice(0, 8)}`;
  let signing: GsecRunResult["signing"] = null;
  let verification: GsecRunResult["verification"] = null;
  let signatureVerified: boolean | null = null;

  if (file.signChip && keypair) {
    const sigHex = bytesToHex(ed25519Sign(keypair, fullSignMsg));
    signing = { chipId, payloadHash, signatureHex: sigHex };
    signatureVerified = true; // freshly signed by the declared identity
    log("signed", `chip & policy bundle signed — ${chipId} · signature ${sigHex.slice(0, 16)}… (Ed25519, GSIC-GSEC-SIGN-V1)`);
  }
  if (file.verifySig !== null && pubkeyBytes) {
    const sig = hexToBytes(file.verifySig);
    const ok = sig !== null && (
      ed25519Verify(pubkeyBytes, fullSignMsg, sig) ||
      ed25519Verify(pubkeyBytes, chipSignMsg, sig)
    );
    verification = { signatureHex: file.verifySig, verified: ok };
    signatureVerified = ok;
    log(ok ? "verified" : "rejected",
      ok
        ? `signature VERIFIED for ${chipId} by identity "${file.identity?.name ?? "?"}" — the chip is what it claims to be`
        : `signature REJECTED for ${chipId} — the manifest does not match what "${file.identity?.name ?? "?"}" signed. Tampered, or signed by someone else.`);
  }

  /* ---- the signature gate ---- */
  if (file.requireSignature && signatureVerified !== true) {
    log("verdict", `verdict REFUSED — 'require signature' is in force and no valid signature exists. Zero cycles were spent.`, 0);
    return {
      ...empty,
      compiled: true,
      errors: [],
      policyName: file.policyName,
      subjectLabel: subject.label,
      chipName: chip.name,
      identity: pubkeyHexStr && file.identity ? { name: file.identity.name, publicKeyHex: pubkeyHexStr } : null,
      signing,
      verification,
      requireSignature: true,
      signatureVerified,
      capabilities: {
        pinsInCount: chip.pinsInCount, pinsOutCount: chip.pinsOutCount,
        inAllowed: inAllowedCount, outAllowed: outAllowedCount,
        inMask: `0x${(inMask >>> 0).toString(16)}`, outMask: `0x${(outMask >>> 0).toString(16)}`,
        uartAllowed: caps.uartAllowed,
        memRules: [...file.memRules].sort((a, b) => a.order - b.order).map((m) => ({ from: m.from, to: m.to, allow: m.allow })),
      },
      sandbox: {
        enabled: file.sandbox,
        allowed: [],
        denied: [],
        budgetCycles: file.xinsBudgetCycles,
        budgetEnergy: file.xinsBudgetEnergy,
        surfaces: { mem: file.xinsMem, pins: file.xinsPins, uart: file.xinsUart },
      },
      run: emptyRun,
      violations: [],
      audit,
      verdict: "REFUSED",
    };
  }

  /* ---- capability grant audit ---- */
  const grants: string[] = [];
  grants.push(`in pins ${inAllowedCount}/${chip.pinsInCount} granted`);
  grants.push(`out pins ${outAllowedCount}/${chip.pinsOutCount} granted`);
  grants.push(`uart ${caps.uartAllowed ? "granted" : "denied"}`);
  if (file.memRules.length > 0) {
    const denies = file.memRules.filter((m) => !m.allow);
    grants.push(`mem denies ${denies.length} region${denies.length === 1 ? "" : "s"}`);
  }
  log("grant", grants.join(" · "));

  /* ---- sandbox audit + allow sets ---- */
  const allowSet = new Set(file.xinsAllow.map((x) => x.name));
  if (file.sandbox) {
    log("sandbox",
      `sandbox xins — ${allowSet.size} of ${chip.extensions.size} extensions allowed` +
      (file.xinsBudgetCycles !== null ? ` · cycles <= ${file.xinsBudgetCycles}` : "") +
      (file.xinsBudgetEnergy !== null ? ` · energy <= ${file.xinsBudgetEnergy} nJ` : "") +
      ` · surfaces: mem ${file.xinsMem ? "open" : "DENIED"}, pins ${file.xinsPins ? "open" : "DENIED"}, uart ${file.xinsUart ? "open" : "DENIED"}`);
  }

  /* ---- the guarded run ---- */
  // Clone chip extensions so we can wrap GSL execute() with runtime capability enforcement
  const guardedExtensions = new Map<number, ExtensionDef>();
  let pendingXinsViolation: { mnemonic: string; rule: GsecViolation["rule"]; detail: string } | null = null;
  for (const [slot, ext] of chip.extensions.entries()) {
    if (ext.execute) {
      const origExec = ext.execute;
      guardedExtensions.set(slot, {
        ...ext,
        execute: (ctx) => {
          const wrappedCtx = {
            ...ctx,
            pinIn: (i: number) => {
              const p = i & 31;
              if (p < chip.pinsInCount && !caps.inAllowed[p] && !pendingXinsViolation) {
                pendingXinsViolation = {
                  mnemonic: `XINS ${ext.name}`,
                  rule: "pin-in",
                  detail: `extension ${ext.name} sampled input pin ${p} — not granted by the policy`,
                };
              }
              return ctx.pinIn(i);
            },
            setPinOut: (i: number, v: number | boolean) => {
              const p = i & 31;
              if (p < chip.pinsOutCount && !caps.outAllowed[p]) {
                if (!pendingXinsViolation) {
                  pendingXinsViolation = {
                    mnemonic: `XINS ${ext.name}`,
                    rule: "pin-out",
                    detail: `extension ${ext.name} drove output pin ${p} — not granted by the policy`,
                  };
                }
                return;
              }
              (ctx.setPinOut as (i: number, v: number | boolean) => void)(i, v);
            },
            readMem: (addr: number) => {
              if (!caps.memAllowed(addr) && !pendingXinsViolation) {
                pendingXinsViolation = {
                  mnemonic: `XINS ${ext.name}`,
                  rule: "mem",
                  detail: `extension ${ext.name} read word ${addr} — memory region denied by the policy`,
                };
              }
              return ctx.readMem(addr);
            },
            writeMem: (addr: number, val: number) => {
              if (!caps.memAllowed(addr)) {
                if (!pendingXinsViolation) {
                  pendingXinsViolation = {
                    mnemonic: `XINS ${ext.name}`,
                    rule: "mem",
                    detail: `extension ${ext.name} wrote word ${addr} — memory region denied by the policy`,
                  };
                }
                return;
              }
              ctx.writeMem(addr, val);
            },
            emitByte: (b: number) => {
              if (!caps.uartAllowed) {
                if (!pendingXinsViolation) {
                  pendingXinsViolation = {
                    mnemonic: `XINS ${ext.name}`,
                    rule: "uart",
                    detail: `extension ${ext.name} transmitted on the serial port — not granted by the policy`,
                  };
                }
                return;
              }
              ctx.emitByte(b);
            },
          };
          return origExec(wrappedCtx);
        },
      });
    } else {
      guardedExtensions.set(slot, ext);
    }
  }
  const guardedChip: ChipDefinition = { ...chip, extensions: guardedExtensions };

  const m = new Machine(guardedChip);
  m.load(asm.image, asm.entryAddr);
  const violations: GsecViolation[] = [];
  const INSTR_CAP = 2_000_000;
  let instr = 0;
  let windowed = false;

  const violation = (mnemonic: string, rule: GsecViolation["rule"], detail: string, pcOverride?: number): boolean => {
    const vPc = pcOverride ?? m.pc;
    violations.push({
      seq: seq,
      cycle: m.cycle,
      pc: vPc,
      mnemonic,
      rule,
      detail,
      action: file.violationAction,
    });
    log("violation", `${mnemonic} @${vPc} (cycle ${m.cycle}): ${detail} — action: ${file.violationAction}`, m.cycle);
    if (file.violationAction === "fault") {
      m.state = "fault";
      m.fault = `GSEC: ${detail}`;
      m.pc = vPc;
      // PC points back at the offending instruction, exactly like an ISA fault
    } else {
      log("safe-halt", `the machine was stopped safely (exit 253) — outputs frozen at their last legal state`, m.cycle);
      m.state = "halted";
      m.exitCode = 253;
    }
    return false;
  };

  /** Pre-decode the next instruction and enforce the policy BEFORE it runs. */
  const guard = (): boolean => {
    const fetchAddr = m.pc;
    const word = m.mem[m.pc & m.memAddrMax] >>> 0;
    const opcode = (word >>> 24) & 0xff;
    const def = BY_OPCODE[opcode];
    const inStaticCode = fetchAddr >= asm.entryAddr && fetchAddr < asm.entryAddr + asm.image.length;
    const hasTargetedCodeDeny = file.memRules.some(
      (r) => !r.allow && (r.from > 0 || r.to < 1024) && fetchAddr >= r.from && fetchAddr <= r.to,
    );
    if (!caps.memAllowed(fetchAddr) && (!inStaticCode || hasTargetedCodeDeny)) {
      return violation(def?.mnemonic ?? "FETCH", "mem", `fetch instruction at word ${fetchAddr} — memory region denied by the policy`);
    }
    if (!def) return true; // illegal opcodes fault inside the machine itself
    const immRaw = word & 0xffff;
    const simm = immRaw >= 0x8000 ? immRaw - 0x10000 : immRaw;

    switch (def.mnemonic) {
      case "PINW": {
        const p = immRaw & 31;
        if (p < chip.pinsOutCount && !caps.outAllowed[p]) {
          return violation("PINW", "pin-out", `drive output pin ${p} — not granted by the policy`);
        }
        return true;
      }
      case "PINWB": {
        for (let p = 0; p < chip.pinsOutCount; p++) {
          if (!caps.outAllowed[p]) {
            return violation("PINWB", "pin-out", `drive the whole output bank — pin ${p} is not granted by the policy`);
          }
        }
        return true;
      }
      case "PINR": {
        const p = immRaw & 31;
        if (p < chip.pinsInCount && !caps.inAllowed[p]) {
          return violation("PINR", "pin-in", `sample input pin ${p} — not granted by the policy`);
        }
        return true;
      }
      case "PINRB": {
        for (let p = 0; p < chip.pinsInCount; p++) {
          if (!caps.inAllowed[p]) {
            return violation("PINRB", "pin-in", `read the whole input bank — pin ${p} is not granted by the policy`);
          }
        }
        return true;
      }
      case "TXP":
        if (!caps.uartAllowed) return violation("TXP", "uart", `transmit on the serial port — not granted by the policy`);
        return true;
      case "RXP":
        if (!caps.uartAllowed) return violation("RXP", "uart", `receive from the serial port — not granted by the policy`);
        return true;
      case "LD": {
        const base = m.regs[(word >>> 16) & 0xf];
        const addr = (base + simm) | 0;
        if (!caps.memAllowed(addr)) return violation("LD", "mem", `load from word ${addr} — memory region denied by the policy`);
        return true;
      }
      case "ST": {
        const base = m.regs[(word >>> 16) & 0xf];
        const addr = (base + simm) | 0;
        if (!caps.memAllowed(addr)) return violation("ST", "mem", `store to word ${addr} — memory region denied by the policy`);
        return true;
      }
      case "PSH": {
        const addr = (m.regs[15] - 1) | 0;
        if (!caps.memAllowed(addr)) return violation("PSH", "mem", `push to word ${addr} — memory region denied by the policy`);
        return true;
      }
      case "POP": {
        if (!caps.memAllowed(m.regs[15])) return violation("POP", "mem", `pop from word ${m.regs[15]} — memory region denied by the policy`);
        return true;
      }
      case "XINS": {
        if (file.sandbox) {
          const xcode = (word >>> 20) & 0xf;
          const ext = chip.extensions.get(xcode);
          if (ext && !allowSet.has(ext.name)) {
            return violation("XINS", "xins-allow", `execute extension ${ext.name} (slot ${xcode}) — not in the sandbox allow-list`);
          }
        }
        return true;
      }
      default:
        return true;
    }
  };

  while (m.state === "running" && instr < INSTR_CAP) {
    if (m.cycle >= file.windowCycles) { windowed = true; break; }
    if (!guard()) break;
    const pcBefore = m.pc;
    pendingXinsViolation = null;
    const info = m.step();
    if (pendingXinsViolation !== null) {
      const pv: { mnemonic: string; rule: GsecViolation["rule"]; detail: string } = pendingXinsViolation;
      violation(pv.mnemonic, pv.rule, pv.detail, pcBefore);
      break;
    }
    if (!info.retired) break;
    instr++;
  }

  const txBytes = m.drainTx().length;
  const verdict: GsecRunResult["verdict"] =
    violations.length > 0 ? "VIOLATIONS" : "SECURE";
  log("verdict",
    `verdict ${verdict} — ${violations.length} violation${violations.length === 1 ? "" : "s"}, ` +
    `${m.instrRetired} instructions, ${m.cycle} cycles${windowed ? " (windowed)" : ""}`, m.cycle);

  /* ---- sandbox detail for the report ---- */
  const allowedExts: GsecRunResult["sandbox"]["allowed"] = [];
  const deniedExts: GsecRunResult["sandbox"]["denied"] = [];
  for (const ext of [...chip.extensions.values()].sort((a, b) => a.xcode - b.xcode)) {
    if (!file.sandbox || allowSet.has(ext.name)) {
      allowedExts.push({
        name: ext.name, slot: ext.xcode, cycles: ext.cycles, energy: ext.nanoJoules,
        reach: xinsReachOf(chip, ext),
      });
    } else {
      deniedExts.push({ name: ext.name, slot: ext.xcode });
    }
  }

  return {
    ok: verdict === "SECURE",
    compiled: true,
    errors: [],
    policyName: file.policyName,
    subjectLabel: subject.label,
    chipName: chip.name,
    identity: pubkeyHexStr && file.identity ? { name: file.identity.name, publicKeyHex: pubkeyHexStr } : null,
    signing,
    verification,
    requireSignature: file.requireSignature,
    signatureVerified,
    capabilities: {
      pinsInCount: chip.pinsInCount,
      pinsOutCount: chip.pinsOutCount,
      inAllowed: inAllowedCount,
      outAllowed: outAllowedCount,
      inMask: `0x${(inMask >>> 0).toString(16)}`,
      outMask: `0x${(outMask >>> 0).toString(16)}`,
      uartAllowed: caps.uartAllowed,
      memRules: [...file.memRules].sort((a, b) => a.order - b.order).map((r) => ({ from: r.from, to: r.to, allow: r.allow })),
    },
    sandbox: {
      enabled: file.sandbox,
      allowed: allowedExts,
      denied: deniedExts,
      budgetCycles: file.xinsBudgetCycles,
      budgetEnergy: file.xinsBudgetEnergy,
      surfaces: { mem: file.xinsMem, pins: file.xinsPins, uart: file.xinsUart },
    },
    run: {
      executed: true,
      halted: m.state === "halted",
      windowed,
      exitCode: m.exitCode,
      fault: m.fault,
      cycles: m.cycle,
      instr: m.instrRetired,
      txBytes,
    },
    violations,
    audit,
    verdict,
  };
}

/* ========================================================================== *
 *  The auto-policy generator — least privilege, written for you
 * ========================================================================== */

/**
 * Scans an assembled program image and generates the MINIMAL GSec policy that
 * lets it run: exactly the pins it drives/samples, the UART if it speaks, the
 * extensions it executes. Everything else stays dark. This is the Foundry's
 * "POLICY FOR EDITOR PROGRAM" button — capability analysis as a service.
 */
export function generatePolicyFor(gasm: string, programName = "editor program"): string {
  // assemble against any chip whose extension names resolve (symbolic XINS)
  let asm: AsmResult | null = null;
  let chip: ChipDefinition = pragatiG1();
  const candidates: (() => ChipDefinition)[] = [() => pragatiG1(), ...CHIP_ENTRIES.map((e) => e.make)];
  for (const make of candidates) {
    const c = make();
    const r = assemble(gasm, c.extNames);
    if (r.ok) { asm = r; chip = c; break; }
  }
  if (!asm) {
    return `# GSec — the program failed to assemble; no policy can be generated.\npolicy "${programName}"\nsubject gasm\n  HALT 0\nend`;
  }

  const inPins = new Set<number>();
  const outPins = new Set<number>();
  let uart = false;
  const exts = new Set<string>();

  for (const w of asm.image) {
    const word = w >>> 0;
    const opcode = (word >>> 24) & 0xff;
    const def = BY_OPCODE[opcode];
    if (!def) continue;
    const imm = word & 0xffff;
    switch (def.mnemonic) {
      case "PINR": inPins.add(imm & 31); break;
      case "PINW": outPins.add(imm & 31); break;
      case "PINRB": for (let i = 0; i < chip.pinsInCount; i++) inPins.add(i); break;
      case "PINWB": for (let i = 0; i < chip.pinsOutCount; i++) outPins.add(i); break;
      case "TXP":
      case "RXP": uart = true; break;
      case "XINS": {
        const ext = chip.extensions.get((word >>> 20) & 0xf);
        if (ext) exts.add(ext.name);
        break;
      }
      default: break;
    }
  }

  const ranges = (pins: Set<number>): string[] => {
    const sorted = [...pins].sort((a, b) => a - b);
    const out: string[] = [];
    let i = 0;
    while (i < sorted.length) {
      let j = i;
      while (j + 1 < sorted.length && sorted[j + 1] === sorted[j] + 1) j++;
      out.push(sorted[i] === sorted[j] ? `${sorted[i]}` : `${sorted[i]}..${sorted[j]}`);
      i = j + 1;
    }
    return out;
  };

  const lines: string[] = [];
  lines.push(`# GSec — auto-generated least-privilege policy for ${programName}.`);
  lines.push(`# The machine granted exactly what this program touches — nothing more.`);
  lines.push(`policy "${programName} · least privilege"`);
  lines.push("subject gasm");
  for (const l of gasm.split("\n")) lines.push(l);
  lines.push("end");
  if (chip.name !== "PRAGATI-G1") lines.push(`chip "${chip.name}"`);
  lines.push("");
  for (const r of ranges(inPins)) lines.push(`pin in ${r} allow`);
  for (const r of ranges(outPins)) lines.push(`pin out ${r} allow`);
  if (uart) lines.push("uart allow");
  if (exts.size > 0) {
    lines.push("");
    lines.push("sandbox xins");
    lines.push(`xins allow ${[...exts].sort().join(", ")}`);
  }
  lines.push("");
  lines.push("window 50000");
  return lines.join("\n") + "\n";
}

/* ========================================================================== *
 *  Samples — the SHIELD showcase policies
 * ========================================================================== */

export interface GsSample {
  id: string;
  name: string;
  blurb: string;
  tryIt: string;
  code: string;
}

export const GSEC_SAMPLES: GsSample[] = [
  {
    id: "least-privilege",
    name: "01 · The Least-Privilege Blinky",
    blurb: "The Iteration-1 blinky under GSec: the die starts dark, and the policy grants exactly one pin — OUT0. The busy-wait heart keeps beating, but it can never touch anything else.",
    tryIt: "Press RUN POLICY — verdict SECURE with 1/32 output pins granted. Then add 'pin in 5 allow' and a PINR somewhere, and watch the capability matrix light up.",
    code: `# GSec — the classic blinky, granted exactly what it needs.
# The die starts DARK: no pins, no UART, nothing.
# This program drives OUT0 forever — so it gets OUT0. Nothing else.

policy "blinky · least privilege"
subject program "blinky"

pin out 0 allow

window 8000
`,
  },
  {
    id: "tamper-proof",
    name: "02 · The Tamper-Proof Chip",
    blurb: "GAGAN-C1 — the founder's CMIO chip — verified with a pinned Ed25519 public key. The signature below is verifiable proof the chip manifest is exactly what 'foundry-alpha' signed. Require it, and a tampered chip refuses to run at all.",
    tryIt: "RUN POLICY — signature VERIFIED, verdict SECURE. Then press TAMPER SIGNATURE (or edit one hex character of the verify line by hand) — the signature dies and the run REFUSES at zero cycles.",
    code: `# GSec — a signed chip, gated on its own signature via public-key verification.
# Identity "foundry-alpha" pins its 32-byte Ed25519 public key (no private seed in source).
# The signature covers the canonical chip manifest (GSIC-CHIP-1).

policy "gagan-c1 · signed release"
subject gasm
  XINS SYNC, R1, R0, R0
  HALT 0
end
chip "GAGAN-C1"

identity "foundry-alpha" pubkey "dc139995df40060041c3f1879c81cb8b350ccb598b46dee3264269501e39987b"
verify "e2f47b86df946b66a3c7c2edb16b3b16d40905e6f1c199378dcb5a4a94bd6bacddf53f339a762fbb40977e1e18259f6146997bb20a93341c8949327b42842d08"
require signature
`,
  },
  {
    id: "sandbox",
    name: "03 · The Sandboxed Sensor Node",
    blurb: "The GAGAN-C1 extension pack behind bars: SYNC, PKTIN and ACTOUT are allowed under declared budgets; TELEM is not. The sandbox statically proves the allowed set never touches memory before a single cycle runs.",
    tryIt: "RUN POLICY — the sandbox card shows 3 allowed / 1 denied with reach flags. Then add 'xins allow TELEM' and use XINS TELEM — still SECURE. Remove it from the list and the violation fires mid-run.",
    code: `# GSec — the living instruction set, sandboxed.
# No extension runs unless allowed. Budgets cap declared cost.
# 'xins mem deny' is a static promise: allowed extensions never touch memory.

policy "sensor node · sandboxed"
subject gasm
  XINS SYNC, R1, R0, R0        ; align the cloud clock
  LDI  R2, 5
  XINS PKTIN, R3, R2, R0       ; burst-load one sensor packet
  LDI  R4, 42
  XINS ACTOUT, R0, R10, R4     ; drive the actuator bank, pattern 42
  LDI  R5, 1
  PINW R5, 0                   ; light the status LED
  HALT 0
end
chip "GAGAN-C1"

pin in 0..3 allow
pin out 0..5 allow

sandbox xins
xins allow SYNC, PKTIN, ACTOUT
xins budget cycles <= 4
xins budget energy <= 4
xins mem deny

window 5000
`,
  },
  {
    id: "violation",
    name: "04 · The Violation, Caught Live",
    blurb: "A program that reaches for pin 5 when the policy granted pin 0. The guard pre-decodes every instruction; the violation faults with the full audit trail — cycle, address, rule, action.",
    tryIt: "RUN POLICY — verdict VIOLATIONS with the fault at cycle 1. Then change 'on violation fault' to 'on violation halt' and watch the machine stop SAFELY (exit 253) instead.",
    code: `# GSec — a violation, caught in the act.
# The policy grants OUT0. The program drives OUT5 first.
# The guard sees it BEFORE it executes.

policy "the unauthorized pin"
subject gasm
  LDI  R1, 1
  PINW R1, 5        ; not granted — the shield fires here
  PINW R1, 0        ; granted — never reached
  HALT 0
end

pin out 0 allow
on violation fault
`,
  },
];
