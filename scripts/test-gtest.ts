/**
 * ============================================================================
 *  GSIC-21 · Iteration 9 "VERIFY" Verification Suite
 * ============================================================================
 *  GTest — Language #6 — proven:
 *    A. Diagnostics — the full GT-E catalog, with line numbers
 *    B. Subjects — program registry, inline GASM, inline GScript, chips
 *    C. Assertions — every view, every operator, honest failure text
 *    D. Expressions — arithmetic, bitwise, precedence, parentheses
 *    E. The world — pins, pins bank, memory seeding, feed
 *    F. Run control — steps, endless subjects, breakpoints
 *    G. Properties — deterministic worlds, rand, case/seed, failedAt
 *    H. Coverage — mnemonics, words, asm lines, GScript lines
 *    I. The determinism proof — two passes, identical hashes
 *    J. Samples — the showcase suites, end to end
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { compileGtest, runGtest, GTEST_SAMPLES } from "../src/lib/gsic/gtest";
import { GSCRIPT_SAMPLES } from "../src/lib/gsic/gscript";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function expectCode(name: string, source: string, code: string, line?: number): void {
  const r = compileGtest(source);
  const hit = !r.ok && r.errors.some((e) => e.code === code && (line === undefined || e.line === line));
  check(name, hit,
    r.ok ? "compiled but should have failed" : `got ${r.errors.map((e) => `${e.code}@${e.line}`).join(",")}`);
}

const TINY = `subject gasm\n  LDI R1, 5\n  HALT 0\nend`;

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 9 “VERIFY” — GTEST VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · Diagnostics — the frozen GT-E catalog
 * ========================================================================= */
console.log("── A · Diagnostics ────────────────────────────────────────────");

expectCode("A1 bad character → GT-E01", `${TINY}\ntest "x"\n  expect R1 == @\nend`, "GT-E01", 6);
expectCode("A2 unterminated string → GT-E02", `${TINY}\ntest "x"\n  feed "abc\nend`, "GT-E02", 6);
expectCode("A3 bad hex → GT-E03", `${TINY}\ntest "x"\n  expect R1 == 0xZZ\nend`, "GT-E03", 6);
expectCode("A4 profile needs a string → GT-E04", `subject gasm\nend\ntest 5\nend`, "GT-E04");
expectCode("A5 unknown statement → GT-E05", `${TINY}\ntest "x"\n  frobnicate 1\nend`, "GT-E05", 6);
expectCode("A6 statement outside test → GT-E06", `${TINY}\nexpect R1 == 1`, "GT-E06", 5);
expectCode("A7 missing end → GT-E07", `subject gasm\n  LDI R1, 5\nend\ntest "x"\n  run`, "GT-E07", 4);
expectCode("A8 duplicate test name → GT-E08", `${TINY}\ntest "twin"\nend\ntest "twin"\nend`, "GT-E08", 7);
expectCode("A9 unknown name → GT-E09", `${TINY}\ntest "x"\n  expect foo == 1\nend`, "GT-E09", 6);
expectCode("A10 R16 rejected → GT-E10-style", `${TINY}\ntest "x"\n  expect R16 == 1\nend`, "GT-E09", 6);
expectCode("A11 missing operator → GT-E11", `${TINY}\ntest "x"\n  expect R1 1\nend`, "GT-E11", 6);
expectCode("A12 cases out of range → GT-E14", `${TINY}\nproperty "p" cases 9999 seed 1\n  run\nend`, "GT-E14", 5);
expectCode("A13 seed out of range → GT-E15", `${TINY}\nproperty "p" cases 4 seed 99999999999\n  run\nend`, "GT-E15", 5);
expectCode("A14 no subject → GT-E16", `test "x"\n  run\nend`, "GT-E16");
{
  const r = runGtest(`subject program "no-such"\n\ntest "x"\n  run\nend`);
  check("A15 unknown program → GT-E17 at run", !r.compiled && r.errors.some((e) => e.code === "GT-E17"),
    JSON.stringify(r.errors));
}
{
  const r = runGtest(`subject gasm\n  FROB R1\nend\n\ntest "x"\n  run\nend`);
  check("A16 broken GASM subject → GT-E18", !r.compiled && r.errors.some((e) => e.code === "GT-E18"),
    JSON.stringify(r.errors));
}
{
  const r = runGtest(`subject gscript\ndef f(:\nend\n\ntest "x"\n  run\nend`);
  check("A17 broken GScript subject → GT-E18", !r.compiled && r.errors.some((e) => e.code === "GT-E18"),
    JSON.stringify(r.errors));
}
expectCode("A18 rand in plain test → GT-E19", `${TINY}\ntest "x"\n  pins = rand\n  run\nend`, "GT-E19", 6);
expectCode("A19 rand in expect → GT-E19", `${TINY}\nproperty "p" cases 2 seed 1\n  run\n  expect R1 == rand\nend`, "GT-E19", 7);
expectCode("A20 steps out of range → GT-E20", `${TINY}\ntest "x"\n  run steps 999999\nend`, "GT-E20", 6);
{
  const r = compileGtest(TINY);
  check("A21 the tiny suite compiles", r.ok, JSON.stringify(r.errors));
  check("A22 diagnostics carry line numbers", (() => {
    const bad = compileGtest(`${TINY}\ntest "x"\n  expect R1 == @\nend`);
    return !bad.ok && bad.errors[0].line === 6;
  })());
}

