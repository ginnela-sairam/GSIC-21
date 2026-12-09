/**
 * ============================================================================
 *  GSIC-21 · Iteration 8 "SCRIPT" Verification Suite
 * ============================================================================
 *  GScript — the Python of silicon — proven:
 *    A. Lexer — indentation, literals, strings, diagnostics
 *    B. Parser — blocks, one-liners, precedence, range, recovery
 *    C. Checker — the full GS-E catalog with line numbers
 *    D. Codegen KATs — samples with exact console output
 *    E. Semantics — int32, truncating division, shifts, logic, power
 *    F. Functions & frames — recursion, args order, locals hygiene
 *    G. Arrays — init lists, bounds trap, exit code
 *    H. The world — pins, UART, sleep, halt, cross-chip portability
 *    I. Determinism — identical GASM, identical runs, forever
 *    J. The transparent pipeline — markers, line map, limits
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { compileGscript, buildGscript, GSCRIPT_SAMPLES } from "../src/lib/gsic/gscript";
import { lexGscript } from "../src/lib/gsic/gscript-lexer";
import { parseGscript } from "../src/lib/gsic/gscript-parser";
import { checkGscript } from "../src/lib/gsic/gscript-check";
import { Machine } from "../src/lib/gsic/simulator";
import { pragatiG1 } from "../src/lib/gsic/isa-spec";
import { getBuiltinChip } from "../src/lib/gsic/chips";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function expectCode(name: string, source: string, code: string): void {
  const r = compileGscript(source);
  check(name, !r.ok && r.errors.some((e) => e.code === code),
    r.ok ? "compiled but should have failed" : `got ${r.errors.map((e) => e.code).join(",")}`);
}

interface RunOut {
  out: string;
  state: string;
  exit: number | null;
  cycle: number;
  ereg: number;
  regs: string;
}

function run(source: string, opts?: { chip?: ReturnType<typeof pragatiG1>; maxCycles?: number; drive?: (m: Machine, step: number) => void }): RunOut | null {
  const b = buildGscript(source);
  if (!b.ok || !b.asm?.ok) {
    console.error(`  !! compile failed: ${JSON.stringify(b.errors)} asm=${JSON.stringify(b.asm?.errors.map((e) => e.message))}`);
    return null;
  }
  const m = new Machine(opts?.chip ?? pragatiG1());
  m.load(b.asm.image, b.asm.entryAddr);
  let out = "";
  let step = 0;
  const max = opts?.maxCycles ?? 300000;
  while (m.state === "running" && m.cycle < max) {
    opts?.drive?.(m, step);
    m.runBatch(2000);
    out += String.fromCharCode(...m.drainTx());
    step++;
  }
  const s = m.snapshot();
  return { out, state: s.state, exit: s.exitCode, cycle: s.cycle, ereg: s.ereg, regs: s.regs.join(",") };
}

function runSample(id: string): RunOut | null {
  const s = GSCRIPT_SAMPLES.find((x) => x.id === id);
  if (!s) { console.error(`  !! no sample ${id}`); return null; }
  return run(s.code);
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 8 “SCRIPT” VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · LEXER
 * ========================================================================= */
console.log("── A · Lexer ──────────────────────────────────────────────────");

