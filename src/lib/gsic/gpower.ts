/**
 * ============================================================================
 *  GSIC-21 · GPower — Language #7: Energy Budgets & Green Profiles
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  ITERATION 10 "ENERGY". EREG becomes a first-class optimization target:
 *
 *      profile "sensor node" on the blinky program
 *
 *      budget energy <= 25000
 *      budget cycles <= 200000
 *      threshold idle 40
 *
 *  The analyzer executes the subject ONCE with a full instruction trace and
 *  reports, honestly and deterministically:
 *
 *    · TOTALS      — cycles, EREG nano-joules, instructions, nJ/instr
 *    · BREAKDOWN   — energy by mnemonic and by ISA category
 *    · HOT SPOTS   — the addresses (and GScript lines) that burn the chip
 *    · IDLE LOOPS  — busy-wait clusters detected in the trace; each comes
 *      with a quantified SLEEP suggestion: the same wait at 10% energy
 *      (the ISA's SLEEP contract), in nano-joules and percent
 *    · BUDGETS     — pass/fail with margins
 *    · GREEN CLASS — an EU-style label (A+++ … E) from nJ per instruction,
 *      plus the POTENTIAL class after applying the SLEEP suggestions
 *
 *  Nothing is estimated from vibes: every number is measured from EREG,
 *  the architectural energy register. Same file, same numbers, forever.
 *  Diagnostics carry line numbers (GP-E01..GP-E14).
 * ============================================================================
 */

import { disassembleWord } from "./assembler";
import { BY_OPCODE, MACHINE, type ChipDefinition } from "./isa-spec";
import { Machine } from "./simulator";
import {
  loadSubject,
  resolveChip,
  type LoadedSubject,
  type SubjectDecl,
} from "./gtest";

/* ========================================================================== *
 *  Diagnostics — the frozen GPower catalog
 * ========================================================================== */

export interface GpError {
  line: number;
  code: string;
  message: string;
}

export const GP_ERRORS: Record<string, string> = {
  "GP-E01": "unrecognized token",
  "GP-E02": "unterminated string literal",
  "GP-E03": "malformed number",
  "GP-E04": "a string literal is required here",
  "GP-E05": "unknown statement",
  "GP-E06": "duplicate statement",
  "GP-E07": "missing 'end' for this block",
  "GP-E08": "unknown budget kind (energy | cycles | nJ-per-instr)",
  "GP-E09": "the limit must be a positive number",
  "GP-E10": "value out of range",
  "GP-E11": "no subject defined",
  "GP-E12": "unknown built-in program id",
  "GP-E13": "the subject failed to assemble or compile",
  "GP-E14": "the profile name is required",
};

/* ========================================================================== *
 *  AST
 * ========================================================================== */

export type BudgetKind = "energy" | "cycles" | "nJ-per-instr";

export interface GpBudget {
  kind: BudgetKind;
  limit: number;
  line: number;
}

export interface GpowerFile {
  profileName: string;
  subject: SubjectDecl;
  chipName: string | null;
  budgets: GpBudget[];
  idleThreshold: number;
  topN: number;
  windowCycles: number;
}

export interface GpowerCompileResult {
  ok: boolean;
  errors: GpError[];
  file: GpowerFile | null;
}

/* ========================================================================== *
 *  Parser — line oriented, raw subject blocks (same grammar as GTest)
 * ========================================================================== */

class GpSyntaxError extends Error {
  constructor(public line: number, public code: string, message: string) {
    super(message);
  }
}

function gpErr(line: number, code: string, extra = ""): never {
  throw new GpSyntaxError(line, code, `line ${line}: ${GP_ERRORS[code]}${extra ? " " + extra : ""}.`);
}

