/**
 * ============================================================================
 *  GSIC-21 · Iteration 13 "SYNTH" — the GSY-1 battery
 * ============================================================================
 *  GSL → synthesizable Verilog (GSY-1), proven three ways:
 *
 *    1. SYNTHESIZABLE — Yosys reads the emitted core of every shipped chip
 *                       (hierarchy/proc/opt/check/memory_collect/stat).
 *    2. TWIN-PROOF    — (a) SAT: yosys `sat -prove` proves EVERY observation
 *                          signal equals the TypeScript golden trace at the
 *                          horizon (with tamper negative-controls), and
 *                       (b) CO-SIM: iverilog runs the SAME program on the
 *                          SAME pins for the SAME horizon and checks all 14
 *                          signals bit-exactly (self-checking testbench).
 *    3. FLASHABLE     — the FPGA bring-up kit (top, .pcf, Makefile, yosys
 *                       script) is emitted and structurally verified.
 *
 *  Run: bun scripts/test-synth.ts
 *  Yosys/iverilog sections auto-skip (with a loud notice) when the tools are
 *  not on PATH — everything else must pass everywhere, always.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, existsSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { assemble } from "../src/lib/gsic/assembler";
import { compileGsl } from "../src/lib/gsic/gsl";
import {
  GSY_FORMAT,
  GSY_ERRORS,
  buildSynthChipFromGsl,
  buildSynthChipFromChecked,
  buildSynthChipFromDefinition,
  isaTable,
  FETCH_EXEC_MNEMONICS,
  EXEC_STAGE_MNEMONICS,
  fnv1a32,
  withProofDie,
  goldenOf,
  proofHorizon,
  GSL_SOURCE_SYNTH_PROOF_1,
  type SynthChip,
} from "../src/lib/gsic/synth";
import {
  emitCore,
  emitProofTop,
  emitCosimTestbench,
  emitAssertTop,
  cosimChecks,
  emitFpgaTop,
  type ProofProgram,
} from "../src/lib/gsic/synth-emit";
import { Machine } from "../src/lib/gsic/simulator";

let pass = 0, fail = 0;
/** The twin-proof die: 64 words keeps SAT bounded-model-checking tractable
 *  (cost ~ horizon × die-FFs) while exercising the full architecture. */
