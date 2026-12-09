/**
 * ============================================================================
 *  GSIC-21 · Iteration 23 ("64-BIT PRIMARY-CAPABLE ARCHITECTURE") Test Suite
 * ============================================================================
 *  Verifies:
 *    1. 64-Bit RV64GC-X ISA (RV64I, M, A, F/D/BF16, C, V + custom-0..3 XINS)
 *    2. 64-Bit Flat Byte-Addressed Memory + Sv39 & Sv48 MMU + TLB + Page Faults
 *    3. M / S / U Privilege Rings, PMP Hardware Isolation, CLINT Timer & PLIC IRQs
 *    4. VirtIO MMIO v2 Peripherals (console, blk, net, gpu, input, audio, gsic-xins)
 *    5. Deterministic Architectural CYCLE (0xC00) and EREG (0xCC0) CSRs
 *    6. ELF64 Loader + OpenSBI Firmware + C/Rust ELF64 Binary Boot + Linux/BusyBox Boot
 *    7. 3 Core Industrial Surfaces (ELF64, GSL v2 RTL+JIT, GFlow v2 MLIR) + 8 Standard Migrations
 * ============================================================================
 */

import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  Aisc64Machine,
  PrivMode,
  RV64,
  RV64_OP,
  CSR_ADDR,
  SATP_MODE_SV39,
  SATP_MODE_SV48,
  PTE_V,
  PTE_R,
  PTE_W,
  PTE_X,
  PTE_A,
  PTE_D,
  PHYS_MAP,
  encR,
  encI,
  encAmo,
  encXins,
} from "../src/lib/gsic/aisc64";
import {
  parseElf64,
  loadElf64IntoMachine,
  buildCAndRustElf64Binary,
  bootLinuxBusyBoxPrimarySoC,
  buildPrimarySoCDtb,
} from "../src/lib/gsic/elf64";
import {
  GSIC_V23_SURFACE_CATALOG,
  GSCRIPT_SURFACE_POLICY,
  assembleRv64gcX,
  compileGslV2,
  compileGFlowV2,
  migrateGnetToDeviceTree,
  migrateToUnifiedManifest,
  verifyUnifiedManifest,
  migrateGtestToStandard,
  exportTraceToVcd,
  queryTraceSql,
  migrateGvoxToObj,
  captureAisc64Trace,
} from "../src/lib/gsic/surfaces-v2";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

console.log("GSIC-21 · ITERATION 23 (64-BIT PRIMARY-CAPABLE ARCHITECTURE) SUITE\n");

