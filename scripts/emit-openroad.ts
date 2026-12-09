#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 · emit-openroad — OpenROAD / LibreLane / Tiny Tapeout Sky130 CLI
 * ============================================================================
 *  Usage:
 *    bun scripts/emit-openroad.ts [--out download/openroad/tt_um_gsic21] [--clock-ns 20] [--json]
 * ============================================================================
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { emitOpenRoadBundle, EDUCATIONAL_FLOORPLAN_LABEL } from "../src/lib/gsic/openroad";

const args = process.argv.slice(2);
let outDir = "download/openroad/tt_um_gsic21";
let clockPeriodNs = 20.0;
let jsonMode = false;

for (let i = 0; i < args.length; i++) {
  if (args[i] === "--out" && args[i + 1]) {
    outDir = args[++i];
  } else if (args[i] === "--clock-ns" && args[i + 1]) {
    clockPeriodNs = Number(args[++i]) || 20.0;
  } else if (args[i] === "--json") {
    jsonMode = true;
  }
}

const bundle = emitOpenRoadBundle(undefined, { clockPeriodNs });
const absOut = resolve(process.cwd(), outDir);
mkdirSync(absOut, { recursive: true });

for (const [filename, content] of Object.entries(bundle.files)) {
  writeFileSync(join(absOut, filename), content, "utf8");
}

if (jsonMode) {
  console.log(
    JSON.stringify(
      {
        ok: true,
        browserPreviewLabel: EDUCATIONAL_FLOORPLAN_LABEL,
        designName: bundle.designName,
        pdk: bundle.pdk,
        stdCellLibrary: bundle.stdCellLibrary,
        clockPeriodNs: bundle.clockPeriodNs,
        coreUtilization: bundle.coreUtilization,
        outDir: absOut,
        files: Object.keys(bundle.files),
      },
      null,
      2,
    ),
  );
} else {
  console.log(`GSIC-21 OpenROAD / Tiny Tapeout Sky130 Bundle emitted -> ${absOut}`);
  console.log(`  Design         : ${bundle.designName}`);
  console.log(`  PDK / StdCells : ${bundle.pdk} / ${bundle.stdCellLibrary}`);
  console.log(`  Clock Period   : ${bundle.clockPeriodNs} ns (${(1000 / bundle.clockPeriodNs).toFixed(1)} MHz)`);
  console.log(`  Browser Label  : ${EDUCATIONAL_FLOORPLAN_LABEL}`);
  for (const f of Object.keys(bundle.files)) {
    console.log(`  + ${f}`);
  }
}
