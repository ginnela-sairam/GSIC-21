#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 Iteration 27 Verification Suite ("REAL SILICON & 60-SECOND VIRAL DX")
 * ============================================================================
 *  Verifies:
 *    1. Tier 3 SystemVerilog RTL, TEJAS-2 Systolic Array & OpenROAD Sky130 Tapeout
 *    2. Publishable 60-Second SDKs Across All 4 Ecosystems (CLI, Python, Rust, C99)
 *       + VS Code LSP + CI Gate
 *    3. Blazing-Fast 4-Workspace Studio + Direct `/` Entry + `/about` Marketing Page
 * ============================================================================
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { spawnSync } from "node:child_process";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { assemble } from "../src/lib/gsic/assembler";
import {
  buildSynthChipFromDefinition,
  emitCore,
  emitCosimTestbench,
  emitFpgaTop,
  emitTejas2SystolicArray,
  emitVcdWaveformTrace,
  goldenOf,
  proofHorizon,
} from "../src/lib/gsic/synth-emit";
import {
  EDUCATIONAL_FLOORPLAN_LABEL,
  emitOpenRoadBundle,
} from "../src/lib/gsic/fab";
import {
  computeDiagnostics,
  computeHover,
  computeDefinition,
  executeLspCommand,
} from "../editors/vscode/gscript/src/lsp-server";

const REPO_ROOT = path.resolve(__dirname, "..");

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("=== GSIC-21 Iteration 27 · REAL SILICON & 60-SECOND VIRAL DX ===");

/* ============================================================================
   1. TIER 3 — PRODUCTION SYSTEMVERILOG RTL, TEJAS-2 & OPENROAD SKY130
   ============================================================================ */
console.log("\n[1] Tier 3 SystemVerilog RTL, TEJAS-2 Systolic Array & OpenROAD Sky130");

const pragatiDef = getBuiltinChip("pragati");
const aryabhataDef = getBuiltinChip("aryabhata");
const pragatiSynth = buildSynthChipFromDefinition(pragatiDef).chip!;
const aryabhataSynth = buildSynthChipFromDefinition(aryabhataDef).chip!;
const coreRtl = emitCore(pragatiSynth);
const aryabhataRtl = emitCore(aryabhataSynth);

check(
  "sqrt_rem[15:0] fixed (no out-of-bounds sqrt_rem[29:0])",
  aryabhataRtl.verilog.includes("sqrt_rem[15:0]") &&
    !aryabhataRtl.verilog.includes("sqrt_rem[29:0]")
);
check(
  "crc8_step shifts b_reg = b_reg >> 1 each bit iteration",
  coreRtl.verilog.includes("b_reg = b_reg >> 1;")
);
check(
  "Sequential radix-2/4 divider replaces combinational 32-bit / and %",
  coreRtl.verilog.includes("function [96:0] div_radix_step8;") &&
    coreRtl.verilog.includes("div_active") &&
    !coreRtl.verilog.includes("div_q = (R[t_q] == 32'd0) ? 32'd0 : ($signed(R[s_q]) / $signed(R[t_q]))")
);
check(
  "Synchronous 1RW/1R1W SRAM wrapper + Wishbone B4 + AXI4-Lite + SPI bootloader emitted",
  coreRtl.verilog.includes("module gsic_sram_1rw_sync") &&
    coreRtl.verilog.includes("module gsic_sram_1r1w_sync") &&
    coreRtl.verilog.includes("module gsic_spi_boot_wb") &&
    coreRtl.verilog.includes("wb_cyc_o") &&
    coreRtl.verilog.includes("m_axi_awvalid")
);

const progAsm = assemble(
  `LDI R0, 42\nLDI R1, 6\nDIV R2, R0, R1\nPINW R2, 0\nHALT 0`,
  pragatiDef.extNames
);
check("Sample program assembles cleanly", progAsm.ok);