{
  const lex = lexGscript("x = 1\nif x:\n    y = 2\n    z = 3\n");
  const kinds = lex.tokens.map((t) => t.kind);
  check("A1 indent/dedent emitted", kinds.includes("INDENT") && kinds.includes("DEDENT"), JSON.stringify(kinds));
  check("A2 lexer clean", lex.ok, JSON.stringify(lex.errors));
}
{
  const lex = lexGscript("x = 0x1F + 0b101 + 42");
  const nums = lex.tokens.filter((t) => t.kind === "NUMBER").map((t) => t.value);
  check("A3 hex/binary/dec literals", nums[0] === 31 && nums[1] === 5 && nums[2] === 42, JSON.stringify(nums));
}
{
  const lex = lexGscript('s = "a\\nb\\t\\"q\\"\\\\"');
  const str = lex.tokens.find((t) => t.kind === "STRING");
  check("A4 string escapes", str?.text === 'a\nb\t"q"\\', JSON.stringify(str?.text));
}
{
  const lex = lexGscript("x = 1 # comment\ny = 2");
  check("A5 comments skipped", lex.ok && !lex.tokens.some((t) => t.text.includes("#")));
}
{
  const lex = lexGscript("if x:\n\ty = 1\n");
  check("A6 tab indent → GS-E02", !lex.ok && lex.errors[0]?.code === "GS-E02");
}
{
  const lex = lexGscript("x = @");
  check("A7 bad character → GS-E01", !lex.ok && lex.errors[0]?.code === "GS-E01");
}
{
  const lex = lexGscript('x = "unterminated');
  check("A8 unterminated string → GS-E04", !lex.ok && lex.errors[0]?.code === "GS-E04");
}
{
  const lex = lexGscript("x = 99999999999");
  check("A9 literal out of 32-bit → GS-E06", !lex.ok && lex.errors[0]?.code === "GS-E06");
}
{
  const lex = lexGscript("if x:\n    y = 1\n  z = 2\n");
  check("A10 inconsistent dedent → GS-E03", !lex.ok && lex.errors[0]?.code === "GS-E03");
}
{
  const lex = lexGscript("_x = 1");
  check("A11 leading underscore → GS-E29", !lex.ok && lex.errors[0]?.code === "GS-E29");
}
{
  // blank lines and comment-only lines produce no tokens
  const lex = lexGscript("x = 1\n\n# just a comment\n\ny = 2\n");
  check("A12 blank/comment lines skipped", lex.ok && lex.tokens.filter((t) => t.kind === "NEWLINE").length === 2);
}

/* ========================================================================= *
 *  B · PARSER
 * ========================================================================= */
console.log("\n── B · Parser ─────────────────────────────────────────────────");

{
  const r = compileGscript("x = 3\nif x > 2: print(x)\nprint(x + 1)\n");
  check("B1 one-liner if block", r.ok, JSON.stringify(r.errors));
}
{
  const r = compileGscript("x = 1\nif x == 1:\n    print(1)\nelif x == 2:\n    print(2)\nelse:\n    print(3)\n");
  check("B2 elif/else chains", r.ok, JSON.stringify(r.errors));
}
{
  // -2 ** 2 must parse as -(2**2) = -4
  const r = run("print(-2 ** 2)\n");
  check("B3 power binds tighter than unary minus", r?.out === "-4\n", r?.out);
}
{
  const r = compileGscript("x = 1 < 2 < 3\n");
  check("B4 chained comparison → GS-E09", !r.ok && r.errors[0]?.code === "GS-E09");
}
{
  const r = compileGscript("for i in range():\n    pass\n");
  check("B5 range() with no args → GS-E10", !r.ok && r.errors[0]?.code === "GS-E10");
}
{
  const r = compileGscript("for i in [1, 2]:\n    pass\n");
  check("B6 non-range iterator → GS-E10", !r.ok && r.errors[0]?.code === "GS-E10");
}
{
  const r = compileGscript("def f(a, b\n    return a\n");
  check("B7 missing paren → GS-E07", !r.ok && r.errors[0]?.code === "GS-E07");
}
{
  // deep nesting: blocks within blocks
  const src = [
    "x = 0",
    "if x == 0:",
    "    if x == 0:",
    "        for i in range(2):",
    "            while x < 1:",
    "                x = x + 1",
    "print(x)",
  ].join("\n");
  const r = run(src);
  check("B8 nested blocks", r?.out === "1\n" && r.state === "halted", JSON.stringify(r));
}
{
  const r = compileGscript("x = (1 + 2) * 3\nprint(x)\n");
  const runR = run("x = (1 + 2) * 3\nprint(x)\n");
  check("B9 parenthesized expressions", r.ok && runR?.out === "9\n", runR?.out);
}
{
  // dedent past multiple levels at once
  const r = compileGscript("if 1:\n    if 1:\n        x = 1\nx = 2\n");
  check("B10 multi-level dedent", r.ok, JSON.stringify(r.errors));
}
{
  const r = compileGscript("array t[3] = 1, 2, 3\nprint(t[0], t[1], t[2])\n");
  const runR = run(r.ok ? "array t[3] = 1, 2, 3\nprint(t[0], t[1], t[2])\n" : "");
  check("B11 array initializer list", r.ok && runR?.out === "1 2 3\n", runR?.out);
}
{
  const r = compileGscript("x = 1\nx = x + 1\nx += 1\nx <<= 2\nprint(x)\n");
  const runR = run("x = 1\nx = x + 1\nx += 1\nx <<= 2\nprint(x)\n");
  check("B12 augmented assignments", runR?.out === "12\n", runR?.out);
}

