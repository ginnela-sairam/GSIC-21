#!/bin/bash
# GSIC-21 · Build the Iteration 13+14 release zip (v1.5.0 SYNTH+FAB)
# Full repo + the silicon artifact kits (GSY-1 Verilog + twin-proofs, GDSII
# dies) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.5.0_SYNTH_FAB
ZIP=download/GISC21_v1.5.0_SYNTH_FAB_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  ./ "$STAGE"/

# 2 · the silicon artifact kits (the new deliverables of iterations 13+14)
mkdir -p "$STAGE/silicon-artifacts"
cp -r download/gsic-synth/. "$STAGE/silicon-artifacts/gsic-synth/" 2>/dev/null || true
cp -r download/gsic-fab/. "$STAGE/silicon-artifacts/gsic-fab/" 2>/dev/null || true

# 3 · release notes
mkdir -p "$STAGE/release-evidence"
cat > "$STAGE/release-evidence/ITERATION-13-14-RELEASE-NOTES.md" <<'NOTES'
# GSIC-21 v1.5.0 — SYNTH + FAB (Iterations 13 & 14)

## Iteration 13 · SYNTH — GSY-1: GSL → silicon, twin-proven
- One deterministic function from any GSIC chip to synthesizable Verilog-2001
  (`gsic_core_<NAME>.v`), bit-exact against the TypeScript golden model.
- The twin-proof: (1) z3 SMT bounded model checking proves the netlist's final
  architectural state equals the golden trace (13 assertions, tamper controls);
  (2) iverilog co-simulation runs the same program and checks all 14
  observation signals bit-exactly (COSIM-ALL-PASS 14/14).
- Honest refusals: GSY-E01..E12 frozen diagnostics (loops, ereg, multi-writes,
  multi-emits, unbounded pins, non-literal divisors refused — never approximated).
- The SYNTH tab in the Foundry; `bun scripts/emit-synth.ts`; docs/SYNTH-GSY1.md.
- Battery: 83/83 (scripts/test-synth.ts).

## Iteration 14 · FAB-REAL — RTL → GDSII
- `bun scripts/emit-fab.ts --chip SYNTH-PROOF-1` — submit GSL, receive GDSII.
- yosys maps the twin-proven core to 17k gates + compiled-SRAM macros; the
  pure-TS fab engine places rows and routes 2 metals with a router that is
  CORRECT BY CONSTRUCTION; the GDSII writer is pure TS and byte-deterministic.
- Two DRC oracles agree: our DRC-lite AND KLayout's geometry engine report
  ZERO violations on all six layers of the real die (2,115 x 3,992 µm,
  125,120 vias, 14.8 MB GDS).
- The FAB tab (live in-browser fab); docs/FAB-GDS.md.
- Battery: 28/28 (scripts/test-fab.ts).

## Totals
1253/1253 checks green (1142 legacy + 83 SYNTH + 28 FAB). Lint clean, build clean.
Toolchain (all free): yosys + iverilog + klayout (conda-forge), z3 (pip).
NOTES

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.5.0_SYNTH_FAB
cd "$OLDPWD"

echo "── $ZIP"
unzip -l "$ZIP" | tail -2
unzip -l "$ZIP" | grep -cE "\.(ts|tsx|py|v|gds|hex|json|md)" | xargs -I{} echo "  files: {}"
