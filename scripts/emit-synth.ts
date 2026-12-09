/**
 * ============================================================================
 *  GSIC-21 · emit-synth — the GSY-1 artifact emitter (CLI)
 * ============================================================================
 *  Emit the complete silicon kit for a chip:
 *
 *    gsic_core_<CHIP>.v        synthesizable Verilog-2001 (the RTL itself)
 *    gsic_proof_<CHIP>_<P>.v   formal harness top (image + tx fingerprint)
 *    gsic_assert_<CHIP>_<P>.v  z3 BMC assert top (the formal twin-proof)
 *    tb_cosim_<CHIP>_<P>.v     self-checking iverilog testbench (14 signals)
 *    <P>_<CHIP>.hex            whole-die program image (the load() state)
 *    <CHIP>_fpga_top.v / .pcf / Makefile / validate.yosys
 *
 *  Deterministic: same chip + same program → byte-identical files, forever.
 *
 *  Run:  bun scripts/emit-synth.ts [--chip SYNTH-PROOF-1|PRAGATI-G1|ARYABHATA-G1|GAGAN-C1|<file.gsl>]
 *                              [--out DIR] [--proof PROGRAM.gasm]
 *  Default: SYNTH-PROOF-1 with the reference MIX twin-proof program,
 *           into download/gsic-synth/<CHIP>/.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { readFileSync } from "node:fs";
import { assemble } from "../src/lib/gsic/assembler";
import { compileGsl } from "../src/lib/gsic/gsl";
import {
  buildSynthChipFromGsl,
  goldenOf,
  proofHorizon,
  withProofDie,
  GSL_SOURCE_SYNTH_PROOF_1,
} from "../src/lib/gsic/synth";
import {
  emitCore,
  emitProofTop,
  emitAssertTop,
  emitCosimTestbench,
  emitFpgaTop,
  type ProofProgram,
} from "../src/lib/gsic/synth-emit";
import { GSL_SOURCE_PRAGATI, GSL_SOURCE_ARYABHATA, GSL_SOURCE_GAGAN } from "../src/lib/gsic/chips";

const args = process.argv.slice(2);
const argOf = (flag: string): string | undefined => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

const CHIP_SOURCES: Record<string, string> = {
  "SYNTH-PROOF-1": GSL_SOURCE_SYNTH_PROOF_1,
  "PRAGATI-G1": GSL_SOURCE_PRAGATI,
  "ARYABHATA-G1": GSL_SOURCE_ARYABHATA,
  "GAGAN-C1": GSL_SOURCE_GAGAN,
};

/** The reference twin-proof programs (mirrors scripts/test-synth.ts). */
const PROOF_PROGRAMS: Record<string, string> = {
  "SYNTH-PROOF-1": `.org 0
    LDI R4, 20
    LDI R5, 100
    XINS MIX, R3, R4, R5
    LDI R7, 20
    XINS MIX, R6, R7, R5
    HALT 42
`,
  "ARYABHATA-G1": `.org 0
    LDI R1, 144
    XINS SQRT, R2, R1, R0
    HALT 7
`,
};

const PROOF_DIE = 64;

const chipArg = argOf("--chip") ?? "SYNTH-PROOF-1";
const outArg = argOf("--out") ?? join("download", "gsic-synth", chipArg.replace(/[^A-Za-z0-9_-]/g, "_"));
const proofSrc = argOf("--proof");

const source = CHIP_SOURCES[chipArg] ?? (/\.gsl$/.test(chipArg) ? readFileSync(resolve(chipArg), "utf8") : null);
if (!source) {
  console.error(`emit-synth: unknown chip '${chipArg}' (use a name or a .gsl file path)`);
  process.exit(1);
}

const built = buildSynthChipFromGsl(source);
if (!built.chip || built.diagnostics.length > 0) {
  console.error(`emit-synth: GSY refuses to lower '${chipArg}':`);
  for (const d of built.diagnostics) console.error(`  ${d.code} [${d.subject}] ${d.message}`);
  process.exit(1);
}
const chip = built.chip;
const compiled = compileGsl(source);
if (!compiled.chip) {
  console.error("emit-synth: internal error — GSL compile failed on a lowered chip");
  process.exit(1);
}

