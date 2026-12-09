#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 Iteration 28 Verification Suite ("GLOBAL LAUNCH — v3.0")
 * ============================================================================
 *  Tests all Iteration 28 requirements end-to-end:
 *    1. Real OCI / Git-Backed Federated Chip Registry (10 seeded chips, full
 *       256-bit sha256:<64-hex> digests, pinned namespace Ed25519 keys,
 *       authenticated publishFederatedChip + npx gsic21 publish, and
 *       Sigstore/Rekor RFC 6962 Merkle transparency log + inclusion proofs).
 *    2. Real Open Governance (GOVERNANCE.md, human-only FOUNDING_BOARD,
 *       rfcs/0000..0003, Apache-2.0 + CERN-OHL-S-2.0 dual licensing) &
 *       Standalone Language-Independent Conformance Suite (gconf across 6 targets).
 *    3. Engineering-Honest Global Launch Kit, check-docs-sync.ts, 18-Lab
 *       University Pack (/academy-pack/), and 4 Launch Posts (docs/LAUNCH-POSTS.md).
 * ============================================================================
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  GSR2_FORMAT,
  seedFederatedRegistry,
  publishFederatedChip,
  verifyFederatedRegistry,
} from "../src/lib/gsic/federated-registry";
import { FOUNDING_BOARD, SPECS } from "../src/lib/gsic/standards";
import { runStandaloneGconfSuite } from "../src/lib/gsic/gconf";

const REPO_ROOT = resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("=== GSIC-21 Iteration 28 · GLOBAL LAUNCH v3.0 VERIFICATION BATTERY ===");

/* ============================================================================
 *  1. REAL FEDERATED CHIP REGISTRY ("THE DOCKER HUB OF CLOUD CHIPS")
 * ============================================================================ */
console.log("\n[1] OCI / Git-Backed Federated Chip Registry & Sigstore/Rekor Transparency Log");

const reg = seedFederatedRegistry();

check("Registry format is GSR-2-OCI", reg.format === GSR2_FORMAT);
check("Registry seeded with exactly 10 verified cloud chips", reg.listings.length === 10);

const requiredSeedSlugs = [
  "linux-primary-soc-64",
  "phone-ai-superchip",
  "esp32-industrial-plc",
  "tejas-systolic-fpga",
  "arya-math-dsp",
  "crypton-crc-vault",
  "weather-edge-sensor",
  "blinky-academy-101",
  "echo-uart-stream",
  "quiet-low-power-iot",
];
check(
  "All 10 required flagship, industrial, FPGA/Sky130, and academy chips are present",
  requiredSeedSlugs.every((slug) => reg.listings.some((p) => p.slug === slug))
);

check(
  "Every package uses full 256-bit SHA-256 digests (sha256:<64-hex>, zero 32-bit truncation)",
  reg.listings.every(
    (p) =>
      /^sha256:[0-9a-f]{64}$/.test(p.contentDigest) &&
      /^sha256:[0-9a-f]{64}$/.test(p.manifestDigest) &&
      /^sha256:[0-9a-f]{64}$/.test(p.ociManifest.config.digest) &&
      p.ociManifest.layers.every((l) => /^sha256:[0-9a-f]{64}$/.test(l.digest))
  )
);

const verifyRes = verifyFederatedRegistry(reg);
check(
  "Every seeded package passes Ed25519 pinned namespace key + Rekor RFC 6962 Merkle inclusion proof verification",
  verifyRes.ok && verifyRes.verifiedCount === 10,
  verifyRes.problems.join("; ")
);

check(
  "Transparency log has 10 hashedrekord v0.0.1 entries and a 256-bit RFC 6962 Merkle root",
  reg.treeSize === 10 &&
    reg.transparencyLog.length === 10 &&
    /^sha256:[0-9a-f]{64}$/.test(reg.merkleRoot)
);

// Authenticated publish + tamper rejection test
const sampleGsl = reg.listings[0].artifact.source;
const pubRes = publishFederatedChip(reg, {
  namespace: "community",
  slug: "risc-sensor-node",
  version: "3.0.0",
  title: "RISC Sensor Node",
  description: "Community sensor node published via GSR-2-OCI",
  arch: "AISC-1",
  role: "community-dsp",
  gslSource: sampleGsl,
  token: "gsic_pat_community_maintainer_v3",
  tags: ["community", "sensor"],
});
const verifyAfterPub = verifyFederatedRegistry(pubRes.bundle);
check(
  "Authenticated publishFederatedChip appends to registry & updates RFC 6962 Merkle root",
  pubRes.bundle.listings.length === 11 &&
    pubRes.bundle.treeSize === 11 &&
    verifyAfterPub.ok
);

let badAuthRejected = false;
try {
  publishFederatedChip(reg, {
    namespace: "gsic",
    slug: "unauth-chip",
    gslSource: sampleGsl,
    token: "invalid-token",
  });
} catch {
  badAuthRejected = true;
}
check("publishFederatedChip rejects invalid namespace token", badAuthRejected);

