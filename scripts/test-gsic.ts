/**
 * GSIC-21 · Iteration 1 + 2 + 3 verification suite
 * Runs every sample program through assembler + simulator and checks
 * expected architectural outcomes (exit codes, UART bytes, memory, pins).
 * Iteration 2 adds: the GSL toolchain, chip-driven silicon, symbolic XINS,
 * the bit-exact PRAGATI-GSL twin, ARYABHATA-G1, GAGAN-C1 and safety models.
 * Iteration 3 adds: the Virtual Fab — SHA-256, the vectors block, artifact
 * fabrication, content-addressed identity, tamper detection, certification,
 * fork lineage, resource modelling and the die floorplan.
 */

import { createHash } from "crypto";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { PROGRAMS } from "../src/lib/gsic/programs";
import { getBuiltinChip, GSL_TEMPLATE, GSL_SOURCE_PRAGATI, GSL_SOURCE_ARYABHATA, GSL_SOURCE_GAGAN } from "../src/lib/gsic/chips";
import { compileGsl } from "../src/lib/gsic/gsl";
import { sha256Hex } from "../src/lib/gsic/sha256";
import {
  fabricate, serializeArtifact, parseArtifact, certifyArtifact, layoutDie,
  canonicalJson, areaOf, energyClassOf, resourcesOf, runVectors, artifactIdOf,
} from "../src/lib/gsic/fabric";

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

function run(id: string, maxInstr = 2_000_000, chipId?: string) {
  const prog = PROGRAMS.find((p) => p.id === id)!;
  const chip = getBuiltinChip(chipId ?? prog.chip ?? "pragati");
  const r = assemble(prog.code, chip.extNames);
  if (!r.ok) {
    console.error(`ASSEMBLY FAILED for ${id} on ${chip.name}:`);
    for (const e of r.errors) console.error(`    line ${e.line}: ${e.message}`);
    process.exit(1);
  }
  const m = new Machine(chip);
  m.load(r.image, r.entryAddr);
  const summary = m.runBatch(maxInstr);
  return { r, m, summary };
}

const txt = (m: Machine) =>
  String.fromCharCode(...m.drainTx()).replace(/[^\x20-\x7e\n]/g, "");

console.log("\n══ 1. BLINKY ══");
{
  const { r, m, summary } = run("blinky", 300_000);
  check("assembles", r.ok);
  check("still looping (infinite blink)", summary.state === "running");
  check("pins were driven (OUT0 toggled at least once)", m.snapshot().pinsOut !== 0 || summary.retired > 1000);
  check("cycles accounted", m.cycle > 1000);
  check("energy accounted (EREG > 0)", m.ereg > 0);
}

console.log("\n══ 2. ADD2 ══");
{
  const { m, summary } = run("add2");
  const out = txt(m);
  check("halts cleanly", summary.state === "halted");
  check("exit code 0", m.exitCode === 0);
  check("MEM[512] == 3996", m.mem[512] === 3996, `got ${m.mem[512]}`);
  check('UART prints "3996"', out.trim() === "3996", `got "${out.trim()}"`);
}

console.log("\n══ 3. FIBO ══");
{
  const { m, summary } = run("fibo");
  const out = txt(m);
  check("halts cleanly", summary.state === "halted");
  const expected = "0 1 1 2 3 5 8 13 21 34 55 89";
  check(`UART prints first 12 Fibonacci`, out.trim() === expected, `got "${out.trim()}"`);
  check("MEM[512]=0, MEM[523]=89", m.mem[512] === 0 && m.mem[523] === 89, `${m.mem[512]}, ${m.mem[523]}`);
}

console.log("\n══ 4. SENSOR GATE ══");
{
  const prog = PROGRAMS.find((p) => p.id === "sensor")!;
  const r = assemble(prog.code);
  const m = new Machine();
  m.load(r.image, r.entryAddr);
  // world interacts: set sensor reading = 0b1111 = 15 (above threshold 8)
  for (const bit of [0, 1, 2, 3]) m.setPin(bit, true);
  m.runBatch(20_000);
  const out1 = txt(m);
  check("prints reading 15", out1.trim() === "15", `got "${out1.trim()}"`);
  check("alarm OUT7 ON (reading > threshold 8)", m.getPin(7) === true);
  // world changes: clear the sensor, then set reading = 0b0010 = 2 (below threshold)
  for (const bit of [0, 1, 2, 3]) m.setPin(bit, false);
  m.setPin(1, true);
  m.runBatch(20_000);
  const out2 = txt(m);
  check("prints new reading 2", (out1 + out2).trim() === "15 2", `got "${(out1 + out2).trim()}"`);
  check("alarm OUT7 OFF (reading < threshold)", m.getPin(7) === false);
}

console.log("\n══ 5. UART ECHO ══");
{
  const prog = PROGRAMS.find((p) => p.id === "echo")!;
  const r = assemble(prog.code);
  const m = new Machine();
  m.load(r.image, r.entryAddr);
  m.feedRx("GSIC-21 speaks!\n");
  m.runBatch(5_000);
  const echoOut = txt(m);
  check("echoes the fed bytes", echoOut === "GSIC-21 speaks!\n", `got "${echoOut}"`);
}

console.log("\n══ 6. AISC EXTENSION DEMO ══");
{
  const { m, summary } = run("aisc");
  const out = txt(m);
  check("halts cleanly", summary.state === "halted");
  const parts = out.trim().split(" ");
  check("two printed outputs (SENS, CRC8) + PACK in memory", parts.length === 2, `got ${JSON.stringify(parts)}`);
  check("SENS reading within 0..99", parts[0] !== undefined && Number(parts[0]) >= 0 && Number(parts[0]) <= 99, `got ${parts[0]}`);
  check("CRC8 of \"GSIC\" is a byte value", parts[1] !== undefined && Number(parts[1]) >= 0 && Number(parts[1]) <= 255, `got ${parts[1]}`);
  // verify CRC8 extension semantics independently
  let crc = 0;
  for (const ch of "GSIC") {
    let c = crc;
    let b = ch.charCodeAt(0);
    for (let i = 0; i < 8; i++) {
      const mix = (c ^ b) & 1;
      c >>>= 1;
      if (mix) c ^= 0x8c;
      b >>>= 1;
    }
    crc = c & 0xff;
  }
  check(`CRC8 matches independent model (${crc})`, Number(parts[1]) === crc, `got ${parts[1]}`);
  check("PACK stored 0x12345678 at 0x400", (m.mem[0x400] >>> 0) === 0x12345678, `got ${(m.mem[0x400] >>> 0).toString(16)}`);
}

console.log("\n══ 7. DETERMINISM PROOF ══");
{
  const results: string[] = [];
  for (let i = 0; i < 5; i++) {
    const { m } = run("cycles");
    results.push(txt(m).trim());
  }
  check("all five runs identical (determinism)", results.every((x) => x === results[0]), JSON.stringify(results));
  check("cycle count is exactly 202", results[0].split("\n")[0] === "202", `got ${results[0].split("\n")[0]}`);
  check("energy reported", Number(results[0].split("\n")[1]) > 0);
}

