"use client";

/**
 * ============================================================================
 *  GSIC-21 · POWER PANEL — GPower, Language #7 (Iteration 10)
 * ============================================================================
 *  The energy workbench: profile any subject (built-in program, inline GASM,
 *  inline GScript), read the honest EREG-driven report — totals, breakdowns,
 *  hot spots, idle loops with priced SLEEP fixes, budgets and the green
 *  certificate.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useState } from "react";
import {
  BatteryCharging,
  Flame,
  Leaf,
  ListOrdered,
  Play,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { CodeEditor } from "./CodeEditor";
import { runGpower, GPOWER_SAMPLES, type GpowerRunResult } from "@/lib/gsic/gpower";
import { cn } from "@/lib/utils";

const CLASS_TONE: Record<string, string> = {
  "A+++": "border-emerald-400/60 bg-emerald-400/15 text-emerald-300",
  "A++": "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  "A+": "border-emerald-600/50 bg-emerald-600/10 text-emerald-400",
  A: "border-lime-600/50 bg-lime-600/10 text-lime-300",
  B: "border-yellow-600/50 bg-yellow-600/10 text-yellow-300",
  C: "border-amber-600/50 bg-amber-600/10 text-amber-300",
  D: "border-orange-600/50 bg-orange-600/10 text-orange-300",
  E: "border-red-600/50 bg-red-600/10 text-red-300",
};

function ClassBadge({ cls, big }: { cls: string; big?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md border font-mono font-bold",
        big ? "px-3 py-1 text-lg" : "px-2 py-0.5 text-xs",
        CLASS_TONE[cls] ?? "border-zinc-700 bg-zinc-900 text-zinc-300",
      )}
    >
      {cls}
    </span>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
      <div className="font-mono text-[9px] uppercase tracking-wide text-zinc-600">{label}</div>
      <div className={cn("font-mono text-sm tabular-nums", tone ?? "text-zinc-200")}>{value}</div>
    </div>
  );
}

export function PowerPanel({ gasm, programName }: { gasm: string; programName: string }) {
  const [sampleId, setSampleId] = useState(GPOWER_SAMPLES[0].id);
  const [source, setSource] = useState(GPOWER_SAMPLES[0].code);
  const [result, setResult] = useState<GpowerRunResult | null>(() =>
    runGpower(GPOWER_SAMPLES[0].code)
  );
  const [running, setRunning] = useState(false);

  const pickSample = useCallback((id: string) => {
    const s = GPOWER_SAMPLES.find((x) => x.id === id) ?? GPOWER_SAMPLES[0];
    setSampleId(s.id);
    setSource(s.code);
    setResult(runGpower(s.code));
  }, []);

  const analyze = useCallback(() => {
    setRunning(true);
    try {
      setResult(runGpower(source));
    } finally {
      setRunning(false);
    }
  }, [source]);

  const profileEditor = useCallback(() => {
    const profile = `# Auto-generated profile for the editor program (${programName}).
profile "editor program · energy audit"
subject gasm
${gasm}
end

window 50000
report top 6
`;
    setSampleId("");
    setSource(profile);
    setResult(runGpower(profile));
  }, [gasm, programName]);

  const sample = GPOWER_SAMPLES.find((s) => s.id === sampleId);

  return (
    <div className="space-y-3">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <Zap className="h-4 w-4 text-yellow-300" />
        <span className="font-mono text-xs font-semibold text-yellow-200">
          GPOWER — GREEN SILICON BY DESIGN
        </span>
        <span className="font-mono text-[10px] text-zinc-500">
          Language #7 · EREG-driven optimization, budgets, certification
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={sampleId} onValueChange={pickSample}>
            <SelectTrigger className="h-8 w-56 font-mono text-xs">
              <SelectValue placeholder="profile" />
            </SelectTrigger>
            <SelectContent>
              {GPOWER_SAMPLES.map((s) => (
                <SelectItem key={s.id} value={s.id} className="font-mono text-xs">
                  {s.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Button
            size="sm"
            variant="outline"
            className="font-mono text-xs"
            onClick={profileEditor}
            title="Generate an energy profile for the program currently in the GASM editor"
          >
            <BatteryCharging className="mr-1 h-3 w-3" />
            PROFILE EDITOR PROGRAM
          </Button>
          <Button
            size="sm"
            className="bg-yellow-500 font-mono text-xs text-black hover:bg-yellow-400"
            onClick={analyze}
            disabled={running}
          >
            <Play className="mr-1 h-3 w-3" />
            ANALYZE
          </Button>
        </div>
      </div>
      {sample && (
        <p className="font-mono text-[10px] leading-relaxed text-zinc-500">
          {sample.blurb} <span className="text-zinc-600">— {sample.tryIt}</span>
        </p>
      )}

      <div className="grid gap-3 lg:grid-cols-2">
        {/* editor */}
        <div className="space-y-2">
          <CodeEditor value={source} onChange={setSource} />
          {result && !result.compiled && (
            <div className="rounded-md border border-red-500/50 bg-red-500/10 p-2 font-mono text-[11px] text-red-300">
              {result.errors.map((e, i) => (
                <div key={i}>{e.message}</div>
              ))}
            </div>
          )}
          {result && result.compiled && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2 font-mono text-[10px] text-zinc-400">
              <span>
                subject <span className="text-zinc-200">{result.subjectLabel}</span>
              </span>
              <span>
                chip <span className="text-zinc-200">{result.chipName}</span>
              </span>
              <span>
                profile <span className="text-zinc-200">{result.profileName}</span>
              </span>
              {result.totals.windowed && (
                <Badge variant="outline" className="border-zinc-700 font-mono text-[9px] text-zinc-400">
                  windowed
                </Badge>
              )}
            </div>
          )}
        </div>

        {/* results */}
        <div className="space-y-2">
          {!result && (
            <div className="flex h-full min-h-40 items-center justify-center rounded-md border border-dashed border-zinc-800 font-mono text-[11px] text-zinc-600">
              ANALYZE — every number measured from EREG, none from vibes
            </div>
          )}

          {result && result.compiled && (
            <>
              {/* green certificate */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                <div className="flex flex-wrap items-center gap-3">
                  <Leaf className={cn("h-5 w-5", result.green.certified ? "text-emerald-400" : "text-zinc-600")} />
                  <div>
                    <div className="font-mono text-[10px] uppercase tracking-wide text-zinc-500">
                      green class · nJ per cycle
                    </div>
                    <div className="flex items-center gap-2">
                      <ClassBadge cls={result.green.cls} big />
                      {result.green.potentialCls !== result.green.cls && (
                        <>
                          <span className="font-mono text-[10px] text-zinc-500">→</span>
                          <ClassBadge cls={result.green.potentialCls} big />
                          <span className="font-mono text-[9px] text-zinc-500">
                            potential, after SLEEP fixes
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                  <div className="ml-auto space-y-0.5 text-right font-mono text-[10px]">
                    <div className={result.green.certified ? "text-emerald-300" : "text-amber-300"}>
                      {result.green.certified ? "CERTIFIED GREEN" : "NOT CERTIFIED"}
                    </div>
                    <div className="text-zinc-500">{result.green.note}</div>
                    <div className="text-zinc-400 tabular-nums">
                      {result.green.nJPerCycle} nJ/cycle · idle {result.green.idlePct}%
                    </div>
                  </div>
                </div>
              </div>

              {/* totals */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="cycles" value={String(result.totals.cycles)} tone="text-sky-300" />
                <Stat label="energy nJ" value={String(result.totals.energy)} tone="text-amber-300" />
                <Stat label="instructions" value={String(result.totals.instr)} />
                <Stat label="nJ / instr" value={String(result.totals.nJPerInstr)} />
              </div>

              {/* budgets */}
              {result.budgets.length > 0 && (
                <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                  <div className="mb-2 font-mono text-[10px] font-semibold text-zinc-300">BUDGETS</div>
                  <div className="space-y-1">
                    {result.budgets.map((b) => (
                      <div key={b.kind} className="flex items-center gap-2 font-mono text-[10px]">
                        <span className={b.pass ? "text-emerald-400" : "text-red-400"}>
                          {b.pass ? "✓" : "✗"}
                        </span>
                        <span className="w-24 text-zinc-300">{b.kind}</span>
                        <span className="text-zinc-500">&lt;= {b.limit}</span>
                        <span className="ml-auto tabular-nums text-zinc-400">actual {b.actual}</span>
                        <span className={cn("w-24 text-right tabular-nums", b.pass ? "text-emerald-300" : "text-red-300")}>
                          margin {b.margin}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* idle loops */}
              {result.idle.length > 0 && (
                <div className="rounded-md border border-amber-500/30 bg-amber-500/5 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <Flame className="h-3.5 w-3.5 text-amber-400" />
                    <span className="font-mono text-[10px] font-semibold text-amber-200">
                      BUSY-WAITS DETECTED — the SLEEP fix, priced
                    </span>
                  </div>
                  <div className="space-y-1.5">
                    {result.idle.map((l) => (
                      <div key={`${l.from}-${l.to}`} className="rounded border border-zinc-800 bg-zinc-950 px-2 py-1.5 font-mono text-[10px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-zinc-200">
                            loop <span className="text-amber-300">{l.label ?? `@${l.from}`}</span>
                          </span>
                          <span className="text-zinc-500">
                            @{l.from}–{l.to} · {l.iterations} iterations
                          </span>
                          <span className="ml-auto text-zinc-400 tabular-nums">
                            {l.cycles} cycles · {l.nJ} nJ
                          </span>
                        </div>
                        <div className="text-emerald-300">
                          → SLEEP {l.sleepCycles} costs {Math.round(l.sleepCycles * 0.1 * 100) / 100} nJ — saves{" "}
                          <span className="font-bold">{l.savedNJ} nJ ({l.savedPct}%)</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* category breakdown */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                <div className="mb-2 font-mono text-[10px] font-semibold text-zinc-300">
                  ENERGY BY ISA CATEGORY
                </div>
                <div className="space-y-1.5">
                  {result.byCategory.map((c) => (
                    <div key={c.category} className="space-y-0.5">
                      <div className="flex items-baseline justify-between font-mono text-[10px]">
                        <span className="text-zinc-400">{c.category}</span>
                        <span className="text-zinc-300 tabular-nums">
                          {c.nJ} nJ · {c.pctEnergy}%
                        </span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-yellow-500 to-amber-600"
                          style={{ width: `${Math.max(1, Math.min(100, c.pctEnergy))}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* hot spots + top instructions */}
              <div className="grid gap-2 sm:grid-cols-2">
                <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                  <div className="mb-2 flex items-center gap-1.5">
                    <ListOrdered className="h-3 w-3 text-zinc-500" />
                    <span className="font-mono text-[10px] font-semibold text-zinc-300">HOT SPOTS</span>
                  </div>
                  <div className="space-y-1">
                    {result.hot.map((h) => (
                      <div key={h.addr} className="flex items-baseline gap-2 font-mono text-[9px]">
                        <span className="w-10 text-right text-zinc-600 tabular-nums">
                          0x{h.addr.toString(16).padStart(4, "0")}
                        </span>
                        <span className="flex-1 truncate text-zinc-400" title={h.text}>
                          {h.text}
                        </span>
                        {h.gsLine !== null && (
                          <Badge variant="outline" className="border-amber-500/30 bg-amber-500/10 font-mono text-[8px] text-amber-300">
                            gs:{h.gsLine}
                          </Badge>
                        )}
                        <span className="w-12 text-right text-zinc-500 tabular-nums">×{h.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                  <div className="mb-2 font-mono text-[10px] font-semibold text-zinc-300">TOP INSTRUCTIONS</div>
                  <div className="space-y-1">
                    {result.byMnemonic.slice(0, 6).map((m) => (
                      <div key={m.mnemonic} className="flex items-baseline gap-2 font-mono text-[9px]">
                        <span className="w-14 text-zinc-300">{m.mnemonic}</span>
                        <span className="flex-1 text-zinc-600 tabular-nums">×{m.count}</span>
                        <span className="w-16 text-right text-zinc-500 tabular-nums">{m.cycles} cyc</span>
                        <span className="w-20 text-right text-amber-300/80 tabular-nums">
                          {m.nJ} nJ · {m.pctEnergy}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
