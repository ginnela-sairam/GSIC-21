/**
 * ============================================================================
 *  GSIC-21 · Iteration 5 "TEJAS" Verification Suite
 * ============================================================================
 *  The GPU end-card, proven:
 *    A. TEJAS-1 fabric — execution, KATs, determinism, cost accounting
 *    B. GFlow language — compile diagnostics and edge cases
 *    C. End-Card Benchmarks — scalar AISC-1 vs fabric, matched answers
 *    D. Simulator overlay — zero regression, correct routing
 *    E. Composite systems — M3-class, M5-class, GSIC-ONE, MCU-class
 *    F. Profile format — validation, user JSON, round-trips
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { PROGRAMS } from "../src/lib/gsic/programs";
import { pragatiG1 } from "../src/lib/gsic/isa-spec";
import { compileGFlow, GFLOW_KERNELS } from "../src/lib/gsic/gflow";
import { TejasFabric, tejasAttestation, type TejasConfig } from "../src/lib/gsic/tejas";
import { runAllBenchmarks, benchDataMatmul, benchDataDot } from "../src/lib/gsic/bench";
import { CompositeMachine, FAB_WINDOW } from "../src/lib/gsic/composite";
import {
  SYSTEM_PROFILES, PROFILE_M3_CLASS, PROFILE_M5_CLASS, PROFILE_GSIC_ONE, PROFILE_MCU_CLASS,
  validateProfile, parseProfileJson, serializeProfile, systemMapOf,
} from "../src/lib/gsic/profiles";
import { heteroMatmulDemo, uniprocMatmulDemo, mcuCounterDemo, IDLE_PROGRAM } from "../src/lib/gsic/system-programs";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function kernelConfig(id: string): TejasConfig {
  const k = GFLOW_KERNELS.find((x) => x.id === id)!;
  const r = compileGFlow(k.code);
  if (!r.ok || !r.config) throw new Error(`kernel ${id} failed to compile: ${r.errors[0]?.message}`);
  return r.config;
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 5 “TEJAS” VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · TEJAS-1 fabric
 * ========================================================================= */
console.log("── A · TEJAS-1 fabric ──────────────────────────────────────────");

const mm = benchDataMatmul();
const dot = benchDataDot();

const mmCfg = kernelConfig("matmul8");
check("matmul8 compiles to 2 waves", mmCfg.waves.length === 2, `got ${mmCfg.waves.length}`);
check("matmul8 waves fit the 32-PE grid", mmCfg.waves.every((w) => w.pes.length <= 32));
check("matmul8 is pure MACC chains", mmCfg.waves.every((w) => w.pes.every((pe) => pe.op === "MAC")));

const mmFab = new TejasFabric(mmCfg);
mmFab.loadStreams(mm.a, mm.b);
const mmRep = mmRep1();
function mmRep1() { return mmFab.run(); }
check("matmul8 KAT — fabric matches JS reference",
  mmRep.out.length === 64 && mmRep.out.every((v, i) => v === mm.expected[i]));
check("matmul8 cycles = compute + DMA", mmRep.cycles === mmRep.computeCycles + mmRep.dmaCycles);
check("matmul8 DMA counted honestly", mmRep.dmaCycles === 64 + 64 + 64);
check("matmul8 energy positive", mmRep.energy > 0);
check("matmul8 PE heat sums to firings",
  mmRep.peHeat.flat().reduce((a, b) => a + b, 0) === mmRep.firings);
check("matmul8 deterministic attestation", tejasAttestation(mmRep) === tejasAttestation(mmRep));

const dotCfg = kernelConfig("dot8");
const dotFab = new TejasFabric(dotCfg);
dotFab.loadStreams(dot.a, dot.b);
const dotRep = dotFab.run();
check("dot8 KAT", dotRep.out[0] === dot.expected[0], `got ${dotRep.out[0]} want ${dot.expected[0]}`);
check("dot8 single wave", dotCfg.waves.length === 1);

