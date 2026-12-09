#!/bin/bash
# GSIC-21 · Build the Iteration 19 release zip (v1.10.0 INDUSTRY)
# Full repo + the industry kit (the three SDKs, the CI templates, the
# GSpec contract samples + GSC-1 packs, the twin fixtures) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.10.0_INDUSTRY
ZIP=download/GISC21_v1.10.0_INDUSTRY_complete_stack.zip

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

# 2 · the industry kit — evidence that the law runs everywhere
mkdir -p "$STAGE/industry-kit/contracts" download/gsic-industry
bun -e '
import { writeFileSync } from "node:fs";
import { parseGspec, serializeContract, runGate, renderGateReport, contractHash } from "./src/lib/gsic/gspec";
import { GSPEC_SAMPLES, evidenceOfSample } from "./src/lib/gsic/gspec-samples";

// 2a · the five showcase contracts as GSC-1 packs + a gate report each
const index = [];
for (const s of GSPEC_SAMPLES) {
  const p = parseGspec(s.contract);
  if (!p.ok || !p.contract) throw new Error(`contract ${s.id} fails to parse — REFUSING TO SHIP`);
  const gate = runGate(p.contract, evidenceOfSample(s));
  if (!gate.allPass) throw new Error(`contract ${s.id} fails its own gate — REFUSING TO SHIP`);
  writeFileSync(`download/gsic-industry/${s.id}.gspec`, s.contract);
  writeFileSync(`download/gsic-industry/${s.id}.gsc.json`, serializeContract(p.contract));
  writeFileSync(`download/gsic-industry/${s.id}.gate-report.txt`, renderGateReport(p.contract, gate));
  index.push({ contract: s.id, id: `${p.contract.name}/${p.contract.major}.${p.contract.minor}`, contractHash: contractHash(p.contract), gateHash: gate.gateHash, verdict: "PASS" });
}
writeFileSync("download/gsic-industry/README.md", `# GSIC Industry kit (Iteration 19 · GSpec 1.0 / GSC-1)

Five requirements contracts, each in three forms:
- *.gspec           — the law as plain text (what you write)
- *.gsc.json        — the GSC-1 self-verifying pack (content-hashed)
- *.gate-report.txt — the gate report from the release run (measured)

Every contract passes its own gate on the deterministic golden Machine:
same contract, same evidence, same verdicts, forever.

Gate any of them: bun scripts/ci-gate.ts --contract ci/samples/<id>.gspec
`);
writeFileSync("download/gsic-industry/contracts.json", JSON.stringify(index, null, 2));
console.log(`industry kit: ${index.length} contracts gated + packed`);
'

# the release evidence: the cross-language twin proof table
{
  echo "# v1.10.0 INDUSTRY — release evidence"
  echo
  echo "## Cross-language twin proof (release run)"
  for prog in add2 aisc cycles; do
    norm="import json,sys; j=json.load(sys.stdin); print(json.dumps({'cycles': j['cycles'], 'ereg': float(j['ereg']), 'tx': j['tx']}, separators=(',',':')))"
    ts=$(bun -e "
      const { assemble } = require('./src/lib/gsic/assembler');
      const { Machine } = require('./src/lib/gsic/simulator');
      const { getBuiltinChip } = require('./src/lib/gsic/chips');
      const { readFileSync } = require('node:fs');
      const src = readFileSync('scripts/twin-fixtures/${prog}.gasm', 'utf-8');
      const chip = getBuiltinChip('pragati');
      const a = assemble(src, chip.extNames);
      const m = new Machine(chip); m.load(a.image, a.entryAddr); m.runBatch(2000000);
      console.log(JSON.stringify({ cycles: m.snapshot().cycle, ereg: m.snapshot().ereg, tx: String.fromCharCode(...m.drainTx()) }));" | python3 -c "$norm")
    py=$(cd sdks/python && PYTHONPATH=. python3 -m gsic21 run ../../scripts/twin-fixtures/${prog}.gasm --json | python3 -c "$norm")
    c=$(cd sdks/c && ./gsic21 run ../../scripts/twin-fixtures/${prog}.gasm --json | python3 -c "$norm")
    if [ "$ts" = "$py" ] && [ "$py" = "$c" ]; then
      echo "- ${prog}: TS == Python == C — ${ts}"
    else
      echo "!! ${prog}: TWIN MISMATCH — REFUSING TO SHIP"; exit 1
    fi
  done
} > "$STAGE/industry-kit/RELEASE-EVIDENCE.md"
cat "$STAGE/industry-kit/RELEASE-EVIDENCE.md"

# 3 · zip it
cd /tmp && zip -qr "$OLDPWD/$ZIP" "$(basename "$STAGE")"
cd "$(cd "$(dirname "$0")/.." && pwd)"
echo ""
echo "PACKAGED: $ZIP ($(du -h "$ZIP" | cut -f1))"
