"use client";

/**
 * ============================================================================
 *  GSIC-21 · VERIFY PANEL — GTest, Language #6 (Iteration 9)
 * ============================================================================
 *  The verification workbench: write a suite, run it against any subject
 *  (built-in program, inline GASM, inline GScript), and read the honest
 *  results — per-expect verdicts, coverage, and the determinism proof.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useState } from "react";
import {
  BadgeCheck,
  FlaskConical,
  ListChecks,
  Play,
  ShieldCheck,
  ShieldX,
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
import { runGtest, GTEST_SAMPLES, type GtestRunResult } from "@/lib/gsic/gtest";
import { cn } from "@/lib/utils";

function Bar({ label, value, total, tone }: { label: string; value: number; total: number; tone: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-baseline justify-between font-mono text-[10px]">
        <span className="text-zinc-500">{label}</span>
        <span className="text-zinc-300 tabular-nums">
          {value}/{total} <span className="text-zinc-600">({pct}%)</span>
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-zinc-800">
        <div className={cn("h-full rounded-full", tone)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function VerifyPanel({ gasm, programName }: { gasm: string; programName: string }) {
  const [sampleId, setSampleId] = useState(GTEST_SAMPLES[0].id);
  const [source, setSource] = useState(GTEST_SAMPLES[0].code);
  const [result, setResult] = useState<GtestRunResult | null>(() =>
    runGtest(GTEST_SAMPLES[0].code)
  );
  const [running, setRunning] = useState(false);

  const pickSample = useCallback((id: string) => {
    const s = GTEST_SAMPLES.find((x) => x.id === id) ?? GTEST_SAMPLES[0];
    setSampleId(s.id);
    setSource(s.code);
    setResult(runGtest(s.code));
  }, []);

  const runSuite = useCallback(() => {
    setRunning(true);
    try {
      setResult(runGtest(source));
    } finally {
      setRunning(false);
    }
  }, [source]);

  const smokeTestEditor = useCallback(() => {
    const suite = `# Auto-generated smoke suite for the editor program (${programName}).
subject gasm
${gasm}
end

test "smoke: 500 instructions without faulting"
  run steps 500
  expect state != "fault"
end
`;
    setSampleId("");
    setSource(suite);
    setResult(runGtest(suite));
  }, [gasm, programName]);

  const sample = GTEST_SAMPLES.find((s) => s.id === sampleId);

  return (
    <div className="space-y-3">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical className="h-4 w-4 text-lime-300" />
        <span className="font-mono text-xs font-semibold text-lime-200">
          GTEST — TRUSTWORTHY SILICON
        </span>
        <span className="font-mono text-[10px] text-zinc-500">
          Language #6 · properties, formal bounds, coverage
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={sampleId} onValueChange={pickSample}>
            <SelectTrigger className="h-8 w-56 font-mono text-xs">
              <SelectValue placeholder="suite" />
            </SelectTrigger>
            <SelectContent>
              {GTEST_SAMPLES.map((s) => (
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
            onClick={smokeTestEditor}
            title="Generate a smoke suite for the program currently in the GASM editor"
          >
            <ListChecks className="mr-1 h-3 w-3" />
            TEST EDITOR PROGRAM
          </Button>
          <Button
            size="sm"
            className="bg-lime-600 font-mono text-xs text-black hover:bg-lime-500"
            onClick={runSuite}
            disabled={running}
          >
            <Play className="mr-1 h-3 w-3" />
            RUN SUITE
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
                suite cycles <span className="text-emerald-300 tabular-nums">{result.totals.cycles}</span>
              </span>
              <span>
                suite nJ <span className="text-amber-300 tabular-nums">{result.totals.energy}</span>
              </span>
            </div>
          )}
        </div>

        {/* results */}
        <div className="space-y-2">
          {!result && (
            <div className="flex h-full min-h-40 items-center justify-center rounded-md border border-dashed border-zinc-800 font-mono text-[11px] text-zinc-600">
              RUN SUITE — same file, same verdict, forever
            </div>
          )}

          {result && result.compiled && (
            <>
              {/* verdict banner */}
              <div
                className={cn(
                  "flex flex-wrap items-center gap-2 rounded-md border px-3 py-2",
                  result.ok
                    ? "border-emerald-500/40 bg-emerald-500/10"
                    : "border-red-500/50 bg-red-500/10",
                )}
              >
                {result.ok ? (
                  <ShieldCheck className="h-4 w-4 text-emerald-400" />
                ) : (
                  <ShieldX className="h-4 w-4 text-red-400" />
                )}
                <span className={cn("font-mono text-xs font-semibold", result.ok ? "text-emerald-300" : "text-red-300")}>
                  {result.totals.passed}/{result.totals.passed + result.totals.failed} PASS
                </span>
                {result.determinism && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "gap-1 border font-mono text-[10px]",
                      result.determinism.proven
                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                        : "border-red-500/50 bg-red-500/10 text-red-300",
                    )}
                  >
                    <BadgeCheck className="h-3 w-3" />
                    DETERMINISM PROVEN
                  </Badge>
                )}
                <span className="ml-auto font-mono text-[10px] text-zinc-500">
                  {result.determinism?.detail}
                </span>
              </div>

              {/* tests */}
              <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                {result.tests.map((t) => (
                  <div
                    key={t.name}
                    className={cn(
                      "rounded-md border bg-zinc-950",
                      t.pass ? "border-zinc-800" : "border-red-500/40",
                    )}
                  >
                    <div className="flex flex-wrap items-center gap-2 border-b border-zinc-900 px-3 py-1.5">
                      <span className={cn("font-mono text-[11px]", t.pass ? "text-emerald-300" : "text-red-300")}>
                        {t.pass ? "✓" : "✗"}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-200">{t.name}</span>
                      <Badge variant="outline" className="border-zinc-700 font-mono text-[9px] text-zinc-400">
                        {t.kind === "property" ? `PROPERTY · ${t.ran} cases` : "TEST"}
                      </Badge>
                      {t.failedAt !== null && (
                        <Badge variant="outline" className="border-red-500/40 bg-red-500/10 font-mono text-[9px] text-red-300">
                          failed at case {t.failedAt}
                        </Badge>
                      )}
                      <span className="ml-auto font-mono text-[9px] text-zinc-600 tabular-nums">
                        {t.cycle} cyc · {t.energy} nJ · {t.instr} instr
                      </span>
                    </div>
                    {t.runtimeError ? (
                      <div className="px-3 py-1.5 font-mono text-[10px] text-red-300">{t.runtimeError}</div>
                    ) : (
                      <div className="divide-y divide-zinc-900">
                        {t.outcomes.map((o, i) => (
                          <div key={i} className="flex items-start gap-2 px-3 py-1 font-mono text-[10px]">
                            <span className={o.pass ? "text-emerald-400" : "text-red-400"}>
                              {o.pass ? "✓" : "✗"}
                            </span>
                            <span className={o.pass ? "text-zinc-500" : "text-zinc-300"}>{o.text}</span>
                            {!o.pass && <span className="text-red-300/80">— {o.detail}</span>}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <Separator />

              {/* coverage */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <span className="font-mono text-[10px] font-semibold text-zinc-300">COVERAGE</span>
                  <span className="font-mono text-[9px] text-zinc-600">
                    measured across the whole suite
                  </span>
                </div>
                <div className="space-y-2">
                  <Bar label="ISA mnemonics executed" value={result.coverage.mnemonicKinds} total={result.coverage.isaTotal} tone="bg-lime-500" />
                  <Bar label="program words executed" value={result.coverage.wordsExecuted} total={Math.max(1, result.coverage.wordsTotal)} tone="bg-sky-500" />
                  <Bar label="assembly lines reached" value={result.coverage.asmLinesCovered} total={Math.max(1, result.coverage.asmLinesTotal)} tone="bg-violet-500" />
                  {result.coverage.gs && (
                    <>
                      <Bar label="GScript source lines reached" value={result.coverage.gs.covered} total={Math.max(1, result.coverage.gs.total)} tone="bg-amber-500" />
                      {result.coverage.gs.missing.length > 0 && (
                        <div className="font-mono text-[9px] text-zinc-500">
                          never reached: GScript lines{" "}
                          <span className="text-amber-300">
                            {result.coverage.gs.missing.join(", ")}
                          </span>
                        </div>
                      )}
                    </>
                  )}
                </div>
                {result.coverage.byMnemonic.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1">
                    {result.coverage.byMnemonic.slice(0, 10).map((m) => (
                      <Badge key={m.mnemonic} variant="outline" className="border-zinc-800 bg-zinc-900 font-mono text-[9px] text-zinc-400">
                        {m.mnemonic} ×{m.count}
                      </Badge>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