{
  const va = GFLOW_KERNELS.find((k) => k.id === "vecadd8")!;
  const rc = compileGFlow(va.code);
  const f = new TejasFabric(rc.config!);
  const a = [10, -20, 30, -40, 50, -60, 70, -80];
  const b = [1, 2, 3, 4, 5, 6, 7, 8];
  f.loadStreams(a, b);
  const rep = f.run();
  check("vecadd8 KAT", rep.out.every((v, i) => v === a[i] + b[i]));
}
{
  const rl = GFLOW_KERNELS.find((k) => k.id === "relu8")!;
  const rc = compileGFlow(rl.code);
  const f = new TejasFabric(rc.config!);
  const a = [-5, 3, -2, 8, -1, 0, 7, -9];
  f.loadStreams(a, []);
  const rep = f.run();
  check("relu8 KAT", rep.out.every((v, i) => v === Math.max(a[i], 0)));
}
{
  const fir = GFLOW_KERNELS.find((k) => k.id === "fir4")!;
  const rc = compileGFlow(fir.code);
  const f = new TejasFabric(rc.config!);
  const x = [2, -1, 3, 4];
  const t = [5, 1, -2, 7];
  f.loadStreams(x, t);
  const rep = f.run();
  let exp = 0;
  for (let i = 0; i < 4; i++) exp += x[i] * t[i];
  check("fir4 KAT", rep.out[0] === exp, `got ${rep.out[0]} want ${exp}`);
}
{
  const rc = kernelConfig("dot8");
  const f = new TejasFabric(rc);
  let threw = false;
  try { f.loadStreams([1, 2], [3]); } catch { threw = true; }
  check("loadStreams length mismatch throws", threw);
}
{
  let threw = false;
  try {
    new TejasFabric({
      format: "TEJAS-CFG-1", kernel: "bad", rows: 2, cols: 2,
      aLen: 0, bLen: 0, outLen: 0,
      waves: [{ label: "w", pes: Array.from({ length: 5 }, () => ({ r: 0, c: 0, op: "ADD", a: { k: "const", v: 0 }, b: { k: "const", v: 0 }, dsts: [] })) }],
    });
  } catch { threw = true; }
  check("oversized wave rejected by fabric constructor", threw);
}

/* ========================================================================= *
 *  B · GFlow language
 * ========================================================================= */
console.log("\n── B · GFlow language ──────────────────────────────────────────");

const expectErr = (name: string, src: string, needle: string) => {
  const r = compileGFlow(src);
  check(name, !r.ok && r.errors.some((e) => e.message.includes(needle)),
    r.ok ? "compiled (should not)" : `got: ${r.errors[0]?.message}`);
};

expectErr("syntax error reported", "kernel k { in x[2] in y[2] out z flow { z = x[0 + y[0] } }", "expected");
expectErr("unknown name rejected", `kernel k { in x[2] in y[2] out z[2] flow { z[0] = q[0] } }`, "unknown name");
expectErr("stream index out of range", `kernel k { in x[2] in y[2] out z[2] flow { z[0] = x[5] } }`, "out of range");
expectErr("unwritten output slot rejected", `kernel k { in x[2] in y[2] out z[3] flow { z[0] = x[0] z[1] = y[0] } }`, "2/3");
expectErr("double-written slot rejected", `kernel k { in x[2] in y[2] out z[2] flow { z[0] = x[0] z[0] = y[0] z[1] = x[1] } }`, "twice");
expectErr("three input streams rejected", `kernel k { in a[2] in b[2] in c[2] out z[2] flow { z[0] = a[0] z[1] = b[0] } }`, "two input streams");
expectErr("zero outputs rejected", `kernel k { in x[2] flow { } }`, "one drain");
expectErr("empty loop range rejected", `kernel k { in x[2] in y[2] out z[2] flow { for i in 3..1 { z[i] = x[i] } } }`, "empty");
expectErr("non-constant loop bound rejected", `kernel k { in x[4] in y[4] out z[4] flow { for i in 0..y[0] { z[i] = x[i] } } }`, "constant");
expectErr("delay depth validated", `kernel k { in x[2] in y[2] out z[2] flow { z[0] = delay(x[0], 9) z[1] = x[1] } }`, "1..8");
expectErr("sum range validated", `kernel k { in x[8] in y[8] out z flow { for i in 0..7 { p[i] = x[i] * y[i] } z = sum(p, 0, 9) } }`, "invalid");