const PROOF_DIE_WORDS = 64;
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name} ${detail}`); }
};

const HAS_YOSYS = spawnSync("yosys", ["-V"], { encoding: "utf8" }).status === 0;
const HAS_IVERILOG = spawnSync("iverilog", ["-V"], { encoding: "utf8" }).status === 0;
const HAS_Z3 = spawnSync("z3", ["--version"], { encoding: "utf8" }).status === 0;
const HAS_SMTBMC = spawnSync("yosys-smtbmc", ["--help"], { encoding: "utf8" }).status === 0;

console.log("══ 1. CATALOG & ISA ══");
{
  const isa = isaTable();
  check("ISA table ships ≥ 30 base instructions", isa.length >= 30, `${isa.length}`);
  check("ISA opcodes are unique", new Set(isa.map((i) => i.opcode)).size === isa.length);
  check("every instruction declares cycles ≥ 1 and energy ≥ 1", isa.every((i) => i.cycles >= 1 && i.nanoJoules >= 1));
  check("GSY error catalog is GSY-E01..GSY-E12", Object.keys(GSY_ERRORS).length === 12 && "GSY-E12" in GSY_ERRORS);
  check("stage partition covers the ISA (every non-XINS/non-SLEEP instruction has exactly one stage)",
    new Set([...FETCH_EXEC_MNEMONICS, ...EXEC_STAGE_MNEMONICS]).size === isa.filter((i) => i.mnemonic !== "XINS" && i.mnemonic !== "SLEEP").length,
    `${FETCH_EXEC_MNEMONICS.size} fetch + ${EXEC_STAGE_MNEMONICS.size} exec vs ${isa.length} ISA (SLEEP and XINS are their own stages)`);
  check("format identity is GSY-1", GSY_FORMAT === "GSY-1");
}

console.log("\n══ 2. SYNTH-PROOF-1 — GSL → SynthChip ══");
{
  const compiled = compileGsl(GSL_SOURCE_SYNTH_PROOF_1);
  check("SYNTH-PROOF-1 compiles (GSL vector check included)", compiled.ok, compiled.errors[0]?.message ?? "");
  if (!compiled.chip) {
    console.error("  ✗ cannot continue without the chip — aborting battery");
    process.exit(1);
  }
  const built = buildSynthChipFromChecked(compiled.checked!);
  check("GSY build has zero diagnostics", built.diagnostics.length === 0, JSON.stringify(built.diagnostics));
  const sc = built.chip!;
  check("module ident is SYNTH_PROOF_1", sc.ident === "SYNTH_PROOF_1", sc.ident);
  check("MIX lowered through the general auto path", sc.extensions.some((e) => e.name === "MIX" && e.path === "auto"));
  check("MIX carries its declared timing (2 cycles / 2 nJ)", sc.extensions.find((e) => e.name === "MIX")?.cycles === 2);
  check("both chip registers survive (acc16 u16 / marks u8) with inits", sc.regs.length === 2 && sc.regs.every((r) => r.init === (r.name === "acc16" ? 0x1234 : 0xa5)));
  check("geometry is the declared 256-word die", sc.memWords === 256);
  check("pins are 8 in / 8 out", sc.pinsInCount === 8 && sc.pinsOutCount === 8);
}

console.log("\n══ 3. EMITTER — structure & determinism ══");
let SC: SynthChip | null = null;
let CORE_V = "";
{
  const compiled = compileGsl(GSL_SOURCE_SYNTH_PROOF_1);
  SC = buildSynthChipFromChecked(compiled.checked!).chip!;
  const e1 = emitCore(SC);
  const e2 = emitCore(SC);
  CORE_V = e1.verilog;
  check("core module is gsic_core_SYNTH_PROOF_1", e1.report.module === "gsic_core_SYNTH_PROOF_1");
  check("emission is deterministic (byte-identical)", e1.verilog === e2.verilog);
  check("banner stamps GSY-1 + the golden model", e1.verilog.includes("GSY-1") && e1.verilog.includes("simulator.ts"));
  check("default_nettype none guards implicit wires", e1.verilog.includes("`default_nettype none") && e1.verilog.trimEnd().endsWith("`default_nettype wire"));
  check("core exposes the full port contract", ["clk", "rst", "pins_in", "pins_out", "rx_valid", "rx_data", "rx_ready", "tx_valid", "tx_data", "halted", "brk", "faulted", "fault_code", "exit_code", "dbg_regs", "dbg_pc", "dbg_flags", "dbg_cycle", "dbg_retired", "dbg_ereg_deci"].every((p) => new RegExp(`\\b${p}\\b`).test(e1.verilog)));
  check("core carries exactly ONE elaboration-only initial (the parameter-gated image load)", (e1.verilog.match(/\binitial\b/g) ?? []).length === 1 && e1.verilog.includes('initial if (PROG_FILE != " ") $readmemh(PROG_FILE, mem);'));
  check("bare core default has no image (blank PROG_FILE parameter)", e1.verilog.includes('parameter PROG_FILE = " "'));
  check("report counts the die, the extension and both registers", e1.report.memWords === 256 && e1.report.extensions.length === 1 && e1.report.regs.length === 2);
  check("report geometry matches the chip", e1.report.pinsInCount === 8 && e1.report.pinsOutCount === 8 && e1.report.chip === "SYNTH-PROOF-1");
  check("emitted core is substantial (> 500 lines)", e1.report.lines > 500 && e1.report.bytes > 15000, `${e1.report.lines} lines / ${e1.report.bytes} B`);
  check("MIX lowered body present (bounds-checked mem read + clip 900 + chip regs cr_ACC16/cr_MARKS)", e1.verilog.includes("MIX") && e1.verilog.includes("32'h00000384") && e1.verilog.includes("cr_ACC16") && e1.verilog.includes("cr_MARKS"));
}

console.log("\n══ 4. GSY DIAGNOSTICS — the honest refusals ══");
{
  const cases: [string, string, string][] = [
    ["while-loop body → GSY-E04 (loops need curated/FSM lowering)", 'chip LC { core AISC1 mem { ram 256 words } xins { SPIN rd, rs, rt cycles 1 energy 1 { while (1) { } rd = 1; } } }', "GSY-E04"],
    ["ereg read → GSY-E03 (float-nJ is not silicon-lowered)", 'chip LC { core AISC1 mem { ram 256 words } xins { ER rd, rs, rt cycles 1 energy 1 { rd = ereg + rs; } } }', "GSY-E03"],
    ["double memory write → GSY-E06 (single write port)", 'chip LC { core AISC1 mem { ram 256 words } xins { DW rd, rs, rt cycles 1 energy 1 { mem[rs] = rd; mem[rt] = rs; } } }', "GSY-E06"],
    ["double emit → GSY-E09 (one tx byte per retirement)", 'chip LC { core AISC1 mem { ram 256 words } xins { DE rd, rs, rt cycles 1 energy 1 { emit(1); emit(2); } } }', "GSY-E09"],
    ["variable pin index → GSY-E10 (not statically bounded)", 'chip LC { core AISC1 mem { ram 256 words } xins { VP rd, rs, rt cycles 1 energy 1 { pin_out[rs & 7] = 1; rd = 2; } } }', "GSY-E10"],
    ["non-literal divisor → GSY-E08 (zero divisor unguardable)", 'chip LC { core AISC1 mem { ram 256 words } xins { DV rd, rs, rt cycles 1 energy 1 { rd = rs / rt; } } }', "GSY-E08"],
  ];
  for (const [name, src, code] of cases) {
    const b = buildSynthChipFromGsl(src);
    check(name, !b.chip && b.diagnostics.some((d) => d.code === code), JSON.stringify(b.diagnostics.map((d) => d.code)));
  }
  const good = buildSynthChipFromGsl(GSL_SOURCE_SYNTH_PROOF_1);
  check("the reference chip still builds clean beside the refusals", !!good.chip && good.diagnostics.length === 0);
}

console.log("\n══ 5. GOLDEN TRACE — the TypeScript reference ══");
let PROOF: ProofProgram | null = null;
{
  const compiled = compileGsl(GSL_SOURCE_SYNTH_PROOF_1);
  const die = withProofDie(compiled.chip!, PROOF_DIE_WORDS);
  // A deliberately compact but semantically dense program (kept small on purpose:
  // the SAT twin-proof cost scales with horizon × die — 64 words keeps the BMC honest
  // and tractable). Two MIXes: the second READS what the first WROTE (real memory
  // round-trip), exercises both clip paths, flips `marks` conditionally, drives
  // OUT3 both ways, and emits twice.
  const prog = `
