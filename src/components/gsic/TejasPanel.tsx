"use client";

/**
 * ============================================================================
 *  GSIC-21 · TEJAS PANEL — the post-GPU workbench (Iteration 5 "TEJAS")
 * ============================================================================
 *  Write GFlow · watch the compiler place your kernel onto the PE grid ·
 *  fire the fabric · read the End-Card Benchmarks.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Flame,
  Play,
  Rocket,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { CodeEditor } from "./CodeEditor";
import { compileGFlow, GFLOW_KERNELS, type GFlowCompileResult } from "@/lib/gsic/gflow";
import {
  TejasFabric,
  heatMax,
  type TejasReport,
} from "@/lib/gsic/tejas";
import { buildBenchCases, runAllBenchmarks, type BenchResult } from "@/lib/gsic/bench";
import { cn } from "@/lib/utils";

const OP_COLORS: Record<string, string> = {
  MAC: "bg-violet-500/80 text-violet-50",
  MUL: "bg-fuchsia-500/70 text-fuchsia-50",
  ADD: "bg-sky-500/70 text-sky-50",
  SUB: "bg-sky-500/50 text-sky-50",
  MIN: "bg-teal-500/60 text-teal-50",
  MAX: "bg-teal-500/60 text-teal-50",
  DELAY: "bg-amber-500/60 text-amber-950",
  SNK: "bg-emerald-500/70 text-emerald-50",
  IDLE: "bg-zinc-800/60 text-zinc-600",
};

function opColor(op: string): string {
  return OP_COLORS[op] ?? "bg-zinc-700/70 text-zinc-200";
}

function computeInitialTejas(injectText?: string): {
  compiled: GFlowCompileResult;
  report: TejasReport | null;
} {
  const src = injectText ?? GFLOW_KERNELS[0].code;
  const r = compileGFlow(src);
  if (!r.ok || !r.config) {
    return { compiled: r, report: null };
  }
  try {
    const defaultId = injectText ? "custom" : GFLOW_KERNELS[0].id;
    const benchCase = buildBenchCases().find((c) => c.id === defaultId);
    const a = benchCase?.dataA ?? [];
    const b = benchCase?.dataB ?? [];
    const fab = new TejasFabric(r.config);
    fab.loadStreams(
      a.length === r.config.aLen
        ? a
        : Array.from({ length: r.config.aLen }, (_, i) => (i % 7) + 1),
      b.length === r.config.bLen
        ? b
        : Array.from({ length: r.config.bLen }, (_, i) => ((i * 3) % 5) + 1),
    );
    return { compiled: r, report: fab.run() };
  } catch {
    return { compiled: r, report: null };
  }
}

export function TejasPanel({ inject }: { inject?: { text: string } | null } = {}) {
  /* Iteration 12: a kernel installed from the REGISTRY lands here. The
   * Foundry remounts this panel (key = handoff token): pure initial state. */
  const [kernelId, setKernelId] = useState(inject?.text ? "custom" : GFLOW_KERNELS[0].id);
  const [source, setSource] = useState(inject?.text ?? GFLOW_KERNELS[0].code);
  const [compiled, setCompiled] = useState<GFlowCompileResult | null>(
    () => computeInitialTejas(inject?.text).compiled,
  );
  const [report, setReport] = useState<TejasReport | null>(
    () => computeInitialTejas(inject?.text).report,
  );
  const [waveIdx, setWaveIdx] = useState(0);
  const [bench, setBench] = useState<BenchResult[] | null>(null);
  const [benchRunning, setBenchRunning] = useState(false);

  const pickKernel = (id: string) => {
    const k = GFLOW_KERNELS.find((x) => x.id === id);
    if (!k) return;
    setKernelId(id);
    setSource(k.code);
    const r = compileGFlow(k.code);
    setCompiled(r);
    if (r.ok && r.config) {
      try {
        const benchCase = buildBenchCases().find((c) => c.id === id);
        const a = benchCase?.dataA ?? [];
        const b = benchCase?.dataB ?? [];
        const fab = new TejasFabric(r.config);
        fab.loadStreams(
          a.length === r.config.aLen
            ? a
            : Array.from({ length: r.config.aLen }, (_, i) => (i % 7) + 1),
          b.length === r.config.bLen
            ? b
            : Array.from({ length: r.config.bLen }, (_, i) => ((i * 3) % 5) + 1),
        );
        setReport(fab.run());
      } catch {
        setReport(null);
      }
    } else {
      setReport(null);
    }
    setWaveIdx(0);
  };

  const doCompile = useCallback(() => {
    const r = compileGFlow(source);
    setCompiled(r);
    setReport(null);
    setWaveIdx(0);
  }, [source]);

  const doRun = useCallback(() => {
    const r = compileGFlow(source);
    setCompiled(r);
    if (!r.ok || !r.config) {
      setReport(null);
      return;
    }
    const benchCase = buildBenchCases().find((c) => c.id === kernelId);
    const a = benchCase?.dataA ?? [];
    const b = benchCase?.dataB ?? [];
    try {
      const fab = new TejasFabric(r.config);
      fab.loadStreams(
        a.length === r.config.aLen
          ? a
          : Array.from({ length: r.config.aLen }, (_, i) => (i % 7) + 1),
        b.length === r.config.bLen
          ? b
          : Array.from({ length: r.config.bLen }, (_, i) => ((i * 3) % 5) + 1),
      );
      setReport(fab.run());
      setWaveIdx(0);
    } catch (e) {
      setCompiled({
        ok: false,
        errors: [{ line: 1, message: (e as Error).message }],
      });
      setReport(null);
    }
  }, [source, kernelId]);

  const doBench = useCallback(() => {
    setBenchRunning(true);
    // Synchronous and fast — the whole suite runs in milliseconds.
    setTimeout(() => {
      setBench(runAllBenchmarks());
      setBenchRunning(false);
    }, 30);
  }, []);

  const grid = useMemo(() => {
    if (!compiled?.ok || !compiled.config) return null;
    const cfg = compiled.config;
    const wave = cfg.waves[Math.min(waveIdx, cfg.waves.length - 1)];
    const ops: string[][] = Array.from({ length: cfg.rows }, () =>
      new Array(cfg.cols).fill("IDLE"),
    );
    for (const pe of wave?.pes ?? []) ops[pe.r][pe.c] = pe.op;
    const heat = report?.peHeat ?? null;
    const hm = heat ? heatMax(heat) : 1;
    return { rows: cfg.rows, cols: cfg.cols, ops, heat, hm };
  }, [compiled, waveIdx, report]);

  const outPreview = useMemo(() => {
    if (!report) return "";
    return Array.from(report.out.slice(0, 16))
      .map((v) => (v >>> 0).toString(10))
      .join("  ");
  }, [report]);

  return (
    <div className="space-y-4">
      {/* ---- headline ---- */}
      <Card className="border-violet-500/20 bg-gradient-to-br from-violet-950/40 via-zinc-900 to-zinc-900">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm text-violet-200">
            <Flame className="h-4 w-4 text-orange-400" aria-hidden />
            TEJAS-1 · THE POST-GPU COMPUTE FABRIC
          </CardTitle>
          <CardDescription className="font-mono text-[11px] leading-relaxed text-zinc-400">
            A GPU is a fixed machine marching behind one instruction stream. TEJAS is a
            software-defined spatial fabric: your GFlow kernel <em>becomes</em> the hardware —
            32 processing elements, dataflow activation, zero instruction fetch, nowhere to
            diverge. DMA cycles and energy are counted, never hidden. The GPU era ends here.
          </CardDescription>
        </CardHeader>
      </Card>

      <div className="grid gap-4 lg:grid-cols-12">
        {/* ---- editor ---- */}
        <Card className="lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-xs text-zinc-300">GFLOW KERNEL · LANGUAGE #3</CardTitle>
            <CardDescription className="font-mono text-[11px]">
              kernel picker · Ctrl/⌘ + Enter → compile
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap gap-1.5">
              {GFLOW_KERNELS.map((k) => (
                <button
                  key={k.id}
                  onClick={() => pickKernel(k.id)}
                  className={cn(
                    "rounded border px-2 py-1 font-mono text-[10px] transition-colors",
                    kernelId === k.id
                      ? "border-violet-400/60 bg-violet-500/20 text-violet-200"
                      : "border-zinc-700/60 bg-zinc-800/40 text-zinc-400 hover:border-zinc-500 hover:text-zinc-200",
                  )}
                >
                  {k.id}
                </button>
              ))}
            </div>
            <p className="font-mono text-[11px] text-zinc-500">
              {GFLOW_KERNELS.find((k) => k.id === kernelId)?.blurb}
            </p>
            <div className="h-[24rem]">
              <CodeEditor value={source} onChange={setSource} errors={compiled?.errors ?? []} />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={doCompile}
                size="sm"
                variant="outline"
                className="gap-1.5 font-mono text-xs"
              >
                Compile
              </Button>
              <Button
                onClick={doRun}
                size="sm"
                className="gap-1.5 bg-violet-500 font-mono text-xs text-zinc-950 hover:bg-violet-400"
              >
                <Play className="h-4 w-4" aria-hidden />
                Fire Fabric
              </Button>
              {compiled?.ok && compiled.stats && (
                <span className="font-mono text-[11px] text-emerald-400/90">
                  ✓ {compiled.config?.waves.length} waves · {compiled.stats.peAssigns} PE-assigns ·{" "}
                  {compiled.stats.firings} firings · {compiled.stats.chains} MACC chains
                </span>
              )}
            </div>
            {compiled && !compiled.ok && (
              <div className="space-y-1 rounded-md border border-red-500/30 bg-red-500/5 p-2">
                {compiled.errors.map((e, i) => (
                  <p key={i} className="font-mono text-[11px] text-red-300">
                    <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
                    line {e.line}: {e.message}
                  </p>
                ))}
              </div>
            )}
          </CardContent>
        </Card>

        {/* ---- grid + report ---- */}
        <div className="space-y-4 lg:col-span-7">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="flex items-center justify-between font-mono text-xs text-zinc-300">
                <span>PE GRID · 8×4 · CLOUD-180-FAB</span>
                {compiled?.ok && compiled.config && compiled.config.waves.length > 1 && (
                  <span className="flex items-center gap-1">
                    {compiled.config.waves.map((w, i) => (
                      <button
                        key={i}
                        onClick={() => setWaveIdx(i)}
                        className={cn(
                          "rounded border px-1.5 py-0.5 font-mono text-[10px]",
                          waveIdx === i
                            ? "border-violet-400/60 bg-violet-500/20 text-violet-200"
                            : "border-zinc-700/60 text-zinc-500 hover:text-zinc-300",
                        )}
                      >
                        W{i}
                      </button>
                    ))}
                  </span>
                )}
              </CardTitle>
              <CardDescription className="font-mono text-[11px]">
                {grid && compiled?.ok
                  ? compiled.config!.waves[waveIdx]?.label
                  : "compile a kernel to place it on the fabric"}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3">
              {grid ? (
                <>
                  <div className="flex flex-col items-center gap-1.5">
                    {Array.from({ length: grid.rows }).map((_, r) => (
                      <div key={r} className="flex gap-1.5">
                        {Array.from({ length: grid.cols }).map((_, c) => {
                          const op = grid.ops[r][c];
                          const heat = grid.heat?.[r][c] ?? 0;
                          const intensity = heat > 0 ? 0.25 + 0.75 * (heat / grid.hm) : 0;
                          return (
                            <div
                              key={c}
                              title={`PE(${r},${c}) · ${op}${heat ? ` · ${heat} firings` : ""}`}
                              className={cn(
                                "flex h-9 w-12 items-center justify-center rounded font-mono text-[9px] font-bold",
                                opColor(op),
                              )}
                              style={
                                heat > 0
                                  ? { boxShadow: `inset 0 0 0 ${(intensity * 3).toFixed(1)}px rgba(255,120,50,${intensity.toFixed(2)})` }
                                  : undefined
                              }
                            >
                              {op === "IDLE" ? "·" : op}
                            </div>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap gap-2 font-mono text-[10px] text-zinc-500">
                    {["MAC", "MUL", "ADD", "MIN", "MAX", "DELAY", "SNK"].map((op) => (
                      <span key={op} className="flex items-center gap-1">
                        <span className={cn("inline-block h-2.5 w-2.5 rounded-sm", opColor(op).split(" ")[0])} />
                        {op}
                      </span>
                    ))}
                    {report && (
                      <span className="ml-auto text-orange-300/80">
                        orange glow = firing heat (0..{grid!.hm})
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex h-48 items-center justify-center font-mono text-[11px] text-zinc-600">
                  the fabric awaits a kernel
                </div>
              )}
            </CardContent>
          </Card>

          {report && (
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="font-mono text-xs text-zinc-300">
                  FABRIC REPORT · “{report.kernel}”
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: "COMPUTE", value: `${report.computeCycles}c`, color: "text-violet-300" },
                    { label: "DMA (honest)", value: `${report.dmaCycles}c`, color: "text-amber-300" },
                    { label: "TOTAL", value: `${report.cycles}c`, color: "text-emerald-300" },
                    { label: "ENERGY", value: `${report.energy}nJ`, color: "text-orange-300" },
                  ].map((s) => (
                    <div key={s.label} className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                      <p className="font-mono text-[9px] text-zinc-500">{s.label}</p>
                      <p className={cn("font-mono text-sm font-bold", s.color)}>{s.value}</p>
                    </div>
                  ))}
                </div>
                <div className="space-y-1">
                  {report.waveStats.map((w, i) => (
                    <div key={i} className="flex items-center gap-2 font-mono text-[10px] text-zinc-400">
                      <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-violet-300">
                        {w.latency}c
                      </Badge>
                      <span>{w.label}</span>
                    </div>
                  ))}
                </div>
                <Separator />
                <div>
                  <p className="font-mono text-[10px] text-zinc-500">
                    OUT[0..{Math.min(15, report.out.length - 1)}]:
                  </p>
                  <p className="mt-1 break-all rounded bg-zinc-950/80 p-2 font-mono text-[11px] text-emerald-300/90">
                    {outPreview}
                    {report.out.length > 16 ? "  …" : ""}
                  </p>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      {/* ---- end-card benchmarks ---- */}
      <Card className="border-orange-500/20 bg-gradient-to-br from-orange-950/20 via-zinc-900 to-zinc-900">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm text-orange-200">
            <Rocket className="h-4 w-4" aria-hidden />
            THE END-CARD BENCHMARKS — SCALAR AISC-1 vs TEJAS FABRIC
          </CardTitle>
          <CardDescription className="font-mono text-[11px] leading-relaxed text-zinc-400">
            Same data, same math, two machines — a real 3-cycle-MUL load/store core versus the
            kernel-as-hardware. Every number counted: instruction cycles, fabric waves, DMA words,
            nano-joules. Answers must match on both machines, every time.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Button
            onClick={doBench}
            disabled={benchRunning}
            size="sm"
            className="gap-1.5 bg-orange-500 font-mono text-xs text-zinc-950 hover:bg-orange-400"
          >
            <Zap className="h-4 w-4" aria-hidden />
            {benchRunning ? "measuring…" : "Run the End-Card Benchmarks"}
          </Button>
          {bench && (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse font-mono text-[11px]">
                <thead>
                  <tr className="border-b border-zinc-800 text-left text-zinc-500">
                    <th className="py-1.5 pr-3">KERNEL</th>
                    <th className="px-3">SCALAR</th>
                    <th className="px-3">FABRIC (comp+dma)</th>
                    <th className="px-3 text-orange-300">SPEEDUP</th>
                    <th className="px-3 text-orange-300">COMPUTE-ONLY</th>
                    <th className="px-3 text-emerald-300">ENERGY</th>
                    <th className="px-3">KAT</th>
                    <th className="px-3">DET</th>
                  </tr>
                </thead>
                <tbody>
                  {bench.map((b) => (
                    <tr key={b.id} className="border-b border-zinc-800/50">
                      <td className="py-1.5 pr-3 font-bold text-zinc-200">{b.id}</td>
                      <td className="px-3 text-zinc-400">
                        {b.scalarCycles}c · {b.scalarEnergy}nJ
                      </td>
                      <td className="px-3 text-zinc-400">
                        {b.fabricCycles}c ({b.fabricComputeCycles}+{b.fabricDmaCycles}) · {b.fabricEnergy}nJ
                      </td>
                      <td className="px-3 font-bold text-orange-300">×{b.speedup.toFixed(1)}</td>
                      <td className="px-3 text-orange-200/80">×{b.computeSpeedup.toFixed(0)}</td>
                      <td className="px-3 font-bold text-emerald-300">×{b.energyRatio.toFixed(1)}</td>
                      <td className="px-3">
                        {b.katPass ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-label="answers match" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-400" aria-label="mismatch" />
                        )}
                      </td>
                      <td className="px-3">
                        {b.determinismPass ? (
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" aria-label="deterministic" />
                        ) : (
                          <AlertTriangle className="h-3.5 w-3.5 text-red-400" aria-label="non-deterministic" />
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-3 font-mono text-[10px] leading-relaxed text-zinc-500">
                matmul8: 512 multiplies fused into 64 MACC processing elements across 2 waves —
                systolic reuse in the open. Even with every DMA word counted against it, the
                fabric wins by an order of magnitude; compute-only, by two. This is the end card.
              </p>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
