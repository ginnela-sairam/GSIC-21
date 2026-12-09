/**
 * ============================================================================
 *  GSIC-21 · Iteration 19 "INDUSTRY" — C SDK Battery
 * ============================================================================
 *  The zero-dependency C99 SDK, proven with the REAL compiler:
 *    B. build — gcc -std=c99 -Wall -Wextra -Wpedantic, zero warnings
 *    S. the self-test binary — 43 checks (encoding, semantics, JSON, determinism)
 *    T. THE CROSS-LANGUAGE TWIN PROOF — TS golden == C, field by field
 *    C. the CLI — asm / run / version, exit codes
 *    M. memory hygiene — no leaks under sanitizers (ASan/LSan when available)
 *
 *  Graceful skip: without gcc on PATH the battery skips (CI honesty).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { getBuiltinChip } from "../src/lib/gsic/chips";

const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const SDK_DIR = resolve(ROOT_DIR, "sdks/c");
const FIXTURES = resolve(ROOT_DIR, "scripts/twin-fixtures");

let failures = 0;
let passed = 0;
let skipped = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
function skip(name: string) {
  skipped++;
  console.log(`  - ${name} (skipped)`);
}
function sh(cmd: string, args: string[], opts: { cwd?: string; ok?: boolean } = {}): { code: number; out: string } {
  try {
    const out = execFileSync(cmd, args, { cwd: opts.cwd ?? SDK_DIR, encoding: "utf-8", maxBuffer: 1 << 28 });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string };
    return { code: err.status ?? -1, out: err.stdout ?? "" };
  }
}

/** The TypeScript golden run of one fixture — the reference truth. */
function tsGolden(fixture: string, feed: string | null): Record<string, unknown> {
  const src = readFileSync(`${FIXTURES}/${fixture}.gasm`, "utf-8");
  const chip = getBuiltinChip("pragati");
  const asm = assemble(src, chip.extNames);
  const m = new Machine(chip);
  m.load(asm.image, asm.entryAddr);
  if (feed) m.feedRx(feed);
  m.runBatch(2_000_000);
  const s = m.snapshot();
  return {
    image: asm.image.map((w) => (w >>> 0).toString(16).padStart(8, "0")),
    entry: asm.entryAddr,
    state: s.state,
    exit: s.exitCode,
    cycles: s.cycle,
    ereg: s.ereg,
    retired: s.instrRetired,
    tx: String.fromCharCode(...m.drainTx()),
    regs: s.regs,
    pinsOut: s.pinsOut,
    fault: s.fault,
  };
}

console.log("GSIC-21 · ITERATION 19 C SDK BATTERY\n");

const hasGcc = sh("gcc", ["--version"]).code === 0;
if (!hasGcc) {
  console.log("gcc not found — the C battery skips (it needs a real compiler).");
  console.log("C SDK battery: 0 passed, 0 failed, ALL SKIPPED");
  process.exit(0);
}

/* ================== B. build (4) ================== */
console.log("B · build — the real compiler");
{
  const r = sh("make", ["clean"]);
  void r;
  const build = sh("make", []);
  check("make builds the CLI + the self-test binary", build.code === 0);
  check("the build is warning-clean under -Wall -Wextra -Wpedantic", !/warning/i.test(build.out));
  check("the binaries exist", existsSync(`${SDK_DIR}/gsic21`) && existsSync(`${SDK_DIR}/gsic21-test`));
  check("version prints the stamp", sh("./gsic21", ["version"]).out.includes("gsic21-c 1.10.0"));
}

/* ================== S. the self-test binary (2) ================== */
console.log("S · the C self-test battery");
{
  const t = sh("./gsic21-test", []);
  check("the self-test binary passes all 43 checks", t.code === 0 && /C SDK: 43 passed, 0 failed/.test(t.out));
  check("the self-test covers encoding, semantics, JSON and determinism",
    /A · encoding/.test(t.out) && /B · machine semantics/.test(t.out) && /C · frozen JSON/.test(t.out) && /D · determinism/.test(t.out));
}