// CLI `gsic21 publish` test
const cliOut = execFileSync(
  "bun",
  [
    join(REPO_ROOT, "packages/cli/bin/gsic21.ts"),
    "publish",
    "--slug",
    "cli-published-chip",
    "--namespace",
    "community",
    "--token",
    "gsic_pat_community_maintainer_v3",
    "--json",
  ],
  { cwd: REPO_ROOT }
).toString("utf8");
const parsedCli = JSON.parse(cliOut) as {
  ok: boolean;
  listing?: { contentDigest: string; rekorLogIndex: number };
  contentDigest?: string;
  rekorLogIndex?: number;
};
const cliDigest = parsedCli.listing?.contentDigest ?? parsedCli.contentDigest ?? "";
const cliLogIdx = parsedCli.listing?.rekorLogIndex ?? parsedCli.rekorLogIndex ?? -1;
check(
  "CLI `gsic21 publish` outputs full 256-bit contentDigest and Rekor transparency log index",
  parsedCli.ok && /^sha256:[0-9a-f]{64}$/.test(cliDigest) && cliLogIdx >= 10
);

/* ============================================================================
 *  2. REAL OPEN GOVERNANCE & STANDALONE CONFORMANCE SUITE (`gconf`)
 * ============================================================================ */
console.log("\n[2] Open Governance (GOVERNANCE.md + RFCs) & Standalone Conformance (`gconf`)");

check("GOVERNANCE.md exists at repository root", existsSync(join(REPO_ROOT, "GOVERNANCE.md")));
check(
  "FOUNDING_BOARD seats only human/TSC seats (SAIRAM + TSC, zero AI assistants)",
  FOUNDING_BOARD.length === 2 &&
    FOUNDING_BOARD[0].id === "SAIRAM" &&
    FOUNDING_BOARD[1].id === "TSC"
);
check(
  "All 4 RFC documents (0000..0003) exist in /rfcs/",
  existsSync(join(REPO_ROOT, "rfcs/0000-template.md")) &&
    existsSync(join(REPO_ROOT, "rfcs/0001-aisc64-rv64x.md")) &&
    existsSync(join(REPO_ROOT, "rfcs/0002-gsl-v2.md")) &&
    existsSync(join(REPO_ROOT, "rfcs/0003-gsp2-gbp2-split.md"))
);

const gconfReport = runStandaloneGconfSuite(REPO_ROOT);
check(
  "Standalone GCONF-3.0 suite passes 20/20 across all 6 targets (WASM, Rust JIT, WebGPU, Python, C99, SystemVerilog RTL)",
  gconfReport.ok &&
    gconfReport.totalChecksPassed === 20 &&
    gconfReport.totalChecks === 20 &&
    gconfReport.targets.length === 6 &&
    gconfReport.badge.toLowerCase().includes("conformant")
);

/* ============================================================================
 *  3. ENGINEERING-HONEST LAUNCH KIT, DOCS-SYNC GATE & UNIVERSITY ACADEMY PACK
 * ============================================================================ */
console.log("\n[3] Docs-Sync Gate, University Lab Pack (/academy-pack/) & Launch Posts");

const docsSyncOut = execFileSync("bun", [join(REPO_ROOT, "scripts/check-docs-sync.ts")], {
  cwd: REPO_ROOT,
}).toString("utf8");
check(
  "scripts/check-docs-sync.ts passes with 0 contradictions",
  docsSyncOut.includes("0 contradictions")
);

const academyGradeOut = execFileSync("bun", [join(REPO_ROOT, "academy-pack/grade.ts"), "--json"], {
  cwd: REPO_ROOT,
}).toString("utf8");
const academyJson = JSON.parse(academyGradeOut) as {
  allPassed: boolean;
  passedLabs: number;
  totalLabs: number;
  coursesCount: number;
};
check(
  "University Lab Pack (`bun academy-pack/grade.ts`) passes 18/18 labs across 3 courses",
  academyJson.allPassed &&
    academyJson.passedLabs === 18 &&
    academyJson.totalLabs === 18 &&
    academyJson.coursesCount === 3
);

check(
  "GitHub Classroom workflow (`academy-pack/.github/workflows/autograde.yml`) and manifest exist",
  existsSync(join(REPO_ROOT, "academy-pack/.github/workflows/autograde.yml")) &&
    existsSync(join(REPO_ROOT, "academy-pack/classroom-manifest.json")) &&
    existsSync(join(REPO_ROOT, "docs/LAUNCH-POSTS.md")) &&
    SPECS.length === 22
);

console.log("\n============================================================================");
console.log(`ITERATION 28 GLOBAL LAUNCH BATTERY: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  process.exit(1);
}
console.log("✅ ALL GSIC-21 ITERATION 28 GLOBAL LAUNCH v3.0 CHECKS PASSED");
console.log("============================================================================");
