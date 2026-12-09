#!/bin/bash
# GSIC-21 · Build the Iteration 21 release zip (v2.1.0 OMKAR)
# Full repo + the OMKAR kit (the universal twin report, the legacy twin
# report, the class gallery hashes, the paper, the launch kit) + evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v2.1.0_OMKAR
ZIP=download/GISC21_v2.1.0_OMKAR_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  --exclude 'sdks/c/gsic21' --exclude 'sdks/c/gsic21-test' \
  --exclude 'sdks/c/gsic21-asan' --exclude 'sdks/c/gsic21-cli-asan' \
  ./ "$STAGE"/

# 2 · the OMKAR kit — the universal twin report and the law, as text
mkdir -p "$STAGE/omkar-kit" download/gsic-omkar
bun -e '
import { writeFileSync } from "node:fs";
import {
  OMKAR_CLASSES, chipHashOf, universalTwin, legacyTwinCheck, LEGACY_TWIN_PROFILES,
  OMKAR_VERSION, UBR_FORMAT, serializeGraph, OMKAR_PROFILE_CLASSES,
} from "./src/lib/gsic/omkar";
import { OMKAR_PROGRAMS } from "./src/lib/gsic/omkar-programs";

if (OMKAR_CLASSES.length !== 8) throw new Error("the catalog must seat 8 archetypes");

let out = "";
out += `# GSIC-21 v1.0 OMKAR — the Universal Twin Report (${OMKAR_VERSION})\n`;
out += `# ANY CHIP IS A GRAPH. ANY GRAPH IS A FILE. ANY FILE RUNS.\n\n`;
out += `## The class gallery (8 public archetypes)\n`;
for (const g of OMKAR_CLASSES) {
  const cores = g.blocks.filter((b) => b.kind === "core").length;
  const engines = g.blocks.filter((b) => b.kind !== "core").map((b) => b.label ?? b.id).join(" · ") || "none";
  out += `  ${g.id.padEnd(11)} ${cores} core(s) · engines: ${engines} · chipHash ${chipHashOf(g)}\n`;
}
out += `\n## THE UNIVERSAL TWIN — one program, every chip class, same answer\n`;
let allOk = true;
for (const p of OMKAR_PROGRAMS) {
  const rep = universalTwin(p);
  if (!rep.allSame) allOk = false;
  out += `\n### ${p.title} (requires: ${p.requires})\n`;
  out += `  supported ${rep.supported}/${OMKAR_CLASSES.length} · same ${rep.same} · answerHash ${rep.answerHash}\n`;
  for (const r of rep.rows) {
    out += `  ${r.classId.padEnd(11)} ${r.verdict.padEnd(10)} ticks ${String(r.ticks).padStart(7)} · energy ${String(r.energy).padStart(10)} nJ · idle ${String(r.idleEnergy).padStart(9)} nJ · ${r.note}\n`;
  }
}
out += `\n## THE LEGACY TWIN — OMKAR ≡ COMPOSITE, bit for bit\n`;
for (const p of LEGACY_TWIN_PROFILES) {
  const l = legacyTwinCheck(p);
  if (!l.ok) allOk = false;
  out += `  ${l.profileId.padEnd(11)} ${l.program.padEnd(16)} ticks ${l.omkarTicks} · energy ${l.omkarEnergy} nJ · checksum ${l.checksum} · ${l.ok ? "IDENTICAL" : "DIFFERS: " + l.problems[0]}\n`;
}
if (!allOk) throw new Error("the twin proofs failed — REFUSING TO SHIP");
out += `\nVerdict: ALL TWIN PROOFS GREEN. The answer never moves; the ticks do.\n`;
writeFileSync("download/gsic-omkar/UNIVERSAL-TWIN-REPORT.txt", out);
console.log(out);

// the gallery as files — anyone can run these graphs
for (const g of [...OMKAR_CLASSES, ...OMKAR_PROFILE_CLASSES]) {
  writeFileSync(`download/gsic-omkar/chip-${g.id}.json`, serializeGraph(g));
}
'

# 3 · the release evidence
{
  echo "# v2.1.0 OMKAR — release evidence"
  echo
  echo "## The OMKAR battery (release run)"
  bun scripts/test-omkar.ts 2>&1 | tail -2
  echo
  echo "## The standards battery (GUBR-1 seated as the 15th spec)"
  bun scripts/test-standards.ts 2>&1 | tail -2
  echo
  echo "## The full battery (all 23 suites)"
  grep -E "^(test-|TOTAL)" download/RELEASE-EVIDENCE-v1.0.txt || true
} > "$STAGE/omkar-kit/RELEASE-EVIDENCE.md"
cp download/gsic-omkar/UNIVERSAL-TWIN-REPORT.txt "$STAGE/omkar-kit/"
cp docs/PAPER-GSIC21.md docs/GLOBAL-LAUNCH-KIT.md docs/OMKAR-GUBR1.md "$STAGE/omkar-kit/"

# 4 · zip it
cd /tmp && zip -qr "$OLDPWD/$ZIP" "$(basename "$STAGE")"
cd "$(cd "$(dirname "$0")/.." && pwd)"
echo ""
echo "PACKAGED: $ZIP ($(du -h "$ZIP" | cut -f1))"
