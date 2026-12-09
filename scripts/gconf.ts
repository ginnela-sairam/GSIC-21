#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 · Standalone Conformance Suite Runner (`bun scripts/gconf.ts`)
 * ============================================================================
 */

import { runStandaloneGconfSuite } from "../src/lib/gsic/gconf";

const jsonMode = process.argv.includes("--json");
const report = runStandaloneGconfSuite(process.cwd());

if (jsonMode) {
  console.log(JSON.stringify(report, null, 2));
  process.exit(report.ok ? 0 : 1);
}

console.log(`=== GSIC-21 Standalone Conformance Suite (${report.suite} v${report.version}) ===`);
console.log(`Vector Digest    : ${report.vectorFileHash}`);
console.log(`Certificate Hash : ${report.certificateHash}`);
console.log("");

for (const t of report.targets) {
  const icon = t.ok ? "✓" : "✗";
  console.log(`  ${icon} [${t.target.padEnd(18)}] ${t.passed}/${t.total} passed`);
  for (const d of t.details) {
    console.log(`      · ${d}`);
  }
}

console.log("");
console.log(`Badge : ${report.badge}`);
console.log(`Total : ${report.totalChecksPassed}/${report.totalChecks} checks passed`);

if (!report.ok) {
  process.exit(1);
}