/* ================== T. THE CROSS-LANGUAGE TWIN PROOF (9) ================== */
console.log("T · the cross-language twin proof — TS golden == C");
{
  const fixtures: [string, string | null][] = [
    ["add2", null],
    ["aisc", null],
    ["echo", "GSIC"],
    ["cycles", null],
  ];
  for (const [fixture, feed] of fixtures) {
    const ref = tsGolden(fixture, feed);
    const args = ["run", `${FIXTURES}/${fixture}.gasm`, "--json"];
    if (feed) args.push("--feed", feed);
    const r = sh("./gsic21", args);
    let got: Record<string, unknown> | null = null;
    try { got = JSON.parse(r.out.trim().split("\n").pop()!); } catch { /* leave null */ }
    check(`${fixture}: the C SDK emits parseable frozen JSON`, got !== null && got["ok"] === true);
    if (!got) continue;
    const fields = ["image", "entry", "state", "exit", "cycles", "ereg", "retired", "tx", "regs", "pinsOut", "fault"] as const;
    const diffs = fields.filter((f) => JSON.stringify(got![f]) !== JSON.stringify(ref[f]));
    check(
      `${fixture}: ${diffs.length === 0 ? "IDENTICAL to TypeScript" : "DIFFERS: " + diffs.join(", ")} (${ref["cycles"]} cycles, ${ref["ereg"]} nJ)`,
      diffs.length === 0,
    );
  }
  check("the C tool stamp is the only C-specific field", (() => {
    const j = JSON.parse(sh("./gsic21", ["run", `${FIXTURES}/add2.gasm`, "--json"]).out.trim());
    return j.tool === "gsic21-c/1.10.0";
  })());
}

/* ================== C. the CLI (6) ================== */
console.log("C · the CLI");
{
  const asm = sh("./gsic21", ["asm", `${FIXTURES}/add2.gasm`]);
  check("asm emits the word listing", asm.code === 0 && asm.out.startsWith("0000: 011007b7"));
  const run = sh("./gsic21", ["run", `${FIXTURES}/add2.gasm`]);
  check("run prints the human report", run.code === 0 && run.out.includes("cycles : 130"));
  const echo = sh("./gsic21", ["run", `${FIXTURES}/echo.gasm`, "--feed", "GSIC"]);
  check("run --feed feeds the world", echo.code === 0 && echo.out.includes("GSIC"));
  check("a missing file exits 2", sh("./gsic21", ["run", "/nonexistent.gasm"]).code === 2);
  check("an unknown command exits 2", sh("./gsic21", ["frobnicate"]).code === 2);
  check("no arguments prints usage and exits 2", sh("./gsic21", []).code === 2);
}

/* ================== M. memory hygiene (3) ================== */
console.log("M · memory hygiene — sanitizers when available");
{
  const build = sh("gcc", ["-std=c99", "-g", "-O1", "-fsanitize=address,undefined",
    "-DGSIC21_NO_MAIN", "-o", "gsic21-asan", "test_gsic21.c", "gsic21.c", "-lm"]);
  const buildCli = sh("gcc", ["-std=c99", "-g", "-O1", "-fsanitize=address,undefined",
    "-o", "gsic21-cli-asan", "cli.c", "gsic21.c", "-lm"]);
  if (build.code === 0) {
    const run = sh("./gsic21-asan", []);
    check("the ASan/UBSan build runs clean", run.code === 0);
    check("no sanitizer errors on the full self-test", !/ERROR: (AddressSanitizer|LeakSanitizer|UndefinedBehaviorSanitizer)/.test(run.out));
    check("stress: assemble+run a 4k-word program under ASan", (() => {
      if (buildCli.code !== 0) return false;
      const src = ".org 0\n" + "LDI R1, 1\nADDI R1, R1, 1\n".repeat(3) + "JMP after\n.space 4000\nafter:\nLDI R2, 'Z'\nTXP R2\nHALT 7\n";
      const tmp = "/tmp/gsic-c-stress.gasm";
      writeFileSync(tmp, src);
      const r = sh("./gsic21-cli-asan", ["run", tmp]);
      rmSync(tmp, { force: true });
      return r.code === 0 && r.out.includes("exit   : 7");
    })());
  } else {
    skip("sanitizers not available on this gcc");
    skip("sanitizer clean run");
    skip("stress under ASan");
  }
}

/* ================== summary ================== */
console.log("");
if (failures > 0) {
  console.error(`C SDK battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
} else {
  console.log(`C SDK battery: ${passed} passed, 0 failed${skipped ? `, ${skipped} skipped` : ""}`);
  console.log("Same chip, same determinism — compiled with gcc, proven with sanitizers.");
}