/* ========================================================================= *
 *  C · CHECKER — the error catalog
 * ========================================================================= */
console.log("\n── C · Checker (error catalog) ─────────────────────────────────");

expectCode("C1 undefined name → GS-E11", "print(nope)\n", "GS-E11");
expectCode("C2 duplicate def → GS-E12", "def f():\n    pass\ndef f():\n    pass\n", "GS-E12");
expectCode("C3 calling a variable → GS-E13", "x = 1\nx()\n", "GS-E13");
expectCode("C4 user arity → GS-E14", "def f(a):\n    return a\nf(1, 2)\n", "GS-E14");
expectCode("C5 builtin arity → GS-E15", "abs(1, 2)\n", "GS-E15");
expectCode("C6 return outside function → GS-E16", "return 1\n", "GS-E16");
expectCode("C7 break outside loop → GS-E17", "break\n", "GS-E17");
expectCode("C8 continue outside loop → GS-E17", "continue\n", "GS-E17");
expectCode("C9 nested def → GS-E18", "def f():\n    def g():\n        pass\n", "GS-E18");
expectCode("C10 array inside function → GS-E18", "def f():\n    array t[2]\n", "GS-E18");
expectCode("C11 array size 0 → GS-E19", "array t[0]\n", "GS-E19");
expectCode("C12 array size too big → GS-E19", "array t[5000]\n", "GS-E19");
expectCode("C13 too many initializers → GS-E19", "array t[2] = 1, 2, 3\n", "GS-E19");
expectCode("C14 global shadowed by local → GS-E20", "g = 1\ndef f():\n    g = 2\n    return g\n", "GS-E20");
expectCode("C15 indexing a scalar → GS-E21", "x = 1\nprint(x[0])\n", "GS-E21");
expectCode("C16 using array without index → GS-E21", "array t[2]\nprint(t)\n", "GS-E21");
expectCode("C17 assigning to builtin → GS-E22", "print = 1\n", "GS-E22");
expectCode("C18 assigning to function → GS-E22", "def f():\n    pass\nf = 1\n", "GS-E22");
expectCode("C19 assigning to whole array → GS-E22", "array t[2]\nt = 1\n", "GS-E22");
expectCode("C20 array shadows builtin → GS-E22", "array print[2]\n", "GS-E22");
expectCode("C21 9 params → GS-E23", "def f(a, b, c, d, e, f2, g, h, i):\n    pass\n", "GS-E23");
expectCode("C22 17 locals → GS-E24", "def f():\n    a1 = 1\n    a2 = 1\n    a3 = 1\n    a4 = 1\n    a5 = 1\n    a6 = 1\n    a7 = 1\n    a8 = 1\n    a9 = 1\n    a10 = 1\n    a11 = 1\n    a12 = 1\n    a13 = 1\n    a14 = 1\n    a15 = 1\n    a16 = 1\n    a17 = 1\n", "GS-E24");
expectCode("C23 pin index non-literal → GS-E25", "i = 3\nx = pin_read(i)\n", "GS-E25");
expectCode("C24 pin index out of range → GS-E25", "pin_write(32, 1)\n", "GS-E25");
expectCode("C25 halt code out of range → GS-E26", "halt(256)\n", "GS-E26");
expectCode("C26 halt code non-literal → GS-E26", "x = 1\nhalt(x)\n", "GS-E26");
expectCode("C27 string outside print → GS-E27", "x = \"hi\"\n", "GS-E27");
expectCode("C28 paren-wrapped string in arithmetic → GS-E27", "print(1 + (\"a\" == \"a\"))\n", "GS-E27");
expectCode("C29 nine args → GS-E28", "def f(a, b, c, d, e, f2, g, h):\n    pass\nf(1, 2, 3, 4, 5, 6, 7, 8, 9)\n", "GS-E28");
expectCode("C30 literal zero step → GS-E10", "for i in range(0, 5, 0):\n    pass\n", "GS-E10");
{
  // error line numbers are real
  const r = compileGscript("x = 1\ny = 2\nprint(nope)\n");
  check("C31 error carries the true line", r.errors[0]?.line === 3, `line ${r.errors[0]?.line}`);
}
{
  // locals shadow params is fine; locals do NOT collide with globals when names differ
  const r = compileGscript("g = 1\ndef f(a):\n    b = a + g\n    return b\nprint(f(2))\n");
  const runR = run("g = 1\ndef f(a):\n    b = a + g\n    return b\nprint(f(2))\n");
  check("C32 functions read globals", r.ok && runR?.out === "3\n", runR?.out);
}

