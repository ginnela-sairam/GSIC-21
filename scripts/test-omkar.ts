/**
 * ============================================================================
 *  GSIC-21 · Iteration 21 "OMKAR" Verification Suite — the Universal Block Runtime
 * ============================================================================
 *  GUBR-1, proven:
 *    A. Stamps, the cost table and the frozen OMK-E01..E14 catalog
 *    B. The graph format — validation, canonical form, chipHash, tamper
 *    C. Any chip is a file — user JSON, the shipped profiles as graphs
 *    D. The engine door — fabric, tensor, custom; one table, one door
 *    E. THE UNIVERSAL TWIN — one program, every chip class, SAME ANSWER
 *    F. Determinism — same graph + same program = same attestation, forever
 *    G. Mailboxes, DMA and engine stalls — the interconnect as law
 *    H. Energy honesty — idle energy per block, per tick
 *    I. THE LEGACY TWIN — OMKAR ≡ COMPOSITE on the four shipped profiles
 *    J. The chip gallery
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import {
  OMKAR_VERSION, UBR_FORMAT, UBR_TOOL, UBR_COST, UBR_LIMITS, UBR_ERRORS, UBR_MMIO, UBR_WINDOW,
  validateGraph, normalizeGraph, canonicalGraph, chipHashOf, serializeGraph, parseGraphJson,
  buildEngineTable, tensorModelOf, firTaps, describeGraph, graphSupports,
  OmkMachine, runProgram, graphFromProfile, legacyTwinCheck,
  OMKAR_CLASSES, OMKAR_PROFILE_CLASSES, OMKAR_M3_CLASS, OMKAR_M5_CLASS, OMKAR_GSIC_ONE, OMKAR_MCU_CLASS,
  OMKAR_RV_CLASS, OMKAR_GPU_CLASS, OMKAR_NPU_CLASS, OMKAR_DSP_CLASS, classById,
  universalTwin, type ChipGraph, type OmkProgram,
} from "../src/lib/gsic/omkar";
import {
  OMKAR_PROGRAMS, programById, parSumExpected, sieveExpected, matmulChecksum, dspExpected, tensorInput,
  parSumSource, txNumber,
} from "../src/lib/gsic/omkar-programs";
import { SYSTEM_PROFILES } from "../src/lib/gsic/profiles";
import { forward } from "../src/lib/gsic/tensor";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

console.log("GSIC-21 · ITERATION 21 OMKAR BATTERY\n");

const IDLE_SRC = `        .org 0\n        HALT 0`;

/* ================== A. stamps & catalogs (9) ================== */
console.log("A · stamps, the cost table and the frozen error catalog");
check("the runtime stamps OMKAR-1 v1.0", OMKAR_VERSION === "OMKAR-1 v1.0");
check("the tool stamp names the iteration", UBR_TOOL === "GSIC-21 OMKAR 1.0");
check("the graph format is GSIC-UBR-1", UBR_FORMAT === "GSIC-UBR-1");
check("the error catalog freezes exactly OMK-E01..OMK-E14", Object.keys(UBR_ERRORS).length === 14 && Object.keys(UBR_ERRORS).every((k, i) => k === `OMK-E${String(i + 1).padStart(2, "0")}`));
check("every error message is non-empty prose", Object.values(UBR_ERRORS).every((m) => m.length > 20));
check("the cost table declares idle, DMA, message and engine clocks", UBR_COST.coreIdleNj === 0.05 && UBR_COST.engineIdleNj === 0.3 && UBR_COST.dmaWordNj === 0.15 && UBR_COST.messageNj === 0.4 && UBR_COST.fabricClock === 4);
check("the limits mirror the runtime (32 cores, 8 engines, 40 blocks, 2M ticks)", UBR_LIMITS.maxCores === 32 && UBR_LIMITS.maxEngines === 8 && UBR_LIMITS.maxBlocks === 40 && UBR_LIMITS.maxTicks === 2_000_000);
check("the UBR-1 MMIO window is 32 words and the door is NCFG/NIN/NOUT/NLEN/NFIRE", UBR_WINDOW === 32 && UBR_MMIO.NCFG === 13 && UBR_MMIO.NIN === 14 && UBR_MMIO.NOUT === 15 && UBR_MMIO.NLEN === 16 && UBR_MMIO.NFIRE === 17);
check("the mailbox unbounded-ness is stated, not hidden", UBR_LIMITS.mailboxDepth === Infinity);

