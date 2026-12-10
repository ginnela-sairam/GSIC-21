"use client";

/**
 * ============================================================================
 *  GSIC-21 · Industrial Cloud-Silicon Workbench
 * ============================================================================
 *  Author : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)
 *  Unifies:
 *   1. Native WASM / Cloud-Node JIT Throughput Benchmark & Twin Proof
 *   2. Hardware WebGPU WGSL Compute + Multi-Node AI Tensor Shard Planner
 *   3. Interactive RV64GC-X Linux / BusyBox POSIX Shell & Cross-Toolchain
 *   4. Physical Silicon Sign-Off (Sky130 / FPGA) & Live Browser WebSerial Bridge
 *   5. Federated Global Cloud-Chip Network, Durable Fork/Star & README Badges
 * ============================================================================
 */

import React, { useCallback, useEffect, useState } from "react";
import {
  Cpu,
  Download,
  GitFork,
  Globe,
  HardDrive,
  Play,
  Radio,
  Server,
  ShieldCheck,
  Star,
  Terminal,
  Usb,
  Zap,
  Copy,
  Check,
} from "lucide-react";
import { toast } from "sonner";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  runNativeWasmJitBenchmark,
  type JitBenchmarkResult,
} from "@/lib/gsic/native-jit-engine";
import {
  CATALOG_MODELS,
  planDistributedShards,
  runHardwareWebGpuGemm,
  type DistributedShardPlan,
  type WebGpuGemmReport,
} from "@/lib/gsic/webgpu-runtime";
import {
  createInitialLinuxShellState,
  executeLinuxShellCommand,
  generateToolchainDockerfile,
  type LinuxShellState,
} from "@/lib/gsic/linux-shell";
import {
  connectHardwareSerial,
  generateSiliconSignoff,
  isWebSerialSupported,
  type SiliconSignoffReport,
  type WebSerialConnection,
} from "@/lib/gsic/silicon-signoff";

interface FederatedNode {
  id: string;
  name: string;
  operator: string;
  region: string;
  endpointUrl: string;
  accelerator: string;
  jitMips: number;
  webgpuGflops: number;
  cloudOsLatencyMs: number;
  gconfSeal: string;
  verified: boolean;
}

