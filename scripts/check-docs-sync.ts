#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 Documentation-to-Code Synchronization Gate (`scripts/check-docs-sync.ts`)
 * ============================================================================
 *  Enforces 100% engineering honesty across README.md, docs/PAPER-GSIC21.md,
 *  docs/GLOBAL-LAUNCH-KIT.md, docs/LAUNCH-POSTS.md, GOVERNANCE.md, rfcs/*,
 *  and academy-pack/classroom-manifest.json.
 *
 *  Exits 0 if and only if zero contradictions exist between live code exports
 *  and documentation files.
 * ============================================================================
 */

import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { SPECS, FOUNDING_BOARD, runConformance, tsReferenceTarget } from "../src/lib/gsic/standards";
import { seedFederatedRegistry } from "../src/lib/gsic/federated-registry";
import { SEED_GENOME } from "../src/lib/gsic/seed-registry";
import { INSTRUCTIONS } from "../src/lib/gsic/isa-spec";
import { COURSES, gradeLab } from "../src/lib/gsic/academy";

const REPO_ROOT = resolve(__dirname, "..");

let passed = 0;
let contradictions = 0;

function assertSync(label: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    contradictions++;
    console.error(`  ✗ CONTRADICTION: ${label}${detail ? ` (${detail})` : ""}`);
  }
}

console.log("=== GSIC-21 Documentation-to-Code Synchronization Gate (check-docs-sync) ===");

const readme = readFileSync(join(REPO_ROOT, "README.md"), "utf8");
const paper = readFileSync(join(REPO_ROOT, "docs/PAPER-GSIC21.md"), "utf8");
const launchKit = readFileSync(join(REPO_ROOT, "docs/GLOBAL-LAUNCH-KIT.md"), "utf8");
const launchPosts = readFileSync(join(REPO_ROOT, "docs/LAUNCH-POSTS.md"), "utf8");
const governance = readFileSync(join(REPO_ROOT, "GOVERNANCE.md"), "utf8");
const classroomManifest = JSON.parse(
  readFileSync(join(REPO_ROOT, "academy-pack/classroom-manifest.json"), "utf8")
) as {
  totalCourses: number;
  totalLabs: number;
  courses: Array<{
    id: string;
    code: string;
    labs: Array<{ id: string; labHash: string }>;
  }>;
};

// 1. Live code baseline invariants
const totalLabsInCode = COURSES.reduce((acc, c) => acc + c.lessons.length, 0);
const gconf1 = runConformance(tsReferenceTarget());
const fedReg = seedFederatedRegistry();

assertSync("Live code: SPECS.length === 22", SPECS.length === 22, `got ${SPECS.length}`);
assertSync(
  "Live code: seedFederatedRegistry().listings.length === 10",
  fedReg.listings.length === 10,
  `got ${fedReg.listings.length}`
);
assertSync(
  "Live code: SEED_GENOME.entries.length === 27",
  SEED_GENOME.entries.length === 27,
  `got ${SEED_GENOME.entries.length}`
);
assertSync(
  "Live code: INSTRUCTIONS.length === 60",
  INSTRUCTIONS.length === 60,
  `got ${INSTRUCTIONS.length}`
);
assertSync(
  "Live code: COURSES.length === 3 and totalLabs === 18",
  COURSES.length === 3 && totalLabsInCode === 18,
  `courses=${COURSES.length}, labs=${totalLabsInCode}`
);
assertSync(
  "Live code: GCONF-1 internal suite has 52 checks",
  gconf1.total === 52 && gconf1.passed === 52,
  `passed=${gconf1.passed}/${gconf1.total}`
);

// 2. Governance & Human-Only Voting Board check
const aiNames = ["z.ai", "zai", "claude", "chatgpt", "openai", "gemini", "copilot"];
const boardHasAi = FOUNDING_BOARD.some((m) =>
  aiNames.some(
    (ai) => m.id.toLowerCase().includes(ai) || m.name.toLowerCase().includes(ai)
  )
);
assertSync(
  "FOUNDING_BOARD contains only human/TSC voting seats (0 AI assistants)",
  !boardHasAi && FOUNDING_BOARD.some((m) => m.id === "SAIRAM") && FOUNDING_BOARD.some((m) => m.id === "TSC")
);
assertSync(
  "GOVERNANCE.md enforces human-only voting seats and Apache-2.0 + CERN-OHL-S-2.0 dual licensing",
  governance.includes("Technical Steering Committee") &&
    governance.includes("Apache-2.0") &&
    governance.includes("CERN-OHL-S")
);