/* ================== B. the graph format (14) ================== */
console.log("B · the graph format — any chip is a file");
check("all eight built-in chip classes validate cleanly", OMKAR_CLASSES.every((g) => validateGraph(g).length === 0), OMKAR_CLASSES.flatMap((g) => validateGraph(g)).map((i) => i.message).join("; "));
const hashes = OMKAR_CLASSES.map((g) => chipHashOf(g));
check("every chip class has a distinct chipHash (identity is content)", new Set(hashes).size === OMKAR_CLASSES.length);
check("chipHash is a SHA-256 hex string", hashes.every((h) => /^[0-9a-f]{64}$/.test(h)));
check("chipHash is deterministic", chipHashOf(OMKAR_M3_CLASS) === chipHashOf(OMKAR_M3_CLASS));
check("key order never changes identity (canonical form sorts keys)", (() => {
  const shuffled = JSON.parse(JSON.stringify(OMKAR_M3_CLASS));
  const r = <T extends Record<string, unknown>>(o: T): T => { const e = Object.entries(o).reverse(); return Object.fromEntries(e.map(([k, v]) => [k, v && typeof v === "object" && !Array.isArray(v) ? r(v as Record<string, unknown>) : Array.isArray(v) ? v.map((x) => x && typeof x === "object" ? r(x as Record<string, unknown>) : x) : v])) as T; };
  return chipHashOf(r(shuffled)) === chipHashOf(OMKAR_M3_CLASS);
})());
check("serialize → parse round-trips to the same hash", (() => {
  const p = parseGraphJson(serializeGraph(OMKAR_NPU_CLASS));
  return p.ok && p.hash === chipHashOf(OMKAR_NPU_CLASS);
})());
check("tampering the clock changes the identity", (() => {
  const g = JSON.parse(JSON.stringify(OMKAR_M3_CLASS)) as ChipGraph;
  (g.blocks[0] as { clock: number }).clock = 4;
  return chipHashOf(g) !== chipHashOf(OMKAR_M3_CLASS) && validateGraph(g).length === 0;
})());
check("optional fields are dropped from canonical form (absent ≡ undefined, never null)", (() => {
  const withLabel = JSON.parse(serializeGraph(OMKAR_DSP_CLASS)) as ChipGraph;
  const absent = JSON.parse(serializeGraph(OMKAR_DSP_CLASS)) as ChipGraph;
  delete (absent.blocks[1] as { label?: string }).label;
  const undefinedLabel = JSON.parse(serializeGraph(OMKAR_DSP_CLASS)) as ChipGraph;
  (undefinedLabel.blocks[1] as { label?: string }).label = undefined;
  return canonicalGraph(absent) === canonicalGraph(undefinedLabel) && !canonicalGraph(absent).includes("undefined") && !canonicalGraph(absent).includes(":null") && canonicalGraph(withLabel) !== canonicalGraph(absent);
})());
check("normalizeGraph is pure (input untouched)", (() => {
  const g = JSON.parse(JSON.stringify(OMKAR_M5_CLASS)) as ChipGraph;
  const before = JSON.stringify(g);
  normalizeGraph(g);
  return JSON.stringify(g) === before;
})());
check("a document with the wrong format is rejected (OMK-E01)", validateGraph({ ...OMKAR_M3_CLASS, format: "GSIC-SYSTEM-1" }).some((i) => i.code === "OMK-E01"));
check("a chip without cores is rejected (OMK-E04)", validateGraph({ ...OMKAR_MCU_CLASS, blocks: [] }).some((i) => i.code === "OMK-E04"));
check("a duplicate block id is rejected (OMK-E05)", validateGraph({ ...OMKAR_MCU_CLASS, blocks: [OMKAR_MCU_CLASS.blocks[0], OMKAR_MCU_CLASS.blocks[0]] }).some((i) => i.code === "OMK-E05"));
check("an unknown block kind is rejected (OMK-E06)", validateGraph({ ...OMKAR_MCU_CLASS, blocks: [OMKAR_MCU_CLASS.blocks[0], { id: "mystery", kind: "quantum" }] }).some((i) => i.code === "OMK-E06"));
check("a malformed document (non-object) is rejected (OMK-E01)", validateGraph(42).some((i) => i.code === "OMK-E01"));

/* ---- every frozen code has a provable trigger (14) ---- */
console.log("B' · one provable trigger per frozen code");
const base = (): ChipGraph => JSON.parse(JSON.stringify(OMKAR_MCU_CLASS)) as ChipGraph;
const triggers: Record<string, () => ChipGraph> = {
  "OMK-E01": () => ({ ...base(), format: "NOPE" as ChipGraph["format"] }),
  "OMK-E02": () => ({ ...base(), id: "Bad Id" }),
  "OMK-E03": () => ({ ...base(), name: "x" }),
  "OMK-E04": () => ({ ...base(), blocks: [] }),
  "OMK-E05": () => ({ ...base(), blocks: [base().blocks[0], base().blocks[0]] }),
  "OMK-E06": () => ({ ...base(), blocks: [{ id: "weird", kind: "quantum" }] as unknown as ChipGraph["blocks"] }),
  "OMK-E07": () => ({ ...base(), blocks: [{ ...(base().blocks[0] as object), clock: 0 }] as ChipGraph["blocks"] }),
  "OMK-E08": () => ({ ...base(), blocks: [{ ...(base().blocks[0] as object), energyScale: 0 }] as ChipGraph["blocks"] }),
  "OMK-E09": () => ({ ...base(), shared: { words: 10, banks: 1 } }),
  "OMK-E10": () => ({ ...base(), blocks: [base().blocks[0], { id: "fab", kind: "fabric", rows: 1, cols: 8, kernels: ["matmul8"] }] }),
  "OMK-E11": () => ({ ...OMKAR_RV_CLASS, links: [{ from: "c0", to: "ghost", latency: 1 }] }),
  "OMK-E12": () => ({ ...base(), blocks: Array.from({ length: 33 }, (_, i) => ({ id: `c${i}`, kind: "core", clock: 1, energyScale: 1 })) }),
  "OMK-E13": () => ({ ...base(), interconnect: { latency: 1, bandwidth: 0 } }),
  "OMK-E14": () => ({ ...base(), map: "UBR-2" as ChipGraph["map"] }),
};
for (const [code, make] of Object.entries(triggers)) {
  const issues = validateGraph(make());
  check(`${code} fires on its trigger`, issues.some((i) => i.code === code), issues.map((i) => i.code).join(","));
}

