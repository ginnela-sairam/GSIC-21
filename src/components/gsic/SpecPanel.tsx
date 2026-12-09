"use client";

/**
 * ============================================================================
 *  GSIC-21 · SPEC PANEL — Iteration 19 "INDUSTRY"
 * ============================================================================
 *  The requirements are the law — live in the browser:
 *    · THE CONTRACT STUDIO — write a GSpec contract (Language #11), pick
 *      the evidence, run the gate: every assertion measured on the real
 *      golden Machine, deterministic, forever
 *    · THE VERDICTS — every require, every assertion, measured vs required,
 *      with the contractHash and gateHash notarizing the run
 *    · THE SDK CARDS — Python / C / Rust: same chip, same determinism,
 *      one command each
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ScrollText, Play, TerminalSquare, FileCheck2, Languages } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  parseGspec, runGate, renderGateReport, canonicalGspec, contractHash, contractIdOf,
  type GsGateResult, type GsContract,
} from "@/lib/gsic/gspec";
import { GSPEC_SAMPLES, GSPEC_TEMPLATE, evidenceOfSample } from "@/lib/gsic/gspec-samples";

const LS_CONTRACT = "gsic-spec-contract-v1";

function loadContract(): string {
  try {
    const raw = localStorage.getItem(LS_CONTRACT);
    return raw ?? GSPEC_SAMPLES[0].contract;
  } catch {
    return GSPEC_SAMPLES[0].contract;
  }
}

function computeInitialGateEval(): { gate: GsGateResult | null; contract: GsContract | null } {
  const p = parseGspec(GSPEC_SAMPLES[0].contract);
  const ev = evidenceOfSample(GSPEC_SAMPLES[0]);
  if (p.ok && p.contract && ev) {
    return { gate: runGate(p.contract, ev), contract: p.contract };
  }
  return { gate: null, contract: null };
}

export function SpecPanel() {
  const { toast } = useToast();
  const [contractSrc, setContractSrc] = useState(loadContract);
  const [sampleId, setSampleId] = useState(GSPEC_SAMPLES[0].id);
  const [gate, setGate] = useState<GsGateResult | null>(() => computeInitialGateEval().gate);
  const [gateContract, setGateContract] = useState<GsContract | null>(() => computeInitialGateEval().contract);
  const [showCanonical, setShowCanonical] = useState(false);

  const parsed = useMemo(() => parseGspec(contractSrc), [contractSrc]);

  const pickSample = useCallback((id: string) => {
    const s = GSPEC_SAMPLES.find((x) => x.id === id);
    if (!s) return;
    setSampleId(id);
    setContractSrc(s.contract);
    const p = parseGspec(s.contract);
    const ev = evidenceOfSample(s);
    if (p.ok && p.contract && ev) {
      setGate(runGate(p.contract, ev));
      setGateContract(p.contract);
    } else {
      setGate(null);
      setGateContract(null);
    }
    setShowCanonical(false);
  }, []);

  const runTheGate = useCallback(() => {
    const p = parseGspec(contractSrc);
    if (!p.ok || !p.contract) {
      toast({
        title: "The contract is not law",
        description: `${p.errors[0]?.code} (line ${p.errors[0]?.line}): ${p.errors[0]?.message}`,
        variant: "destructive",
      });
      return;
    }
    const sample = GSPEC_SAMPLES.find((x) => x.id === sampleId);
    const evidence = sample ? evidenceOfSample(sample) : null;
    if (!evidence) {
      toast({ title: "No evidence", description: "Pick a sample contract first — its chip and program are the evidence.", variant: "destructive" });
      return;
    }
    const r = runGate(p.contract, evidence);
    setGate(r);
    setGateContract(p.contract);
    toast({
      title: r.runnable ? (r.allPass ? "GATE: PASS" : "GATE: FAIL") : "GATE UNRUNNABLE",
      description: r.runnable
        ? `${r.measured!.cycles} cycles · ${r.measured!.energy} nJ · ${r.verdicts.filter((v) => v.pass).length}/${r.verdicts.length} requires pass`
        : r.error?.message ?? "the evidence could not run",
      variant: r.runnable && r.allPass ? "default" : "destructive",
    });
  }, [contractSrc, sampleId, toast]);

  const canonical = useMemo(() => (parsed.ok && parsed.contract ? canonicalGspec(parsed.contract) : ""), [parsed]);

  return (
    <div className="space-y-4">
      {/* ---- the studio ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 text-orange-300" />
              <CardTitle className="font-mono text-sm">THE CONTRACT STUDIO · GSPEC (LANGUAGE #11)</CardTitle>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {GSPEC_SAMPLES.map((s) => (
                <Button
                  key={s.id}
                  size="sm"
                  variant={sampleId === s.id ? "default" : "outline"}
                  className="font-mono text-[11px] h-7"
                  onClick={() => pickSample(s.id)}
                  title={s.blurb}
                >
                  {s.name.replace(/^\d+ · /, "")}
                </Button>
              ))}
            </div>
          </div>
          <CardDescription className="font-mono text-[11px]">
            {parsed.ok
              ? `${contractIdOf(parsed.contract!)} · ${parsed.contract!.requires.length} require(s) · evidence: "${parsed.contract!.program}" on ${parsed.contract!.chip ?? "pragati"}`
              : parsed.errors.length > 0
                ? `${parsed.errors[0].code} (line ${parsed.errors[0].line}): ${parsed.errors[0].message}`
                : "write the law"}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <textarea
            className="w-full h-72 rounded-md border border-border bg-zinc-950 font-mono text-[12px] leading-relaxed p-3 text-zinc-200 focus:outline-none focus:ring-1 focus:ring-orange-400"
            spellCheck={false}
            value={contractSrc}
            onChange={(e) => {
              setContractSrc(e.target.value);
              try { localStorage.setItem(LS_CONTRACT, e.target.value); } catch { /* private mode */ }
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="font-mono text-xs" onClick={runTheGate}>
              <Play className="mr-1 h-3 w-3" /> RUN GATE
            </Button>
            <Button size="sm" variant="outline" className="font-mono text-xs" onClick={() => setShowCanonical((v) => !v)}>
              <FileCheck2 className="mr-1 h-3 w-3" /> CANONICAL FORM
            </Button>
            <Button
              size="sm"
              variant="outline"
              className="font-mono text-xs"
              onClick={() => {
                setContractSrc(GSPEC_TEMPLATE);
                setSampleId(GSPEC_SAMPLES[0].id);
                setGate(null);
                setGateContract(null);
              }}
            >
              TEMPLATE
            </Button>
            <div className="ml-auto flex items-center gap-2">
              {parsed.ok && (
                <Badge variant="outline" className="font-mono text-[10px] text-orange-200 border-orange-400/40">
                  contractHash {contractHash(parsed.contract!).slice(0, 12)}…
                </Badge>
              )}
              {gate && gateContract && (
                <Badge variant="outline" className="font-mono text-[10px] text-amber-200 border-amber-400/40">
                  gateHash {gate.gateHash.slice(0, 12)}…
                </Badge>
              )}
            </div>
          </div>
          {showCanonical && (
            <ScrollArea className="h-40 rounded-md border border-border bg-zinc-950">
              <pre className="font-mono text-[11px] p-3 text-zinc-400 whitespace-pre-wrap">{canonical}</pre>
            </ScrollArea>
          )}
        </CardContent>
      </Card>

      {/* ---- the verdicts ---- */}
      {gate && gateContract && (
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <TerminalSquare className="h-4 w-4 text-emerald-300" />
              <CardTitle className="font-mono text-sm">THE VERDICTS — MEASURED ON REAL SILICON</CardTitle>
              {gate.runnable && (
                <Badge className={`font-mono text-[10px] ml-auto ${gate.allPass ? "bg-emerald-600" : "bg-red-600"}`}>
                  {gate.allPass ? "GATE PASS" : "GATE FAIL"}
                </Badge>
              )}
            </div>
            <CardDescription className="font-mono text-[11px]">
              {gate.runnable
                ? `measured: ${gate.measured!.cycles} cycles · ${gate.measured!.energy} nJ · state ${gate.measured!.state}${gate.measured!.exit !== null ? ` · exit ${gate.measured!.exit}` : ""} · ${gate.measured!.instrRetired} instructions · uart ${JSON.stringify(gate.measured!.uartText.slice(0, 40))}`
                : `unrunnable — ${gate.error?.message}`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-3">
              {gate.verdicts.map((v) => (
                <div key={v.id} className="rounded-md border border-border">
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-t-md ${v.pass ? "bg-emerald-500/10" : "bg-red-500/10"}`}>
                    <span className={`font-mono text-xs font-bold ${v.pass ? "text-emerald-300" : "text-red-300"}`}>
                      {v.pass ? "✓" : "✗"} require {v.id}
                    </span>
                    <span className="font-mono text-[11px] text-zinc-500 truncate">“{v.intent}”</span>
                  </div>
                  <div className="px-3 py-2 space-y-1">
                    {v.assertions.map((a, i) => (
                      <div key={i} className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 font-mono text-[11px]">
                        <span className={a.pass ? "text-emerald-400" : "text-red-400"}>{a.pass ? "✓" : "✗"}</span>
                        <span className="text-zinc-300 min-w-40">{a.text}</span>
                        <span className="text-zinc-500">measured: <span className="text-amber-200">{a.measured}</span></span>
                        {a.note && <span className="text-yellow-500/80 text-[10px]">— {a.note}</span>}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
              <ScrollArea className="h-44 rounded-md border border-border bg-zinc-950">
                <pre className="font-mono text-[11px] p-3 text-zinc-400 whitespace-pre-wrap">{renderGateReport(gateContract, gate)}</pre>
              </ScrollArea>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ---- the SDK cards ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center gap-2">
            <Languages className="h-4 w-4 text-sky-300" />
            <CardTitle className="font-mono text-sm">THE SDKs — SAME CHIP, SAME DETERMINISM</CardTitle>
          </div>
          <CardDescription className="font-mono text-[11px]">
            The cross-language twin proof, frozen in the battery: add2 → 130 cycles / 162 nJ · aisc → 180 / 225 · cycles → 396 / 444 · identical in TypeScript, Python, C and Rust.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-3 md:grid-cols-3">
            {[
              {
                name: "Python 3.9+",
                deps: "zero (pure stdlib)",
                cmds: ["cd sdks/python", "PYTHONPATH=. python3 -m gsic21 run prog.gasm --json"],
                extra: "+ GAF-1 verify + GSP-1 client",
                color: "text-sky-300",
              },
              {
                name: "C99",
                deps: "zero (libc + libm)",
                cmds: ["cd sdks/c && make", "./gsic21 run prog.gasm --json"],
                extra: "gcc -Wall -Wextra clean · sanitizer clean",
                color: "text-zinc-200",
              },
              {
                name: "Rust 2021",
                deps: "zero",
                cmds: ["cd sdks/rust", "cargo test && cargo run -- run prog.gasm --json"],
                extra: "frozen twin suite in tests/twin.rs",
                color: "text-orange-300",
              },
            ].map((sdk) => (
              <div key={sdk.name} className="rounded-md border border-border bg-zinc-950 p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className={`font-mono text-xs font-bold ${sdk.color}`}>{sdk.name}</span>
                  <Badge variant="outline" className="font-mono text-[9px]">{sdk.deps}</Badge>
                </div>
                <pre className="font-mono text-[10px] text-zinc-400 whitespace-pre-wrap leading-relaxed">{sdk.cmds.join("\n")}</pre>
                <p className="font-mono text-[10px] text-zinc-600">{sdk.extra}</p>
              </div>
            ))}
          </div>
          <p className="mt-3 font-mono text-[11px] text-zinc-500">
            CI: <span className="text-emerald-300">bun scripts/ci-gate.ts --contract ci/samples/add2-acceptance.gspec</span> — exit 0 law holds, exit 1 a requirement failed, exit 2 no evidence. GitHub / GitLab / Azure templates in <span className="text-zinc-300">ci/</span>.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
