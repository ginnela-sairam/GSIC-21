"use client";

import React, { useMemo, useState } from "react";
import {
  compileC99ToAisc,
  DEFAULT_C99_PROGRAMS,
  GPOSIX_VERSION,
  PosixTwinProofReport,
  provePosixTwin,
} from "@/lib/gsic/gposix";
import { CheckCircle2, FileCode2, FolderTree, Play, Terminal } from "lucide-react";

export function PosixPanel() {
  const [selectedId, setSelectedId] = useState<string>(DEFAULT_C99_PROGRAMS[0].id);
  const [proof, setProof] = useState<PosixTwinProofReport | null>(null);

  const activeProg = useMemo(
    () => DEFAULT_C99_PROGRAMS.find((p) => p.id === selectedId) ?? DEFAULT_C99_PROGRAMS[0],
    [selectedId]
  );

  const compiled = useMemo(
    () => compileC99ToAisc(activeProg.cSource),
    [activeProg]
  );

  const liveProof = useMemo(
    () => provePosixTwin(activeProg.cSource, activeProg.id),
    [activeProg]
  );

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-teal-500/30 bg-teal-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileCode2 className="h-4 w-4 text-teal-400" />
            <span className="font-bold tracking-wider text-teal-300">
              ITERATION 27 · POSIX — C99 SYSTEMS COMPILER (LANGUAGE #12) &amp; GVFS-1 FILE SYSTEM
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-teal-500/40 bg-teal-500/10 px-2 py-0.5 text-[10px] text-teal-300">
              {GPOSIX_VERSION}
            </span>
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              SPEC #21 · GPOSIX-1
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Compiles structured <code className="text-teal-300">C99</code> systems programs directly
          into AISC-1 silicon instructions alongside the content-addressed{" "}
          <code className="text-teal-300">GVFS-1</code> virtual filesystem.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {DEFAULT_C99_PROGRAMS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => {
                setSelectedId(p.id);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                selectedId === p.id
                  ? "bg-teal-400 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-teal-500/50"
              }`}
            >
              {p.title}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setProof(provePosixTwin(activeProg.cSource, activeProg.id))}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN POSIX TWIN PROOF
          </button>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">COMPILED AISC-1 WORDS</div>
          <div className="mt-1 text-base font-bold text-zinc-100">{compiled.image.length}</div>
          <div className="text-[10px] text-zinc-500">{compiled.variables.length} C99 locals</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">RETURN (EXIT CODE)</div>
          <div className="mt-1 text-base font-bold text-teal-300">
            {liveProof.aiscExitCode}
          </div>
          <div className="text-[10px] text-zinc-500">
            C99 oracle: {liveProof.c99ExitCode}
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">DIE CYCLES / ENERGY</div>
          <div className="mt-1 text-base font-bold text-amber-300">
            {liveProof.aiscCycles}c · {liveProof.aiscEnergyNJ} nJ
          </div>
          <div className="text-[10px] text-zinc-500">PRAGATI-G1 execution</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">STDOUT STREAM</div>
          <div className="mt-1 truncate text-base font-bold text-emerald-300">
            &quot;{liveProof.aiscStdout.trim()}&quot;
          </div>
          <div className="text-[10px] text-zinc-500">UART TX fd=1</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-zinc-500">GVFS-1 ROOT HASH</div>
          <div className="mt-1 truncate text-xs font-bold text-emerald-400">
            {liveProof.aiscVfsRootHash.slice(0, 16)}…
          </div>
          <div className="text-[10px] text-zinc-500">Merkle filesystem state</div>
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                POSIX TWIN PROOF VERIFIED — C99 REFERENCE AST ≡ COMPILED AISC-1 SILICON + GVFS-1
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">Return Value Parity</div>
              <div className="font-bold text-emerald-300">
                C99 ({proof.c99ExitCode}) === AISC-1 ({proof.aiscExitCode})
              </div>
            </div>
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">Standard Output Parity</div>
              <div className="font-bold text-emerald-300">
                &quot;{proof.c99Stdout.trim()}&quot; === &quot;{proof.aiscStdout.trim()}&quot;
              </div>
            </div>
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">GVFS-1 Merkle Root Parity</div>
              <div className="truncate font-bold text-emerald-300">
                {proof.aiscVfsRootHash.slice(0, 24)}…
              </div>
            </div>
          </div>
        </div>
      )}

      {/* C99 Source vs Compiled GASM & GVFS-1 Tree */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-300">
            <Terminal className="h-3.5 w-3.5 text-teal-400" />
            C99 SOURCE (LANGUAGE #12)
          </div>
          <pre className="overflow-x-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-teal-200">
            {activeProg.cSource}
          </pre>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 font-bold text-zinc-300">
            EMITTED AISC-1 GASM ASSEMBLY
          </div>
          <pre className="max-h-56 overflow-y-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-amber-200">
            {compiled.gasmSource}
          </pre>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-300">
            <FolderTree className="h-3.5 w-3.5 text-emerald-400" />
            GVFS-1 VIRTUAL FILESYSTEM SNAPSHOT
          </div>
          <div className="space-y-2">
            {liveProof.vfsEntries.map((f) => (
              <div
                key={f.path}
                className="rounded border border-zinc-800 bg-zinc-900/60 p-2 text-[10px]"
              >
                <div className="flex items-center justify-between font-bold text-teal-300">
                  <span>{f.path}</span>
                  <span className="text-zinc-500">{f.sizeBytes} B</span>
                </div>
                <div className="mt-0.5 truncate text-zinc-300">{f.content}</div>
                <div className="mt-0.5 truncate text-[9px] text-zinc-500">
                  sha256: {f.sha256.slice(0, 24)}…
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
