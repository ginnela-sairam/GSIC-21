"use client";

import React, { useMemo, useState } from "react";
import {
  CORTEX_VOCAB,
  CortexTwinProofReport,
  GCORTEX_VERSION,
  proveCortexTwin,
  QuantizationMode,
  runCortexInference,
} from "@/lib/gsic/gcortex";
import { BrainCircuit, CheckCircle2, Play, Sparkles, Zap } from "lucide-react";

const SAMPLE_PROMPTS = [
  "gsic cloud silicon runs",
  "open die proves truth",
  "free forever for humanity",
];

export function CortexPanel() {
  const [prompt, setPrompt] = useState<string>(SAMPLE_PROMPTS[0]);
  const [quantMode, setQuantMode] = useState<QuantizationMode>("INT8");
  const [proof, setProof] = useState<CortexTwinProofReport | null>(null);

  const trace = useMemo(() => {
    return runCortexInference(prompt, 4, "MANAS-T16-SYSTOLIC", quantMode);
  }, [prompt, quantMode]);

  const handleRunProof = () => {
    setProof(proveCortexTwin(prompt, quantMode));
  };

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-fuchsia-500/30 bg-fuchsia-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-4 w-4 text-fuchsia-400" />
            <span className="font-bold tracking-wider text-fuchsia-300">
              ITERATION 25 · CORTEX — BIT-EXACT INTEGER TRANSFORMER &amp; EDGE LLM COMPILER
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-fuchsia-500/40 bg-fuchsia-500/10 px-2 py-0.5 text-[10px] text-fuchsia-300">
              {GCORTEX_VERSION}
            </span>
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              SPEC #19 · GCORTEX-1
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Eliminates GPU floating-point drift forever. Compiles causal Multi-Head{" "}
          <code className="text-fuchsia-300">QKV Attention</code>,{" "}
          <code className="text-fuchsia-300">RMSNorm</code>, and{" "}
          <code className="text-fuchsia-300">SwiGLU</code> into bit-exact integer systolic tiles across{" "}
          <code className="text-fuchsia-300">MANAS-T16</code>,{" "}
          <code className="text-fuchsia-300">OMKAR-SIMT32</code>, and{" "}
          <code className="text-fuchsia-300">AISC-1</code>.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {SAMPLE_PROMPTS.map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => {
                setPrompt(p);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                prompt === p
                  ? "bg-fuchsia-500 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-fuchsia-500/50"
              }`}
            >
              &quot;{p}&quot;
            </button>
          ))}

          {(["INT8", "INT4"] as const).map((qm) => (
            <button
              key={qm}
              type="button"
              onClick={() => {
                setQuantMode(qm);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-bold transition ${
                quantMode === qm
                  ? "bg-amber-400 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-amber-300"
              }`}
            >
              {qm} WEIGHTS
            </button>
          ))}

          <button
            type="button"
            onClick={handleRunProof}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN CORTEX TWIN PROOF
          </button>
        </div>
      </div>

      {/* Autoregressive Stream Card */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 font-bold text-zinc-300">
            <Sparkles className="h-3.5 w-3.5 text-fuchsia-400" />
            DETERMINISTIC AUTOREGRESSIVE TOKEN STREAM · PRAGATI-NANO-1 ({trace.quantMode})
          </span>
          <span className="text-[10px] text-emerald-400">
            inferenceHash: {trace.inferenceHash.slice(0, 16)}…
          </span>
        </div>

        <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
          {trace.promptTokens.map((t, idx) => (
            <span
              key={`p-${idx}`}
              className="rounded border border-zinc-700 bg-zinc-900 px-2.5 py-1 text-xs text-zinc-300"
            >
              {t}{" "}
              <span className="text-[10px] text-zinc-500">#{trace.promptTokenIds[idx]}</span>
            </span>
          ))}
          <span className="px-1 text-fuchsia-400">▸</span>
          {trace.generatedTokens.map((t, idx) => (
            <span
              key={`g-${idx}`}
              className="rounded border border-fuchsia-500/50 bg-fuchsia-950/40 px-2.5 py-1 text-xs font-bold text-fuchsia-200"
            >
              {t}{" "}
              <span className="text-[10px] text-fuchsia-400">
                #{trace.generatedTokenIds[idx]}
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                CORTEX TWIN PROOF VERIFIED — SCALAR AISC-1 ≡ 32-LANE SIMT GPU ≡ MANAS-T16 SYSTOLIC
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {proof.backends.map((b) => (
              <div
                key={b.backend}
                className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-fuchsia-300">{b.backend}</span>
                  <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] text-emerald-300">
                    {b.speedupVsScalar}× SPEEDUP
                  </span>
                </div>
                <div className="mt-1 text-[11px] text-zinc-300">
                  Cycles: <span className="font-bold">{b.cycles}c</span> · Energy:{" "}
                  <span className="font-bold text-amber-300">{b.energyNJ} nJ</span>
                </div>
                <div className="mt-0.5 truncate text-[10px] text-zinc-500">
                  hash: {b.inferenceHash.slice(0, 20)}…
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Attention Map & Final Vocabulary Logits */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="font-bold text-zinc-300">
              CAUSAL MULTI-HEAD Q8 ATTENTION WEIGHTS (SUM = 256)
            </span>
            <span className="text-[10px] text-zinc-500">2 Heads × 4D</span>
          </div>
          <div className="space-y-2">
            {trace.attentionWeightsQ8.map((headProbs, hIdx) => (
              <div key={hIdx} className="rounded border border-zinc-800/80 bg-zinc-900/50 p-2">
                <div className="mb-1 text-[10px] font-bold text-fuchsia-300">
                  ATTENTION HEAD #{hIdx}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {headProbs.map((q8, pos) => (
                    <div
                      key={pos}
                      className="rounded border border-fuchsia-500/20 bg-zinc-950 px-2 py-1 text-[10px]"
                    >
                      <span className="text-zinc-500">pos {pos}:</span>{" "}
                      <span className="font-bold text-fuchsia-300">{q8}/256</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 flex items-center justify-between">
            <span className="flex items-center gap-1.5 font-bold text-zinc-300">
              <Zap className="h-3.5 w-3.5 text-amber-400" />
              INTEGER LOGIT VECTOR &amp; AISC-1 DIE SPOT-CHECK
            </span>
            <span className="text-[10px] text-emerald-400">
              AISC-1 Die Exit: {trace.aiscDieSpotCheckExit}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {trace.finalLogits.slice(0, 12).map((l, idx) => (
              <div
                key={idx}
                className="rounded border border-zinc-800 bg-zinc-900/60 p-1.5 text-[10px]"
              >
                <div className="truncate text-zinc-400">
                  #{idx} {CORTEX_VOCAB[idx]}
                </div>
                <div className="font-bold text-zinc-100">{l}</div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
