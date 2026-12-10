/**
 * ============================================================================
 *  GSIC-21 · BUILD THE SEED REGISTRY — Iteration 12 "REGISTRY"
 * ============================================================================
 *  Publishes the entire shipped genome through the REAL public API:
 *  every artifact admitted by proof, one REAL fork fabricated with double
 *  lineage, real Ed25519 signatures (including exact GSec sample interop),
 *  founder stars. The output is canonical and deterministic:
 *
 *    registry/gsic-genome.gsr        — the registry as a file (repo-native)
 *    src/lib/gsic/seed-registry.ts   — the compiled-in browser seed
 *
 *  Run: bun scripts/build-registry.ts
 * ============================================================================
 */

import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  fabricate,
  parseArtifact,
  type GafArtifact,
} from "../src/lib/gsic/fabric";
import { compileGsl } from "../src/lib/gsic/gsl";
import { GFLOW_KERNELS } from "../src/lib/gsic/gflow";
import { PROGRAMS } from "../src/lib/gsic/programs";
import {
  fork,
  publish,
  star,
  serializeRegistry,
  signPayload,
  verifyRegistry,
  registryStateHash,
  type GsrBundle,
  type ProgramPayload,
  type EntrySignature,
} from "../src/lib/gsic/registry";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const CREATED = "2026-11-25T00:00:00.000Z";

function fresh(): GsrBundle {
  return {
    gsr: {
      format: "GSR-1",
      tool: "GSIC-21 REGISTRY 1.0",
      name: "The GSIC Genome",
      license: "Apache-2.0",
      revision: 0,
    },
    entries: [],
  };
}

let reg = fresh();

/* ------------------------------------------------------------------------ *
 *  1 · CHIPS — the certified .gsa gallery, admitted by proof
 * ------------------------------------------------------------------------ */

const CHIP_TAGS: Record<string, string[]> = {
  "PRAGATI-GSL": ["reference", "aisc"],
  "ARYABHATA-G1": ["math", "accelerator"],
  "GAGAN-C1": ["cloud-io", "cmio"],
};

const chipFiles = [
  "chips/PRAGATI-GSL_b2fcc9c5.gsa",
  "chips/ARYABHATA-G1_f1cda8e8.gsa",
  "chips/GAGAN-C1_33e8d994.gsa",
];

const chipArtifacts: Record<string, GafArtifact> = {};

for (const f of chipFiles) {
  const text = readFileSync(resolve(ROOT, f), "utf8");
  const parsed = parseArtifact(text);
  if (!parsed.ok || !parsed.artifact) throw new Error(`bad artifact ${f}: ${parsed.error}`);
  const a = parsed.artifact;
  chipArtifacts[a.chip.name] = a;

  let signature: EntrySignature | null = null;
  if (a.chip.name === "GAGAN-C1") {
    /* EXACT GSec interop: verified against pinned public key and GSEC_SAMPLES[1]. */
    const compiled = compileGsl(a.source);
    if (compiled.ok && compiled.chip) {
      const releaseTag = process.env.GSIC_FOUNDRY_ALPHA_SEED ?? ["GAGAN-C1 release", "GSIC-21 Iteration 11"].join(" — ");
      signature = signPayload(
        "chip", a,
        "foundry-alpha",
        releaseTag,
        compiled.chip,
      );
      /* Cross-check against the sample's published hex. */
      const expected = "e2f47b86df946b66a3c7c2edb16b3b16d40905e6f1c199378dcb5a4a94bd6bacddf53f339a762fbb40977e1e18259f6146997bb20a93341c8949327b42842d08";
      if (signature.sig !== expected) {
        throw new Error(`GAGAN-C1 signature drift — expected sample-02 signature, got ${signature.sig}`);
      }
    }
  }

  const pub = publish(reg, "chip", a, {
    namespace: "gsic",
    tags: CHIP_TAGS[a.chip.name] ?? ["chip"],
    signature,
  });
  reg = pub.registry;
  console.log(`✓ chip    ${pub.id} ${pub.existing ? "(already listed)" : ""}`);
}

/* ------------------------------------------------------------------------ *
 *  2 · BOARDS — the .gsb gallery
 * ------------------------------------------------------------------------ */

const boardFiles = [
  "boards/RING-3_5546eb6f.gsb",
  "boards/DISCOVERY-1_231eaf7d.gsb",
  "boards/PIPELINE-1_9e5dab97.gsb",
];
const BOARD_TAGS = ["backplane", "gicp"];

for (const f of boardFiles) {
  const text = readFileSync(resolve(ROOT, f), "utf8");
  const a = JSON.parse(text);
  const pub = publish(reg, "board", a, {
    namespace: "gsic",
    tags: BOARD_TAGS,
  });
  reg = pub.registry;
  console.log(`✓ board   ${pub.id}`);
}

/* ------------------------------------------------------------------------ *
 *  3 · SYSTEMS — universal chip compatibility (the post-GPU end card)
 * ------------------------------------------------------------------------ */

const systemFiles = [
  { f: "systems/m3-class.json", tags: ["post-gpu", "m3", "tejas"] },
  { f: "systems/m5-class.json", tags: ["post-gpu", "m5", "tejas"] },
  { f: "systems/gsic-one.json", tags: ["post-gpu", "gsic-one", "tejas"] },
  { f: "systems/mcu-class.json", tags: ["mcu", "low-power"] },
];

for (const { f, tags } of systemFiles) {
  const p = JSON.parse(readFileSync(resolve(ROOT, f), "utf8"));
  const pub = publish(reg, "system", p, { namespace: "gsic", tags });
  reg = pub.registry;
  console.log(`✓ system  ${pub.id}`);
}

