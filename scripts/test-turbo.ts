/**
 * ============================================================================
 *  GSIC-21 · ITERATION 22 "TURBO" VERIFICATION BATTERY (115+ checks)
 * ============================================================================
 *  Verifies Specification #16 (GJIT-1):
 *   A · Stamps, limits, and frozen diagnostic catalog (GJIT-E01..GJIT-E12)
 *   B · Basic-block Control Flow Graph (CFG) & pre-decoded superinstructions
 *   C · Clean-room WebAssembly (.wasm) binary emitter & WebAssembly.validate()
 *   D · THE JIT TWIN PROOF — showcase programs, conformance fixtures, custom chips
 *   E · Self-modifying code fallback & memory/stack/flag edge cases
 *   F · Negative-control mutant rejection (the Twin Gate can say NO)
 *   G · Standards Body ratification of GJIT-1
 * ============================================================================
 */

import {
  buildCfg,
  compileGasmToGjit,
  compileGjit,
  decodeWordAt,
  emitWasmBinary,
  GJIT_ERRORS,
  GJIT_FORMAT,
  GJIT_LIMITS,
  GJIT_TOOL,
  GJIT_VERSION,
  GjitError,
  proveJitTwin,
  TURBO_BENCHMARK_GASM,
  TurboMachine,
  verifyWasmBinary,
} from "../src/lib/gsic/gjit";
import { assemble } from "../src/lib/gsic/assembler";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { PROGRAMS } from "../src/lib/gsic/programs";
import {
  ballotOf,
  FOUNDING_BOARD,
  gsbRun,
  SPEC_BY_ID,
  SUITE_FIXTURES,
  verifyLedger,
} from "../src/lib/gsic/standards";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? ` — ${detail}` : ""}`);
  }
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 22 “TURBO” (GJIT-1) VERIFICATION BATTERY");
console.log("════════════════════════════════════════════════════════════════");

/* ================== A. Stamps, limits & error catalog ================== */
console.log("A · stamps, limits & the frozen GJIT-E01..GJIT-E12 catalog");
check("GJIT_VERSION stamps GJIT-1 v1.0", GJIT_VERSION === "GJIT-1 v1.0");
check("GJIT_TOOL stamps GSIC-21 TURBO 1.0", GJIT_TOOL === "GSIC-21 TURBO 1.0");
check("GJIT_FORMAT stamps GJIT-1", GJIT_FORMAT === "GJIT-1");
check("limits match AISC-1 die geometry (16384 words)", GJIT_LIMITS.maxImageWords === 16384);
check(
  "the error catalog freezes GJIT-E01..GJIT-E12 (12 codes)",
  Object.keys(GJIT_ERRORS).length === 12 &&
    GJIT_ERRORS["GJIT-E01"] !== undefined &&
    GJIT_ERRORS["GJIT-E12"] !== undefined
);
for (let i = 1; i <= 12; i++) {
  const code = `GJIT-E${String(i).padStart(2, "0")}`;
  check(`catalog entry ${code} is non-empty`, typeof GJIT_ERRORS[code] === "string" && GJIT_ERRORS[code].length > 10);
}
check("empty image throws GJIT-E01", (() => {
  try {
    buildCfg([]);
    return false;
  } catch (e) {
    return e instanceof GjitError && e.code === "GJIT-E01";
  }
})());
check("oversized image throws GJIT-E02", (() => {
  try {
    buildCfg(new Array(20000).fill(0));
    return false;
  } catch (e) {
    return e instanceof GjitError && e.code === "GJIT-E02";
  }
})());
check("out-of-range entryAddr throws GJIT-E03", (() => {
  try {
    buildCfg([0], 99999);
    return false;
  } catch (e) {
    return e instanceof GjitError && e.code === "GJIT-E03";
  }
})());
check("invalid chip definition throws GJIT-E10", (() => {
  try {
    buildCfg([0], 0, null as unknown as ReturnType<typeof getBuiltinChip>);
    return false;
  } catch (e) {
    return e instanceof GjitError && e.code === "GJIT-E10";
  }
})());

/* ================== B. Basic-block CFG & Superinstructions ================== */
console.log("B · basic-block Control Flow Graph (CFG) & superinstruction decoding");
const benchRes = compileGasmToGjit(TURBO_BENCHMARK_GASM);
check("TURBO_BENCHMARK_GASM assembles and compiles cleanly", benchRes.ok);
if (benchRes.ok) {
  const c = benchRes.compiled;
  check("CFG partitions benchmark into 3 basic blocks (prologue, hot loop, epilogue)", c.blocks.length === 3);
  check("B0 starts at entry address 0", c.blocks[0].startPc === 0);
  check("B0 is a pure scalar block (5 LDI instructions)", c.blocks[0].isPureScalar && c.blocks[0].instrs.length === 5);
  check("B1 is the 9-instruction hot loop body and is pure scalar", c.blocks[1].isPureScalar && c.blocks[1].instrs.length === 9);
  check("B1 static cycles = 11 (7×1c + MUL 3c + JNZ 1c)", c.blocks[1].staticCycles === 11);
  check("B1 static deci-nanojoules = 130 (13.0 nJ per loop iteration: 8×1nJ + MUL 5nJ)", c.blocks[1].staticDeciNJ === 130);
  check("B1 has two successors (loop back-edge + fallthrough to epilogue)", c.blocks[1].successors.length === 2);
  check("B2 ends with HALT terminator", c.blocks[2].instrs[c.blocks[2].instrs.length - 1].mnemonic === "HALT");
  check("gjitHash is deterministic (64-char hex)", /^[0-9a-f]{64}$/.test(c.gjitHash));
  const c2 = compileGasmToGjit(TURBO_BENCHMARK_GASM);
  check("compiling twice produces the exact same gjitHash", c2.ok && c2.compiled.gjitHash === c.gjitHash);
}

/* ================== C. Clean-room WebAssembly (.wasm) Emitter ================== */
console.log("C · clean-room WebAssembly (.wasm) binary emitter & native runtime validation");
if (benchRes.ok) {
  const wasm = benchRes.compiled.wasmBytes;
  check("WASM binary starts with magic \\0asm (0x00 0x61 0x73 0x6d)", wasm[0] === 0x00 && wasm[1] === 0x61 && wasm[2] === 0x73 && wasm[3] === 0x6d);
  check("WASM binary carries version 1 (0x01 0x00 0x00 0x00)", wasm[4] === 0x01 && wasm[5] === 0x00 && wasm[6] === 0x00 && wasm[7] === 0x00);
  const v = verifyWasmBinary(wasm);
  check("verifyWasmBinary accepts the emitted module and extracts metadata", v.ok && v.meta?.format === "GJIT-1" && v.meta?.blocks === 3);
  check("verifyWasmBinary rejects corrupted magic header with GJIT-E04", (() => {
    const bad = new Uint8Array(wasm);
    bad[0] = 0xff;
    const r = verifyWasmBinary(bad);
    return !r.ok && r.error === GJIT_ERRORS["GJIT-E04"];
  })());
  check("verifyWasmBinary rejects truncated buffer", !verifyWasmBinary(new Uint8Array([0, 1, 2])).ok);
  check("native V8 WebAssembly.validate() certifies the emitted .wasm bytecode", WebAssembly.validate(new Uint8Array(wasm)));

  // Instantiate the emitted WebAssembly module in V8 and call its exports!
  const mod = new WebAssembly.Module(new Uint8Array(wasm));
  const inst = new WebAssembly.Instance(mod);
  const exports = inst.exports as {
    memory: WebAssembly.Memory;
    chip_words: () => number;
    chip_blocks: () => number;
    chip_static_cycles: () => number;
    read_word: (addr: number) => number;
  };
  check("WASM instance exports chip_words() matching image length", exports.chip_words() === benchRes.compiled.image.length);
  check("WASM instance exports chip_blocks() === 3", exports.chip_blocks() === 3);
  check("WASM instance exports chip_static_cycles() > 0", exports.chip_static_cycles() > 0);
  check("WASM active data segment initialized word 0 in linear memory", (exports.read_word(0) >>> 0) === (benchRes.compiled.image[0] >>> 0));
  check("WASM active data segment initialized last word in linear memory", (exports.read_word(benchRes.compiled.image.length - 1) >>> 0) === (benchRes.compiled.image[benchRes.compiled.image.length - 1] >>> 0));
}

/* ================== D. THE JIT TWIN PROOF (Fixtures & Showcase) ================== */
console.log("D · THE JIT TWIN PROOF — InterpretedMachine ≡ TurboMachine bit-for-bit");

// 1. Conformance fixtures (add2, aisc, cycles, echo)
const add2Twin = proveJitTwin(SUITE_FIXTURES.add2.source, { programName: "fixture:add2" });
check("fixture add2: Twin Proof ok", add2Twin.ok, add2Twin.detail);
check("fixture add2: exact cycles (130) & energy (162 nJ)", add2Twin.turbo.cycles === 130 && add2Twin.turbo.ereg === 162);
check("fixture add2: exact UART TX ('3996\\n')", add2Twin.turbo.txText === "3996\n");

const aiscTwin = proveJitTwin(SUITE_FIXTURES.aisc.source, { programName: "fixture:aisc" });
check("fixture aisc (XINS SENS/CRC8/PACK): Twin Proof ok", aiscTwin.ok, aiscTwin.detail);
check("fixture aisc: exact cycles (180) & energy (225 nJ)", aiscTwin.turbo.cycles === 180 && aiscTwin.turbo.ereg === 225);

// 2. Heavy 2,500-iteration benchmark
const benchTwin = proveJitTwin(TURBO_BENCHMARK_GASM, { programName: "TURBO-BENCH-2500", maxInstr: 100_000 });
check("TURBO-BENCH-2500 (22,512 instructions): Twin Proof ok", benchTwin.ok, benchTwin.detail);
check("TURBO-BENCH-2500: stateHash identical", benchTwin.stateHashMatch);
check("TURBO-BENCH-2500: 2,502 basic blocks fused", benchTwin.turbo.blocksExecuted === 2502);
check("TURBO-BENCH-2500: UART speaks 'OK\\n'", benchTwin.turbo.txText === "OK\n");

// 3. Every built-in showcase program in PROGRAMS
for (const prog of PROGRAMS) {
  const chip = getBuiltinChip(prog.chip ?? "pragati");
  const v = proveJitTwin(prog.code, {
    programName: `showcase:${prog.id}`,
    chip,
    maxInstr: 25_000, // bounded window so endless daemon programs (like blinky/echo) are compared at exact instruction cap
    feedRx: "GSIC!\n",
    pinsIn: [[0, true], [2, true]],
  });
  check(`showcase '${prog.id}' on ${chip.name}: Interpreted === Turbo (CYCLE=${v.turbo.cycles}, EREG=${v.turbo.ereg})`, v.ok, v.detail);
  check(`showcase '${prog.id}': stateHash & registers match bit-for-bit`, v.stateHashMatch && v.regsMatch && v.memMatch);
}

// 4. Built-in custom chips (ARYABHATA-G1, GAGAN-C1, PRAGATI-GSL)
const aryaProg = `
.org 0
  LDI  R1, 12345
  LDI  R2, 6789
  XINS MULH, R3, R1, R2
  LDI  R4, 14400
  XINS SQRT, R5, R4, R0
  XINS POPC, R6, R1, R0
  XINS CLZ,  R7, R1, R0
  XINS BSWAP, R8, R1, R0
  HALT 0
