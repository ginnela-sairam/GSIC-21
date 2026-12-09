/**
 * ============================================================================
 *  GSIC-21 · Iteration 10 "ENERGY" Verification Suite
 * ============================================================================
 *  GPower — Language #7 — proven:
 *    A. Diagnostics — the full GP-E catalog, with line numbers
 *    B. Budgets — kinds, pass/fail, margins, certification
 *    C. Accounting — totals cross-checked against a bare Machine run
 *    D. Breakdown — by mnemonic and by ISA category, summing to 100%
 *    E. Hot spots — ordering, counts, labels, GScript line mapping
 *    F. Idle detection — busy-waits found, work loops NOT flagged, SLEEP math
 *    G. Green classes — the ladder, the potential class, savings
 *    H. Windows — endless subjects, windowed runs
 *    I. Determinism — same profile, same numbers, forever
 *    J. Samples — the showcase profiles, end to end
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { compileGpower, runGpower, greenClassOf, GPOWER_SAMPLES } from "../src/lib/gsic/gpower";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { pragatiG1 } from "../src/lib/gsic/isa-spec";
import { PROGRAMS } from "../src/lib/gsic/programs";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function expectCode(name: string, source: string, code: string, line?: number): void {
  const r = compileGpower(source);
  const hit = !r.ok && r.errors.some((e) => e.code === code && (line === undefined || e.line === line));
  check(name, hit,
    r.ok ? "compiled but should have failed" : `got ${r.errors.map((e) => `${e.code}@${e.line}`).join(",")}`);
}

const TINY = `profile "tiny"\nsubject gasm\n  LDI R1, 5\n  HALT 0\nend`;

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 10 “ENERGY” — GPOWER VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · Diagnostics — the frozen GP-E catalog
 * ========================================================================= */
console.log("── A · Diagnostics ────────────────────────────────────────────");

expectCode("A1 bad character → GP-E01", `${TINY}\nbudget energy <= @`, "GP-E01", 6);
expectCode("A2 unterminated string → GP-E02", `profile "x\nsubject gasm\n  HALT 0\nend`, "GP-E02", 1);
expectCode("A3 malformed number → GP-E03", `${TINY}\nbudget energy <= 12x4`, "GP-E03", 6);
expectCode("A4 missing string → GP-E04", `profile 5\nsubject gasm\n  HALT 0\nend`, "GP-E04", 1);
expectCode("A5 unknown statement → GP-E05", `${TINY}\nfrobnicate 1`, "GP-E05", 6);
expectCode("A6 duplicate profile → GP-E06", `${TINY}\nprofile "again"`, "GP-E06", 6);
expectCode("A7 missing end → GP-E07", `profile "x"\nsubject gasm\n  HALT 0`, "GP-E07", 2);
expectCode("A8 unknown budget kind → GP-E08", `${TINY}\nbudget oomph <= 5`, "GP-E08", 6);
expectCode("A9 non-positive limit → GP-E09", `${TINY}\nbudget energy <= 0`, "GP-E09", 6);
expectCode("A10 threshold out of range → GP-E10", `${TINY}\nthreshold idle 1`, "GP-E10", 6);
expectCode("A11 report out of range → GP-E10", `${TINY}\nreport top 99`, "GP-E10", 6);
expectCode("A12 window out of range → GP-E10", `${TINY}\nwindow 1`, "GP-E10", 6);
expectCode("A13 no subject → GP-E11", `profile "x"\nbudget energy <= 5`, "GP-E11");
{
  const r = runGpower(`profile "x"\nsubject program "no-such"\nbudget energy <= 5`);
  check("A14 unknown program → GP-E13 at run", !r.compiled && r.errors.some((e) => e.code === "GP-E13"),
    JSON.stringify(r.errors));
}
{
  const r = runGpower(`profile "x"\nsubject gasm\n  FROB R1\nend\nbudget energy <= 5`);
  check("A15 broken subject → GP-E13", !r.compiled && r.errors.some((e) => e.code === "GP-E13"),
    JSON.stringify(r.errors));
}
{
  const r = compileGpower(TINY);
  check("A16 the tiny profile compiles", r.ok, JSON.stringify(r.errors));
  check("A17 diagnostics carry line numbers", (() => {
    const bad = compileGpower(`${TINY}\nbudget energy <= @`);
    return !bad.ok && bad.errors[0].line === 6;
  })());
}
{
  const r = compileGpower(`profile "x"\nsubject gasm\n  HALT 0\nend\nbudget energy <= 100\nbudget energy <= 200`);
  check("A18 duplicate budget kind → GP-E06", !r.ok && r.errors[0].code === "GP-E06",
    JSON.stringify(r.errors));
}