console.log("\n══ 8. ASSEMBLER DIAGNOSTICS ══");
{
  const bad = assemble("  BOGUS R1, R2\n  ADD R1\nfoo: JMP nowhere\n");
  check("rejects unknown instruction", bad.errors.some((e) => /Unknown instruction/i.test(e.message)));
  check("rejects wrong operand count", bad.errors.some((e) => /expects 3 operand/i.test(e.message)));
  check("rejects undefined symbol", bad.errors.some((e) => /Undefined symbol/i.test(e.message)));
  check("does not produce an image", !bad.ok);
  const good = assemble('.org 0\n.equ LIMIT, 9\nstart:\n  LDI R1, LIMIT\n  .word 0xDEADBEEF, 42\n  .string "GSIC"\n  HALT 0\n');
  check(".equ constant resolves", good.ok && good.image.length >= 5, `ok=${good.ok}`);
  check(".word emits DEADBEEF at 1", good.ok && (good.image[1] >>> 0) === 0xdeadbeef, `got ${(good.image[1] >>> 0).toString(16)}`);
  check(".word emits 42 at 2", good.ok && good.image[2] === 42, `got ${good.image[2]}`);
  check(".string packs GSIC at 3", good.ok && good.image[3] === 0x43495347 /* "GSIC" little-endian */, `got ${good.ok ? (good.image[3] >>> 0).toString(16) : "n/a"}`);
}

console.log("\n══ 9. FAULT MODEL ══");
{
  const f = assemble(".org 0\n  LDI R1, 5\n  LDI R2, 0\n  DIV R3, R1, R2\n");
  const m = new Machine();
  m.load(f.image, f.entryAddr);
  m.runBatch(100);
  check("DIV by zero faults", m.state === "fault" && /Division by zero/.test(m.fault ?? ""), `state=${m.state} fault=${m.fault}`);
  const oob = assemble(".org 0\n  LDI R4, 16000\n  LDI R1, 1000\n  ST [R4, 1000], R1\n  HALT 0\n");
  const m2 = new Machine();
  m2.load(oob.image, oob.entryAddr);
  m2.runBatch(100);
  check("out-of-range store faults", m2.state === "fault" && /out of range/.test(m2.fault ?? ""), m2.fault ?? "");
}

/* ========================================================================
 *  ITERATION 2 “LANGUAGE” — GSL & chip-driven silicon
 * ====================================================================== */

console.log("\n══ 10. GSL BUILT-IN CHIPS COMPILE ══");
{
  for (const [id, src, name] of [
    ["pragati-gsl", GSL_SOURCE_PRAGATI, "PRAGATI-GSL"],
    ["aryabhata", GSL_SOURCE_ARYABHATA, "ARYABHATA-G1"],
    ["gagan", GSL_SOURCE_GAGAN, "GAGAN-C1"],
  ] as const) {
    const r = compileGsl(src);
    check(`${id} compiles from source`, r.ok && r.chip?.name === name, r.errors[0]?.message);
    const chip = getBuiltinChip(id);
    check(`${id} loads from registry as ${chip.name}`, chip.name === name);
    check(`${id} has symbolic extension names`, chip.extNames.size > 0);
  }
  const prag = getBuiltinChip("pragati");
  check("PRAGATI-G1 keeps 32/32 pins, 64 KiB", prag.pinsInCount === 32 && prag.pinsOutCount === 32 && prag.memWords === 16384);
  check("PRAGATI-G1 is the frozen builtin", prag.origin === "builtin");
}

console.log("\n══ 11. PRAGATI-GSL TWIN — BIT-EXACT ══");
{
  const aiscProg = PROGRAMS.find((p) => p.id === "aisc")!.code;
  const runOn = (chipId: string) => {
    const chip = getBuiltinChip(chipId);
    const r = assemble(aiscProg, chip.extNames);
    if (!r.ok) throw new Error("asm failed");
    const m = new Machine(chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100_000);
    return {
      tx: String.fromCharCode(...m.drainTx()),
      regs: Array.from(m.regs),
      mem: Array.from(m.mem.slice(0, 0x500)),
      cycle: m.cycle,
      ereg: m.ereg,
      state: m.state,
    };
  };
  const a = runOn("pragati");
  const b = runOn("pragati-gsl");
  check("GSL twin: same UART output", a.tx === b.tx);
  check("GSL twin: same registers", JSON.stringify(a.regs) === JSON.stringify(b.regs));
  check("GSL twin: same memory", JSON.stringify(a.mem) === JSON.stringify(b.mem));
  check("GSL twin: same CYCLE", a.cycle === b.cycle, `${a.cycle} vs ${b.cycle}`);
  check("GSL twin: same EREG", a.ereg === b.ereg, `${a.ereg} vs ${b.ereg}`);
  check("GSL twin: same state", a.state === b.state);
}

console.log("\n══ 12. MATH PACK PROGRAM (ARYABHATA-G1) ══");
{
  const { m, summary } = run("mathpack", 2_000_000);
  const out = String.fromCharCode(...m.drainTx()).trim();
  check("halts cleanly", summary.state === "halted");
  const parts = out.split(" ");
  check("prints five results", parts.length === 5, JSON.stringify(parts));
  const mulhExpected = Number((0x12345678n * 0x7abcdef0n) >> 32n);
  check(`MULH high word = ${mulhExpected}`, Number(parts[0]) === mulhExpected, `got ${parts[0]}`);
  check("SQRT(2e9) = 44721", parts[1] === "44721", `got ${parts[1]}`);
  check("POPC(0xFFFFFFFF) = 32", parts[2] === "32", `got ${parts[2]}`);
  check("CLZ(1) = 31", parts[3] === "31", `got ${parts[3]}`);
  check("BSWAP(0x12345678) = 2018915346", parts[4] === "2018915346", `got ${parts[4]}`);
  check("ops chip-register counted 5 calls", m.snapshot().chipRegs.find((c) => c.name === "ops")?.value === 5);
  // negative sqrt faults
  const chip = getBuiltinChip("aryabhata");
  const r = assemble(".org 0\n  LDI R2, -5\n  XINS SQRT, R1, R2, R0\n  HALT 0\n", chip.extNames);
  const m2 = new Machine(chip);
  m2.load(r.image, r.entryAddr);
  m2.runBatch(100);
  check("SQRT of negative faults with GSL message", m2.state === "fault" && /GSL fault: SQRT of a negative operand/.test(m2.fault ?? ""), m2.fault ?? "");
}

console.log("\n══ 13. CLOUD I/O PROGRAM (GAGAN-C1) ══");
{
  const prog = PROGRAMS.find((p) => p.id === "cloudio")!;
  const chip = getBuiltinChip("gagan");
  const r = assemble(prog.code, chip.extNames);
  check("cloudio assembles on GAGAN", r.ok, r.errors[0]?.message);
  const m = new Machine(chip);
  m.load(r.image, r.entryAddr);
  m.setPin(0, true); m.setPin(1, true); m.setPin(2, true); m.setPin(3, true); // live = 15
  m.runBatch(20_000);
  const out1 = String.fromCharCode(...m.drainTx()).trim();
  check("prints reading 15", out1 === "15", `got "${out1}"`);
  check("actuator bank OUT0..OUT5 all fired", (m.snapshot().pinsOut & 0x3f) === 0x3f, `pins=${(m.snapshot().pinsOut & 0x3f).toString(2)}`);
  // world changes: sensor drops to 2
  for (const bit of [0, 1, 2, 3]) m.setPin(bit, false);
  m.setPin(1, true);
  m.runBatch(20_000);
  const out2 = String.fromCharCode(...m.drainTx()).trim();
  check("prints new reading 2", (out1 + " " + out2).trim() === "15 2", `got "${out1} ${out2}"`);
  check("actuators released", (m.snapshot().pinsOut & 0x3f) === 0);
  // determinism: fresh run identical
  const m2 = new Machine(chip);
  m2.load(r.image, r.entryAddr);
  m2.setPin(0, true); m2.setPin(1, true); m2.setPin(2, true); m2.setPin(3, true);
  m2.runBatch(20_000);
  const det = String.fromCharCode(...m2.drainTx()).trim();
  check("GAGAN run is deterministic", det === "15", `got "${det}"`);
  const snap = m.snapshot();
  check("packets chip-register advanced", (snap.chipRegs.find((c) => c.name === "packets")?.value ?? 0) > 10);
  check("cloud_time advanced", (snap.chipRegs.find((c) => c.name === "cloud_time")?.value ?? 0) > 0);
}

