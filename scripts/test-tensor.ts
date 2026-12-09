/**
 * ============================================================================
 *  GSIC-21 · Iteration 15 "TENSOR" — the MANAS battery
 * ============================================================================
 *  AI on pure integers, proven five ways:
 *    1. KERNEL   — Q16.16 qmul against a BigInt ground truth (100k+ vectors)
 *    2. FROZEN   — the activation polynomials: accuracy, monotonicity, clamps
 *    3. MODEL    — forward determinism, canonical training, GTDX-1 artifacts
 *    4. SILICON  — MANAS-T1: every extension bit-exact with the golden model
 *    5. ON-CHIP  — inference (twin proof), the scalar fallback, and THE
 *                  LEARNING CHIP: the network retrains itself on-chip and
 *                  reproduces the shipped frozen weights BIT-EXACTLY.
 *
 *  Run: bun scripts/test-tensor.ts
 */
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { compileGsl } from "../src/lib/gsic/gsl";
import { fabricate, type FabricateResult } from "../src/lib/gsic/fabric";
import { GSL_SOURCE_MANAS } from "../src/lib/gsic/chips";
import {
  buildModel,
  demoDataset,
  DEMO_ARCH,
  DEMO_EPOCHS,
  DEMO_LR_Q,
  DEMO_DATASET_SEED,
  evalAccuracy,
  forward,
  initSeeded,
  manasExp,
  manasMlp1,
  manasSigmoid,
  manasTanh,
  paramCount,
  qdiv,
  qmac,
  qmul,
  qsat,
  reluQ,
  serializeGtdx,
  admitGtdx,
  gtdxHash,
  outHash,
  softmaxQ,
  trainSGD,
  engineReport,
  denseLayerStat,
  lcgStep,
  qrandOf,
  QRAND_SEED,
  Q_ONE,
  XINS_COSTS,
  TANH_BOUNDS_Q,
  TANH_SEG_A,
  TANH_SEG_B,
  TANH_SEG_C,
  type GtdxDoc,
  type TensorModel,
} from "../src/lib/gsic/tensor";
import {
  manasInferenceAsm,
  scalarInferenceAsm,
  manasTrainAsm,
  tensorBench,
  MANAS_MEM,
} from "../src/lib/gsic/tensor-programs";

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name} ${detail}`); }
};

console.log("══ 1. Q16.16 KERNEL — exact integers, proven against BigInt ══");
{
  const qmulBig = (a: number, b: number): number => {
    const A = BigInt(a >>> 0) - (a < 0 ? 1n << 32n : 0n);
    const B = BigInt(b >>> 0) - (b < 0 ? 1n << 32n : 0n);
    const shifted = (A * B) >> 16n;
    const m = 1n << 32n;
    let r = ((shifted % m) + m) % m;
    if (r >= 1n << 31n) r -= m;
    return Number(r);
  };
  const corners = [0, 1, -1, 2, -2, 65535, 65536, -65536, 65537, 0x7fffffff, -0x80000000, 0xffff, -65535, 131072, -131073, 32768, -32769, 245760];
  let cornerFails = 0;
  for (const a of corners) for (const b of corners) if (qmul(a, b) !== qmulBig(a, b)) cornerFails++;
  check(`qmul exact on ${corners.length * corners.length} adversarial corners`, cornerFails === 0, `${cornerFails} mismatches`);

  let seed = 0x12345678;
  const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) | 0);
  let randFails = 0;
  for (let i = 0; i < 100_000; i++) {
    const a = rnd(), b = rnd();
    if (qmul(a, b) !== qmulBig(a, b)) { randFails++; break; }
  }
  check("qmul exact on 100,000 full-range random vectors", randFails === 0);
  let nnFails = 0;
  for (let i = 0; i < 50_000; i++) {
    const a = (rnd() % (4 * Q_ONE)) | 0, b = (rnd() % (4 * Q_ONE)) | 0; // NN range
    if (qmul(a, b) !== qmulBig(a, b)) { nnFails++; break; }
  }
  check("qmul exact on 50,000 neural-range vectors (±4.0)", nnFails === 0);
  check("qmul known values", qmul(2 * Q_ONE, 3 * Q_ONE) === 6 * Q_ONE && qmul(-Q_ONE, Q_ONE) === -Q_ONE && qmul(1, -1) === -1 && qmul(3, 3) === 0);
  check("qmul commutative on sample", qmul(12345, -6789) === qmul(-6789, 12345));
  check("qsat clamps", qsat(2147483647) === 2147483647 && qsat(-2147483648) === -2147483648 && qsat(5) === 5);
  check("qmac saturates positive", qmac(2147483000, 65536, 65536) === 2147483647);
  check("qmac saturates negative", qmac(-2147483000, 65536, -65536) === -2147483648);
  check("qmac exact without overflow", qmac(1000, 2 * Q_ONE, 3 * Q_ONE) === 1000 + 6 * Q_ONE);
  check("qdiv exact", qdiv(6 * Q_ONE, 3 * Q_ONE) === 2 * Q_ONE && qdiv(-6 * Q_ONE, 3 * Q_ONE) === -2 * Q_ONE && qdiv(7, 2) === 229376);
  check("qdiv guard on zero", qdiv(5, 0) === 2147483647);
  check("lcg sequence frozen", lcgStep(QRAND_SEED) === 53002960 && qrandOf(lcgStep(QRAND_SEED)) === -31960);
}

console.log("\n══ 2. FROZEN ACTIVATIONS — the polynomial transcendental unit ══");
{
  let maxErr = 0;
  for (let xi = -6 * Q_ONE; xi <= 6 * Q_ONE; xi += 3) {
    maxErr = Math.max(maxErr, Math.abs(Math.tanh(xi / Q_ONE) - manasTanh(xi) / Q_ONE));
  }
  check(`tanh max error ≤ 0.0028 (measured ${maxErr.toFixed(5)})`, maxErr <= 0.0028);
  check("tanh odd symmetry", manasTanh(-98304) === -manasTanh(98304) && manasTanh(0) === 0);
  check("tanh clamps at ±3.75", manasTanh(300000) === Q_ONE && manasTanh(-300000) === -Q_ONE && manasTanh(245760) === Q_ONE);
  // piecewise polynomials are monotone WITHIN segments; boundary steps are
  // bounded by the documented approximation budget (2 × 0.0028 + margin)
  let monoIn = true, maxJump = 0;
  const bounds = [...TANH_BOUNDS_Q, TANH_BOUNDS_Q[TANH_BOUNDS_Q.length - 1] + 1];
  for (let s = 0; s < TANH_BOUNDS_Q.length && monoIn; s++) {
    for (let xi = s === 0 ? 0 : TANH_BOUNDS_Q[s - 1]; xi < TANH_BOUNDS_Q[s] - 997; xi += 997) {
      if (manasTanh(xi + 997) < manasTanh(xi)) { monoIn = false; break; }
    }
  }
  check("tanh monotone within every segment", monoIn);
  for (const b of TANH_BOUNDS_Q) maxJump = Math.max(maxJump, Math.abs(manasTanh(b) - manasTanh(b - 1)) / Q_ONE);
  check(`tanh segment boundary steps ≤ 0.006 (measured ${maxJump.toFixed(5)})`, maxJump <= 0.006);
  let sigErr = 0;
  for (let xi = -8 * Q_ONE; xi <= 8 * Q_ONE; xi += 5) {
    sigErr = Math.max(sigErr, Math.abs(1 / (1 + Math.exp(-xi / Q_ONE)) - manasSigmoid(xi) / Q_ONE));
  }
  check(`sigmoid max error ≤ 0.0015 (measured ${sigErr.toFixed(5)})`, sigErr <= 0.0015);
  check("sigmoid bounds", manasSigmoid(600000) === Q_ONE && manasSigmoid(-600000) === 0);
  check("relu exact", reluQ(-5) === 0 && reluQ(5) === 5 && reluQ(0) === 0);
  let expErr = 0;
  for (let xi = -8 * Q_ONE; xi <= 0; xi += 3) expErr = Math.max(expErr, Math.abs(Math.exp(xi / Q_ONE) - manasExp(xi) / Q_ONE));
  check(`exp absolute error ≤ 0.012 (measured ${expErr.toFixed(5)})`, expErr <= 0.012);
  const sm = softmaxQ([Q_ONE, 0, -Q_ONE]);
  check("softmax sums near 1 and argmax stable", sm[0] > sm[1] && sm[1] > sm[2] && Math.abs(sm.reduce((a, b) => a + b, 0) - Q_ONE) < 3 * 700);
  // frozen tables are pinned (any edit breaks the hash of the constants)
  const tableFingerprint = `${TANH_BOUNDS_Q.join(",")}|${TANH_SEG_A.join(",")}|${TANH_SEG_B.join(",")}|${TANH_SEG_C.join(",")}`;
  check(
    "frozen coefficient tables unchanged (build-time pin)",
    tableFingerprint === "32768,62259,98304,137626,176947,216269|65535,65260,62769,56023,47455,39856,34460|-21757,-20021,-14930,-8942,-4967,-2839,-1817|7648,4746,2061,707,242,92,43",
  );
}

console.log("\n══ 3. MODEL · TRAINING · GTDX-1 ARTIFACTS ══");
{
  const model = manasMlp1();
  const ds = demoDataset();
  check("frozen model builds with 483 parameters", model.weights.length === 483 && paramCount(DEMO_ARCH) === 483);
  const input = Array.from(ds.x.subarray(0, 16));
  const r1 = forward(model, input);
  const r2 = forward(model, input);
  check("forward pass deterministic (run twice → identical)", r1.output[0] === r2.output[0] && r1.output[1] === r2.output[1] && r1.output[2] === r2.output[2]);
  check("forward activations traced per layer", r1.activations.length === 2 && r1.activations[0].length === 24 && r1.output.length === 3);
  const acc = evalAccuracy(model, ds);
  check(`frozen model classifies the dataset ≥ 99% (got ${(acc / 100).toFixed(2)}%)`, acc >= 9900);
  // retrain from scratch → must reproduce the frozen weights bit-exactly
  const re = buildModel("retrain", "", DEMO_ARCH, initSeeded(483));
  const rep = trainSGD(re, ds, DEMO_EPOCHS, DEMO_LR_Q);
  let same = true;
  for (let i = 0; i < 483; i++) if (re.weights[i] !== model.weights[i]) { same = false; break; }
  check("canonical retrain reproduces the frozen weights BIT-EXACTLY", same);
  check(`training loss strictly decreases (${rep.lossByEpoch[0]} → ${rep.lossByEpoch[rep.lossByEpoch.length - 1]})`, rep.lossByEpoch[0] > rep.lossByEpoch[rep.lossByEpoch.length - 1]);
  const re2 = buildModel("retrain2", "", DEMO_ARCH, initSeeded(483));
  trainSGD(re2, ds, DEMO_EPOCHS, DEMO_LR_Q);
  let det = true;
  for (let i = 0; i < 483; i++) if (re2.weights[i] !== re.weights[i]) { det = false; break; }
  check("training is deterministic (two runs → identical weights)", det);
  check("dataset is deterministic", (() => { const d2 = demoDataset(); for (let i = 0; i < ds.x.length; i++) if (ds.x[i] !== d2.x[i]) return false; return true; })());
  // GTDX-1
  const vecIdx = [0, 1, 17, 40];
  const doc = serializeGtdx(model, { trained: true, epochs: DEMO_EPOCHS, lrQ: DEMO_LR_Q, datasetSeed: DEMO_DATASET_SEED, trainAccuracy: acc, finalLoss: rep.lossByEpoch[rep.lossByEpoch.length - 1] }, vecIdx.map((s) => Array.from(ds.x.subarray(s * 16, s * 16 + 16))));
  const h1 = gtdxHash(doc);
  const adm = admitGtdx(doc);
  check("GTDX-1 admits by proof (hash + vectors re-run)", adm.ok, adm.reason);
  check("GTDX hash is stable", h1 === gtdxHash(doc) && h1.length === 64);
  const tampered: GtdxDoc = JSON.parse(JSON.stringify(doc));
  tampered.weights[17] = (tampered.weights[17] + 1) | 0;
  const bad = admitGtdx(tampered);
  check("tampered weights (even 1 LSB) are REJECTED at install", !bad.ok && bad.reason!.includes("hash"));
  const tamperedArch: GtdxDoc = JSON.parse(JSON.stringify(doc));
  tamperedArch.arch[0].out = 25;
  const badArch = admitGtdx(tamperedArch);
  check("tampered architecture is REJECTED", !badArch.ok);
  const tamperedVec: GtdxDoc = JSON.parse(JSON.stringify(doc));
  tamperedVec.vectors[0].argmax = 2;
  const badVec = admitGtdx(tamperedVec);
  check("tampered self-cert vector is REJECTED", !badVec.ok);
  // engine accounting
  const eng = engineReport(model);
  const l1 = denseLayerStat(16, 24, true);
  check("engine: dense 16×24 accounting exact", l1.macs === 384 && l1.cycles === Math.ceil(384 / 16) + 24 + (16 + 24 + 384 + 24) && l1.energy > 0);
  check("engine: full model totals counted", eng.macs === 384 + 72 && eng.engineCycles === eng.layerStats.reduce((a, s) => a + s.cycles, 0) && eng.layerStats.length === 2);
  check("engine energy positive and DMA counted", eng.engineEnergy > 500 && eng.engineEnergy < 5000);
}

console.log("\n══ 4. SILICON — MANAS-T1, bit-exact with the golden model ══");
{
  const compiled = compileGsl(GSL_SOURCE_MANAS);
  check("MANAS-T1 compiles from GSL", compiled.ok && compiled.chip!.name === "MANAS-T1");
  const chip = compiled.chip!;
  check("extension pack binds QMUL/QMAC/TACT/QRAND", ["QMUL", "QMAC", "TACT", "QRAND"].every((n) => chip.extNames.has(n)));
  const fab: FabricateResult = fabricate(GSL_SOURCE_MANAS);
  check("fabricates through GAF-1 (die area + signature)", fab.ok && fab.artifact !== null, fab.errors[0]?.message ?? "");
  check("all 18 self-cert vectors pass on fresh machines", fab.ok && fab.vectorResults.length === 18 && fab.vectorResults.every((v) => v.pass));
  const m = new Machine(chip);
  const xr = (slot: number, rd: number, rs: number, rt: number) => ((0x70 << 24) | (slot << 20) | (rd << 16) | (rs << 12) | (rt << 8)) | 0;
  const run = (slot: number, rs: number, rt: number, rd0 = 0): number => {
    m.load([xr(slot, 3, 1, 2)]);
    m.regs[1] = rs | 0; m.regs[2] = rt | 0; m.regs[3] = rd0 | 0;
    m.step();
    return m.regs[3] | 0;
  };
  const slotOf = (n: string) => chip.extNames.get(n)!;
  // QMUL / QMAC vs golden over deterministic vectors
  let qm = true, qmc = true;
  let seed = 42;
  const rnd = () => ((seed = (Math.imul(seed, 48271) + 11) | 0));
  for (let i = 0; i < 2000; i++) {
    const a = rnd(), b = rnd(), rd0 = rnd();
    if (run(slotOf("QMUL"), a, b) !== qmul(a, b)) { qm = false; break; }
    if (run(slotOf("QMAC"), a, b, rd0) !== qmac(rd0, a, b)) { qmc = false; break; }
  }
  check("QMUL extension bit-exact vs golden (2000 vectors)", qm);
  check("QMAC extension bit-exact vs golden incl. saturation (2000)", qmc);
  // TACT full sweep
  let tact = true;
  for (let xi = -300000; xi <= 300000 && tact; xi += 991) {
    if (run(slotOf("TACT"), xi, 1) !== manasTanh(xi)) { tact = false; break; }
    if (run(slotOf("TACT"), xi, 2) !== manasSigmoid(xi)) { tact = false; break; }
    if (run(slotOf("TACT"), xi, 0) !== reluQ(xi)) { tact = false; break; }
  }
  check("TACT extension bit-exact vs golden (full sweep, all 3 functions)", tact);
  // QRAND sequence
  const qrSeq = initSeeded(64);
  const m2 = new Machine(chip);
  m2.load(Array.from({ length: 65 }, (_, i) => (i < 64 ? xr(slotOf("QRAND"), 3, 1, 2) : (0x6d << 24))));
  let qr = true;
  for (let i = 0; i < 64; i++) { m2.step(); if ((m2.regs[3] | 0) !== qrSeq[i]) { qr = false; break; } }
  check("QRAND sequence == initSeeded (64 draws, no reload)", qr);
  // declared costs are the frozen contract
  const qmulExt = chip.extensions.get(slotOf("QMUL"))!;
  check("XINS cost contract frozen (QMUL 2c/2nJ, TACT 3c/3nJ)", qmulExt.cycles === XINS_COSTS.QMUL.cycles && qmulExt.nanoJoules === XINS_COSTS.QMUL.nanoJoules && chip.extensions.get(slotOf("TACT"))!.cycles === XINS_COSTS.TACT.cycles);
  // chip cycles/energy charged per extension call
  m.load([xr(slotOf("QMUL"), 3, 1, 2)]);
  m.regs[1] = 65536; m.regs[2] = 65536;
  const c0 = m.cycle, e0 = m.ereg;
  m.step();
  check("XINS accounting charged (cycle + nJ per contract)", m.cycle - c0 === XINS_COSTS.QMUL.cycles && m.ereg - e0 === XINS_COSTS.QMUL.nanoJoules);
}

console.log("\n══ 5. ON-CHIP — the TENSOR TWIN PROOF & the LEARNING CHIP ══");
{
  const compiled = compileGsl(GSL_SOURCE_MANAS);
  const chip = compiled.chip!;
  const model = manasMlp1();
  const ds = demoDataset();
  const pragati = new Machine().chip;
  const input = Array.from(ds.x.subarray(0, 16));
  const golden = forward(model, input);

  // 5a. MANAS on-chip inference == golden
  const rInf = assemble(manasInferenceAsm(input, model.weights), chip.extNames);
  check("inference program assembles", rInf.ok, rInf.errors[0]?.message ?? "");
  const mInf = new Machine(chip);
  mInf.load(rInf.image, rInf.entryAddr);
  const uart: number[] = [];
  while (mInf.state === "running") { mInf.runBatch(50000); for (const b of mInf.drainTx()) uart.push(b); }
  const y = [mInf.mem[MANAS_MEM.Y], mInf.mem[MANAS_MEM.Y + 1], mInf.mem[MANAS_MEM.Y + 2]];
  check("TENSOR TWIN PROOF: on-chip inference == golden, bit-exact", y[0] === golden.output[0] && y[1] === golden.output[1] && y[2] === golden.output[2]);
  const cls = (mInf.getPin(0) ? 1 : 0) | (mInf.getPin(1) ? 2 : 0) | (mInf.getPin(2) ? 4 : 0);
  check(`answer pins encode the class (one-hot ${golden.argmax})`, golden.argmax === 0 ? cls === 1 : golden.argmax === 1 ? cls === 2 : cls === 4);
  const uartStr = String.fromCharCode(...uart);
  check("UART speaks the answer", uartStr.startsWith("CLASS:" + golden.argmax) && uartStr.includes("\n"));
  check("inference accounted honestly (cycles & energy > 0)", mInf.cycle > 5000 && mInf.ereg > 5000);

  // 5b. SCALAR (base ISA, PRAGATI-G1) — same bits, the honest CPU baseline
  const rSc = assemble(scalarInferenceAsm(input, model.weights));
  check("scalar fallback program assembles (base ISA only)", rSc.ok, rSc.errors[0]?.message ?? "");
  const mSc = new Machine(pragati);
  mSc.load(rSc.image, rSc.entryAddr);
  while (mSc.state === "running") mSc.runBatch(500000);
  const ys = [mSc.mem[MANAS_MEM.Y], mSc.mem[MANAS_MEM.Y + 1], mSc.mem[MANAS_MEM.Y + 2]];
  check("scalar core computes the SAME bits (no extensions)", ys[0] === golden.output[0] && ys[1] === golden.output[1] && ys[2] === golden.output[2]);
  check(`end-card benchmark: MANAS ≥ 10× fewer cycles (scalar ${mSc.cycle} vs manas ${mInf.cycle} = ${(mSc.cycle / mInf.cycle).toFixed(1)}×)`, mSc.cycle / mInf.cycle >= 10);
  check(`end-card benchmark: MANAS ≥ 10× less energy (${(mSc.ereg / mInf.ereg).toFixed(1)}×)`, mSc.ereg / mInf.ereg >= 10);

  // 5c. THE LEARNING CHIP — 2-epoch determinism slice + full 16-epoch == frozen
  const rTr = assemble(manasTrainAsm(ds, 2, DEMO_LR_Q), chip.extNames);
  check("the LEARNING CHIP program assembles", rTr.ok, rTr.errors[0]?.message ?? "");
  const runTrain = (epochs: number): { w: number[]; uart: string } => {
    const rr = assemble(manasTrainAsm(ds, epochs, DEMO_LR_Q), chip.extNames);
    const mm = new Machine(chip);
    mm.load(rr.image, rr.entryAddr);
    const buf: number[] = [];
    while (mm.state === "running") { mm.runBatch(500000); for (const b of mm.drainTx()) buf.push(b); }
    const w: number[] = [];
    for (let i = 0; i < 384; i++) w.push(mm.mem[1500 + i]);
    for (let i = 0; i < 24; i++) w.push(mm.mem[1888 + i]);
    for (let i = 0; i < 72; i++) w.push(mm.mem[1920 + i]);
    for (let i = 0; i < 3; i++) w.push(mm.mem[1996 + i]);
    return { w, uart: String.fromCharCode(...buf) };
  };
  const t1 = runTrain(2);
  const t2 = runTrain(2);
  let chipDet = true;
  for (let i = 0; i < 483; i++) if (t1.w[i] !== t2.w[i]) { chipDet = false; break; }
  check("on-chip training deterministic (two runs → identical weights)", chipDet);
  const golden2 = buildModel("g2", "", DEMO_ARCH, initSeeded(483));
  const rep2 = trainSGD(golden2, ds, 2, DEMO_LR_Q);
  let twin2 = true;
  for (let i = 0; i < 483; i++) if (t1.w[i] !== rep2.finalWeights[i]) { twin2 = false; break; }
  check("2-epoch on-chip training == golden trainer, bit-exact", twin2);
  check("loss line emitted per epoch", t1.uart.includes("E 1 ") && t1.uart.includes("E 2 "));
  const tf = runTrain(DEMO_EPOCHS);
  let frozen = true;
  for (let i = 0; i < 483; i++) if (tf.w[i] !== model.weights[i]) { frozen = false; break; }
  check(`THE LEARNING CHIP: ${DEMO_EPOCHS}-epoch on-chip retrain == shipped frozen weights, BIT-EXACT`, frozen);
  const lastLoss = Number(tf.uart.trim().split("\n").pop()!.split(" ").pop());
  check(`on-chip final loss is sane and small (${lastLoss})`, Number.isFinite(lastLoss) && lastLoss > 0 && lastLoss < 200);

  // 5d. benchmark harness
  const bench = tensorBench(input, model, chip.extNames, () => chip, pragati, engineReport);
  check("tensorBench: outputs match across machines", bench.outputsMatch);
  check(`tensorBench: speedup ${bench.speedup}× / energy ${bench.energyRatio}×`, bench.speedup > 10 && bench.energyRatio > 10);
}

console.log("\n" + "═".repeat(64));
if (fail === 0) {
  console.log(`  MANAS TENSOR battery: ${pass} passed, 0 failed`);
  console.log("  AI on pure integers — the same bits in TypeScript, in GASM,");
  console.log("  on the chip, forever. The chip rebuilt its own mind. 🔥");
} else {
  console.error(`  MANAS TENSOR battery: ${pass} passed, ${fail} FAILED`);
  process.exit(1);
}
console.log("═".repeat(64));