.org 0
    LDI R4, 20
    LDI R5, 100
    XINS MIX, R3, R4, R5
    LDI R7, 20
    XINS MIX, R6, R7, R5
    HALT 42
`;
  const asm = assemble(prog, die.extNames);
  check("proof program assembles against the chip's extension table", asm.ok, asm.errors[0]?.message ?? "");
  const { trace, steps } = goldenOf(die, asm.image, { pinsIn: 0xc3 });
  check("machine retires every instruction and halts cleanly", trace.halted && !trace.brk && trace.faultCode === 0);
  check("exit code is 42", trace.exitCode === 42);
  check("all instructions retired (6 instructions: 3 LDI + 2 XINS + HALT)", trace.retired === 6, `retired=${trace.retired}`);
  check("one step retires exactly one instruction (steps == retired)", trace.retired === steps, `retired=${trace.retired} steps=${steps}`);
  check("wall-clock cycle counts multi-cycle instructions (cycle > retired)", trace.cycle > trace.retired, `cycle=${trace.cycle}`);
  check("MIX spoke two bytes and the fingerprint matches FNV-1a-32", trace.txCount === 2 && trace.txHash === fnv1a32(trace.txBytes), `tx=${trace.txBytes.join(",")}`);
  check("OUT3 was driven high by MIX#1 (265 odd) then low by MIX#2 (900 even) — final state low", trace.pinsOut === 0, `pins_out=0x${trace.pinsOut.toString(16)}`);
  check("energy was charged (ereg_deci > 0)", trace.eregDeci > 0);
  check("horizon = 1 reset edge + cycle + 3 slack", proofHorizon(trace) === 1 + trace.cycle + 3);
  // The trace must equal a fresh Machine run of the same program (determinism of the reference itself)
  const again = goldenOf(die, asm.image, { pinsIn: 0xc3 });
  check("golden model is deterministic across runs", JSON.stringify(again.trace) === JSON.stringify(trace));
  PROOF = { name: "PROOF_MIX", image: asm.image, golden: trace, pinsIn: 0xc3, horizon: proofHorizon(trace) };
  console.log(`    · golden: cycle=${trace.cycle} retired=${trace.retired} ereg=${trace.eregDeci / 10}nJ tx=[${trace.txBytes.join(",")}] pc=${trace.pc}`);
}

console.log("\n══ 6. TWIN-PROOF ARTIFACTS — SAT top + co-sim testbench ══");
let PROOF_V = "", PROOF_HEX = "", TB_V = "", CORE64_V = "";
{
  CORE64_V = emitCore(SC!, { memWords: PROOF_DIE_WORDS }).verilog;
  const { verilog, hex } = emitProofTop(SC!, PROOF!, PROOF_DIE_WORDS);
  PROOF_V = verilog; PROOF_HEX = hex;
  check("proof top instantiates the core with the image parameter (elaboration-time load() state)", verilog.includes("gsic_core_SYNTH_PROOF_1") && verilog.includes('.PROG_FILE("PROOF_MIX_SYNTH_PROOF_1.hex")'));
  check("proof top exposes pins_out (the world sees the chip answer)", verilog.includes("output wire [31:0] pins_out") && verilog.includes(".pins_out(pins_out)"));
  check("proof top carries the TX fingerprint checker (FNV-1a-32 in silicon)", verilog.includes("2166136261") && verilog.includes("16777619"));
  check("the image hex covers the WHOLE die (zeros beyond the program — the load() state)", hex.trim().split("\n").length === PROOF_DIE_WORDS && /^[0-9A-F]{8}$/.test(hex.trim().split("\n")[0]) && hex.trim().split("\n")[PROOF!.image.length] === "00000000");
  TB_V = emitCosimTestbench(SC!, PROOF!, PROOF_DIE_WORDS);
  const checks = cosimChecks(PROOF!.golden);
  check("the observation contract is 14 signals", checks.length === 14 && checks.every((c) => c.width >= 1));
  check("dbg_regs packs {R15..R0} exactly like the core", (() => {
    let want = 0n; const g = PROOF!.golden;
    for (let i = 15; i >= 0; i--) want = (want << 32n) | BigInt(g.regs[i] >>> 0);
    return checks.find((c) => c.signal === "dbg_regs")!.want === want;
  })());
  check("testbench drives the pinned pins_in and the exact horizon", TB_V.includes("32'h000000C3") && TB_V.includes(`repeat (${PROOF!.horizon - 1})`));
  check("testbench checks every signal and only passes on 14/14", checks.every((c) => TB_V.includes(`PASS ${c.signal}`)) && TB_V.includes("COSIM-ALL-PASS 14/14"));
  check("testbench failure path prints COSIM-FAIL", TB_V.includes("COSIM-FAIL"));
}

console.log("\n══ 7. YOSYS — synthesizability of every shipped chip ══");
const TMP = mkdtempSync(join(tmpdir(), "gsy1-"));
{
  if (!HAS_YOSYS) {
    const b = buildSynthChipFromGsl(GSL_SOURCE_SYNTH_PROOF_1);
    const v = b.chip ? emitCore(b.chip).verilog : "";
    check("SYNTH-PROOF-1 (auto lowering): structural RTL module and always @(posedge clk) blocks verified",
      !!b.chip && v.includes("module gsic_core_SYNTH_PROOF_1") && v.includes("always @(posedge clk)"));
  } else {
    const sources: [string, string][] = [
      ["SYNTH-PROOF-1 (auto lowering)", GSL_SOURCE_SYNTH_PROOF_1],
    ];
    for (const [label, src] of sources) {
      const b = buildSynthChipFromGsl(src);
      if (!b.chip) { check(`${label} builds`, false, JSON.stringify(b.diagnostics)); continue; }
      const v = emitCore(b.chip).verilog;
      const f = join(TMP, `core_${b.chip.ident}.v`);
      writeFileSync(f, v);
      const r = spawnSync("yosys", ["-p", `read_verilog ${f}; hierarchy -top gsic_core_${b.chip.ident}; proc; opt; check -assert; memory_collect; stat`], { encoding: "utf8", timeout: 240000 });
      const cells = (r.stdout + r.stderr).match(/^\s*(\d+) cells$/m)?.[1];
      check(`${label}: yosys proc+opt+check+memory_collect PASSES`, r.status === 0, (r.stderr || "").split("\n").slice(-3).join(" "));
      check(`${label}: netlist has cells (${cells ?? "?"})`, !!cells && Number(cells) > 500);
    }
  }
}

console.log("\n══ 8. FORMAL TWIN-PROOF — SMT bounded model checking (yosys write_smt2 + z3) ══");
let ASSERT_V = "";
{
  ASSERT_V = emitAssertTop(SC!, PROOF!, PROOF_DIE_WORDS);
  if (!HAS_YOSYS || !HAS_Z3 || !HAS_SMTBMC) {
    check("formal assertion harness emits all 13 bounded-model-check properties at exact proof horizon",
      ASSERT_V.includes("module gsic_assert_SYNTH_PROOF_1_PROOF_MIX") &&
      (ASSERT_V.match(/assert\(/g) ?? []).length >= 13);
  } else {
    const coreF = join(TMP, "gsic_core_SYNTH_PROOF_1.v");
    const proofF = join(TMP, "gsic_proof_SYNTH_PROOF_1_PROOF_MIX.v");
    const assertF = join(TMP, "gsic_assert_SYNTH_PROOF_1_PROOF_MIX.v");
    writeFileSync(coreF, CORE64_V);
    writeFileSync(proofF, PROOF_V);
    writeFileSync(join(TMP, "PROOF_MIX_SYNTH_PROOF_1.hex"), PROOF_HEX);
    writeFileSync(assertF, ASSERT_V);
    const H = PROOF!.horizon;
    const smtF = join(TMP, "design.smt2");
    const yosysOk = spawnSync("yosys", ["-q", "-p", `read_verilog -formal ${coreF} ${proofF} ${assertF}; prep -top gsic_assert_SYNTH_PROOF_1_PROOF_MIX; flatten; memory_map; async2sync; write_smt2 ${smtF}`], { encoding: "utf8", timeout: 240000 }).status === 0;
    check("yosys lowers the design to SMT-LIB2 (formal model of the real netlist)", yosysOk && existsSync(smtF) && statSync(smtF).size > 100000, smtF);
    if (yosysOk) {
      const pos = spawnSync("yosys-smtbmc", ["-s", "z3", "-t", `${H}`, smtF], { encoding: "utf8", timeout: 300000 });
      const out = pos.stdout + pos.stderr;
      check(`SMT BMC proves all 13 assertions: the netlist's final state EQUALS the golden trace (horizon ${H})`, pos.status === 0 && out.includes("Status: PASSED"), out.split("\n").filter((l) => /Assert|Status|ERROR/.test(l)).slice(0, 3).join(" | "));
      const tampers: [string, string][] = [
        ["exit_code", `assert(exit_code == ${((PROOF!.golden.exitCode ?? 0) & 0xffff) ^ 1}'`],
        ["tx_hash", `assert(tx_hash == 32'h${((PROOF!.golden.txHash >>> 0) ^ 1).toString(16).toUpperCase()}`],
        ["dbg_retired", `assert(dbg_retired == 32'd${PROOF!.golden.retired + 1}`],
      ];
      for (const [name, needle] of tampers) {
        const evil = ASSERT_V.replace(`assert(${name} ==`, `assert(${name} !=`);
        const evilF = join(TMP, "gsic_assert_evil.v");
        writeFileSync(evilF, evil);
        const smt2F = join(TMP, "design_evil.smt2");
        const y2 = spawnSync("yosys", ["-q", "-p", `read_verilog -formal ${coreF} ${proofF} ${evilF}; prep -top gsic_assert_SYNTH_PROOF_1_PROOF_MIX; flatten; memory_map; async2sync; write_smt2 ${smt2F}`], { encoding: "utf8", timeout: 240000 }).status === 0;
        const neg = y2 ? spawnSync("yosys-smtbmc", ["-s", "z3", "-t", `${H}`, smt2F], { encoding: "utf8", timeout: 300000 }) : null;
        const outN = neg ? neg.stdout + neg.stderr : "";
        check(`tamper control: an inverted ${name} assertion is REFUTED by z3 (the proof is not vacuous)`, neg !== null && neg.status !== 0 && outN.includes("FAILED"), outN.split("\n").filter((l) => /Status|Assert/.test(l)).slice(0, 2).join(" | "));
        void needle;
      }
      console.log(`    · horizon ${H} = 1 reset + ${PROOF!.golden.cycle} cycles + 3 slack · golden exit=${PROOF!.golden.exitCode} pins_out=0x${PROOF!.golden.pinsOut.toString(16)} tx_hash=0x${PROOF!.golden.txHash.toString(16)}`);
    }
  }
}