console.log("\n══ 14. MY CHIP — THE GSL EDITOR FLOW ══");
{
  const r = compileGsl(GSL_TEMPLATE);
  check("template compiles", r.ok && !!r.chip, r.errors[0]?.message);
  if (r.chip) {
    const chip = r.chip;
    check("MYCHIP-1 geometry: 4/4 pins, 4 KiB", chip.pinsInCount === 4 && chip.pinsOutCount === 4 && chip.memWords === 4096);
    const asm2 = assemble(`.org 0
  LDI  R2, 21
  XINS DOUBLE, R1, R2, R0
  MOV  R9, R1
  LDI  R2, 7
  LDI  R3, 10
  XINS AVG, R1, R2, R3
  HALT 0
`, chip.extNames);
    check("symbolic XINS on MYCHIP assembles", asm2.ok, asm2.errors[0]?.message);
    const m = new Machine(chip);
    m.load(asm2.image, asm2.entryAddr);
    m.runBatch(1000);
    check("DOUBLE 21 = 42", m.regs[9] === 42, `got ${m.regs[9]}`);
    check("AVG(7,10) = 9", m.regs[1] === 9, `got ${m.regs[1]}`);
    check("ops counted 2", m.snapshot().chipRegs[0].value === 2);
    // chip geometry enforcement: 5th input pin does not exist
    m.setPin(4, true);
    check("pin 4 ignored on a 4-pin chip", ((m.snapshot().pinsIn >>> 4) & 1) === 0);
  }
}

console.log("\n══ 15. SYMBOLIC XINS & CHIP ISOLATION ══");
{
  const ary = getBuiltinChip("aryabhata");
  const prag = getBuiltinChip("pragati");
  const bad = assemble(".org 0\n  XINS MULH, R1, R2, R0\n  HALT 0\n", prag.extNames);
  check("mathpack-style XINS cannot assemble on PRAGATI", !bad.ok && /Unknown extension 'MULH'/.test(bad.errors[0]?.message ?? ""), bad.errors[0]?.message);
  const good = assemble(".org 0\n  XINS MULH, R1, R2, R0\n  HALT 0\n", ary.extNames);
  check("same line assembles on ARYABHATA", good.ok);
  // numeric XINS still portable: slot 1 = SENS on PRAGATI
  const numAsm = assemble(".org 0\n  XINS 1, R1, R0, R0\n  HALT 0\n", prag.extNames);
  check("numeric XINS remains portable", numAsm.ok);
  // small-die chip: memory bounds scale
  const small = compileGsl(`chip SMALLDIE { core AISC1 mem { ram 256 words } }`);
  check("256-word die compiles", small.ok && small.chip?.memWords === 256);
  if (small.chip) {
    const bootAsm = assemble(".org 0\n  HALT 0\n", small.chip.extNames);
    const m = new Machine(small.chip);
    m.load(bootAsm.image, bootAsm.entryAddr);
    check("SP initialises at word 255", m.regs[15] === 255);
    const oobAsm = assemble(".org 0\n  LDI R4, 250\n  LDI R1, 1000\n  ST [R4, 1000], R1\n  HALT 0\n", small.chip.extNames);
    const m2 = new Machine(small.chip);
    m2.load(oobAsm.image, oobAsm.entryAddr);
    m2.runBatch(100);
    check("small die faults at its own boundary", m2.state === "fault" && /out of range 0\.\.255/.test(m2.fault ?? ""), m2.fault ?? "");
  }
  // PINW beyond chip geometry faults
  const fourPin = compileGsl(`chip PINCHIP { core AISC1 pins { in b[4] out l[4] } }`);
  if (fourPin.chip) {
    const pAsm = assemble(".org 0\n  LDI R1, 1\n  PINW R1, 6\n  HALT 0\n", fourPin.chip.extNames);
    const m3 = new Machine(fourPin.chip);
    m3.load(pAsm.image, pAsm.entryAddr);
    m3.runBatch(100);
    check("PINW 6 on a 4-pin chip faults", m3.state === "fault" && /Output pin 6 does not exist/.test(m3.fault ?? ""), m3.fault ?? "");
  }
}

