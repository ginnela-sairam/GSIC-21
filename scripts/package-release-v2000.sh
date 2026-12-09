#!/bin/bash
# GSIC-21 · Build the Iteration 20 release zip (v2.0.0 STANDARD)
# Full repo + the standards kit (the charter, the specification corpus,
# the conformance certificates of BOTH certified implementations, the
# governance genesis ledger) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v2.0.0_STANDARD
ZIP=download/GISC21_v2.0.0_STANDARD_complete_stack.zip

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

# 2 · the standards kit — the law, the proof and the deed
mkdir -p "$STAGE/standards-kit" download/gsic-standards
bun -e '
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  renderCharter, charterHashOf, specCorpus, specCorpusHash, SPECS, ALL_CLAUSES,
  constitutionHash, CONSTITUTION, FOUNDING_BOARD, gsbGenesis,
  tsReferenceTarget, runConformance, renderCertificate, registryAgreesWithCode,
  type ConformanceTarget, type TargetRun,
} from "./src/lib/gsic/standards";

// 2a · the registry must agree with the code, or we refuse to ship
const agree = registryAgreesWithCode();
if (!agree.ok) throw new Error("registry/code drift — REFUSING TO SHIP: " + agree.problems.join("; "));

// 2b · the charter + the corpus — the law as text
const charter = renderCharter();
writeFileSync("download/gsic-standards/CHARTER.txt", charter);
writeFileSync("download/gsic-standards/SPEC-CORPUS.txt", specCorpus() + "\n\nspecCorpusHash: " + specCorpusHash() + "\n");

// 2c · the TypeScript reference certificate — certified at release time
const ts = runConformance(tsReferenceTarget());
if (ts.passed !== ts.total) throw new Error(`the reference fails its own suite (${ts.passed}/${ts.total}) — REFUSING TO SHIP`);
writeFileSync("download/gsic-standards/CERTIFICATE-typescript.txt", renderCertificate(ts));

// 2d · the Python SDK certificate — certified LIVE through the same adapter
const SDK_DIR = "sdks/python";
const PY_DIR = mkdtempSync(join(tmpdir(), "rel-py-"));
let seq = 0;
const pyTarget: ConformanceTarget = {
  name: "gsic21-python (the pure-stdlib SDK)",
  impl: "gsic21-python/1.10.0",
  assemble: (src) => {
    const f = join(PY_DIR, `a${seq++}.gasm`);
    writeFileSync(f, src);
    const out = execFileSync("python3", ["-m", "gsic21", "asm", f, "--json"], { cwd: SDK_DIR, env: { ...process.env, PYTHONPATH: "." } }).toString();
    const j = JSON.parse(out);
    return j.ok ? { ok: true, image: j.image, entry: j.entry } : { ok: false };
  },
  run: (src, world) => {
    const f = join(PY_DIR, `r${seq++}.gasm`);
    writeFileSync(f, src);
    const args = ["run", f, "--json"];
    if (world?.feed) args.push("--feed", world.feed);
    for (const [i, v] of world?.pins ?? []) args.push("--pin", `${i}:${v ? "on" : "off"}`);
    const out = execFileSync("python3", ["-m", "gsic21", ...args], { cwd: SDK_DIR, env: { ...process.env, PYTHONPATH: "." }, timeout: 120_000 }).toString();
    return JSON.parse(out) as TargetRun;
  },
  verifyArtifact: (text) => {
    const f = join(PY_DIR, `v${seq++}.gsa`);
    writeFileSync(f, text);
    try {
      const out = execFileSync("python3", ["-m", "gsic21", "verify", f], { cwd: SDK_DIR, env: { ...process.env, PYTHONPATH: "." } }).toString();
      const j = JSON.parse(out);
      return j.ok ? { ok: true, id: j.artifact_id } : { ok: false };
    } catch {
      return { ok: false };
    }
  },
};
const py = runConformance(pyTarget);
rmSync(PY_DIR, { recursive: true, force: true });
if (py.passed !== py.total) throw new Error(`the Python SDK fails the suite (${py.passed}/${py.total}) — REFUSING TO SHIP`);
writeFileSync("download/gsic-standards/CERTIFICATE-python.txt", renderCertificate(py));

// 2e · the genesis ledger — the founding record
const g = gsbGenesis();
writeFileSync("download/gsic-standards/GENESIS-LEDGER.txt",
  `# The GSB-1 genesis ledger entry (the founding record)\n` +
  `board: ${FOUNDING_BOARD.map((m) => `${m.id} (${m.role}) key ${m.publicKey}`).join("\n       ")}\n` +
  `constitution: ${constitutionHash()}\n` +
  `corpus: ${specCorpusHash()}\n` +
  `entry: seq ${g.ledger[0].seq} ${g.ledger[0].kind} by ${g.ledger[0].actor}\n` +
  `      ${g.ledger[0].note}\n` +
  `      hash ${g.ledger[0].hash}\n` +
  `ledgerHash: ${g.ledgerHash}\n`);

// 2f · the kit index
writeFileSync("download/gsic-standards/README.md", `# GSIC Standards kit (Iteration 20 · GSB-1 / GCONF-1)

- CHARTER.txt               — the deterministic governance charter (${charterHashOf().slice(0, 16)}…)
- SPEC-CORPUS.txt           — all ${SPECS.length} ratified specifications, ${ALL_CLAUSES.length} clauses, one specCorpusHash
- CERTIFICATE-typescript.txt — the reference implementation, certified at release time
- CERTIFICATE-python.txt     — the pure-stdlib Python SDK, certified LIVE through the same adapter
- GENESIS-LEDGER.txt         — the founding ledger record (board keys, constitution, corpus)

THE CERTIFICATE NEVER LIES: same implementation + same suite = same
conformanceHash, forever. Re-certify either implementation yourself:

  bun scripts/test-standards.ts

The eternal constitution (${CONSTITUTION.map((i) => i.id).join(", ")}) has no
amendment path. Forks are legal; betrayal is not.
`);
writeFileSync("download/gsic-standards/standards.json", JSON.stringify({
  gsb: "GSB-1 v1.0",
  suite: "GCONF-1 v1.0",
  specs: SPECS.length,
  clauses: ALL_CLAUSES.length,
  corpusHash: specCorpusHash(),
  constitutionHash: constitutionHash(),
  charterHash: charterHashOf(),
  certificates: [
    { implementation: ts.target, badge: ts.badge, passed: ts.passed, total: ts.total, conformanceHash: ts.conformanceHash },
    { implementation: py.target, badge: py.badge, passed: py.passed, total: py.total, conformanceHash: py.conformanceHash },
  ],
}, null, 2));
console.log(`standards kit: corpus ${SPECS.length} specs / ${ALL_CLAUSES.length} clauses · TS ${ts.passed}/${ts.total} · Python ${py.passed}/${py.total}`);
'

# the release evidence: the standards battery, green
{
  echo "# v2.0.0 STANDARD — release evidence"
  echo
  echo "## The standards battery (release run)"
  bun scripts/test-standards.ts 2>&1 | tail -2
  echo
  echo "## Registry ≡ code"
  echo "REG-01: the specification registry agrees with the live modules (gated above)."
} > "$STAGE/standards-kit/RELEASE-EVIDENCE.md"
cat "$STAGE/standards-kit/RELEASE-EVIDENCE.md"

# 3 · zip it
cd /tmp && zip -qr "$OLDPWD/$ZIP" "$(basename "$STAGE")"
cd "$(cd "$(dirname "$0")/.." && pwd)"
echo ""
echo "PACKAGED: $ZIP ($(du -h "$ZIP" | cut -f1))"