/* ========================================================================= *
 *  B · Budgets
 * ========================================================================= */
console.log("\n── B · Budgets ────────────────────────────────────────────────");

{
  // LDI(1nJ) + HALT(1nJ) = 2 nJ, 2 cycles, 2 instr, 1 nJ/instr
  const r = runGpower(`${TINY}\n\nbudget energy <= 2\nbudget cycles <= 2\nbudget nJ-per-instr <= 1.0`);
  check("B1 exact budgets pass", r.ok && r.budgets.length === 3 && r.budgets.every((b) => b.pass),
    JSON.stringify(r.budgets));
  check("B2 margins compute", r.budgets.every((b) => b.margin === 0), JSON.stringify(r.budgets.map((b) => b.margin)));
}
{
  const r = runGpower(`${TINY}\n\nbudget energy <= 1.5`);
  check("B3 an exceeded budget fails honestly", !r.ok && !r.budgets[0].pass && r.budgets[0].actual === 2 && r.budgets[0].margin === -0.5,
    JSON.stringify(r.budgets));
  check("B4 the certificate refuses", r.green.certified === false && r.green.note.includes("exceeded"), r.green.note);
}
{
  const r = runGpower(TINY);
  check("B5 no budgets → analysis-only, not certified", r.green.certified === false && r.green.note.includes("analysis-only"),
    r.green.note);
}
{
  const r = runGpower(`profile "d"\nsubject gasm\n  LDI R1, 5\n  HALT 0\nend\n\nbudget energy <= 2.5\nbudget cycles <= 2.5`);
  check("B6 decimal limits are accepted", r.ok && r.budgets.every((b) => b.pass), JSON.stringify(r.budgets));
}

/* ========================================================================= *
 *  C · Accounting — cross-check against a bare Machine run
 * ========================================================================= */
console.log("\n── C · Accounting ─────────────────────────────────────────────");

{
  // add2 cross-check: run the same program on a bare Machine and compare
  const prog = PROGRAMS.find((p) => p.id === "add2")!;
  const asm = assemble(prog.code);
  const m = new Machine(pragatiG1());
  m.load(asm.image, asm.entryAddr);
  m.runBatch(1_000_000);
  const bare = { cycle: m.cycle, ereg: Math.round(m.ereg * 100) / 100, instr: m.instrRetired };

  const r = runGpower(`profile "add2 cross-check"\nsubject program "add2"`);
  check("C1 cycles match a bare Machine run", r.totals.cycles === bare.cycle, `${r.totals.cycles} vs ${bare.cycle}`);
  check("C2 energy (EREG) matches a bare Machine run", r.totals.energy === bare.ereg, `${r.totals.energy} vs ${bare.ereg}`);
  check("C3 instructions match a bare Machine run", r.totals.instr === bare.instr, `${r.totals.instr} vs ${bare.instr}`);
  check("C4 halted flag set", r.totals.halted && !r.totals.windowed);
  check("C5 nJ/instr derived correctly", Math.abs(r.totals.nJPerInstr - r.totals.energy / r.totals.instr) < 0.01,
    String(r.totals.nJPerInstr));
  check("C6 nJ/cycle derived correctly", Math.abs(r.totals.nJPerCycle - r.totals.energy / r.totals.cycles) < 0.01,
    String(r.totals.nJPerCycle));
}
{
  // SLEEP energy accounting: SLEEP 100 = 100 cycles x 0.1 nJ = 10 nJ
  const r = runGpower(`profile "s"\nsubject gasm\n  SLEEP 100\n  HALT 0\nend`);
  check("C7 SLEEP billed at 0.1 nJ/cycle", r.totals.energy === 11 && r.totals.cycles === 101,
    `${r.totals.energy} nJ / ${r.totals.cycles} cycles`);
}