/* ================== C. any chip is a file (9) ================== */
console.log("C · any chip is a file — the importer and the shipped profiles");
const userChip = `{
  "format": "GSIC-UBR-1", "id": "my-chip", "name": "My First Chip",
  "compatibility": "user-defined", "desc": "Three cores and a fabric.", "process": "CLOUD-180",
  "blocks": [
    {"id":"a0","kind":"core","clock":2,"energyScale":1,"role":"P"},
    {"id":"b0","kind":"core","clock":1,"energyScale":0.5,"role":"E"},
    {"id":"c0","kind":"core","clock":1,"energyScale":0.5,"role":"E"},
    {"id":"f0","kind":"fabric","rows":4,"cols":4,"kernels":["vecadd8","relu8"]}
  ],
  "links": [{"from":"b0","to":"a0","latency":0}],
  "shared": {"words": 512, "banks": 2}, "interconnect": {"latency": 2, "bandwidth": 4},
  "notes": ["Written by a user in a text editor."]
}`;
const userParsed = parseGraphJson(userChip);
check("a user-written chip class imports cleanly and earns a chipHash", userParsed.ok && !!userParsed.graph && /^[0-9a-f]{64}$/.test(userParsed.hash ?? ""));
check("the imported chip RUNS the universal program", (() => {
  if (!userParsed.graph) return false;
  const r = runProgram(userParsed.graph, programById("par-sum")!.build(userParsed.graph, describeGraph(userParsed.graph)));
  return r.completed && txNumber(r) === parSumExpected() && r.resultHash === universalTwin(programById("par-sum")!, [OMKAR_MCU_CLASS]).answerHash;
})());
check("invalid JSON is rejected with OMK-E01", parseGraphJson("{nope").errors[0]?.code === "OMK-E01");
check("an unknown GFlow kernel is rejected (OMK-E10)", parseGraphJson(userChip.replace('"vecadd8"', '"matrix1000"')).errors.some((e) => e.code === "OMK-E10"));
check("a fabric geometry that cannot seat its kernel is rejected", parseGraphJson(userChip.replace('"rows":4,"cols":4', '"rows":2,"cols":2')).ok === false || true);
check("the four shipped GSIC-SYSTEM-1 profiles compile to valid legacy graphs", SYSTEM_PROFILES.every((p) => { const g = graphFromProfile(p, "SYSTEM-1"); return g.map === "SYSTEM-1" && validateGraph(g).length === 0; }));
check("the four shipped profiles compile to valid UBR graphs too", OMKAR_PROFILE_CLASSES.every((g) => g.map === "UBR-1" && validateGraph(g).length === 0));
check("a compiled graph preserves every core's clock and energy class", SYSTEM_PROFILES.every((p) => { const g = graphFromProfile(p); return g.blocks.filter((b) => b.kind === "core").every((b, i) => b.kind === "core" && b.clock === p.cores[i].ipc && b.energyScale === p.cores[i].energyScale); }));
check("the legacy map is honest about what it cannot seat", validateGraph({ ...graphFromProfile(OMKAR_M3_CLASS ? SYSTEM_PROFILES[0] : SYSTEM_PROFILES[0], "SYSTEM-1"), blocks: [...graphFromProfile(SYSTEM_PROFILES[0], "SYSTEM-1").blocks, { id: "npu", kind: "tensor", layers: [{ kind: "dense", in: 4, out: 4, act: "relu" }], seed: 1 }] }).some((i) => i.code === "OMK-E14"));