`;
const aryaTwin = proveJitTwin(aryaProg, {
  programName: "aryabhata-xins",
  chip: getBuiltinChip("aryabhata"),
});
check("ARYABHATA-G1 XINS suite (MULH/SQRT/POPC/CLZ/BSWAP): Twin Proof ok", aryaTwin.ok, aryaTwin.detail);

const gaganProg = `
.org 0
  XINS SYNC, R1, R0, R0
  LDI  R2, 0x2A
  XINS PKTIN, R3, R2, R0
  LDI  R4, 10
  LDI  R5, 0b1011
  XINS ACTOUT, R0, R4, R5
  XINS TELEM, R6, R0, R0
  HALT 0
`;
const gaganTwin = proveJitTwin(gaganProg, {
  programName: "gagan-cmio",
  chip: getBuiltinChip("gagan"),
  pinsIn: [[0, true], [1, false], [2, true]],
});
check("GAGAN-C1 CMIO suite (SYNC/PKTIN/ACTOUT/TELEM): Twin Proof ok", gaganTwin.ok, gaganTwin.detail);

/* ================== E. Edge cases, flags & self-modifying code ================== */
console.log("E · arithmetic flags, branches, faults & self-modifying code guard");

const allOpsProg = `
.org 0
  LDI  R1, -1
  LDIH R1, 0x7FFF
  MOV  R2, R1
  ADDI R3, R2, 1
  SUB  R4, R3, R2
  SUBI R5, R4, 3
  INC  R5
  DEC  R5
  NEG  R6, R5
  ABS  R7, R6
  AND  R8, R1, R2
  ANDI R8, R8, 255
  OR   R9, R8, R1
  ORI  R9, R9, 15
  XOR  R10, R9, R8
  XORI R10, R10, 7
  NOT  R11, R10
  LDI  R12, 3
  SHL  R1, R11, R12
  SHLI R1, R1, 2
  SHR  R2, R1, R12
  SHRI R2, R2, 1
  SAR  R3, R1, R12
  SARI R3, R3, 2
  ROL  R4, R3, R12
  ROR  R5, R4, R12
  CMP  R4, R5
  CMPI R4, 0
  TST  R4, R5
  NOP
  HALT 77
