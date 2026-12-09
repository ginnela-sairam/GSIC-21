/**
 * Train the MANAS-MLP-1 demo model once, deterministically, and emit the
 * frozen weight array for src/lib/gsic/tensor.ts + the GTDX-1 document.
 */
import {
  buildModel,
  demoDataset,
  DEMO_ARCH,
  DEMO_EPOCHS,
  DEMO_LR_Q,
  evalAccuracy,
  forward,
  initSeeded,
  manasMlp1,
  mseLossQ,
  paramCount,
  serializeGtdx,
  trainSGD,
  outHash,
  gtdxHash,
} from "../src/lib/gsic/tensor";

const ds = demoDataset();
const n = paramCount(DEMO_ARCH);
console.log(`params: ${n}, samples: ${ds.samples}, dims: ${ds.dims}, classes: ${ds.classes}`);

const model = buildModel("MANAS-MLP-1", "demo", DEMO_ARCH, initSeeded(n));
const t0 = Date.now();
const rep = trainSGD(model, ds, DEMO_EPOCHS, DEMO_LR_Q);
const dt = Date.now() - t0;

console.log(`trained ${DEMO_EPOCHS} epochs in ${dt} ms`);
console.log("loss[0] =", rep.lossByEpoch[0], " loss[last] =", rep.lossByEpoch[rep.lossByEpoch.length - 1]);
const mono = rep.lossByEpoch[0] > rep.lossByEpoch[rep.lossByEpoch.length - 1];
console.log("loss decreased:", mono);
console.log("train accuracy (0..10000):", rep.finalAccuracy);
console.log("final mseLossQ:", mseLossQ(model, ds));

// determinism: retrain from scratch → identical weights
const model2 = buildModel("MANAS-MLP-1", "demo", DEMO_ARCH, initSeeded(n));
const rep2 = trainSGD(model2, ds, DEMO_EPOCHS, DEMO_LR_Q);
let same = true;
for (let i = 0; i < n; i++) if (rep.finalWeights[i] !== rep2.finalWeights[i]) { same = false; break; }
console.log("retrain bit-identical:", same);
console.log("retrain loss identical:", JSON.stringify(rep.lossByEpoch) === JSON.stringify(rep2.lossByEpoch));

// GTDX document with 4 self-cert vectors (dataset samples 0, 1, 17, 40)
const vecIdx = [0, 1, 17, 40];
const vecInputs = vecIdx.map((s) => Array.from(ds.x.subarray(s * 16, s * 16 + 16)));
const doc = serializeGtdx(model, {
  trained: true,
  epochs: DEMO_EPOCHS,
  lrQ: DEMO_LR_Q,
  datasetSeed: 20261127,
  trainAccuracy: rep.finalAccuracy,
  finalLoss: rep.lossByEpoch[rep.lossByEpoch.length - 1],
}, vecInputs);
console.log("GTDX hash:", gtdxHash(doc));
console.log("vector checks:", doc.vectors.map((v) => `${v.argmax}:${v.outHash}`).join("  "));

// emit frozen weights
const lines: string[] = [];
for (let i = 0; i < n; i += 8) {
  lines.push("  " + Array.from(rep.finalWeights.slice(i, i + 8)).join(", ") + ",");
}
console.log("\n--- PASTE INTO MANAS_MLP1_WEIGHTS ---");
console.log(lines.join("\n"));
console.log("--- END ---");

// quick spot check vs manasMlp1() (currently empty — will fail until pasted)
try {
  const frozen = manasMlp1();
  let fsame = true;
  for (let i = 0; i < n; i++) if (frozen.weights[i] !== rep.finalWeights[i]) { fsame = false; break; }
  console.log("frozen model matches trainer:", fsame);
  const r = forward(frozen, vecInputs[0]);
  console.log("frozen model argmax on sample 0:", r.argmax, "outHash:", outHash(r.output));
} catch (e) {
  console.log("(frozen model not yet pasted:", String(e).slice(0, 80), ")");
}