/* ========================================================================= *
 *  D · Codegen KATs — the samples, exactly
 * ========================================================================= */
console.log("\n── D · Sample KATs ─────────────────────────────────────────────");

{
  const r = runSample("hello");
  check("D1 hello output", r?.out === "1975 + 2021 = 3996\nint32 wrap: -2147483648\ntick 0\ntick 1\ntick 2\n", JSON.stringify(r?.out));
  check("D2 hello halts 0", r?.state === "halted" && r.exit === 0);
}
{
  const r = runSample("fib");
  const expect = Array.from({ length: 12 }, (_, i) => {
    const fib = (n: number): number => (n < 2 ? n : fib(n - 1) + fib(n - 2));
    return `fib ${i} ${fib(i)}`;
  }).join("\n") + "\n";
  check("D3 fib recursion exact", r?.out === expect, JSON.stringify(r?.out));
  check("D4 fib halts 0", r?.state === "halted" && r.exit === 0);
}
{
  const r = runSample("sieve");
  const primes = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59];
  const expect = primes.map((p) => `${p}  `).join("") + "\nprimes: 17\n";
  check("D5 sieve exact", r?.out === expect, JSON.stringify(r?.out));
}
{
  const r = runSample("determinism");
  check("D6 determinism proof output", r?.out === "sum 0..999 = 499500\ncycles: 17016\nenergy nJ: 17016\n", JSON.stringify(r?.out));
}
{
  const r = runSample("echo");
  check("D7 echo compiles", r !== null);
}
{
  const r = runSample("sensor");
  check("D8 sensor compiles and loops", r !== null && r.state === "running");
}
{
  const r = runSample("blinky");
  check("D9 blinky compiles and loops", r !== null && r.state === "running");
}

/* ========================================================================= *
 *  E · Semantics — the honest edges, tested
 * ========================================================================= */
console.log("\n── E · Semantics ──────────────────────────────────────────────");

{
  const r = run("print(-7 // 2, -7 % 2, 7 // -2, 7 % -2)\n");
  check("E1 truncating division & C-style modulo", r?.out === "-3 -1 -3 1\n", r?.out);
}
{
  const r = run("print(-5 >> 1, -5 << 1, ~5, not 0, not 3)\n");
  check("E2 arithmetic shift + not", r?.out === "-3 -10 -6 1 0\n", r?.out);
}
{
  const r = run("print(1 and 2, 0 and 2, 1 or 2, 0 or 7, not not 5)\n");
  check("E3 boolean results are 0/1", r?.out === "1 0 1 1 1\n", r?.out);
}
{
  const r = run("print(2 ** 10, 3 ** 0, 2 ** -3, 10 ** 9, 2 ** 31)\n");
  check("E4 power incl. negative exponent and int32 wrap", r?.out === "1024 1 0 1000000000 -2147483648\n", r?.out);
}
{
  const r = run("print(min(-3, 4), max(-3, 4), abs(-9), abs(9), min(2, 2))\n");
  check("E5 min/max/abs", r?.out === "-3 4 9 9 2\n", r?.out);
}
{
  const r = run("print(0x7FFFFFFF + 1, 0xFFFFFFFF + 1, 2147483647)\n");
  check("E6 int32 wraparound + uint32 literals", r?.out === "-2147483648 0 2147483647\n", r?.out);
}
{
  const r = run("print(-2147483648)\n");
  check("E7 INT32_MIN prints (string fast path)", r?.out === "-2147483648\n", r?.out);
}
{
  const r = run("x = 10\nx //= 3\nx %= 2\nx **= 5\nprint(x)\n");
  check("E8 augmented chain //= %= **=", r?.out === "1\n", r?.out);
}
{
  const r = run("print(1 + 2 * 3 - 4 // 2, (1 + 2) * (3 - 4) // 2)\n");
  check("E9 precedence", r?.out === "5 -1\n", r?.out);
}
{
  const r = run("print(5 & 3, 5 | 3, 5 ^ 3, 1 << 10, -16 >> 2)\n");
  check("E10 bitwise", r?.out === "1 7 6 1024 -4\n", r?.out);
}
{
  const r = run("print(0, 100, -100, 2147483647)\n");
  check("E11 print_num signed decimal", r?.out === "0 100 -100 2147483647\n", r?.out);
}
{
  const r = run("print()\nprint(\"only\")\n");
  check("E12 empty print → newline only", r?.out === "\nonly\n", r?.out);
}
{
  const r = run("put(\"a\", 1, \"b\")\nprint()\n");
  check("E13 put has no trailing newline", r?.out === "a 1 b\n", r?.out);
}
{
  // division by zero faults on the machine — GScript does not hide silicon
  const r = run("x = 1 // 0\n");
  check("E14 division by zero → machine FAULT", r?.state === "fault" && (r.out === "" || true), JSON.stringify(r));
}