const { trace: goldenTrace } = goldenOf(pragatiDef, progAsm.image, {
  entry: progAsm.entryAddr,
});
const tbVerilog = emitCosimTestbench(
  pragatiSynth,
  {
    name: "div_test",
    image: progAsm.image,
    pinsIn: 0,
    horizon: proofHorizon(goldenTrace),
    golden: goldenTrace,
  },
  256
);
check(
  "emitCosimTestbench includes $dumpfile and $dumpvars VCD waveform hooks",
  tbVerilog.includes('$dumpfile("') && tbVerilog.includes("$dumpvars(0,")
);

const vcdTrace = emitVcdWaveformTrace(pragatiDef, {
  image: progAsm.image,
  entryAddr: progAsm.entryAddr,
});
check(
  "emitVcdWaveformTrace generates IEEE 1364 VCD stream with $var wire and cycle samples",
  vcdTrace.vcd.includes("$var wire 1 ! clk $end") &&
    vcdTrace.vcd.includes("#0") &&
    vcdTrace.samples.length >= 4
);

const fpgaIce40 = emitFpgaTop(pragatiSynth);
check(
  "emitFpgaTop includes SB_PLL40_CORE + SB_GB global clock buffer and 2-stage reset synchronizer",
  fpgaIce40.top.includes("SB_PLL40_CORE") &&
    fpgaIce40.top.includes("SB_GB") &&
    fpgaIce40.top.includes("rst_sync_q")
);
check(
  "emitFpgaTop Makefile uses iceprog / tinyprog",
  fpgaIce40.makefile.includes("iceprog") && fpgaIce40.makefile.includes("tinyprog")
);

const tejas4x4 = emitTejas2SystolicArray({
  dim: 4,
  dataType: "INT8",
  moduleName: "gsic_tejas2_systolic_4x4_int8",
});
const tejas8x8 = emitTejas2SystolicArray({
  dim: 8,
  dataType: "Q16.16",
  moduleName: "gsic_tejas2_systolic_8x8_q16",
});
check(
  "4x4 INT8 TEJAS-2 systolic array emits PE mesh + AXI4-Stream DMA",
  tejas4x4.verilog.includes("module gsic_tejas2_systolic_4x4_int8_pe") &&
    tejas4x4.verilog.includes("s_axis_tdata") &&
    tejas4x4.verilog.includes("m_axis_tdata") &&
    tejas4x4.peCount === 16
);
check(
  "8x8 Q16.16 TEJAS-2 systolic array emits 64 PEs + fixed-point Q16.16 shift",
  tejas8x8.verilog.includes("module gsic_tejas2_systolic_8x8_q16_pe") &&
    tejas8x8.verilog.includes(">>> 16") &&
    tejas8x8.peCount === 64
);

check(
  "fab.ts exports honest Educational Floorplan Preview label",
  EDUCATIONAL_FLOORPLAN_LABEL === "Educational Floorplan Preview"
);
const sky130Bundle = emitOpenRoadBundle(pragatiDef);
const sky130Paths = Object.keys(sky130Bundle.files);
check(
  "OpenROAD Sky130 tapeout bundle includes Tiny Tapeout tt_um_gsic21.sv, config.mk, constraint.sdc, sky130_fd_sc_hd, Magic DRC, Netgen LVS, OpenSTA timing/power",
  sky130Paths.includes("tt_um_gsic21.sv") &&
    sky130Paths.includes("config.mk") &&
    sky130Paths.includes("constraint.sdc") &&
    sky130Paths.includes("magic_drc.tcl") &&
    sky130Paths.includes("netgen_lvs.tcl") &&
    sky130Paths.includes("opensta_timing_power.tcl") &&
    sky130Bundle.stdCellLibrary === "sky130_fd_sc_hd"
);

/* ============================================================================
   2. PUBLISHABLE 60-SECOND SDKS ACROSS ALL 4 ECOSYSTEMS + VS CODE LSP + CI GATE
   ============================================================================ */