/* ========================================================================= *
 *  D · Breakdown
 * ========================================================================= */
console.log("\n── D · Breakdown ─────────────────────────────────────────────");

{
  const r = runGpower(`profile "b"\nsubject gasm\n  LDI R1, 3\n  MUL R2, R1, R1\n  MUL R3, R2, R1\n  HALT 0\nend`);
  const mul = r.byMnemonic.find((m) => m.mnemonic === "MUL");
  const ldi = r.byMnemonic.find((m) => m.mnemonic === "LDI");
  check("D1 mnemonic stats counted", mul !== undefined && mul.count === 2 && ldi?.count === 1, JSON.stringify(r.byMnemonic));
  check("D2 MUL costs 5 nJ each", mul?.nJ === 10, String(mul?.nJ));
  check("D3 MUL costs 3 cycles each", mul?.cycles === 6, String(mul?.cycles));
  const sum = r.byMnemonic.reduce((s, m) => s + m.nJ, 0);
  check("D4 mnemonic energy sums to the total", Math.abs(sum - r.totals.energy) < 0.05, `${sum} vs ${r.totals.energy}`);
  check("D5 categories sum to the total", Math.abs(r.byCategory.reduce((s, c) => s + c.nJ, 0) - r.totals.energy) < 0.05);
  const pctSum = Math.round(r.byCategory.reduce((s, c) => s + c.pctEnergy, 0));
  check("D6 category percentages close to 100", pctSum >= 99 && pctSum <= 101, String(pctSum));
  check("D7 byMnemonic sorted by energy (desc)", r.byMnemonic[0].mnemonic === "MUL", r.byMnemonic[0]?.mnemonic);
}
{
  const r = runGpower(`profile "b"\nsubject gasm\n  LDI R1, 3\n  HALT 0\nend`);
  check("D8 category names come from the ISA", r.byCategory.every((c) => c.category.length > 0));
}

/* ========================================================================= *
 *  E · Hot spots
 * ========================================================================= */
console.log("\n── E · Hot spots ─────────────────────────────────────────────");

{
  const r = runGpower(`profile "h"\nsubject gasm\n  LDI R2, 3\nloop:\n  DEC R2\n  JNZ loop\n  HALT 0\nend`);
  const hot = r.hot;
  check("E1 hot list respects report top (default 6)", hot.length <= 6);
  check("E2 the loop body dominates the hot list", hot[0].count === 3 && (hot[0].text.includes("DEC") || hot[0].text.includes("JNZ")),
    JSON.stringify(hot.map((h) => `${h.text} x${h.count}`)));
  check("E3 hot spots are sorted by count", hot.every((h, i) => i === 0 || hot[i - 1].count >= h.count));
  check("E4 disassembly resolves labels", hot.some((h) => h.text.includes("loop")), JSON.stringify(hot.map((h) => h.text)));
}
{
  const r = runGpower(`profile "h"\nsubject gscript\nx = 0\nwhile x < 3:\n    x = x + 1\nend\nreport top 2`);
  check("E5 GScript subjects map hot spots to source lines", r.hot.every((h) => h.gsLine !== null),
    JSON.stringify(r.hot.map((h) => h.gsLine)));
  check("E6 report top N limits the list", r.hot.length <= 2);
}

/* ========================================================================= *
 *  F · Idle detection — the honest detector
 * ========================================================================= */
console.log("\n── F · Idle detection ─────────────────────────────────────────");