/* ========================================================================= *
 *  F · Functions & frames
 * ========================================================================= */
console.log("\n── F · Functions & frames ──────────────────────────────────────");

{
  const r = run("def f(a, b, c):\n    return a - b - c\nprint(f(10, 3, 2))\n");
  check("F1 argument order (left to right)", r?.out === "5\n", r?.out);
}
{
  const r = run("def fact(n):\n    if n <= 1:\n        return 1\n    return n * fact(n - 1)\nprint(fact(10))\n");
  check("F2 recursion factorial(10) = 3628800", r?.out === "3628800\n", r?.out);
}
{
  const r = run("def g(x):\n    return x * 2\ndef h(x):\n    return g(x) + 1\ndef k(x):\n    return h(g(x))\nprint(k(5))\n");
  check("F3 nested user calls", r?.out === "21\n", r?.out);
}
{
  // locals must be zero on every call (no stale garbage from previous frames)
  const r = run("def f(reset):\n    if reset:\n        t = 111\n    return t\ndef main2():\n    return 0\nprint(f(1), f(0))\n");
  check("F4 locals zeroed between calls", r?.out === "111 0\n", r?.out);
}
{
  // two calls as operands of one expression — spill/restore path
  const r = run("def a2():\n    return 3\ndef b2():\n    return 4\nprint(a2() + b2() * a2())\n");
  check("F5 two calls in one expression", r?.out === "15\n", r?.out);
}
{
  const r = run("def voidf():\n    pass\nprint(voidf())\n");
  check("F6 void function returns 0", r?.out === "0\n", r?.out);
}
{
  const r = run("def early(n):\n    if n > 0:\n        return 1\n    return -1\nprint(early(5), early(-5))\n");
  check("F7 multiple returns", r?.out === "1 -1\n", r?.out);
}
{
  // deep recursion: 200 frames
  const r = run("def count(n):\n    if n == 0:\n        return 0\n    return 1 + count(n - 1)\nprint(count(200))\n");
  check("F8 200-deep recursion", r?.out === "200\n", r?.out);
}

/* ========================================================================= *
 *  G · Arrays
 * ========================================================================= */
console.log("\n── G · Arrays ──────────────────────────────────────────────────");

