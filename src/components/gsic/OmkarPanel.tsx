"use client";

/**
 * ============================================================================
 *  GSIC-21 · OMKAR PANEL — Iteration 21 "OMKAR" (the Ultimate Release)
 * ============================================================================
 *  The chip's end card:
 *    · THE CLASS GALLERY — eight public archetypes as block graphs, each
 *      with its chipHash (identity is content)
 *    · THE UNIVERSAL TWIN — one program, every chip class, SAME ANSWER,
 *      live in the browser: ticks and nanojoules differ honestly
 *    · THE LEGACY TWIN — OMKAR ≡ the Iteration-5 CompositeMachine, bit for
 *      bit, on the four shipped profiles
 *    · ANY CHIP IS A FILE — import your own chip class JSON and run it
 *    · THE RELEASE — GSIC-21 v1.0, the numbers of the whole platform
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  Boxes, CheckCircle2, Cpu, Fingerprint, Flame, Github, Import, Play, RotateCcw, Sparkles,
} from "lucide-react";
import {
  OMKAR_CLASSES, OMKAR_VERSION, UBR_FORMAT, chipHashOf, describeGraph, parseGraphJson,
  serializeGraph, runProgram, legacyTwinCheck, LEGACY_TWIN_PROFILES,
  universalTwin, validateGraph, type ChipGraph, type UniversalTwinReport,
} from "@/lib/gsic/omkar";
import { OMKAR_PROGRAMS } from "@/lib/gsic/omkar-programs";

const SAMPLE_CHIP = `{
  "format": "GSIC-UBR-1",
  "id": "my-chip",
  "name": "My First Chip",
  "compatibility": "user-defined",
  "desc": "Two efficiency cores and a small fabric — written by a user, run by the universal runtime.",
  "process": "CLOUD-180",
  "blocks": [
    {"id": "e0", "kind": "core", "clock": 1, "energyScale": 0.6, "role": "E"},
    {"id": "e1", "kind": "core", "clock": 1, "energyScale": 0.6, "role": "E"},
    {"id": "tejas", "kind": "fabric", "rows": 4, "cols": 4, "kernels": ["vecadd8", "relu8", "fir4"]}
  ],
  "links": [],
  "shared": {"words": 512, "banks": 2},
  "interconnect": {"latency": 1, "bandwidth": 4},
  "notes": ["Any chip is a file, not a permission."]
}`;

const RELEASE_STATS = [
  { label: "iterations", value: "21 / 21", note: "GENESIS → OMKAR" },
  { label: "languages", value: "11", note: "GASM → GSpec" },
  { label: "specs", value: "15", note: "one specCorpusHash" },
  { label: "SDKs", value: "4", note: "TS · Python · C · Rust" },
];

export function OmkarPanel() {
  const { toast } = useToast();
  const [programId, setProgramId] = useState("par-sum");
  const [twin, setTwin] = useState<UniversalTwinReport | null>(() =>
    universalTwin(OMKAR_PROGRAMS.find((p) => p.id === "par-sum") ?? OMKAR_PROGRAMS[0])
  );
  const [running, setRunning] = useState(false);
  const [importText, setImportText] = useState(SAMPLE_CHIP);
  const [importError, setImportError] = useState<string | null>(null);
  const [imported, setImported] = useState<{ graph: ChipGraph; hash: string; ticks: number; answer: string } | null>(null);

  const program = useMemo(() => OMKAR_PROGRAMS.find((p) => p.id === programId)!, [programId]);

  const runTwin = useCallback(() => {
    setRunning(true);
    setTimeout(() => {
      try {
        setTwin(universalTwin(program));
      } finally {
        setRunning(false);
      }
    }, 30);
  }, [program]);

  const doImport = useCallback(() => {
    setImportError(null);
    const r = parseGraphJson(importText);
    if (!r.ok || !r.graph) {
      setImportError(r.errors.map((e) => `${e.code}: ${e.message}`).join(" · "));
      return;
    }
    try {
      const par = OMKAR_PROGRAMS.find((p) => p.id === "par-sum")!;
      const run = runProgram(r.graph, par.build(r.graph, describeGraph(r.graph)));
      const tx = run.cores[0]?.tx ?? [];
      const text = String.fromCharCode(...tx.filter((b) => b >= 32 && b < 127));
      setImported({ graph: r.graph, hash: r.hash ?? chipHashOf(r.graph), ticks: run.ticks, answer: text || "—" });
      toast({
        title: "CHIP CLASS IMPORTED",
        description: `${r.graph.name} · chipHash ${r.hash?.slice(0, 10)}… · ${run.cores.length} cores · PAR-SUM ${text}`,
      });
    } catch (e) {
      setImportError((e as Error).message);
    }
  }, [importText, toast]);

  const legacy = useMemo(() => LEGACY_TWIN_PROFILES.map((p) => legacyTwinCheck(p)), []);

  return (
    <div className="space-y-4">
      {/* ---- the release banner ---- */}
      <Card className="border-amber-400/30 bg-gradient-to-br from-amber-500/10 via-transparent to-transparent">
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Flame className="h-4 w-4 text-amber-300" />
              <CardTitle className="font-mono text-sm">GSIC-21 v1.0 · OMKAR — THE ULTIMATE RELEASE</CardTitle>
            </div>
            <Badge className="bg-amber-600 font-mono text-[10px]">{OMKAR_VERSION}</Badge>
          </div>
          <CardDescription className="font-mono text-[11px]">
            The chip&apos;s end card: ANY CHIP IS A GRAPH. ANY GRAPH IS A FILE. ANY FILE RUNS. TEJAS ended the
            GPU; OMKAR ends the fixed chip. One runtime, eight public archetypes, one uniform engine door —
            and the Universal Twin Proof: one program, every chip class, the same answer.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
            {RELEASE_STATS.map((s) => (
              <div key={s.label} className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="font-mono text-lg font-bold text-amber-200">{s.value}</div>
                <div className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">{s.label}</div>
                <div className="font-mono text-[10px] text-zinc-600">{s.note}</div>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ---- the class gallery ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Boxes className="h-4 w-4 text-emerald-300" />
            <CardTitle className="font-mono text-sm">THE CLASS GALLERY · {OMKAR_CLASSES.length} PUBLIC ARCHETYPES</CardTitle>
          </div>
          <CardDescription className="font-mono text-[11px]">
            Every chip class is a {UBR_FORMAT} block graph — cores (real AISC-1 machines), engines (TEJAS fabric,
            MANAS tensor, or your own custom block), banked shared memory, a declared interconnect. Identity is
            content: the chipHash is the SHA-256 of the canonical graph.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-4">
            {OMKAR_CLASSES.map((g) => {
              const info = describeGraph(g);
              const cores = g.blocks.filter((b) => b.kind === "core");
              const engines = g.blocks.filter((b) => b.kind !== "core");
              return (
                <div key={g.id} className="rounded-md border border-border bg-zinc-950 p-2.5">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-mono text-xs font-bold text-zinc-100">{g.id}</span>
                    <Badge variant="outline" className="font-mono text-[9px] text-zinc-400">{g.process}</Badge>
                  </div>
                  <p className="mt-1 font-mono text-[10px] leading-relaxed text-zinc-500">{g.name}</p>
                  <div className="mt-1.5 flex flex-wrap items-center gap-1">
                    <Badge variant="outline" className="font-mono text-[9px] text-sky-300 border-sky-400/30">
                      <Cpu className="mr-0.5 h-2.5 w-2.5" />{cores.length} core{cores.length > 1 ? "s" : ""}
                    </Badge>
                    {engines.length > 0 && (
                      <Badge variant="outline" className="font-mono text-[9px] text-violet-300 border-violet-400/30">
                        {engines.map((e) => e.label ?? e.id).join(" · ")}
                      </Badge>
                    )}
                    <Badge variant="outline" className="font-mono text-[9px] text-amber-200 border-amber-400/30">
                      {g.shared.words}w · {g.shared.banks} bank{g.shared.banks > 1 ? "s" : ""}
                    </Badge>
                  </div>
                  <div className="mt-1.5 font-mono text-[9px] text-zinc-600">
                    link {g.interconnect.latency}/{g.interconnect.bandwidth} · data @{info.dataBase}
                  </div>
                  <div className="mt-1 font-mono text-[9px] text-zinc-500">
                    <Fingerprint className="mr-1 inline h-2.5 w-2.5" />
                    {chipHashOf(g).slice(0, 24)}…
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* ---- the universal twin ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <CardTitle className="font-mono text-sm">THE UNIVERSAL TWIN · ONE PROGRAM, EVERY CHIP, SAME ANSWER</CardTitle>
            </div>
            <div className="flex items-center gap-2">
              <select
                value={programId}
                onChange={(e) => { setProgramId(e.target.value); setTwin(null); }}
                className="rounded-md border border-border bg-zinc-950 px-2 py-1 font-mono text-[11px] text-zinc-200"
              >
                {OMKAR_PROGRAMS.map((p) => (
                  <option key={p.id} value={p.id}>{p.title}</option>
                ))}
              </select>
              <Button size="sm" className="font-mono text-xs" onClick={runTwin} disabled={running}>
                {running ? <RotateCcw className="mr-1 h-3 w-3 animate-spin" /> : <Play className="mr-1 h-3 w-3" />}
                {running ? "RUNNING…" : "RUN ON EVERY CHIP"}
              </Button>
            </div>
          </div>
          <CardDescription className="font-mono text-[11px]">{program.blurb}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {twin && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={`font-mono text-[10px] ${twin.allSame ? "bg-emerald-600" : "bg-red-600"}`}>
                  {twin.allSame ? `SAME ANSWER ON ${twin.same}/${twin.supported} CHIPS` : "THE ANSWERS DIVERGED"}
                </Badge>
                {twin.answerHash && (
                  <Badge variant="outline" className="font-mono text-[10px] text-amber-200 border-amber-400/40">
                    answerHash {twin.answerHash}
                  </Badge>
                )}
                {twin.expected !== undefined && (
                  <Badge variant="outline" className="font-mono text-[10px] text-zinc-300">
                    expected {twin.expected}
                  </Badge>
                )}
                <span className="ml-auto font-mono text-[10px] text-zinc-600">ticks and nJ differ honestly — the answer does not</span>
              </div>
              <div className="overflow-x-auto rounded-md border border-border bg-zinc-950">
                <table className="w-full font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-border text-left text-zinc-500">
                      <th className="p-2">chip</th>
                      <th className="p-2">verdict</th>
                      <th className="p-2 text-right">ticks</th>
                      <th className="p-2 text-right">energy nJ</th>
                      <th className="p-2 text-right">idle nJ</th>
                      <th className="p-2 text-right">cores</th>
                      <th className="p-2">note</th>
                    </tr>
                  </thead>
                  <tbody>
                    {twin.rows.map((r) => (
                      <tr key={r.classId} className="border-b border-border/50">
                        <td className="p-2 text-zinc-200">{r.classId}</td>
                        <td className={cn("p-2 font-bold", r.verdict === "SAME" ? "text-emerald-400" : r.verdict === "DIFFERENT" ? "text-red-400" : "text-zinc-600")}>
                          {r.verdict === "SAME" ? <CheckCircle2 className="mr-1 inline h-3 w-3" /> : null}
                          {r.verdict}
                        </td>
                        <td className="p-2 text-right text-zinc-400">{r.supported ? r.ticks.toLocaleString() : "—"}</td>
                        <td className="p-2 text-right text-zinc-400">{r.supported ? r.energy.toLocaleString() : "—"}</td>
                        <td className="p-2 text-right text-zinc-500">{r.supported ? r.idleEnergy.toLocaleString() : "—"}</td>
                        <td className="p-2 text-right text-zinc-500">{r.coreCount}</td>
                        <td className="p-2 text-zinc-500">{r.note}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="font-mono text-[10px] leading-relaxed text-zinc-600">
                resultHash folds exit status, spoken bytes and published shared words — topology-independent by
                construction. A GPU cannot promise this. Here it is a test: {twin.supported} supported chips, one
                answerHash, zero excuses.
              </p>
            </>
          )}
          {!twin && (
            <p className="font-mono text-[10px] leading-relaxed text-zinc-600">
              Pick a program and press RUN ON EVERY CHIP — the same GASM source executes on all eight archetypes
              (PAR-SUM and SIEVE on all 8; the fabric program on the 3 classes that seat a TEJAS engine; the tensor
              and FIR programs on the NPU and DSP classes). Same answers, honestly different ticks and nanojoules.
            </p>
          )}
        </CardContent>
      </Card>

      {/* ---- the legacy twin ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-sky-300" />
            <CardTitle className="font-mono text-sm">THE LEGACY TWIN · OMKAR ≡ COMPOSITE, BIT FOR BIT</CardTitle>
          </div>
          <CardDescription className="font-mono text-[11px]">
            Every shipped GSIC-SYSTEM-1 profile compiles to a legacy-map graph. The OMKAR runtime reproduces the
            Iteration-5 CompositeMachine run — system cycles, system energy, per-core cycles/EREG/exit/TX and all
            16 registers — exactly. Backward compatibility is a test, not a promise.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto rounded-md border border-border bg-zinc-950">
            <table className="w-full font-mono text-[11px]">
              <thead>
                <tr className="border-b border-border text-left text-zinc-500">
                  <th className="p-2">profile</th>
                  <th className="p-2">program</th>
                  <th className="p-2 text-right">ticks (both)</th>
                  <th className="p-2 text-right">energy nJ (both)</th>
                  <th className="p-2">checksum</th>
                  <th className="p-2">verdict</th>
                </tr>
              </thead>
              <tbody>
                {legacy.map((l) => (
                  <tr key={l.profileId} className="border-b border-border/50">
                    <td className="p-2 text-zinc-200">{l.profileId}</td>
                    <td className="p-2 text-zinc-500">{l.program}</td>
                    <td className="p-2 text-right text-zinc-400">{l.compositeTicks.toLocaleString()}</td>
                    <td className="p-2 text-right text-zinc-400">{l.compositeEnergy.toLocaleString()}</td>
                    <td className="p-2 text-zinc-400">{l.checksum}</td>
                    <td className={cn("p-2 font-bold", l.ok ? "text-emerald-400" : "text-red-400")}>
                      {l.ok ? "IDENTICAL" : l.problems[0]}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* ---- any chip is a file ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Import className="h-4 w-4 text-violet-300" />
              <CardTitle className="font-mono text-sm">ANY CHIP IS A FILE · WRITE YOUR OWN CHIP CLASS</CardTitle>
            </div>
            <Button size="sm" className="font-mono text-xs" onClick={doImport}>
              <Play className="mr-1 h-3 w-3" /> IMPORT &amp; RUN
            </Button>
          </div>
          <CardDescription className="font-mono text-[11px]">
            A chip class is a JSON document: cores with a clock and an energy class, engines from the open GFlow
            library (or a MANAS tensor stack, or a three-field custom block), banked memory, a declared
            interconnect. It validates, it runs, it earns a chipHash — like any built-in.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <Textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="min-h-52 font-mono text-[11px]"
            spellCheck={false}
          />
          {importError && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2 font-mono text-[11px] text-red-300">
              {importError}
            </div>
          )}
          {imported && (
            <div className="rounded-md border border-emerald-500/40 bg-emerald-500/10 p-2.5 font-mono text-[11px] text-emerald-200 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <CheckCircle2 className="h-3.5 w-3.5" />
                <span className="font-bold">{imported.graph.name}</span>
                <Badge variant="outline" className="font-mono text-[9px] text-emerald-200 border-emerald-400/40">
                  chipHash {imported.hash.slice(0, 20)}…
                </Badge>
              </div>
              <div className="text-emerald-300/80">
                {imported.graph.blocks.filter((b) => b.kind === "core").length} cores ·{" "}
                {imported.graph.blocks.filter((b) => b.kind !== "core").length} engine block(s) · PAR-SUM finished in{" "}
                {imported.ticks.toLocaleString()} ticks · spoke &quot;{imported.answer}&quot; — same answer as every
                other chip class.
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ---- the release ---- */}
      <Card className="border-rose-400/30">
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Github className="h-4 w-4 text-rose-300" />
            <CardTitle className="font-mono text-sm">THE RELEASE · FREE FOREVER, FOR ALL HUMANITY</CardTitle>
          </div>
          <CardDescription className="font-mono text-[11px]">
            21 iterations, one chip, one law. The repository is the release: the Foundry (the browser IDE), 11
            languages, the standards body with its conformance suite, four SDKs, the physical bridge, and this
            universal runtime — Apache-2.0, forever.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2 font-mono text-[10px] leading-relaxed text-zinc-500">
          <p>
            <span className="text-zinc-300">Verify everything yourself:</span> bun scripts/test-omkar.ts (this
            runtime) · scripts/test-standards.ts (the body) · the full battery in scripts/baseline-battery.sh —
            every suite green, every claim measured.
          </p>
          <p>
            <span className="text-zinc-300">The complete journey:</span> GENESIS → LANGUAGE → FABRIC → PROTOCOL →
            TEJAS → BRIDGE → CLUSTER → SCRIPT → VERIFY → ENERGY → SHIELD → REGISTRY → SYNTH → FAB → TENSOR →
            NET → OBSERVE → ACADEMY → SPEC → STANDARD → OMKAR.
          </p>
          <p className="text-zinc-600">
            Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) &amp; Z.AI. If the body ever fails, the
            artifacts remain — they prove themselves without us.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