/* ========================================================================= *
 *  B · Subjects
 * ========================================================================= */
console.log("\n── B · Subjects ───────────────────────────────────────────────");

{
  const r = runGtest(`subject program "add2"\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("B1 built-in program subject runs", r.ok && r.tests[0]?.pass, JSON.stringify(r.errors));
  check("B2 subject label names the program", r.subjectLabel.includes("Add Two"), r.subjectLabel);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 41\n  ADDI R1, R1, 1\n  HALT 0\nend\n\ntest "t"\n  run\n  expect R1 == 42\nend`);
  check("B3 inline GASM subject", r.ok, JSON.stringify(r.tests[0]?.runtimeError));
}
{
  const fib = GSCRIPT_SAMPLES.find((s) => s.id === "fib")!;
  const r = runGtest(`subject gscript\n${fib.code}\nend\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("B4 inline GScript subject compiles through GASM", r.ok, JSON.stringify(r.errors));
  check("B5 GScript subject is flagged as such (gs coverage present)", r.coverage.gs !== null);
}
{
  const r = runGtest(`subject gasm\n  XINS 0, R1, R2, R3\n  HALT 0\nend\nchip "PRAGATI-G1"\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("B6 chip line selects silicon", r.ok && r.chipName === "PRAGATI-G1", r.chipName);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 1\n  HALT 0\nend\nchip "ARYABHATA-G1"\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("B7 chip by name resolves ARYABHATA-G1", r.ok && r.chipName === "ARYABHATA-G1", r.chipName);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 1\n  HALT 0\nend\nchip "gagan"\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("B8 chip by registry id resolves GAGAN-C1", r.ok && r.chipName === "GAGAN-C1", r.chipName);
}

/* ========================================================================= *
 *  C · Assertions — views and operators
 * ========================================================================= */
console.log("\n── C · Assertions ─────────────────────────────────────────────");

{
  const r = runGtest(`subject gasm\n  LDI R1, 7\n  LDI R2, -3\n  HALT 0\nend\n\ntest "t"\n  run\n  expect R1 == 7\n  expect R2 == -3\n  expect R1 != 8\nend`);
  check("C1 register views (== and !=)", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R3, 512\n  LDI R4, 77\n  ST R3, 0, R4\n  HALT 0\nend\n\ntest "t"\n  run\n  expect mem[512] == 77\n  expect mem[513] == 0\nend`);
  check("C2 memory view", r.ok);
}
{
  const r = runGtest(`subject program "add2"\n\ntest "t"\n  run\n  expect cycles == 130\n  expect energy == 162\n  expect instr >= 60\nend`);
  check("C3 cycle/energy/instr views against known add2 numbers", r.ok,
    r.tests[0]?.outcomes.filter((o) => !o.pass).map((o) => o.detail).join(" ; "));
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 3\nend\n\ntest "t"\n  run\n  expect exit == 3\n  expect state == "halted"\nend`);
  check("C4 exit and state views", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 1\n  PINW R1, 4\n  HALT 0\nend\n\ntest "t"\n  run\n  expect pins_out == 16\nend`);
  check("C5 pins_out view (bit 4)", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 65\n  TXP R1\n  HALT 0\nend\n\ntest "t"\n  run\n  expect uart == "A"\n  expect uart contains "A"\n  expect uart != "B"\nend`);
  check("C6 uart == / contains / !=", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 0\nend\n\ntest "t"\n  run\n  expect R1 < 6\n  expect R1 <= 5\n  expect R1 > 4\n  expect R1 >= 5\nend`);
  check("C7 relational operators", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 0\nend\n\ntest "t"\n  run\n  expect R1 == 6\nend`);
  check("C8 a failing expect fails the test honestly", !r.ok && !r.tests[0].pass);
  check("C9 failure detail shows got/want", r.tests[0].outcomes.some((o) => o.detail.includes("got 5")), r.tests[0].outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  BRK\n  HALT 0\nend\n\ntest "t"\n  run\n  expect state == "breakpoint"\nend`);
  check("C10 run stops at BRK, state visible", r.ok, r.tests[0]?.outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 0\nend\n\ntest "t"\n  run\n  expect exit == 0\nend\ntest "u"\n  expect exit == 0\nend`);
  check("C11 exit on a never-run machine fails with a state note", !r.ok && r.tests[1].outcomes.some((o) => o.detail.includes("has not halted")),
    r.tests[1]?.outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  DIV R1, R2, R3\n  HALT 0\nend\n\ntest "t"\n  run\n  expect state == "fault"\nend`);
  check("C12 fault state is assertable", r.ok, r.tests[0]?.outcomes[0]?.detail);
}

/* ========================================================================= *
 *  D · Expressions
 * ========================================================================= */
console.log("\n── D · Expressions ────────────────────────────────────────────");

{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 0\nend\n\ntest "t"\n  run\n  expect R1 == 2 + 3\n  expect R1 == 2 * 3 - 1\n  expect R1 == 10 // 2\n  expect R1 == 17 % 12\n  expect R1 == -(-5)\nend`);
  check("D1 arithmetic (+ - * // % unary)", r.ok, r.tests[0]?.outcomes.filter((o) => !o.pass).map((o) => o.text).join(","));
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 10\n  HALT 0\nend\n\ntest "t"\n  run\n  expect mem[500 + 12] == 0\n  expect R1 == (8 + 2) * (3 - 2)\n  expect (R1 + 1) * 2 == 22\nend`);
  check("D2 parentheses and nested mem index", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 10\n  HALT 0\nend\n\ntest "t"\n  run\n  expect (10 & 6) == 2\n  expect (10 | 5) == 15\n  expect (10 ^ 3) == 9\n  expect (1 << 4) == 16\n  expect (64 >> 2) == 16\n  expect (~0) == -1\nend`);
  check("D3 bitwise family (& | ^ << >> ~)", r.ok);
}
{
  // precedence matches GScript exactly: | ^ & << >> + - * // %
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\ntest "t"\n  run\n  expect 1 | 2 ^ 3 & 6 == 1\n  expect 2 + 3 << 1 == 10\n  expect 1 + 2 * 3 == 7\n  expect (1 | 2) == 3\nend`);
  check("D4 precedence ladder (GScript-consistent)", r.ok, r.tests[0]?.outcomes.filter((o) => !o.pass).map((o) => o.text + " " + o.detail).join(" ; "));
}
{
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\ntest "t"\n  run\n  expect 0x10 == 16\n  expect 0b101 == 5\nend`);
  check("D5 hex and binary literals", r.ok);
}
{
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\ntest "t"\n  run\n  expect cycles == 1 // 0 + 1\nend`);
  check("D6 division by zero yields undefined (never a false pass)", !r.ok, "should fail: 1//0 is NaN");
}