{
  // MACC fusion fallback: computed operand → generic unrolled path, still correct.
  const src = `kernel k {
    in x[4]
    in y[4]
    out z
    flow {
        acc = 0
        for i in 0..3 {
            acc = acc + (x[i] + 1) * y[i]
        }
        z = acc
    }
}`;
  const r = compileGFlow(src);
  check("un-fusable chain falls back and compiles", r.ok, r.errors[0]?.message);
  if (r.ok && r.config) {
    const f = new TejasFabric(r.config);
    const x = [1, 2, 3, 4];
    const y = [5, 6, 7, 8];
    f.loadStreams(x, y);
    const rep = f.run();
    const exp = (1 + 1) * 5 + (2 + 1) * 6 + (3 + 1) * 7 + (4 + 1) * 8;
    check("fallback chain KAT", rep.out[0] === exp, `got ${rep.out[0]} want ${exp}`);
  }
}
{
  // MACC with a constant operand: acc = acc + 3 * B[i]
  const src = `kernel k {
    in x[4]
    in y[4]
    out z
    flow {
        acc = 1
        for i in 0..3 {
            acc = acc + 3 * y[i]
        }
        z = acc
    }
}`;
  const r = compileGFlow(src);
  check("const-operand MACC fuses", r.ok && (r.stats?.chains ?? 0) === 1, r.errors[0]?.message);
  if (r.ok && r.config) {
    const f = new TejasFabric(r.config);
    const y = [1, 2, 3, 4];
    f.loadStreams([0, 0, 0, 0], y); // stream A declared but unused by this kernel
    const rep = f.run();
    check("const-operand MACC KAT", rep.out[0] === 1 + 3 * (1 + 2 + 3 + 4), `got ${rep.out[0]}`);
  }
}
{
  // Hex literals + bitwise ops.
  const src = `kernel k {
    in x[2]
    in y[2]
    out z[2]
    flow {
        z[0] = x[0x0] & y[1]
        z[1] = x[1] | 0x0F
    }
}`;
  const r = compileGFlow(src);
  check("hex literals compile", r.ok, r.errors[0]?.message);
  if (r.ok && r.config) {
    const f = new TejasFabric(r.config);
    f.loadStreams([0xF0, 0x10], [0x0F, 0x30]);
    const rep = f.run();
    check("hex/bitwise KAT", rep.out[0] === (0xF0 & 0x30) && rep.out[1] === (0x10 | 0x0F),
      `got ${rep.out[0]},${rep.out[1]}`);
  }
}

/* ========================================================================= *
 *  C · End-Card Benchmarks
 * ========================================================================= */
console.log("\n── C · End-Card Benchmarks (scalar AISC-1 vs TEJAS) ────────────");

const bench = runAllBenchmarks();
check("four benchmarks ran", bench.length === 4);
for (const b of bench) {
  check(`${b.id}: answers match (JS = fabric = scalar)`, b.katPass, b.error);
  check(`${b.id}: fabric deterministic`, b.determinismPass);
  check(`${b.id}: speedup > 1 (total, DMA counted)`, b.speedup > 1,
    `×${b.speedup.toFixed(2)}`);
  check(`${b.id}: energy advantage > 1`, b.energyRatio > 1, `×${b.energyRatio.toFixed(2)}`);
  check(`${b.id}: at least one wave`, b.fabricWaves >= 1);
}
{
  const m = bench.find((b) => b.id === "matmul8")!;
  check("matmul8: end-card speedup ×10+", m.speedup > 10, `×${m.speedup.toFixed(1)}`);
  check("matmul8: compute-only speedup ×100+", m.computeSpeedup > 100, `×${m.computeSpeedup.toFixed(1)}`);
  check("matmul8: 512 firings (64 chains × 8 steps)", m.fabricFirings === 512, `${m.fabricFirings}`);
}

/* ========================================================================= *
 *  D · Simulator overlay — zero regression + correct routing
 * ========================================================================= */
console.log("\n── D · Simulator memory overlay ────────────────────────────────");

{
  const prog = PROGRAMS.find((p) => p.id === "add2")!;
  const asm = assemble(prog.code);
  const m = new Machine(pragatiG1());
  m.load(asm.image);
  let steps = 0;
  while (m.state === "running" && steps < 100000) { m.step(); steps++; }
  check("no-overlay regression: add2 halts cleanly", m.state === "halted");
  check("no-overlay regression: sum at 512", m.mem[512] === 3996, `${m.mem[512]}`);
}
{
  // Overlay routing: writes at/above base go to the device, below stay local.
  const device = new Int32Array(8);
  const m = new Machine(pragatiG1());
  m.overlay = {
    base: 100,
    read: (a) => device[a - 100],
    write: (a, v) => { device[a - 100] = v; },
  };
  m.load(assemble(`
        .org 0
        LDI  R1, 42
        ST   R0, 50, R1
        ST   R0, 100, R1
        ST   R0, 103, R1
        LD   R2, R0, 103
        HALT 0
`).image);
  let steps = 0;
  while (m.state === "running" && steps < 1000) { m.step(); steps++; }
  check("overlay: local store stays local", m.mem[50] === 42);
  check("overlay: device store routed", device[0] === 42 && device[3] === 42);
  check("overlay: loads routed back", m.regs[2] === 42);
}