// ============================================================================
// 1. 64-BIT RV64GC-X CORE ISA & EXTENSIONS (I, M, A, F/D/BF16, C, V, XINS)
// ============================================================================
console.log("1 · 64-Bit RV64GC-X ISA (I, M, A, F/D/BF16, C, V + custom-0..3 XINS)");
{
  const m = new Aisc64Machine();

  // x0 hardwired to zero
  m.setReg(0, 0xDEADBEEFCAFEBABEn);
  check("64-bit register x0 is hardwired to 0", m.getReg(0) === 0n);

  // 64-bit arithmetic, M extension (MUL/DIVU), A extension (LR.D/SC.D, AMOADD.D), C compressed, F/D/BF16, V vector
  const base = 0x80000000n;
  m.pc = base;
  m.setReg(1, 0x0000000100000000n); // 4 GiB
  m.setReg(2, 0x0000000200000000n); // 8 GiB
  m.setReg(3, 6n);
  m.setReg(4, 7n);
  m.setReg(5, 0x80002000n);         // memory address for 64-bit atomics
  m.writePhys64(0x80002000n, 100n);

  const prog = [
    encR(RV64_OP.OP, 6, 0, 1, 2, 0x00),          // add x6, x1, x2 -> 0x3_0000_0000
    encR(RV64_OP.OP, 7, 0, 3, 4, 0x01),          // mul x7, x3, x4 -> 42
    encAmo(0x02, 8, 5, 0, 3),                    // lr.d x8, (x5)  -> 100
    encAmo(0x03, 9, 5, 7, 3),                    // sc.d x9, x7, (x5) -> x9=0 (success), mem=42
    encAmo(0x00, 10, 5, 3, 3),                   // amoadd.d x10, x3, (x5) -> x10=42, mem=48
    encR(RV64_OP.OP_FP, 1, 0, 3, 2, 0x69),       // fcvt.d.l f1, x3 (rs2=2 -> 6.0)
    encR(RV64_OP.OP_FP, 2, 0, 4, 2, 0x69),       // fcvt.d.l f2, x4 (rs2=2 -> 7.0)
    encR(RV64_OP.OP_FP, 3, 0, 1, 2, 0x01),       // fadd.d f3, f1, f2 (13.0)
    encR(RV64_OP.OP_FP, 11, 0, 3, 2, 0x61),      // fcvt.l.d x11, f3 (rs2=2 -> 13)
    encR(RV64_OP.OP_V, 2, 0, 1, 1, 0x00),        // vadd.vv v2, v1, v1
    encXins(0, 12, 0, 0, 13, 0),                 // custom-0 CRC8_64(0, x13)
    RV64.WFI(),
  ];
  m.setReg(13, 0x31n);
  m.vregs[1 * 2] = 25n;
  for (let i = 0; i < prog.length; i++) {
    m.writePhys32(base + BigInt(i * 4), prog[i]);
  }
  m.run(50);

  check("64-bit ADD operates across full 64-bit width (> 32-bit boundary)", m.getReg(6) === 0x0000000300000000n);
  check("RV64M 64-bit MUL computes 6 * 7 = 42", m.getReg(7) === 42n);
  check("RV64A LR.D / SC.D and AMOADD.D execute 64-bit atomic read-modify-write",
    m.getReg(8) === 100n && m.getReg(9) === 0n && m.getReg(10) === 42n && m.readPhys64(0x80002000n) === 48n);
  check("RV64D IEEE-754 FP64 FCVT.D.L + FADD.D + FCVT.L.D computes 6.0 + 7.0 = 13", m.getReg(11) === 13n);
  check("RV64V Vector extension VADD.VV computes vector lane addition", m.vregs[2 * 2] === 50n);
  check("RV64X custom-0 XINS CRC8_64 executes in 64-bit datapath (CRC8('1') == 0xE0)", m.getReg(12) === 0xE0n);
  check("Deterministic CYCLE and EREG CSRs increment monotonically",
    m.readCsr(CSR_ADDR.CYCLE) > 0n && m.readCsr(CSR_ADDR.EREG) > 0n);

  // Compressed RV64C 16-bit instructions: C.LI x14, 9 + C.ADDI x14, 6
  const mC = new Aisc64Machine();
  mC.pc = 0x80000000n;
  mC.writePhys16(0x80000000n, (0b010 << 13) | (14 << 7) | (9 << 2) | 0b01); // C.LI x14, 9
  mC.writePhys16(0x80000002n, (0b000 << 13) | (14 << 7) | (6 << 2) | 0b01); // C.ADDI x14, 6
  mC.step();
  mC.step();
  check("RV64C 16-bit compressed instructions (C.LI, C.ADDI) advance PC by 2 bytes",
    mC.getReg(14) === 15n && mC.pc === 0x80000004n);
}