/** Tokenize one directive line: word, string, number, <= */
function gpLex(src: string, line: number): { kind: "word" | "string" | "number"; text: string; value?: number }[] {
  const toks: { kind: "word" | "string" | "number"; text: string; value?: number }[] = [];
  let i = 0;
  const s = src;
  while (i < s.length) {
    const ch = s[i];
    if (ch === " " || ch === "\t" || ch === "\r") { i++; continue; }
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
      if (!closed) gpErr(line, "GP-E02");
      toks.push({ kind: "string", text: out });
      i = j;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(s[i + 1] ?? ""))) {
      const neg = ch === "-";
      const numStart = neg ? i + 1 : i;
      const m = /^(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+(?:\.[0-9]+)?)/.exec(s.slice(numStart));
      if (!m) gpErr(line, "GP-E03", `'${s.slice(i, i + 4)}'`);
      // a number glued to identifier characters is malformed, not two tokens
      const after = s.slice(numStart + m[1].length, numStart + m[1].length + 1);
      if (/[A-Za-z0-9_]/.test(after) || m[1].length === 0) gpErr(line, "GP-E03", `'${neg ? "-" : ""}${m[1]}${after}'`);
      const rawV = m[1].startsWith("0x") || m[1].startsWith("0X") ? parseInt(m[1].slice(2), 16)
        : m[1].startsWith("0b") || m[1].startsWith("0B") ? parseInt(m[1].slice(2), 2)
        : parseFloat(m[1]);
      const v = neg ? -rawV : rawV;
      if (!Number.isFinite(v)) gpErr(line, "GP-E03", `'${neg ? "-" : ""}${m[1]}'`);
      const fullText = (neg ? "-" : "") + m[1];
      toks.push({ kind: "number", text: fullText, value: v });
      i += fullText.length;
      continue;
    }
    if (/[A-Za-z_]/.test(ch)) {
      const m = /^[A-Za-z_][A-Za-z0-9_-]*/.exec(s.slice(i))!;
      toks.push({ kind: "word", text: m[0] });
      i += m[0].length;
      continue;
    }
    if (ch === "<") {
      if (s[i + 1] !== "=") gpErr(line, "GP-E01", `'${ch}' — budgets use '<='`);
      toks.push({ kind: "word", text: "<=" });
      i += 2;
      continue;
    }
    gpErr(line, "GP-E01", `'${ch}'`);
  }
  return toks;
}

