"use client";

import React, { useMemo, useState } from "react";
import { PRAGATI_G1, Machine } from "@/lib/gsic/aisc";
import { assemble } from "@/lib/gsic/assembler";
import {
  EdgeBridgeTransport,
  exportEdgeCapsule,
  GEDGE_VERSION,
  generateEmbeddableCartridge,
  proveVishwaEdgeMigrationTwin,
  VISHWA_SHOWCASE_GASM,
  VishwaMigrationTwinProofReport,
  createHardwareBridgeFrame,
} from "@/lib/gsic/gedge";
import { CheckCircle2, Globe2, Play, RadioTower, Share2 } from "lucide-react";

export function VishwaPanel() {
  const [checkpoint, setCheckpoint] = useState<number>(45);
  const [transport, setTransport] = useState<EdgeBridgeTransport>("WEBSERIAL-UART");
  const [proof, setProof] = useState<VishwaMigrationTwinProofReport | null>(null);

  const { capsule, cartridge, frame } = useMemo(() => {
    const asm = assemble(VISHWA_SHOWCASE_GASM, PRAGATI_G1);
    const m = new Machine(PRAGATI_G1);
    m.loadImage(asm.image, asm.entryAddr);
    m.setInputPin(0, 1);
    for (let i = 0; i < checkpoint && m.state.status === "RUNNING"; i++) {
      m.step();
    }
    const cap = exportEdgeCapsule(m);
    const cart = generateEmbeddableCartridge(cap, "PRAGATI-G1 · VISHWA Edge Die");
    const hwFrame = createHardwareBridgeFrame(transport, 1, m);
    return { capsule: cap, cartridge: cart, frame: hwFrame };
  }, [checkpoint, transport]);

  const liveProof = useMemo(
    () => proveVishwaEdgeMigrationTwin(checkpoint),
    [checkpoint]
  );

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-emerald-500/30 bg-emerald-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Globe2 className="h-4 w-4 text-emerald-400" />
            <span className="font-bold tracking-wider text-emerald-300">
              ITERATION 28 · VISHWA — EDGE MICRO-VM, LIVE DIE MIGRATION &amp; &lt;gsic-chip&gt; CARTRIDGE
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              {GEDGE_VERSION}
            </span>
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
              SPEC #22 · GEDGE-1 · PHASE II CROWN
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Suspend a running cloud chip at any clock cycle, teleport its sparse{" "}
          <code className="text-emerald-300">.gedge.json</code> state capsule across the network to any
          browser, phone, or IoT gateway, and resume execution with zero cycle or energy drift.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[10px] text-zinc-400">MIGRATION CHECKPOINT:</span>
          {[15, 45, 90, 140].map((step) => (
            <button
              key={step}
              type="button"
              onClick={() => {
                setCheckpoint(step);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                checkpoint === step
                  ? "bg-emerald-400 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-emerald-500/50"
              }`}
            >
              STEP #{step}
            </button>
          ))}

          {(
            ["WEBSERIAL-UART", "WEBBLUETOOTH-GATT", "MQTT-WS-BRIDGE"] as const
          ).map((tr) => (
            <button
              key={tr}
              type="button"
              onClick={() => setTransport(tr)}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                transport === tr
                  ? "bg-cyan-400 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-cyan-300"
              }`}
            >
              {tr}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setProof(proveVishwaEdgeMigrationTwin(checkpoint))}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN EDGE MIGRATION TWIN PROOF
          </button>
        </div>
      </div>

      {/* Metrics Bar */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">MIDPOINT CAPSULE WORDS</div>
          <div className="mt-1 text-base font-bold text-zinc-100">
            {capsule.sparseMem.length} non-zero
          </div>
          <div className="text-[10px] text-zinc-500">at PC=0x{capsule.pc.toString(16)}</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">TOTAL RESUMED CYCLES</div>
          <div className="mt-1 text-base font-bold text-emerald-300">
            {liveProof.migratedCycles}c
          </div>
          <div className="text-[10px] text-zinc-500">
            direct: {liveProof.uninterruptedCycles}c
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">TOTAL RESUMED ENERGY</div>
          <div className="mt-1 text-base font-bold text-amber-300">
            {(liveProof.migratedDeciNJ / 10).toFixed(1)} nJ
          </div>
          <div className="text-[10px] text-zinc-500">bit-exact energy continuity</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">HARDWARE BRIDGE TRANSPORT</div>
          <div className="mt-1 truncate text-xs font-bold text-cyan-300">{frame.transport}</div>
          <div className="text-[10px] text-zinc-500">
            frameHash: {frame.frameHash.slice(0, 12)}…
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-zinc-500">CAPSULE SHA-256</div>
          <div className="mt-1 truncate text-xs font-bold text-emerald-400">
            {capsule.capsuleHash.slice(0, 16)}…
          </div>
          <div className="text-[10px] text-zinc-500">GEDGE-1 notarized</div>
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                VISHWA EDGE MIGRATION TWIN PROOF VERIFIED — CLOUD-TO-EDGE TELEPORT ≡ UNINTERRUPTED DIE
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">Uninterrupted Final State Hash</div>
              <div className="truncate font-bold text-emerald-300">
                {proof.uninterruptedStateHash}
              </div>
            </div>
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">Suspended → Migrated → Resumed State Hash</div>
              <div className="truncate font-bold text-emerald-300">
                {proof.migratedStateHash}
              </div>
            </div>
            <div className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2">
              <div className="text-zinc-400">Cycle, Energy &amp; Exit Parity</div>
              <div className="font-bold text-emerald-300">
                {proof.migratedCycles}c · {(proof.migratedDeciNJ / 10).toFixed(1)} nJ · exit=
                {proof.migratedExit}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* <gsic-chip> Cartridge & Serverless Edge Worker */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-300">
            <Share2 className="h-3.5 w-3.5 text-emerald-400" />
            UNIVERSAL &lt;gsic-chip&gt; WEB COMPONENT CARTRIDGE
          </div>
          <pre className="overflow-x-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-emerald-200">
            {cartridge.htmlCustomElementSnippet}
          </pre>
          <div className="mt-2 rounded bg-zinc-900/90 p-2 text-[10px] text-amber-300">
            {cartridge.npmQuickstartSh}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-300">
            <RadioTower className="h-3.5 w-3.5 text-cyan-400" />
            SERVERLESS EDGE WORKER (CLOUDFLARE / VERCEL EDGE / DENO)
          </div>
          <pre className="max-h-48 overflow-y-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-cyan-200">
            {cartridge.cloudflareEdgeWorkerJs}
          </pre>
        </div>
      </div>
    </div>
  );
}
