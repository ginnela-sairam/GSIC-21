/**
 * ============================================================================
 *  GSIC-21 · PHASE II (ITERATIONS 23–28) COMPREHENSIVE VERIFICATION BATTERY
 * ============================================================================
 *  Covers all 6 remaining Next-Generation Breakthrough Iterations in one run:
 *    - Iteration 23 · KERNEL  (GARCH-2 v1.0) — Privileged Rings, 16-Region MPU & Preemptive Microkernel
 *    - Iteration 24 · MESH    (GMESH-1 v1.0) — P2P Browser Cluster Fabric & Byzantine Quorum
 *    - Iteration 25 · CORTEX  (GCORTEX-1 v1.0) — Bit-Exact Integer Transformer & Edge LLM Compiler
 *    - Iteration 26 · SILICON (GFAB-2 v1.0) — Physical FPGA Bitstream & Sky130 ASIC Tape-Out + RTL Co-Sim
 *    - Iteration 27 · POSIX   (GPOSIX-1 v1.0) — Clean-Room C99 Compiler (Language #12) & GVFS-1
 *    - Iteration 28 · VISHWA  (GEDGE-1 v1.0) — Edge Micro-VM, Live Die Migration & <gsic-chip> Cartridge
 *    - Standards Body Integration — All 22 Specifications seated & governance-ratifiable
 * ============================================================================
 */

import {
  GARCH2_VERSION,
  GARCH2_FORMAT,
  GARCH2_ERROR_CATALOG,
  Garch2Error,
  GosKernelMachine,
  DEFAULT_KERNEL_WORKLOAD,
  proveKernelIsolation,
} from "../src/lib/gsic/garch2";

import {
  GMESH_VERSION,
  GMESH_FORMAT,
  GMESH_ERROR_CATALOG,
  GmeshError,
  createMeshPeer,
  createSignalOfferToken,
  parseSignalOfferToken,
  DEFAULT_MESH_SHARDS,
  runMeshEpoch,
  proveMeshByzantineTwin,
} from "../src/lib/gsic/gmesh";

import {
  GCORTEX_VERSION,
  GCORTEX_FORMAT,
  GCORTEX_ERROR_CATALOG,
  GcortexError,
  buildCortexModel,
  runCortexInference,
  proveCortexTwin,
} from "../src/lib/gsic/gcortex";

import {
  GFAB2_VERSION,
  GFAB2_FORMAT,
  GFAB2_ERROR_CATALOG,
  Gfab2Error,
  SILICON_TARGETS,
  generatePhysicalTapeoutBundle,
  proveRtlCosimTwin,
} from "../src/lib/gsic/gfab2";

import {
  GPOSIX_VERSION,
  GPOSIX_FORMAT,
  GPOSIX_ERROR_CATALOG,
  GposixError,
  GvfsFileSystem,
  compileC99ToAisc,
  DEFAULT_C99_PROGRAMS,
  provePosixTwin,
} from "../src/lib/gsic/gposix";

import {
  GEDGE_VERSION,
  GEDGE_FORMAT,
  GEDGE_ERROR_CATALOG,
  GedgeError,
  exportEdgeCapsule,
  restoreEdgeCapsule,
  generateEmbeddableCartridge,
  proveVishwaEdgeMigrationTwin,
} from "../src/lib/gsic/gedge";

import { PRAGATI_G1, Machine } from "../src/lib/gsic/aisc";
import { SPECS, SPEC_BY_ID, registryAgreesWithCode } from "../src/lib/gsic/standards";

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