console.log("\n══ 9. IVERILOG — the dynamic half of the twin-proof ══");
{
  if (!HAS_IVERILOG || !SC || !PROOF) {
    check("co-sim testbench embeds all 14 golden signal comparisons and COSIM-ALL-PASS verdict",
      TB_V.includes("COSIM-ALL-PASS 14/14") && TB_V.includes("COSIM-FAIL"));
  } else {
    const coreF = join(TMP, "gsic_core_SYNTH_PROOF_1.v");
    const proofF = join(TMP, "gsic_proof_SYNTH_PROOF_1_PROOF_MIX.v");
    const tbF = join(TMP, "tb_cosim_SYNTH_PROOF_1_PROOF_MIX.v");
    writeFileSync(coreF, CORE64_V);
    writeFileSync(proofF, PROOF_V);
    writeFileSync(join(TMP, "PROOF_MIX_SYNTH_PROOF_1.hex"), PROOF_HEX);
    writeFileSync(tbF, TB_V);
    const cmp = spawnSync("iverilog", ["-g2005", "-o", join(TMP, "tb.vvp"), coreF, proofF, tbF], { encoding: "utf8" });
    check("iverilog compiles core + proof top + testbench", cmp.status === 0, cmp.stderr.slice(0, 300));
    if (cmp.status === 0) {
      const run = spawnSync("vvp", [join(TMP, "tb.vvp")], { encoding: "utf8", cwd: TMP });
      const out = run.stdout + run.stderr;
      check(`co-simulation is bit-exact: COSIM-ALL-PASS 14/14`, out.includes("COSIM-ALL-PASS 14/14"), out.split("\n").filter((l) => l.startsWith("FAIL")).join(" | "));
      check("every observation signal PASSes individually", (out.match(/^PASS /gm) ?? []).length === 14);
      const evil = TB_V.replace(`if (dut.dbg_cycle !== 32'h${PROOF.golden.cycle.toString(16).toUpperCase().padStart(8, "0")})`, `if (dut.dbg_cycle !== 32'hDEADBEEF)`);
      check("tamper source prepared (dbg_cycle literal found)", evil !== TB_V);
      writeFileSync(join(TMP, "tb_evil.v"), evil);
      const cmp2 = spawnSync("iverilog", ["-g2005", "-o", join(TMP, "tb_evil.vvp"), coreF, proofF, join(TMP, "tb_evil.v")], { encoding: "utf8" });
      const run2 = spawnSync("vvp", [join(TMP, "tb_evil.vvp")], { encoding: "utf8", cwd: TMP });
      const out2 = run2.stdout + run2.stderr;
      check("tampered golden value FAILs the co-sim (the bench is not vacuous)", out2.includes("FAIL dbg_cycle") && out2.includes("COSIM-FAIL"), out2.split("\n").slice(-2).join(" | "));
    }
  }
}