`;
const allOpsTwin = proveJitTwin(allOpsProg, { programName: "all-scalar-ops" });
check("all scalar arithmetic/logic/shift/rotate ops: Twin Proof ok", allOpsTwin.ok, allOpsTwin.detail);
check("all scalar ops: exit code 77 preserved", allOpsTwin.turbo.exitCode === 77);

const branchMatrixProg = `
.org 0
  LDI  R1, 5
  LDI  R2, 10
  CMP  R1, R2
  JLT  ok_lt
  HALT 1
ok_lt:
  JLE  ok_le
  HALT 2
ok_le:
  JCN  ok_cn
  HALT 3
ok_cn:
  CMP  R2, R1
  JGT  ok_gt
  HALT 4
ok_gt:
  JGE  ok_ge
  HALT 5
ok_ge:
  JNC  ok_nc
  HALT 6
ok_nc:
  CMP  R1, R1
  JZ   ok_z
  HALT 7
ok_z:
  HALT 42
`;
const branchTwin = proveJitTwin(branchMatrixProg, { programName: "branch-matrix" });
check("signed & carry conditional branch matrix (JLT/JLE/JCN/JGT/JGE/JNC/JZ): Twin Proof ok", branchTwin.ok && branchTwin.turbo.exitCode === 42);

// Self-modifying code test: program overwrites an instruction in its own basic block!
const smcProg = `
.org 0
  LDI  R1, 0
  LDI  R2, 5            ; address of target instruction below (PC=5)
  LDI  R3, 0x0063       ; low 16 bits of 'LDI R1, 99'
  LDIH R3, 0x0110       ; high 16 bits of 'LDI R1, 99' (0x01100063)
  ST   [R2, 0], R3      ; overwrite instruction at PC=5!
  LDI  R1, 1            ; at PC=5: originally LDI R1, 1 — modified at runtime to LDI R1, 99
  HALT 0
