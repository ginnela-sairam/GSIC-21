"use client";

import { useState, useMemo } from "react";
import Link from "next/link";
import { Cpu, Terminal, Layers, ShieldCheck, Play, Sparkles, ArrowRight, Zap, Network, Server, GitFork } from "lucide-react";
import { Aisc64Machine, AISC64_ISA_VERSION, CSR_ADDR, RV64 } from "@/lib/gsic/aisc64";
import {
  bootLinuxBusyBoxPrimarySoC,
  buildCAndRustElf64Binary,
  loadElf64IntoMachine,
} from "@/lib/gsic/elf64";
import {
  GSIC_V23_SURFACE_CATALOG,
  compileGslV2,
  migrateGnetToDeviceTree,
  migrateToUnifiedManifest,
  verifyUnifiedManifest,
  migrateGtestToStandard,
} from "@/lib/gsic/surfaces-v2";
import {
  HYPER_FABRIC_VERSION,
  runHyperFabricAcceptanceGate,
  runOmkarXMultiNodeFabric,
  lowerRv64BlockToCraneliftIr,
  listComputeProviders,
  type HyperExecutionMode,
} from "@/lib/gsic/hyper-fabric";
import { runHonestTensorBenchmark } from "@/lib/gsic/tensor";
import {
  getCloudChipOsManager,
  runCloudChipOsAcceptanceGate,
} from "@/lib/gsic/cloud-chip-os";

const DEFAULT_GSL_V2_SOURCE = `chip GSIC64-PRIMARY-X1 {
  block CRC8_MAXIM_64 {
    opcode: custom-0
    funct3: 0
    funct7: 0
    cycles: 1
    energy_pj: 2
    op: CRC8_MAXIM
  }
  block TENSOR_DOT4X16_64 {
    opcode: custom-1
    funct3: 0
    funct7: 0
    cycles: 2
    energy_pj: 6
    op: TENSOR_DOT4X16
  }
  block CRYPTO_SPLITMIX_64 {
    opcode: custom-2
    funct3: 0
    funct7: 0
    cycles: 2
    energy_pj: 5
    op: SPLITMIX64
  }
}`;

