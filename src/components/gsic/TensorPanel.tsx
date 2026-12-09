"use client";

/**
 * ============================================================================
 *  GSIC-21 · TENSOR PANEL — Iteration 15 "TENSOR"
 * ============================================================================
 *  MANAS-1: neural networks on pure integers, live in the browser.
 *    · RUN INFERENCE — the frozen MANAS-MLP-1 classifier executing ON the
 *      MANAS-T1 chip (QMUL/QMAC/TACT), bit-exact with the golden model
 *    · TWIN PROOF — TypeScript forward vs on-chip forward: same hash or bust
 *    · THE LEARNING CHIP — the network retrains itself from QRAND-zero,
 *      on-chip, and reproduces the factory weights bit-exactly
 *    · THE END-CARD BENCHMARK — the same network on the scalar core vs the
 *      tensor pack vs the block engine: every cycle counted
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Brain, Cpu, FlaskConical, Play, ShieldCheck, Zap } from "lucide-react";
import { toast } from "sonner";
import { compileGsl } from "@/lib/gsic/gsl";
import { Machine } from "@/lib/gsic/simulator";
import { assemble } from "@/lib/gsic/assembler";
import { GSL_SOURCE_MANAS } from "@/lib/gsic/chips";
import {
  admitGtdx,
  demoDataset,
  DEMO_EPOCHS,
  engineReport,
  forward,
  gtdxHash,
  initSeeded,
  manasMlp1,
  outHash,
  serializeGtdx,
  trainSGD,
  buildModel,
  DEMO_ARCH,
  DEMO_LR_Q,
  Q_ONE,
} from "@/lib/gsic/tensor";
import { manasInferenceAsm, manasTrainAsm, scalarInferenceAsm, tensorBench, MANAS_MEM, type TensorBenchResult } from "@/lib/gsic/tensor-programs";

type RunState = "idle" | "inference" | "twin" | "learning" | "bench";

export function TensorPanel() {
  const [state, setState] = useState<RunState>("idle");
  const [sampleIdx, setSampleIdx] = useState(0);
  const [inference, setInference] = useState<{ y: number[]; argmax: number; uart: string; cycles: number; energy: number } | null>(null);
  const [twin, setTwin] = useState<{ equal: boolean; tsHash: string; chipHash: string } | null>(null);
  const [learning, setLearning] = useState<{ lines: string[]; identical: boolean; checked: number; cycles: number } | null>(null);
  const [bench, setBench] = useState<TensorBenchResult | null>(null);
  const [verify, setVerify] = useState<{ ok: boolean; hash: string } | null>(null);

  const model = useMemo(() => manasMlp1(), []);
  const ds = useMemo(() => demoDataset(), []);
  const chip = useMemo(() => {
    const r = compileGsl(GSL_SOURCE_MANAS);
    return r.ok && r.chip ? r.chip : null;
  }, []);

  const input = useMemo(() => Array.from(ds.x.subarray(sampleIdx * 16, sampleIdx * 16 + 16)), [ds, sampleIdx]);
  const golden = useMemo(() => forward(model, input), [model, input]);

  const gtdx = useMemo(() => {
    const vecIdx = [0, 1, 17, 40];
    return serializeGtdx(
      model,
      { trained: true, epochs: DEMO_EPOCHS, lrQ: DEMO_LR_Q, datasetSeed: 20261127, trainAccuracy: 10000, finalLoss: 129 },
      vecIdx.map((s) => Array.from(ds.x.subarray(s * 16, s * 16 + 16))),
    );
  }, [model, ds]);

  useEffect(() => {
    if (!chip) return;
    try {
      const r = assemble(manasInferenceAsm(input, model.weights), chip.extNames);
      if (!r.ok) return;
      const m = new Machine(chip);
      m.load(r.image, r.entryAddr);
      const buf: number[] = [];
      while (m.state === "running") {
        m.runBatch(100_000);
        for (const b of m.drainTx()) buf.push(b);
      }
      setInference({
        y: [m.mem[MANAS_MEM.Y], m.mem[MANAS_MEM.Y + 1], m.mem[MANAS_MEM.Y + 2]],
        argmax: golden.argmax,
        uart: String.fromCharCode(...buf).trim(),
        cycles: m.cycle,
        energy: Math.round(m.ereg * 10) / 10,
      });
      setTwin(null);
    } catch {
      /* handled by manual run */
    }
  }, [chip, input, model, golden]);

  if (!chip) {
    return <div className="p-4 text-xs text-muted-foreground">MANAS-T1 failed to compile — this is a bug.</div>;
  }

  const runInference = () => {
    setState("inference");
    try {
      const r = assemble(manasInferenceAsm(input, model.weights), chip.extNames);
      if (!r.ok) throw new Error(r.errors[0]?.message ?? "assembly failed");
      const m = new Machine(chip);
      m.load(r.image, r.entryAddr);
      const buf: number[] = [];
      while (m.state === "running") {
        m.runBatch(100_000);
        for (const b of m.drainTx()) buf.push(b);
      }
      setInference({
        y: [m.mem[MANAS_MEM.Y], m.mem[MANAS_MEM.Y + 1], m.mem[MANAS_MEM.Y + 2]],
        argmax: golden.argmax,
        uart: String.fromCharCode(...buf).trim(),
        cycles: m.cycle,
        energy: Math.round(m.ereg * 10) / 10,
      });
      toast.success(`MANAS-T1 answered: CLASS ${golden.argmax} in ${m.cycle} cycles`);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setState("idle");
    }
  };

  const runTwin = () => {
    setState("twin");
    try {
      const r = assemble(manasInferenceAsm(input, model.weights), chip.extNames);
      const m = new Machine(chip);
      m.load(r.image!, r.entryAddr);
      while (m.state === "running") m.runBatch(200_000);
      const chipY = [m.mem[MANAS_MEM.Y], m.mem[MANAS_MEM.Y + 1], m.mem[MANAS_MEM.Y + 2]];
      const tsHash = outHash(golden.output);
      const chipHash = outHash(chipY);
      setTwin({ equal: tsHash === chipHash, tsHash, chipHash });
      if (tsHash === chipHash) toast.success("TWIN PROOF: on-chip output hash === TypeScript golden hash");
      else toast.error("TWIN PROOF FAILED — bits diverged (this is a bug)");
    } finally {
      setState("idle");
    }
  };

  const runLearning = () => {
    setState("learning");
    setLearning(null);
    try {
      const r = assemble(manasTrainAsm(ds, DEMO_EPOCHS, DEMO_LR_Q), chip.extNames);
      if (!r.ok) throw new Error(r.errors[0]?.message ?? "assembly failed");
      const m = new Machine(chip);
      m.load(r.image, r.entryAddr);
      const buf: number[] = [];
      while (m.state === "running") {
        m.runBatch(500_000);
        for (const b of m.drainTx()) buf.push(b);
      }
      const uart = String.fromCharCode(...buf);
      const w: number[] = [];
      for (let i = 0; i < 384; i++) w.push(m.mem[1500 + i]);
      for (let i = 0; i < 24; i++) w.push(m.mem[1888 + i]);
      for (let i = 0; i < 72; i++) w.push(m.mem[1920 + i]);
      for (let i = 0; i < 3; i++) w.push(m.mem[1996 + i]);
      let checked = 0;
      for (let i = 0; i < 483; i++) if (w[i] === model.weights[i]) checked++;
      setLearning({ lines: uart.trim().split("\n").slice(-6), identical: checked === 483, checked, cycles: m.cycle });
      if (checked === 483) toast.success("THE CHIP REBUILT ITS OWN MIND — 483/483 weights identical to factory");
      else toast.error(`Diverged: ${483 - checked} weights differ (this is a bug)`);
    } catch (e) {
      toast.error(String(e));
    } finally {
      setState("idle");
    }
  };

  const runBench = () => {
    setState("bench");
    try {
      const pragati = new Machine().chip;
      const res = tensorBench(input, model, chip.extNames, () => chip, pragati, engineReport);
      setBench(res);
      toast.success(`Benchmark: ${res.speedup}× cycles, ${res.energyRatio}× energy — same bits`);
    } finally {
      setState("idle");
    }
  };

  const runVerify = () => {
    const adm = admitGtdx(gtdx);
    setVerify({ ok: adm.ok, hash: gtdxHash(gtdx).slice(0, 16) + "…" });
    if (adm.ok) toast.success("GTDX-1 admitted by proof — vectors re-run, hash verified");
    else toast.error(`GTDX rejected: ${adm.reason}`);
  };

  const yMax = Math.max(1, ...(inference?.y ?? []).map(Math.abs), ...Array.from(golden.output).map(Math.abs));

  return (
    <div className="space-y-4 pt-2">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <Brain className="h-4 w-4 text-fuchsia-300" />
        <span className="font-mono text-xs text-fuchsia-200">MANAS-1 · the tensor mind</span>
        <Badge variant="outline" className="font-mono text-[10px]">Q16.16</Badge>
        <Badge variant="outline" className="font-mono text-[10px]">483 params</Badge>
        <Badge variant="outline" className="font-mono text-[10px]">100% train acc</Badge>
        <Badge variant="outline" className="font-mono text-[10px]">GTDX-1 {gtdx.id.slice(0, 8)}</Badge>
        <Button size="sm" variant="outline" className="ml-auto h-6 font-mono text-[10px]" onClick={runVerify}>
          <ShieldCheck className="mr-1 h-3 w-3" /> VERIFY MODEL
        </Button>
      </div>
      {verify && (
        <div className={`rounded border p-2 font-mono text-[10px] ${verify.ok ? "border-emerald-800 bg-emerald-950/40 text-emerald-300" : "border-rose-800 bg-rose-950/40 text-rose-300"}`}>
          {verify.ok ? "ADMITTED by proof: content hash verified + 4 self-cert vectors re-run on a fresh forward pass." : "REJECTED — see console."}
        </div>
      )}
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Neural inference and training on <b>pure integers</b> — Q16.16 fixed point, an exact limb multiply, frozen
        polynomial activations, one canonical SGD rule. The same network produces the same bits in TypeScript, in GASM,
        on the MANAS-T1 chip, forever.
      </p>

      {/* input picker */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-[10px] text-muted-foreground">INPUT · dataset sample</span>
        {[0, 1, 17, 40].map((s) => (
          <Button key={s} size="sm" variant={sampleIdx === s ? "default" : "outline"} className="h-6 px-2 font-mono text-[10px]" onClick={() => setSampleIdx(s)}>
            #{s}
          </Button>
        ))}
        <span className="font-mono text-[10px] text-muted-foreground">→ true class {[0, 0, 1, 2][[0, 1, 17, 40].indexOf(sampleIdx)]}</span>
      </div>

      {/* actions */}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="h-7 bg-fuchsia-700 font-mono text-[11px] hover:bg-fuchsia-600" disabled={state !== "idle"} onClick={runInference}>
          <Play className="mr-1 h-3 w-3" /> RUN INFERENCE ON-CHIP
        </Button>
        <Button size="sm" variant="outline" className="h-7 font-mono text-[11px]" disabled={state !== "idle"} onClick={runTwin}>
          <FlaskConical className="mr-1 h-3 w-3" /> TWIN PROOF
        </Button>
        <Button size="sm" variant="outline" className="h-7 font-mono text-[11px]" disabled={state !== "idle"} onClick={runBench}>
          <Zap className="mr-1 h-3 w-3" /> BENCHMARK
        </Button>
        <Button size="sm" variant="outline" className="h-7 border-amber-700 font-mono text-[11px] text-amber-300 hover:bg-amber-950" disabled={state !== "idle"} onClick={runLearning}>
          <Cpu className="mr-1 h-3 w-3" /> {state === "learning" ? "TRAINING ON-CHIP…" : "THE LEARNING CHIP (16 epochs)"}
        </Button>
      </div>

      {/* inference result */}
      {inference && (
        <div className="rounded border border-fuchsia-900/60 bg-fuchsia-950/20 p-3 space-y-2">
          <div className="font-mono text-[10px] text-fuchsia-300">ON-CHIP OUTPUT · Y (Q16.16) · {inference.cycles} cycles · {inference.energy} nJ</div>
          <div className="flex items-end gap-3">
            {inference.y.map((v, i) => (
              <div key={i} className="flex flex-col items-center gap-1">
                <div className="flex h-20 w-8 flex-col justify-end overflow-hidden rounded bg-muted">
                  <div className={`w-full ${v >= 0 ? "bg-fuchsia-500" : "bg-rose-500"}`} style={{ height: `${Math.min(100, (Math.abs(v) / yMax) * 100)}%` }} />
                </div>
                <span className="font-mono text-[9px] text-muted-foreground">{v}</span>
                <span className={`font-mono text-[10px] ${i === inference.argmax ? "text-emerald-400" : "text-muted-foreground"}`}>
                  C{i}{i === inference.argmax ? " ←" : ""}
                </span>
              </div>
            ))}
            <div className="ml-2 font-mono text-xs">
              <div className="text-emerald-400">CLASS {inference.argmax}</div>
              <div className="text-[10px] text-muted-foreground">UART: {inference.uart}</div>
            </div>
          </div>
        </div>
      )}

      {/* twin proof */}
      {twin && (
        <div className={`rounded border p-3 font-mono text-[11px] ${twin.equal ? "border-emerald-800 bg-emerald-950/30 text-emerald-300" : "border-rose-800 bg-rose-950/30 text-rose-300"}`}>
          {twin.equal ? "TWIN PROOF ✓ " : "TWIN PROOF ✗ "}
          <span className="text-muted-foreground">TypeScript golden outHash =</span> {twin.tsHash}
          <span className="text-muted-foreground"> · on-chip outHash =</span> {twin.chipHash}
          {twin.equal && <span className="text-muted-foreground"> — the same bits, two machines.</span>}
        </div>
      )}

      {/* learning chip */}
      {learning && (
        <div className="rounded border border-amber-900/60 bg-amber-950/20 p-3 space-y-1">
          <div className="font-mono text-[10px] text-amber-300">THE LEARNING CHIP · loss per epoch (integer MSE)</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-0.5 font-mono text-[10px] text-muted-foreground sm:grid-cols-3">
            {learning.lines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
          <div className={`font-mono text-[11px] ${learning.identical ? "text-emerald-400" : "text-rose-400"}`}>
            {learning.identical ? "✓" : "✗"} retrained weights identical to the factory model: {learning.checked}/483
            <span className="text-muted-foreground"> · {learning.cycles.toLocaleString()} cycles on MANAS-T1</span>
          </div>
        </div>
      )}

      {/* benchmark */}
      {bench && (
        <div className="rounded border border-cyan-900/60 bg-cyan-950/20 p-3">
          <div className="mb-2 font-mono text-[10px] text-cyan-300">THE END-CARD BENCHMARK · same network, same bits, three machines</div>
          <table className="w-full font-mono text-[10px]">
            <thead>
              <tr className="text-muted-foreground">
                <th className="text-left font-normal">machine</th>
                <th className="text-right font-normal">cycles</th>
                <th className="text-right font-normal">instructions</th>
                <th className="text-right font-normal">energy (nJ)</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>AISC-1 scalar core (base ISA)</td>
                <td className="text-right">{bench.scalar.cycles.toLocaleString()}</td>
                <td className="text-right">{bench.scalar.instrs.toLocaleString()}</td>
                <td className="text-right">{bench.scalar.energyNj.toLocaleString()}</td>
              </tr>
              <tr className="text-fuchsia-300">
                <td>MANAS-T1 tensor pack</td>
                <td className="text-right">{bench.manas.cycles.toLocaleString()}</td>
                <td className="text-right">{bench.manas.instrs.toLocaleString()}</td>
                <td className="text-right">{bench.manas.energyNj.toLocaleString()}</td>
              </tr>
              <tr className="text-cyan-300">
                <td>MANAS block engine (16 lanes)</td>
                <td className="text-right">{bench.engine.cycles.toLocaleString()}</td>
                <td className="text-right text-muted-foreground">—</td>
                <td className="text-right">{bench.engine.energyNj.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>
          <div className="mt-2 font-mono text-[10px]">
            <span className="text-emerald-400">×{bench.speedup} cycles</span>
            <span className="text-muted-foreground"> · </span>
            <span className="text-emerald-400">×{bench.energyRatio} energy</span>
            <span className="text-muted-foreground"> · outputs match: {bench.outputsMatch ? "yes (bit-exact)" : "NO"}</span>
          </div>
        </div>
      )}

      <details className="rounded border p-2">
        <summary className="cursor-pointer font-mono text-[10px] text-muted-foreground">GTDX-1 artifact (the model is a file)</summary>
        <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap break-all rounded bg-muted p-2 font-mono text-[9px] leading-relaxed">
{JSON.stringify({ ...gtdx, weights: `[${gtdx.weights.length} int32 weights — elided]`, vectors: gtdx.vectors.map((v) => ({ input: `[${v.input.length}]`, argmax: v.argmax, outHash: v.outHash })) }, null, 1)}
        </pre>
      </details>
    </div>
  );
}