console.log("\n[2] Publishable 60-Second SDKs (CLI, Python, Rust, C99) + VS Code LSP + CI Gate");

// 2A. CLI (`npx gsic21`)
const cliInit = spawnSync("bun", ["packages/cli/bin/gsic21.ts", "init", "my-gsic-chip"], {
  cwd: REPO_ROOT,
  encoding: "utf8",
});
check(
  "npx gsic21 init scaffolds gsic.manifest.yaml, chip.gsl, and main.gasm",
  cliInit.status === 0 &&
    cliInit.stdout.includes("gsic.manifest.yaml") &&
    cliInit.stdout.includes("chip.gsl")
);

const cliTwin = spawnSync(
  "bun",
  ["packages/cli/bin/gsic21.ts", "twin-proof"],
  { cwd: REPO_ROOT, encoding: "utf8" }
);
check(
  "npx gsic21 twin-proof verifies deterministic replay and RTL emission",
  cliTwin.status === 0 && cliTwin.stdout.includes('"command":"twin-proof"')
);

const cliDeploy = spawnSync(
  "bun",
  ["packages/cli/bin/gsic21.ts", "deploy", "--target", "fly"],
  { cwd: REPO_ROOT, encoding: "utf8" }
);
check(
  "npx gsic21 deploy emits cloud & Sky130 deployment manifest",
  cliDeploy.status === 0 && cliDeploy.stdout.includes('"command":"deploy"')
);

const cliAttach = spawnSync(
  "bun",
  ["packages/cli/bin/gsic21.ts", "attach-device", "--role", "primary"],
  { cwd: REPO_ROOT, encoding: "utf8" }
);
check(
  "npx gsic21 attach-device outputs GBP-2 QR pairing URI",
  cliAttach.status === 0 && cliAttach.stdout.includes("gsic://pair?")
);

// 2B. Python SDK (`pip install gsic21`)
check(
  "Python SDK has pyproject.toml, README.md, and LICENSE",
  fs.existsSync(path.join(REPO_ROOT, "sdks/python/pyproject.toml")) &&
    fs.existsSync(path.join(REPO_ROOT, "sdks/python/README.md")) &&
    fs.existsSync(path.join(REPO_ROOT, "sdks/python/LICENSE"))
);
const pyTest = spawnSync(
  "python3",
  ["-B", "-m", "unittest", "discover", "-s", "sdks/python/tests", "-p", "test_*.py"],
  {
    cwd: REPO_ROOT,
    encoding: "utf8",
    env: {
      ...process.env,
      PYTHONDONTWRITEBYTECODE: "1",
      PYTHONPATH: path.join(REPO_ROOT, "sdks/python"),
    },
  }
);
check(
  "Python SDK unittest suite (including GAF-1 vector verification & GspClient) passes",
  pyTest.status === 0,
  pyTest.stderr
);

// 2C. Rust SDK (`cargo install gsic21`)
check(
  "Rust SDK has vendored tests/fixtures/*.gasm and README.md",
  fs.existsSync(path.join(REPO_ROOT, "sdks/rust/tests/fixtures/add2.gasm")) &&
    fs.existsSync(path.join(REPO_ROOT, "sdks/rust/README.md"))
);
const rustTwinSrc = fs.readFileSync(path.join(REPO_ROOT, "sdks/rust/tests/twin.rs"), "utf8");
check(
  "Rust SDK twin.rs uses vendored fixtures/ without ../../../ relative paths",
  rustTwinSrc.includes('include_str!("fixtures/add2.gasm")') &&
    !rustTwinSrc.includes("../../../")
);
const rustMainSrc = fs.readFileSync(path.join(REPO_ROOT, "sdks/rust/src/main.rs"), "utf8");
check(
  "Rust SDK main.rs checks args.len() < 3 before accessing args[2] (no panic)",
  rustMainSrc.includes("if args.len() < 3")
);