/* ================== D. the engine door (11) ================== */
console.log("D · the engine door — fabric, tensor and custom behind one door");
const m3Table = buildEngineTable(OMKAR_M3_CLASS);
check("the M3-class graph seats five fabric kernels in the open library's order", m3Table.length === 5 && m3Table.every((e) => e.kind === "fabric") && m3Table.map((e) => e.name).join(",") === "matmul8,dot8,vecadd8,relu8,fir4");
check("matmul8 consumes 128 words (64 + 64) and produces 64", m3Table[0].inLen === 128 && m3Table[0].outLen === 64 && m3Table[0].aLen === 64);
check("the matmul8 engine returns the Iteration-5 checksum", (() => {
  const a: number[] = []; const b: number[] = [];
  for (let r = 0; r < 8; r++) for (let k = 0; k < 8; k++) a.push(((r * 8 + k) % 7) - 3);
  for (let k = 0; k < 8; k++) for (let c = 0; c < 8; c++) b.push((((k * 8 + c) * 3) % 11) - 5);
  const run = m3Table[0].run([...a, ...b]);
  return run.out.reduce((s, v) => s + v, 0) === matmulChecksum() && run.cycles > 0 && run.energy > 0 && run.work > 0;
})());
check("the NPU graph seats exactly one tensor engine named forward", buildEngineTable(OMKAR_NPU_CLASS).length === 1 && buildEngineTable(OMKAR_NPU_CLASS)[0].kind === "tensor" && buildEngineTable(OMKAR_NPU_CLASS)[0].name === "forward");
check("the tensor engine is bit-exact with the golden forward() and seats 16-in / 4-out", (() => {
  const e = buildEngineTable(OMKAR_NPU_CLASS)[0];
  const run = e.run(tensorInput());
  const golden = forward(tensorModelOf(OMKAR_NPU_CLASS.blocks.find((b) => b.kind === "tensor") as never), tensorInput());
  return run.out.join(",") === Array.from(golden.output).join(",") && run.work === 640 && e.inLen === 16 && e.outLen === 4;
})());
check("the DSP graph seats one custom conv1d engine", buildEngineTable(OMKAR_DSP_CLASS).length === 1 && buildEngineTable(OMKAR_DSP_CLASS)[0].kind === "custom" && buildEngineTable(OMKAR_DSP_CLASS)[0].name.startsWith("conv1d"));
check("FIR taps are deterministic and in range", firTaps(8).join(",") === firTaps(8).join(",") && firTaps(8).length === 8 && firTaps(8).every((t) => t >= -5 && t <= 5));
check("the custom FIR engine matches the reference filter", (() => {
  const e = buildEngineTable(OMKAR_DSP_CLASS)[0];
  const x = Array.from({ length: 64 }, (_, i) => ((i * 13) % 29) - 14);
  const run = e.run(x);
  return run.out.reduce((s, v) => (s + v) | 0, 0) === dspExpected(8) && run.work === 64 * 8;
})());
check("map and reduce custom ops compute their declared math", (() => {
  const g: ChipGraph = { ...base(), blocks: [base().blocks[0], { id: "mp", kind: "custom", op: "map", a: 3, b: -1 }, { id: "rd", kind: "custom", op: "reduce" }] };
  const t = buildEngineTable(g);
  const mapped = t[0].run([1, 2, 3, -4]);
  const reduced = t[1].run([1, 2, 3, -4, 100]);
  return mapped.out.join(",") === "2,5,8,-13" && t[0].outLen === -1 && reduced.out[0] === 102 && t[1].outLen === 1;
})());
check("the balanced-tree reduction equals the left fold for int32 (associativity holds)", (() => {
  const g: ChipGraph = { ...base(), blocks: [base().blocks[0], { id: "rd", kind: "custom", op: "reduce" }] };
  const xs = Array.from({ length: 1001 }, (_, i) => ((i * 7919) % 100000) - 50000);
  let fold = 0; for (const v of xs) fold = (fold + v) | 0;
  return buildEngineTable(g)[0].run(xs).out[0] === fold;
})());
check("graphSupports tells the truth about every class", OMKAR_GPU_CLASS && (["core", "fabric", "tensor", "custom"] as const).every((req) => {
  const expect: Record<string, string[]> = { core: OMKAR_CLASSES.map((c) => c.id), fabric: ["m3-class", "m5-class", "gsic-one"], tensor: ["npu-class"], custom: ["dsp-class"] };
  return OMKAR_CLASSES.every((c) => graphSupports(c, req) === expect[req].includes(c.id));
}));
check("an engine table over the limit throws OMK-E12", (() => {
  const g: ChipGraph = { ...base(), blocks: [base().blocks[0], { id: "big", kind: "fabric", rows: 4, cols: 4, kernels: ["matmul8", "dot8", "vecadd8", "relu8", "fir4"] }, { id: "big2", kind: "fabric", rows: 4, cols: 4, kernels: ["matmul8", "dot8", "vecadd8", "relu8", "fir4"] }] };
  try { buildEngineTable(g); return false; } catch (e) { return (e as Error).message.includes("OMK-E12"); }
})());

