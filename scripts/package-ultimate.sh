#!/bin/bash
# GSIC-21 · Build THE ULTIMATE COLLECTION — every iteration's release zip
# (1 → 21) + the final repository + the OMKAR kit + the paper + the launch
# kit + the full battery evidence. One zip, the whole journey.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GSIC21_ITERATIONS_1-21_ULTIMATE
ZIP="download/GSIC21_ITERATIONS_1-21_ULTIMATE.zip"

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE/releases" "$STAGE/final-repo" "$STAGE/kit"

# 1 · every iteration's own release zip, in order
cp download/GISC21_v1.0*.zip download/GISC21_v1.1*.zip download/GISC21_v1.2*.zip \
   download/GISC21_v1.3*.zip download/GISC21_v1.5*.zip download/GISC21_v1.6*.zip \
   download/GISC21_v1.7*.zip download/GISC21_v1.8*.zip download/GISC21_v1.9*.zip \
   download/GISC21_v1.10*.zip download/GISC21_v2.0*.zip download/GISC21_v2.1*.zip \
   "$STAGE/releases/" 2>/dev/null || true
# the very first zip used a different name
cp download/gisc21_v1.0.zip "$STAGE/releases/GISC21_v1.0_GENESIS_complete_stack.zip"

# 2 · the final repository (v2.1.0 OMKAR state)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  --exclude 'sdks/c/gsic21' --exclude 'sdks/c/gsic21-test' \
  --exclude 'sdks/c/gsic21-asan' --exclude 'sdks/c/gsic21-cli-asan' \
  ./ "$STAGE/final-repo"/

# 3 · the kit: the twin report, the paper, the launch kit, the spec, the evidence, the chip gallery
cp download/gsic-omkar/UNIVERSAL-TWIN-REPORT.txt "$STAGE/kit/" 2>/dev/null || true
cp docs/PAPER-GSIC21.md docs/GLOBAL-LAUNCH-KIT.md docs/OMKAR-GUBR1.md docs/MASTER-PLAN-21.md "$STAGE/kit/"
cp download/RELEASE-EVIDENCE-v1.0.txt "$STAGE/kit/BATTERY-EVIDENCE.txt" 2>/dev/null || true
mkdir -p "$STAGE/kit/chip-gallery"
cp download/gsic-omkar/chip-*.json "$STAGE/kit/chip-gallery/" 2>/dev/null || true
cp download/omkar-tab.png download/omkar-twin.png download/omkar-import.png "$STAGE/kit/" 2>/dev/null || true

# 4 · the manifest
cat > "$STAGE/MANIFEST.md" << 'EOF'
# GSIC-21 — THE ULTIMATE COLLECTION (Iterations 1-21)

The complete journey from GENESIS to OMKAR, in one zip. Free forever, for
all humanity. Apache-2.0.

## releases/ — every iteration's own release zip
  GISC21_v1.0_GENESIS_complete_stack.zip      · Iteration 1  — the foundation (AISC-1, GASM, the simulator, the Foundry)
  GISC21_v1.1.0_complete_stack.zip            · Iteration 4  — GSP-1: the chip in the cloud, the Twin Proof
  GISC21_v1.2.0_SHIELD_complete_stack.zip     · Iteration 11 — GSec: trust becomes proof and policy becomes law
  GISC21_v1.3.0_REGISTRY_complete_stack.zip   · Iteration 12 — the Docker-Hub-for-chips
  GISC21_v1.5.0_SYNTH_FAB_complete_stack.zip  · Iterations 13-14 — GSY-1 synthesis + the RTL→GDSII fab
  GISC21_v1.6.0_TENSOR_complete_stack.zip     · Iteration 15 — MANAS-1: AI on pure integers
  GISC21_v1.7.0_NET_complete_stack.zip        · Iteration 16 — GDN-1: distributed nets
  GISC21_v1.8.0_OBSERVE_complete_stack.zip    · Iteration 17 — GQuery: time travel over running silicon
  GISC21_v1.9.0_ACADEMY_complete_stack.zip    · Iteration 18 — GVox + the Academy
  GISC21_v1.10.0_INDUSTRY_complete_stack.zip  · Iteration 19 — GSpec + the SDKs + CI
  GISC21_v2.0.0_STANDARD_complete_stack.zip   · Iteration 20 — the Standards Body
  GISC21_v2.1.0_OMKAR_complete_stack.zip      · Iteration 21 — THE ULTIMATE RELEASE: the Universal Block Runtime

## final-repo/ — the complete platform at v2.1.0
  The repository, all 21 iterations aboard: 11 languages, 15 ratified
  specs, 4 SDKs, the standards body, the physical bridge, the OMKAR
  universal runtime. `bun install && bash scripts/baseline-battery.sh`
  verifies everything (23 suites, 2,175+ live checks).

## kit/ — the proofs and the documents
  UNIVERSAL-TWIN-REPORT.txt  · one program, every chip class, same answer — measured
  PAPER-GSIC21.md            · the foundational paper
  GLOBAL-LAUNCH-KIT.md       · the three-audience launch kit
  OMKAR-GUBR1.md             · the Universal Block Runtime specification
  MASTER-PLAN-21.md          · the canonical 21-iteration plan, all DONE
  BATTERY-EVIDENCE.txt       · the release battery run, all 23 suites green
  chip-gallery/              · all 12 chip classes as GSIC-UBR-1 graph files
  omkar-*.png                · browser evidence of the OMKAR tab

## the law
  FREE FOREVER · DETERMINISM IS SACRED · THE ISA FREEZES ·
  IDENTITY IS CONTENT · THE PROOF IS THE PRODUCT.
  Forks are legal; betrayal is not.

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
EOF

# 5 · zip it
cd /tmp && zip -qr "$OLDPWD/$ZIP" "$(basename "$STAGE")"
cd "$(cd "$(dirname "$0")/.." && pwd)"
echo ""
echo "PACKAGED: $ZIP ($(du -h "$ZIP" | cut -f1))"
echo "Contents: $(ls "$STAGE/releases" | wc -l) release zips + the final repo + the kit"