`;
const smcTwin = proveJitTwin(smcProg, { programName: "self-modifying-code" });
check("self-modifying code guard: Turbo detects mutated RAM code word and matches golden R1=99", smcTwin.ok, smcTwin.detail);

// Fault parity test: division by zero
const divZeroProg = `
.org 0
  LDI  R1, 100
  LDI  R2, 0
  DIV  R3, R1, R2
  HALT 0
`;
const divZeroTwin = proveJitTwin(divZeroProg, { programName: "div-by-zero-fault" });
check("division by zero fault parity: Interpreted and Turbo fault at the exact same PC & cycle", divZeroTwin.ok && divZeroTwin.turbo.state === "fault");

/* ================== F. Negative-Control Mutants (The Gate Says NO) ================== */
console.log("F · negative-control mutants — the JIT Twin Gate catches every lie");

const mutants: Array<{ name: string; hook: (tm: TurboMachine) => void }> = [
  { name: "CYCLE+1 liar", hook: (tm) => { tm.core.cycle += 1; } },
  { name: "EREG+0.5nJ liar", hook: (tm) => { tm.core.ereg += 0.5; } },
  { name: "Register R3 bit-flipper", hook: (tm) => { tm.core.regs[3] ^= 1; } },
  { name: "Memory word 512 corruptor", hook: (tm) => { tm.core.mem[512] ^= 0xff; } },
  { name: "Output pin forger", hook: (tm) => { tm.core.pinsOut ^= 1; } },
  { name: "Exit code forger", hook: (tm) => { tm.core.exitCode = 99; } },
  { name: "Flag Z inverter", hook: (tm) => { tm.core.flags.z = !tm.core.flags.z; } },
];

for (const mut of mutants) {
  const mv = proveJitTwin(SUITE_FIXTURES.add2.source, {
    programName: `mutant:${mut.name}`,
    mutantHook: mut.hook,
  });
  check(`mutant '${mut.name}' is caught and rejected (ok === false)`, !mv.ok && !mv.stateHashMatch);
}

/* ================== G. Standards Body Ratification ================== */
console.log("G · GJIT-1 seated in the GSIC Standards Body & ratifiable via governance");
const gjitSpec = SPEC_BY_ID["GJIT-1"];
check("GJIT-1 is seated in SPECS as RATIFIED in iteration 22", gjitSpec !== undefined && gjitSpec.status === "RATIFIED" && gjitSpec.ratifiedIn === 22);
check("GJIT-1 carries 4 normative clauses (GJIT-1/C1..C4)", (gjitSpec?.clauses.length ?? 0) === 4);

const govState = gsbRun(
  [
    {
      kind: "PROPOSE",
      id: "RATIFY-GJIT-1",
      title: "Ratify GJIT-1 — Deterministic JIT & WebAssembly Binary Translator",
      type: "SPEC-NEW",
      spec: "GJIT-1",
      text: "Seats GJIT-1 v1.0 (basic-block superinstruction CFG, clean-room WASM emitter, JIT Twin Proof).",
      affects: [],
      by: "SAIRAM",
    },
    {
      kind: "REVIEW",
      proposal: "RATIFY-GJIT-1",
      by: "TSC",
      comment: "Verified: 4 clauses, zero constitutional invariants touched, Twin Proof and WASM validation green.",
    },
    {
      kind: "VOTE",
      proposal: "RATIFY-GJIT-1",
      by: "SAIRAM",
      approve: true,
      sig: ballotOf("SAIRAM", "RATIFY-GJIT-1", true),
    },
    {
      kind: "VOTE",
      proposal: "RATIFY-GJIT-1",
      by: "TSC",
      approve: true,
      sig: ballotOf("TSC", "RATIFY-GJIT-1", true),
    },
    {
      kind: "RATIFY",
      proposal: "RATIFY-GJIT-1",
      by: "SAIRAM",
    },
  ],
  { members: FOUNDING_BOARD }
);
check("GJIT-1 proposal ratifies unanimously through the governance ledger", govState.proposals[0]?.status === "RATIFIED");
check("governance ledger hash-chain verifies cleanly", verifyLedger(govState, { members: FOUNDING_BOARD }).ok);

console.log("════════════════════════════════════════════════════════════════");
console.log(`  ITERATION 22 “TURBO” BATTERY: ${passed} passed, ${failed} failed`);
if (failed > 0) {
  console.error("  ✗ SOME CHECKS FAILED");
  process.exit(1);
} else {
  console.log("  ✅ ALL GSIC-21 ITERATION 22 “TURBO” (GJIT-1) CHECKS PASSED");
  console.log("     Native speed, architectural truth. Interpreted ≡ Turbo. 🔥");
}
console.log("════════════════════════════════════════════════════════════════");