// 3. RFC documents check
const expectedRfcs = [
  "rfcs/0000-template.md",
  "rfcs/0001-aisc64-rv64x.md",
  "rfcs/0002-gsl-v2.md",
  "rfcs/0003-gsp2-gbp2-split.md",
];
for (const rfcPath of expectedRfcs) {
  const full = join(REPO_ROOT, rfcPath);
  assertSync(`RFC exists and is non-empty: ${rfcPath}`, existsSync(full) && readFileSync(full, "utf8").length > 200);
}

// 4. README.md 60-second hero & count synchronization
assertSync(
  "README.md leads with 60-Second Hero (Deploy with Vercel + docker run + npx gsic21 + /device QR demo)",
  readme.includes("Deploy with Vercel") &&
    readme.includes("docker run") &&
    readme.includes("npx gsic21") &&
    readme.includes("/device")
);
assertSync(
  "README.md documents exact counts (22 specs, 10 federated chips, 27 genome entries, 18 labs, 20/20 GCONF-3.0)",
  readme.includes("22") &&
    readme.includes("10 seeded verified cloud chips") &&
    readme.includes("27 built-in genome entries") &&
    readme.includes("18 self-certifying labs") &&
    readme.includes("20/20")
);
assertSync(
  "README.md documents dual licensing (Apache-2.0 and CERN-OHL-S)",
  readme.includes("Apache-2.0") && readme.includes("CERN-OHL-S")
);

// 4b. Manifest version alignment & real path existence (prevents doc/version drift)
const rootPkg = JSON.parse(readFileSync(join(REPO_ROOT, "package.json"), "utf8")) as { version: string };
const corePkg = JSON.parse(readFileSync(join(REPO_ROOT, "packages/core/package.json"), "utf8")) as { version: string };
const cliPkg = JSON.parse(readFileSync(join(REPO_ROOT, "packages/cli/package.json"), "utf8")) as { version: string };
const engineCargo = readFileSync(join(REPO_ROOT, "crates/gsic-engine/Cargo.toml"), "utf8");
const nodeCargo = readFileSync(join(REPO_ROOT, "services/cloud-node/Cargo.toml"), "utf8");
const helmChart = readFileSync(join(REPO_ROOT, "deploy/helm/gsic-cloud-chip/Chart.yaml"), "utf8");
const sdksReadme = readFileSync(join(REPO_ROOT, "sdks/README.md"), "utf8");
const firmwareReadme = readFileSync(join(REPO_ROOT, "firmware/README.md"), "utf8");

assertSync(
  "All manifests align on v3.0.0 (package.json, core, cli, Cargo.toml, Helm Chart)",
  rootPkg.version === "3.0.0" &&
    corePkg.version === "3.0.0" &&
    cliPkg.version === "3.0.0" &&
    engineCargo.includes('version = "3.0.0"') &&
    nodeCargo.includes('version = "3.0.0"') &&
    helmChart.includes("appVersion: \"3.0.0\""),
  `root=${rootPkg.version}, core=${corePkg.version}, cli=${cliPkg.version}`
);

const documentedPaths = [
  "firmware/esp32-gsic-gateway",
  "firmware/raspberry-pi",
  "deploy/helm/gsic-cloud-chip",
  "sdks/python",
  "sdks/c",
  "sdks/rust",
  "sdks/toolchain",
  "scripts/test-aisc64.ts",
  "scripts/test-turbo.ts",
  "scripts/test-hyper-fabric.ts",
  "scripts/test-device-bridge.ts",
  "scripts/test-industrial-scale.ts",
  "scripts/test-iter27-silicon-dx.ts",
  "scripts/test-iter28-global-launch.ts",
];
const missingDocPaths = documentedPaths.filter((p) => !existsSync(join(REPO_ROOT, p)));
assertSync(
  "Every firmware, SDK, Helm chart, and test script path in README.md exists on disk",
  missingDocPaths.length === 0 &&
    readme.includes("firmware/esp32-gsic-gateway/") &&
    readme.includes("firmware/raspberry-pi/") &&
    !readme.includes("firmware/arduino-esp32/") &&
    !readme.includes("firmware/stm32-hal/") &&
    !readme.includes("firmware/linux-kmod/"),
  missingDocPaths.length > 0 ? `missing: ${missingDocPaths.join(", ")}` : "stale firmware path in README.md"
);