/* ========================================================================= *
 *  E · Composite systems
 * ========================================================================= */
console.log("\n── E · Composite systems (the compatibility runtime) ────────────");

function buildSystem(profileId: string): { sys: CompositeMachine; demo: ReturnType<typeof heteroMatmulDemo> } {
  const profile = SYSTEM_PROFILES.find((p) => p.id === profileId)!;
  const kernels = [
    { name: "matmul8", config: kernelConfig("matmul8") },
    { name: "dot8", config: kernelConfig("dot8") },
  ];
  const sys = new CompositeMachine(profile, kernels);
  const firstE = profile.cores.findIndex((c) => c.kind === "E");
  const firstP = profile.cores.findIndex((c) => c.kind === "P");
  const idleAsm = assemble(IDLE_PROGRAM);

  if (firstE >= 0 && firstP >= 0 && firstE !== firstP) {
    // Heterogeneous split: E-core streams, P-core drives.
    const demo = heteroMatmulDemo(profile.sharedBase, profile.memory.words);
    const streamerAsm = assemble(demo.streamer);
    const driverAsm = assemble(demo.driver);
    if (!streamerAsm.ok || !driverAsm.ok) {
      throw new Error(`demo assembly failed: ${streamerAsm.errors[0]?.message ?? driverAsm.errors[0]?.message}`);
    }
    profile.cores.forEach((c, i) => {
      if (i === firstE) sys.loadCore(i, streamerAsm.image);
      else if (i === firstP) sys.loadCore(i, driverAsm.image);
      else sys.loadCore(i, idleAsm.image);
    });
    return { sys, demo };
  }

  // Uniprocessor: the single core does the whole loop.
  const demo = uniprocMatmulDemo(profile.sharedBase, profile.memory.words);
  const asm = assemble(demo.driver);
  if (!asm.ok) throw new Error(`uniproc assembly failed: ${asm.errors[0]?.message}`);
  profile.cores.forEach((c, i) => {
    sys.loadCore(i, i === Math.max(firstP, firstE, 0) ? asm.image : idleAsm.image);
  });
  return { sys, demo };
}

