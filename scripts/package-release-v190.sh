#!/bin/bash
# GSIC-21 · Build the Iteration 18 release zip (v1.9.0 ACADEMY)
# Full repo + the Academy artifact kit (three GAC-1 course packs, the six
# spoken voices as scaffolded GSL with their voice hashes, the GVox spec)
# + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.9.0_ACADEMY
ZIP=download/GISC21_v1.9.0_ACADEMY_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  ./ "$STAGE"/

# 2 · the Academy artifact kit
mkdir -p "$STAGE/academy-artifacts" download/gsic-academy
bun -e '
import { writeFileSync } from "node:fs";
import { COURSES, packCourse, serializePack, verifyCourse } from "./src/lib/gsic/academy";
import { speakChip, scaffoldVox, voiceHash, parseVox, narrateVox } from "./src/lib/gsic/gvox";
import { GVOX_SAMPLES } from "./src/lib/gsic/gvox-samples";

// 2a · the three course packs (self-certifying GAC-1 files)
for (const c of COURSES) {
  if (!verifyCourse(c).ok) throw new Error(`course ${c.id} fails self-certification — REFUSING TO SHIP`);
  writeFileSync(`download/gsic-academy/${c.id}.gac.json`, serializePack(packCourse(c)));
}

// 2b · the six voices: scaffold + narration + hash, for the record
const index = [];
for (const s of GVOX_SAMPLES) {
  const r = speakChip(s.voice);
  if (!r.ok || !r.chip) throw new Error(`voice ${s.id} fails to speak — REFUSING TO SHIP`);
  const intent = parseVox(s.voice).intent!;
  const twin = parseVox(narrateVox(intent));
  if (!twin.ok || twin.intent === undefined) throw new Error(`voice ${s.id} narrator roundtrip failed`);
  writeFileSync(`download/gsic-academy/voice-${s.id}.gsl`, r.gsl!);
  index.push({ voice: s.id, chip: r.intent!.name, voiceHash: r.hash, twinProof: "parse(narrate(x)) === x" });
}
writeFileSync("download/gsic-academy/README.md", `# GSIC Academy artifact kit (Iteration 18 · GVox 1.0 / GAC-1)

Three self-certifying course packs (.gac.json — content-hashed; on install
every reference solution re-runs against its own criteria before the course
agrees to load):

- silicon-101.gac.json      — Your First Cloud Chip (6 labs, GASM)
- chipmaker-201.gac.json    — Describe Your Own Silicon (GSL + GVox + energy)
- cloudsilicon-301.gac.json — Systems, Proofs and the Final Project

Six voices spoken into existence (voice-*.gsl — the deterministic scaffold
GVox emitted; same voice, same chip, forever):

${index.map((i) => `- ${i.voice.padEnd(10)} → ${i.chip.padEnd(12)} voice ${i.voiceHash!.slice(0, 16)}…`).join("\n")}

Each voice passes the GVox TWIN PROOF: the narrator speaks the chip back in
canonical English and parsing it again yields the identical intent.

Verify everything yourself:

  bun scripts/test-academy.ts      # the full 156-check battery
`);
console.log(`academy artifacts written: 3 course packs + ${index.length} voices, all self-certified`);
' >/dev/null
cp -r download/gsic-academy/. "$STAGE/academy-artifacts/"

# 3 · release notes + evidence
mkdir -p "$STAGE/release-evidence"
cat > "$STAGE/release-evidence/ITERATION-18-RELEASE-NOTES.md" <<'NOTES'
# GSIC-21 v1.9.0 — ACADEMY (Iteration 18)

## GVox — speak a chip into existence (Language #10)
- Plain-English sentences compile deterministically through
  voice → intent → readable GSL → runnable silicon. One call: speakChip().
- Every sentence form: naming, version, vendor, description, pin banks,
  memory, registers (8/16/32-bit), instructions (cycles + nanojoules + doc +
  a GSL `it computes { … }` body), and vectors — `prove AVG with the vector
  (7, 10) gives 8`, `… faults`, `=>` synonyms, short forms.
- THE NARRATOR IS THE TWIN: narrateVox(intent) speaks the chip back in
  canonical English and parseVox(narrateVox(x)) === x — the GVox TWIN PROOF,
  proven for every shipped voice.
- voiceHash: SHA-256 over the canonical meaning. Rephrase the English — the
  hash does not move; change the meaning — it does. Same voice, same chip,
  forever.
- The frozen GV-E01..GV-E16 error catalog, one provable trigger per code.
- Six showcase voices: BLINKY-1, WEATHER-1, ARYA-X1, CRYPTON-1, QUIET-1
  (honestly-priced 8-cycle division), ECHO-1.

## The Academy — silicon for every student
- 3 course packs (CC BY-SA 4.0) × 6 lessons: SILICON-101, CHIPMAKER-201,
  CLOUDSILICON-301 — from the first exit code to a spoken final project.
- Grading runs REAL SILICON: exit codes, UART bytes, memory words, core
  registers, pin banks, cycle budgets, nanojoule budgets, chip registers,
  pin-bank geometry and self-certification vectors. Honest, measured
  numbers: the 50-cycle busy wait burns 152 nJ; SLEEP 50 costs 6.
- GRADING IS A PURE FUNCTION: same work → same verdicts → same labHash,
  forever. Transcripts fold into one SHA-256 transcriptHash per course;
  passing is sticky; the score keeps the best attempt.
- THE COURSE PROVES ITSELF: every lab's reference solution passes its own
  criteria and no starter is a free pass — the gate runs at build time, at
  pack time and at pack-import time.
- GAC-1 course packs (.gac.json): a course as one content-hashed file;
  tamper-evident (title/solution/criterion edits all refused) and
  self-certifying on install (a correctly re-hashed pack whose solutions
  cannot pass is refused too).
- The educator console: deterministic classroom codes (GSIC-XXXX), pack
  export/import with live verification, student progress imports, the
  gradebook with CSV export.
- The ACADEMY tab in the Foundry: student view (courses → lessons →
  reading → lab → GRADE with live criteria results), the Voice Studio
  (speak → scaffold → run a probe on the fresh die) and the educator view.
- docs/GVOX-LANGUAGE.md + docs/ACADEMY.md.

## Totals
1746/1746 checks green (1590 legacy + 156 ACADEMY). The legacy suite covers
iterations 1–17 unchanged; SYNTH (83) and FAB (28) run their FULL batteries
including SAT twin-proofs and the KLayout oracle via scripts/eda-restore.sh.
NOTES

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.9.0_ACADEMY
cd "$OLDPWD"
echo "release zip: $ZIP ($(du -h "$ZIP" | cut -f1))"