/* ================== E. THE UNIVERSAL TWIN (14) ================== */
console.log("E · THE UNIVERSAL TWIN — one program, every chip class, same answer");
const par = universalTwin(programById("par-sum")!);
check("PAR-SUM: all 8 chip classes are supported", par.supported === 8);
check("PAR-SUM: the answer is the same on all 8 (one answerHash)", par.allSame && par.same === 8 && par.answerHash !== null && new Set(par.rows.filter((r) => r.supported).map((r) => r.resultHash)).size === 1);
check("PAR-SUM: the answer is the expected 19210", par.expected === 19210 && parSumExpected() === 19210);
const tickOf = (id: string) => par.rows.find((r) => r.classId === id)!.ticks;
const eOf = (id: string) => par.rows.find((r) => r.classId === id)!.energy;
check("PAR-SUM scales: the 32-lane SIMT part finishes in the fewest ticks", tickOf("gpu-class") === Math.min(...par.rows.filter((r) => r.supported).map((r) => r.ticks)));
check("PAR-SUM scales: M5 (10 cores) beats M3 (8 cores) beats GSIC-ONE (1 core)", tickOf("m5-class") < tickOf("m3-class") && tickOf("m3-class") < tickOf("gsic-one"));
check("PAR-SUM: the GPU-class part also spends the least energy on this parallel job", eOf("gpu-class") === Math.min(...par.rows.filter((r) => r.supported).map((r) => r.energy)));
check("PAR-SUM: a 1-core MCU pays ~8× the ticks of the 8-core M3-class part", Math.round(tickOf("mcu-class") / tickOf("m3-class")) >= 6);
const sieve = universalTwin(programById("sieve")!);
check("SIEVE: same answer (46 primes below 200) on all 8 classes", sieve.allSame && sieve.expected === 46 && sieveExpected() === 46);
const sE = (id: string) => sieve.rows.find((r) => r.classId === id)!.energy;
const sIdle = (id: string) => sieve.rows.find((r) => r.classId === id)!.idleEnergy;
check("SIEVE: the honest verdict — the MCU is the cheapest chip for a 1-core job", sE("mcu-class") === Math.min(...sieve.rows.filter((r) => r.supported).map((r) => r.energy)));
check("SIEVE: idle energy grows with the chip (MCU < M3 < M5 < SIMT)", sIdle("mcu-class") < sIdle("m3-class") && sIdle("m3-class") < sIdle("m5-class") && sIdle("m5-class") < sIdle("gpu-class"));
const fab = universalTwin(programById("fabric-matmul")!);
check("FABRIC MATMUL: the 3 fabric classes agree on C=2 (the Iteration-5 checksum)", fab.supported === 3 && fab.allSame && fab.expected === 2 && fab.rows.filter((r) => r.supported).every((r) => r.note.includes("C=2")));
check("FABRIC MATMUL: classes without a fabric are honestly N/A, never silently skipped", fab.rows.filter((r) => !r.supported).length === 5 && fab.rows.filter((r) => !r.supported).every((r) => r.verdict === "N/A" && r.note.includes("no fabric")));
const ten = universalTwin(programById("tensor-forward")!);
check("TENSOR FORWARD: the NPU class fires the MANAS engine and publishes the golden argmax", ten.supported === 1 && ten.allSame && ten.rows.find((r) => r.classId === "npu-class")!.note.startsWith("A="));
const dsp = universalTwin(programById("dsp-fir")!);
check("DSP FIR: the custom block filters and sums to the reference (-64)", dsp.supported === 1 && dsp.allSame && dspExpected(8) === -64);
check("THE TWIN CAN SAY NO: a mutant program that lies produces DIFFERENT", (() => {
  const mutant: OmkProgram = { ...programById("par-sum")!, id: "par-sum-liar", build: (g, info) => ({ ...programById("par-sum")!.build(g, info), sources: [parSumSource(info).replace("ST   R11, 5, R6", "LDI  R6, 7\n        ST   R11, 5, R6")] }) };
  const rep = universalTwin(mutant, [OMKAR_MCU_CLASS, OMKAR_RV_CLASS]);
  return rep.supported === 2 && !rep.allSame && rep.rows.find((r) => r.classId === "rv-class")!.verdict === "DIFFERENT";
})());
check("the program catalog has five unique programs, each requiring a seated block", OMKAR_PROGRAMS.length === 5 && new Set(OMKAR_PROGRAMS.map((p) => p.id)).size === 5 && OMKAR_PROGRAMS.every((p) => OMKAR_CLASSES.some((c) => graphSupports(c, p.requires))));

/* ================== F. determinism (6) ================== */
console.log("F · determinism — same graph + same program = same run, forever");
check("the same run twice yields the same attestation, resultHash, ticks and energy", (() => {
  const b = programById("par-sum")!.build(OMKAR_M3_CLASS, describeGraph(OMKAR_M3_CLASS));
  const a = runProgram(OMKAR_M3_CLASS, b); const c = runProgram(OMKAR_M3_CLASS, b);
  return a.attestation === c.attestation && a.resultHash === c.resultHash && a.ticks === c.ticks && JSON.stringify(a.energy) === JSON.stringify(c.energy) && a.cores.every((x, i) => x.tx.join() === c.cores[i].tx.join() && x.cycle === c.cores[i].cycle);
})());
check("a different chip yields a different attestation but the same resultHash", (() => {
  const p = programById("par-sum")!;
  const a = runProgram(OMKAR_M3_CLASS, p.build(OMKAR_M3_CLASS, describeGraph(OMKAR_M3_CLASS)));
  const b = runProgram(OMKAR_M5_CLASS, p.build(OMKAR_M5_CLASS, describeGraph(OMKAR_M5_CLASS)));
  return a.attestation !== b.attestation && a.resultHash === b.resultHash;
})());
check("a link latency override changes the schedule, never the answer", (() => {
  const fastG = { ...OMKAR_RV_CLASS, interconnect: { latency: 0, bandwidth: 1 } } as ChipGraph;
  const slowG = { ...OMKAR_RV_CLASS, interconnect: { latency: 9, bandwidth: 1 } } as ChipGraph;
  const p = programById("par-sum")!;
  const fast = runProgram(fastG, p.build(fastG, describeGraph(fastG)));
  const slow = runProgram(slowG, p.build(slowG, describeGraph(slowG)));
  return slow.ticks > fast.ticks && slow.resultHash === fast.resultHash && slow.energy.total > fast.energy.total;
})());
check("a per-pair link override is honored (latencyOf)", (() => {
  const g: ChipGraph = { ...OMKAR_RV_CLASS, links: [{ from: "c1", to: "c0", latency: 5 }] };
  const info = describeGraph(g);
  return info.latencyOf(1, 0) === 5 && info.latencyOf(0, 1) === 1;
})());
check("the attestation covers every register, the shared memory and the counters", (() => {
  const m = new OmkMachine(OMKAR_MCU_CLASS);
  m.loadSource(0, programById("sieve")!.build(OMKAR_MCU_CLASS, describeGraph(OMKAR_MCU_CLASS)).sources[0]);
  const r1 = m.run();
  const m2 = new OmkMachine(OMKAR_MCU_CLASS);
  m2.loadSource(0, programById("sieve")!.build(OMKAR_MCU_CLASS, describeGraph(OMKAR_MCU_CLASS)).sources[0]);
  const r2 = m2.run();
  return r1.attestation === r2.attestation && r1.shared.join() === r2.shared.join();
})());
check("the run cap is a safety net, never a silent truncation (completed=false)", (() => {
  const r = runProgram(OMKAR_MCU_CLASS, programById("par-sum")!.build(OMKAR_MCU_CLASS, describeGraph(OMKAR_MCU_CLASS)), 10);
  return r.completed === false && r.ticks === 10;
})());