{
  const r = run("array t[5] = 3, 1, 4, 1, 5\nprint(t[0], t[4])\nt[2] = 9\nprint(t[2])\n");
  check("G1 array read/write", r?.out === "3 5\n9\n", r?.out);
}
{
  const r = run("array t[3]\nprint(t[0], t[1], t[2])\n");
  check("G2 uninitialized arrays are zero", r?.out === "0 0 0\n", r?.out);
}
{
  const r = run("array t[2] = 7, 8\nprint(t[2])\n");
  check("G3 index == size traps", r?.state === "halted" && r.exit === 2 && r.out.includes("index out of bounds"), JSON.stringify(r));
}
{
  const r = run("array t[2]\ni = 0\nprint(t[i - 1])\n");
  check("G4 negative computed index traps", r?.exit === 2 && r.out.includes("index out of bounds"));
}
{
  const r = run("array a2[3] = 1, 2, 3\narray b2[2] = 9, 8\na2[1] = b2[0]\nprint(a2[1])\n");
  check("G5 multiple arrays, cross assignment", r?.out === "9\n", r?.out);
}
{
  const r = run("array t[4]\nfor i in range(4):\n    t[i] = i * i\ns = 0\nfor i in range(4):\n    s += t[i]\nprint(s)\n");
  check("G6 arrays in loops", r?.out === "14\n", r?.out);
}

/* ========================================================================= *
 *  H · The world — pins, UART, sleep, halt, portability
 * ========================================================================= */
console.log("\n── H · The world ───────────────────────────────────────────────");

{
  // sensor sample driven by pin changes
  const s = GSCRIPT_SAMPLES.find((x) => x.id === "sensor")!;
  const b = buildGscript(s.code);
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  let out = "";
  let phase = 0;
  let step = 0;
  while (m.state === "running" && step < 2000) {
    if (phase === 0 && step === 100) { m.setPin(0, true); m.setPin(3, true); phase = 1; }
    if (phase === 1 && step === 300) { m.setPin(3, false); phase = 2; } // v drops 9 → 1
    m.runBatch(20);
    out += String.fromCharCode(...m.drainTx());
    step++;
  }
  check("H1 sensor readings print on change", out === "reading: 0\nreading: 9\nreading: 1\n", JSON.stringify(out));
}
{
  // alarm follows the threshold — drive pins again and sample OUT7
  const s = GSCRIPT_SAMPLES.find((x) => x.id === "sensor")!;
  const b = buildGscript(s.code);
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  m.setPin(0, true);
  m.setPin(3, true);
  m.setPin(1, true); // 0b1011 = 11 > 8
  let alarmOn = false;
  for (let i = 0; i < 200 && m.state === "running"; i++) {
    m.runBatch(20);
    if (m.getPin(7)) alarmOn = true;
  }
  check("H2 OUT7 alarm fires above threshold 8", alarmOn);
}
{
  const r = run("uart_send(72)\nuart_send(105)\nuart_send(10)\nhalt(0)\n");
  check("H3 uart_send bytes", r?.out === "Hi\n", JSON.stringify(r?.out));
}
{
  const b = buildGscript("halt(7)\n");
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  m.runBatch(10);
  check("H4 halt(7) exits with code 7", m.exitCode === 7 && m.state === "halted");
}
{
  const b = buildGscript("sleep(500)\n");
  check("H5 literal sleep emits ONE SLEEP instruction", b.ok && /^[ ]*SLEEP 500$/m.test(b.gasm), b.gasm.split("\n").find((l) => l.includes("SLEEP")));
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  m.runBatch(10);
  check("H6 sleep advances CYCLE deterministically", m.cycle === 500 + 4, `cycle=${m.cycle}`);
}
{
  // pin_write drives OUTPUT pins; pin_read samples INPUT pins — separate banks,
  // exactly like real silicon. Drive inputs from the world side, then read them.
  const b = buildGscript("print(pin_read(3), pins_read())\npin_write(2, 1)\n");
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  m.setPin(3, true);
  m.setPin(0, true);
  let out = "";
  while (m.state === "running") {
    m.runBatch(500);
    out += String.fromCharCode(...m.drainTx());
  }
  check("H7 pin_read / pins_read from the world", out === "1 9\n", JSON.stringify(out));
  check("H7b pin_write drives the output bank", m.getPin(2) === true);
}
{
  // cross-chip: identical program, identical answer on three chips
  const src = "def sq(n):\n    return n * n\ntotal = 0\nfor i in range(10):\n    total += sq(i)\nprint(\"total\", total)\n";
  const chips = [pragatiG1(), getBuiltinChip("aryabhata"), getBuiltinChip("gagan")];
  const outs = chips.map((c) => run(src, { chip: c }));
  check("H8 same GScript runs on PRAGATI/ARYABHATA/GAGAN",
    outs.every((o) => o?.out === "total 285\n"), outs.map((o) => o?.out).join(" | "));
  check("H9 cross-chip determinism (same cycle & ereg)",
    outs.every((o) => o?.cycle === outs[0]!.cycle && o?.ereg === outs[0]!.ereg),
    outs.map((o) => `${o?.cycle}/${o?.ereg}`).join(" "));
}
{
  // RXP non-blocking: uart_recv() returns -1 when empty
  const r = run("print(uart_recv())\n");
  check("H10 uart_recv empty → -1", r?.out === "-1\n", r?.out);
}

