/**
 * GSIC-21 · Fabricate the built-in chips into .gsa artifacts.
 *
 * Writes versioned, self-certifying cloud-GDS artifacts for every built-in
 * GSL chip into chips/ (the repo's native "chips as repos" gallery) and
 * copies them to download/chips/ for immediate import in the Foundry.
 *
 * Run:  bun scripts/fabricate-chips.ts
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  fabricate,
  serializeArtifact,
  certifyArtifact,
  type GafArtifact,
} from "../src/lib/gsic/fabric";
import {
  GSL_SOURCE_PRAGATI,
  GSL_SOURCE_ARYABHATA,
  GSL_SOURCE_GAGAN,
} from "../src/lib/gsic/chips";

interface Entry {
  file: string;
  title: string;
  blurb: string;
  source: string;
}

const ENTRIES: Entry[] = [
  {
    file: "PRAGATI-GSL",
    title: "PRAGATI-GSL",
    blurb: "The Iteration-1 reference chip, re-expressed in GSL — bit-exact twin (CRC8 · SENS · PACK).",
    source: GSL_SOURCE_PRAGATI,
  },
  {
    file: "ARYABHATA-G1",
    title: "ARYABHATA-G1",
    blurb: "Mathematics accelerator — MULH · SQRT · POPC · CLZ · BSWAP. Includes the FAULT-vector proof.",
    source: GSL_SOURCE_ARYABHATA,
  },
  {
    file: "GAGAN-C1",
    title: "GAGAN-C1",
    blurb: "Cloud-mapped I/O training chip — the founder's GISC-21 CMIO concepts (SYNC · PKTIN · ACTOUT · TELEM).",
    source: GSL_SOURCE_GAGAN,
  },
];

const repoDir = join(process.cwd(), "chips");
const downloadDir = join(process.cwd(), "download", "chips");
mkdirSync(repoDir, { recursive: true });
mkdirSync(downloadDir, { recursive: true });

const FAB_DATE = "2026-11-01T00:00:00.000Z";
const made: { title: string; id: string; file: string; blurb: string; area: number; cls: string; vectors: number }[] = [];

for (const e of ENTRIES) {
  const r = fabricate(e.source, { created: FAB_DATE });
  if (!r.ok || !r.artifact) {
    console.error(`✗ ${e.title} failed to fabricate at stage '${r.stage}'`);
    if (r.errors[0]) console.error(`   line ${r.errors[0].line}: ${r.errors[0].message}`);
    process.exit(1);
  }
  const art: GafArtifact = r.artifact;

  // Every published artifact must certify cleanly before it ships.
  const cert = certifyArtifact(JSON.parse(serializeArtifact(art)));
  if (!cert.integrityOk || !cert.certified) {
    console.error(`✗ ${e.title} failed self-certification (integrity=${cert.integrityOk}, vectors=${cert.certified})`);
    process.exit(1);
  }

  const fileName = `${e.file}_${art.integrity.payloadHash.slice(0, 8)}.gsa`;
  const text = serializeArtifact(art);
  writeFileSync(join(repoDir, fileName), text);
  writeFileSync(join(downloadDir, fileName), text);
  made.push({
    title: e.title,
    id: art.integrity.artifactId,
    file: fileName,
    blurb: e.blurb,
    area: art.resources.areaMM2,
    cls: art.resources.energyClass,
    vectors: art.vectors.length,
  });
  console.log(`✓ ${art.integrity.artifactId} → chips/${fileName} (${art.resources.areaMM2} mm² · class ${art.resources.energyClass} · ${art.vectors.length} vectors)`);
}

/* chips/README.md — the gallery index */
const rows = made
  .map(
    (m) =>
      `| [\`${m.file}\`](${m.file}) | \`${m.id}\` | ${m.area} mm² | ${m.cls} | ${m.vectors} | ${m.blurb} |`
  )
  .join("\n");

const readme = `# chips/ — The GSIC-21 Chip Gallery

**A chip is a repo. A repo is a chip.**

Every \`.gsa\` file in this directory is a **GAF-1 GSIC Artifact** — a signed,
versioned, self-certifying piece of cloud silicon, fabricated by the Virtual
Fab (Iteration 3 "FABRIC"). These files are the proof that the pipeline works:
fork them, import them, remix them.

## How to use a chip

1. Open the [GSIC-21 Foundry](../README.md) — any browser, zero install.
2. Go to the **FABRIC** tab → **IMPORT .GSA** → pick a file below.
3. The Fab re-verifies the content hash and re-runs every embedded vector.
   If both pass, the chip is socketed and ready — you never trusted the
   author; the artifact proved itself.
4. Edit its source in the GSL tab, hit **FABRICATE**, and you have a fork:
   your artifact records its parent lineage automatically.

## Published artifacts

| Artifact | ID | Die | Energy | Vectors | What it is |
|---|---|---|---|---|---|
${rows}

## Publish your own

Commit your \`.gsa\` to a GitHub repo (this directory, or your own), and the
artifact's content-addressed ID — \`NAME@hhhhhhhh\` — is its permanent,
tamper-evident identity. The community Registry (Iteration 12) grows directly
from this convention.

Fabricated by **GSIC-21 FABRIC 1.0** · GAF-1 · gsic-sha256-v1
· Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
`;

writeFileSync(join(repoDir, "README.md"), readme);
console.log(`✓ chips/README.md written (${made.length} artifacts indexed)`);
