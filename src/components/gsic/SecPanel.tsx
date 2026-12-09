"use client";

/**
 * ============================================================================
 *  GSIC-21 · SHIELD PANEL — GSec, Language #8 (Iteration 11)
 * ============================================================================
 *  The security workbench: run any subject under a GSec policy — signed
 *  artifacts (real Ed25519), capability-scoped pins (the die starts dark),
 *  sandboxed XINS with static reachability — and read the audit that never
 *  lies.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useState } from "react";
import {
  Ban,
  KeyRound,
  Play,
  ScrollText,
  Shield,
  ShieldAlert,
  ShieldCheck,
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
import { CodeEditor } from "./CodeEditor";
import { runGsec, generatePolicyFor, GSEC_SAMPLES, type GsecRunResult } from "@/lib/gsic/gsec";
import { cn } from "@/lib/utils";

const VERDICT_TONE: Record<string, { border: string; text: string; icon: typeof Shield }> = {
  SECURE: { border: "border-emerald-500/50 bg-emerald-500/10", text: "text-emerald-300", icon: ShieldCheck },
  VIOLATIONS: { border: "border-red-500/50 bg-red-500/10", text: "text-red-300", icon: ShieldAlert },
  REFUSED: { border: "border-amber-500/50 bg-amber-500/10", text: "text-amber-300", icon: Ban },
  "POLICY-ERROR": { border: "border-red-500/50 bg-red-500/10", text: "text-red-300", icon: ShieldAlert },
};

function PinDots({ mask, count, dir }: { mask: number; count: number; dir: "in" | "out" }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className="w-8 font-mono text-[9px] uppercase text-zinc-600">{dir}</span>
      {Array.from({ length: count }, (_, i) => (
        <span
          key={i}
          title={`${dir.toUpperCase()}${i} — ${(mask >>> i) & 1 ? "granted" : "dark"}`}
          className={cn(
            "h-2.5 w-2.5 rounded-sm border",
            (mask >>> i) & 1
              ? "border-emerald-400/60 bg-emerald-400/70"
              : "border-zinc-700 bg-zinc-900",
          )}
        />
      ))}
    </div>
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

export function SecPanel({ gasm, programName }: { gasm: string; programName: string }) {
  const [sampleId, setSampleId] = useState(GSEC_SAMPLES[0].id);
  const [source, setSource] = useState(GSEC_SAMPLES[0].code);
  const [result, setResult] = useState<GsecRunResult | null>(() =>
    runGsec(GSEC_SAMPLES[0].code)
  );
  const [running, setRunning] = useState(false);

  const pickSample = useCallback((id: string) => {
    const s = GSEC_SAMPLES.find((x) => x.id === id) ?? GSEC_SAMPLES[0];
    setSampleId(s.id);
    setSource(s.code);
    setResult(runGsec(s.code));
  }, []);

  const run = useCallback((src?: string) => {
    setRunning(true);
    try {
      setResult(runGsec(src ?? source));
    } finally {
      setRunning(false);
    }
  }, [source]);

  const policyEditor = useCallback(() => {
    const policy = generatePolicyFor(gasm, programName);
    setSampleId("");
    setSource(policy);
    setResult(runGsec(policy));
  }, [gasm, programName]);

  /** Corrupt one hex character of the signature and re-run — the demo of trust. */
  const tamper = useCallback(() => {
    const sig = result?.verification?.signatureHex ?? result?.signing?.signatureHex;
    if (!sig) return;
    const flipped = sig.slice(0, -1) + (sig.endsWith("0") ? "1" : "0");
    let next: string;
    if (/verify "[0-9a-f]{128}"/.test(source)) {
      next = source.replace(/verify "[0-9a-f]{128}"/, `verify "${flipped}"`);
    } else {
      next = source.replace(/require signature/, `verify "${flipped}"\nrequire signature`);
    }
    setSource(next);
    run(next);
  }, [result, source, run]);

  const sample = GSEC_SAMPLES.find((s) => s.id === sampleId);
  const verdict = result?.compiled ? result.verdict : null;
  const tone = verdict ? VERDICT_TONE[verdict] : null;
  const inMask = result ? parseInt(result.capabilities.inMask, 16) : 0;
  const outMask = result ? parseInt(result.capabilities.outMask, 16) : 0;

  return (
    <div className="space-y-3">
      {/* header */}
      <div className="flex flex-wrap items-center gap-2">
        <Shield className="h-4 w-4 text-rose-300" />
        <span className="font-mono text-xs font-semibold text-rose-200">
          GSEC — TRUST IS PROOF · POLICY IS LAW
        </span>
        <span className="font-mono text-[10px] text-zinc-500">
          Language #8 · signed artifacts · capability pins · sandboxed XINS
        </span>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Select value={sampleId} onValueChange={pickSample}>
            <SelectTrigger className="h-8 w-56 font-mono text-xs">
              <SelectValue placeholder="policy" />
            </SelectTrigger>
            <SelectContent>
              {GSEC_SAMPLES.map((s) => (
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
            onClick={policyEditor}
            title="Scan the editor program and generate its least-privilege policy"
          >
            <KeyRound className="mr-1 h-3 w-3" />
            POLICY FOR EDITOR PROGRAM
          </Button>
          <Button
            size="sm"
            className="bg-rose-500 font-mono text-xs text-black hover:bg-rose-400"
            onClick={() => run()}
            disabled={running}
          >
            <Play className="mr-1 h-3 w-3" />
            RUN POLICY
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
                policy <span className="text-zinc-200">{result.policyName}</span>
              </span>
              {result.run.windowed && (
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
              RUN POLICY — the die starts dark; the law grants light
            </div>
          )}

          {result && result.compiled && (
            <>
              {/* verdict */}
              <div className={cn("flex items-center gap-3 rounded-md border p-3", tone?.border)}>
                {tone && <tone.icon className={cn("h-5 w-5", tone.text)} />}
                <div>
                  <div className={cn("font-mono text-sm font-bold", tone?.text)}>
                    {result.verdict}
                  </div>
                  <div className="font-mono text-[10px] text-zinc-400">
                    {result.violations.length} violation{result.violations.length === 1 ? "" : "s"} ·{" "}
                    {result.run.instr} instructions · {result.run.cycles} cycles
                    {result.run.windowed ? " (windowed)" : ""}
                    {result.run.fault ? ` · fault: ${result.run.fault}` : ""}
                  </div>
                </div>
                {result.requireSignature && (
                  <Badge
                    variant="outline"
                    className={cn(
                      "ml-auto font-mono text-[9px]",
                      result.signatureVerified
                        ? "border-emerald-500/40 text-emerald-300"
                        : "border-amber-500/40 text-amber-300",
                    )}
                  >
                    {result.signatureVerified ? "SIGNATURE VERIFIED" : "NO VALID SIGNATURE"}
                  </Badge>
                )}
              </div>

              {/* identity & signature */}
              {(result.identity || result.signing || result.verification) && (
                <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                  <div className="mb-2 flex items-center gap-2">
                    <KeyRound className="h-3.5 w-3.5 text-rose-300" />
                    <span className="font-mono text-[10px] font-semibold text-zinc-300">
                      IDENTITY & SIGNATURE — Ed25519 (RFC 8032)
                    </span>
                  </div>
                  {result.identity && (
                    <div className="font-mono text-[10px] text-zinc-400">
                      <span className="text-zinc-300">{result.identity.name}</span>{" "}
                      <span className="break-all text-zinc-600">{result.identity.publicKeyHex}</span>
                    </div>
                  )}
                  {(result.signing || result.verification) && (
                    <div className="mt-1.5 space-y-1 font-mono text-[10px]">
                      {result.signing && (
                        <div className="flex flex-wrap items-center gap-2 text-zinc-400">
                          <span className="text-rose-300">{result.signing.chipId}</span>
                          <span className="text-zinc-600">fingerprint {result.signing.payloadHash.slice(0, 16)}…</span>
                        </div>
                      )}
                      {result.verification && (
                        <div
                          className={cn(
                            "font-semibold",
                            result.verification.verified ? "text-emerald-300" : "text-red-300",
                          )}
                        >
                          {result.verification.verified
                            ? "signature VERIFIED — the chip is what it claims to be"
                            : "signature REJECTED — tampered, or signed by someone else"}
                        </div>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-6 border-amber-500/40 font-mono text-[9px] text-amber-300 hover:bg-amber-500/10"
                        onClick={tamper}
                        title="Flip one hex character of the signature and re-run — watch the gate refuse"
                      >
                        TAMPER SIGNATURE
                      </Button>
                    </div>
                  )}
                </div>
              )}

              {/* capability matrix */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <Ban className="h-3 w-3 text-zinc-500" />
                  <span className="font-mono text-[10px] font-semibold text-zinc-300">
                    CAPABILITIES — {result.capabilities.outAllowed}/{result.capabilities.pinsOutCount} out ·{" "}
                    {result.capabilities.inAllowed}/{result.capabilities.pinsInCount} in · uart{" "}
                    {result.capabilities.uartAllowed ? "granted" : "dark"}
                  </span>
                </div>
                <div className="space-y-1.5">
                  <PinDots mask={outMask} count={result.capabilities.pinsOutCount} dir="out" />
                  <PinDots mask={inMask} count={result.capabilities.pinsInCount} dir="in" />
                </div>
                {result.capabilities.memRules.length > 0 && (
                  <div className="mt-2 font-mono text-[9px] text-zinc-500">
                    mem rules:{" "}
                    {result.capabilities.memRules
                      .map((r) => `${r.from}..${r.to} ${r.allow ? "allow" : "DENY"}`)
                      .join(" · ")}
                  </div>
                )}
              </div>

              {/* sandbox */}
              {result.sandbox.enabled && (
                <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                  <div className="mb-2 font-mono text-[10px] font-semibold text-zinc-300">
                    XINS SANDBOX — {result.sandbox.allowed.length} allowed · {result.sandbox.denied.length} denied
                    {result.sandbox.budgetCycles !== null && ` · cycles <= ${result.sandbox.budgetCycles}`}
                    {result.sandbox.budgetEnergy !== null && ` · energy <= ${result.sandbox.budgetEnergy} nJ`}
                  </div>
                  <div className="space-y-1">
                    {result.sandbox.allowed.map((x) => (
                      <div key={x.slot} className="flex flex-wrap items-center gap-2 font-mono text-[9px]">
                        <span className="w-8 text-zinc-600">X{x.slot}</span>
                        <span className="w-16 text-zinc-300">{x.name}</span>
                        <span className="text-zinc-500 tabular-nums">
                          {x.cycles} cy · {x.energy} nJ
                        </span>
                        <span className="ml-auto flex gap-1">
                          {x.reach.readsMem && <Badge variant="outline" className="border-rose-500/40 font-mono text-[8px] text-rose-300">rd mem</Badge>}
                          {x.reach.writesMem && <Badge variant="outline" className="border-rose-500/40 font-mono text-[8px] text-rose-300">wr mem</Badge>}
                          {x.reach.readsPinsIn && <Badge variant="outline" className="border-sky-500/40 font-mono text-[8px] text-sky-300">rd pins</Badge>}
                          {x.reach.writesPinsOut && <Badge variant="outline" className="border-sky-500/40 font-mono text-[8px] text-sky-300">wr pins</Badge>}
                          {x.reach.emitsUart && <Badge variant="outline" className="border-amber-500/40 font-mono text-[8px] text-amber-300">uart</Badge>}
                          {!x.reach.readsMem && !x.reach.writesMem && !x.reach.readsPinsIn && !x.reach.writesPinsOut && !x.reach.emitsUart && (
                            <Badge variant="outline" className="border-emerald-500/40 font-mono text-[8px] text-emerald-300">pure</Badge>
                          )}
                        </span>
                      </div>
                    ))}
                    {result.sandbox.denied.map((x) => (
                      <div key={x.slot} className="flex items-center gap-2 font-mono text-[9px] text-zinc-600">
                        <span className="w-8">X{x.slot}</span>
                        <span className="w-16 line-through">{x.name}</span>
                        <span>denied by the sandbox</span>
                      </div>
                    ))}
                  </div>
                  <div className="mt-2 font-mono text-[9px] text-zinc-500">
                    surfaces: mem {result.sandbox.surfaces.mem ? "open" : "DENIED"} · pins{" "}
                    {result.sandbox.surfaces.pins ? "open" : "DENIED"} · uart{" "}
                    {result.sandbox.surfaces.uart ? "open" : "DENIED"} — proven statically, before any cycle runs
                  </div>
                </div>
              )}

              {/* violations */}
              {result.violations.length > 0 && (
                <div className="rounded-md border border-red-500/40 bg-red-500/5 p-3">
                  <div className="mb-2 font-mono text-[10px] font-semibold text-red-200">
                    VIOLATIONS — CAUGHT LIVE
                  </div>
                  <div className="space-y-1.5">
                    {result.violations.map((v, i) => (
                      <div key={i} className="rounded border border-red-500/20 bg-zinc-950 px-2 py-1.5 font-mono text-[10px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-red-300">{v.mnemonic}</span>
                          <span className="text-zinc-500">
                            @{v.pc} · cycle {v.cycle} · rule {v.rule}
                          </span>
                          <span className="ml-auto text-zinc-500">action: {v.action}</span>
                        </div>
                        <div className="text-zinc-400">{v.detail}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* run stats */}
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="cycles" value={String(result.run.cycles)} tone="text-sky-300" />
                <Stat label="instructions" value={String(result.run.instr)} />
                <Stat
                  label="exit"
                  value={result.run.halted ? String(result.run.exitCode) : result.run.fault ? "FAULT" : result.run.windowed ? "window" : "—"}
                  tone={result.run.fault ? "text-red-300" : undefined}
                />
                <Stat label="tx bytes" value={String(result.run.txBytes)} />
              </div>

              {/* audit */}
              <div className="rounded-md border border-zinc-800 bg-zinc-950 p-3">
                <div className="mb-2 flex items-center gap-2">
                  <ScrollText className="h-3 w-3 text-zinc-500" />
                  <span className="font-mono text-[10px] font-semibold text-zinc-300">
                    THE AUDIT — {result.audit.length} events, deterministic
                  </span>
                </div>
                <div className="max-h-44 space-y-0.5 overflow-y-auto">
                  {result.audit.map((a) => (
                    <div key={a.seq} className="flex gap-2 font-mono text-[9px] leading-relaxed">
                      <span className="w-6 shrink-0 text-right text-zinc-700 tabular-nums">#{a.seq}</span>
                      <span
                        className={cn(
                          "w-16 shrink-0 font-semibold",
                          a.kind === "violation" ? "text-red-300"
                            : a.kind === "verified" || a.kind === "signed" ? "text-emerald-300"
                            : a.kind === "rejected" ? "text-amber-300"
                            : "text-zinc-500",
                        )}
                      >
                        {a.kind}
                      </span>
                      <span className="text-zinc-400">{a.detail}</span>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