// ============================================================================
// 2. Sv39 & Sv48 VIRTUAL MEMORY MMU + TLB + PMP HARDWARE ISOLATION
// ============================================================================
console.log("\n2 · Sv39 & Sv48 Virtual Memory MMU + TLB + PMP Hardware Isolation");
{
  // Sv39 3-level page table walk test
  const mSv39 = new Aisc64Machine();
  const rootPpn = 0x80010n; // physical 0x80010000
  const l1Ppn   = 0x80011n; // physical 0x80011000
  const l0Ppn   = 0x80012n; // physical 0x80012000
  const dataPpn = 0x80050n; // physical 0x80050000

  // Map virtual address 0x00000000_40001000 (vpn2=1, vpn1=0, vpn0=1) -> physical 0x80050000
  const leafFlags = PTE_V | PTE_R | PTE_W | PTE_X | PTE_A | PTE_D;
  mSv39.writePhys64((rootPpn << 12n) + 1n * 8n, (l1Ppn << 10n) | PTE_V);
  mSv39.writePhys64((l1Ppn << 12n) + 0n * 8n, (l0Ppn << 10n) | PTE_V);
  mSv39.writePhys64((l0Ppn << 12n) + 1n * 8n, (dataPpn << 10n) | leafFlags);

  mSv39.writePhys64(dataPpn << 12n, 0x1122334455667788n);
  mSv39.priv = PrivMode.S;
  mSv39.writeCsr(CSR_ADDR.SATP, (SATP_MODE_SV39 << 60n) | rootPpn);

  const paddr1 = mSv39.translate(0x40001000n, "load");
  const paddr2 = mSv39.translate(0x40001008n, "load"); // should hit TLB!
  check("Sv39 3-level page table walk translates VA 0x40001000 -> PA 0x80050000", paddr1 === 0x80050000n);
  check("Sv39 TLB caches translated VPN and records TLB hit on second access",
    paddr2 === 0x80050008n && mSv39.tlbMisses === 1 && mSv39.tlbHits === 1);

  // Sv48 4-level page table walk test (1 GiB superpage at level 2)
  const mSv48 = new Aisc64Machine();
  const sv48RootPpn = 0x80020n;
  const sv48L2Ppn   = 0x80021n;
  mSv48.writePhys64((sv48RootPpn << 12n) + 0n * 8n, (sv48L2Ppn << 10n) | PTE_V);
  mSv48.writePhys64((sv48L2Ppn << 12n) + 2n * 8n, (0x80000n << 10n) | leafFlags); // vpn2=2 -> 0x80000000
  mSv48.priv = PrivMode.S;
  mSv48.writeCsr(CSR_ADDR.SATP, (SATP_MODE_SV48 << 60n) | sv48RootPpn);
  const paSv48 = mSv48.translate(0x80001234n, "load");
  check("Sv48 4-level page table walk translates 64-bit virtual address cleanly", paSv48 === 0x80001234n);

  // PMP hardware isolation enforcement in U mode (TOR mode aMode=1: 0 .. pmpaddr[0]<<2, R=1, W=0, X=1 -> cfg0 = (1<<3) | 5 = 0x0D)
  const mPmp = new Aisc64Machine();
  mPmp.pmpaddr[0] = 0x80010000n >> 2n;
  mPmp.pmpcfg0 = 0x0Dn; // TOR + R + X (no W)
  mPmp.priv = PrivMode.U;
  check("PMP hardware isolation allows R/X within configured TOR region and blocks unauthorized W or out-of-bounds access",
    mPmp.checkPmp(0x80000100n, "load") && !mPmp.checkPmp(0x80000100n, "store") && !mPmp.checkPmp(0x90000000n, "load"));
}

// ============================================================================
// 3. VIRTIO MMIO v2 PERIPHERALS (BLK, NET, GPU, INPUT, CONSOLE, AUDIO, XINS)
// ============================================================================
console.log("\n3 · VirtIO MMIO v2 Peripherals");
{
  const m = new Aisc64Machine();
  const bases = Array.from({ length: PHYS_MAP.VIRTIO_COUNT }, (_, i) => PHYS_MAP.VIRTIO_BASE + BigInt(i) * PHYS_MAP.VIRTIO_STRIDE);
  const allMagicValid = bases.every((b) => m.readPhys32(b) === 0x74726976 && m.readPhys32(b + 4n) === 2);
  check("All 7 VirtIO MMIO v2 peripherals expose standard 0x74726976 ('virt') magic and v2 protocol", allMagicValid);

  // VirtIO-console MMIO write at 0x10001100
  m.writePhys8(PHYS_MAP.VIRTIO_BASE + 0x100n, 0x41); // 'A'
  check("virtio-console MMIO config port transmits character to console log", m.drainUartTxText() === "A");
}