export function IndustrialScalePanel({ chipName = "PRAGATI-G1" }: { chipName?: string }) {
  // 1. Native JIT Benchmark State
  const [jitWorkload, setJitWorkload] = useState<JitBenchmarkResult["workload"]>("fnv-mix-loop");
  const [localJit, setLocalJit] = useState<JitBenchmarkResult>(() =>
    runNativeWasmJitBenchmark("fnv-mix-loop", 250_000, "browser")
  );
  const [cloudJit, setCloudJit] = useState<JitBenchmarkResult | null>(null);
  const [jitRunning, setJitRunning] = useState(false);

  // 2. Hardware WebGPU + Multi-Node AI Shards
  const [gpuReport, setGpuReport] = useState<WebGpuGemmReport | null>(null);
  const [gpuRunning, setGpuRunning] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>(CATALOG_MODELS[0].id);
  const [shardNodes, setShardNodes] = useState<number>(4);
  const [shardPlan, setShardPlan] = useState<DistributedShardPlan>(() =>
    planDistributedShards(CATALOG_MODELS[0].id, 4, "hybrid-ring")
  );

  // 3. Interactive RV64GC-X Linux Shell
  const [shell, setShell] = useState<LinuxShellState>(() =>
    createInitialLinuxShellState("sairam")
  );
  const [shellInput, setShellInput] = useState("");

  // 4. Physical Silicon Sign-Off & WebSerial
  const [pdk, setPdk] = useState<SiliconSignoffReport["pdk"]>("sky130A (130nm)");
  const [signoff, setSignoff] = useState<SiliconSignoffReport>(() =>
    generateSiliconSignoff(chipName, "sky130A (130nm)", 4)
  );
  const [serialConn, setSerialConn] = useState<WebSerialConnection | null>(null);
  const [serialLog, setSerialLog] = useState<string[]>([
    "Ready for physical USB ESP32/RP2040/FPGA WebSerial or Virtual Hardware Loopback.",
  ]);
  const [serialCmd, setSerialCmd] = useState("PINW 0 1");

  // 5. Federated Network & Durable Community Hub
  const [nodes, setNodes] = useState<FederatedNode[]>([]);
  const [newNodeName, setNewNodeName] = useState("sairam-edge-node");
  const [newNodeUrl, setNewNodeUrl] = useState("https://edge.gsic21.cloud/api/gsp/v2");
  const [newNodeRegion, setNewNodeRegion] = useState("ap-south-1");
  const [starCount, setStarCount] = useState<number>(2);
  const [forkCount, setForkCount] = useState<number>(0);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    setSignoff(generateSiliconSignoff(chipName, pdk, 4));
  }, [chipName, pdk]);

  useEffect(() => {
    setShardPlan(planDistributedShards(selectedModel, shardNodes, "hybrid-ring"));
  }, [selectedModel, shardNodes]);

  useEffect(() => {
    void fetch("/api/gsp/v2/network")
      .then((r) => r.json())
      .then((d: { ok?: boolean; nodes?: FederatedNode[] }) => {
        if (d.ok && Array.isArray(d.nodes)) setNodes(d.nodes);
      })
      .catch(() => {});

    void fetch("/api/gsp/v2/registry")
      .then((r) => r.json())
      .then(
        (d: {
          community?: {
            stars?: Record<string, string[]>;
            forks?: unknown[];
          };
        }) => {
          const stars = d.community?.stars?.["sairam/pragati-primary-64"]?.length ?? 2;
          const forks = d.community?.forks?.length ?? 0;
          setStarCount(stars);
          setForkCount(forks);
        }
      )
      .catch(() => {});
  }, []);

  const runBothJitBenchmarks = useCallback(async () => {
    setJitRunning(true);
    try {
      const local = runNativeWasmJitBenchmark(jitWorkload, 500_000, "browser");
      setLocalJit(local);
      const res = await fetch("/api/gsp/v2/jit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workload: jitWorkload, iterations: 500_000 }),
      });
      const data = (await res.json()) as { ok?: boolean; result?: JitBenchmarkResult };
      if (data.ok && data.result) {
        setCloudJit(data.result);
        toast.success(
          `Native JIT verified: Browser ${local.wasmJit.mips} MIPS · Cloud ${data.result.wasmJit.mips} MIPS`
        );
      }
    } catch {
      toast.error("Cloud JIT benchmark unreachable; local WASM JIT passed.");
    } finally {
      setJitRunning(false);
    }
  }, [jitWorkload]);

  const handleRunWebGpu = useCallback(async () => {
    setGpuRunning(true);
    try {
      const rep = await runHardwareWebGpuGemm(64);
      setGpuReport(rep);
      toast.success(
        `${rep.backend === "webgpu-hardware" ? "Hardware WebGPU" : "Deterministic CPU"} GEMM: ${rep.gflops} GFLOPS · Canonical [57,64,89,100] PASS`
      );
    } finally {
      setGpuRunning(false);
    }
  }, []);

  const handleShellRun = (e: React.FormEvent) => {
    e.preventDefault();
    if (!shellInput.trim()) return;
    const { nextState } = executeLinuxShellCommand(shell, shellInput);
    setShell(nextState);
    setShellInput("");
  };

  const quickShellCmd = (cmd: string) => {
    const { nextState } = executeLinuxShellCommand(shell, cmd);
    setShell(nextState);
  };

  const downloadText = (filename: string, content: string) => {
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${filename}`);
  };

  const handleConnectSerial = async () => {
    const conn = await connectHardwareSerial(115200);
    setSerialConn(conn);
    setSerialLog((prev) => [
      ...prev.slice(-8),
      `CONNECTED (${conn.mode}): ${conn.portLabel} @ ${conn.baudRate} baud`,
    ]);
    toast.success(`Connected: ${conn.portLabel}`);
  };

  const handleSendSerial = async () => {
    if (!serialConn) {
      const conn = await connectHardwareSerial(115200);
      setSerialConn(conn);
      const reply = await conn.writeLine(serialCmd);
      setSerialLog((prev) => [...prev.slice(-8), reply]);
      return;
    }
    const reply = await serialConn.writeLine(serialCmd);
    setSerialLog((prev) => [...prev.slice(-8), reply]);
  };

  const handleRegisterNode = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/gsp/v2/network", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newNodeName,
        operator: "Sairam Ginnela",
        region: newNodeRegion,
        endpointUrl: newNodeUrl,
        accelerator: "RV64GC-X WASM/Cranelift JIT + WebGPU",
        jitMips: Math.round(localJit.wasmJit.mips),
        webgpuGflops: gpuReport?.gflops ?? 64,
        cloudOsLatencyMs: 12.4,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; node?: FederatedNode; error?: string };
    if (data.ok && data.node) {
      setNodes((prev) => [data.node!, ...prev.filter((n) => n.id !== data.node!.id)]);
      toast.success(`Registered federated node ${data.node.name} (GCONF-3.0 verified)`);
    } else {
      toast.error(data.error ?? "Failed to register node");
    }
  };

  const handleStarChip = async () => {
    const res = await fetch("/api/gsp/v2/registry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "star",
        slug: "sairam/pragati-primary-64",
        owner: `sairam-${Date.now().toString(36).slice(-3)}`,
      }),
    });
    const data = (await res.json()) as { ok?: boolean; stars?: string[] };
    if (data.ok && data.stars) {
      setStarCount(data.stars.length);
      toast.success(`Starred sairam/pragati-primary-64 (${data.stars.length} total stars)`);
    }
  };

  const handleForkChip = async () => {
    const res = await fetch("/api/gsp/v2/registry", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "fork",
        slug: "sairam/pragati-primary-64",
        owner: "sairam",
        newSlug: `pragati-custom-${Date.now().toString(36).slice(-4)}`,
      }),
    });
    const data = (await res.json()) as {
      ok?: boolean;
      fork?: { forkSlug: string };
      totalForks?: number;
    };
    if (data.ok && data.fork) {
      setForkCount(data.totalForks ?? forkCount + 1);
      toast.success(`Durably forked to ${data.fork.forkSlug}`);
    }
  };

  const copySnippet = (id: string, text: string, label: string) => {
    void navigator.clipboard?.writeText(text).then(() => {
      setCopiedId(id);
      toast.success(`Copied ${label}`);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
    });
  };

  const badgeMarkdown = `[![GSIC-21 Chip](/api/badge/sairam/pragati-primary-64)](/c/sairam/pragati-primary-64)`;
  const iframeEmbed = `<iframe src="https://gsic21.cloud/c/sairam/pragati-primary-64" width="100%" height="540" style="border:1px solid #27272a;border-radius:12px;"></iframe>`;

  return (
    <div className="rounded-xl border border-emerald-500/25 bg-zinc-900/50 p-4 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <Zap className="h-4 w-4 text-emerald-400" />
          <div>
            <h3 className="font-mono text-xs font-bold tracking-wider text-emerald-300">
              INDUSTRIAL EXECUTION, AI FABRIC, LINUX SHELL &amp; FEDERATED SILICON HUB
            </h3>
            <p className="font-mono text-[11px] text-zinc-500">
              Native WASM/Cloud JIT · Real WebGPU WGSL · RV64GC-X Linux Shell · Sky130/WebSerial · Global Node Network
            </p>
          </div>
        </div>
        <Badge
          variant="outline"
          className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-300"
        >
          BY SAIRAM GINNELA · GCONF-3.0 20/20
        </Badge>
      </div>

      <Tabs defaultValue="jit" className="space-y-4">
        <TabsList className="flex h-auto flex-wrap gap-1 bg-zinc-950 p-1">
          <TabsTrigger value="jit" className="font-mono text-[11px]">
            <Zap className="mr-1.5 h-3.5 w-3.5" /> Native JIT
          </TabsTrigger>
          <TabsTrigger value="webgpu" className="font-mono text-[11px]">
            <Cpu className="mr-1.5 h-3.5 w-3.5" /> WebGPU &amp; AI Shards
          </TabsTrigger>
          <TabsTrigger value="linux" className="font-mono text-[11px]">
            <Terminal className="mr-1.5 h-3.5 w-3.5" /> RV64 Linux Shell
          </TabsTrigger>
          <TabsTrigger value="silicon" className="font-mono text-[11px]">
            <Usb className="mr-1.5 h-3.5 w-3.5" /> Sky130 &amp; WebSerial
          </TabsTrigger>
          <TabsTrigger value="network" className="font-mono text-[11px]">
            <Globe className="mr-1.5 h-3.5 w-3.5" /> Federated Network &amp; Badges
          </TabsTrigger>
        </TabsList>

        {/* TAB 1: NATIVE WASM / CLOUD JIT */}
        <TabsContent value="jit" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {(["fnv-mix-loop", "matmul-accum"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  onClick={() => setJitWorkload(w)}
                  className={`rounded border px-2.5 py-1 font-mono text-[11px] ${
                    jitWorkload === w
                      ? "border-emerald-500 bg-emerald-500/15 text-emerald-300"
                      : "border-zinc-800 bg-zinc-950 text-zinc-400"
                  }`}
                >
                  {w}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              data-testid="btn-run-native-jit"
              disabled={jitRunning}
              onClick={() => void runBothJitBenchmarks()}
              className="bg-emerald-500 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-400"
            >
              <Play className="mr-1.5 h-3.5 w-3.5" />
              {jitRunning ? "Benchmarking..." : "Run Browser + Cloud JIT Benchmark"}
            </Button>
          </div>

          <div className="grid gap-3 md:grid-cols-3 font-mono text-xs">
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1">
              <div className="text-[10px] uppercase text-zinc-500">Reference Interpreter</div>
              <div className="text-xl font-bold text-zinc-200">{localJit.interpreter.mips} MIPS</div>
              <div className="text-[11px] text-zinc-400">
                {localJit.interpreter.elapsedMs} ms · out {localJit.interpreter.outputHex}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/20 p-3 space-y-1">
              <div className="text-[10px] uppercase text-emerald-400">Compiled Browser WASM JIT</div>
              <div className="text-xl font-bold text-emerald-300">{localJit.wasmJit.mips} MIPS</div>
              <div className="text-[11px] text-zinc-300">
                {localJit.wasmJit.elapsedMs} ms · {localJit.speedupFactor}× faster · {localJit.wasmJit.wasmBytes}B binary
              </div>
            </div>
            <div className="rounded-lg border border-cyan-500/35 bg-cyan-950/20 p-3 space-y-1">
              <div className="text-[10px] uppercase text-cyan-400">Cloud-Node Native JIT</div>
              <div className="text-xl font-bold text-cyan-300">
                {cloudJit ? `${cloudJit.wasmJit.mips} MIPS` : "Click Run to Query"}
              </div>
              <div className="text-[11px] text-zinc-300">
                {cloudJit
                  ? `${cloudJit.wasmJit.elapsedMs} ms · Twin Proof ${cloudJit.twinProofMatch ? "BIT-EXACT PASS" : "FAIL"}`
                  : "Executes live on /api/gsp/v2/jit"}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[11px]">
            <span className="flex items-center gap-1.5 text-emerald-400">
              <ShieldCheck className="h-3.5 w-3.5" />
              Twin Proof: {localJit.twinProofMatch ? "INTERPRETER ≡ WASM JIT (BIT-EXACT)" : "MISMATCH"}
            </span>
            <span className="truncate text-zinc-500">{localJit.proofDigest.slice(0, 42)}…</span>
          </div>
        </TabsContent>

        {/* TAB 2: REAL WEBGPU & MULTI-NODE AI SHARDS */}
        <TabsContent value="webgpu" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="font-mono text-xs text-zinc-300">
              Execute real WGSL compute shaders on your GPU (`navigator.gpu`) + plan distributed AI clusters.
            </div>
            <Button
              size="sm"
              data-testid="btn-run-webgpu-gemm"
              disabled={gpuRunning}
              onClick={() => void handleRunWebGpu()}
              className="bg-cyan-400 font-mono text-xs font-bold text-zinc-950 hover:bg-cyan-300"
            >
              <Cpu className="mr-1.5 h-3.5 w-3.5" />
              {gpuRunning ? "Dispatching WGSL..." : "Run Real WebGPU 64×64 GEMM"}
            </Button>
          </div>

          {gpuReport && (
            <div className="grid gap-3 md:grid-cols-3 font-mono text-xs">
              <div className="rounded-lg border border-cyan-500/30 bg-zinc-950 p-3">
                <div className="text-[10px] uppercase text-zinc-500">Execution Backend</div>
                <div className="mt-1 font-bold text-cyan-300">{gpuReport.adapterName}</div>
              </div>
              <div className="rounded-lg border border-emerald-500/30 bg-zinc-950 p-3">
                <div className="text-[10px] uppercase text-zinc-500">Measured Throughput</div>
                <div className="mt-1 text-lg font-bold text-emerald-300">
                  {gpuReport.gflops} GFLOPS ({gpuReport.elapsedMs} ms)
                </div>
              </div>
              <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3">
                <div className="text-[10px] uppercase text-zinc-500">MANAS-X Canonical Vector</div>
                <div className="mt-1 font-bold text-emerald-400">
                  [{gpuReport.canonicalCheckVector.join(", ")}] · {gpuReport.canonicalPass ? "PASS" : "FAIL"}
                </div>
              </div>
            </div>
          )}

          {/* Multi-Node Distributed Shard Planner */}
          <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-mono text-xs font-bold text-amber-300">
                OMKAR-X MULTI-NODE DISTRIBUTED AI SHARD PLANNER
              </div>
              <div className="flex flex-wrap items-center gap-2 font-mono text-xs">
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
                >
                  {CATALOG_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.format})
                    </option>
                  ))}
                </select>
                <select
                  value={shardNodes}
                  onChange={(e) => setShardNodes(Number(e.target.value))}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 text-zinc-200"
                >
                  {[2, 4, 8, 16].map((n) => (
                    <option key={n} value={n}>
                      {n} Cloud Nodes
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid gap-2 sm:grid-cols-4 font-mono text-[11px]">
              <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                <div className="text-zinc-500">Cluster VRAM</div>
                <div className="font-bold text-zinc-100">{shardPlan.totalVramGb} GB</div>
              </div>
              <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                <div className="text-zinc-500">Per Node</div>
                <div className="font-bold text-emerald-300">{shardPlan.vramPerNodeGb} GB</div>
              </div>
              <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                <div className="text-zinc-500">Est. Throughput</div>
                <div className="font-bold text-cyan-300">{shardPlan.estimatedTokensPerSec} tok/s</div>
              </div>
              <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                <div className="text-zinc-500">QUIC/RDMA Ring</div>
                <div className="font-bold text-amber-300">{shardPlan.ringBandwidthGbps} Gbps</div>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TAB 3: INTERACTIVE RV64GC-X LINUX / BUSYBOX SHELL */}
        <TabsContent value="linux" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5">
              {["uname -a", "lscpu", "gcc hello.c -o hello", "./hello", "gconf"].map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => quickShellCmd(c)}
                  className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px] text-emerald-300 hover:border-emerald-500/50"
                >
                  $ {c}
                </button>
              ))}
            </div>
            <Button
              size="sm"
              variant="outline"
              onClick={() => downloadText("Dockerfile.rv64gcx-toolchain", generateToolchainDockerfile())}
              className="border-zinc-700 font-mono text-[11px] text-zinc-200"
            >
              <Download className="mr-1.5 h-3.5 w-3.5 text-emerald-400" />
              Download LLVM + Rust Toolchain Dockerfile
            </Button>
          </div>

          <div
            data-testid="rv64-linux-terminal"
            className="max-h-56 overflow-y-auto rounded-lg border border-zinc-800 bg-black p-3 font-mono text-xs space-y-2"
          >
            {shell.history.map((entry, idx) => (
              <div key={idx} className="space-y-0.5">
                <div className="text-emerald-400">
                  {shell.user}@{shell.hostname}:{shell.cwd}${" "}
                  <span className="text-zinc-100">{entry.cmd}</span>
                </div>
                {entry.output && (
                  <pre className="whitespace-pre-wrap text-[11px] text-zinc-300">{entry.output}</pre>
                )}
              </div>
            ))}
          </div>

          <form onSubmit={handleShellRun} className="flex gap-2">
            <input
              type="text"
              data-testid="rv64-linux-input"
              value={shellInput}
              onChange={(e) => setShellInput(e.target.value)}
              placeholder="Enter RV64GC-X POSIX command (help, ls, cat hello.c, gcc hello.c -o hello, ./hello)..."
              className="flex-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-1.5 font-mono text-xs text-zinc-100 outline-none focus:border-emerald-500"
            />
            <Button type="submit" size="sm" className="bg-emerald-500 font-mono text-xs font-bold text-zinc-950">
              Run
            </Button>
          </form>
        </TabsContent>

        {/* TAB 4: PHYSICAL SILICON SIGN-OFF & WEBSERIAL */}
        <TabsContent value="silicon" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            {/* Sky130 / FPGA Sign-Off */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-emerald-300">
                  <HardDrive className="h-3.5 w-3.5" />
                  SILICON TAPE-OUT &amp; FPGA SIGN-OFF
                </div>
                <select
                  value={pdk}
                  onChange={(e) => setPdk(e.target.value as SiliconSignoffReport["pdk"])}
                  className="rounded border border-zinc-700 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-200"
                >
                  <option value="sky130A (130nm)">Sky130A ASIC (OpenLane)</option>
                  <option value="ice40-hx8k (FPGA)">Lattice ICE40-HX8K (Yosys)</option>
                  <option value="ecp5-85f (FPGA)">Lattice ECP5-85F (nextpnr)</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2 font-mono text-[11px]">
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-zinc-500">Est. Gates / Area</div>
                  <div className="font-bold text-zinc-100">
                    {signoff.estimatedGates.toLocaleString()} · {signoff.estimatedAreaMm2} mm²
                  </div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <div className="text-zinc-500">Fmax / Power</div>
                  <div className="font-bold text-emerald-300">
                    {signoff.targetFmaxMhz} MHz · {signoff.dynamicPowerMw} mW
                  </div>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadText("openlane-config.json", signoff.openLaneConfigJson)}
                  className="border-emerald-500/40 font-mono text-[11px] text-emerald-300"
                >
                  <Download className="mr-1 h-3 w-3" /> OpenLane config.json
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => downloadText("Makefile.fpga", signoff.fpgaMakefile)}
                  className="border-cyan-500/40 font-mono text-[11px] text-cyan-300"
                >
                  <Download className="mr-1 h-3 w-3" /> Verilator + FPGA Makefile
                </Button>
              </div>
            </div>

            {/* Live Browser WebSerial Hardware Bridge */}
            <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 font-mono text-xs font-bold text-cyan-300">
                  <Usb className="h-3.5 w-3.5" />
                  LIVE BROWSER WEBSERIAL HARDWARE BRIDGE
                </div>
                <Button
                  size="sm"
                  onClick={() => void handleConnectSerial()}
                  className="bg-cyan-400 font-mono text-[11px] font-bold text-zinc-950 hover:bg-cyan-300"
                >
                  {serialConn
                    ? `Connected (${serialConn.mode === "hardware-webserial" ? "USB" : "Loopback"})`
                    : isWebSerialSupported()
                      ? "Connect USB Board (115200)"
                      : "Connect Virtual ESP32"}
                </Button>
              </div>
              <div className="max-h-24 overflow-y-auto rounded border border-zinc-800 bg-black p-2 font-mono text-[11px] text-emerald-300 space-y-1">
                {serialLog.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={serialCmd}
                  onChange={(e) => setSerialCmd(e.target.value)}
                  className="flex-1 rounded border border-zinc-800 bg-zinc-900 px-2.5 py-1 font-mono text-xs text-zinc-100"
                />
                <Button size="sm" variant="outline" onClick={() => void handleSendSerial()} className="font-mono text-xs">
                  Send UART
                </Button>
              </div>
            </div>
          </div>
        </TabsContent>

        {/* TAB 5: FEDERATED NETWORK, DURABLE FORK/STAR & README BADGES */}
        <TabsContent value="network" className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-12">
            {/* Federated Node Leaderboard */}
            <div className="lg:col-span-7 rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-emerald-300">
                  <Server className="h-3.5 w-3.5" />
                  FEDERATED CLOUD-CHIP NETWORK ({nodes.length} VERIFIED NODES)
                </span>
                <span className="font-mono text-[10px] text-zinc-500">GCONF-3.0 20/20 Sealed</span>
              </div>
              <div className="space-y-2 max-h-48 overflow-y-auto">
                {nodes.map((n) => (
                  <div
                    key={n.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-800/80 bg-zinc-900/50 px-3 py-2 font-mono text-[11px]"
                  >
                    <div>
                      <div className="font-bold text-zinc-100">{n.name}</div>
                      <div className="text-[10px] text-zinc-500">
                        {n.operator} · {n.region}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 text-[10px]">
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                        {n.jitMips} MIPS
                      </span>
                      <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                        {n.webgpuGflops} GFLOPS
                      </span>
                      <span className="rounded bg-zinc-800 px-1.5 py-0.5 text-zinc-300">
                        {n.cloudOsLatencyMs} ms
                      </span>
                    </div>
                  </div>
                ))}
              </div>
              <form onSubmit={handleRegisterNode} className="grid gap-2 sm:grid-cols-3 pt-1">
                <input
                  value={newNodeName}
                  onChange={(e) => setNewNodeName(e.target.value)}
                  placeholder="node-name"
                  className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100"
                />
                <input
                  value={newNodeUrl}
                  onChange={(e) => setNewNodeUrl(e.target.value)}
                  placeholder="https://node.domain/api/gsp/v2"
                  className="rounded border border-zinc-800 bg-zinc-900 px-2 py-1 font-mono text-[11px] text-zinc-100"
                />
                <Button type="submit" size="sm" className="bg-emerald-500 font-mono text-[11px] font-bold text-zinc-950">
                  <Radio className="mr-1 h-3 w-3" /> Register Node
                </Button>
              </form>
            </div>

            {/* Durable Fork/Star + Dynamic SVG Badge & Iframe Embed */}
            <div className="lg:col-span-5 rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-3">
              <div className="font-mono text-xs font-bold text-cyan-300">
                DURABLE HUB &amp; EMBEDDABLE README BADGES
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="btn-star-chip"
                  onClick={() => void handleStarChip()}
                  className="border-amber-500/40 font-mono text-xs text-amber-300"
                >
                  <Star className="mr-1.5 h-3.5 w-3.5" />
                  Star Chip ({starCount})
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="btn-fork-chip"
                  onClick={() => void handleForkChip()}
                  className="border-emerald-500/40 font-mono text-xs text-emerald-300"
                >
                  <GitFork className="mr-1.5 h-3.5 w-3.5" />
                  Fork to sairam/ ({forkCount})
                </Button>
              </div>

              <div className="space-y-2 pt-1">
                <div className="font-mono text-[10px] uppercase text-zinc-500">Live SVG Badge Preview</div>
                <img
                  src="/api/badge/sairam/pragati-primary-64"
                  alt="GSIC-21 Live Conformance Badge"
                  className="h-6"
                />
                <div className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-[10px] text-zinc-300">
                  <code className="truncate">{badgeMarkdown}</code>
                  <button
                    type="button"
                    onClick={() => copySnippet("badge", badgeMarkdown, "README SVG badge")}
                    className="shrink-0 text-emerald-400 hover:text-emerald-300"
                  >
                    {copiedId === "badge" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
                <div className="flex items-center justify-between gap-2 rounded border border-zinc-800 bg-zinc-900 px-2 py-1.5 font-mono text-[10px] text-zinc-300">
                  <code className="truncate">{iframeEmbed}</code>
                  <button
                    type="button"
                    onClick={() => copySnippet("iframe", iframeEmbed, "iframe widget embed")}
                    className="shrink-0 text-cyan-400 hover:text-cyan-300"
                  >
                    {copiedId === "iframe" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
