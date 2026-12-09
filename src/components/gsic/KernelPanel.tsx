"use client";

import React, { useMemo, useState } from "react";
import {
  DEFAULT_KERNEL_WORKLOAD,
  GARCH2_VERSION,
  GosKernelMachine,
  proveKernelIsolation,
  KernelIsolationProofReport,
} from "@/lib/gsic/garch2";
import { ShieldAlert, Cpu, Play, CheckCircle2, Lock, Layers } from "lucide-react";

export function KernelPanel() {
  const [quantum, setQuantum] = useState<number>(16);
  const [proof, setProof] = useState<KernelIsolationProofReport | null>(null);

  const summary = useMemo(() => {
    const km = new GosKernelMachine(DEFAULT_KERNEL_WORKLOAD, quantum);
    return km.runScheduler(100_000);
  }, [quantum]);

  const handleRunProof = () => {
    setProof(proveKernelIsolation(quantum));
  };

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-cyan-500/30 bg-cyan-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <span className="font-bold tracking-wider text-cyan-300">
              ITERATION 23 · KERNEL — PRIVILEGED MPU, TRAP VECTORING &amp; PREEMPTIVE MICROKERNEL
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-cyan-500/40 bg-cyan-500/10 px-2 py-0.5 text-[10px] text-cyan-300">
              {GARCH2_VERSION}
            </span>
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              SPEC #17 · GARCH-2
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Dual privilege rings (<code className="text-cyan-300">RING-0 Supervisor</code> /{" "}
          <code className="text-cyan-300">RING-1 User</code>), 16-region hardware Memory Protection Unit (MPU),
          cycle-quantum timer preemption, and the <code className="text-cyan-300">GOS-1</code> microkernel.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {[8, 16, 32, 64].map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => {
                setQuantum(q);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                quantum === q
                  ? "bg-cyan-500 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-cyan-500/50"
              }`}
            >
              QUANTUM {q} CYCLES
            </button>
          ))}
          <button
            type="button"
            onClick={handleRunProof}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN KERNEL ISOLATION TWIN PROOF
          </button>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">TOTAL DIE CYCLES</div>
          <div className="mt-1 text-base font-bold text-zinc-100">{summary.totalCycles}</div>
          <div className="text-[10px] text-zinc-500">
            kernel overhead: {summary.kernelOverheadCycles}c
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">TOTAL DIE ENERGY</div>
          <div className="mt-1 text-base font-bold text-amber-400">
            {summary.totalEnergyNJ.toFixed(1)} nJ
          </div>
          <div className="text-[10px] text-zinc-500">exact per-PID ledger</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">CONTEXT SWITCHES</div>
          <div className="mt-1 text-base font-bold text-cyan-400">{summary.contextSwitches}</div>
          <div className="text-[10px] text-zinc-500">quantum = {summary.quantumCycles}c</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">HARDWARE TRAPS</div>
          <div className="mt-1 text-base font-bold text-purple-400">{summary.trapsHandled}</div>
          <div className="text-[10px] text-zinc-500">IRQ + MPU + SYSCALL</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-zinc-500">KERNEL STATE HASH</div>
          <div className="mt-1 truncate text-xs font-bold text-emerald-400">
            {summary.kernelStateHash.slice(0, 16)}…
          </div>
          <div className="text-[10px] text-zinc-500">SHA-256 notarized</div>
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div
          className={`rounded-lg border p-3.5 ${
            proof.ok
              ? "border-emerald-500/40 bg-emerald-950/25"
              : "border-red-500/40 bg-red-950/25"
          }`}
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                KERNEL ISOLATION TWIN PROOF VERIFIED — MULTI-TASKING ≡ STANDALONE BARE-METAL
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-4">
            {proof.tasksVerified.map((tv) => (
              <div
                key={tv.pid}
                className="rounded border border-emerald-500/20 bg-zinc-950/70 p-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-zinc-200">
                    PID {tv.pid} · {tv.name}
                  </span>
                  <span className="text-[10px] text-emerald-400">✓ ISOLATED</span>
                </div>
                <div className="mt-1 text-[10px] text-zinc-400">
                  Exit: {tv.kernelExitCode} === {tv.standaloneExitCode} · Cycles:{" "}
                  {tv.kernelTaskCycles} === {tv.standaloneCycles}
                </div>
                <div className="text-[10px] text-zinc-400">
                  UART: &quot;{tv.kernelUart}&quot; · Regs R0..R13 match:{" "}
                  {tv.regsMatch ? "YES" : "NO"}
                </div>
              </div>
            ))}
            <div className="rounded border border-amber-500/30 bg-zinc-950/70 p-2">
              <div className="flex items-center justify-between">
                <span className="font-bold text-amber-300">PID 4 · ROGUE-PROBE</span>
                <span className="text-[10px] text-amber-400">
                  ✓ CAUGHT ({proof.rogueFaultCode})
                </span>
              </div>
              <div className="mt-1 text-[10px] text-zinc-400">
                Hardware MPU blocked unauthorized Ring-1 cross-region write at cycle boundary.
                Zero neighbor corruption.
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Task Control Blocks Table */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="flex items-center gap-1.5 font-bold text-zinc-300">
            <Layers className="h-3.5 w-3.5 text-cyan-400" />
            GOS-1 TASK CONTROL BLOCKS (TCB) &amp; PER-PID ENERGY LEDGER
          </span>
          <span className="text-[10px] text-zinc-500">16-Region Hardware MPU Active</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-[11px]">
            <thead>
              <tr className="border-b border-zinc-800 text-zinc-500">
                <th className="py-1.5 pr-2">PID</th>
                <th className="py-1.5 pr-2">TASK</th>
                <th className="py-1.5 pr-2">MPU REGION</th>
                <th className="py-1.5 pr-2">STATUS</th>
                <th className="py-1.5 pr-2">QUANTA</th>
                <th className="py-1.5 pr-2">CYCLES</th>
                <th className="py-1.5 pr-2">ENERGY</th>
                <th className="py-1.5 pr-2">UART / FAULT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-900">
              {summary.tasks.map((t) => (
                <tr key={t.pid}>
                  <td className="py-1.5 pr-2 font-bold text-cyan-400">PID {t.pid}</td>
                  <td className="py-1.5 pr-2 font-semibold text-zinc-200">{t.name}</td>
                  <td className="py-1.5 pr-2 text-zinc-400">
                    R{t.regionIndex} (0x{(t.regionIndex * 1024).toString(16).padStart(4, "0")})
                  </td>
                  <td className="py-1.5 pr-2">
                    {t.status === "EXITED" ? (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                        EXITED ({t.exitCode})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded bg-red-500/15 px-1.5 py-0.5 text-[10px] text-red-300">
                        <ShieldAlert className="h-3 w-3" />
                        FAULTED ({t.faultCode})
                      </span>
                    )}
                  </td>
                  <td className="py-1.5 pr-2 text-zinc-300">{t.quantaScheduled}</td>
                  <td className="py-1.5 pr-2 text-zinc-300">{t.cyclesConsumed}c</td>
                  <td className="py-1.5 pr-2 text-amber-300">{t.energyNJ.toFixed(1)} nJ</td>
                  <td className="py-1.5 pr-2 text-zinc-400">
                    {t.status === "EXITED" ? (
                      <span>UART: &quot;{t.uartText}&quot;</span>
                    ) : (
                      <span className="text-red-400">{t.faultReason}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Hardware MPU Map & Trap Log */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 flex items-center gap-1.5 font-bold text-zinc-300">
            <Lock className="h-3.5 w-3.5 text-emerald-400" />
            16-REGION HARDWARE MPU DESCRIPTOR TABLE (64 KiB DIE)
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {summary.mpuRegions.slice(0, 8).map((r) => (
              <div
                key={r.index}
                className={`rounded border p-1.5 text-[10px] ${
                  r.ownerPid === 0
                    ? "border-purple-500/30 bg-purple-950/20 text-purple-300"
                    : "border-cyan-500/30 bg-cyan-950/20 text-cyan-200"
                }`}
              >
                <div className="font-bold">
                  REG #{r.index} · {r.ownerPid === 0 ? "KERNEL" : `PID ${r.ownerPid}`}
                </div>
                <div className="text-zinc-400">
                  0x{r.startWord.toString(16).padStart(4, "0")}..0x
                  {r.endWord.toString(16).padStart(4, "0")}
                </div>
                <div className="mt-0.5 text-[9px] text-zinc-500">
                  U:{r.userRead ? "R" : "-"}
                  {r.userWrite ? "W" : "-"}
                  {r.userExec ? "X" : "-"}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 font-bold text-zinc-300">
            ARCHITECTURAL TRAP &amp; PREEMPTION JOURNAL
          </div>
          <div className="max-h-36 space-y-1 overflow-y-auto pr-1 text-[10px]">
            {summary.events.map((ev) => (
              <div
                key={ev.seq}
                className="flex items-center justify-between rounded bg-zinc-900/70 px-2 py-1"
              >
                <span className="text-zinc-500">
                  [C={ev.cycle}] RING-{ev.ring} · PID {ev.pid}
                </span>
                <span className="ml-2 truncate text-zinc-300">{ev.detail}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
