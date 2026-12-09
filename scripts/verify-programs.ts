/** End-to-end on-chip program verification: assemble, run, compare vs golden. */
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { GSL_SOURCE_MANAS } from "../src/lib/gsic/chips";
import { compileGsl } from "../src/lib/gsic/gsl";
import {
  manasMlp1, demoDataset, forward, trainSGD, initSeeded, buildModel,
  DEMO_ARCH, DEMO_EPOCHS, DEMO_LR_Q, outHash,
} from "../src/lib/gsic/tensor";
import { manasInferenceAsm, scalarInferenceAsm, manasTrainAsm, MANAS_MEM } from "../src/lib/gsic/tensor-programs";

const chip = compileGsl(GSL_SOURCE_MANAS).chip!;
const model = manasMlp1();
const ds = demoDataset();
const input = Array.from(ds.x.subarray(0, 16)); // sample 0
const golden = forward(model, input);
console.log("golden argmax:", golden.argmax, "output:", Array.from(golden.output));

function runProgram(asm: string, chipObj: any, maxSteps = 50_000_000) {
  const r = assemble(asm, chipObj.extNames);
  if (!r.ok) {
    console.log("ASSEMBLY FAILED:");
    for (const e of r.errors.slice(0, 10)) console.log(`  line ${e.line}: ${e.message} :: ${e.excerpt ?? ""}`);
    return null;
  }
  const m = new Machine(chipObj);
  m.load(r.image, r.entryAddr);
  const drain: number[] = [];
  let steps = 0;
  while (m.state === "running" && steps < maxSteps) {
    m.runBatch(100_000);
    steps += 100_000;
    for (const b of m.drainTx()) drain.push(b);
  }
  for (const b of m.drainTx()) drain.push(b);
  return { m, r, drain, uart: String.fromCharCode(...drain) };
}

/* ---- 1 · MANAS inference ---- */
{
  const asm = manasInferenceAsm(input, model.weights);
  const out = runProgram(asm, chip);
  if (!out) process.exit(1);
  console.log("\n[MANAS inference] state:", out.m.state, "cycles:", out.m.cycle, "ereg:", out.m.ereg.toFixed(1));
  console.log("  UART:", JSON.stringify(out.uart));
  const y = [out.m.mem[MANAS_MEM.Y], out.m.mem[MANAS_MEM.Y + 1], out.m.mem[MANAS_MEM.Y + 2]];
  const match = y[0] === golden.output[0] && y[1] === golden.output[1] && y[2] === golden.output[2];
  console.log("  Y on-chip:", y, "golden:", Array.from(golden.output), match ? "BIT-EXACT ✅" : "MISMATCH ❌");
  const cls = (out.m.getPin(0) ? 0 : 0) | (out.m.getPin(1) ? 1 : 0) | (out.m.getPin(2) ? 2 : 0);
  console.log("  class pins:", cls, "expect:", golden.argmax, cls === golden.argmax ? "✅" : "❌");
}

/* ---- 2 · SCALAR inference (base ISA, PRAGATI-G1 chip!) ---- */
{
  const pragati = new Machine().chip; // default PRAGATI-G1
  const asm = scalarInferenceAsm(input, model.weights);
  const out = runProgram(asm, pragati);
  if (!out) process.exit(1);
  console.log("\n[SCALAR inference] state:", out.m.state, "cycles:", out.m.cycle, "instrs:", out.m.instrRetired, "ereg:", out.m.ereg.toFixed(1));
  const y = [out.m.mem[MANAS_MEM.Y], out.m.mem[MANAS_MEM.Y + 1], out.m.mem[MANAS_MEM.Y + 2]];
  const match = y[0] === golden.output[0] && y[1] === golden.output[1] && y[2] === golden.output[2];
  console.log("  Y scalar:", y, match ? "BIT-EXACT ✅" : "MISMATCH ❌");
}

/* ---- 3 · THE LEARNING CHIP (fewer epochs for smoke; full run in the suite) ---- */
{
  const EPOCHS = 3;
  const asm = manasTrainAsm(ds, EPOCHS, DEMO_LR_Q);
  const out = runProgram(asm, chip);
  if (!out) process.exit(1);
  console.log("\n[LEARNING chip] state:", out.m.state, "cycles:", out.m.cycle, "instrs:", out.m.instrRetired);
  console.log("  UART:\n   " + out.uart.split("\n").join("\n   "));
  // golden retrain with same epochs
  const m2 = buildModel("retrain", "", DEMO_ARCH, initSeeded(483));
  const rep = trainSGD(m2, ds, EPOCHS, DEMO_LR_Q);
  // read on-chip weights
  const TW1 = 1500, TB1 = 1888, TW2 = 1920, TB2 = 1996;
  const w: number[] = [];
  for (let i = 0; i < 384; i++) w.push(out.m.mem[TW1 + i]);
  for (let i = 0; i < 24; i++) w.push(out.m.mem[TB1 + i]);
  for (let i = 0; i < 72; i++) w.push(out.m.mem[TW2 + i]);
  for (let i = 0; i < 3; i++) w.push(out.m.mem[TB2 + i]);
  let same = true;
  for (let i = 0; i < 483; i++) if (w[i] !== rep.finalWeights[i]) { same = false; console.log(`  W[${i}]: chip=${w[i]} golden=${rep.finalWeights[i]}`); break; }
  console.log("  on-chip weights == golden retrain:", same ? "BIT-EXACT ✅ (the chip rebuilds its own mind)" : "❌");
  console.log("  golden losses:", rep.lossByEpoch.join(", "));
  // full-run estimate
  console.log(`  (3 epochs took ${out.m.instrRetired} instrs → ${DEMO_EPOCHS} epochs ≈ ${Math.round(out.m.instrRetired * DEMO_EPOCHS / 3 / 1e6 * 10) / 10}M instrs)`);
}