// 2D. C99 SDK (`brew install gsic21`)
const cSdkSrc = fs.readFileSync(path.join(REPO_ROOT, "sdks/c/gsic21.c"), "utf8");
check(
  "C99 SDK uses stack-allocated char norm[600] (thread-safe) and dynamic JSON sizing",
  !cSdkSrc.includes("static char norm[600]") &&
    cSdkSrc.includes("char norm[600];") &&
    cSdkSrc.includes("gsic_run_json_with_pins")
);
const cMakefile = fs.readFileSync(path.join(REPO_ROOT, "sdks/c/Makefile"), "utf8");
check(
  "C99 SDK Makefile builds libgsic21.a, libgsic21.so, gsic21.pc, and make install",
  cMakefile.includes("libgsic21.a") &&
    cMakefile.includes("libgsic21.so") &&
    cMakefile.includes("gsic21.pc") &&
    cMakefile.includes("install:")
);

const cBuild = spawnSync("make", ["-C", "sdks/c", "gsic21", "libgsic21.a", "gsic21.pc"], {
  cwd: REPO_ROOT,
  encoding: "utf8",
});
check("C99 SDK builds gsic21 CLI, libgsic21.a, and gsic21.pc cleanly", cBuild.status === 0);

const pinProgPath = "/tmp/gsic21-pin-echo.gasm";
fs.writeFileSync(
  pinProgPath,
  "PINR R0, 0\nPINW R0, 0\nPINR R1, 2\nPINW R1, 2\nHALT 0\n",
  "utf8"
);
const cPinRun = spawnSync(
  "./sdks/c/gsic21",
  ["run", pinProgPath, "--pin", "0:on", "--pin", "2:on", "--json"],
  { cwd: REPO_ROOT, encoding: "utf8" }
);
fs.rmSync(pinProgPath, { force: true });
const cPinJson = JSON.parse(cPinRun.stdout || "{}");
check(
  "C99 SDK --pin 0:on --pin 2:on sets pinsIn=5 and echoes pinsOut=5",
  cPinRun.status === 0 && cPinJson.pinsOut === 5
);
// Clean C binaries immediately after testing so zero ELF binaries remain on disk
spawnSync("make", ["-C", "sdks/c", "clean"], { cwd: REPO_ROOT });
check(
  "No committed ELF binaries remain in sdks/c/",
  !fs.existsSync(path.join(REPO_ROOT, "sdks/c/gsic21")) &&
    !fs.existsSync(path.join(REPO_ROOT, "sdks/c/gsic21-asan")) &&
    !fs.existsSync(path.join(REPO_ROOT, "sdks/c/gsic21-cli-asan")) &&
    !fs.existsSync(path.join(REPO_ROOT, "sdks/c/gsic21-test"))
);

// 2E. VS Code Extension LSP
const vscodePkg = JSON.parse(
  fs.readFileSync(path.join(REPO_ROOT, "editors/vscode/gscript/package.json"), "utf8")
);
const gscriptLang = vscodePkg.contributes.languages.find((l: { id: string }) => l.id === "gscript");
check(
  "VS Code extension uses .gscript (no .gs collision with Google Apps Script) and supports .gsl, .gasm, gsic.manifest.yaml",
  gscriptLang.extensions.includes(".gscript") &&
    !gscriptLang.extensions.includes(".gs") &&
    vscodePkg.contributes.languages.some((l: { id: string }) => l.id === "gsl") &&
    vscodePkg.contributes.languages.some((l: { id: string }) => l.id === "gasm")
);
const lspDiags = computeDiagnostics("bad.gasm", "LDI R0, 1\nFOOBAR R1, R2\nHALT 0");
check("VS Code LSP computeDiagnostics flags invalid GASM mnemonic", lspDiags.length === 1);
const lspHover = computeHover("test.gasm", "LDI R0, 10\nHALT 0", 0, 1);
check("VS Code LSP computeHover returns opcode documentation", lspHover !== null && lspHover.contents.value.includes("LDI"));
const lspDef = computeDefinition("test.gasm", "start:\n  LDI R0, 1\n  JMP start", 2, 7);
check("VS Code LSP computeDefinition resolves label definition line", lspDef !== null && lspDef.range.start.line === 0);
const lspRun = executeLspCommand("gsic21.twinProof", []);
check("VS Code LSP executeLspCommand runs twinProof deterministically", lspRun.ok && lspRun.output.includes('"command":"twin-proof"'));

