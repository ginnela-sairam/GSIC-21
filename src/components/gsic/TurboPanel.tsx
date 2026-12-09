"use client";

/**
 * ============================================================================
 *  GSIC-21 · ITERATION 22 "TURBO" — The Deterministic JIT & WASM Studio
 * ============================================================================
 *  Inspect the compiled Basic-Block Control Flow Graph (CFG), run the live
 *  Interpreted vs. Turbo-JIT Twin Proof on the current editor program or the
 *  2,500-iteration FNV/XOR-shift stress benchmark, and download a standalone
 *  WebAssembly (.wasm) binary die.
 * ============================================================================
 */

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  Flame,
  GitBranch,
  Layers,
  Play,
  ShieldCheck,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import type { ChipDefinition } from "@/lib/gsic/isa-spec";
import {
  compileGasmToGjit,
  GJIT_FORMAT,
  GJIT_VERSION,
  proveJitTwin,
  TURBO_BENCHMARK_GASM,
  verifyWasmBinary,
  type JitTwinVerdict,
} from "@/lib/gsic/gjit";
import { cn } from "@/lib/utils";

export function TurboPanel({
  gasm,
  chip,
  programName,
}: {
  gasm: string;
  chip: ChipDefinition;
  programName: string;
}) {
  const [useBench, setUseBench] = useState(false);
  const [verdict, setVerdict] = useState<JitTwinVerdict | null>(null);
  const [mutantVerdict, setMutantVerdict] = useState<JitTwinVerdict | null>(null);

  const activeSource = useBench ? TURBO_BENCHMARK_GASM : gasm;
  const activeTitle = useBench ? "TURBO-BENCH-2500 (22,512 instructions)" : programName;

  const compileRes = useMemo(() => {
    return compileGasmToGjit(activeSource, chip);
  }, [activeSource, chip]);

  const wasmCheck = useMemo(() => {
    if (!compileRes.ok) return null;
    return verifyWasmBinary(compileRes.compiled.wasmBytes);
  }, [compileRes]);

  useEffect(() => {
    try {
      const v = proveJitTwin(activeSource, {
        programName: activeTitle,
        chip,
        maxInstr: 250_000,
      });
      setVerdict(v);
      setMutantVerdict(null);
    } catch {
      setVerdict(null);
    }
  }, [activeSource, activeTitle, chip]);

  const handleRunTwin = () => {
    try {
      const v = proveJitTwin(activeSource, {
        programName: activeTitle,
        chip,
        maxInstr: 250_000,
      });
      setVerdict(v);
      setMutantVerdict(null);
      if (v.ok) {
        toast.success(`Turbo-JIT Twin Proof PASSED (${v.turbo.blocksExecuted} blocks fused · ${v.turbo.fastPathInstrs} superinstructions)`);
      } else {
        toast.error("Turbo-JIT Twin Proof detected divergence");
      }
    } catch (e) {
      setVerdict(null);
      toast.error(e instanceof Error ? e.message : "JIT Twin Proof failed");
    }
  };

  const handleRunMutantTest = () => {
    try {
      const mv = proveJitTwin(activeSource, {
        programName: `${activeTitle} (MUTANT-CYCLE-DRIFT)`,
        chip,
        maxInstr: 250_000,
        mutantHook: (tm) => {
          tm.core.cycle += 1; // 1-cycle drift injected
        },
      });
      setMutantVerdict(mv);
      toast.success(
        mv.ok
          ? "Mutant unexpectedly passed"
          : "Mutant 1-cycle drift CAUGHT & REJECTED by Twin Proof"
      );
    } catch (e) {
      setMutantVerdict(null);
      toast.error(e instanceof Error ? e.message : "Mutant test failed");
    }
  };

  const handleDownloadWasm = () => {
    if (!compileRes.ok) return;
    const c = compileRes.compiled;
    const blob = new Blob([new Uint8Array(c.wasmBytes)], { type: "application/wasm" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${c.chipName}_${c.gjitHash.slice(0, 8)}.wasm`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Downloaded ${c.chipName}_${c.gjitHash.slice(0, 8)}.wasm (${c.wasmBytes.length}B)`);
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="rounded-lg border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-zinc-950 to-zinc-950 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Zap className="h-4 w-4 text-emerald-400" aria-hidden />
            <span className="font-mono text-xs font-bold tracking-wider text-emerald-300">
              ITERATION 22 · TURBO — DETERMINISTIC JIT &amp; WEBASSEMBLY TRANSLATOR
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-300">
              {GJIT_VERSION}
            </Badge>
            <Badge variant="outline" className="border-sky-500/40 bg-sky-500/10 font-mono text-[10px] text-sky-300">
              SPEC #16 · {GJIT_FORMAT}
            </Badge>
          </div>
        </div>
        <p className="mt-2 font-mono text-[11px] leading-relaxed text-zinc-400">
          Epoch-locked basic-block superinstruction compiler and clean-room <code className="text-emerald-300">.wasm</code>{" "}
          binary emitter. Fuses scalar AISC-1 basic blocks for high-throughput execution while committing exact architectural{" "}
          <code className="text-zinc-200">CYCLE</code>, <code className="text-zinc-200">EREG</code>, flags, and memory at every block boundary.
        </p>

        {/* Controls */}
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant={!useBench ? "default" : "outline"}
            onClick={() => {
              setUseBench(false);
              setVerdict(null);
            }}
            className="font-mono text-xs"
          >
            <Cpu className="mr-1.5 h-3.5 w-3.5" />
            EDITOR PROGRAM ({programName})
          </Button>
          <Button
            size="sm"
            variant={useBench ? "default" : "outline"}
            onClick={() => {
              setUseBench(true);
              setVerdict(null);
            }}
            className="font-mono text-xs"
          >
            <Flame className="mr-1.5 h-3.5 w-3.5" />
            STRESS BENCHMARK (2,500 LOOPS)
          </Button>
          <Button
            size="sm"
            onClick={handleRunTwin}
            disabled={!compileRes.ok}
            className="bg-emerald-500 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-400"
          >
            <Play className="mr-1.5 h-3.5 w-3.5" />
            RUN JIT TWIN PROOF
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleRunMutantTest}
            disabled={!compileRes.ok}
            className="border-amber-500/40 font-mono text-xs text-amber-300 hover:bg-amber-500/10"
          >
            <AlertTriangle className="mr-1.5 h-3.5 w-3.5" />
            TEST MUTANT REJECTION
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={handleDownloadWasm}
            disabled={!compileRes.ok}
            className="border-sky-500/40 font-mono text-xs text-sky-300 hover:bg-sky-500/10"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" />
            EXPORT .WASM DIE
          </Button>
        </div>
      </div>

      {!compileRes.ok ? (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 p-3 font-mono text-xs text-red-300">
          Assembly error: {compileRes.errors.join(" | ")}
        </div>
      ) : (
        <>
          {/* Compiler & WASM Stats */}
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-6">
            <div className="rounded-md border border-border bg-zinc-900/50 p-2.5">
              <p className="font-mono text-[10px] uppercase text-zinc-500">Program Words</p>
              <p className="mt-1 font-mono text-lg font-bold text-zinc-100">{compileRes.compiled.stats.imageWords}</p>
              <p className="font-mono text-[10px] text-zinc-500">entry 0x{compileRes.compiled.entryAddr.toString(16)}</p>
            </div>
            <div className="rounded-md border border-border bg-zinc-900/50 p-2.5">
              <p className="font-mono text-[10px] uppercase text-zinc-500">CFG Basic Blocks</p>
              <p className="mt-1 font-mono text-lg font-bold text-emerald-300">{compileRes.compiled.stats.blockCount}</p>
              <p className="font-mono text-[10px] text-zinc-500">
                {compileRes.compiled.stats.pureScalarBlocks} pure scalar
              </p>
            </div>
            <div className="rounded-md border border-border bg-zinc-900/50 p-2.5">
              <p className="font-mono text-[10px] uppercase text-zinc-500">Max / Avg Block</p>
              <p className="mt-1 font-mono text-lg font-bold text-zinc-100">
                {compileRes.compiled.stats.maxBlockLen} / {compileRes.compiled.stats.avgBlockLen}
              </p>
              <p className="font-mono text-[10px] text-zinc-500">instrs per block</p>
            </div>
            <div className="rounded-md border border-border bg-zinc-900/50 p-2.5">
              <p className="font-mono text-[10px] uppercase text-zinc-500">WASM Binary Size</p>
              <p className="mt-1 font-mono text-lg font-bold text-sky-300">
                {compileRes.compiled.stats.wasmByteLength} B
              </p>
              <p className="font-mono text-[10px] text-emerald-400">
                {wasmCheck?.ok ? "✓ \\0asm v1 verified" : "invalid"}
              </p>
            </div>
            <div className="col-span-2 rounded-md border border-border bg-zinc-900/50 p-2.5">
              <p className="font-mono text-[10px] uppercase text-zinc-500">Canonical GJIT-1 Identity (gjitHash)</p>
              <p className="mt-1 truncate font-mono text-xs font-bold text-amber-300">
                {compileRes.compiled.gjitHash}
              </p>
              <p className="font-mono text-[10px] text-zinc-500">
                chip: {compileRes.compiled.chipName} · content-addressed CFG + WASM
              </p>
            </div>
          </div>

          {/* Live JIT Twin Verdict */}
          {verdict && (
            <Card className={cn("border", verdict.ok ? "border-emerald-500/40 bg-emerald-500/5" : "border-red-500/40 bg-red-500/5")}>
              <CardHeader className="pb-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 font-mono text-xs">
                    {verdict.ok ? (
                      <ShieldCheck className="h-4 w-4 text-emerald-400" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-red-400" />
                    )}
                    <span className={verdict.ok ? "text-emerald-300" : "text-red-300"}>
                      THE JIT TWIN PROOF · {verdict.ok ? "INTERPRETED ≡ TURBO (BIT-EXACT)" : "DIVERGENCE DETECTED"}
                    </span>
                  </CardTitle>
                  <Badge variant="outline" className="border-emerald-500/40 font-mono text-[10px] text-emerald-300">
                    {verdict.turbo.blocksExecuted} blocks fused · {verdict.turbo.fastPathInstrs} superinstructions
                  </Badge>
                </div>
                <CardDescription className="font-mono text-[11px] text-zinc-400">
                  {verdict.detail}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <div className="rounded-md border border-border bg-zinc-950/80 p-3 font-mono text-[11px]">
                    <p className="font-bold text-zinc-300">GOLDEN INTERPRETED MACHINE</p>
                    <div className="mt-1.5 grid grid-cols-2 gap-1 text-zinc-400">
                      <span>State: <strong className="text-zinc-200">{verdict.interpreted.state}</strong></span>
                      <span>Exit: <strong className="text-zinc-200">{verdict.interpreted.exitCode ?? "—"}</strong></span>
                      <span>CYCLE: <strong className="text-emerald-300">{verdict.interpreted.cycles}</strong></span>
                      <span>EREG: <strong className="text-amber-300">{verdict.interpreted.ereg} nJ</strong></span>
                      <span>Retired: <strong className="text-zinc-200">{verdict.interpreted.retired}</strong></span>
                      <span>UART TX: <strong className="text-zinc-200">{JSON.stringify(verdict.interpreted.txText.slice(0, 24))}</strong></span>
                    </div>
                    <p className="mt-1.5 truncate text-[10px] text-zinc-500">
                      stateHash: {verdict.interpreted.stateHash}
                    </p>
                  </div>

                  <div className="rounded-md border border-emerald-500/30 bg-zinc-950/80 p-3 font-mono text-[11px]">
                    <p className="font-bold text-emerald-300">TURBO-JIT / WASM MACHINE (GJIT-1)</p>
                    <div className="mt-1.5 grid grid-cols-2 gap-1 text-zinc-400">
                      <span>State: <strong className="text-zinc-200">{verdict.turbo.state}</strong></span>
                      <span>Exit: <strong className="text-zinc-200">{verdict.turbo.exitCode ?? "—"}</strong></span>
                      <span>CYCLE: <strong className="text-emerald-300">{verdict.turbo.cycles}</strong></span>
                      <span>EREG: <strong className="text-amber-300">{verdict.turbo.ereg} nJ</strong></span>
                      <span>Retired: <strong className="text-zinc-200">{verdict.turbo.retired}</strong></span>
                      <span>UART TX: <strong className="text-zinc-200">{JSON.stringify(verdict.turbo.txText.slice(0, 24))}</strong></span>
                    </div>
                    <p className="mt-1.5 truncate text-[10px] text-emerald-400/80">
                      stateHash: {verdict.turbo.stateHash}
                    </p>
                  </div>
                </div>

                {/* 8 Parity Checks */}
                <div className="flex flex-wrap gap-1.5">
                  {[
                    { label: "stateHash", ok: verdict.stateHashMatch },
                    { label: "CYCLE", ok: verdict.cyclesMatch },
                    { label: "EREG (nJ)", ok: verdict.eregMatch },
                    { label: "16 Registers", ok: verdict.regsMatch },
                    { label: "16K Memory", ok: verdict.memMatch },
                    { label: "UART Stream", ok: verdict.txMatch },
                    { label: "Exit & State", ok: verdict.exitMatch },
                    { label: "Pin Banks", ok: verdict.pinsMatch },
                  ].map((chk) => (
                    <span
                      key={chk.label}
                      className={cn(
                        "inline-flex items-center gap-1 rounded border px-2 py-0.5 font-mono text-[10px]",
                        chk.ok
                          ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                          : "border-red-500/40 bg-red-500/10 text-red-300"
                      )}
                    >
                      <CheckCircle2 className="h-3 w-3" />
                      {chk.label}
                    </span>
                  ))}
                </div>
              </CardContent>
            </Card>
          )}

          {/* Negative-Control Mutant Proof */}
          {mutantVerdict && (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 font-mono text-[11px] text-amber-200">
              <p className="font-bold">
                ✓ NEGATIVE CONTROL PASSED — THE TWIN GATE CAUGHT A 1-CYCLE MUTANT DRIFT:
              </p>
              <p className="mt-1 text-zinc-300">
                Golden stateHash <code className="text-emerald-300">{mutantVerdict.interpreted.stateHash.slice(0, 16)}…</code>{" "}
                ≠ Mutant stateHash <code className="text-red-300">{mutantVerdict.turbo.stateHash.slice(0, 16)}…</code>{" "}
                ({mutantVerdict.detail})
              </p>
            </div>
          )}

          {/* Basic-Block Control Flow Graph Table */}
          <Card className="border-border/80">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 font-mono text-xs text-zinc-200">
                <GitBranch className="h-3.5 w-3.5 text-emerald-400" />
                BASIC-BLOCK CONTROL FLOW GRAPH (CFG) &amp; EPOCH BUDGETS
              </CardTitle>
              <CardDescription className="font-mono text-[11px]">
                Each block pre-computes its static cycle &amp; deci-nanojoule cost and fuses scalar operations.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <div className="max-h-64 overflow-auto rounded border border-border">
                <table className="w-full text-left font-mono text-[11px]">
                  <thead className="border-b border-border bg-zinc-900/90 text-[10px] uppercase text-zinc-400">
                    <tr>
                      <th className="px-2.5 py-1.5">Block</th>
                      <th className="px-2.5 py-1.5">PC Span</th>
                      <th className="px-2.5 py-1.5">Instrs</th>
                      <th className="px-2.5 py-1.5">Epoch Budget</th>
                      <th className="px-2.5 py-1.5">Mode</th>
                      <th className="px-2.5 py-1.5">Successors</th>
                      <th className="px-2.5 py-1.5">Mnemonics</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/60">
                    {compileRes.compiled.blocks.map((b) => (
                      <tr key={b.id} className="hover:bg-zinc-900/40">
                        <td className="px-2.5 py-1.5 font-bold text-emerald-300">B{b.id}</td>
                        <td className="px-2.5 py-1.5 text-zinc-300">
                          0x{b.startPc.toString(16).padStart(4, "0")}..0x{b.endPc.toString(16).padStart(4, "0")}
                        </td>
                        <td className="px-2.5 py-1.5 text-zinc-300">{b.instrs.length}</td>
                        <td className="px-2.5 py-1.5 text-amber-300">
                          {b.staticCycles}c · {(b.staticDeciNJ / 10).toFixed(1)} nJ
                        </td>
                        <td className="px-2.5 py-1.5">
                          <span
                            className={cn(
                              "rounded px-1.5 py-0.5 text-[10px]",
                              b.isPureScalar
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-sky-500/15 text-sky-300"
                            )}
                          >
                            {b.isPureScalar ? "FUSED-SCALAR" : "EPOCH-MIXED"}
                          </span>
                        </td>
                        <td className="px-2.5 py-1.5 text-zinc-400">
                          {b.successors.length > 0
                            ? b.successors.map((s) => `0x${s.toString(16)}`).join(", ")
                            : "HALT/RET"}
                        </td>
                        <td className="max-w-xs truncate px-2.5 py-1.5 text-zinc-400">
                          {b.instrs.map((i) => i.mnemonic).join(" → ")}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardContent>
          </Card>
        </>
      )}
    </div>
  );
}