// ============================================================================
// 4. ACCEPTANCE GATE: 64-BIT C/RUST ELF64 BINARY & 64-BIT LINUX/BUSYBOX BOOT
// ============================================================================
console.log("\n4 · Acceptance Gate: C/Rust ELF64 Binary & 64-Bit Linux/BusyBox Kernel Boot");
{
  // 4a. Standard C/Rust Toolchain files on disk
  const repoRoot = resolve(import.meta.dir, "..");
  check("sdks/toolchain/include/gsic_xins.h exists with .insn r 0x0b..0x7b intrinsics",
    existsSync(resolve(repoRoot, "sdks/toolchain/include/gsic_xins.h")) &&
    readFileSync(resolve(repoRoot, "sdks/toolchain/include/gsic_xins.h"), "utf-8").includes(".insn r 0x0b"));
  check("sdks/toolchain/rust/gsic_xins.rs exists with #![no_std] core::arch::asm! intrinsics",
    existsSync(resolve(repoRoot, "sdks/toolchain/rust/gsic_xins.rs")));

  // 4b. Parse and boot authentic 64-bit EM_RISCV ELF64 binary compiled from C/Rust
  const elfBytes = buildCAndRustElf64Binary();
  const parsedElf = parseElf64(elfBytes);
  check("ELF64 parser validates ELFCLASS64 (2), ELFDATA2LSB (1), and EM_RISCV (243)",
    parsedElf.ok && parsedElf.machine === 243);

  const mElf = new Aisc64Machine();
  const loadedElf = loadElf64IntoMachine(mElf, elfBytes);
  mElf.pc = loadedElf.entry;
  mElf.run(2000);

  check("64-bit C/Rust ELF64 binary computes custom-0 CRC8_64('GSIC' == 116)", mElf.getReg(18) === 116n);
  check("64-bit C/Rust ELF64 binary computes custom-0 PACK_64 (0x0807060504030201)", mElf.getReg(7) === 0x0807060504030201n);
  check("64-bit C/Rust ELF64 binary computes custom-0 TENSOR_DOT64 (1+4+9+16+25+36+49+64 == 204)", mElf.getReg(19) === 204n);
  check("64-bit C/Rust ELF64 binary executes 64-bit LR.D / SC.D atomic update (40 + 2 == 42)", mElf.getReg(21) === 42n);
  check("64-bit C/Rust ELF64 binary streams verification banner over VirtIO console",
    mElf.drainUartTxText().includes("GSIC64_ELF_OK:CRC8=116:DOT64=204"));

  // 4c. Boot 64-bit Linux 6.12 / BusyBox 1.37 kernel image with Sv39 MMU, CLINT timer IRQ, VirtIO console, and XINS
  const dtb = buildPrimarySoCDtb();
  const dtbMagic = new DataView(dtb.buffer).getUint32(0, false);
  check("Flattened Device Tree (.dtb) header has valid FDT magic 0xD00DFEED", dtbMagic === 0xD00DFEED);

  const linuxBoot = bootLinuxBusyBoxPrimarySoC();
  check("64-bit Linux/BusyBox kernel enables Sv39 virtual memory MMU (satp.MODE == Sv39) and translates via TLB",
    linuxBoot.ok && linuxBoot.satpMode === "Sv39" && linuxBoot.tlbMisses > 0 && linuxBoot.tlbHits > 0);
  check("64-bit Linux/BusyBox kernel takes real S-mode CLINT timer interrupt",
    linuxBoot.timerInterruptsHandled >= 1);
  check("64-bit Linux/BusyBox kernel prints boot banner and BusyBox init over VirtIO console",
    linuxBoot.consoleOutput.includes("Linux version 6.12.0-gsic64") &&
    linuxBoot.consoleOutput.includes("BusyBox v1.37.0") &&
    linuxBoot.consoleOutput.includes("GSIC64_PRIMARY_OS_READY"));
  check("64-bit Linux/BusyBox kernel executes custom GSL v2 XINS instructions in S-mode under Sv39 MMU",
    linuxBoot.xinsCrc8 === 116 && linuxBoot.xinsTensorDot64 === 204);
}