{
  // a pure busy-wait: 200 iterations of DEC/JNZ = 400 cycles of nothing
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R2, 200\nwait:\n  DEC R2\n  JNZ wait\n  HALT 0\nend\nthreshold idle 40`);
  check("F1 busy-wait detected", r.idle.length === 1, JSON.stringify(r.idle));
  const loop = r.idle[0];
  check("F2 loop labeled by its head", loop?.label === "wait", loop?.label ?? "none");
  check("F3 loop cycles measured", loop?.cycles === 400, String(loop?.cycles));
  check("F4 loop energy measured", loop?.nJ === 400, String(loop?.nJ));
  check("F5 SLEEP replacement priced (400 x 0.1 = 40 nJ)", loop?.savedNJ === 360, String(loop?.savedNJ));
  check("F6 savings percentage honest", loop?.savedPct === 90, String(loop?.savedPct));
  check("F7 iterations counted", loop?.iterations === 200, String(loop?.iterations));
  check("F8 idle share of energy", r.idlePct > 95, String(r.idlePct));
}
{
  // a WORK loop that stores: never flagged
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R2, 200\n  LDI R3, 900\nfill:\n  ST R3, 0, R2\n  DEC R2\n  JNZ fill\n  HALT 0\nend\nthreshold idle 40`);
  check("F9 store loops are work, not idle", r.idle.length === 0, JSON.stringify(r.idle.map((l) => l.label)));
}
{
  // a loop that pushes stack: work, not idle (the add2 print_dec lesson)
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R2, 50\npush:\n  PSH R2\n  DEC R2\n  JNZ push\n  HALT 0\nend\nthreshold idle 40`);
  check("F10 stack traffic is work, not idle", r.idle.length === 0, JSON.stringify(r.idle.length));
}
{
  // a loop that loads memory: work, not idle (MMIO can change under you)
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R2, 50\n  LDI R3, 900\npoll:\n  LD R4, R3, 0\n  DEC R2\n  JNZ poll\n  HALT 0\nend\nthreshold idle 40`);
  check("F11 load loops are work, not idle", r.idle.length === 0, JSON.stringify(r.idle.length));
}
{
  // threshold discipline: a small wait below the threshold is not reported
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R2, 10\nwait:\n  DEC R2\n  JNZ wait\n  HALT 0\nend\nthreshold idle 40`);
  check("F12 waits below the threshold are ignored", r.idle.length === 0, String(r.idle.length));
}
{
  // nested delay loops merge into one region (the blinky shape)
  const r = runGpower(`profile "w"\nsubject program "blinky"\nwindow 6000\nthreshold idle 40`);
  check("F13 blinky's nested delays merge into one cluster", r.idle.length === 1, JSON.stringify(r.idle.map((l) => `${l.from}-${l.to}`)));
  check("F14 merged cluster saves ~90%", r.idle[0]?.savedPct > 85 && r.idle[0]?.savedPct < 95, String(r.idle[0]?.savedPct));
}
{
  // a SLEEP-based wait produces no idle findings — it is already green
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R1, 1\n  PINW R1, 0\n  SLEEP 500\n  HALT 0\nend\nthreshold idle 40`);
  check("F15 SLEEP waits are already green (no findings)", r.idle.length === 0);
}

/* ========================================================================= *
 *  G · Green classes
 * ========================================================================= */
console.log("\n── G · Green classes ──────────────────────────────────────────");

{
  check("G1 ladder A+++ at 0.1", greenClassOf(0.1) === "A+++");
  check("G2 ladder boundary A+++", greenClassOf(0.12) === "A+++");
  check("G3 ladder A++ at 0.15", greenClassOf(0.15) === "A++");
  check("G4 ladder A at 0.5", greenClassOf(0.5) === "A");
  check("G5 ladder B at 0.7", greenClassOf(0.7) === "B");
  check("G6 ladder C at 1.0 (active code)", greenClassOf(1.0) === "C");
  check("G7 ladder D at 1.3 (compute-heavy)", greenClassOf(1.3) === "D");
  check("G8 ladder E at 2.0", greenClassOf(2.0) === "E");
}
{
  // busy-wait subject: class C, potential A+++ after the SLEEP fix
  const r = runGpower(`profile "g"\nsubject gasm\n  LDI R2, 500\nwait:\n  DEC R2\n  JNZ wait\n  HALT 0\nend\nthreshold idle 40`);
  check("G9 busy-wait subject classes C", r.green.cls === "C", r.green.cls);
  check("G10 potential class after the fix is A+++", r.green.potentialCls === "A+++", r.green.potentialCls);
  check("G11 savings reported in nJ", r.green.savingsNJ > 0, String(r.green.savingsNJ));
  check("G12 idle share matches idle loops", r.green.idlePct > 95);
}
{
  // SLEEP-heavy subject earns A+++
  const r = runGpower(`profile "g"\nsubject gasm\n  SLEEP 1000\n  HALT 0\nend`);
  check("G13 sleep-heavy subject is A+++", r.green.cls === "A+++", `${r.green.cls} at ${r.totals.nJPerCycle}`);
}
{
  // division-heavy honest compute classes D/E, no false idle findings
  const r = runGpower(`profile "g"\nsubject gasm\n  LDI R1, 31337\n  LDI R5, 10\n  MOD R3, R1, R5\n  DIV R1, R1, R5\n  HALT 0\nend`);
  check("G14 compute-heavy code classes honestly (D or E)", r.green.cls === "D" || r.green.cls === "E", r.green.cls);
}