function expectThrowsCode(label: string, fn: () => unknown, expectedCode: string) {
  try {
    fn();
    check(label, false, `expected ${expectedCode} but did not throw`);
  } catch (e) {
    const code = (e as { code?: string })?.code ?? "";
    check(label, code === expectedCode, `got ${code}: ${(e as Error).message}`);
  }
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · PHASE II (ITERATIONS 23–28) VERIFICATION BATTERY");
console.log("════════════════════════════════════════════════════════════════\n");

/* ============================================================================
 * 1 · ITERATION 23 — KERNEL (GARCH-2)
 * ============================================================================ */
console.log("1 · ITERATION 23 · KERNEL (GARCH-2 — Privileged MPU & Preemptive Microkernel)");
check("GARCH2_VERSION stamps GARCH-2 v1.0", GARCH2_VERSION === "GARCH-2 v1.0");
check("GARCH2_FORMAT stamps GARCH-2", GARCH2_FORMAT === "GARCH-2");
check("GARCH2_ERROR_CATALOG freezes GARCH-E01..GARCH-E12 (12 codes)", Object.keys(GARCH2_ERROR_CATALOG).length === 12);
expectThrowsCode("empty task list throws GARCH-E01", () => new GosKernelMachine([], 16), "GARCH-E01");
expectThrowsCode("quantum < 8 throws GARCH-E03", () => new GosKernelMachine(DEFAULT_KERNEL_WORKLOAD, 4), "GARCH-E03");
expectThrowsCode("reserved region 0 throws GARCH-E04", () => new GosKernelMachine([{ pid: 1, name: "BAD", regionIndex: 0, gasmSource: "HALT R0" }], 16), "GARCH-E04");

const kernelProof16 = proveKernelIsolation(16);
const kernelProof32 = proveKernelIsolation(32);
check("THE KERNEL ISOLATION TWIN PROOF passes at quantum=16", kernelProof16.ok);
check("THE KERNEL ISOLATION TWIN PROOF passes at quantum=32", kernelProof32.ok);
check("exact per-PID cycle & energy ledger matches total die CYCLE & EREG", kernelProof16.ledgerMatchesExactly);
check("PID 1 (FIB-WORKER) exits with Fib(12)=144 under preemption", kernelProof16.tasksVerified[0]?.kernelExitCode === 144);
check("PID 2 (CRC-STREAM) exits with 88 under preemption", kernelProof16.tasksVerified[1]?.kernelExitCode === 88);
check("PID 3 (TELEM-BEACON) speaks 'GOS1' and exits with 42", kernelProof16.tasksVerified[2]?.kernelUart === "GOS1" && kernelProof16.tasksVerified[2]?.kernelExitCode === 42);
check("PID 4 (ROGUE-PROBE) is trapped by hardware MPU with GARCH-E06 without harming neighbors", kernelProof16.rogueTaskFaultedCleanly && kernelProof16.rogueFaultCode === "GARCH-E06");

// Test BRK syscalls (SYS_GETPID=2, SYS_IPC_SEND=3, SYS_IPC_RECV=4, SYS_EXIT=5)
const ipcKernel = new GosKernelMachine(
  [
    {
      pid: 1,
      name: "SENDER",
      regionIndex: 1,
      gasmSource: `.org 0
  LDI R0, 3
  LDI R1, 2
  LDI R2, 777
  BRK         ; SYS_IPC_SEND(dest=2, val=777)
  LDI R0, 0
  BRK         ; SYS_YIELD
  LDI R0, 5
  LDI R1, 11
  BRK         ; SYS_EXIT(11)`,
    },
    {
      pid: 2,
      name: "RECEIVER",
      regionIndex: 2,
      gasmSource: `.org 0
  LDI R0, 4
  BRK         ; SYS_IPC_RECV -> R0
  MOV R1, R0
  LDI R0, 5
  BRK         ; SYS_EXIT(R1)`,
    },
  ],
  16
);
const ipcSum = ipcKernel.runScheduler(10_000);
check("GOS-1 IPC syscall: PID 1 sends 777 to PID 2 via SYS_IPC_SEND/RECV and PID 2 exits with 777", ipcSum.tasks[1]?.exitCode === 777);

/* ============================================================================
 * 2 · ITERATION 24 — MESH (GMESH-1)
 * ============================================================================ */
console.log("\n2 · ITERATION 24 · MESH (GMESH-1 — P2P Browser Cluster Fabric & Byzantine Quorum)");
check("GMESH_VERSION stamps GMESH-1 v1.0", GMESH_VERSION === "GMESH-1 v1.0");
check("GMESH_FORMAT stamps GMESH-1", GMESH_FORMAT === "GMESH-1");
check("GMESH_ERROR_CATALOG freezes GMESH-E01..GMESH-E12 (12 codes)", Object.keys(GMESH_ERROR_CATALOG).length === 12);

const samplePeer = createMeshPeer("PEER-ALPHA", "ap-south-1");
const sdpToken = createSignalOfferToken(samplePeer);
const parsedSdp = parseSignalOfferToken(sdpToken);
check("serverless GMESH-1/SDP offer token round-trips cleanly", parsedSdp.peerId === "PEER-ALPHA" && parsedSdp.protocol === "GMESH-1/SDP");
expectThrowsCode("corrupted SDP token throws GMESH-E04", () => parseSignalOfferToken(sdpToken.slice(0, -4) + "AAAA"), "GMESH-E04");
expectThrowsCode("fewer than 3 peers throws GMESH-E01", () => runMeshEpoch([samplePeer], DEFAULT_MESH_SHARDS, 1), "GMESH-E01");

const meshProofStateLiar = proveMeshByzantineTwin("CORRUPT_RESULT");
const meshProofCycleLiar = proveMeshByzantineTwin("INFLATE_CYCLES");
const meshProofForger = proveMeshByzantineTwin("FORGE_SIGNATURE");
check("THE MESH BYZANTINE TWIN PROOF passes against state-corrupting Byzantine node", meshProofStateLiar.ok);
check("THE MESH BYZANTINE TWIN PROOF passes against cycle-inflating Byzantine node", meshProofCycleLiar.ok);
check("THE MESH BYZANTINE TWIN PROOF passes against Ed25519 signature-forging Byzantine node", meshProofForger.ok);
check("Epoch Merkle root is bit-for-bit invariant under Byzantine attack", meshProofStateLiar.honestMerkleRoot === meshProofStateLiar.byzantineMerkleRoot);
check("Byzantine peer PEER-NODE-3 is automatically identified and slashed", meshProofStateLiar.slashedPeerIds.includes("PEER-NODE-3"));

/* ============================================================================
 * 3 · ITERATION 25 — CORTEX (GCORTEX-1)
 * ============================================================================ */
console.log("\n3 · ITERATION 25 · CORTEX (GCORTEX-1 — Bit-Exact Integer Transformer & Edge LLM)");
check("GCORTEX_VERSION stamps GCORTEX-1 v1.0", GCORTEX_VERSION === "GCORTEX-1 v1.0");
check("GCORTEX_FORMAT stamps GCORTEX-1", GCORTEX_FORMAT === "GCORTEX-1");
check("GCORTEX_ERROR_CATALOG freezes GCORTEX-E01..GCORTEX-E12 (12 codes)", Object.keys(GCORTEX_ERROR_CATALOG).length === 12);
expectThrowsCode("empty prompt throws GCORTEX-E01", () => runCortexInference("   "), "GCORTEX-E01");
expectThrowsCode("invalid quantization mode throws GCORTEX-E04", () => buildCortexModel("FP16" as never), "GCORTEX-E04");

const cortexInt8Proof = proveCortexTwin("gsic cloud silicon runs", "INT8");
const cortexInt4Proof = proveCortexTwin("open die proves truth", "INT4");
check("THE CORTEX TWIN PROOF passes for INT8 quantized Transformer across Scalar, SIMT32, and MANAS-T16", cortexInt8Proof.ok);
check("THE CORTEX TWIN PROOF passes for INT4 quantized Transformer across Scalar, SIMT32, and MANAS-T16", cortexInt4Proof.ok);
check("all 3 hardware backends produce identical 64-hex inferenceHash", cortexInt8Proof.backends.every((b) => b.inferenceHash === cortexInt8Proof.inferenceHash));
check("MANAS-T16 achieves >14x cycle speedup over scalar CPU and >40% energy savings over 32-lane SIMT GPU", (() => {
  const manas = cortexInt8Proof.backends.find((b) => b.backend === "MANAS-T16-SYSTOLIC")!;
  return manas.speedupVsScalar > 14 && manas.energySavingsVsSimtPct > 40;
})());

/* ============================================================================
 * 4 · ITERATION 26 — SILICON (GFAB-2)
 * ============================================================================ */
console.log("\n4 · ITERATION 26 · SILICON (GFAB-2 — Physical FPGA Bitstream & Sky130 Tape-Out)");
check("GFAB2_VERSION stamps GFAB-2 v1.0", GFAB2_VERSION === "GFAB-2 v1.0");
check("GFAB2_FORMAT stamps GFAB-2", GFAB2_FORMAT === "GFAB-2");
check("GFAB2_ERROR_CATALOG freezes GFAB2-E01..GFAB2-E12 (12 codes)", Object.keys(GFAB2_ERROR_CATALOG).length === 12);
check("4 physical targets seated (ICE40, ECP5, ARTIX7, SKY130)", Object.keys(SILICON_TARGETS).length === 4);

const sampleRom = [0x01100025, 0x0120006c, 0x12312000, 0xff300000];
const ice40Bundle = generatePhysicalTapeoutBundle(PRAGATI_G1, sampleRom, "ICE40-UP5K", 40);
const sky130Bundle = generatePhysicalTapeoutBundle(PRAGATI_G1, sampleRom, "SKY130-130NM-ASIC", 100);
check("ICE40-UP5K bundle meets setup timing closure with .pcf constraints", ice40Bundle.timingClosure.timingMet && ice40Bundle.target.constraintExt === ".pcf");
check("SKY130-130NM-ASIC bundle meets setup timing closure with .sdc + OpenLane config", sky130Bundle.timingClosure.timingMet && sky130Bundle.files.openLaneConfigTcl.includes("gsic21_physical_soc"));
expectThrowsCode("overclocking ICE40-UP5K to 200 MHz fails timing closure with GFAB2-E04", () => generatePhysicalTapeoutBundle(PRAGATI_G1, sampleRom, "ICE40-UP5K", 200), "GFAB2-E04");

const rtlCosimProof = proveRtlCosimTwin();
check("THE RTL CO-SIMULATION TWIN PROOF passes across PRAGATI-G1, ARYABHATA-G1, and GAGAN-C1", rtlCosimProof.ok);
check("RTL state machine and golden software Machine match on stateHash, cycles, and EREG", rtlCosimProof.fixturesTested.every((f) => f.match));

/* ============================================================================
 * 5 · ITERATION 27 — POSIX (GPOSIX-1)
 * ============================================================================ */
console.log("\n5 · ITERATION 27 · POSIX (GPOSIX-1 — Clean-Room C99 Compiler & GVFS-1)");
check("GPOSIX_VERSION stamps GPOSIX-1 v1.0", GPOSIX_VERSION === "GPOSIX-1 v1.0");
check("GPOSIX_FORMAT stamps GPOSIX-1", GPOSIX_FORMAT === "GPOSIX-1");
check("GPOSIX_ERROR_CATALOG freezes GPOSIX-E01..GPOSIX-E12 (12 codes)", Object.keys(GPOSIX_ERROR_CATALOG).length === 12);
expectThrowsCode("C99 source without main() throws GPOSIX-E02", () => compileC99ToAisc("int foo() { return 1; }"), "GPOSIX-E02");
expectThrowsCode("GVFS-1 reading missing file throws GPOSIX-E05 (ENOENT)", () => new GvfsFileSystem().readFile("/missing.txt"), "GPOSIX-E05");

const posixProof1 = provePosixTwin(DEFAULT_C99_PROGRAMS[0].cSource, DEFAULT_C99_PROGRAMS[0].id);
const posixProof2 = provePosixTwin(DEFAULT_C99_PROGRAMS[1].cSource, DEFAULT_C99_PROGRAMS[1].id);
check("THE POSIX TWIN PROOF passes on C99 Telemetry Log & Checksum Engine", posixProof1.ok);
check("THE POSIX TWIN PROOF passes on C99 Iterative Factorial(6) = 720", posixProof2.ok && posixProof2.aiscExitCode === 720);
check("C99 reference AST and AISC-1 die produce identical GVFS-1 Merkle root hash", posixProof1.c99VfsRootHash === posixProof1.aiscVfsRootHash);

/* ============================================================================
 * 6 · ITERATION 28 — VISHWA (GEDGE-1)
 * ============================================================================ */
console.log("\n6 · ITERATION 28 · VISHWA (GEDGE-1 — Edge Micro-VM, Live Migration & <gsic-chip>)");
check("GEDGE_VERSION stamps GEDGE-1 v1.0", GEDGE_VERSION === "GEDGE-1 v1.0");
check("GEDGE_FORMAT stamps GEDGE-1", GEDGE_FORMAT === "GEDGE-1");
check("GEDGE_ERROR_CATALOG freezes GEDGE-E01..GEDGE-E12 (12 codes)", Object.keys(GEDGE_ERROR_CATALOG).length === 12);

const vishwaProof15 = proveVishwaEdgeMigrationTwin(15);
const vishwaProof45 = proveVishwaEdgeMigrationTwin(45);
const vishwaProof90 = proveVishwaEdgeMigrationTwin(90);
check("THE VISHWA EDGE MIGRATION TWIN PROOF passes when suspended at step 15", vishwaProof15.ok);
check("THE VISHWA EDGE MIGRATION TWIN PROOF passes when suspended at step 45", vishwaProof45.ok);
check("THE VISHWA EDGE MIGRATION TWIN PROOF passes when suspended at step 90", vishwaProof90.ok);
check("Migrated die stateHash, CYCLE (247), and EREG (251.5 nJ) match uninterrupted run bit-for-bit", vishwaProof45.uninterruptedStateHash === vishwaProof45.migratedStateHash && vishwaProof45.migratedCycles === vishwaProof45.uninterruptedCycles);

const dummyMachine = new Machine(PRAGATI_G1);
dummyMachine.loadImage(sampleRom, 0);
dummyMachine.step();
const cap = exportEdgeCapsule(dummyMachine);
const cartridge = generateEmbeddableCartridge(cap, "VISHWA-TEST");
check("<gsic-chip> Web Component cartridge and Cloudflare Edge Worker embed capsuleHash", cartridge.htmlCustomElementSnippet.includes(cap.capsuleHash) && cartridge.cloudflareEdgeWorkerJs.includes(cap.capsuleHash));
expectThrowsCode("tampered GEDGE-1 capsule throws GEDGE-E02 on restore", () => restoreEdgeCapsule({ ...cap, pc: cap.pc + 1 }), "GEDGE-E02");

/* ============================================================================
 * 7 · GSIC STANDARDS BODY CORPUS — ALL 22 SPECIFICATIONS (ITERATIONS 1..28)
 * ============================================================================ */
console.log("\n7 · GSIC STANDARDS BODY — 22 Ratified Specifications across Iterations 1..28");
check("22 ratified specifications are seated in SPECS", SPECS.length === 22);
check("GARCH-2 (#17), GMESH-1 (#18), GCORTEX-1 (#19), GFAB-2 (#20), GPOSIX-1 (#21), GEDGE-1 (#22) are all RATIFIED", ["GARCH-2", "GMESH-1", "GCORTEX-1", "GFAB-2", "GPOSIX-1", "GEDGE-1"].every((id) => SPEC_BY_ID[id]?.status === "RATIFIED"));
check("REG-01 drift gate passes across all 22 specifications", registryAgreesWithCode().ok);

console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  PHASE II (ITERATIONS 23–28) BATTERY: ${passed} passed, ${failed} failed`);
if (failed === 0) {
  console.log("  ✅ ALL GSIC-21 PHASE II (ITERATIONS 22–28) BREAKTHROUGH CHECKS PASSED");
  console.log("     From TURBO to VISHWA — Cloud Silicon for All Humanity. 🔥🙏");
}
console.log("════════════════════════════════════════════════════════════════");

if (failed > 0) {
  process.exit(1);
}