{
  const { sys, demo } = buildSystem("m3-class");
  const profile = PROFILE_M3_CLASS;

  check("M3-class: 8 cores (4P + 4E)",
    profile.cores.length === 8 &&
    profile.cores.filter((c) => c.kind === "P").length === 4 &&
    profile.cores.filter((c) => c.kind === "E").length === 4);
  check("M3-class: system window inside the core address space",
    profile.sharedBase + FAB_WINDOW + profile.memory.words <= 16384);
  check("M3-class: 48-PE fabric", profile.fabric!.rows * profile.fabric!.cols === 48);

  const r = sys.run();
  check("M3-class: system run completes", r.completed, `ticks ${r.ticks}`);

  const snap = sys.snapshot();
  check("M3-class: every core halted",
    snap.cores.every((c) => c.state === "halted"), snap.cores.map((c) => `${c.name}:${c.state}`).join(" "));
  check("M3-class: streamer exit code 0",
    snap.cores.find((c) => c.name.startsWith("E"))!.exitCode === 0);
  check("M3-class: driver exit code 0",
    snap.cores.find((c) => c.name.startsWith("P"))!.exitCode === 0);
  check("M3-class: fabric done (status 2)", snap.fabric.status === 2, `status ${snap.fabric.status}`);
  check("M3-class: fabric ran once", snap.fabric.runs === 1);
  check("M3-class: fabric cycles = benchmark total (208)",
    snap.fabric.lastCycles === 208, `${snap.fabric.lastCycles}`);
  check("M3-class: 512 PE firings", snap.fabric.lastFirings === 512);

  const chk = sys.peekShared(demo.addresses.CHK);
  check(`M3-class: checksum matches expected (${demo.expectedChecksum})`,
    chk === demo.expectedChecksum, `got ${chk}`);

  const pTx = snap.cores.find((c) => c.name.startsWith("P"))!.tx;
  const spoken = pTx.map((b) => String.fromCharCode(b)).join("");
  check("M3-class: driver speaks the checksum on UART",
    spoken === `C=${demo.expectedChecksum}\n`, JSON.stringify(spoken));

  // Determinism: a full second run attests identically.
  const { sys: sys2 } = buildSystem("m3-class");
  sys2.run();
  check("M3-class: SYSTEM DETERMINISM — attestation equal on re-run",
    sys.attestation() === sys2.attestation(),
    `${sys.attestation()} vs ${sys2.attestation()}`);

  // Tamper evidence: changed data → changed attestation.
  const { sys: sys3 } = buildSystem("m3-class");
  sys3.run();
  sys3.pokeShared(demo.addresses.CHK, chk + 1);
  check("M3-class: tampered shared memory changes the attestation",
    sys3.attestation() !== sys.attestation());
}
{
  // Fabric fault paths, exercised through real MMIO stores.
  const profile = PROFILE_GSIC_ONE;
  const kernels = [{ name: "matmul8", config: kernelConfig("matmul8") }];
  const sys = new CompositeMachine(profile, kernels);
  const T = profile.sharedBase;
  const asm = assemble(`
        .org 0
        LDI  R1, 7
        ST   R0, ${T + 1}, R1   ; TCFG = 7 (invalid — only 1 kernel)
        LD   R2, R0, ${T}       ; read TSTAT
        HALT 0
`);
  sys.loadCore(0, asm.image);
  sys.run();
  const snap = sys.snapshot();
  check("MMIO fault: invalid kernel index → TSTAT 3", snap.fabric.status === 3);
  check("MMIO fault: core can read the fault state", sys.cores[0].machine.regs[2] === 3);

  const sys2 = new CompositeMachine(profile, kernels);
  const asm2 = assemble(`
        .org 0
        LDI  R1, 1
        ST   R0, ${T + 5}, R1   ; TFIRE with no TCFG
        HALT 0
`);
  sys2.loadCore(0, asm2.image);
  sys2.run();
  check("MMIO fault: fire without config → TSTAT 3", sys2.snapshot().fabric.status === 3);

  const sys3 = new CompositeMachine(profile, kernels);
  const asm3 = assemble(`
        .org 0
        LDI  R1, 0
        ST   R0, ${T + 1}, R1   ; TCFG = 0 (matmul8)
        LDI  R1, 1              ; TA = 1 — wildly outside shared memory
        ST   R0, ${T + 2}, R1
        LDI  R1, 1
        ST   R0, ${T + 5}, R1   ; FIRE
        HALT 0
`);
  sys3.loadCore(0, asm3.image);
  sys3.run();
  check("MMIO fault: bad stream window → TSTAT 3", sys3.snapshot().fabric.status === 3);
  check("MMIO fault: error message recorded", !!sys3.snapshot().fabric.error);
}
{
  // M5-class: the projected generation runs the same demo unchanged.
  const { sys, demo } = buildSystem("m5-class");
  check("M5-class: 10 cores (4P + 6E)", PROFILE_M5_CLASS.cores.length === 10);
  const r = sys.run();
  check("M5-class: run completes", r.completed);
  check("M5-class: checksum matches",
    sys.peekShared(demo.addresses.CHK) === demo.expectedChecksum);
  check("M5-class: 64-PE fabric", PROFILE_M5_CLASS.fabric!.rows * PROFILE_M5_CLASS.fabric!.cols === 64);
}
{
  // GSIC-ONE: the native single-core + fabric system.
  const { sys, demo } = buildSystem("gsic-one");
  const r = sys.run();
  check("GSIC-ONE: run completes", r.completed);
  check("GSIC-ONE: checksum matches",
    sys.peekShared(demo.addresses.CHK) === demo.expectedChecksum);
}
{
  // MCU-class: no fabric — the counter demo, the embedded archetype.
  const profile = PROFILE_MCU_CLASS;
  const sys = new CompositeMachine(profile, []);
  const demo = mcuCounterDemo(profile.sharedBase);
  const asm = assemble(demo.program);
  check("MCU-class: counter demo assembles", asm.ok, asm.errors[0]?.message);
  sys.loadCore(0, asm.image);
  const r = sys.run();
  check("MCU-class: run completes", r.completed);
  check("MCU-class: sum 1..100 = 5050", sys.peekShared(demo.chkAddr) === 5050);
  const spoken = sys.snapshot().cores[0].tx.map((b) => String.fromCharCode(b)).join("");
  check("MCU-class: speaks 'S=5050'", spoken === "S=5050\n", JSON.stringify(spoken));
  check("MCU-class: no fabric present", !sys.snapshot().fabric.present);
}

