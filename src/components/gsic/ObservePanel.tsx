"use client";

/**
 * ============================================================================
 *  GSIC-21 · OBSERVE PANEL — Iteration 17 "OBSERVE"
 * ============================================================================
 *  GQuery (Language #9): the telescope over time, live in the browser.
 *    · RECORD — the flight recorder: the current program on the current
 *      chip, full per-cycle state matrix, SHA-256 trace hash
 *    · QUERY — all eleven statements over the recorded past: tables,
 *      timelines, heatmaps, energy ledgers, temporal diffs
 *    · LIVE PROBES — watch plans evaluated DURING the run, then replayed
 *      over the trace: the LIVE==PAST proof, shown live
 *    · VERIFY — the trace artifact re-verified by golden-machine replay
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Activity, Eye, Play, Radar, ShieldCheck, Telescope } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { assemble } from "@/lib/gsic/assembler";
import type { ChipDefinition } from "@/lib/gsic/isa-spec";
import {
  compileGq,
  LiveProbe,
  recordTrace,
  runQuery,
  serializeTrace,
  verifyTrace,
  type GqResult,
  type GqTrace,
} from "@/lib/gsic/gquery";
import { GQ_SAMPLES, GQ_TEMPLATE } from "@/lib/gsic/gquery-samples";

interface Props {
  gasm: string;
  chip: ChipDefinition;
  programName: string;
}

const BUDGETS = [1024, 10240, 65536] as const;

function fmt(n: number): string {
  return n.toLocaleString("en-US");
}

/** deterministic sparkline (no deps, no randomness) */
function Sparkline({ points, label }: { points: Array<{ cycle: number; value: number }>; label: string }) {
  if (points.length === 0) return <div className="font-mono text-[10px] text-muted-foreground">no points</div>;
  const W = 560, H = 96, PAD = 4;
  const vs = points.map((p) => p.value);
  const min = Math.min(...vs), max = Math.max(...vs);
  const span = max - min || 1;
  const x = (i: number) => PAD + (i / Math.max(1, points.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => H - PAD - ((v - min) / span) * (H - 2 * PAD);
  const path = points.map((p, i) => `${i === 0 ? "M" : "L"}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(" ");
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded border border-border bg-zinc-950">
        <path d={path} fill="none" stroke="rgb(56 189 248)" strokeWidth="1.5" />
        {points.length <= 64 &&
          points.map((p, i) => <circle key={i} cx={x(i)} cy={y(p.value)} r="1.6" fill="rgb(56 189 248)" />)}
      </svg>
      <div className="mt-1 flex justify-between font-mono text-[10px] text-muted-foreground">
        <span>{label}: min {min} · max {max} · {points.length} pts</span>
        <span>cycle {points[0].cycle} .. {points[points.length - 1].cycle}</span>
      </div>
    </div>
  );
}

function ResultView({ r }: { r: GqResult }) {
  if (r.kind === "select") {
    return (
      <div className="max-h-56 overflow-auto rounded border border-border">
        <table className="w-full font-mono text-[11px]">
          <thead className="sticky top-0 bg-zinc-900 text-sky-300">
            <tr>
              <th className="px-2 py-1 text-left">cycle</th>
              {r.columns.map((c) => <th key={c} className="px-2 py-1 text-left">{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.rows.map((row) => (
              <tr key={row.cycle} className="border-t border-border/50">
                <td className="px-2 py-0.5 text-zinc-500">{row.cycle}</td>
                {row.values.map((v, i) => (
                  <td key={i} className="px-2 py-0.5">{typeof v === "string" ? `"${v}"` : v}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  if (r.kind === "timeline") return <Sparkline points={r.points} label={r.label} />;
  if (r.kind === "count")
    return (
      <div className="rounded border border-border bg-zinc-950 p-3 font-mono">
        <span className="text-2xl text-emerald-300">{fmt(r.value)}</span>
        <span className="ml-2 text-[11px] text-muted-foreground">{r.what} (scanned {fmt(r.stats.scanned)} rows)</span>
      </div>
    );
  if (r.kind === "heatmap") {
    const max = r.buckets[0]?.count ?? 1;
    return (
      <div className="max-h-56 space-y-1 overflow-auto">
        {r.buckets.map((b) => (
          <div key={b.name} className="flex items-center gap-2 font-mono text-[11px]">
            <span className="w-24 shrink-0 text-right text-zinc-400">{b.name}</span>
            <div className="h-3 flex-1 rounded-sm bg-zinc-900">
              <div className="h-3 rounded-sm bg-gradient-to-r from-sky-700 to-sky-300" style={{ width: `${(b.count / max) * 100}%` }} />
            </div>
            <span className="w-12 text-sky-300">{b.count}</span>
          </div>
        ))}
        {r.buckets.length === 0 && <div className="font-mono text-[10px] text-muted-foreground">empty</div>}
      </div>
    );
  }
  if (r.kind === "energy") {
    const max = r.perMnemonic[0]?.deci ?? 1;
    return (
      <div>
        <div className="mb-2 font-mono text-xs">
          <span className="text-xl text-amber-300">{(r.totalDeci / 10).toFixed(1)} nJ</span>
          <span className="ml-2 text-[10px] text-muted-foreground">over {fmt(r.cycles)} rows · ledger sums exactly</span>
        </div>
        <div className="max-h-40 space-y-1 overflow-auto">
          {r.perMnemonic.map((p) => (
            <div key={p.name} className="flex items-center gap-2 font-mono text-[11px]">
              <span className="w-20 shrink-0 text-right text-zinc-400">{p.name}</span>
              <div className="h-3 flex-1 rounded-sm bg-zinc-900">
                <div className="h-3 rounded-sm bg-gradient-to-r from-amber-700 to-amber-300" style={{ width: `${(p.deci / max) * 100}%` }} />
              </div>
              <span className="w-16 text-amber-300">{(p.deci / 10).toFixed(1)} nJ</span>
            </div>
          ))}
        </div>
      </div>
    );
  }
  if (r.kind === "diff") {
    return (
      <div className="rounded border border-border bg-zinc-950 p-2 font-mono text-[11px]">
        <div className="mb-1 text-sky-300">cycle {r.a} vs {r.b}</div>
        <div className="grid gap-x-6 gap-y-0.5 md:grid-cols-2">
          <div>
            <div className="text-[10px] uppercase text-zinc-500">registers</div>
            {r.regs.length === 0 && <div className="text-zinc-600">unchanged</div>}
            {r.regs.map((x) => (
              <div key={x.reg}>{x.reg}: <span className="text-rose-300">{x.from}</span> → <span className="text-emerald-300">{x.to}</span></div>
            ))}
            <div className="mt-1 text-[10px] uppercase text-zinc-500">flags</div>
            {r.flags.length === 0 && <div className="text-zinc-600">unchanged</div>}
            {r.flags.map((x) => <div key={x.name}>{x.name}: {x.from} → {x.to}</div>)}
          </div>
          <div>
            <div className="text-[10px] uppercase text-zinc-500">memory</div>
            {r.mem.length === 0 && <div className="text-zinc-600">unchanged</div>}
            {r.mem.map((x) => (
              <div key={x.addr}>mem[{x.addr}]: <span className="text-rose-300">{x.from}</span> → <span className="text-emerald-300">{x.to}</span></div>
            ))}
            <div className="mt-1 text-[10px] uppercase text-zinc-500">pc · energy · pins</div>
            <div>pc: {r.pc.from} → {r.pc.to}</div>
            <div>ereg: {(r.eregDeci.from / 10).toFixed(1)} → {(r.eregDeci.to / 10).toFixed(1)} nJ</div>
            <div>pins_out: 0x{r.pinsOut.from.toString(16)} → 0x{r.pinsOut.to.toString(16)}</div>
          </div>
        </div>
      </div>
    );
  }
  if (r.kind === "search")
    return (
      <div className="rounded border border-border bg-zinc-950 p-3 font-mono text-[11px]">
        {r.cycle === null ? (
          <span className="text-muted-foreground">{r.op} {r.label}: no match</span>
        ) : (
          <>
            <span className="text-sky-300">{r.op}</span> {r.label} → cycle <span className="text-xl text-emerald-300">{r.cycle}</span>{" "}
            <span className="text-zinc-400">(value {typeof r.value === "number" ? r.value : `"${r.value}"`})</span>
          </>
        )}
      </div>
    );
  if (r.kind === "watch") {
    return (
      <div className="max-h-48 overflow-auto rounded border border-border">
        <table className="w-full font-mono text-[11px]">
          <thead className="sticky top-0 bg-zinc-900 text-fuchsia-300">
            <tr>
              <th className="px-2 py-1 text-left">cycle</th>
              {r.labels.map((l) => <th key={l} className="px-2 py-1 text-left">{l}</th>)}
            </tr>
          </thead>
          <tbody>
            {r.hits.map((h) => (
              <tr key={h.cycle} className="border-t border-border/50">
                <td className="px-2 py-0.5 text-zinc-500">{h.cycle}</td>
                {h.values.map((v, i) => <td key={i} className="px-2 py-0.5">{typeof v === "string" ? `"${v}"` : v}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }
  return null;
}

export function ObservePanel({ gasm, chip, programName }: Props) {
  const { toast } = useToast();
  const [query, setQuery] = useState(GQ_TEMPLATE);
  const [sampleIdx, setSampleIdx] = useState(-1);
  /** which program the recorder runs: the socket program or the selected sample's own. */
  const [recordSample, setRecordSample] = useState(true);
  const [budgetIdx, setBudgetIdx] = useState(0);
  const [trace, setTrace] = useState<GqTrace | null>(null);
  const [liveHits, setLiveHits] = useState<Array<{ cycle: number; values: Array<number | string> }> | null>(null);
  const [liveEq, setLiveEq] = useState<boolean | null>(null);
  const [results, setResults] = useState<GqResult[] | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [verify, setVerify] = useState<{ ok: boolean; detail: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const budget = BUDGETS[budgetIdx];

  const compiled = useMemo(() => compileGq(query), [query]);
  const recordSource = useMemo(
    () => (sampleIdx >= 0 && recordSample ? GQ_SAMPLES[sampleIdx].program : gasm),
    [sampleIdx, recordSample, gasm]
  );
  const recordLabel = sampleIdx >= 0 && recordSample ? GQ_SAMPLES[sampleIdx].title : programName;

  const doRecord = useCallback((silent = false) => {
    setBusy(true);
    setVerify(null);
    try {
      const asm = assemble(recordSource, chip.extNames);
      if (!asm.ok) {
        if (!silent) {
          toast({ title: "The program does not assemble", description: "Fix the GASM in the editor first.", variant: "destructive" });
        }
        setBusy(false);
        return;
      }
      // every watch statement in the query goes LIVE during the recording
      const probes: LiveProbe[] = [];
      if (compiled.ok && compiled.program) {
        for (const stmt of compiled.program.stmts) {
          if (stmt.kind === "watch") probes.push(new LiveProbe(stmt));
        }
      }
      const rec = recordTrace(chip, asm.image, asm.entryAddr, { maxCycles: budget, probes });
      if (!rec.ok || !rec.trace) {
        if (!silent) {
          toast({ title: rec.error?.code ?? "Recording failed", description: rec.error?.message, variant: "destructive" });
        }
        setBusy(false);
        return;
      }
      setTrace(rec.trace);
      // LIVE == PAST: compare probe hits against trace playback of the same plans
      if (probes.length > 0 && compiled.ok && compiled.program) {
        const allLive = probes.flatMap((p) => p.hits);
        const allPast = compiled.program.stmts
          .filter((s) => s.kind === "watch")
          .flatMap((s) => runQuery(rec.trace!, { stmts: [s] }).results.flatMap((r) => (r.kind === "watch" ? r.hits : [])));
        setLiveHits(allLive);
        setLiveEq(JSON.stringify(allLive) === JSON.stringify(allPast));
      } else {
        setLiveHits(null);
        setLiveEq(null);
      }
      // run the whole query over the fresh trace
      if (compiled.ok && compiled.program) {
        const run = runQuery(rec.trace, compiled.program);
        setResults(run.results);
        setErrors(run.errors.map((e) => `${e.code}: ${e.message}`));
      } else {
        setResults(null);
        setErrors(compiled.errors.map((e) => `${e.code} (line ${e.line}): ${e.message}`));
      }
      if (!silent) {
        toast({
          title: `Trace recorded — ${fmt(rec.trace.horizon)} cycles on ${chip.name}`,
          description: `${rec.trace.instrRetired} retirements · ${(rec.trace.eregDeci / 10).toFixed(1)} nJ · ${rec.trace.traceHash.slice(0, 16)}…`,
        });
      }
    } finally {
      setBusy(false);
    }
  }, [recordSource, chip, budget, compiled, toast]);

  const initialRecordedRef = useRef(false);
  useEffect(() => {
    if (initialRecordedRef.current) return;
    initialRecordedRef.current = true;
    doRecord(true);
  }, [doRecord]);

  const doRunQuery = useCallback(() => {
    if (!trace) return;
    if (!compiled.ok || !compiled.program) {
      setResults(null);
      setErrors(compiled.errors.map((e) => `${e.code} (line ${e.line}): ${e.message}`));
      return;
    }
    const run = runQuery(trace, compiled.program);
    setResults(run.results);
    setErrors(run.errors.map((e) => `${e.code}: ${e.message}`));
  }, [trace, compiled]);

  const doVerify = useCallback(() => {
    if (!trace) return;
    setBusy(true);
    try {
      const v = verifyTrace(serializeTrace(trace));
      setVerify({ ok: v.ok, detail: v.detail });
    } finally {
      setBusy(false);
    }
  }, [trace]);

  const doExport = useCallback(() => {
    if (!trace) return;
    const blob = new Blob([serializeTrace(trace)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${programName.replace(/\W+/g, "_")}_trace.gtr.json`;
    a.click();
    URL.revokeObjectURL(url);
  }, [trace, programName]);

  return (
    <div className="space-y-3">
      {/* ── the flight recorder ─────────────────────────────────────────── */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Telescope className="h-4 w-4 text-sky-300" />
          <span className="font-mono text-xs font-semibold text-sky-300">THE FLIGHT RECORDER</span>
          <span className="font-mono text-[10px] text-muted-foreground">
            {recordLabel} on {chip.name} — the full state matrix, every cycle
          </span>
          <span className="ml-auto flex items-center gap-1">
            {BUDGETS.map((b, i) => (
              <Button
                key={b}
                size="sm"
                variant={i === budgetIdx ? "default" : "outline"}
                className="h-6 px-2 font-mono text-[10px]"
                onClick={() => setBudgetIdx(i)}
              >
                {fmt(b)}c
              </Button>
            ))}
            <Button size="sm" className="h-6 px-3 font-mono text-[10px]" disabled={busy} onClick={() => doRecord(false)}>
              <Play className="mr-1 h-3 w-3" /> RECORD + RUN
            </Button>
          </span>
        </div>
        {trace ? (
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            <Badge variant="outline" className="text-emerald-300">horizon {fmt(trace.horizon)}</Badge>
            <Badge variant="outline" className="text-sky-300">{trace.steps.length} steps</Badge>
            <Badge variant="outline" className="text-sky-300">{trace.instrRetired} retired</Badge>
            <Badge variant="outline" className="text-amber-300">{(trace.eregDeci / 10).toFixed(1)} nJ</Badge>
            <Badge variant="outline" className={trace.endState === "halted" ? "text-emerald-300" : trace.endState === "fault" ? "text-rose-300" : "text-zinc-300"}>
              {trace.endState}{trace.exitCode !== null ? ` (${trace.exitCode})` : ""}
            </Badge>
            <Badge variant="outline" className="text-zinc-400">trace {trace.traceHash.slice(0, 12)}…</Badge>
            <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" disabled={busy} onClick={doVerify}>
              <ShieldCheck className="mr-1 h-3 w-3" /> VERIFY (replay)
            </Button>
            <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" onClick={doExport}>
              export .gtr.json
            </Button>
            {verify && (
              <Badge variant="outline" className={verify.ok ? "text-emerald-300" : "text-rose-300"}>
                {verify.ok ? "REPLAY BIT-EXACT" : "REPLAY DIVERGED"} — {verify.detail.slice(0, 60)}
              </Badge>
            )}
          </div>
        ) : (
          <div className="font-mono text-[10px] text-muted-foreground">
            Press RECORD to run the current program on the current chip and capture every cycle —
            then query the past, diff two moments, or watch values live.
          </div>
        )}
        {liveHits !== null && (
          <div className="mt-2 flex items-center gap-2 rounded border border-fuchsia-500/30 bg-fuchsia-500/5 p-2 font-mono text-[10px]">
            <Radar className="h-3.5 w-3.5 text-fuchsia-300" />
            <span className="text-fuchsia-300">LIVE PROBES:</span>
            <span>{liveHits.length} live hits while the machine ran</span>
            {liveEq === true && <Badge variant="outline" className="text-emerald-300">LIVE == PAST ✓ (trace playback agrees, bit-exact)</Badge>}
            {liveEq === false && <Badge variant="outline" className="text-rose-300">LIVE ≠ PAST — impossible; report a bug</Badge>}
          </div>
        )}
      </div>

      {/* ── the query editor ────────────────────────────────────────────── */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          <Eye className="h-4 w-4 text-sky-300" />
          <span className="font-mono text-xs font-semibold text-sky-300">GQUERY</span>
          <select
            className="rounded border border-border bg-zinc-950 px-1 py-0.5 font-mono text-[10px] text-zinc-300"
            value={sampleIdx}
            onChange={(e) => {
              const i = Number(e.target.value);
              setSampleIdx(i);
              if (i >= 0 && GQ_SAMPLES[i]) {
                setQuery(GQ_SAMPLES[i].query);
                setRecordSample(true);
              }
            }}
          >
            <option value={-1}>— sample queries —</option>
            {GQ_SAMPLES.map((s, i) => (
              <option key={s.id} value={i}>{s.title}</option>
            ))}
          </select>
          <span className="font-mono text-[10px] text-muted-foreground">
            select · timeline · count · heatmap · energy · diff · first · last · argmax · argmin · watch
          </span>
          <span className="ml-auto flex items-center gap-2">
            <Badge variant="outline" className={`font-mono text-[10px] ${compiled.ok ? "text-emerald-300" : "text-rose-300"}`}>
              {compiled.ok ? "COMPILES" : `${compiled.errors.length} error${compiled.errors.length === 1 ? "" : "s"}`}
            </Badge>
            <Button size="sm" className="h-6 px-3 font-mono text-[10px]" disabled={!trace || !compiled.ok} onClick={doRunQuery}>
              <Activity className="mr-1 h-3 w-3" /> RUN QUERY
            </Button>
          </span>
        </div>
        <textarea
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          spellCheck={false}
          rows={6}
          className="w-full resize-y rounded border border-border bg-zinc-950 p-2 font-mono text-[11px] text-zinc-200 outline-none focus:border-sky-500"
        />
        {errors.length > 0 && (
          <div className="mt-2 space-y-0.5 rounded border border-rose-500/40 bg-rose-500/5 p-2 font-mono text-[10px] text-rose-300">
            {errors.map((e, i) => <div key={i}>{e}</div>)}
          </div>
        )}
      </div>

      {/* ── results ─────────────────────────────────────────────────────── */}
      {results && results.length > 0 && (
        <div className="space-y-2">
          {results.map((r, i) => (
            <div key={i} className="rounded-md border border-border p-3">
              <div className="mb-2 flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
                <span className="font-semibold uppercase text-sky-300">{r.kind}</span>
                <span>scanned {fmt(r.stats.scanned)} · matched {fmt(r.stats.matched)} · hash {r.stats.resultHash.slice(0, 10)}…</span>
                {r.stats.truncated && <Badge variant="outline" className="text-amber-300">truncated</Badge>}
              </div>
              <ResultView r={r} />
            </div>
          ))}
        </div>
      )}

      {/* ── sample blurb ────────────────────────────────────────────────── */}
      {sampleIdx >= 0 && GQ_SAMPLES[sampleIdx] && (
        <div className="rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px] text-zinc-400">
          <span className="text-sky-300">{GQ_SAMPLES[sampleIdx].title}</span> — {GQ_SAMPLES[sampleIdx].blurb}
          <div className="mt-1 text-zinc-600">
            (the sample&apos;s own program is in the GASM editor — record it to answer the queries;
            the current socket program works too)
          </div>
        </div>
      )}
    </div>
  );
}