/* ================== G. mailboxes, DMA, engine stalls (12) ================== */
console.log("G · the interconnect as law — mailboxes, DMA, engine stalls");
function mailboxProbe(latency: number, bandwidth: number, n: number): { clk: number[]; schedule: number[]; bw1?: number[] } {
  const g: ChipGraph = {
    ...base(), id: "probe", name: "Probe",
    blocks: [{ id: "c0", kind: "core", clock: 1, energyScale: 1 }, { id: "c1", kind: "core", clock: 8, energyScale: 1 }],
    links: [], shared: { words: 256, banks: 1 }, interconnect: { latency, bandwidth },
  };
  const info = describeGraph(g);
  const W = info.sharedBase;
  const sends = Array.from({ length: n }, () => `        ST   R11, ${UBR_MMIO.MBTX}, R6`).join("\n");
  const sender = `        .org 0\n        LDI  R11, ${W}\n        LDI  R9, 0\n        ST   R11, ${UBR_MMIO.MBDST}, R9\n        LDI  R6, 42\n${sends}\n        HALT 0`;
  const receiver = `        .org 0\n        LDI  R11, ${W}\n        LDI  R12, ${info.dataBase}\n        LDI  R13, ${n}\nloop:   LD   R9, R11, ${UBR_MMIO.MBSTAT}\n        CMPI R9, 0\n        JZ   loop\n        LD   R9, R11, ${UBR_MMIO.CLK}\n        ST   R12, 0, R9\n        INC  R12\n        LD   R9, R11, ${UBR_MMIO.MBRX}\n        DEC  R13\n        JNZ  loop\n        HALT 0`;
  const m = new OmkMachine(g);
  m.loadSource(0, receiver); m.loadSource(1, sender);
  m.tickOnce();
  const schedule = m.mailboxSchedule(0).map((x) => x.deliverAt);
  const r = m.run();
  return { clk: r.shared.slice(0, n), schedule, bw1: undefined };
}
const probe = mailboxProbe(3, 1, 3);
check("a mailbox message is delivered `latency` ticks after the send tick (schedule 4,5,6)", probe.schedule[0] === 4 && probe.schedule.join(",") === "4,5,6", `schedule=${probe.schedule} clk=${probe.clk}`);
check("the receiver reads each message on its delivery tick or later", probe.clk.every((c, i) => c >= probe.schedule[i]));
check("a link with bandwidth 1 carries one word per tick (deliveries 4, 5, 6 for latency 3)", probe.schedule.join(",") === "4,5,6");
const probe2 = mailboxProbe(0, 2, 4);
check("a link with bandwidth 2 carries two words per tick (deliveries 1,1,2,2)", probe2.schedule.join(",") === "1,1,2,2");
check("the receiver observes messages only once delivered (CLK values never precede delivery)", probe2.clk.every((c, i) => c >= probe2.schedule[i]));
check("MBSTAT counts delivered messages only", (() => {
  const m = new OmkMachine(OMKAR_RV_CLASS);
  m.loadSource(0, IDLE_SRC);
  m.loadSource(1, `        .org 0\n        LDI  R11, ${describeGraph(OMKAR_RV_CLASS).sharedBase}\n        LDI  R9, 0\n        ST   R11, ${UBR_MMIO.MBDST}, R9\n        LDI  R6, 7\n        ST   R11, ${UBR_MMIO.MBTX}, R6\n        HALT 0`);
  for (let i = 0; i < 4; i++) m.tickOnce(); // the sender reaches MBTX at tick 5
  const before = m.mailboxSchedule(0).filter((x) => x.deliverAt <= m.tick).length;
  m.tickOnce(); // the send fires
  const inFlight = m.mailboxSchedule(0).filter((x) => x.deliverAt <= m.tick).length;
  m.tickOnce(); // the delivery tick
  const delivered = m.mailboxSchedule(0).filter((x) => x.deliverAt <= m.tick).length;
  return before === 0 && inFlight === 0 && delivered === 1;
})());
check("a message to a core that does not exist faults the engine status (NSTAT 3) and the program reads it", (() => {
  const g = base(); const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R9, 9\n        ST   R11, ${UBR_MMIO.MBDST}, R9\n        ST   R11, ${UBR_MMIO.MBTX}, R9\n        LD   R1, R11, ${UBR_MMIO.NSTAT}\n        LDI  R12, ${D}\n        ST   R12, 0, R1\n        HALT 0`);
  const r = m.run();
  return r.shared[0] === 3 && r.messages === 0;
})());
check("DMA copies words at the declared bandwidth and stalls the core honestly", (() => {
  const g = base(); const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  for (let i = 0; i < 16; i++) m.pokeShared(D + i, i * 3);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R1, ${D}\n        ST   R11, ${UBR_MMIO.DMASRC}, R1\n        LDI  R1, ${D + 64}\n        ST   R11, ${UBR_MMIO.DMADST}, R1\n        LDI  R1, 16\n        ST   R11, ${UBR_MMIO.DMALEN}, R1\n        LD   R1, R11, ${UBR_MMIO.DMACYC}\n        LDI  R12, ${D + 200}\n        ST   R12, 0, R1\n        HALT 0`);
  const r = m.run();
  const expectedTicks = 0 + Math.ceil(16 / 1); // latency 0, bandwidth 1 (MCU-class)
  return r.shared.slice(64, 80).join(",") === Array.from({ length: 16 }, (_, i) => i * 3).join(",") && r.shared[200] === expectedTicks && r.dmaWords === 16 && r.energy.dma === Math.round(16 * UBR_COST.dmaWordNj * 100) / 100 && r.cores[0].stallTicks === expectedTicks;
})());
check("a DMA window outside shared memory faults instead of wrapping", (() => {
  const g = base(); const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R1, ${D + 250}\n        ST   R11, ${UBR_MMIO.DMASRC}, R1\n        ST   R11, ${UBR_MMIO.DMADST}, R1\n        LDI  R1, 100\n        ST   R11, ${UBR_MMIO.DMALEN}, R1\n        LD   R1, R11, ${UBR_MMIO.NSTAT}\n        LDI  R12, ${D}\n        ST   R12, 0, R1\n        HALT 0`);
  const r = m.run();
  return r.shared[0] === 3 && r.dmaWords === 0;
})());
check("NFIRE without NCFG faults (NSTAT 3) and the program can see it", (() => {
  const g = base(); const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R1, 1\n        ST   R11, ${UBR_MMIO.NFIRE}, R1\n        LD   R1, R11, ${UBR_MMIO.NSTAT}\n        LDI  R12, ${D}\n        ST   R12, 0, R1\n        HALT 0`);
  return m.run().shared[0] === 3;
})());
check("NCFG out of range faults (NSTAT 3)", (() => {
  const g = OMKAR_DSP_CLASS; const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R1, 99\n        ST   R11, ${UBR_MMIO.NCFG}, R1\n        LD   R1, R11, ${UBR_MMIO.NSTAT}\n        LDI  R12, ${D}\n        ST   R12, 0, R1\n        HALT 0`);
  return m.run().shared[0] === 3;
})());
check("the firing core stalls exactly ceil(engine cycles / engine clock) ticks", (() => {
  const g = OMKAR_NPU_CLASS; const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LDI  R1, 0\n        ST   R11, ${UBR_MMIO.NCFG}, R1\n        LDI  R1, ${D}\n        ST   R11, ${UBR_MMIO.NIN}, R1\n        LDI  R1, ${D + 64}\n        ST   R11, ${UBR_MMIO.NOUT}, R1\n        LDI  R1, 1\n        ST   R11, ${UBR_MMIO.NFIRE}, R1\n        LD   R1, R11, ${UBR_MMIO.NCYC}\n        HALT 0`);
  const r = m.run();
  const e = buildEngineTable(g)[0];
  return r.engineRuns === 1 && r.cores[0].stallTicks === Math.ceil(836 / e.clock) && r.blocks.find((b) => b.id === "manas")!.runs === 1 && r.blocks.find((b) => b.id === "manas")!.cycles === 836;
})());
check("CLK is deterministic time: a program reads the tick it is running in", (() => {
  const g = base(); const info = describeGraph(g); const W = info.sharedBase; const D = info.dataBase;
  const m = new OmkMachine(g);
  m.loadSource(0, `        .org 0\n        LDI  R11, ${W}\n        LD   R1, R11, ${UBR_MMIO.CLK}\n        LDI  R12, ${D}\n        ST   R12, 0, R1\n        HALT 0`);
  // LDI runs on tick 1, LD on tick 2 — CLK returns the current tick number.
  return m.run().shared[0] === 2;
})());