/* ========================================================================= *
 *  H · Windows
 * ========================================================================= */
console.log("\n── H · Windows ────────────────────────────────────────────────");

{
  const r = runGpower(`profile "w"\nsubject gasm\n  JMP 0\nend\nwindow 5000`);
  check("H1 endless subject windowed at N cycles", r.totals.windowed && r.totals.cycles >= 5000 && r.totals.cycles < 5200,
    String(r.totals.cycles));
  check("H2 windowed runs are not 'halted'", !r.totals.halted);
}
{
  const r = runGpower(`profile "w"\nsubject gasm\n  LDI R1, 1\n  HALT 0\nend\nwindow 5000`);
  check("H3 halting subjects stop before the window", r.totals.halted && r.totals.cycles < 5000);
}
{
  const r = runGpower(`profile "w"\nsubject gasm\n  HALT 0\nend`);
  check("H4 default window is 100000", (() => {
    // indirect: an endless subject with the default window lands near 100k
    const e = runGpower(`profile "w"\nsubject gasm\n  JMP 0\nend`);
    return e.totals.cycles >= 100000 && e.totals.cycles < 100200 && r.compiled;
  })(), String(r.totals.cycles));
}

/* ========================================================================= *
 *  I · Determinism
 * ========================================================================= */
console.log("\n── I · Determinism ────────────────────────────────────────────");

{
  const src = GPOWER_SAMPLES[0].code;
  const a = runGpower(src);
  const b = runGpower(src);
  check("I1 same profile → identical totals", a.totals.cycles === b.totals.cycles && a.totals.energy === b.totals.energy);
  check("I2 same profile → identical idle findings", JSON.stringify(a.idle) === JSON.stringify(b.idle));
  check("I3 same profile → identical hot list", JSON.stringify(a.hot) === JSON.stringify(b.hot));
  check("I4 same profile → identical certificate", JSON.stringify(a.green) === JSON.stringify(b.green));
}

/* ========================================================================= *
 *  J · Samples — end to end
 * ========================================================================= */
console.log("\n── J · Samples ────────────────────────────────────────────────");

{
  for (const s of GPOWER_SAMPLES) {
    const r = runGpower(s.code);
    check(`J·${s.id} sample profile certifies`, r.ok && r.compiled && r.green.certified,
      r.compiled ? `${r.green.note}; cls ${r.green.cls}` : JSON.stringify(r.errors));
  }
}
{
  const r = runGpower(GPOWER_SAMPLES[0].code);
  check("J4 busy-wait audit finds the delay cluster", r.idle.length === 1 && r.idle[0].savedPct > 80,
    `${r.idle.length} loops, ${r.idle[0]?.savedPct}%`);
  check("J5 audit upgrades C → A+++", r.green.cls === "C" && r.green.potentialCls === "A+++",
    `${r.green.cls} → ${r.green.potentialCls}`);
}
{
  const r = runGpower(GPOWER_SAMPLES[1].code);
  check("J6 GScript blinky earns an A-class", ["A+++", "A++", "A+", "A"].includes(r.green.cls), r.green.cls);
  check("J7 GScript blinky has zero idle findings", r.idle.length === 0, String(r.idle.length));
}

/* ========================================================================= *
 *  Summary
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  GPOWER: ${passed} passed, ${failures} failed`);
console.log("════════════════════════════════════════════════════════════════");
if (failures > 0) process.exit(1);