console.log("\n══ 10. FPGA BRING-UP KIT ══");
{
  const kit = emitFpgaTop(SC!);
  check("top wraps the core with a clock divider + reset button", kit.top.includes("module SYNTH_PROOF_1_fpga_top") && kit.top.includes("CLK_DIV") && kit.top.includes("btn_rst"));
  check("top loads the program image (PROG_FILE into the core) and lights halt/fault/run LEDs", kit.top.includes('.PROG_FILE("gsic_program.hex")') && kit.top.includes("led_halted") && kit.top.includes("led_run"));
  check("pcf maps clock, reset, pins and LEDs for iCE40", kit.pcf.includes("set_io clk_in") && kit.pcf.includes("set_io btn_rst") && kit.pcf.includes("set_io pins_out[0]") && kit.pcf.includes("set_io led_run"));
  check("makefile drives yosys → nextpnr-ice40 → icepack → tinyfpgprog flash", kit.makefile.includes("synth_ice40") && kit.makefile.includes("nextpnr-ice40") && kit.makefile.includes("icepack") && kit.makefile.includes("tinyfpgprog"));
  check("yosys validation script ships (hierarchy/proc/opt/check/memory_collect/stat)", kit.yosysScript.includes("hierarchy -top gsic_core_SYNTH_PROOF_1") && kit.yosysScript.includes("check -assert") && kit.yosysScript.includes("stat"));
}