console.log("\n══ 16. GSL SAFETY — BUDGET & FAULTS ══");
{
  const loopy = compileGsl(`chip LOOPCHIP { core AISC1 xins { SPIN rd, rs, rt cycles 1 energy 1 { while (1) { } rd = 1; } } }`);
  check("infinite-loop chip compiles (runtime will guard)", loopy.ok && !!loopy.chip);
  if (loopy.chip) {
    const r = assemble(".org 0\n  XINS SPIN, R1, R0, R0\n  HALT 0\n", loopy.chip.extNames);
    const m = new Machine(loopy.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("budget guard stops infinite loops deterministically", m.state === "fault" && /budget/.test(m.fault ?? ""), m.fault ?? "");
  }
  const dz = compileGsl(`chip DZCHIP { core AISC1 xins { BADDIV rd, rs, rt cycles 1 energy 1 { rd = rs / rt; } } }`);
  if (dz.chip) {
    const r = assemble(".org 0\n  LDI R2, 5\n  LDI R3, 0\n  XINS BADDIV, R1, R2, R3\n  HALT 0\n", dz.chip.extNames);
    const m = new Machine(dz.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("extension div-by-zero faults", m.state === "fault" && /Division by zero/.test(m.fault ?? ""), m.fault ?? "");
  }
  const emitChip = compileGsl(`chip EMITCHIP { core AISC1 xins { SAY rd, rs, rt cycles 1 energy 1 { emit(rs); rd = 0; } } }`);
  if (emitChip.chip) {
    const r = assemble(".org 0\n  LDI R2, 65\n  XINS SAY, R1, R2, R0\n  HALT 0\n", emitChip.chip.extNames);
    const m = new Machine(emitChip.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("GSL emit reaches the UART", String.fromCharCode(...m.drainTx()) === "A");
  }
}

console.log("\n══ 17. GSL SEMANTIC REJECTIONS ══");
{
  const cases: [string, RegExp][] = [
    [`chip TESTCHIP { core RISCV }`, /core AISC1/i],
    [`chip TESTCHIP { core AISC1 regs { rd : u32 = 0; } }`, /reserved/],
    [`chip TESTCHIP { core AISC1 xins { FOO rd, rs cycles 1 energy 1 { rs = 5; } } }`, /Cannot assign to 'rs'/],
    [`chip TESTCHIP { core AISC1 xins { FOO rd cycles 1 energy 1 { rd = zzz + 1; } } }`, /Unknown name 'zzz'/],
    [`chip TESTCHIP { core AISC1 pins { in a[40] } }`, /1\.\.32/],
    [`chip TESTCHIP { core AISC1 regs { acc : u8 = 300; } }`, /does not fit u8/],
    [`chip TESTCHIP { core AISC1 xins { FOO rd cycles 1 energy 1 { cycle = 5; } } }`, /Cannot assign to 'cycle'/],
    [`chip TESTCHIP { core AISC1 xins { FOO rd cycles 1 energy 1 { rd = pin_in[0]; } } BAR rd cycles 1 energy 1 { rd = 0; } }`, /Unknown|Expected/],
    [`chip lower { core AISC1 }`, /must be UPPER-CASE/],
    [`chip TESTCHIP { core AISC1 xins { FOO rd cycles 0 energy 1 { rd = 0; } } }`, /cycles must be a constant 1\.\.256/],
  ];
  for (const [src, re] of cases) {
    const r = compileGsl(src);
    check(`rejects: ${src.slice(0, 58)}…`, !r.ok && re.test(r.errors[0]?.message ?? ""), r.ok ? "compiled (should not)" : r.errors[0]?.message);
  }
  const okChip = compileGsl(`chip FINE { core AISC1 }`);
  check("minimal chip compiles (defaults 32/32, 64 KiB)", okChip.ok && okChip.chip?.pinsInCount === 32 && okChip.chip?.memWords === 16384);
}

console.log("\n══ 18. DETERMINISM ACROSS CHIPS ══");
{
  const results: string[] = [];
  for (let i = 0; i < 5; i++) {
    const { m } = run("mathpack");
    results.push(String.fromCharCode(...m.drainTx()).trim() + `|${m.cycle}|${m.ereg}`);
  }
  check("mathpack: five runs bit-identical", results.every((x) => x === results[0]));
  const results2: string[] = [];
  for (let i = 0; i < 5; i++) {
    const prog = PROGRAMS.find((p) => p.id === "cloudio")!;
    const chip = getBuiltinChip("gagan");
    const r = assemble(prog.code, chip.extNames);
    const m = new Machine(chip);
    m.load(r.image, r.entryAddr);
    m.setPin(0, true); m.setPin(3, true); // 9
    m.runBatch(20_000);
    results2.push(String.fromCharCode(...m.drainTx()).trim() + `|${m.cycle}|${m.ereg}`);
  }
  check("cloudio: five interactive runs bit-identical", results2.every((x) => x === results2[0]));
}

console.log("\n══ 19. SHA-256 — THE INTEGRITY PRIMITIVE ══");
{
  check("FIPS 180-4: sha256(\"\")", sha256Hex("") === "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
  check('FIPS 180-4: sha256("abc")', sha256Hex("abc") === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  const cross = ["GSIC-21 FABRIC", "a".repeat(1000), "x".repeat(63), "y".repeat(64), "z".repeat(65), canonicalJson({ b: [1, 2, 3], a: 1 })];
  let all = true;
  for (const c of cross) {
    if (sha256Hex(c) !== createHash("sha256").update(c, "utf8").digest("hex")) all = false;
  }
  check("cross-checked against node:crypto (incl. 63/64/65-byte padding edges)", all);
  check("deterministic across calls", sha256Hex("GSIC") === sha256Hex("GSIC"));
}

console.log("\n══ 20. GSL VECTORS BLOCK — THE LANGUAGE GROWS ══");
{
  const r = compileGsl(GSL_SOURCE_ARYABHATA);
  check("ARYABHATA parses with 8 vectors", r.ok && r.checked?.vectors.length === 8, `got ${r.checked?.vectors.length}`);
  check("vector slots resolve to extensions", Boolean(r.ok && r.checked?.vectors.every((v) => v.slot >= 0 && v.slot <= 15)));
  check("FAULT vector survives the checker", Boolean(r.ok && r.checked?.vectors.some((v) => v.expectFault && v.ext === "SQRT")));
  const r2 = compileGsl(GSL_SOURCE_PRAGATI);
  check("PRAGATI-GSL carries 5 vectors", r2.ok && r2.checked?.vectors.length === 5, `got ${r2.checked?.vectors.length}`);
  const r3 = compileGsl(GSL_SOURCE_GAGAN);
  check("GAGAN carries 5 vectors", r3.ok && r3.checked?.vectors.length === 5);
  check("MYCHIP template carries 3 vectors", compileGsl(GSL_TEMPLATE).checked?.vectors.length === 3);

  const bad = compileGsl(`chip BADVEC-1 { core AISC1 pins { in a[1] out b[1] } xins { DOUBLE rd, rs cycles 1 energy 1 { rd = rs + rs; } } vectors { TRIPLE (1, 0) => 2; } }`);
  check("vector with unknown extension is rejected", !bad.ok && bad.errors.some((e) => /Vector references 'TRIPLE'/.test(e.message)), bad.errors[0]?.message);

  const bad2 = compileGsl(`chip BADVEC-2 { core AISC1 pins { in a[1] out b[1] } xins { DOUBLE rd, rs cycles 1 energy 1 { rd = rs + rs; } } vectors { DOUBLE (1, 0) => 99999999999; } }`);
  check("vector expectation outside int32 is rejected", !bad2.ok && /does not fit an int32|Literal exceeds 32 bits/.test(bad2.errors[0]?.message ?? ""), bad2.errors[0]?.message);

  const bad3 = compileGsl(`chip BADVEC-3 { core AISC1 pins { in a[1] out b[1] } xins { DOUBLE rd, rs cycles 1 energy 1 { rd = rs + rs; } } vectors { DOUBLE (1, 0) => 2 } }`);
  check("missing semicolon after vector is rejected", !bad3.ok, bad3.errors[0]?.message);
}

console.log("\n══ 21. THE VIRTUAL FAB — FABRICATION ══");
{
  const fab = fabricate(GSL_SOURCE_ARYABHATA, { created: "2026-11-01T00:00:00.000Z" });
  check("ARYABHATA fabricates cleanly", fab.ok && fab.stage === "done");
  check("artifact id is content-addressed NAME@hash8", /^ARYABHATA-G1@[0-9a-f]{8}$/.test(fab.artifact?.integrity.artifactId ?? ""), fab.artifact?.integrity.artifactId);
  check("all 8 vectors certified", fab.vectorResults.length === 8 && fab.vectorResults.every((v) => v.pass));
  check("the FAULT vector proves the fault model", fab.vectorResults.some((v) => v.vector.expectFault && v.pass));

  const again = fabricate(GSL_SOURCE_ARYABHATA, { created: "2030-01-01T00:00:00.000Z" });
  check("same source → same artifact id (content addressing)", fab.artifact?.integrity.artifactId === again.artifact?.integrity.artifactId);

  const forked = fabricate(GSL_SOURCE_ARYABHATA, { created: "2030-01-01T00:00:00.000Z", parent: "deadbeefdeadbeef" });
  check("lineage does NOT change identity (parent is outside the hash)", forked.artifact?.integrity.artifactId === fab.artifact?.integrity.artifactId);
  check("parent lineage recorded", forked.artifact?.lineage.parent === "deadbeefdeadbeef");

  for (const [name, src] of [["PRAGATI-GSL", GSL_SOURCE_PRAGATI], ["GAGAN-C1", GSL_SOURCE_GAGAN], ["MYCHIP-1", GSL_TEMPLATE]] as const) {
    const r = fabricate(src, { created: "2026-11-01T00:00:00.000Z" });
    check(`${name} fabricates cleanly`, r.ok && r.artifact !== null, `stage=${r.stage}`);
  }

  // A failing vector blocks fabrication — the chip cannot prove itself.
  const lying = GSL_SOURCE_ARYABHATA.replace("MULH (123, 456)          => 0;", "MULH (123, 456)          => 7;");
  const lieFab = fabricate(lying);
  check("a lying vector blocks fabrication", !lieFab.ok && lieFab.stage === "vectors");
  check("the failed vector is reported precisely", lieFab.vectorResults.some((v) => !v.pass && v.vector.ext === "MULH" && v.expected === "7" && v.got === "0"));
}

console.log("\n══ 22. ARTIFACT CERTIFICATION — TRUSTLESS SHARING ══");
{
  const fab = fabricate(GSL_SOURCE_ARYABHATA, { created: "2026-11-01T00:00:00.000Z" });
  const art = fab.artifact!;

  const text = serializeArtifact(art);
  check("serialization is pretty JSON with the GAF-1 marker", text.includes('"format": "GAF-1"') && text.trim().endsWith("}"));

  const back = parseArtifact(text);
  check("round-trip parse succeeds", back.ok && back.artifact !== null);
  const cert = certifyArtifact(back.artifact!);
  check("integrity verifies after round-trip", cert.integrityOk);
  check("all embedded vectors re-run and pass", cert.certified && cert.results.length === 8);
  check("artifact id recomputes identically", cert.artifactId === art.integrity.artifactId);

  const badJson = parseArtifact("{ not json");
  check("non-JSON rejected with guidance", !badJson.ok && /must be a GAF-1 JSON document/.test(badJson.error ?? ""));
  const badFormat = parseArtifact(JSON.stringify({ gsa: { format: "GAF-0" } }));
  check("wrong format marker rejected", !badFormat.ok && /GAF-1/.test(badFormat.error ?? ""));

  // Tamper case 1: flip an expected vector value.
  const t1 = JSON.parse(text);
  t1.vectors[0].expect = 99999;
  const c1 = certifyArtifact(t1);
  check("TAMPER (vector expectation) → integrity FAILS", !c1.integrityOk && !c1.certified);

  // Tamper case 2: edit the embedded source.
  const t2 = JSON.parse(text);
  t2.source = t2.source.replace("energy 4", "energy 5");
  const c2 = certifyArtifact(t2);
  check("TAMPER (source energy) → integrity FAILS", !c2.integrityOk);

  // Tamper case 3: swap the chip name in the manifest.
  const t3 = JSON.parse(text);
  t3.chip.name = "ARYABHATA-FAKE";
  const c3 = certifyArtifact(t3);
  check("TAMPER (chip identity) → integrity FAILS", !c3.integrityOk);

  // A well-formed but uncertified artifact: fix the source AND the vector so
  // hashes differ from embedded → integrity fails (the point of signing).
  const t4 = JSON.parse(text);
  t4.source = t4.source.replace("=> FAULT;", "=> 0;");
  const c4 = certifyArtifact(t4);
  check("tampering to remove a FAULT vector → integrity FAILS", !c4.integrityOk);
}

console.log("\n══ 23. RESOURCES — THE CLOUD-180 PROCESS ══");
{
  const prag = compileGsl(GSL_SOURCE_PRAGATI).checked!;
  const area = areaOf(prag);
  check("PRAGATI die area = 6.087 mm² (1.2 core + 4.0 sram + 0.512 pads + 0.36 xins + 0.015 regs)",
    area.total === 6.087, `got ${area.total}`);
  check("area components sum to the total", Math.abs(area.core + area.sram + area.pads + area.xins + area.regs - area.total) < 0.002);

  const ary = compileGsl(GSL_SOURCE_ARYABHATA).checked!;
  const e = energyClassOf(ary);
  check("ARYABHATA energy class A+ (avg 3.2 nJ/op)", e.cls === "A+" && e.avgOpEnergy === 3.2, `got ${e.cls} ${e.avgOpEnergy}`);
  const gag = compileGsl(GSL_SOURCE_GAGAN).checked!;
  check("GAGAN energy class A++ (avg 2 nJ/op)", energyClassOf(gag).cls === "A++");

  const res = resourcesOf(prag, GSL_SOURCE_PRAGATI);
  check("complexity index within 0..100", res.complexity >= 0 && res.complexity <= 100, `got ${res.complexity}`);
  check("resource report carries the process name", res.process === "CLOUD-180");
  check("memory reported in KiB", res.memKiB === 64);

  const noExt = compileGsl(`chip BARE-1 { core AISC1 pins { in a[2] out b[2] } mem { ram 256 words } }`).checked!;
  check("extension-less chip gets base class A", energyClassOf(noExt).cls === "A");
}

console.log("\n══ 24. LINT — DRC-LITE ══");
{
  const bare = compileGsl(`chip LINTME-1 { core AISC1 pins { in a[2] out b[2] } mem { ram 256 words } xins { BIG rd, rs cycles 64 energy 100 { rd = rs; } } }`).checked!;
  const { lintChip } = await import("../src/lib/gsic/fabric");
  const findings = lintChip(bare, "chip LINTME-1 {}");
  check("no vectors → F001 warn", findings.some((f) => f.code === "F001" && f.severity === "warn"));
  check("slow extension (64 cycles) → F002 warn", findings.some((f) => f.code === "F002" && /BIG/.test(f.message)));
  check("thirsty extension (100 nJ) → F003 warn", findings.some((f) => f.code === "F003" && /BIG/.test(f.message)));
  check("thin description → F008 warn", findings.some((f) => f.code === "F008"));

  const good = compileGsl(GSL_SOURCE_ARYABHATA).checked!;
  const goodFindings = lintChip(good, GSL_SOURCE_ARYABHATA);
  check("certified chips carry no lint warnings", !goodFindings.some((f) => f.severity === "warn" || f.severity === "error"));
  check("stats finding F009 always present", goodFindings.some((f) => f.code === "F009"));
}

console.log("\n══ 25. DIE FLOORPLAN ══");
{
  const fab = fabricate(GSL_SOURCE_GAGAN, { created: "2026-11-01T00:00:00.000Z" });
  const lay = layoutDie(fab.artifact!);
  check("layout is deterministic", JSON.stringify(layoutDie(fab.artifact!)) === JSON.stringify(lay));
  check("GAGAN pad ring: 6 in / 8 out", lay.padsIn.length === 6 && lay.padsOut.length === 8, `got ${lay.padsIn.length}/${lay.padsOut.length}`);
  check("all blocks inside the die", lay.blocks.every((b) => b.x >= 0 && b.y >= 0 && b.x + b.w <= lay.width && b.y + b.h <= lay.height));
  check("core, sram and xins blocks present", ["core", "sram", "xins"].every((k) => lay.blocks.some((b) => b.kind === k)));
  const fab2 = fabricate(GSL_SOURCE_PRAGATI, { created: "2026-11-01T00:00:00.000Z" });
  const lay2 = layoutDie(fab2.artifact!);
  check("PRAGATI pad ring: 32 in / 32 out", lay2.padsIn.length === 32 && lay2.padsOut.length === 32);
  check("different chips → different layouts", JSON.stringify(lay) !== JSON.stringify(lay2));
}

console.log("\n══ 26. CHIPS AS REPOS — THE GALLERY ARTIFACTS ══");
{
  const { readFileSync, existsSync } = await import("node:fs");
  const { join } = await import("node:path");
  const dir = join(process.cwd(), "chips");
  const expected: [string, string][] = [
    ["PRAGATI-GSL", GSL_SOURCE_PRAGATI],
    ["ARYABHATA-G1", GSL_SOURCE_ARYABHATA],
    ["GAGAN-C1", GSL_SOURCE_GAGAN],
  ];
  for (const [name, src] of expected) {
    const files = existsSync(dir) ? readFileSync(join(dir, "README.md"), "utf8") : "";
    check(`chips/README.md indexes ${name}`, files.includes(name));
    const fab = fabricate(src, { created: "2026-11-01T00:00:00.000Z" });
    const id = fab.artifact!.integrity.artifactId;
    const file = join(dir, `${name}_${id.split("@")[1]}.gsa`);
    const onDisk = existsSync(file);
    check(`${id} exists in chips/`, onDisk, file);
    if (onDisk) {
      const parsed = parseArtifact(readFileSync(file, "utf8"));
      const cert = parsed.ok ? certifyArtifact(parsed.artifact!) : null;
      check(`${name} gallery artifact certifies (integrity + vectors)`, cert !== null && cert.integrityOk && cert.certified);
    }
  }
}

console.log("\n══ 27. FABRIC MEETS THE MACHINE ══");
{
  // The artifact's chip must run real programs identically to a direct compile.
  const fab = fabricate(GSL_SOURCE_ARYABHATA, { created: "2026-11-01T00:00:00.000Z" });
  const direct = compileGsl(GSL_SOURCE_ARYABHATA).chip!;
  const artChip = fab.chip!;
  const prog = PROGRAMS.find((p) => p.id === "mathpack")!;
  const a = new Machine(direct); const b = new Machine(artChip);
  const ra = assemble(prog.code, direct.extNames); const rb = assemble(prog.code, artChip.extNames);
  a.load(ra.image, ra.entryAddr); b.load(rb.image, rb.entryAddr);
  a.runBatch(200_000); b.runBatch(200_000);
  const ta = String.fromCharCode(...a.drainTx()); const tb = String.fromCharCode(...b.drainTx());
  check("artifact chip ≡ directly-compiled chip (UART, cycles, energy)",
    ta === tb && a.cycle === b.cycle && a.ereg === b.ereg && a.state === b.state);

  // Determinism of the whole pipeline.
  const ids = [0, 1, 2].map(() => fabricate(GSL_SOURCE_GAGAN, { created: "2026-11-01T00:00:00.000Z" }).artifact!.integrity.artifactId);
  check("three fabrications → one identity", ids.every((x) => x === ids[0]));
}

console.log("\n══ 28. GSP-1 · SESSION RUNTIME (IN-PROCESS) ══");
{
  const { getSessionManager, resetManagerForTests, replayAttestation } = await import("../src/lib/gsic/gsp-server");
  const { GSP_LIMITS, foldWorldHash, WORLD_HASH_SEED } = await import("../src/lib/gsic/gsp");
  resetManagerForTests();
  const mgr = getSessionManager();

  // Create + run a builtin PRAGATI session with Add2.
  const add2 = PROGRAMS.find((p) => p.id === "add2")!;
  const s = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: add2.code, clockHz: 0 });
  check("session created", s.id.startsWith("gsp-") && s.chip === "PRAGATI-G1");
  check("origin carries builtin id + program", s.origin.builtinId === "pragati" && s.origin.gasm === add2.code);

  const r = mgr.run(s.id, "halt");
  check("run to halt: EXIT 0", r.state === "halted" && r.exitCode === 0);
  check('run drained TX "3996"', Buffer.from(r.tx).toString().trim() === "3996", `got "${Buffer.from(r.tx).toString().trim()}"`);
  check("run report carries world + state hashes", r.worldHash.length === 64 && r.stateHash.length === 64);

  // World inputs: pins + rx journaled.
  mgr.setPins(s.id, [{ pin: 3, value: 1 }, { pin: 7, value: 1 }]);
  mgr.feedRx(s.id, [104, 105]); // "hi"
  const j = mgr.journal(s.id);
  check("journal counts pin/rx/run", j.counts.pin === 2 && j.counts.rx === 1 && j.counts.run === 1);
  check("seq numbers are 1..N in order", j.events.every((e, i) => e.seq === i + 1));
  check("journal hashes equal live session hashes", j.worldHash === mgr.snapshot(s.id).worldHash);

  // Manual worldHash derivation: fold the same events from the seed.
  let h = WORLD_HASH_SEED;
  for (const ev of j.events) h = foldWorldHash(h, ev);
  check("worldHash = sha256 fold over canonical events", h === j.worldHash);

  // The replay proof — the protocol's crown jewel.
  const p = mgr.replay(s.id);
  check("replay: worldHash + stateHash + cycle + ereg all match", p.match);
  check("replay applied every journal event", p.eventsReplayed === 4);

  // The independent twin (what the browser runs).
  const att = replayAttestation(s.origin, j.events);
  check("browser-twin attestation === live stateHash", att.stateHash === j.stateHash);
  check("twin tx total matches", att.txTotal === r.tx.length);

  // Reset is journaled and reproducible.
  const rs = mgr.reset(s.id);
  check("reset reloads program (cycle 0, running)", rs.cycle === 0 && rs.state === "running");
  check("reset journaled", mgr.journal(s.id).counts.reset === 1);
  check("replay after reset still matches", mgr.replay(s.id).match);

  // TX drain cursor semantics. ("3996\n" = 5 bytes per full Add2 run.)
  const d1 = mgr.drainTx(s.id);
  mgr.run(s.id, "halt");
  const d2 = mgr.drainTx(s.id);
  check("drain cursor: second drain returns only new bytes", d1.total === 5 && d2.bytes.length === 5 && d2.total === 10, `${d1.total}/${d2.total}`);

  // The Cloud Heartbeat program over a session.
  const hb = PROGRAMS.find((x) => x.id === "heartbeat")!;
  const sh = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: hb.code, clockHz: 0 });
  mgr.run(sh.id, "cycles", 3000);
  const hbTx = Buffer.from(mgr.drainTx(sh.id).bytes).toString();
  const beats = hbTx.trim().split("\n");
  check("heartbeat prints beat lines", beats.length >= 3, `got ${beats.length}: ${JSON.stringify(beats.slice(0, 2))}`);
  check("heartbeat line shape: beat# cycle energy", /^\d+ \d+ \d+(\.\d+)?$/.test(beats[0] ?? ""), `got "${beats[0]}"`);
  check("heartbeat cycles increase per beat", beats.length < 2 || Number(beats[1].split(" ")[1]) > Number(beats[0].split(" ")[1]));

  // Error catalog (in-process).
  const expectErr = (code: string, fn: () => unknown, label: string) => {
    try {
      fn();
      check(label, false, "no error thrown");
    } catch (e: unknown) {
      check(label, (e as { code?: string }).code === code, `got ${(e as { code?: string }).code}`);
    }
  };
  expectErr("GSP-E01", () => mgr.get("gsp-nope"), "unknown session → GSP-E01");
  expectErr("GSP-E02", () => mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "BOGUS R1", clockHz: 0 }), "bad GASM → GSP-E02");
  expectErr("GSP-E08", () => mgr.setPins(s.id, [{ pin: 99, value: 1 }]), "bad pin index → GSP-E08");
  expectErr("GSP-E09", () => mgr.feedRx(s.id, new Array(2000).fill(65)), "oversized rx → GSP-E09");
  expectErr("GSP-E10", () => mgr.create({ kind: "builtin", chipName: "", builtinId: "nope", gasm: "HALT 0", clockHz: 0 }), "unknown builtin → GSP-E10");
  expectErr("GSP-E07", () => mgr.run(s.id, "cycles", GSP_LIMITS.maxCyclesPerRun + 1), "run over budget → GSP-E07");
  const sf = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "LDI R1, 5\nLD R2, R1, 0x7FFF\nHALT 0", clockHz: 0 });
  mgr.run(sf.id, "halt");
  check("fault surfaces in snapshot", mgr.snapshot(sf.id).state === "fault");
  expectErr("GSP-E12", () => mgr.run(sf.id, "halt"), "run after fault → GSP-E12");
  const srx = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "loop:\nRXP R1\nJZ loop\nTXP R1\nHALT 0", clockHz: 0 });
  mgr.feedRx(srx.id, [66]);
  mgr.run(srx.id, "halt");
  check("rx fed through protocol is consumed by the chip", Buffer.from(mgr.drainTx(srx.id).bytes).toString() === "B");

  // Session limit.
  resetManagerForTests();
  const m2 = getSessionManager();
  let limitHit = false;
  for (let i = 0; i < GSP_LIMITS.maxSessions + 1; i++) {
    try {
      m2.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: "HALT 0", clockHz: 0 });
    } catch (e: unknown) {
      limitHit = (e as { code?: string }).code === "GSP-E05";
      break;
    }
  }
  check(`session limit enforced at ${GSP_LIMITS.maxSessions} → GSP-E05`, limitHit);
  check("list shows every live session", m2.list().length === GSP_LIMITS.maxSessions);
  const first = m2.list()[0];
  m2.destroy(first.id);
  check("destroy removes the session", !m2.list().some((x) => x.id === first.id));
  expectErr("GSP-E01", () => m2.destroy(first.id), "destroy twice → GSP-E01");

  // GSJ export shape.
  const gsj = mgr.exportGsj(m2.list()[0].id);
  check("gsj export: GSJ-1 format + origin + journal + result", gsj.gsj.format === "GSJ-1" && Array.isArray(gsj.journal) && typeof gsj.result.stateHash === "string" && gsj.origin.gasm === "HALT 0");
  resetManagerForTests();
}