assertSync(
  "sdks/README.md and firmware/README.md use v3.0 headers (no stale Iteration XX headers)",
  !sdksReadme.includes("Iteration 19") && !firmwareReadme.includes("Iteration 6")
);

const rootVercel = JSON.parse(readFileSync(join(REPO_ROOT, "vercel.json"), "utf8")) as { regions?: string[] };
const studioVercel = JSON.parse(readFileSync(join(REPO_ROOT, "apps/studio/vercel.json"), "utf8")) as { regions?: string[] };
assertSync(
  "vercel.json and apps/studio/vercel.json are Vercel Hobby-plan compatible (no multi-region restriction)",
  (!Array.isArray(rootVercel.regions) || rootVercel.regions.length <= 1) &&
    (!Array.isArray(studioVercel.regions) || studioVercel.regions.length <= 1)
);

// 5. PAPER-GSIC21.md & GLOBAL-LAUNCH-KIT.md synchronization
assertSync(
  "docs/PAPER-GSIC21.md matches live counts and reproducible benchmarks (Sv39, tt_um_gsic21, [57, 64, 89, 100], 22 specs)",
  paper.includes("SPECS.length === 22") &&
    paper.includes("tt_um_gsic21") &&
    paper.includes("[57, 64, 89, 100]") &&
    paper.includes("10 verified cloud chips") &&
    paper.includes("18 self-certifying labs")
);
assertSync(
  "docs/GLOBAL-LAUNCH-KIT.md lists all 10 seeded OCI Federated Cloud Chips by slug",
  fedReg.listings.every((chip) => launchKit.includes(chip.slug))
);

// 6. docs/LAUNCH-POSTS.md 4 required launch posts
assertSync(
  "docs/LAUNCH-POSTS.md contains (1) Show HN, (2) Reddit r/RISCV + r/LocalLLaMA + r/hardware, (3) LinkedIn, (4) 90-Second Demo Script",
  launchPosts.includes("Show HN:") &&
    launchPosts.includes("r/RISCV") &&
    launchPosts.includes("r/LocalLLaMA") &&
    launchPosts.includes("LinkedIn") &&
    launchPosts.includes("90-Second Live Demo Video Script")
);

// 7. academy-pack/classroom-manifest.json exact lab & hash parity with live COURSES
assertSync(
  "academy-pack/classroom-manifest.json matches 3 courses and 18 labs",
  classroomManifest.totalCourses === COURSES.length &&
    classroomManifest.totalLabs === totalLabsInCode &&
    classroomManifest.courses.length === COURSES.length
);

let allLabHashesMatch = true;
for (let ci = 0; ci < COURSES.length; ci++) {
  const codeCourse = COURSES[ci];
  const manifestCourse = classroomManifest.courses[ci];
  if (!manifestCourse || manifestCourse.id !== codeCourse.id) {
    allLabHashesMatch = false;
    break;
  }
  for (let li = 0; li < codeCourse.lessons.length; li++) {
    const codeLab = codeCourse.lessons[li].lab;
    const manifestLab = manifestCourse.labs[li];
    const graded = gradeLab(codeLab, codeLab.solution);
    if (!manifestLab || manifestLab.id !== codeLab.id || manifestLab.labHash !== graded.labHash) {
      allLabHashesMatch = false;
      break;
    }
  }
}
assertSync(
  "academy-pack/classroom-manifest.json lab IDs and SHA-256 labHashes match live gradeLab() output 18/18",
  allLabHashesMatch
);

console.log(`----------------------------------------------------------------------------`);
console.log(`Docs-Sync Result: ${passed} checks passed, ${contradictions} contradictions`);

if (contradictions > 0) {
  process.exit(1);
}