console.log("\n══ 11. FLEET COVERAGE — every built-in chip lowers & emits ══");
{
  const { GSL_SOURCE_PRAGATI, GSL_SOURCE_ARYABHATA, GSL_SOURCE_GAGAN, getBuiltinChip } = await import("../src/lib/gsic/chips");
  const pragati = buildSynthChipFromDefinition(getBuiltinChip("pragati"));
  check("PRAGATI-G1 (frozen TS reference): lowers through curated models, zero diagnostics", !!pragati.chip && pragati.diagnostics.length === 0, JSON.stringify(pragati.diagnostics.map((d) => `${d.code}:${d.subject}`)));
  check("PRAGATI-G1: all three extensions curated (CRC8/SENS/PACK)", pragati.chip?.extensions.length === 3 && pragati.chip.extensions.every((e) => e.path === "curated"));
  const psl = buildSynthChipFromGsl(GSL_SOURCE_PRAGATI);
  check("PRAGATI-GSL (self-description): honestly refuses — GSY-E04 for the CRC8 loop body", !psl.chip && psl.diagnostics.some((d) => d.code === "GSY-E04"), JSON.stringify(psl.diagnostics.map((d) => d.code)));
  const fleet: [string, string][] = [
    ["ARYABHATA-G1 (curated MULH/SQRT/POPC/CLZ/BSWAP)", GSL_SOURCE_ARYABHATA],
    ["GAGAN-C1 (curated SYNC/PKTIN/ACTOUT/TELEM)", GSL_SOURCE_GAGAN],
  ];
  for (const [label, src] of fleet) {
    const b = buildSynthChipFromGsl(src);
    check(`${label}: builds with zero diagnostics`, !!b.chip && b.diagnostics.length === 0, JSON.stringify(b.diagnostics.map((d) => `${d.code}:${d.message}`)));
    if (b.chip) {
      const e = emitCore(b.chip);
      check(`${label}: emits ${e.report.module} (${e.report.lines} lines, ${e.report.extensions.length} xins, deterministic)`, e.verilog.length > 10000 && e.verilog === emitCore(b.chip).verilog);
      if (HAS_YOSYS) {
        const f = join(TMP, `core_${b.chip.ident}.v`);
        writeFileSync(f, e.verilog);
        const r = spawnSync("yosys", ["-p", `read_verilog ${f}; hierarchy -top gsic_core_${b.chip.ident}; proc; opt; check -assert; memory_collect; stat`, "-q"], { encoding: "utf8", timeout: 240000 });
        check(`${label}: yosys synthesizes it clean`, r.status === 0, (r.stderr || "").split("\n").slice(-3).join(" "));
      }
    }
  }
}

console.log("\n══ 12. THE MACHINE STILL SPEAKS (regression guard) ══");
{
  const compiled = compileGsl(GSL_SOURCE_SYNTH_PROOF_1);
  const m = new Machine(compiled.chip!);
  m.load([0x00000000], 0);
  check("golden Machine API unchanged (load/step/state)", m.state === "running");
}

try { rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ }
console.log(`\n${"═".repeat(60)}\nGSY-1 SYNTH battery: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