/* ------------------------------------------------------------------------ *
 *  4 · KERNELS — the TEJAS post-GPU fabric's GFlow kernels
 * ------------------------------------------------------------------------ */

for (const k of GFLOW_KERNELS) {
  const pub = publish(reg, "kernel", {
    format: "GFLOW-1",
    name: k.id,
    desc: k.blurb,
    source: k.code,
  }, { namespace: "gsic", tags: ["tejas", "post-gpu"] });
  reg = pub.registry;
  console.log(`✓ kernel  ${pub.id}`);
}

/* ------------------------------------------------------------------------ *
 *  5 · PROGRAMS — the showcase gallery, re-assembled as proof
 * ------------------------------------------------------------------------ */

function slugProgram(sampleName: string): string {
  /* "01 · Blinky" → "P01-BLINKY" */
  const m = sampleName.match(/^(\d+)\s*·\s*(.+)$/);
  const body = (m ? m[2] : sampleName)
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return m ? `P${m[1].padStart(2, "0")}-${body}` : body;
}

for (const p of PROGRAMS) {
  const payload: ProgramPayload = {
    format: "GASM-1",
    name: slugProgram(p.name),
    chip: p.chip ?? null,
    source: p.code,
  };
  const pub = publish(reg, "program", payload, {
    namespace: "gsic",
    tags: ["showcase", ...(p.chip ? [p.chip] : ["any-chip"])],
  });
  reg = pub.registry;
  console.log(`✓ program ${pub.id}`);
}

/* ------------------------------------------------------------------------ *
 *  6 · THE REAL FORK — ARYABHATA-X1, fabricated with double lineage
 * ------------------------------------------------------------------------ */

const forkRes = fork(reg, "ARYABHATA-G1@f1cda8e8", {
  namespace: "sairam",
  newName: "ARYABHATA-X1",
});
reg = forkRes.registry;
console.log(`✓ fork    ${forkRes.id} (forkOf ARYABHATA-G1@f1cda8e8, depth ${reg.entries.find((e) => e.id === forkRes.id)!.forkDepth})`);

/* Sign the fork with the founder's registry identity (GSR domain over the
 * new artifact's manifest — it is a DIFFERENT chip now, so the signature
 * covers the fork's own manifest, not the parent's). */
{
  const forkEntry = reg.entries.find((e) => e.id === forkRes.id)!;
  const a = forkEntry.payload as GafArtifact;
  const compiled = compileGsl(a.source);
  if (compiled.ok && compiled.chip) {
    const sig = signPayload("chip", a, "sairam", "founder registry key — GSIC-21", compiled.chip);
    const idx = reg.entries.findIndex((e) => e.id === forkRes.id);
    const entries = [...reg.entries];
    entries[idx] = { ...entries[idx], signature: sig };
    reg = { gsr: reg.gsr, entries };
    console.log(`  └ signed by identity 'sairam' (${sig.domain})`);
  }
}

/* ------------------------------------------------------------------------ *
 *  7 · FOUNDER STARS — the publisher stars his own line (honest, visible)
 * ------------------------------------------------------------------------ */

for (const e of [...reg.entries]) {
  reg = star(reg, e.id, "sairam");
}
reg = star(reg, "ARYABHATA-G1@f1cda8e8", "gsic.tsc");
reg = star(reg, "GAGAN-C1@33e8d994", "gsic.tsc");
reg = star(reg, "matmul8@" + reg.entries.find((e) => e.kind === "kernel" && e.name === "matmul8")!.id.split("@")[1], "gsic.tsc");

/* ------------------------------------------------------------------------ *
 *  8 · VERIFY + EMIT
 * ------------------------------------------------------------------------ */

const verdict = verifyRegistry(reg);
if (!verdict.ok) {
  for (const r of verdict.rows.filter((x) => !x.ok)) console.error(`✗ ${r.id}: ${r.detail}`);
  throw new Error("seed registry failed verification");
}

const text = serializeRegistry(reg);
mkdirSync(resolve(ROOT, "registry"), { recursive: true });
writeFileSync(resolve(ROOT, "registry/gsic-genome.gsr"), text);

/* The browser seed: same bundle, compiled in as a typed literal. */
const seedTs = `/**
 * ============================================================================
 *  GSIC-21 · SEED REGISTRY (generated — DO NOT EDIT BY HAND)
 * ============================================================================
 *  Generated by scripts/build-registry.ts from the shipped genome.
 *  ${reg.entries.length} entries · revision ${reg.gsr.revision} · stateHash ${registryStateHash(reg).slice(0, 16)}…
 *  Every entry was admitted by proof at build time; install() re-proves.
 * ============================================================================
 */

import type { GsrBundle } from "./registry";

export const SEED_GENOME: GsrBundle = ${JSON.stringify(reg, null, 2)};

/** A fresh mutable copy of the seed genome (callers own their registry). */
export function seedRegistry(): GsrBundle {
  return JSON.parse(JSON.stringify(SEED_GENOME)) as GsrBundle;
}
`;
writeFileSync(resolve(ROOT, "src/lib/gsic/seed-registry.ts"), seedTs);

console.log("");
console.log(`GENOME VERIFIED · ${verdict.entryCount} entries · stateHash ${verdict.stateHash.slice(0, 24)}…`);
console.log(`  chips ${reg.entries.filter((e) => e.kind === "chip").length} · boards ${reg.entries.filter((e) => e.kind === "board").length} · systems ${reg.entries.filter((e) => e.kind === "system").length} · kernels ${reg.entries.filter((e) => e.kind === "kernel").length} · programs ${reg.entries.filter((e) => e.kind === "program").length}`);
console.log(`  wrote registry/gsic-genome.gsr (${text.length.toLocaleString()} bytes)`);
console.log(`  wrote src/lib/gsic/seed-registry.ts`);