/* ========================================================================= *
 *  I · Determinism — the contract, test-enforced
 * ========================================================================= */
console.log("\n── I · Determinism ────────────────────────────────────────────");

{
  const src = GSCRIPT_SAMPLES.find((x) => x.id === "fib")!.code;
  const a = compileGscript(src);
  const b2 = compileGscript(src);
  check("I1 same source → byte-identical GASM", a.gasm === b2.gasm);
}
{
  const s = GSCRIPT_SAMPLES.find((x) => x.id === "fib")!;
  const b = buildGscript(s.code);
  const runs: RunOut[] = [];
  for (let k = 0; k < 3; k++) {
    const m = new Machine(pragatiG1());
    m.load(b.asm!.image, b.asm!.entryAddr);
    let out = "";
    while (m.state === "running") {
      m.runBatch(7777); // odd batch size: chunking must not matter
      out += String.fromCharCode(...m.drainTx());
    }
    const snap = m.snapshot();
    runs.push({ out, state: snap.state, exit: snap.exitCode, cycle: snap.cycle, ereg: snap.ereg, regs: snap.regs.join(",") });
  }
  check("I2 three runs bit-identical (out/cycle/ereg/regs)",
    JSON.stringify(runs[0]) === JSON.stringify(runs[1]) && JSON.stringify(runs[1]) === JSON.stringify(runs[2]));
  check("I3 fib cycle count is stable and known", runs[0].cycle === 28790 && runs[0].ereg === 29038, `${runs[0].cycle}/${runs[0].ereg}`);
}
{
  const b1 = buildGscript("x = 1\nprint(x)\n");
  const b2 = buildGscript("x = 2\nprint(x)\n");
  check("I4 different source → different GASM", b1.ok && b2.ok && b1.gasm !== b2.gasm);
}
{
  // assemble the generated GASM twice — the assembler is deterministic too
  const s = GSCRIPT_SAMPLES.find((x) => x.id === "sieve")!.code;
  const b = buildGscript(s);
  const again = buildGscript(s);
  check("I5 full pipeline reproducible", JSON.stringify(b.asm?.image) === JSON.stringify(again.asm?.image));
}

/* ========================================================================= *
 *  J · The transparent pipeline & limits
 * ========================================================================= */
console.log("\n── J · Pipeline & limits ───────────────────────────────────────");

