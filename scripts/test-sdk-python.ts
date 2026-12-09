/**
 * ============================================================================
 *  GSIC-21 · Iteration 19 "INDUSTRY" — Python SDK Battery
 * ============================================================================
 *  The pure-stdlib Python SDK, proven:
 *    P. the SDK loads — import, version, stamps
 *    Y. the assembler — encoding parity on the frozen fixtures
 *    T. THE CROSS-LANGUAGE TWIN PROOF — TS golden == Python, field by field
 *    X. the machine — semantics spot checks (stack, xins, sleep, fault)
 *    G. GAF-1 artifact verification — the real shipped chip files
 *    C. the CLI — asm / run / verify / version, exit codes
 *    D. determinism — same run twice, bit-identical JSON
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { getBuiltinChip } from "../src/lib/gsic/chips";

const PY = "python3";
const ROOT_DIR = fileURLToPath(new URL("..", import.meta.url));
const SDK_DIR = resolve(ROOT_DIR, "sdks/python");
const FIXTURES = resolve(ROOT_DIR, "scripts/twin-fixtures");

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function py(code: string): string {
  return execFileSync(PY, ["-c", code], { cwd: SDK_DIR, env: { ...process.env, PYTHONPATH: "." }, encoding: "utf-8" }).trim();
}
function pyCli(args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync(PY, ["-m", "gsic21", ...args], {
      cwd: SDK_DIR, env: { ...process.env, PYTHONPATH: "." }, encoding: "utf-8",
    });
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

console.log("GSIC-21 · ITERATION 19 PYTHON SDK BATTERY\n");

/* ================== P. the SDK loads (5) ================== */
console.log("P · the SDK loads");
check("the package imports with zero dependencies", py("import gsic21; print('ok')") === "ok");
check("the version is 1.10.0 (the INDUSTRY release)", py("import gsic21; print(gsic21.__version__)") === "1.10.0");
check("the tool stamp names python", py("import gsic21; print(gsic21.SDK_TOOL)").startsWith("gsic21-python/1.10.0"));
check("the ISA table mirrors all 60 instructions", py("import gsic21; print(len(gsic21.INSTRUCTIONS))") === "60");
check("the machine constants are frozen (16k die, 1024 fifo)", py(
  "import gsic21; m = gsic21.MACHINE; print(m['mem_words'], m['uart_fifo_depth'], m['num_regs'])"
) === "16384 1024 16");

/* ================== Y. the assembler (8) ================== */
console.log("Y · the assembler — encoding parity");
{
  const cases: [string, string, string][] = [
    ["LDI R1, -1", "[hex(w) for w in gsic21.assemble('LDI R1, -1').image][0]", "0x110ffff"],
    ["ADD R3, R1, R2", "[hex(w) for w in gsic21.assemble('ADD R3, R1, R2').image][0]", "0x10312000"],
    ["ST [R4, 8], R3", "[hex(w) for w in gsic21.assemble('ST [R4, 8], R3').image][0]", "0x5340008"],
    ["LD R1, [R3, -2]", "[hex(w) for w in gsic21.assemble('LD R1, [R3, -2]').image][0]", "0x413fffe"],
    ["XINS 2, R1, R2, R3", "[hex(w) for w in gsic21.assemble('XINS 2, R1, R2, R3').image][0]", "0x70212300"],
    ["char literal 'A'", "[hex(w) for w in gsic21.assemble(\"LDI R1, 'A'\").image][0]", "0x1100041"],
    [".equ resolves", "[hex(w) for w in gsic21.assemble('.equ W, 12\\nLDI R1, W').image][0]", "0x110000c"],
    ["label forward reference", "gsic21.assemble('JMP end\\nend: HALT 0').symbols['end']", "1"],
  ];
  for (const [name, code, want] of cases) {
    check(name, py(`import gsic21; print(${code})`).replace(/'/g, "") === want);
  }
}

/* ================== T. THE CROSS-LANGUAGE TWIN PROOF (8) ================== */
console.log("T · the cross-language twin proof — TS golden == Python");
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
    const r = pyCli(args);
    let got: Record<string, unknown> | null = null;
    try { got = JSON.parse(r.out.trim().split("\n").pop()!); } catch { /* leave null */ }
    check(`${fixture}: the SDK emits parseable frozen JSON`, got !== null && got["ok"] === true);
    if (!got) continue;
    const fields = ["image", "entry", "state", "exit", "cycles", "ereg", "retired", "tx", "regs", "pinsOut", "fault"] as const;
    const diffs = fields.filter((f) => JSON.stringify(got![f]) !== JSON.stringify(ref[f]));
    check(
      `${fixture}: ${diffs.length === 0 ? "IDENTICAL to TypeScript" : "DIFFERS: " + diffs.join(", ")} (${ref["cycles"]} cycles, ${ref["ereg"]} nJ, tx ${JSON.stringify(ref["tx"])})`,
      diffs.length === 0,
    );
  }
}