export function compileGpower(source: string): GpowerCompileResult {
  const lines = source.split("\n").map((t, i) => ({ n: i + 1, text: t }));
  let profileName: string | null = null;
  let subject: SubjectDecl | null = null;
  let chipName: string | null = null;
  const budgets: GpBudget[] = [];
  const budgetKinds = new Set<BudgetKind>();
  let idleThreshold = 40;
  let topN = 6;
  let windowCycles = 100_000;
  let hasThreshold = false;
  let hasTop = false;
  let hasWindow = false;

  try {
    let i = 0;
    while (i < lines.length) {
      const { n, text } = lines[i];
      const trimmed = text.trim();
      if (trimmed === "" || trimmed.startsWith("#")) { i++; continue; }
      const toks = gpLex(text, n);
      if (toks.length === 0) { i++; continue; }
      const head = toks[0];
      if (head.kind !== "word") gpErr(n, "GP-E05");
      switch (head.text) {
        case "profile": {
          if (profileName !== null) gpErr(n, "GP-E06", "— one profile per file");
          const arg = toks[1];
          if (arg && arg.kind !== "string") gpErr(n, "GP-E04");
          if (!arg || arg.text === "") gpErr(n, "GP-E14");
          if (toks.length > 2) gpErr(n, "GP-E05", "— nothing follows the profile name");
          profileName = arg.text;
          break;
        }
        case "subject": {
          if (subject) gpErr(n, "GP-E06", "— one subject per profile");
          const kind = toks[1];
          if (!kind || kind.kind !== "word") gpErr(n, "GP-E05", "— subject program | gasm | gscript");
          if (kind.text === "program") {
            const arg = toks[2];
            if (!arg || arg.kind !== "string") gpErr(n, "GP-E04");
            if (toks.length > 3) gpErr(n, "GP-E05");
            subject = { kind: "program", programId: arg.text, line: n };
          } else if (kind.text === "gasm" || kind.text === "gscript") {
            if (toks.length > 2) gpErr(n, "GP-E05", `— nothing follows 'subject ${kind.text}'`);
            const code: string[] = [];
            i++;
            while (i < lines.length && lines[i].text.trim() !== "end") {
              code.push(lines[i].text);
              i++;
            }
            if (i >= lines.length) gpErr(n, "GP-E07");
            subject = { kind: kind.text as "gasm" | "gscript", code: code.join("\n"), line: n };
          } else {
            gpErr(n, "GP-E05", `— unknown subject kind '${kind.text}'`);
          }
          break;
        }
        case "chip": {
          if (chipName !== null) gpErr(n, "GP-E06");
          const arg = toks[1];
          if (!arg || arg.kind !== "string") gpErr(n, "GP-E04");
          if (toks.length > 2) gpErr(n, "GP-E05");
          chipName = arg.text;
          break;
        }
        case "budget": {
          const kind = toks[1];
          if (!kind || kind.kind !== "word") gpErr(n, "GP-E08");
          const KINDS: Record<string, BudgetKind> = { energy: "energy", cycles: "cycles", "nJ-per-instr": "nJ-per-instr" };
          const k = KINDS[kind.text];
          if (!k) gpErr(n, "GP-E08", `('${kind.text}')`);
          const le = toks[2];
          if (!le || le.kind !== "word" || le.text !== "<=") gpErr(n, "GP-E01", "— budgets use '<='");
          const num = toks[3];
          if (!num || num.kind !== "number") gpErr(n, "GP-E03");
          if (num.value! <= 0 || !Number.isFinite(num.value!)) gpErr(n, "GP-E09");
          if (toks.length > 4) gpErr(n, "GP-E05");
          if (budgetKinds.has(k)) gpErr(n, "GP-E06", `— budget ${k}`);
          budgetKinds.add(k);
          budgets.push({ kind: k, limit: num.value!, line: n });
          break;
        }
        case "threshold": {
          if (hasThreshold) gpErr(n, "GP-E06");
          const kw = toks[1];
          if (!kw || kw.kind !== "word" || kw.text !== "idle") gpErr(n, "GP-E05", "— 'threshold idle N'");
          const num = toks[2];
          if (!num || num.kind !== "number") gpErr(n, "GP-E03");
          if (num.value! < 2 || num.value! > 1000000) gpErr(n, "GP-E10", "— idle thresholds are 2..1000000 cycles");
          if (toks.length > 3) gpErr(n, "GP-E05");
          idleThreshold = num.value!;
          hasThreshold = true;
          break;
        }
        case "report": {
          if (hasTop) gpErr(n, "GP-E06");
          const kw = toks[1];
          if (!kw || kw.kind !== "word" || kw.text !== "top") gpErr(n, "GP-E05", "— 'report top N'");
          const num = toks[2];
          if (!num || num.kind !== "number") gpErr(n, "GP-E03");
          if (num.value! < 1 || num.value! > 32) gpErr(n, "GP-E10", "— report tops are 1..32");
          if (toks.length > 3) gpErr(n, "GP-E05");
          topN = num.value!;
          hasTop = true;
          break;
        }
        case "window": {
          if (hasWindow) gpErr(n, "GP-E06");
          const num = toks[1];
          if (!num || num.kind !== "number") gpErr(n, "GP-E03");
          if (num.value! < 100 || num.value! > 2000000) gpErr(n, "GP-E10", "— windows are 100..2000000 cycles");
          if (toks.length > 2) gpErr(n, "GP-E05");
          windowCycles = num.value!;
          hasWindow = true;
          break;
        }
        default:
          gpErr(n, "GP-E05", `'${head.text}'`);
      }
      i++;
    }
    if (!profileName) gpErr(Math.max(1, lines.length), "GP-E14");
    if (!subject) gpErr(Math.max(1, lines.length), "GP-E11");
    return {
      ok: true,
      errors: [],
      file: { profileName, subject, chipName, budgets, idleThreshold, topN, windowCycles },
    };
  } catch (e) {
    if (e instanceof GpSyntaxError) {
      return { ok: false, errors: [{ line: e.line, code: e.code, message: e.message }], file: null };
    }
    return { ok: false, errors: [{ line: 0, code: "GP-E01", message: String(e) }], file: null };
  }
}