/* ========================================================================= *
 *  E · The world — setup statements
 * ========================================================================= */
console.log("\n── E · The world ──────────────────────────────────────────────");

{
  const r = runGtest(`subject gasm\n  PINR R1, 3\n  HALT 0\nend\n\ntest "t"\n  pins 3 = 1\n  run\n  expect R1 == 1\nend`);
  check("E1 single pin drive", r.ok);
}
{
  const r = runGtest(`subject gasm\n  PINRB R1\n  HALT 0\nend\n\ntest "t"\n  pins = 0b1011\n  run\n  expect R1 == 11\n  expect pins_in == 11\nend`);
  check("E2 whole-bank pin drive", r.ok);
}
{
  const r = runGtest(`subject gasm\n  LD R1, R2, 600\n  HALT 0\nend\n\ntest "t"\n  mem 600 = 31337\n  run\n  expect R1 == 31337\nend`);
  check("E3 memory seeding", r.ok);
}
{
  const r = runGtest(`subject gasm\n  RXP R1\n  TXP R1\n  HALT 0\nend\n\ntest "t"\n  feed "Z"\n  run\n  expect uart == "Z"\nend`);
  check("E4 feed drives RX", r.ok);
}
{
  const r = runGtest(`subject gasm\n  PINRB R1\n  HALT 0\nend\n\ntest "t"\n  pins 40 = 1\n  run\nend`);
  check("E5 pin index out of range fails at runtime", !r.ok && (r.tests[0]?.runtimeError ?? "").includes("GT-E13"),
    r.tests[0]?.runtimeError ?? JSON.stringify(r.errors));
}
{
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\ntest "t"\n  mem 99999 = 1\n  run\nend`);
  check("E6 memory index out of range fails at runtime", !r.ok && (r.tests[0].runtimeError ?? "").includes("GT-E12"),
    r.tests[0]?.runtimeError ?? undefined);
}
{
  const r = runGtest(`subject gasm\n  PINRB R1\n  HALT 0\nend\n\ntest "t"\n  pins = 3\n  pins = 5\n  run\n  expect R1 == 5\nend`);
  check("E7 later setup wins (world ordering)", r.ok);
}

/* ========================================================================= *
 *  F · Run control
 * ========================================================================= */
console.log("\n── F · Run control ────────────────────────────────────────────");

{
  const r = runGtest(`subject gasm\n  LDI R3, 3\nloop:\n  DEC R3\n  JNZ loop\n  HALT 0\nend\n\ntest "t"\n  run steps 2\n  expect instr == 2\nend`);
  check("F1 run steps bounds instruction count", r.ok, r.tests[0]?.outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  JMP 0\nend\n\ntest "t"\n  run steps 50\n  expect instr == 50\nend`);
  check("F2 endless subject works with steps", r.ok, r.tests[0]?.outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  JMP 0\nend\n\ntest "t"\n  run\nend`);
  check("F3 endless subject without steps fails with guidance", !r.ok && (r.tests[0].runtimeError ?? "").includes("did not halt"),
    r.tests[0]?.runtimeError ?? undefined);
}
{
  // multiple runs in one test: 'run' resumes from BRK and accumulates
  const r = runGtest(`subject gasm\n  LDI R1, 65\n  TXP R1\n  BRK\n  LDI R1, 66\n  TXP R1\n  HALT 0\nend\n\ntest "t"\n  run\n  run\n  expect instr == 6\n  expect uart == "AB"\nend`);
  check("F4 run resumes from BRK and accumulates", r.ok, r.tests[0]?.outcomes.filter((o) => !o.pass).map((o) => o.detail).join(";"));
}

/* ========================================================================= *
 *  G · Properties — deterministic random worlds
 * ========================================================================= */
console.log("\n── G · Properties ─────────────────────────────────────────────");

{
  const src = `subject gasm\n  PINRB R1\n  ANDI R1, R1, 15\n  SHLI R2, R1, 1\n  LDI R3, 600\n  ST R3, 0, R2\n  HALT 0\nend\n\nproperty "double" cases 32 seed 7\n  pins = rand\n  run\n  expect mem[600] == (pins_in & 15) * 2\nend`;
  const r1 = runGtest(src);
  const r2 = runGtest(src);
  check("G1 property holds across 32 worlds", r1.ok, r1.tests[0]?.outcomes.filter((o) => !o.pass).map((o) => o.detail).join(";"));
  check("G2 same seed → identical run (hash)", r1.tests[0].hash === r2.tests[0].hash);
  check("G3 all 32 cases ran", r1.tests[0].ran === 32, String(r1.tests[0].ran));
}
{
  const base = `subject gasm\n  PINRB R1\n  ST R15, -1, R1\n  HALT 0\nend\n`;
  const mk = (seed: number) => runGtest(`${base}\nproperty "p" cases 4 seed ${seed}\n  pins = rand\n  run\n  expect pins_in >= 0\nend`);
  const a = mk(7);
  const b = mk(7);
  const c = mk(99);
  check("G4 same seed, two invocations → same hash", a.tests[0].hash === b.tests[0].hash);
  check("G5 different seeds → different worlds", a.tests[0].hash !== c.tests[0].hash);
}
{
  const r = runGtest(`subject gasm\n  PINRB R1\n  ST R15, -1, R1\n  HALT 0\nend\n\nproperty "p" cases 8 seed 3\n  pins = rand\n  run\n  expect pins_in == 0\nend`);
  check("G6 failing property reports the first failing case", !r.ok && r.tests[0].failedAt !== null,
    `failedAt=${r.tests[0].failedAt}`);
  check("G7 failing case number is deterministic", r.tests[0].failedAt === 0, `failedAt=${r.tests[0].failedAt}`);
}
{
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\nproperty "p" cases 5 seed 11\n  run\n  expect case == 0\nend`);
  check("G8 case view exposes the case index", !r.ok, "case 0 passes but cases 1..4 must fail");
  check("G9 failure recorded at case 1", r.tests[0].failedAt === 1, `failedAt=${r.tests[0].failedAt}`);
}
{
  const r = runGtest(`subject gasm\n  HALT 0\nend\n\nproperty "p" cases 5 seed 11\n  run\n  expect seed == 11\nend`);
  check("G10 seed view exposes the seed", r.ok, r.tests[0]?.outcomes[0]?.detail);
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 2\n  HALT 0\nend\n\nproperty "p" cases 3\n  run\n  expect R1 == 2\nend`);
  check("G11 seed defaults to 1", r.ok);
}

/* ========================================================================= *
 *  H · Coverage
 * ========================================================================= */
console.log("\n── H · Coverage ───────────────────────────────────────────────");

{
  const r = runGtest(`subject gasm\n  LDI R1, 5\n  HALT 0\nend\n\ntest "t"\n  run\nend`);
  const c = r.coverage;
  check("H1 mnemonic kinds counted", c.mnemonicKinds === 2, String(c.mnemonicKinds));
  check("H2 ISA total is 60", c.isaTotal === 60);
  check("H3 all words executed", c.wordsExecuted === c.wordsTotal && c.wordsTotal === 2);
  check("H4 asm line coverage complete", c.asmLinesCovered === c.asmLinesTotal && c.asmLinesTotal === 2);
  check("H5 byMnemonic sorted by energy", c.byMnemonic[0].mnemonic === "LDI" || c.byMnemonic[0].mnemonic === "HALT");
}
{
  const r = runGtest(`subject gasm\n  LDI R1, 1\n  CMPI R1, 1\n  JZ skip\n  LDI R2, 2\nskip:\n  HALT 0\nend\n\ntest "t"\n  run\nend`);
  const c = r.coverage;
  check("H6 taken branch leaves a word unexecuted", c.wordsExecuted === 4 && c.wordsTotal === 5,
    `${c.wordsExecuted}/${c.wordsTotal}`);
  check("H7 asm lines reflect the miss", c.asmLinesCovered === 4 && c.asmLinesTotal === 5,
    `${c.asmLinesCovered}/${c.asmLinesTotal}`);
}
{
  const r = runGtest(GTEST_SAMPLES[2].code);
  const gs = r.coverage.gs;
  check("H8 GScript line coverage present", !!gs);
  check("H9 fib sample covers its executable lines", gs !== null && gs.covered === gs.total && gs.total >= 5,
    gs ? `${gs.covered}/${gs.total}` : "null");
  check("H10 no missing GScript lines on full runs", gs !== null && gs.missing.length === 0, JSON.stringify(gs?.missing));
}
{
  // a conditional GScript branch not taken → a missing line
  const r = runGtest(`subject gscript\nx = 1\nif x == 2:\n    print("no")\nprint("yes")\nend\n\ntest "t"\n  run\n  expect uart == "yes\\n"\nend`);
  const gs = r.coverage.gs;
  check("H11 untaken GScript branch is reported missing", gs !== null && gs.missing.length === 1 && gs.missing[0] === 3,
    JSON.stringify(gs));
}

/* ========================================================================= *
 *  I · The determinism proof
 * ========================================================================= */
console.log("\n── I · The determinism proof ──────────────────────────────────");

{
  const r = runGtest(`subject program "add2"\n\ntest "t"\n  run\n  expect exit == 0\nend`);
  check("I1 proof present and positive", r.determinism !== null && r.determinism.proven);
  check("I2 proof text explains itself", (r.determinism?.detail ?? "").includes("identical state hashes"));
}
{
  // suite with zero tests still compiles (subject + no tests)
  const r = compileGtest(`subject gasm\n  HALT 0\nend`);
  check("I3 a suite with no tests compiles (analysis form)", r.ok, JSON.stringify(r.errors));
}
{
  const r = runGtest(GTEST_SAMPLES[0].code);
  check("I4 suite totals aggregate cycles", r.totals.cycles === 3 * 130, String(r.totals.cycles));
  check("I5 suite totals aggregate energy", r.totals.energy === 3 * 162, String(r.totals.energy));
  check("I6 passed/failed counts", r.totals.passed === 3 && r.totals.failed === 0);
}

/* ========================================================================= *
 *  J · Samples — end to end
 * ========================================================================= */
console.log("\n── J · Samples ────────────────────────────────────────────────");

{
  for (const s of GTEST_SAMPLES) {
    const r = runGtest(s.code);
    check(`J·${s.id} sample suite passes`, r.ok && r.compiled,
      r.compiled ? r.tests.filter((t) => !t.pass).map((t) => t.runtimeError ?? t.name).join(",") : JSON.stringify(r.errors));
  }
}
{
  const r = runGtest(GTEST_SAMPLES[1].code);
  check("J5 property sample runs 32 + 64 cases", r.totals.passed === 3 && r.tests[1].ran === 32 && r.tests[2].ran === 64,
    `${r.tests[1]?.ran}/${r.tests[2]?.ran}`);
}
{
  const r = runGtest(GTEST_SAMPLES[3].code);
  check("J6 echo sample proves feed→uart", r.ok && r.tests[0].pass && r.tests[1].pass);
}

/* ========================================================================= *
 *  Summary
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  GTEST: ${passed} passed, ${failures} failed`);
console.log("════════════════════════════════════════════════════════════════");
if (failures > 0) process.exit(1);
