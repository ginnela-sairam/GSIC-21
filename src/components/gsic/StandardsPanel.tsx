"use client";

/**
 * ============================================================================
 *  GSIC-21 · STANDARD PANEL — Iteration 20 "STANDARD" (the Standards Body)
 * ============================================================================
 *  Nobody owns GSIC — everybody can verify it:
 *    · THE SPECIFICATION REGISTRY — every ratified spec and its clauses,
 *      one corpus hash, frozen forever
 *    · RUN CONFORMANCE — certify the TypeScript reference LIVE through the
 *      GCONF-1 adapter protocol; every verdict, the badge, the certificate
 *      and the conformanceHash, in your browser
 *    · THE ETERNAL CONSTITUTION — five invariants, no amendment path
 *    · THE PROCESS, LIVE — propose → review → vote → ratify on a real
 *      deterministic ledger (Ed25519-signed ballots, hash-chained history)
 *    · THE CHARTER — the public deed of the gift
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Landmark, Play, ScrollText, Scale, ShieldCheck, FileText } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  SPECS, specCorpusHash, constitutionHash, CONSTITUTION, FOUNDING_BOARD,
  tsReferenceTarget, runConformance, renderCertificate, conformanceBadge,
  gsbRun, ballotOf, verifyLedger, renderCharter, charterHashOf,
  registryAgreesWithCode, CORE_CHECK_COUNT, ART_CHECK_COUNT, SUITE_VERSION,
  type ConformanceReport,
} from "@/lib/gsic/standards";

export function StandardsPanel() {
  const { toast } = useToast();
  const [report, setReport] = useState<ConformanceReport | null>(null);
  const [certifying, setCertifying] = useState(false);
  const [ledgerShown, setLedgerShown] = useState(false);
  const [charterOpen, setCharterOpen] = useState(false);

  const corpus = useMemo(() => specCorpusHash(), []);
  const registryOk = useMemo(() => registryAgreesWithCode(), []);

  /* A live demo of the standards process — the deterministic happy path. */
  const governance = useMemo(() => {
    const state = gsbRun(
      [
        { kind: "PROPOSE", id: "GDN-2-EXPLORATORY", title: "Open the GDN-2 exploratory committee", type: "SPEC-NEW", text: "Wireless nets: flight time over lossy links, honest retransmission accounting. No invariant touched.", affects: [], by: "SAIRAM" },
        { kind: "REVIEW", proposal: "GDN-2-EXPLORATORY", by: "TSC", comment: "Scope is clean; determinism is preserved by construction." },
        { kind: "VOTE", proposal: "GDN-2-EXPLORATORY", by: "TSC", approve: true, sig: ballotOf("TSC", "GDN-2-EXPLORATORY", true) },
        { kind: "VOTE", proposal: "GDN-2-EXPLORATORY", by: "SAIRAM", approve: true, sig: ballotOf("SAIRAM", "GDN-2-EXPLORATORY", true) },
        { kind: "RATIFY", proposal: "GDN-2-EXPLORATORY", by: "SAIRAM" },
      ],
      { members: FOUNDING_BOARD }
    );
    return { state, ok: verifyLedger(state, { members: FOUNDING_BOARD }).ok };
  }, []);

  const certify = useCallback(() => {
    setCertifying(true);
    try {
      const r = runConformance(tsReferenceTarget());
      setReport(r);
      toast({
        title: r.passed === r.total ? "CERTIFIED" : "NOT CONFORMANT",
        description: r.passed === r.total
          ? `${r.passed}/${r.total} checks · ${r.badge} · conformanceHash ${r.conformanceHash.slice(0, 12)}…`
          : `${r.passed}/${r.total} checks — the suite can say NO`,
        variant: r.passed === r.total ? "default" : "destructive",
      });
    } finally {
      setCertifying(false);
    }
  }, [toast]);

  return (
    <div className="space-y-4">
      {/* ---- the specification registry ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Landmark className="h-4 w-4 text-amber-300" />
              <CardTitle className="font-mono text-sm">THE SPECIFICATION REGISTRY · {SPECS.length} RATIFIED SPECS</CardTitle>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="font-mono text-[10px] text-amber-200 border-amber-400/40">
                specCorpusHash {corpus.slice(0, 12)}…
              </Badge>
              <Badge variant="outline" className={`font-mono text-[10px] ${registryOk.ok ? "text-emerald-300 border-emerald-400/40" : "text-red-300 border-red-400/40"}`}>
                {registryOk.ok ? "REGISTRY ≡ CODE" : "REGISTRY DRIFT"}
              </Badge>
            </div>
          </div>
          <CardDescription className="font-mono text-[11px]">
            The law of the stack, as data — every clause frozen forever, one hash over the whole corpus. A RATIFIED spec never changes in place.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 md:grid-cols-2">
            {SPECS.map((s) => (
              <div key={s.id} className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-xs font-bold text-zinc-100">{s.id} <span className="text-zinc-500">v{s.version}</span></span>
                  <div className="flex items-center gap-1">
                    <Badge variant="outline" className="font-mono text-[9px] text-emerald-300 border-emerald-400/40">RATIFIED · iter {s.ratifiedIn}</Badge>
                    <Badge variant="outline" className="font-mono text-[9px]">{s.clauses.length} clauses</Badge>
                  </div>
                </div>
                <p className="mt-1 font-mono text-[10px] leading-relaxed text-zinc-500">{s.title}</p>
                <p className="mt-1 font-mono text-[10px] text-zinc-600">{s.doc}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ---- run conformance ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-300" />
              <CardTitle className="font-mono text-sm">RUN CONFORMANCE · GCONF-1 v1.0</CardTitle>
            </div>
            <Button size="sm" className="font-mono text-xs" onClick={certify} disabled={certifying}>
              <Play className="mr-1 h-3 w-3" /> {certifying ? "CERTIFYING…" : "CERTIFY THE REFERENCE"}
            </Button>
          </div>
          <CardDescription className="font-mono text-[11px]">
            {CORE_CHECK_COUNT} L1-CORE checks (AISC-1 — the ISA is the law) + {ART_CHECK_COUNT} L2-ARTIFACTS checks (GAF-1 — the artifact proves itself).
            The same suite certifies the TypeScript reference here, the Python SDK in the battery, and any stranger&apos;s implementation through the frozen adapter protocol.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {report && (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={`font-mono text-[10px] ${report.passed === report.total ? "bg-emerald-600" : "bg-red-600"}`}>
                  {report.passed}/{report.total} · {conformanceBadge(report)}
                </Badge>
                {report.levels.map((l) => (
                  <Badge key={l.level} variant="outline" className={`font-mono text-[10px] ${l.complete ? "text-emerald-300 border-emerald-400/40" : "text-red-300 border-red-400/40"}`}>
                    {l.level}: {l.passed}/{l.total}
                  </Badge>
                ))}
                <Badge variant="outline" className="font-mono text-[10px] text-amber-200 border-amber-400/40 ml-auto">
                  conformanceHash {report.conformanceHash.slice(0, 16)}…
                </Badge>
              </div>
              <ScrollArea className="h-56 rounded-md border border-border bg-zinc-950">
                <div className="p-2 space-y-0.5">
                  {report.results.map((r) => (
                    <div key={r.id} className="flex items-baseline gap-2 font-mono text-[11px]">
                      <span className={r.pass ? "text-emerald-400" : "text-red-400"}>{r.pass ? "✓" : "✗"}</span>
                      <span className="text-zinc-500 w-16 shrink-0">{r.id}</span>
                      <span className="text-zinc-600 w-24 shrink-0">{r.clause}</span>
                      <span className="text-zinc-300">{r.name}</span>
                      {r.detail && <span className="text-red-300/80 text-[10px]">— {r.detail}</span>}
                    </div>
                  ))}
                </div>
              </ScrollArea>
              <ScrollArea className="h-52 rounded-md border border-border bg-zinc-950">
                <pre className="font-mono text-[11px] p-3 text-zinc-400 whitespace-pre">{renderCertificate(report)}</pre>
              </ScrollArea>
            </>
          )}
          <p className="font-mono text-[10px] text-zinc-600">
            THE CERTIFICATE NEVER LIES — same implementation + same suite = same conformanceHash, forever. No dates, no signatories, no trust: the verdicts are their own proof.
          </p>
        </CardContent>
      </Card>

      {/* ---- the constitution + the process ---- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-rose-300" />
              <CardTitle className="font-mono text-sm">THE ETERNAL CONSTITUTION</CardTitle>
            </div>
            <CardDescription className="font-mono text-[11px]">
              Five invariants, no amendment path — the engine rejects any proposal that touches one. Forks are legal; betrayal is not.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            {CONSTITUTION.map((inv) => (
              <div key={inv.id} className="rounded-md border border-border bg-zinc-950 p-2">
                <div className="font-mono text-[11px] font-bold text-rose-200">{inv.id} · {inv.title}</div>
                <p className="mt-0.5 font-mono text-[10px] leading-relaxed text-zinc-500">{inv.text}</p>
              </div>
            ))}
            <Badge variant="outline" className="font-mono text-[10px] text-rose-200 border-rose-400/40">
              constitutionHash {constitutionHash().slice(0, 16)}…
            </Badge>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ScrollText className="h-4 w-4 text-sky-300" />
                <CardTitle className="font-mono text-sm">THE PROCESS, LIVE — A DETERMINISTIC LEDGER</CardTitle>
              </div>
              <Button size="sm" variant="outline" className="font-mono text-[11px] h-7" onClick={() => setLedgerShown((v) => !v)}>
                {ledgerShown ? "HIDE" : "SHOW"} THE DEMO PROPOSAL
              </Button>
            </div>
            <CardDescription className="font-mono text-[11px]">
              PROPOSE → REVIEW → VOTE → RATIFY. Ed25519-signed ballots, unanimity to ratify, one hash-chained entry per action.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="grid grid-cols-2 gap-2">
              {FOUNDING_BOARD.map((m) => (
                <div key={m.id} className="rounded-md border border-border bg-zinc-950 p-2">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-[11px] font-bold text-zinc-100">{m.id}</span>
                    <Badge variant="outline" className="font-mono text-[9px]">{m.role}</Badge>
                  </div>
                  <p className="mt-0.5 font-mono text-[9px] text-zinc-600 truncate">key {m.publicKey.slice(0, 24)}…</p>
                </div>
              ))}
            </div>
            {ledgerShown && (
              <div className="rounded-md border border-border bg-zinc-950 p-2 space-y-1">
                <div className="font-mono text-[11px] text-zinc-300">
                  proposal <span className="text-sky-300">GDN-2-EXPLORATORY</span> — <span className={governance.state.proposals[0].status === "RATIFIED" ? "text-emerald-300" : "text-zinc-400"}>{governance.state.proposals[0].status}</span>
                </div>
                {governance.state.ledger.map((e) => (
                  <div key={e.seq} className="flex items-baseline gap-2 font-mono text-[10px]">
                    <span className="text-zinc-600 w-6 text-right">{e.seq}</span>
                    <span className="text-sky-300 w-16">{e.kind}</span>
                    <span className="text-zinc-400">{e.actor}</span>
                    <span className="text-zinc-700 ml-auto">{e.hash.slice(0, 10)}…</span>
                  </div>
                ))}
                <div className="flex items-center gap-2 pt-1">
                  <Badge variant="outline" className={`font-mono text-[10px] ${governance.ok ? "text-emerald-300 border-emerald-400/40" : "text-red-300 border-red-400/40"}`}>
                    {governance.ok ? "LEDGER VERIFIES" : "LEDGER BROKEN"}
                  </Badge>
                  <Badge variant="outline" className="font-mono text-[10px] text-sky-200 border-sky-400/40">
                    ledgerHash {governance.state.ledgerHash.slice(0, 12)}…
                  </Badge>
                </div>
              </div>
            )}
            <p className="font-mono text-[10px] text-zinc-600">
              Same actions from genesis = same ledgerHash, forever. The Python SDK earns its own certificate through the same adapter in the battery — the suite has no favorite child.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* ---- the charter ---- */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <FileText className="h-4 w-4 text-zinc-300" />
              <CardTitle className="font-mono text-sm">THE CHARTER — THE DEED OF THE GIFT</CardTitle>
            </div>
            <div className="flex items-center gap-1.5">
              <Badge variant="outline" className="font-mono text-[10px] text-zinc-300">
                charterHash {charterHashOf().slice(0, 12)}…
              </Badge>
              <Button size="sm" variant="outline" className="font-mono text-[11px] h-7" onClick={() => setCharterOpen((v) => !v)}>
                {charterOpen ? "CLOSE" : "READ THE CHARTER"}
              </Button>
            </div>
          </div>
          <CardDescription className="font-mono text-[11px]">
            {SPECS.length} specs · {SUITE_VERSION} · five invariants · one deterministic document, hashable forever — never quietly editable.
          </CardDescription>
        </CardHeader>
        {charterOpen && (
          <CardContent>
            <ScrollArea className="h-80 rounded-md border border-border bg-zinc-950">
              <pre className="font-mono text-[11px] p-3 text-zinc-400 whitespace-pre-wrap">{renderCharter()}</pre>
            </ScrollArea>
          </CardContent>
        )}
      </Card>
    </div>
  );
}