/* ========================================================================== *
 *  The profiler — one traced execution
 * ========================================================================== */

export interface MnemonicStat {
  mnemonic: string;
  count: number;
  cycles: number;
  nJ: number;
  pctEnergy: number;
}

export interface CategoryStat {
  category: string;
  count: number;
  cycles: number;
  nJ: number;
  pctEnergy: number;
}

export interface HotSpot {
  addr: number;
  count: number;
  cycles: number;
  nJ: number;
  text: string;
  gsLine: number | null;
}

export interface IdleLoop {
  from: number;
  to: number;
  label: string | null;
  iterations: number;
  cycles: number;
  nJ: number;
  sleepCycles: number;
  savedNJ: number;
  savedPct: number;
}

export interface BudgetResult {
  kind: BudgetKind;
  limit: number;
  actual: number;
  pass: boolean;
  margin: number;
}

export interface GreenCertificate {
  cls: string;
  potentialCls: string;
  nJPerInstr: number;
  nJPerCycle: number;
  potentialNJPerCycle: number;
  savingsNJ: number;
  savingsPct: number;
  idlePct: number;
  certified: boolean;
  note: string;
}

export interface GpowerRunResult {
  ok: boolean;
  compiled: boolean;
  errors: GpError[];
  profileName: string;
  subjectLabel: string;
  chipName: string;
  totals: {
    cycles: number;
    energy: number;
    instr: number;
    nJPerInstr: number;
    nJPerCycle: number;
    halted: boolean;
    windowed: boolean;
  };
  byMnemonic: MnemonicStat[];
  byCategory: CategoryStat[];
  hot: HotSpot[];
  idle: IdleLoop[];
  idleCycles: number;
  idleNJ: number;
  idlePct: number;
  budgets: BudgetResult[];
  green: GreenCertificate;
}

/**
 * EU-style program energy class from nano-joules per CYCLE — the price of
 * the chip's time. By ISA design an active cycle costs >= 1 nJ, so the
 * A-classes can only be earned one way: SLEEP discipline (0.1 nJ per idle
 * cycle). Green silicon is quiet silicon.
 */
export function greenClassOf(nJPerCycle: number): string {
  const e = nJPerCycle;
  if (e <= 0.12) return "A+++";
  if (e <= 0.2) return "A++";
  if (e <= 0.35) return "A+";
  if (e <= 0.6) return "A";
  if (e <= 0.9) return "B";
  if (e <= 1.2) return "C";
  if (e <= 1.6) return "D";
  return "E";
}

/**
 * Mnemonics with observable effects — a loop containing them is doing WORK,
 * not waiting: stores, stack traffic, loads (memory or MMIO can change under
 * you), the world's outputs, extensions and calls. Only pure
 * register/branch loops qualify as idle waits.
 */
const SIDE_EFFECTS = new Set(["ST", "LD", "PSH", "POP", "TXP", "PINW", "PINWB", "XINS", "CALL"]);

/** Mnemonics that close loops (all conditional/unconditional jumps). */
function isJump(mnemonic: string): boolean {
  return mnemonic === "JMP" || mnemonic.startsWith("JZ") || mnemonic.startsWith("JN") ||
    mnemonic.startsWith("JG") || mnemonic.startsWith("JL") || mnemonic.startsWith("JC");
}

