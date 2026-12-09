#!/bin/bash
# GSIC-21 · Build the Iteration 17 release zip (v1.8.0 OBSERVE)
# Full repo + the GQuery artifact kit (seven trace samples, notarized GTR-1
# traces, the GQuery spec) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.8.0_OBSERVE
ZIP=download/GISC21_v1.8.0_OBSERVE_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  ./ "$STAGE"/

# 2 · the GQuery artifact kit
mkdir -p "$STAGE/gquery-artifacts"
bun -e '
import { writeFileSync } from "node:fs";
import { recordTrace, serializeTrace, runQuery, verifyTrace } from "./src/lib/gsic/gquery";
import { assemble } from "./src/lib/gsic/assembler";
import { getBuiltinChip } from "./src/lib/gsic/chips";
import { GQ_SAMPLES } from "./src/lib/gsic/gquery-samples";

const chip = getBuiltinChip("pragati");
let verified = 0;
for (const s of GQ_SAMPLES) {
  const asm = assemble(s.program, chip.extNames);
  const rec = recordTrace(chip, asm.image, asm.entryAddr);
  if (!rec.ok || !rec.trace) throw new Error(`sample ${s.id} failed to record`);
  const art = serializeTrace(rec.trace);
  writeFileSync(`download/gsic-gquery/${s.id}.gtr.json`, art);
  const v = verifyTrace(art);
  if (!v.ok) throw new Error(`sample ${s.id} failed replay verification`);
  verified++;
  // the sample queries answered, for the record
  const run = runQuery(rec.trace, s.query);
  writeFileSync(
    `download/gsic-gquery/${s.id}.answers.json`,
    JSON.stringify({ sample: s.id, traceHash: rec.trace.traceHash, horizon: rec.trace.horizon, results: run.results.map(r => ({ kind: r.kind, stats: r.stats })) }, null, 2)
  );
}
writeFileSync("download/gsic-gquery/README.md", `# GSIC GQuery artifact kit (Iteration 17 · GQuery 1.0 / GTR-1)

Seven showcase traces, each notarized and self-verifying (the .gtr.json
carries the program image, the full event stream and the SHA-256 traceHash;
verification rebuilds the state matrix AND replays the program on a fresh
golden machine — both must agree bit-exactly):

- loop-anatomy.gtr.json    — 25 iterations dissected: heatmaps, energy ledger
- memory-evolution.gtr.json— the die changing word by word + temporal diffs
- flag-stories.gtr.json    — every flag transition, found by query
- pin-waveforms.gtr.json   — the logic-analyzer view of a square wave
- uart-forensics.gtr.json  — which cycle every byte left, and via which opcode
- sleep-energy.gtr.json    — the honest cost of napping (0.1 nJ/cycle)
- the-hunt.gtr.json        — the moment 42 appears, found in machine time

Each sample also ships .answers.json — the query results with their
resultHashes (same query + same trace = same hash, forever).

Verify a trace yourself:

  bun scripts/test-gquery.ts        # the full 145-check battery
`);
console.log(`gquery artifacts written: ${verified}/7 traces replay-verified`);
' >/dev/null
cp -r download/gsic-gquery/. "$STAGE/gquery-artifacts/"

# 3 · release notes + evidence
mkdir -p "$STAGE/release-evidence"
cat > "$STAGE/release-evidence/ITERATION-17-RELEASE-NOTES.md" <<'NOTES'
# GSIC-21 v1.8.0 — OBSERVE (Iteration 17)

## GQuery — every cycle is a fact, every fact is queryable
- THE FLIGHT RECORDER (GTR-1): any GASM program captured as a full per-cycle
  state matrix — every register, pc, flag, pin, store, tx byte and nanojoule
  at every cycle (0..65,536), folded into one SHA-256 traceHash. OBSERVER
  NEUTRALITY is proven: recording changes nothing.
- LANGUAGE #9: eleven statements — select / timeline / count / heatmap /
  energy / diff / first / last / argmax / argmin / watch — with the frozen
  GQ-E01..E16 catalog, int32 semantics matching the machine, mnemonic-string
  equality, per-result resultHash (same query + same trace = same hash,
  forever). Newline-friendly; `#` comments; at most 6 columns, honest caps.
- TIME TRAVEL: stateAt(N) for any past cycle and \`diff A vs B\` temporal
  diffs (registers, flags, pc, energy, pins, every changed memory word).
  The row model is frozen: row N = state at end of cycle N; multi-cycle
  instructions land on their span's final cycle. The TIME-TRAVEL TWIN PROOF
  validates stateAt against fresh golden replays at EVERY boundary.
- LIVE TELEMETRY: watch plans run LIVE during recording (LiveProbe) and over
  the recorded past — one fire rule, two worlds, LIVE == PAST proven across
  loops, UART, pins and XINS math.
- GTR-1 ARTIFACTS (.gtr.json): self-verifying by matrix rebuild + hash fold
  + golden-machine replay. Five tamperings caught (image, step, memory
  event, hash, end block); a trace replayed on the WRONG chip diverges.
- XINS telemetry: chip-defined mnemonics (MULH, SQRT, …) and their declared
  energy flow into heatmaps and the energy ledger.
- The OBSERVE tab in the Foundry: record → query → verify, budgets 1k/10k/64k
  cycles, live-probe console with the LIVE==PAST badge, timeline sparklines,
  heatmap bars, energy ledgers, temporal diffs, .gtr.json export.
- docs/GQUERY-LANGUAGE.md; battery: 145/145 (scripts/test-gquery.ts).
- Toolchain resilience: the EDA stack (yosys 0.71 + smtbmc, z3, klayout,
  iverilog 13) restored project-local under .eda with a one-command
  `scripts/eda-restore.sh` — zero sudo, survives sandbox recycling.

## Totals
1596/1596 checks green (1451 legacy + 145 GQUERY). SYNTH (83) and FAB (28)
run their FULL batteries including SAT twin-proofs and the KLayout oracle.
NOTES

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.8.0_OBSERVE
cd "$OLDPWD"
echo "release zip: $ZIP ($(du -h "$ZIP" | cut -f1))"