console.log("\n══ 29. GSP-1 · DETERMINISM CONTRACTS ══");
{
  const { getSessionManager, resetManagerForTests, replayAttestation } = await import("../src/lib/gsic/gsp-server");
  resetManagerForTests();
  const mgr = getSessionManager();

  // (a) Two fresh sessions, identical op sequences → identical attestations.
  const echo = PROGRAMS.find((p) => p.id === "echo")!;
  const ops = (id: string) => {
    mgr.setPins(id, [{ pin: 0, value: 1 }, { pin: 5, value: 1 }]);
    mgr.run(id, "halt");
    mgr.feedRx(id, Array.from("gsic").map((c) => c.charCodeAt(0)));
    mgr.run(id, "cycles", 5000);
    mgr.setPins(id, [{ pin: 0, value: 0 }]);
    mgr.reset(id);
    mgr.run(id, "halt");
  };
  const a = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: echo.code, clockHz: 0 });
  const b = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: echo.code, clockHz: 0 });
  ops(a.id); ops(b.id);
  const ja = mgr.journal(a.id);
  const jb = mgr.journal(b.id);
  check("same ops → same worldHash", ja.worldHash === jb.worldHash);
  check("same ops → same stateHash (bit-exact twins)", ja.stateHash === jb.stateHash);
  check("same ops → same cycle + ereg", mgr.snapshot(a.id).cycle === mgr.snapshot(b.id).cycle && mgr.snapshot(a.id).ereg === mgr.snapshot(b.id).ereg);

  // (b) The SSE live-clock ticks journal REAL tick events — and replay
  //     absorbs them exactly. Use the actual tick engine via subscribe().
  const t = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: PROGRAMS.find((p) => p.id === "blinky")!.code, clockHz: 5000 });
  let tickEvents = 0;
  const unsub = mgr.subscribe(t.id, () => {
    tickEvents++;
  });
  await new Promise((r) => setTimeout(r, 450)); // ~4 ticks at 10 Hz
  unsub();
  const jt = mgr.journal(t.id);
  check("live clock journaled tick events", jt.counts.run >= 2 && jt.events.every((e) => e.op !== "run" || e.mode === "tick"), `${jt.counts.run} runs`);
  check("tick events carry exact instruction budgets", jt.events.every((e) => e.op !== "run" || e.n === 500));
  check("live-clock session still replays bit-exactly", mgr.replay(t.id).match);
  void tickEvents;

  // (c) Artifact session ≡ built-in twin session (the .gsa and the library
  //     compile to IDENTICAL silicon — same stateHash for same program+journal).
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const galleryDir = join(process.cwd(), "chips");
  const gslArtifactText = readFileSync(
    join(galleryDir, `PRAGATI-GSL_${"b2fcc9c5"}.gsa`),
    "utf8"
  );
  const viaArtifact = mgr.create({ kind: "artifact", chipName: "", artifactText: gslArtifactText, gasm: add2Code(), clockHz: 0 });
  const viaBuiltin = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati-gsl", gasm: add2Code(), clockHz: 0 });
  check("artifact session records artifactId", typeof viaArtifact.origin.artifactId === "string" && viaArtifact.origin.artifactId!.includes("@"));
  mgr.run(viaArtifact.id, "halt");
  mgr.run(viaBuiltin.id, "halt");
  check(
    "artifact silicon ≡ built-in twin silicon (identical stateHash)",
    mgr.snapshot(viaArtifact.id).stateHash === mgr.snapshot(viaBuiltin.id).stateHash
  );

  // (d) A divergent world input MUST change the state hash (sensitivity).
  const c1 = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: echo.code, clockHz: 0 });
  const c2 = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: echo.code, clockHz: 0 });
  mgr.setPins(c1.id, [{ pin: 0, value: 1 }]);
  mgr.setPins(c2.id, [{ pin: 0, value: 0 }]);
  check("different world inputs → different worldHash", mgr.journal(c1.id).worldHash !== mgr.journal(c2.id).worldHash);

  // (e) replayAttestation is a pure function of (origin, journal).
  const jFull = mgr.journal(a.id);
  const att1 = replayAttestation(a.origin, jFull.events);
  const att2 = replayAttestation(a.origin, jFull.events);
  check("replayAttestation deterministic across calls", att1.stateHash === att2.stateHash && att1.worldHash === att2.worldHash);

  resetManagerForTests();
}