export function runGpower(source: string): GpowerRunResult {
  const empty: GpowerRunResult = {
    ok: false, compiled: false, errors: [], profileName: "?", subjectLabel: "?", chipName: "?",
    totals: { cycles: 0, energy: 0, instr: 0, nJPerInstr: 0, nJPerCycle: 0, halted: false, windowed: false },
    byMnemonic: [], byCategory: [], hot: [], idle: [], idleCycles: 0, idleNJ: 0, idlePct: 0,
    budgets: [],
    green: { cls: "?", potentialCls: "?", nJPerInstr: 0, nJPerCycle: 0, potentialNJPerCycle: 0, savingsNJ: 0, savingsPct: 0, idlePct: 0, certified: false, note: "not compiled" },
  };
  const c = compileGpower(source);
  if (!c.ok || !c.file) return { ...empty, errors: c.errors };
  const file = c.file;

  const subject: LoadedSubject = loadSubject(file.subject, file.chipName);
  if (!subject.ok || !subject.asm) {
    return { ...empty, errors: [{ line: file.subject.line, code: "GP-E13", message: `line ${file.subject.line}: ${subject.error?.message}` }] };
  }
  const asm = subject.asm;

  /* ---- one traced execution ---- */
  const m = new Machine(subject.chip);
  m.load(asm.image, asm.entryAddr);

  const addrStat = new Map<number, { count: number; cycles: number; nJ: number }>();
  const mnemStat = new Map<string, MnemonicStat>();
  const catStat = new Map<string, CategoryStat>();
  const backwardBranches: { at: number; to: number }[] = [];
  let windowed = false;

  const INSTR_CAP = 2_000_000;
  let instr = 0;
  while (m.state === "running" && instr < INSTR_CAP) {
    if (m.cycle >= file.windowCycles) { windowed = true; break; }
    const pc0 = m.pc;
    const e0 = m.ereg;
    const info = m.step();
    if (!info.retired) break;
    instr++;
    const dE = Math.round((m.ereg - e0) * 100) / 100;
    const a = addrStat.get(pc0) ?? { count: 0, cycles: 0, nJ: 0 };
    a.count++; a.cycles += info.cycles; a.nJ = Math.round((a.nJ + dE) * 100) / 100;
    addrStat.set(pc0, a);
    const def = BY_OPCODE[info.opcode];
    if (def) {
      const ms = mnemStat.get(def.mnemonic) ?? { mnemonic: def.mnemonic, count: 0, cycles: 0, nJ: 0, pctEnergy: 0 };
      ms.count++; ms.cycles += info.cycles; ms.nJ = Math.round((ms.nJ + dE) * 100) / 100;
      mnemStat.set(def.mnemonic, ms);
      const cs = catStat.get(def.category) ?? { category: def.category, count: 0, cycles: 0, nJ: 0, pctEnergy: 0 };
      cs.count++; cs.cycles += info.cycles; cs.nJ = Math.round((cs.nJ + dE) * 100) / 100;
      catStat.set(def.category, cs);
      if (isJump(def.mnemonic)) {
        const word = m.mem[pc0] >>> 0;
        const target = word & 0xffff;
        if (target <= pc0) backwardBranches.push({ at: pc0, to: target });
      }
    }
  }

  const totalNJ = Math.round(m.ereg * 100) / 100;
  const totalCycles = m.cycle;
  const totalInstr = m.instrRetired;
  const nJPerInstr = totalInstr > 0 ? Math.round((totalNJ / totalInstr) * 1000) / 1000 : 0;
  const nJPerCycle = totalCycles > 0 ? Math.round((totalNJ / totalCycles) * 1000) / 1000 : 0;

  for (const ms of mnemStat.values()) ms.pctEnergy = totalNJ > 0 ? Math.round((ms.nJ / totalNJ) * 1000) / 10 : 0;
  for (const cs of catStat.values()) cs.pctEnergy = totalNJ > 0 ? Math.round((cs.nJ / totalNJ) * 1000) / 10 : 0;
  const byMnemonic = [...mnemStat.values()].sort((a, b) => b.nJ - a.nJ || b.count - a.count);
  const byCategory = [...catStat.values()].sort((a, b) => b.nJ - a.nJ);

  /* ---- hot spots ---- */
  const inImage = (addr: number) => addr >= asm.entryAddr && addr < asm.entryAddr + asm.image.length;
  const gsLineOf = (addr: number): number | null => {
    if (!subject.gsLineByAsmLine) return null;
    const asmLine = asm.lineByAddr[addr];
    if (asmLine === undefined) return null;
    const g = subject.gsLineByAsmLine[asmLine];
    return g === undefined ? null : g;
  };
  const hot: HotSpot[] = [...addrStat.entries()]
    .filter(([addr]) => inImage(addr))
    .sort((a, b) => b[1].count - a[1].count || a[0] - b[0])
    .slice(0, file.topN)
    .map(([addr, st]) => ({
      addr,
      count: st.count,
      cycles: st.cycles,
      nJ: st.nJ,
      text: disassembleWord(m.mem[addr] >>> 0, asm.symbols, subject.chip.extNames),
      gsLine: gsLineOf(addr),
    }));

  /* ---- idle loop detection ---- */
  // cluster backward branch records into merged regions
  interface Region { from: number; to: number; hits: number; }
  const regions: Region[] = [];
  for (const b of backwardBranches) {
    const hit = regions.find((r) => b.to >= r.from && b.to <= r.to && b.at >= r.from && b.at <= r.to);
    if (hit) {
      hit.from = Math.min(hit.from, b.to);
      hit.to = Math.max(hit.to, b.at);
      hit.hits++;
    } else {
      regions.push({ from: b.to, to: b.at, hits: 1 });
    }
  }
  // merge until stable
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < regions.length; i++) {
      for (let j = i + 1; j < regions.length; j++) {
        const a = regions[i], b = regions[j];
        if (a.from <= b.to && b.from <= a.to) {
          a.from = Math.min(a.from, b.from);
          a.to = Math.max(a.to, b.to);
          a.hits += b.hits;
          regions.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }

  const idle: IdleLoop[] = [];
  for (const r of regions) {
    if (r.hits < 2) continue;
    let cycles = 0;
    let nJ = 0;
    let hasEffect = false;
    let allInImage = true;
    for (let addr = r.from; addr <= r.to; addr++) {
      if (!inImage(addr)) { allInImage = false; break; }
      const st = addrStat.get(addr);
      if (st) { cycles += st.cycles; nJ += st.nJ; }
      const def = BY_OPCODE[(m.mem[addr] >>> 24) & 0xff];
      if (def && SIDE_EFFECTS.has(def.mnemonic)) hasEffect = true;
    }
    if (!allInImage || hasEffect) continue;
    if (cycles < file.idleThreshold) continue;
    nJ = Math.round(nJ * 100) / 100;
    const sleepCycles = Math.max(1, Math.round(cycles));
    // the ISA contract: SLEEP n advances n cycles at 0.1 nJ each — nothing else
    const sleepNJ = sleepCycles * MACHINE.sleepNanoJoules;
    const savedNJ = Math.round((nJ - sleepNJ) * 100) / 100;
    if (savedNJ <= 0) continue;
    // a human label for the loop head, if the subject defines one
    let label: string | null = null;
    for (const [name, addr] of Object.entries(asm.symbols)) {
      if (addr === r.from && !name.startsWith("__gs_")) { label = name; break; }
    }
    idle.push({
      from: r.from,
      to: r.to,
      label,
      iterations: r.hits,
      cycles,
      nJ,
      sleepCycles,
      savedNJ,
      savedPct: Math.round((savedNJ / nJ) * 1000) / 10,
    });
  }
  idle.sort((a, b) => b.savedNJ - a.savedNJ);
  const idleCycles = idle.reduce((s, l) => s + l.cycles, 0);
  const idleNJ = Math.round(idle.reduce((s, l) => s + l.nJ, 0) * 100) / 100;
  const idlePct = totalNJ > 0 ? Math.round((idleNJ / totalNJ) * 1000) / 10 : 0;

  /* ---- budgets ---- */
  const budgets: BudgetResult[] = file.budgets.map((b) => {
    const actual = b.kind === "energy" ? totalNJ : b.kind === "cycles" ? totalCycles : nJPerInstr;
    const pass = actual <= b.limit;
    return {
      kind: b.kind,
      limit: b.limit,
      actual: Math.round(actual * 100) / 100,
      pass,
      margin: Math.round((b.limit - actual) * 100) / 100,
    };
  });

  /* ---- green certificate ---- */
  const savingsNJ = Math.round(idle.reduce((s, l) => s + l.savedNJ, 0) * 100) / 100;
  const potentialNJ = Math.max(0, Math.round((totalNJ - savingsNJ) * 100) / 100);
  const potentialPerCycle = totalCycles > 0 ? Math.round((potentialNJ / totalCycles) * 1000) / 1000 : 0;
  const cls = greenClassOf(nJPerCycle);
  const potentialCls = greenClassOf(potentialPerCycle);
  const certified = budgets.length > 0 && budgets.every((b) => b.pass);
  const note = budgets.length === 0
    ? "analysis-only profile — add a budget line to certify"
    : certified
      ? `all ${budgets.length} budget${budgets.length === 1 ? "" : "s"} hold — certified green`
      : `${budgets.filter((b) => !b.pass).length} budget${budgets.filter((b) => !b.pass).length === 1 ? "" : "s"} exceeded`;

  return {
    ok: c.ok && certified,
    compiled: true,
    errors: [],
    profileName: file.profileName,
    subjectLabel: subject.label,
    chipName: subject.chip.name,
    totals: {
      cycles: totalCycles,
      energy: totalNJ,
      instr: totalInstr,
      nJPerInstr,
      nJPerCycle,
      halted: m.state === "halted",
      windowed,
    },
    byMnemonic,
    byCategory,
    hot,
    idle,
    idleCycles,
    idleNJ,
    idlePct,
    budgets,
    green: {
      cls,
      potentialCls,
      nJPerInstr,
      nJPerCycle,
      potentialNJPerCycle: potentialPerCycle,
      savingsNJ,
      savingsPct: totalNJ > 0 ? Math.round((savingsNJ / totalNJ) * 1000) / 10 : 0,
      idlePct,
      certified,
      note,
    },
  };
}

/* ========================================================================== *
 *  Samples — the green showcase profiles
 * ========================================================================== */

export interface GpSample {
  id: string;
  name: string;
  blurb: string;
  tryIt: string;
  code: string;
}

export const GPOWER_SAMPLES: GpSample[] = [
  {
    id: "blinky-detector",
    name: "01 · The Busy-Wait Detector",
    blurb: "The Iteration-1 blinky, profiled: its hand-written delay loops burn full-price cycles while waiting. GPower finds them and prices the SLEEP fix.",
    tryIt: "Press ANALYZE — then read the idle-loop report: every delay cluster comes with the nano-joules a SLEEP would save.",
    code: `# GPower — find the busy-waits in the classic blinky.

profile "blinky · busy-wait audit"
subject program "blinky"

window 120000
threshold idle 40
report top 6

budget energy <= 125000
budget cycles <= 125000
`,
  },
  {
    id: "gscript-green",
    name: "02 · GScript Is Greener",
    blurb: "The same blinky written in GScript — its sleep() maps to the SLEEP instruction, waiting at 10% energy. The class ladder tells the story.",
    tryIt: "ANALYZE this, then the blinky audit above: two programs, one job, two energy classes. High-level code, greener silicon.",
    code: `# GPower — the GScript blinky waits at 10% energy.

profile "blinky · the green rewrite"
subject gscript
state = 0
while True:
    pin_write(0, state)
    state = 1 - state
    sleep(120)
end

window 40000
report top 6

budget energy <= 8500
budget cycles <= 42000
`,
  },
  {
    id: "add2-certificate",
    name: "03 · A Certified Green Program",
    blurb: "Add-Two earns its label: three budgets — energy, cycles and nano-joules per instruction — all holding with margin to spare.",
    tryIt: "ANALYZE and watch the certificate go green; then tighten a budget to 100 and see certification fail honestly.",
    code: `# GPower — a certified green program.

profile "add2 · certified"
subject program "add2"

budget energy <= 1000
budget cycles <= 400
budget nJ-per-instr <= 2.7

report top 5
`,
  },
];