/* ========================================================================= *
 *  F · Profile format — the open "any chip" mechanism
 * ========================================================================= */
console.log("\n── F · Profile format (any chip is a file) ─────────────────────");

for (const p of SYSTEM_PROFILES) {
  const errs = validateProfile(p);
  check(`profile '${p.id}' validates`, errs.length === 0, errs[0]);
}
{
  const map = systemMapOf(PROFILE_M3_CLASS);
  check("M3-class map: TSTAT at sharedBase", map.fabRegs[0].name === "TSTAT" && map.fabRegs[0].addr === PROFILE_M3_CLASS.sharedBase);
  check("M3-class map: data window 2048 words", map.dataEnd - map.dataBase + 1 === 2048);
  check("M3-class map: TFIRE is write-only", map.fabRegs.find((r) => r.name === "TFIRE")!.dir === "WO");
}
{
  // User-defined profile: a custom 2P+2E system, expressed as JSON.
  const custom = {
    format: "GSIC-SYSTEM-1",
    id: "my-custom-soc",
    name: "My Custom SoC",
    compatibility: "user-defined",
    desc: "A community chip class",
    process: "CLOUD-180",
    cores: [
      { name: "P0", kind: "P", ipc: 2, energyScale: 1 },
      { name: "P1", kind: "P", ipc: 2, energyScale: 1 },
      { name: "E0", kind: "E", ipc: 1, energyScale: 0.6 },
      { name: "E1", kind: "E", ipc: 1, energyScale: 0.6 },
    ],
    memory: { words: 512 },
    fabric: { rows: 4, cols: 8 },
    sharedBase: 16384 - 16 - 512,
    notes: ["User-defined"],
  };
  const parsed = parseProfileJson(JSON.stringify(custom));
  check("user profile JSON parses", parsed.ok, parsed.errors[0]);
  if (parsed.ok && parsed.profile) {
    const { sys, demo } = (() => {
      const kernels = [{ name: "matmul8", config: kernelConfig("matmul8") }];
      const sys = new CompositeMachine(parsed.profile!, kernels);
      const demo = heteroMatmulDemo(parsed.profile!.sharedBase, parsed.profile!.memory.words);
      const s = assemble(demo.streamer);
      const d = assemble(demo.driver);
      sys.loadCore(2, s.image); // E0
      sys.loadCore(0, d.image); // P0
      return { sys, demo };
    })();
    const r = sys.run();
    check("user profile system runs", r.completed);
    check("user profile checksum matches",
      sys.peekShared(demo.addresses.CHK) === demo.expectedChecksum);
  }

  // Round-trip: serialize → parse → identical behavior class.
  const rt = parseProfileJson(serializeProfile(PROFILE_M5_CLASS));
  check("serialize→parse round-trip ok", rt.ok && rt.profile!.id === "m5-class", rt.errors[0]);

  // Invalid profiles rejected with reasons.
  const bad = parseProfileJson(JSON.stringify({ format: "GSIC-SYSTEM-1", id: "X", name: "" }));
  check("invalid profile rejected", !bad.ok && bad.errors.length >= 2, bad.errors.join("; "));
  const badJson = parseProfileJson("{not json");
  check("malformed JSON rejected", !badJson.ok);
  const tooBig = parseProfileJson(JSON.stringify({ ...custom, memory: { words: 999999 }, sharedBase: 1000 }));
  check("oversized memory rejected", !tooBig.ok, tooBig.errors.join("; "));
}

/* ========================================================================= *
 *  Summary
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  ITERATION 5 CHECKS: ${passed} passed, ${failures} failed`);
if (failures === 0) {
  console.log("  ✅ ALL GSIC-21 ITERATION 5 “TEJAS” CHECKS PASSED");
  console.log("     The GPU has its end card. Any chip is a file. 🔥");
} else {
  console.log("  ❌ FAILURES PRESENT");
}
console.log("════════════════════════════════════════════════════════════════");
process.exit(failures === 0 ? 0 : 1);