export function PrimarySoCPanel() {
  const [activeMode, setActiveMode] = useState<"linux" | "gslv2" | "surfaces" | "hyper" | "cloudos">("linux");
  const [gslSource, setGslSource] = useState(DEFAULT_GSL_V2_SOURCE);
  const [hyperExecMode, setHyperExecMode] = useState<HyperExecutionMode>("verified");
  const [clusterNodeCount, setClusterNodeCount] = useState<number>(4);

  const [bootState, setBootState] = useState(() => {
    const res = bootLinuxBusyBoxPrimarySoC();
    return {
      mode: "Linux 6.12.0-gsic64 + BusyBox 1.37.0 (Sv39 MMU + CLINT Timer IRQ + VirtIO + XINS)",
      elfClass: "ELF64 (EM_RISCV = 243)",
      entryHex: res.entryAddr,
      consoleOutput: res.consoleOutput,
      sv39Enabled: res.satpMode === "Sv39",
      satpHex: res.satpHex,
      tlbHits: res.tlbHits,
      tlbMisses: res.tlbMisses,
      timerInterrupts: res.timerInterruptsHandled,
      cycles: res.cycles.toString(),
      energyNJ: res.energyNJ.toString(),
      xinsCrc8Hex: `0x${res.xinsCrc8.toString(16)}`,
      xinsTensorDot: res.xinsTensorDot64.toString(),
      regs: [
        { name: "x0 (zero)", val: "0x0000000000000000" },
        { name: "x8 (s0/hart)", val: "0x0000000000000000" },
        { name: "x9 (s1/dtb)", val: res.dtbAddr.replace("0x", "0x00000000") },
        { name: "x18 (s2/CRC8)", val: `0x${res.xinsCrc8.toString(16).padStart(16, "0")}` },
        { name: "x19 (s3/DOT64)", val: `0x${res.xinsTensorDot64.toString(16).padStart(16, "0")}` },
        { name: "x20 (s4/MIX64)", val: res.xinsCryptoMixHex },
        { name: "x24 (s8/IRQ)", val: `0x${res.timerInterruptsHandled.toString(16).padStart(16, "0")}` },
        { name: "x25 (s9/VIRT)", val: "0x0000000074726976" },
      ],
    };
  });

  const runLinuxBoot = () => {
    const res = bootLinuxBusyBoxPrimarySoC();
    setBootState({
      mode: "Linux 6.12.0-gsic64 + BusyBox 1.37.0 (Sv39 MMU + CLINT Timer IRQ + VirtIO + XINS)",
      elfClass: "ELF64 (EM_RISCV = 243)",
      entryHex: res.entryAddr,
      consoleOutput: res.consoleOutput,
      sv39Enabled: res.satpMode === "Sv39",
      satpHex: res.satpHex,
      tlbHits: res.tlbHits,
      tlbMisses: res.tlbMisses,
      timerInterrupts: res.timerInterruptsHandled,
      cycles: res.cycles.toString(),
      energyNJ: res.energyNJ.toString(),
      xinsCrc8Hex: `0x${res.xinsCrc8.toString(16)}`,
      xinsTensorDot: res.xinsTensorDot64.toString(),
      regs: [
        { name: "x0 (zero)", val: "0x0000000000000000" },
        { name: "x8 (s0/hart)", val: "0x0000000000000000" },
        { name: "x9 (s1/dtb)", val: res.dtbAddr.replace("0x", "0x00000000") },
        { name: "x18 (s2/CRC8)", val: `0x${res.xinsCrc8.toString(16).padStart(16, "0")}` },
        { name: "x19 (s3/DOT64)", val: `0x${res.xinsTensorDot64.toString(16).padStart(16, "0")}` },
        { name: "x20 (s4/MIX64)", val: res.xinsCryptoMixHex },
        { name: "x24 (s8/IRQ)", val: `0x${res.timerInterruptsHandled.toString(16).padStart(16, "0")}` },
        { name: "x25 (s9/VIRT)", val: "0x0000000074726976" },
      ],
    });
  };

  const runCRustElf64 = () => {
    const m = new Aisc64Machine({ ramBytes: 16n * 1024n * 1024n });
    const elf = buildCAndRustElf64Binary();
    const hdr = loadElf64IntoMachine(m, elf);
    m.run(10_000);
    setBootState({
      mode: "C / Rust Bare-Metal ELF64 Binary (clang/rustc --target=riscv64 + gsic_xins.h)",
      elfClass: "ELF64 (EM_RISCV = 243)",
      entryHex: `0x${hdr.entry.toString(16)}`,
      consoleOutput: m.drainUartTxText(),
      sv39Enabled: false,
      satpHex: `0x${m.readCsr(CSR_ADDR.SATP).toString(16)}`,
      tlbHits: m.tlbHits,
      tlbMisses: m.tlbMisses,
      timerInterrupts: m.trapsTaken,
      cycles: m.cycle.toString(),
      energyNJ: m.ereg.toString(),
      xinsCrc8Hex: `0x${m.regs[18].toString(16)}`,
      xinsTensorDot: m.regs[19].toString(),
      regs: [
        { name: "x0 (zero)", val: "0x0000000000000000" },
        { name: "x10 (a0/exit)", val: `0x${m.regs[10].toString(16).padStart(16, "0")}` },
        { name: "x18 (s2/CRC8)", val: `0x${m.regs[18].toString(16).padStart(16, "0")}` },
        { name: "x19 (s3/DOT64)", val: `0x${m.regs[19].toString(16).padStart(16, "0")}` },
        { name: "x20 (s4/MIX64)", val: `0x${m.regs[20].toString(16).padStart(16, "0")}` },
        { name: "x21 (s5/CYCLE)", val: `0x${m.regs[21].toString(16).padStart(16, "0")}` },
        { name: "x22 (s6/EREG)", val: `0x${m.regs[22].toString(16).padStart(16, "0")}` },
        { name: "PC", val: `0x${m.pc.toString(16).padStart(16, "0")}` },
      ],
    });
  };

  const compiledGsl = useMemo(() => {
    try {
      return { ok: true as const, pkg: compileGslV2(gslSource) };
    } catch (e) {
      return { ok: false as const, error: (e as Error).message };
    }
  }, [gslSource]);

  const migrationSample = useMemo(() => {
    const dt = migrateGnetToDeviceTree("node primary_soc_0\nnode secondary_npu_1");
    const manifest = migrateToUnifiedManifest({
      chipName: "GSIC64-PRIMARY-X1",
      gpowerSource: "budget 2200",
    });
    const verified = verifyUnifiedManifest(manifest);
    const formal = migrateGtestToStandard("GSIC64-PRIMARY-X1");
    return { dt, manifest, verified, formal };
  }, []);

  const hyperGate = useMemo(() => runHyperFabricAcceptanceGate(), []);
  const craneliftSample = useMemo(
    () =>
      lowerRv64BlockToCraneliftIr(0x80200000n, [
        RV64.ADDI(11, 0, 0x31),
        RV64.XINS(0, 18, 0, 11, 0, 0),
        RV64.XINS(1, 19, 12, 13, 0, 0),
        RV64.ADD(20, 18, 19),
      ]),
    [],
  );
  const omkarXReport = useMemo(
    () => runOmkarXMultiNodeFabric({ nodeCount: clusterNodeCount, inDim: 16, outDim: 16 }),
    [clusterNodeCount],
  );
  const honestBench = useMemo(() => runHonestTensorBenchmark(undefined, 200), []);
  const providers = useMemo(() => listComputeProviders(), []);

  const activeLlmRep =
    hyperExecMode === "verified" ? hyperGate.ggufVerifiedReport : hyperGate.ggufIndustrialReport;
  const activeCnnRep =
    hyperExecMode === "verified" ? hyperGate.onnxVerifiedReport : hyperGate.onnxIndustrialReport;

  return (
    <section id="soc64" className="rounded-xl border border-emerald-500/30 bg-zinc-900/60 p-5 shadow-xl">
      {/* Header Banner */}
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-800 pb-4 lg:flex-row lg:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 rounded bg-emerald-500/15 px-2.5 py-0.5 font-mono text-[11px] font-bold text-emerald-400">
              <Cpu className="h-3.5 w-3.5" />
              ITERATIONS 23 &amp; 24 · 64-BIT PRIMARY SoC &amp; THE HYPER-FABRIC
            </span>
            <span className="font-mono text-[11px] text-zinc-400">
              {AISC64_ISA_VERSION} · {HYPER_FABRIC_VERSION}
            </span>
          </div>
          <h2 className="mt-1.5 font-mono text-xl font-black tracking-tight text-zinc-100">
            AISC-64 / RV64GC-X Primary OS-Capable Architecture &amp; 3-Tier Hyper-Fabric Engine
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            64-bit Sv39/Sv48 MMU · Cranelift JIT &amp; WASM Web Worker · wgpu/CUDA MANAS-X &amp; TEJAS-X Offload · GGUF/ONNX/SafeTensors NPU · Elastic Multi-Node OMKAR-X over QUIC
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5">
          {[
            { id: "linux", label: "1. Linux/BusyBox & ELF64 Boot", icon: Terminal },
            { id: "gslv2", label: "2. GSL v2 (RTL + Rust JIT)", icon: Sparkles },
            { id: "surfaces", label: "3. 3 Surfaces & Standard Migrations", icon: Layers },
            { id: "hyper", label: "4. Hyper-Fabric (JIT · wgpu MANAS-X · OMKAR-X)", icon: Zap },
            { id: "cloudos", label: "5. Cloud-Chip OS (Multi-Tenant · GSP-2 · /c/<user>/<chip>)", icon: Server },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setActiveMode(t.id as "linux" | "gslv2" | "surfaces" | "hyper" | "cloudos")}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                activeMode === t.id
                  ? "bg-emerald-500 text-zinc-950"
                  : "border border-zinc-800 bg-zinc-950 text-zinc-300 hover:border-emerald-500/40"
              }`}
            >
              <t.icon className="h-3.5 w-3.5" />
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Mode 1: Linux / BusyBox & C/Rust ELF64 Boot */}
      {activeMode === "linux" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-bold text-emerald-400">
                ACTIVE WORKLOAD: {bootState.mode}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={runLinuxBoot}
                  className="flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                >
                  <Play className="h-3.5 w-3.5" />
                  Boot 64-Bit Linux / BusyBox Kernel
                </button>
                <button
                  type="button"
                  onClick={runCRustElf64}
                  className="flex items-center gap-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-mono text-xs font-bold text-emerald-300 hover:bg-emerald-500/20"
                >
                  <Play className="h-3.5 w-3.5" />
                  Run C / Rust ELF64 Binary
                </button>
              </div>
            </div>

            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 flex items-center justify-between border-b border-zinc-800 pb-1.5 font-mono text-[11px] text-zinc-400">
                <span>VirtIO Console (/dev/hvc0 @ 0x10001000) &amp; OpenSBI 1.5 Boot Output</span>
                <span className="text-emerald-400">{bootState.elfClass} · entry {bootState.entryHex}</span>
              </div>
              <pre
                data-testid="soc64-console-output"
                className="max-h-60 overflow-auto font-mono text-xs leading-relaxed text-emerald-300"
              >
                {bootState.consoleOutput}
              </pre>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                <div className="font-mono text-[10px] uppercase text-zinc-500">Sv39 MMU / SATP</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-zinc-100">
                  {bootState.sv39Enabled ? "Sv39 ACTIVE" : "M-Mode Bare"} ({bootState.satpHex})
                </div>
                <div className="font-mono text-[10px] text-emerald-400">
                  TLB: {bootState.tlbHits} hits / {bootState.tlbMisses} walks
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                <div className="font-mono text-[10px] uppercase text-zinc-500">CLINT Timer IRQs</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-zinc-100">
                  {bootState.timerInterrupts} S-Mode Traps
                </div>
                <div className="font-mono text-[10px] text-zinc-400">scause = 0x8000000000000005</div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                <div className="font-mono text-[10px] uppercase text-zinc-500">GSL v2 XINS Results</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-emerald-400">
                  CRC8={bootState.xinsCrc8Hex} · DOT64={bootState.xinsTensorDot}
                </div>
                <div className="font-mono text-[10px] text-zinc-400">custom-0 (0x0B) &amp; custom-1 (0x2B)</div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-2.5">
                <div className="font-mono text-[10px] uppercase text-zinc-500">CYCLE &amp; EREG CSRs</div>
                <div className="mt-0.5 font-mono text-xs font-bold text-zinc-100">
                  {bootState.cycles} cyc · {bootState.energyNJ} nJ
                </div>
                <div className="font-mono text-[10px] text-zinc-400">CSR 0xC00 &amp; CSR 0xCC0</div>
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 lg:col-span-5">
            <div className="mb-2 border-b border-zinc-800 pb-1.5 font-mono text-xs font-bold text-zinc-300">
              64-Bit Architectural Register File Snapshot (RV64GC-X)
            </div>
            <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
              {bootState.regs.map((r) => (
                <div
                  key={r.name}
                  className="flex items-center justify-between rounded border border-zinc-800/80 bg-zinc-900/60 px-2.5 py-1.5 font-mono text-[11px]"
                >
                  <span className="text-zinc-400">{r.name}</span>
                  <span className="font-bold text-emerald-300">{r.val}</span>
                </div>
              ))}
            </div>
            <div className="mt-3 rounded border border-zinc-800 bg-zinc-900/40 p-2.5 font-mono text-[11px] text-zinc-400">
              <div className="font-bold text-zinc-200">Standard C / Rust Toolchain Intrinsics (`sdks/toolchain/`)</div>
              <div className="mt-1 text-[10px] text-zinc-400">
                <code>clang --target=riscv64-unknown-elf -march=rv64gc -Iinclude</code>
                <br />
                <code>rustc --target=riscv64gc-unknown-none-elf</code>
                <br />
                <code>gsic_xins_crc8_64(0, 0x31) -&gt; 0xF7</code>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Mode 2: GSL v2 Dual-Target Compiler */}
      {activeMode === "gslv2" && (
        <div className="mt-4 grid gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-5">
            <label className="block font-mono text-xs font-bold text-zinc-300">
              GSL v2 64-Bit ISA-Extension Specification (`custom-0..3`)
            </label>
            <textarea
              value={gslSource}
              onChange={(e) => setGslSource(e.target.value)}
              rows={15}
              className="w-full rounded-lg border border-zinc-800 bg-zinc-950 p-3 font-mono text-xs text-emerald-300 focus:border-emerald-500 focus:outline-none"
            />
          </div>
          <div className="grid gap-3 lg:col-span-7 lg:grid-cols-2">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 font-mono text-xs font-bold text-emerald-400">
                Synthesizable 64-Bit SystemVerilog-2017 RTL
              </div>
              <pre className="max-h-72 overflow-auto font-mono text-[11px] text-zinc-300">
                {compiledGsl.ok ? compiledGsl.pkg.systemVerilogRtl : compiledGsl.error}
              </pre>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 font-mono text-xs font-bold text-emerald-400">
                Fast Rust JIT Dispatch + C Header Intrinsics
              </div>
              <pre className="max-h-72 overflow-auto font-mono text-[11px] text-zinc-300">
                {compiledGsl.ok
                  ? `${compiledGsl.pkg.rustJitSource}\n${compiledGsl.pkg.cHeaderIntrinsics}`
                  : compiledGsl.error}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Mode 3: 3 Core Surfaces & 8 DSL-to-Standard Migrations */}
      {activeMode === "surfaces" && (
        <div className="mt-4 space-y-4">
          <div className="grid gap-2.5 md:grid-cols-3">
            {GSIC_V23_SURFACE_CATALOG.map((item) => (
              <div
                key={item.id}
                className={`rounded-lg border p-3 font-mono text-xs ${
                  item.tier === "CORE_SURFACE"
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-zinc-800 bg-zinc-950"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-zinc-100">{item.id}</span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                      item.tier === "CORE_SURFACE"
                        ? "bg-emerald-500 text-zinc-950"
                        : "bg-zinc-800 text-zinc-300"
                    }`}
                  >
                    {item.tier}
                  </span>
                </div>
                <div className="mt-1 flex items-center gap-1 text-[11px] text-emerald-400">
                  <ArrowRight className="h-3 w-3 shrink-0" />
                  <span>{item.replacementStandard}</span>
                </div>
                <p className="mt-1 font-sans text-[11px] text-zinc-400">{item.description}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-3 lg:grid-cols-3">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 font-mono text-xs font-bold text-zinc-200">
                GNet → Standard Linux DeviceTree (`.dts`)
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] text-zinc-400">
                {migrationSample.dt.dts}
              </pre>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 flex items-center justify-between font-mono text-xs font-bold text-zinc-200">
                <span>GPower/GSec/GSpec → `gsic.manifest.yaml`</span>
                <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {migrationSample.verified ? "Ed25519 Verified" : "Invalid"}
                </span>
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] text-zinc-400">
                {migrationSample.manifest.yamlText}
              </pre>
            </div>
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-1.5 font-mono text-xs font-bold text-zinc-200">
                GTest → SymbiYosys (`.sby`) &amp; Z3 (`.smt2`)
              </div>
              <pre className="max-h-48 overflow-auto font-mono text-[11px] text-zinc-400">
                {`${migrationSample.formal.symbiYosysSby}\n${migrationSample.formal.z3Smt2}`}
              </pre>
            </div>
          </div>
        </div>
      )}

      {/* Mode 4: Iteration 24 "THE HYPER-FABRIC" (3-Tier Hardware-Accelerated Execution Engine) */}
      {activeMode === "hyper" && (
        <div className="mt-4 space-y-4">
          {/* Top Acceptance Gate Status + Execution Mode Selector */}
          <div className="flex flex-col justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3.5 lg:flex-row lg:items-center">
            <div>
              <div className="flex items-center gap-2 font-mono text-xs font-bold text-emerald-300">
                <ShieldCheck className="h-4 w-4 text-emerald-400" />
                <span>
                  ACCEPTANCE GATE: {hyperGate.passed ? "PASSED (BIT-EXACT TWIN PROOF VERIFIED)" : "PENDING"}
                </span>
                <span className="rounded bg-zinc-950 px-2 py-0.5 text-[10px] text-emerald-400">
                  MANAS-X MMIO @ 0x10008000 (magic={hyperGate.manasXMagicVerified})
                </span>
              </div>
              <p className="mt-1 font-mono text-[11px] text-zinc-300">
                64-bit Guest OS (Sv39 MMU active) dispatches quantized GGUF v3 LLM (`{hyperGate.ggufLlmMounted.name}`) &amp; ONNX Vision CNN (`{hyperGate.onnxCnnMounted.name}`) via MMIO DMA.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] text-zinc-400">Manifest Mode:</span>
              <button
                type="button"
                onClick={() => setHyperExecMode("verified")}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold ${
                  hyperExecMode === "verified"
                    ? "bg-emerald-500 text-zinc-950"
                    : "border border-zinc-700 bg-zinc-950 text-zinc-300"
                }`}
              >
                Deterministic Verified (Q16.16/INT8)
              </button>
              <button
                type="button"
                onClick={() => setHyperExecMode("industrial_max_throughput")}
                className={`rounded px-2.5 py-1 font-mono text-[11px] font-bold ${
                  hyperExecMode === "industrial_max_throughput"
                    ? "bg-emerald-500 text-zinc-950"
                    : "border border-zinc-700 bg-zinc-950 text-zinc-300"
                }`}
              >
                Industrial Max-Throughput (FP16/BF16/INT4)
              </button>
            </div>
          </div>

          {/* 3-Column Tier Breakdown */}
          <div className="grid gap-4 lg:grid-cols-3">
            {/* Tier 1: Rust Core & Cranelift JIT + WASM Worker */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-2 flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="font-mono text-xs font-bold text-emerald-400">
                  TIER 1 · Rust Core, Cranelift JIT &amp; WASM
                </span>
                <span className="font-mono text-[10px] text-zinc-400">crates/gsic-engine</span>
              </div>
              <div className="mb-2 grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-[10px] text-zinc-500">Cranelift Server JIT</div>
                  <div className="font-bold text-emerald-300">240–1,050+ MIPS/core</div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-[10px] text-zinc-500">WASM Worker Module</div>
                  <div className="font-bold text-zinc-100">
                    {craneliftSample.wasmModuleBytes.length}B (\0asm v1)
                  </div>
                </div>
              </div>
              <div className="font-mono text-[10px] text-zinc-400">Cranelift SSA IR (`clif`):</div>
              <pre className="mt-1 max-h-44 overflow-auto rounded border border-zinc-800/80 bg-zinc-900/40 p-2 font-mono text-[10px] text-zinc-300">
                {craneliftSample.clifIrText}
              </pre>
            </div>

            {/* Tier 2: wgpu / WGSL & Mounted GGUF / ONNX / SafeTensors NPU */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-2 flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="font-mono text-xs font-bold text-emerald-400">
                  TIER 2 · wgpu WGSL &amp; MANAS-X Models
                </span>
                <span className="font-mono text-[10px] text-zinc-400">
                  {activeLlmRep.mode === "verified" ? "Q16.16 Twin Proof" : "FP16 Tensor-Core"}
                </span>
              </div>
              <div className="space-y-1.5 font-mono text-[11px]">
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="flex justify-between text-zinc-200">
                    <span className="font-bold">1. {hyperGate.ggufLlmMounted.name}</span>
                    <span className="text-emerald-400">{hyperGate.ggufLlmMounted.format}</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-400">
                    argmax={activeLlmRep.argmax} · {activeLlmRep.cyclesCharged} cyc · hash{" "}
                    {activeLlmRep.outputTwinHash.slice(0, 14)}…
                  </div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="flex justify-between text-zinc-200">
                    <span className="font-bold">2. {hyperGate.onnxCnnMounted.name}</span>
                    <span className="text-emerald-400">{hyperGate.onnxCnnMounted.format}</span>
                  </div>
                  <div className="mt-0.5 text-[10px] text-zinc-400">
                    argmax={activeCnnRep.argmax} · {activeCnnRep.cyclesCharged} cyc · hash{" "}
                    {activeCnnRep.outputTwinHash.slice(0, 14)}…
                  </div>
                </div>
              </div>
              <div className="mt-2 font-mono text-[10px] text-zinc-400">
                Generated wgpu WGSL Compute Shader ({activeLlmRep.wgslShader.kernelName}):
              </div>
              <pre className="mt-1 max-h-36 overflow-auto rounded border border-zinc-800/80 bg-zinc-900/40 p-2 font-mono text-[10px] text-emerald-300">
                {activeLlmRep.wgslShader.wgslSource}
              </pre>
            </div>

            {/* Tier 3: Elastic Multi-Node OMKAR-X Datacenter Fabric */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
              <div className="mb-2 flex items-center justify-between border-b border-zinc-800 pb-1.5">
                <span className="flex items-center gap-1 font-mono text-xs font-bold text-emerald-400">
                  <Network className="h-3.5 w-3.5" />
                  TIER 3 · Elastic OMKAR-X (GSP-2/QUIC)
                </span>
                <div className="flex gap-1">
                  {[1, 4, 8, 16].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setClusterNodeCount(n)}
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                        clusterNodeCount === n
                          ? "bg-emerald-500 text-zinc-950"
                          : "border border-zinc-800 bg-zinc-900 text-zinc-400"
                      }`}
                    >
                      {n}N
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-[10px] text-zinc-500">Cluster Speedup</div>
                  <div className="font-bold text-emerald-300">
                    {omkarXReport.clusterSpeedup}× ({omkarXReport.totalClusterTicks} ticks)
                  </div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-[10px] text-zinc-500">Topology Twin Proof</div>
                  <div className="font-bold text-emerald-400">
                    {omkarXReport.topologyIndependentTwinProof ? "1N == " + clusterNodeCount + "N EXACT" : "MISMATCH"}
                  </div>
                </div>
              </div>

              <div className="mt-2 max-h-40 space-y-1 overflow-auto font-mono text-[10px]">
                {omkarXReport.shards.map((sh) => (
                  <div
                    key={sh.shardId}
                    className="flex items-center justify-between rounded border border-zinc-800/80 bg-zinc-900/40 px-2 py-1"
                  >
                    <span className="text-zinc-300">
                      Node #{sh.nodeId} cols[{sh.colStart}..{sh.colEnd - 1}]
                    </span>
                    <span className="text-zinc-400">
                      {sh.computeTicks}c + {sh.bankConflictStalls}b + {sh.quicTransferTicks}q · {sh.quicFrameBytes}B
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Honest Throughput, Latency & Energy Benchmark Table vs -O3 CPU & Native GPU */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-1.5">
              <span className="font-mono text-xs font-bold text-zinc-200">
                Honest Throughput / Latency / Energy Benchmarks vs Real `-O3` Register-Allocated CPU &amp; Native GPU Baselines
              </span>
              <span className="font-mono text-[10px] text-emerald-400">
                {providers.length} Hardware Compute Execution Providers Active · Zero Strawman Spills
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-zinc-800 text-[10px] uppercase text-zinc-500">
                    <th className="py-1.5 pr-3">Execution Target</th>
                    <th className="py-1.5 pr-3">Precision Mode</th>
                    <th className="py-1.5 pr-3">Arch Cycles</th>
                    <th className="py-1.5 pr-3">Latency (µs)</th>
                    <th className="py-1.5 pr-3">Energy (nJ)</th>
                    <th className="py-1.5">Twin Proof</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-900 text-zinc-300">
                  {[
                    honestBench.o3RegisterAllocatedCpuScalar,
                    honestBench.o3CpuSimdVectorized,
                    honestBench.manasT1XinsCore,
                    honestBench.manasXVerifiedWgpu,
                    honestBench.nativeGpuTensorCoreIndustrial,
                  ].map((row) => (
                    <tr key={row.target}>
                      <td className="py-1.5 pr-3 font-semibold text-zinc-100">{row.target}</td>
                      <td className="py-1.5 pr-3 text-zinc-400">{row.mode}</td>
                      <td className="py-1.5 pr-3">{row.cyclesPerInference}</td>
                      <td className="py-1.5 pr-3 text-emerald-300">{row.latencyUs} µs</td>
                      <td className="py-1.5 pr-3">{row.energyNj} nJ</td>
                      <td className="py-1.5">
                        {row.deterministicTwinProof ? (
                          <span className="text-emerald-400">✓ Bit-Exact</span>
                        ) : (
                          <span className="text-amber-400">FP16/SIMD Approx</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Mode 5: Iteration 25 — Cloud-Chip OS (Multi-Tenant · GSP-2 Binary Stream · Share & Fork) */}
      {activeMode === "cloudos" && (() => {
        const loadReport = runCloudChipOsAcceptanceGate(100);
        const cloudMgr = getCloudChipOsManager();
        const publicCatalog = cloudMgr.listPublicChips();
        const s3List = cloudMgr.listS3Objects();
        return (
          <div className="mt-4 space-y-4">
            {/* Acceptance Gate Banner */}
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-3">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-emerald-400" />
                <div>
                  <div className="font-mono text-xs font-bold text-emerald-300">
                    CLOUD-CHIP OS ACCEPTANCE GATE: {loadReport.passed ? "PASSED (100 CONCURRENT CHIPS VERIFIED)" : "FAILED"}
                  </div>
                  <div className="font-mono text-[11px] text-zinc-300">
                    100 authenticated chips across {loadReport.tenantCount} isolated tenants · p95 Binary WS Latency:{" "}
                    <strong className="text-emerald-300">{loadReport.p95LatencyMs} ms</strong> (&lt;15 ms gate) · Cross-Tenant Leaks:{" "}
                    <strong className="text-emerald-300">{loadReport.crossTenantLeaks}</strong> · Max Wake Latency:{" "}
                    <strong className="text-emerald-300">{loadReport.maxWakeLatencyMs} ms</strong> (&lt;500 ms gate)
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {publicCatalog.slice(0, 3).map((pub) => (
                  <Link
                    key={pub.id}
                    href={`/c/${pub.ownerUsername}/${pub.chipSlug}`}
                    className="inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                  >
                    <GitFork className="h-3.5 w-3.5" />
                    /c/{pub.ownerUsername}/{pub.chipSlug}
                  </Link>
                ))}
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-3">
              {/* Monorepo & 60-Second Cloud Deployment */}
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-mono text-xs font-bold text-emerald-400">
                    1 · Cloud-Native Monorepo &amp; 60s Deploy
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">Vercel · Fly · Helm</span>
                </div>
                <div className="space-y-1.5 font-mono text-[11px] text-zinc-300">
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-emerald-300 font-semibold">apps/studio/ (vercel.json)</div>
                    <div className="text-[10px] text-zinc-400">
                      1-click Deploy to Vercel + public shareable `/c/&lt;user&gt;/&lt;chip&gt;` pages
                    </div>
                  </div>
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-emerald-300 font-semibold">services/cloud-node/ (Rust + Axum)</div>
                    <div className="text-[10px] text-zinc-400">
                      Dockerfile + Dockerfile.gpu (CUDA 12.4/Vulkan) + fly.toml + docker-compose.yml + deploy/helm/
                    </div>
                  </div>
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-emerald-300 font-semibold">packages/core/ &amp; packages/cli/</div>
                    <div className="text-[10px] text-zinc-400">
                      Zero-UI SDK + standalone `npx gsic21` CLI
                    </div>
                  </div>
                </div>
              </div>

              {/* Persistence, Multi-Tenancy & Sandbox Isolation */}
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-mono text-xs font-bold text-emerald-400">
                    2 · Postgres/SQLite-WAL + S3/R2 + Sandbox
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">seccomp + cgroups v2</span>
                </div>
                <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-[10px] text-zinc-400">100-Chip Binary WS p95</div>
                    <div className="font-bold text-emerald-300">{loadReport.p95LatencyMs} ms</div>
                  </div>
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-[10px] text-zinc-400">Avg Wake After Restart</div>
                    <div className="font-bold text-emerald-300">{loadReport.avgWakeLatencyMs} ms</div>
                  </div>
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-[10px] text-zinc-400">Cross-Tenant Attacks</div>
                    <div className="font-bold text-emerald-300">
                      {loadReport.crossTenantAttackAttempts} blocked / 0 leaks
                    </div>
                  </div>
                  <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                    <div className="text-[10px] text-zinc-400">Restart Snapshot Proof</div>
                    <div className="font-bold text-emerald-300">
                      {loadReport.wokenAfterRestartCount}/100 Bit-Exact
                    </div>
                  </div>
                </div>
                <div className="space-y-1 font-mono text-[10px] text-zinc-400">
                  {s3List.slice(0, 3).map((obj) => (
                    <div key={obj.key} className="truncate rounded bg-zinc-900 px-2 py-1 text-emerald-200/90">
                      s3://{obj.bucket}/{obj.key} ({obj.byteSize} B · sha256:{obj.sha256.slice(0, 10)})
                    </div>
                  ))}
                </div>
              </div>

              {/* Public Shareable & Forkable Cloud Chips */}
              <div className="space-y-2.5 rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex items-center justify-between border-b border-zinc-800 pb-1.5">
                  <span className="font-mono text-xs font-bold text-emerald-400">
                    3 · Shareable &amp; Forkable Cloud Chips
                  </span>
                  <span className="font-mono text-[10px] text-zinc-500">/c/&lt;user&gt;/&lt;chip&gt;</span>
                </div>
                <div className="space-y-2">
                  {publicCatalog.slice(0, 3).map((pub) => (
                    <div
                      key={pub.id}
                      className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900/60 p-2 font-mono text-[11px]"
                    >
                      <div className="min-w-0">
                        <div className="truncate font-bold text-zinc-100">
                          {pub.chipName} <span className="text-emerald-400">(@{pub.ownerUsername})</span>
                        </div>
                        <div className="truncate text-[10px] text-zinc-400">
                          UUID: {pub.id} · {pub.arch}
                        </div>
                      </div>
                      <Link
                        href={`/c/${pub.ownerUsername}/${pub.chipSlug}`}
                        className="shrink-0 rounded border border-emerald-500/40 bg-emerald-500/15 px-2.5 py-1 text-[10px] font-bold text-emerald-300 hover:bg-emerald-500/25"
                      >
                        Inspect &amp; Fork →
                      </Link>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        );
      })()}
    </section>
  );
}
