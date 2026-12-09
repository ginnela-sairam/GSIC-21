/**
 * ============================================================================
 *  GSIC-21 · Fabricate the board gallery (Iteration 7 "CLUSTER")
 * ============================================================================
 *  Compiles every board template, builds its signed .gsb artifact and writes
 *  it into boards/ — the GitHub-native boards-as-repos convention.
 *  Run: bun scripts/fabricate-boards.ts
 * ============================================================================
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { compileGnet } from "../src/lib/gsic/gnet";
import { buildBoardArtifact, builtinChipResolver, serializeBoardArtifact } from "../src/lib/gsic/cluster";
import { BOARD_TEMPLATES } from "../src/lib/gsic/boards";

const OUT = join(import.meta.dir, "..", "boards");
mkdirSync(OUT, { recursive: true });

let failures = 0;
for (const t of BOARD_TEMPLATES) {
  const r = compileGnet(t.source, builtinChipResolver);
  if (!r.ok || !r.board) {
    console.error(`✗ ${t.name} does not compile: ${r.errors[0]?.line}:${r.errors[0]?.message}`);
    failures++;
    continue;
  }
  const art = buildBoardArtifact(r.board, { source: t.source });
  const file = join(OUT, `${t.name}_${art.integrity.payloadHash.slice(0, 8)}.gsb`);
  writeFileSync(file, serializeBoardArtifact(art));
  console.log(
    `✓ ${art.integrity.artifactId} → ${file} ` +
      `(${art.resources.sockets} sockets · ${art.resources.wires} wires · ${art.resources.buses} buses · ` +
      `${art.resources.mailboxSockets} mailbox sockets · ${art.resources.programWords} program words)`
  );
}

if (failures > 0) process.exit(1);
console.log("\nThe board gallery is fresh — a board is a file, a board is a repo.");