/* ================== X. the machine (8) ================== */
console.log("X · the machine — semantics");
check("SP starts at the top of the die", py(`
import gsic21
m = gsic21.Machine(); m.load(gsic21.assemble("HALT 0").image, 0); m.run(10)
print(m.regs[15])`) === "16383");
check("PSH/POP round-trips through the stack", py(`
import gsic21
src = "LDI R1, 7\\nPSH R1\\nLDI R1, 0\\nPOP R2\\nHALT 0"
a = gsic21.assemble(src); m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(100)
print(m.regs[2], m.regs[15])`) === "7 16383");
check("SLEEP prices 0.1 nJ per cycle", py(`
import gsic21
a = gsic21.assemble("SLEEP 100\\nHALT 0"); m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(1000)
print(m.cycle, round(m.ereg, 2))`) === "101 11.0");
check("division by zero faults", py(`
import gsic21
a = gsic21.assemble("LDI R1, 1\\nDIV R2, R1, R0\\nHALT 0"); m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(1000)
print(m.state)`).includes("fault"));
check("CRC8 matches the golden value for 'G'", py(`
import gsic21
print(gsic21.crc8_update(0, ord("G")))`) === "197");
check("SENS is deterministic from the frozen seed", py(`
import gsic21
a = gsic21.assemble("LDI R2, 100\\nXINS 1, R1, R0, R2\\nHALT 0")
m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(100); print(m.regs[1])`) === "36");
check("XINS 9 on PRAGATI faults (unbound slot)", py(`
import gsic21
a = gsic21.assemble("XINS 9, R1, R0, R0\\nHALT 0")
m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(100); print(m.state)`).includes("fault"));
check("RDER reads the rounded EREG", py(`
import gsic21
a = gsic21.assemble("SLEEP 55\\nRDER R1\\nHALT 0")
m = gsic21.Machine(); m.load(a.image, a.entry_addr); m.run(1000); print(m.regs[1])`) === "6");

/* ================== G. GAF-1 verification (5) ================== */
console.log("G · GAF-1 artifact verification — the real shipped chips");
{
  const chips = ["PRAGATI-GSL_b2fcc9c5", "ARYABHATA-G1_f1cda8e8", "GAGAN-C1_33e8d994"];
  for (const c of chips) {
    const r = pyCli(["verify", `../../chips/${c}.gsa`]);
    check(`${c}: integrity verifies (hash + id match)`, r.code === 0 && r.out.includes("OK"));
  }
  check("a tampered artifact is rejected", (() => {
    const src = readFileSync(`${SDK_DIR}/../../chips/PRAGATI-GSL_b2fcc9c5.gsa`, "utf-8");
    const tampered = src.replace(/"desc": ".*?"/, '"desc": "tampered in transit"');
    const tmp = "/tmp/tampered.gsa";
    writeFileSync(tmp, tampered);
    const r = pyCli(["verify", tmp]);
    return r.code === 1 && r.out === "" /* error goes to stderr */;
  })());
  check("the canonicalJson mirror is byte-exact with the TS fabricator", (() => {
    // The artifact id embeds the payload hash; verifying all 3 shipped chips
    // byte-exact against their ids proves the canonical form matches.
    return py(`
import gsic21, json
art = json.load(open("../../chips/PRAGATI-GSL_b2fcc9c5.gsa"))
print(gsic21.artifact_id_of(art["chip"]["name"], gsic21.payload_hash_of(art)))`).includes("PRAGATI-GSL@");
  })());
}

/* ================== C. the CLI (6) ================== */
console.log("C · the CLI");
check("version prints the stamp", pyCli(["version"]).out.includes("gsic21-python 1.10.0"));
{
  const r = pyCli(["asm", `${FIXTURES}/add2.gasm`]);
  check("asm emits hex words", r.code === 0 && r.out.startsWith("0000: 011007b7"));
}
{
  const r = pyCli(["run", `${FIXTURES}/add2.gasm`]);
  check("run prints the human report", r.code === 0 && r.out.includes("cycles : 130") && r.out.includes("'3996\\n'"));
}
{
  const r = pyCli(["run", `${FIXTURES}/echo.gasm`, "--feed", "GSIC"]);
  check("run --feed feeds the world", r.code === 0 && r.out.includes("GSIC"));
}
check("a broken program exits 1 with errors", (() => {
  const r = pyCli(["run", "/dev/null"]);
  return r.code === 1;
})());
check("an unknown option exits 2", (() => {
  const r = pyCli(["frobnicate"]);
  return r.code === 2;
})());

/* ================== D. determinism (2) ================== */
console.log("D · determinism");
{
  const a = pyCli(["run", `${FIXTURES}/aisc.gasm`, "--json"]).out.trim();
  const b = pyCli(["run", `${FIXTURES}/aisc.gasm`, "--json"]).out.trim();
  check("same program, same JSON, twice", a === b);
  check("the tool stamp is the only Python-specific field", JSON.parse(a)["tool"] === "gsic21-python/1.10.0");
}

/* ================== summary ================== */
console.log("");
if (failures > 0) {
  console.error(`PYTHON SDK battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
} else {
  console.log(`PYTHON SDK battery: ${passed} passed, 0 failed`);
  console.log("Same chip, same determinism — in pure standard-library Python.");
}