{
  const b = buildGscript("x = 5\nprint(\"x is\", x)\n");
  check("J1 generated GASM carries source markers", b.ok && b.gasm.includes("; [line 1] x = 5") && b.gasm.includes("; [line 2]"));
}
{
  const b = buildGscript("x = 5\ny = x + 1\nprint(y)\n");
  const asmLines = Object.keys(b.gsLineByAsmLine).map(Number);
  const mapped = asmLines.some((l) => b.gsLineByAsmLine[l] === 1) && asmLines.some((l) => b.gsLineByAsmLine[l] === 3);
  check("J2 asm-line → GScript-line map", b.ok && mapped);
}
{
  const b = buildGscript("x = 1\n");
  check("J3 no print → no print helpers emitted",
    b.ok && !b.gasm.includes("__gs_lib_print_num") && !b.gasm.includes("__gs_lib_print_str"));
}
{
  const b = buildGscript("print(1)\n");
  check("J4 print(number) pulls print_num (and transitively print_str for INT32_MIN)",
    b.ok && b.gasm.includes("__gs_lib_print_num") && b.gasm.includes("__gs_lib_print_str"));
}
{
  const b = buildGscript("x = 2 ** 8\nprint(x)\n");
  check("J5 power pulls the pow helper", b.ok && b.gasm.includes("__gs_lib_pow"));
  const b2 = buildGscript("x = 8\nprint(x)\n");
  check("J6 no power → no pow helper", b2.ok && !b2.gasm.includes("__gs_lib_pow"));
}
{
  const b = buildGscript("array t[4]\nprint(t[0])\n");
  check("J7 indexing pulls the oob trap", b.ok && b.gasm.includes("__gs_oob") && b.gasm.includes("index out of bounds"));
  const b2 = buildGscript("array t[4]\n");
  check("J8 no indexing → no trap", b2.ok && !b2.gasm.includes("__gs_oob"));
}
{
  const b = buildGscript("array t[4]\n");
  check("J9 uninitialized array emits .space", b.ok && b.gasm.includes(".space 4"));
  const b2 = buildGscript("array t[3] = 1, 2, 3\n");
  check("J10 initialized array emits .word list", b2.ok && b2.gasm.includes(".word 1, 2, 3"));
}
{
  // entry at 0, image inside the die
  const b = buildGscript(GSCRIPT_SAMPLES[0].code);
  check("J11 entry at address 0, image in the die", b.asm?.ok === true && b.asm.entryAddr === 0 && b.asm.image.length < 16384);
}
{
  // deep RIGHT-nested evaluation exhausts the register pool → honest codegen error
  const deep = "x = 1" + " * (1".repeat(14) + ")".repeat(14) + "\n";
  const r = compileGscript(deep);
  check("J12 register pool exhaustion is reported", !r.ok && r.errors[0]?.message.includes("expression too complex"), JSON.stringify(r.errors[0]));
}
{
  const b = buildGscript("");
  check("J13 empty program still valid (immediate HALT)", b.ok && b.asm?.ok === true);
  const m = new Machine(pragatiG1());
  m.load(b.asm!.image, b.asm!.entryAddr);
  m.runBatch(10);
  check("J14 empty program halts 0", m.state === "halted" && m.exitCode === 0);
}
{
  const b = buildGscript("x = 1\n");
  check("J15 stats are reported", b.stats.functions === 0 && b.stats.globals === 1 && b.stats.sourceLines === 2,
    JSON.stringify(b.stats));
}
{
  // break and continue in for and while
  const r = run("s = 0\nfor i in range(10):\n    if i == 3:\n        continue\n    if i == 6:\n        break\n    s += i\nprint(s)\n");
  check("J16 for + continue + break", r?.out === "12\n", r?.out);
  const r2 = run("i = 0\ns = 0\nwhile True:\n    i += 1\n    if i > 10:\n        break\n    if i % 2 == 0:\n        continue\n    s += i\nprint(s)\n");
  check("J17 while True + break + continue", r2?.out === "25\n", r2?.out);
}
{
  // for with dynamic bounds and negative step
  const r = run("n = 5\nfor i in range(n):\n    put(i)\nprint()\n");
  check("J18 dynamic stop", r?.out === "01234\n", r?.out);
  const r2 = run("a = 10\nb = 0\nfor i in range(a, b, -3):\n    put(i, \" \")\nprint()\n");
  check("J19 dynamic start/stop, literal negative step", r2?.out === "10  7  4  1  \n", r2?.out);
  const r3 = run("s = 0\nst = -2\nfor i in range(6, 0, st):\n    s += i\nprint(s)\n");
  check("J20 dynamic negative step", r3?.out === "12\n", r3?.out);
  const r4 = run("s = 0\nst = 0\nfor i in range(6, 0, st):\n    s += 1\nprint(s)\n");
  check("J21 dynamic zero step → empty range", r4?.out === "0\n", r4?.out);
}
{
  // return inside loop inside function; nested loops with same var names
  const r = run("def f():\n    for i in range(10):\n        for j in range(10):\n            if i * j >= 12:\n                return i * 10 + j\n    return -1\nprint(f())\n");
  check("J22 return from nested loops", r?.out === "26\n", r?.out);
}

/* ========================================================================= *
 *  SUMMARY
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  RESULT: ${passed} passed, ${failures} failed, ${passed + failures} total`);
console.log("════════════════════════════════════════════════════════════════");
process.exit(failures === 0 ? 0 : 1);