// The proof program: explicit --proof file, the chip's reference program, or minimal HALT.
const progSrc =
  proofSrc !== undefined
    ? readFileSync(resolve(proofSrc), "utf8")
    : (PROOF_PROGRAMS[chip.name] ?? `.org 0\n    HALT 0\n`);
const die = withProofDie(compiled.chip, PROOF_DIE);
const asm = assemble(progSrc, die.extNames);
if (!asm.ok) {
  console.error(`emit-synth: proof program does not assemble on ${chip.name}:`, asm.errors[0]?.message);
  process.exit(1);
}
const pinsIn = chip.name === "SYNTH-PROOF-1" ? 0xc3 : 0;
const { trace } = goldenOf(die, asm.image, { pinsIn });
const prog: ProofProgram = {
  name: chip.name === "SYNTH-PROOF-1" ? "PROOF_MIX" : chip.name === "ARYABHATA-G1" ? "PROOF_SQRT" : "PROOF_MAIN",
  image: asm.image,
  golden: trace,
  pinsIn,
  horizon: proofHorizon(trace),
};

const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });

const core = emitCore(chip);
const proof = emitProofTop(chip, prog, PROOF_DIE);
const asrt = emitAssertTop(chip, prog, PROOF_DIE);
const tb = emitCosimTestbench(chip, prog, PROOF_DIE);
const fpga = emitFpgaTop(chip);

const files: [string, string][] = [
  [`gsic_core_${chip.ident}.v`, core.verilog],
  [`gsic_proof_${chip.ident}_${prog.name}.v`, proof.verilog],
  [`gsic_assert_${chip.ident}_${prog.name}.v`, asrt],
  [`tb_cosim_${chip.ident}_${prog.name}.v`, tb],
  [`${prog.name}_${chip.ident}.hex`, proof.hex],
  [`${chip.ident}_fpga_top.v`, fpga.top],
  [`${chip.ident}.pcf`, fpga.pcf],
  ["Makefile", fpga.makefile],
  ["validate.yosys", fpga.yosysScript],
];

for (const [name, body] of files) writeFileSync(join(outDir, name), body);

console.log(`GSIC-21 · GSY-1 artifact kit — ${chip.name}`);
console.log(`  module     : ${core.report.module} (${core.report.lines} lines, ${core.report.bytes} bytes)`);
console.log(`  die        : ${core.report.memWords} words · proof die ${PROOF_DIE} words`);
console.log(`  xins       : ${core.report.extensions.map((e) => `${e.name}(${e.path})`).join(", ") || "none"}`);
console.log(`  chip regs  : ${core.report.regs.map((r) => `${r.name}:${r.width}b`).join(", ") || "none"}`);
console.log(`  proof      : ${prog.name} (${prog.image.length} words) · horizon ${prog.horizon} edges`);
console.log(`  golden     : halted=${trace.halted} exit=${trace.exitCode} cycle=${trace.cycle} retired=${trace.retired} tx=[${trace.txBytes.join(",")}] hash=0x${trace.txHash.toString(16)}`);
console.log(`  wrote ${files.length} files → ${outDir}/`);
console.log(`\nRun the twin-proof (needs yosys + z3 + iverilog on PATH):`);
console.log(`  cd ${outDir}`);
console.log(`  yosys -p "read_verilog gsic_core_${chip.ident}.v; hierarchy -top gsic_core_${chip.ident}; proc; opt; check -assert; memory_collect; stat"`);
console.log(`  yosys -qp "read_verilog -formal gsic_core_${chip.ident}.v gsic_proof_${chip.ident}_${prog.name}.v gsic_assert_${chip.ident}_${prog.name}.v; prep -top gsic_assert_${chip.ident}_${prog.name}; flatten; memory_map; async2sync; write_smt2 design.smt2"`);
console.log(`  yosys-smtbmc -s z3 -t ${prog.horizon} design.smt2          # formal:  Status: PASSED`);
console.log(`  iverilog -g2005 -o tb.vvp gsic_core_${chip.ident}.v gsic_proof_${chip.ident}_${prog.name}.v tb_cosim_${chip.ident}_${prog.name}.v`);
console.log(`  vvp tb.vvp                                              # dynamic: COSIM-ALL-PASS 14/14`);