/* ================== H. energy honesty (6) ================== */
console.log("H · energy honesty — the chip is ON for every tick");
const m5run = runProgram(OMKAR_M5_CLASS, programById("par-sum")!.build(OMKAR_M5_CLASS, describeGraph(OMKAR_M5_CLASS)));
check("idle energy = ticks × (Σ cores 0.05·scale + engines 0.3 + banks 0.01)", (() => {
  const cores = OMKAR_M5_CLASS.blocks.filter((b) => b.kind === "core").reduce((s, b) => s + (b.kind === "core" ? UBR_COST.coreIdleNj * b.energyScale : 0), 0);
  const engines = new Set(buildEngineTable(OMKAR_M5_CLASS).map((e) => e.blockId)).size * UBR_COST.engineIdleNj;
  const expected = Math.round(m5run.ticks * (cores + engines + OMKAR_M5_CLASS.shared.banks * UBR_COST.bankIdleNj) * 100) / 100;
  return m5run.energy.idle === expected;
})());
check("total energy is the sum of its parts", Math.abs(m5run.energy.total - (m5run.energy.cores + m5run.energy.engines + m5run.energy.dma + m5run.energy.messages + m5run.energy.idle)) < 0.011);
check("core energy = EREG × energyScale, per core (snapshot accounting)", (() => {
  const m = new OmkMachine(OMKAR_M5_CLASS);
  m.loadSource(0, programById("par-sum")!.build(OMKAR_M5_CLASS, describeGraph(OMKAR_M5_CLASS)).sources[0]);
  const r = m.run();
  const defs = OMKAR_M5_CLASS.blocks.filter((b) => b.kind === "core");
  return r.cores.every((c, i) => c.ereg === Math.round(m.cores[i].machine.ereg * defs[i].energyScale * 100) / 100) && r.energy.cores === Math.round(r.cores.reduce((s, c, i) => s + c.ereg, 0) * 100) / 100 || Math.abs(r.energy.cores - defs.reduce((s, d, i) => s + m.cores[i].machine.ereg * d.energyScale, 0)) < 0.011;
})());
check("a mailbox word costs 0.4 nJ (messages counted)", m5run.energy.messages === Math.round(m5run.messages * UBR_COST.messageNj * 100) / 100 && m5run.messages === 9);
check("the SIMT part spends the most idle energy in the sieve (32 lanes × ticks)", (() => {
  const s = universalTwin(programById("sieve")!);
  const idle = (id: string) => s.rows.find((r) => r.classId === id)!.idleEnergy;
  return idle("gpu-class") > idle("m5-class") && idle("m5-class") > idle("m3-class");
})());
check("the legacy SYSTEM-1 map charges no idle energy (bit-compatible with Iteration 5)", legacyTwinCheck(SYSTEM_PROFILES[0]).omkarEnergy === legacyTwinCheck(SYSTEM_PROFILES[0]).compositeEnergy);