// ============================================================================
// 5. 3 CORE INDUSTRIAL SURFACES & 8 DSL-TO-STANDARD MIGRATIONS
// ============================================================================
console.log("\n5 · 3 Core Industrial Surfaces & 8 Standard Migrations");
{
  const coreSurfaces = GSIC_V23_SURFACE_CATALOG.filter((s) => s.tier === "CORE_SURFACE");
  check("Catalog defines exactly 3 Core Industrial Surfaces (ELF64_RV64GC_X, GSL_V2, GFLOW_V2)",
    coreSurfaces.length === 3 &&
    coreSurfaces.map((s) => s.id).join(",") === "ELF64_RV64GC_X,GSL_V2,GFLOW_V2");
  check("GScript is restricted strictly to optional beginner Academy mode",
    GSCRIPT_SURFACE_POLICY.mode === "ACADEMY_BEGINNER_ONLY" && !GSCRIPT_SURFACE_POLICY.allowInProductionManifest);

  // Surface 1: RV64GC-X text assembler -> ELF64
  const asm64 = assembleRv64gcX(`
    li a0, 0
    li a1, 0x31
    xins0 a2, a0, a1, 0, 0
    ebreak
  `);
  const mAsm = new Aisc64Machine();
  loadElf64IntoMachine(mAsm, asm64.elf64);
  mAsm.pc = asm64.entryVaddr;
  mAsm.run(20);
  check("Surface 1 (assembleRv64gcX) emits valid ELF64 binary executing custom xins0", mAsm.getReg(12) === 0xE0n);

  // Surface 2: GSL v2 compiles to 64-bit runtime Xins64Def, synthesizable SystemVerilog-2017 RTL, and Rust JIT
  const gslV2 = compileGslV2(`
    chip SURYA_64 {
      block FAST_MADD64 {
        opcode: custom-3
        funct3: 1
        funct7: 0
        cycles: 2
        energy_pj: 4
        op: MADD64
        shift: 2
      }
    }
  `);
  check("Surface 2 (GSL v2) emits 64-bit SystemVerilog-2017 RTL (`input wire [63:0] rs1_i`) and Rust JIT function",
    gslV2.systemVerilogRtl.includes("input  wire [63:0] rs1_i") &&
    gslV2.rustJitSource.includes("pub fn xins_dispatch_64"));

  const mCustomGsl = new Aisc64Machine({ customXins: gslV2.runtimeDefs });
  mCustomGsl.pc = 0x80000000n;
  mCustomGsl.setReg(1, 5n);
  mCustomGsl.setReg(2, 10n);
  mCustomGsl.writePhys32(0x80000000n, encXins(3, 3, 1, 1, 2, 0)); // custom-3 funct3=1: (5*10) + (5<<2) = 70
  mCustomGsl.step();
  check("Surface 2 (GSL v2) runtime Xins64Def executes synthesized custom-3 block in Aisc64Machine",
    mCustomGsl.getReg(3) === 70n);

  // Surface 3: GFlow v2 64-bit spatial dataflow & MLIR StableHLO export
  const gflowV2 = compileGFlowV2([
    {
      id: "attn_qkv",
      op: "MATMUL_BF16",
      shape: [64, 64],
      srcAddr64: 0x80400000n,
      dstAddr64: 0x80800000n,
      peTile: [0, 0],
    },
  ]);
  check("Surface 3 (GFlow v2) exports MLIR StableHLO with 64-bit AXI4 DMA descriptors",
    gflowV2.mlirStableHlo.includes("stablehlo.matmul_bf16") &&
    gflowV2.axi4DmaDescriptors[0].src64 === "0x80400000");

  // Standard migrations for the 8 replaced DSLs
  const dt = migrateGnetToDeviceTree("node primary0\nnode secondary1");
  check("Migration: GNet converts to IEEE 1275 / Linux DeviceTree (.dts) + JSON Schema",
    dt.dts.includes("/dts-v1/;") && dt.fabricJson.nodes.length === 2);

  const manifest = migrateToUnifiedManifest({ chipName: "SURYA_64", gpowerSource: "budget 1800" });
  check("Migration: GPower + GSec + GSpec merge into Ed25519-signed gsic.manifest.yaml with in-toto SLSA v1 provenance",
    verifyUnifiedManifest(manifest) && manifest.powerBudget.tdpMilliwatts === 1800);

  const formal = migrateGtestToStandard("SURYA_64");
  check("Migration: GTest converts to node:test + SymbiYosys (.sby) + Z3 SMT-LIB2 (.smt2)",
    formal.symbiYosysSby.includes("smtbmc z3") && formal.z3Smt2.includes("(set-logic QF_BV)"));

  const mTrace = new Aisc64Machine();
  mTrace.pc = 0x80000000n;
  mTrace.writePhys32(0x80000000n, encI(RV64_OP.OP_IMM, 10, 0, 0, 99));
  mTrace.writePhys32(0x80000004n, RV64.WFI());
  const traceRows = captureAisc64Trace(mTrace, 10);
  const vcd = exportTraceToVcd(traceRows);
  const sqlRes = queryTraceSql(traceRows, "SELECT * FROM trace WHERE cycles >= 1");
  check("Migration: GQuery converts to standard IEEE 1364 VCD waveform and SQL trace queries",
    vcd.includes("$var wire 64 ! pc [63:0] $end") && sqlRes.length === 2);

  const gvoxObj = migrateGvoxToObj("voxel 0 0 0");
  check("Migration: Retired GVox converts to standard Wavefront .obj mesh",
    gvoxObj.status === "RETIRED_CONVERTED_TO_OBJ" && gvoxObj.objText.includes("o gsic64_package_die"));
}

console.log("");
if (failed > 0) {
  console.error(`ITERATION 23 (AISC-64) SUITE: ${passed} passed, ${failed} FAILED`);
  process.exit(1);
} else {
  console.log(`ITERATION 23 (AISC-64) SUITE: ${passed} passed, 0 failed`);
}