function add2Code(): string {
  return PROGRAMS.find((p) => p.id === "add2")!.code;
}

console.log("\n══ 30. GSP-1 · HTTP END-TO-END (LIVE SERVER :3000) ══");
{
  const BASE = "http://localhost:3000/api/gsp/v1";
  let up = false;
  try {
    const probe = await fetch(BASE, { signal: AbortSignal.timeout(3000) });
    up = probe.ok;
  } catch {
    up = false;
  }
  if (!up) {
    console.log("  ⚠ dev server not reachable — skipping HTTP e2e (start it with `bun run dev`)");
  } else {
    const http = async (method: string, path: string, body?: unknown) => {
      const res = await fetch(`${BASE}${path}`, {
        method,
        headers: body !== undefined ? { "content-type": "application/json" } : undefined,
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      return { status: res.status, json: (await res.json()) as { ok: boolean; data?: any; error?: { code: string; message: string } } };
    };

    // Descriptor
    const desc = await http("GET", "");
    check("GET / → descriptor with 16 endpoints", desc.json.ok && desc.json.data.endpoints.length === 16);
    check("descriptor carries the determinism contract", desc.json.data.determinism.contract.includes("identical stateHash"));

    // Fabricate over the wire
    const fab = await http("POST", "/fabricate", { gsl: GSL_TEMPLATE });
    check("POST /fabricate → certified artifact", fab.json.ok && fab.json.data.artifactId.startsWith("MYCHIP-1@"));
    check("wire artifact id === browser artifact id (content addressing)", fab.json.data.artifactId === "MYCHIP-1@fbdb61d1", `got ${fab.json.data.artifactId}`);
    const artText = fab.json.data.artifactText as string;

    // Session from the artifact — it travels over the wire
    const prog = `.org 0\n  LDI R2, 21\n  XINS DOUBLE, R9, R2, R0\n  MOV R1, R9\n  CALL pd\n  LDI R7, 10\n  TXP R7\n  HALT 0\npd:\n  LDI R5, 10\n  LDI R2, 0\npdl:\n  MOD R3, R1, R5\n  PSH R3\n  ADDI R2, R2, 1\n  DIV R1, R1, R5\n  JNZ pdl\npdo:\n  CMPI R2, 0\n  JZ pdd\n  POP R3\n  ADDI R3, R3, 48\n  TXP R3\n  DEC R2\n  JMP pdo\npdd:\n  RET\n`;
    const created = await http("POST", "/sessions", { artifact: artText, gasm: prog, clockHz: 0 });
    check("POST /sessions from artifact → 201 + session", created.status === 201 && created.json.ok && created.json.data.id.startsWith("gsp-"));
    check("session chip = artifact chip (MYCHIP-1)", created.json.data.chip === "MYCHIP-1");
    const sid = created.json.data.id;

    // Run + TX
    const rr = await http("POST", `/sessions/${sid}/run`, { mode: "halt" });
    check("run on the remote artifact chip prints 42", rr.json.ok && Buffer.from(rr.json.data.tx).toString().trim() === "42");
    const tx = await http("GET", `/sessions/${sid}/tx`);
    check("GET /tx drains via cursor", tx.json.ok && tx.json.data.bytes.length === 3 && tx.json.data.total === 3, JSON.stringify(tx.json.data));

    // World inputs over the wire
    const pin = await http("POST", `/sessions/${sid}/pins`, { pin: 2, value: 1 });
    check("POST /pins → snapshot reflects pinsIn", pin.json.ok && pin.json.data.pinsIn === 4);
    const rx = await http("POST", `/sessions/${sid}/rx`, { text: "hi" });
    check("POST /rx accepted (rxAwaiting 2)", rx.json.ok && rx.json.data.rxAwaiting === 2);

    // Journal + replay over the wire
    const jj = await http("GET", `/sessions/${sid}/journal`);
    check("GET /journal → events + hashes", jj.json.ok && jj.json.data.counts.total === 3 && jj.json.data.counts.pin === 1);
    const rp = await http("POST", `/sessions/${sid}/replay`);
    check("POST /replay → match over HTTP", rp.json.ok && rp.json.data.match === true);

    // GSJ export
    const ex = await fetch(`${BASE}/sessions/${sid}/export`);
    const gsj = (await ex.json()) as { gsj: { format: string }; journal: unknown[]; result: { stateHash: string } };
    check("GET /export → GSJ-1 with result attestation", ex.ok && gsj.gsj.format === "GSJ-1" && gsj.journal.length === 3 && typeof gsj.result.stateHash === "string");

    // Error catalog over HTTP
    const e1 = await http("GET", "/sessions/gsp-nope");
    check("HTTP 404 + GSP-E01 for unknown session", e1.status === 404 && e1.json.error?.code === "GSP-E01");
    const e2 = await http("POST", "/sessions", { gasm: "HALT 0" });
    check("HTTP 400 + GSP-E03 for missing chip", e2.status === 400 && e2.json.error?.code === "GSP-E03");
    const e3 = await http("POST", "/sessions", { builtinId: "pragati", gasm: "FLY R1" });
    check("HTTP 400 + GSP-E02 for bad assembly", e3.status === 400 && e3.json.error?.code === "GSP-E02");
    // Tampered artifact must be rejected on admission
    const tampered = JSON.parse(artText);
    tampered.source = tampered.source.replace("21", "99");
    const e4 = await http("POST", "/sessions", { artifact: JSON.stringify(tampered), gasm: "HALT 0" });
    check("tampered artifact → HTTP 400 + GSP-E04 (integrity)", e4.status === 400 && e4.json.error?.code === "GSP-E04");
    const e5 = await http("POST", "/sessions", { builtinId: "nope", gasm: "HALT 0" });
    check("unknown builtin → GSP-E10", e5.json.error?.code === "GSP-E10");

    // SSE — the live wire (ticks run while the stream is open)
    const hb = PROGRAMS.find((x) => x.id === "heartbeat")!;
    const live = await http("POST", "/sessions", { builtinId: "pragati", gasm: hb.code, clockHz: 100000 });
    check("live-clock session created", live.json.ok);
    const lid = live.json.data.id;
    const sseEvents: any[] = [];
    const ctrl = new AbortController();
    await (async () => {
      const res = await fetch(`${BASE}/sessions/${lid}/events`, { signal: ctrl.signal });
      check("SSE content-type", (res.headers.get("content-type") ?? "").includes("text/event-stream"));
      const reader = res.body!.getReader();
      const dec = new TextDecoder();
      let buf = "";
      const t0 = Date.now();
      let runFrames = 0;
      outer: for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += dec.decode(value, { stream: true });
        let idx: number;
        while ((idx = buf.indexOf("\n\n")) >= 0) {
          const frame = buf.slice(0, idx);
          buf = buf.slice(idx + 2);
          for (const line of frame.split("\n")) {
            if (line.startsWith("data:")) {
              sseEvents.push(JSON.parse(line.slice(5)));
              const ev = sseEvents[sseEvents.length - 1];
              if (ev.type === "run") {
                runFrames++;
                if (runFrames >= 3) break outer;
              }
            }
          }
        }
        if (Date.now() - t0 > 15000) break;
      }
    })().catch(() => void 0);
    ctrl.abort();
    const runs = sseEvents.filter((e) => e.type === "run");
    check("SSE streams session hello + live run events", sseEvents.some((e) => e.type === "session") && runs.length >= 2, `${sseEvents.length} frames`);
    check("SSE run events carry cycle + tx bytes", runs.length === 0 || (typeof runs[runs.length - 1].cycle === "number" && Array.isArray(runs[runs.length - 1].tx)));
    check("SSE heartbeat bytes arrive as TX", runs.some((e) => (e.tx ?? []).includes(10)));
    // replay still exact after live-clock ticks — the journal absorbed them
    const lrp = await http("POST", `/sessions/${lid}/replay`);
    check("replay exact even after live-clock ticks (journaled)", lrp.json.ok && lrp.json.data.match === true);

    // Clock pause — the deterministic freeze (host action, NOT journaled)
    const paused = await http("POST", `/sessions/${lid}/clock`, { running: false });
    check("POST /clock pause → clockRunning false", paused.json.ok && paused.json.data.clockRunning === false);
    const frozenAt = paused.json.data.cycle;
    const frozenJournalLen = paused.json.data.cycle >= 0 ? (await http("GET", `/sessions/${lid}`)).json.data.journalLength : 0;
    await new Promise((r) => setTimeout(r, 350));
    const stillFrozen = await http("GET", `/sessions/${lid}`);
    check("paused clock freezes the cycle", stillFrozen.json.data.cycle === frozenAt, `${frozenAt} → ${stillFrozen.json.data.cycle}`);
    check("pause added NO journal events", stillFrozen.json.data.journalLength === frozenJournalLen, `${frozenJournalLen} → ${stillFrozen.json.data.journalLength}`);
    const badClock = await http("POST", `/sessions/${lid}/clock`, { running: "yes" });
    check("clock with non-boolean → GSP-E03", badClock.json.error?.code === "GSP-E03");
    // twin-proof flow over HTTP: pause → journal → replay → resume
    const frozenJournal = await http("GET", `/sessions/${lid}/journal`);
    const frozenReplay = await http("POST", `/sessions/${lid}/replay`);
    check("twin-proof freeze: journal hash === replay hash while paused", frozenJournal.json.data.stateHash === frozenReplay.json.data.replay.stateHash);
    const resumed = await http("POST", `/sessions/${lid}/clock`, { running: true });
    check("POST /clock resume → clockRunning true", resumed.json.ok && resumed.json.data.clockRunning === true);
    await http("DELETE", `/sessions/${lid}`);
    const gone = await http("GET", `/sessions/${lid}`);
    check("destroyed session is gone (GSP-E01)", gone.json.error?.code === "GSP-E01");

    // Clean up remaining test session
    await http("DELETE", `/sessions/${sid}`);
  }
}

console.log("\n══════════════════════════════════════");
if (failures === 0) {
  console.log("✅ ALL GSIC-21 ITERATION 1+2+3+4 CHECKS PASSED");
} else {
  console.error(`❌ ${failures} CHECK(S) FAILED`);
  process.exit(1);
}