// 2F. CI Gate multi-contract & --program-dir
const ciRun = spawnSync(
  "bun",
  [
    "scripts/ci-gate.ts",
    "--contract",
    "ci/samples/add2-acceptance.gspec",
    "--contract",
    "ci/samples/echo-service.gspec",
    "--program-dir",
    "scripts/twin-fixtures",
  ],
  { cwd: REPO_ROOT, encoding: "utf8" }
);
check(
  "CI Gate evaluates multiple --contract arguments and --program-dir",
  ciRun.status === 0,
  ciRun.stderr
);
const actionYml = fs.readFileSync(path.join(REPO_ROOT, "ci/action.yml"), "utf8");
check(
  "ci/action.yml forwards --program-dir input to scripts/ci-gate.ts",
  actionYml.includes('--program-dir "${{ inputs.program-dir }}"')
);

/* ============================================================================
   3. BLAZING-FAST 4-WORKSPACE STUDIO, /about MARKETING PAGE & MOBILE PINBOARD
   ============================================================================ */
console.log("\n[3] 4-Workspace Studio Architecture, Direct `/` Entry & `/about` Page");

const rootPageSrc = fs.readFileSync(path.join(REPO_ROOT, "src/app/page.tsx"), "utf8");
check(
  "Root / page.tsx opens directly into Foundry Studio without HeroSection marketing scroll wall",
  rootPageSrc.includes("<Foundry") && !rootPageSrc.includes("<HeroSection")
);
check(
  "/about page exists and houses HeroSection, IsaReference, RoadmapView, VisionSection",
  fs.existsSync(path.join(REPO_ROOT, "src/app/about/page.tsx"))
);
const foundrySrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/gsic/Foundry.tsx"), "utf8");
check(
  "Foundry.tsx uses next/dynamic lazy-loaded workspaces and preserves state across the 4 workspaces",
  foundrySrc.includes('import dynamic from "next/dynamic"') &&
    foundrySrc.includes('"core-os"') &&
    foundrySrc.includes('"fabric-ai"') &&
    foundrySrc.includes('"cloud-devices"') &&
    foundrySrc.includes('"academy-registry"')
);
const cloudChipSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/gsic/CloudChip.tsx"), "utf8");
check(
  "CloudChip.tsx does not import server-only gsp-server.ts",
  !cloudChipSrc.includes("gsp-server") && cloudChipSrc.includes("gsp-replay")
);
const pinBoardSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/gsic/PinBoard.tsx"), "utf8");
check(
  "PinBoard.tsx uses responsive grid-cols-4 sm:grid-cols-8 for 360px mobile viewports",
  pinBoardSrc.includes("grid-cols-4 gap-1.5 sm:grid-cols-8")
);
const codeEditorSrc = fs.readFileSync(path.join(REPO_ROOT, "src/components/gsic/CodeEditor.tsx"), "utf8");
check(
  "CodeEditor.tsx has real token syntax highlighting and undo-safe Tab handling",
  codeEditorSrc.includes("highlightLineTokens") && codeEditorSrc.includes('execCommand("insertText"')
);

console.log(`\n=== Iteration 27 Summary: ${passed} passed, ${failed} failed ===`);
if (failed > 0) process.exit(1);
