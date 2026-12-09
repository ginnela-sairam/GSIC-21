#!/bin/bash
# GSIC-21 · Build the Iteration 15 release zip (v1.6.0 TENSOR)
# Full repo + the TENSOR artifact kit (GTDX-1 model, on-chip programs,
# MANAS-T1 GSL source) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.6.0_TENSOR
ZIP=download/GISC21_v1.6.0_TENSOR_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  ./ "$STAGE"/

# 2 · the TENSOR artifact kit
mkdir -p "$STAGE/tensor-artifacts"
bun -e '
import { writeFileSync } from "node:fs";
import { manasMlp1, demoDataset, serializeGtdx, gtdxHash, DEMO_EPOCHS, DEMO_LR_Q, DEMO_DATASET_SEED, evalAccuracy, trainSGD, buildModel, initSeeded, DEMO_ARCH, forward, outHash } from "./src/lib/gsic/tensor";
import { manasInferenceAsm, scalarInferenceAsm, manasTrainAsm } from "./src/lib/gsic/tensor-programs";
import { GSL_SOURCE_MANAS } from "./src/lib/gsic/chips";
const model = manasMlp1();
const ds = demoDataset();
const vecIdx = [0, 1, 17, 40];
const doc = serializeGtdx(model, { trained: true, epochs: DEMO_EPOCHS, lrQ: DEMO_LR_Q, datasetSeed: DEMO_DATASET_SEED, trainAccuracy: evalAccuracy(model, ds), finalLoss: 129 }, vecIdx.map((s) => Array.from(ds.x.subarray(s * 16, s * 16 + 16))));
writeFileSync("download/gsic-tensor/MANAS-MLP-1.gtdx.json", JSON.stringify(doc, null, 2));
writeFileSync("download/gsic-tensor/MANAS-T1.gsl", GSL_SOURCE_MANAS);
writeFileSync("download/gsic-tensor/manas-inference.gasm", manasInferenceAsm(Array.from(ds.x.subarray(0, 16)), model.weights));
writeFileSync("download/gsic-tensor/scalar-inference.gasm", scalarInferenceAsm(Array.from(ds.x.subarray(0, 16)), model.weights));
writeFileSync("download/gsic-tensor/the-learning-chip.gasm", manasTrainAsm(ds, DEMO_EPOCHS, DEMO_LR_Q));
writeFileSync("download/gsic-tensor/README.md", `# GSIC TENSOR artifact kit (Iteration 15)\n\n- MANAS-MLP-1.gtdx.json — the frozen model, content-hash id ${gtdxHash(doc).slice(0, 16)}…, 4 self-cert vectors\n- MANAS-T1.gsl — the AI extension pack chip (QMUL/QMAC/TACT/QRAND), 18 self-cert vectors\n- manas-inference.gasm — on-chip inference (the TENSOR TWIN PROOF program)\n- scalar-inference.gasm — the same network, base ISA only (the honest CPU baseline)\n- the-learning-chip.gasm — the chip retrains itself; reproduces the frozen weights bit-exactly\n\nAssemble & run with the Foundry, or:\n  bun scripts/test-tensor.ts\n`);
console.log("tensor artifacts written: gtdx id", gtdxHash(doc).slice(0, 16));
' >/dev/null
cp -r download/gsic-tensor/. "$STAGE/tensor-artifacts/"

# 3 · release notes
mkdir -p "$STAGE/release-evidence"
cat > "$STAGE/release-evidence/ITERATION-15-RELEASE-NOTES.md" <<'NOTES'
# GSIC-21 v1.6.0 — TENSOR (Iteration 15)

## MANAS-1 — AI on pure integers
- Q16.16 fixed point everywhere: an exact int32-limb multiply (qmul) proven
  against a BigInt ground truth over 400,000+ adversarial vectors; saturating
  QMAC; frozen piecewise-polynomial activations (tanh max err 0.0028 — no
  memory LUTs, the chip is self-contained); a canonical integer SGD trainer
  with a frozen update order.
- MANAS-T1 chip (GSL): QMUL · QMAC · TACT · QRAND — bit-exact with the
  TypeScript golden model; 18 self-cert vectors; fabricates through GAF-1.
- On-chip neural inference — the TENSOR TWIN PROOF: the chip's output equals
  the golden model bit-for-bit. Scalar base-ISA fallback included (one
  fixed-point multiply spelled out in ~90 instructions — the honest CPU side).
- THE LEARNING CHIP: the chip initialises its own weights (QRAND) and retrains
  MANAS-MLP-1 from scratch — 16 epochs, 22.75M cycles — and the 483 retrained
  weights are BIT-IDENTICAL to the shipped frozen model. The chip rebuilds
  its own mind, deterministically.
- GTDX-1 model artifacts: content-hash id (1-LSB tamper-evident) + embedded
  self-cert vectors re-run at install. A model is a file that proves itself.
- End-card benchmark (same network, same bits): scalar core 118,432 cycles /
  126,436 nJ vs MANAS-T1 7,870 cycles / 8,902 nJ — x15.05 cycles, x14.2
  energy; block engine 1,058 cycles. Every cycle counted, every joule priced.
- The TENSOR tab in the Foundry (live inference, twin proof, benchmark,
  GTDX verify, in-browser on-chip training).
- docs/TENSOR-MANAS.md; battery: 66/66 (scripts/test-tensor.ts).

## Totals
1319/1319 checks green (1142 legacy + 83 SYNTH + 28 FAB + 66 TENSOR).
Toolchain (all free): yosys + iverilog + klayout (conda-forge), z3 (pip).
NOTES

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.6.0_TENSOR
cd "$OLDPWD"

echo "── $ZIP"
unzip -l "$ZIP" | tail -2
unzip -l "$ZIP" | grep -cE "\.(ts|tsx|py|v|gds|hex|json|md|gasm|gsl)" | xargs -I{} echo "  files: {}"