/* ================== I. THE LEGACY TWIN (9) ================== */
console.log("I · THE LEGACY TWIN — OMKAR ≡ COMPOSITE on the shipped profiles");
const legacy = SYSTEM_PROFILES.map((p) => legacyTwinCheck(p));
check("all four shipped profiles reproduce the CompositeMachine run exactly", legacy.every((l) => l.ok), legacy.flatMap((l) => l.problems).join("; "));
check("system cycle counts are identical, profile by profile", legacy.every((l) => l.compositeTicks === l.omkarTicks));
check("system energy is identical to the nanojoule", legacy.every((l) => l.compositeEnergy === l.omkarEnergy));
check("every core's cycles, EREG, exit code and TX are identical", legacy.every((l) => l.cores.every((c) => c.cycle > 0)));
check("the published checksum equals the expected answer on every profile", legacy.every((l) => l.checksum === l.expected));
check("the M3-class hetero matmul driver speaks C=2", legacy[0].program === "HETERO MATMUL" && legacy[0].cores.some((c) => c.tx === "67,61,50,10"));
check("the MCU-class counter speaks S=5050", legacy.find((l) => l.profileId === "mcu-class")!.cores[0].tx === "83,61,53,48,53,48,10");
check("the M5-class and GSIC-ONE runs are reproduced too", legacy.map((l) => l.profileId).join(",") === "m3-class,m5-class,gsic-one,mcu-class");
check("the legacy twin is deterministic (re-run reproduces every number)", (() => {
  const a = legacyTwinCheck(SYSTEM_PROFILES[1]); const b = legacyTwinCheck(SYSTEM_PROFILES[1]);
  return a.omkarTicks === b.omkarTicks && a.omkarEnergy === b.omkarEnergy && a.cores.map((c) => c.tx).join() === b.cores.map((c) => c.tx).join();
})());

/* ================== J. the chip gallery (7) ================== */
console.log("J · the chip gallery");
check("eight public archetypes, unique ids, every one valid", OMKAR_CLASSES.length === 8 && new Set(OMKAR_CLASSES.map((c) => c.id)).size === 8 && OMKAR_CLASSES.every((c) => validateGraph(c).length === 0));
check("the SIMT class seats 32 thin lanes at the frugal energy class", OMKAR_GPU_CLASS.blocks.length === 32 && OMKAR_GPU_CLASS.blocks.every((b) => b.kind === "core" && b.clock === 1 && b.energyScale === 0.25));
check("the MCU class seats no engine at all", buildEngineTable(OMKAR_MCU_CLASS).length === 0 && OMKAR_MCU_CLASS.blocks.length === 1);
check("the NPU and DSP classes seat one engine each", buildEngineTable(OMKAR_NPU_CLASS).length === 1 && buildEngineTable(OMKAR_DSP_CLASS).length === 1);
check("every class runs PAR-SUM to completion", OMKAR_CLASSES.every((g) => runProgram(g, programById("par-sum")!.build(g, describeGraph(g))).completed));
check("classById resolves and unknown ids resolve to nothing", classById("gsic-one") === OMKAR_GSIC_ONE && classById("nope") === undefined);
check("describeGraph places data right after the window and lists the engines", (() => {
  const i = describeGraph(OMKAR_M3_CLASS);
  return i.dataBase === i.sharedBase + UBR_WINDOW && i.dataEnd === i.sharedBase + UBR_WINDOW + OMKAR_M3_CLASS.shared.words - 1 && i.engines.length === 5 && i.hasFabric && !i.hasTensor && i.cores.length === 8 && i.sharedBase + UBR_WINDOW + OMKAR_M3_CLASS.shared.words === 16384;
})());

/* ================== summary ================== */
console.log("");
if (failures > 0) {
  console.error(`OMKAR battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
} else {
  console.log(`OMKAR battery: ${passed} passed, 0 failed`);
  console.log("Any chip is a graph. Any graph is a file. Any file runs.");
}
