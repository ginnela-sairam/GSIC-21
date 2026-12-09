"use client";

/**
 * ============================================================================
 *  GSIC-21 · SYSTEM PANEL — Universal Chip Compatibility (Iteration 5)
 * ============================================================================
 *  Pick a system class — M3-class, M5-class, GSIC-ONE, MCU-class, or your
 *  own profile JSON — inspect the topology, run the whole SoC, and re-prove
 *  determinism at system scale.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useMemo, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  Cpu,
  Fingerprint,
  MemoryStick,
  Play,
  RotateCcw,
  ShieldCheck,
  Upload,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { CodeEditor } from "./CodeEditor";
import { assemble } from "@/lib/gsic/assembler";
import { compileGFlow, GFLOW_KERNELS } from "@/lib/gsic/gflow";
import { CompositeMachine, type SystemSnapshot, type SystemProfileDef } from "@/lib/gsic/composite";
import {
  SYSTEM_PROFILES,
  parseProfileJson,
} from "@/lib/gsic/profiles";
import {
  heteroMatmulDemo,
  uniprocMatmulDemo,
  mcuCounterDemo,
  IDLE_PROGRAM,
} from "@/lib/gsic/system-programs";
import { cn } from "@/lib/utils";

interface RunOutcome {
  snapshot: SystemSnapshot;
  attestation: string;
  expected: number;
  checksum: number | null;
  chkAddr: number;
  ticks: number;
  errors: string[];
}

function kernelPack() {
  return GFLOW_KERNELS.filter((k) => k.id === "matmul8" || k.id === "dot8").map((k) => {
    const r = compileGFlow(k.code);
    if (!r.ok || !r.config) throw new Error(`kernel ${k.id}: ${r.errors[0]?.message}`);
    return { name: k.id, config: r.config };
  });
}

/** The demo programs for a profile (module-level so it can seed useState). */
function initialPrograms(p: SystemProfileDef): { a: string; b: string } {
  const firstE = p.cores.findIndex((c) => c.kind === "E");
  const firstP = p.cores.findIndex((c) => c.kind === "P");
  if (!p.fabric) {
    const demo = mcuCounterDemo(p.sharedBase);
    return { a: demo.program, b: "" };
  }
  if (firstE >= 0 && firstP >= 0 && firstE !== firstP) {
    const demo = heteroMatmulDemo(p.sharedBase, p.memory.words);
    return { a: demo.streamer, b: demo.driver };
  }
  const demo = uniprocMatmulDemo(p.sharedBase, p.memory.words);
  return { a: demo.driver, b: "" };
}

export function SystemPanel({ inject }: { inject?: { text: string } | null } = {}) {
  /* Iteration 12: a system installed from the REGISTRY lands here — same
   * gate as the import box (validate → become the custom profile). The
   * Foundry remounts this panel (key = handoff token), so injected state
   * is pure initial state. */
  const injected = inject?.text
    ? (() => { const r = parseProfileJson(inject.text); return r.ok && r.profile ? r.profile : null; })()
    : null;
  const [profileId, setProfileId] = useState(injected ? "custom" : SYSTEM_PROFILES[0].id);
  const [customProfile, setCustomProfile] = useState<SystemProfileDef | null>(injected);
  const [importText, setImportText] = useState(injected ? (inject?.text ?? "") : "");
  const [importError, setImportError] = useState<string | null>(null);
  const [programA, setProgramA] = useState(() => initialPrograms(injected ?? SYSTEM_PROFILES[0]).a);
  const [programB, setProgramB] = useState(() => initialPrograms(injected ?? SYSTEM_PROFILES[0]).b);
  const [outcome, setOutcome] = useState<RunOutcome | null>(null);
  const [reproof, setReproof] = useState<{ equal: boolean; a: string; b: string } | null>(null);
  const [running, setRunning] = useState(false);

  const profile = useMemo(
    () => (profileId === "custom" ? customProfile : SYSTEM_PROFILES.find((p) => p.id === profileId)!),
    [profileId, customProfile],
  );

  const seedPrograms = useCallback((p: SystemProfileDef) => {
    const seeded = initialPrograms(p);
    setProgramA(seeded.a);
    setProgramB(seeded.b);
  }, []);

  // Reset programs when the profile changes (addresses differ per profile).
  const switchProfile = useCallback(
    (id: string) => {
      setProfileId(id);
      setOutcome(null);
      setReproof(null);
      setImportError(null);
      if (id !== "custom") {
        const p = SYSTEM_PROFILES.find((x) => x.id === id)!;
        seedPrograms(p);
      }
    },
    [seedPrograms],
  );

  const doImport = useCallback(() => {
    const r = parseProfileJson(importText);
    if (!r.ok || !r.profile) {
      setImportError(r.errors.join(" · "));
      return;
    }
    setCustomProfile(r.profile);
    setProfileId("custom");
    setImportError(null);
    setOutcome(null);
    setReproof(null);
    seedPrograms(r.profile);
  }, [importText, seedPrograms]);

  /* Iteration 12 inject is consumed above as initial state (remount pattern). */

  const buildAndLoad = useCallback((): { sys: CompositeMachine; expected: number; chkAddr: number } => {
    if (!profile) throw new Error("no profile selected");
    const kernels = profile.fabric ? kernelPack() : [];
    const sys = new CompositeMachine(profile, kernels);
    const firstE = profile.cores.findIndex((c) => c.kind === "E");
    const firstP = profile.cores.findIndex((c) => c.kind === "P");
    const idleAsm = assemble(IDLE_PROGRAM);

    if (!profile.fabric) {
      const demo = mcuCounterDemo(profile.sharedBase);
      const asm = assemble(programA || demo.program);
      if (!asm.ok) throw new Error(`program: line ${asm.errors[0]?.line}: ${asm.errors[0]?.message}`);
      sys.loadCore(0, asm.image);
      return { sys, expected: demo.expected, chkAddr: demo.chkAddr };
    }

    if (firstE >= 0 && firstP >= 0 && firstE !== firstP && programB) {
      const demo = heteroMatmulDemo(profile.sharedBase, profile.memory.words);
      const sAsm = assemble(programA || demo.streamer);
      const dAsm = assemble(programB);
      if (!sAsm.ok) throw new Error(`streamer: line ${sAsm.errors[0]?.line}: ${sAsm.errors[0]?.message}`);
      if (!dAsm.ok) throw new Error(`driver: line ${dAsm.errors[0]?.line}: ${dAsm.errors[0]?.message}`);
      profile.cores.forEach((c, i) => {
        if (i === firstE) sys.loadCore(i, sAsm.image);
        else if (i === firstP) sys.loadCore(i, dAsm.image);
        else sys.loadCore(i, idleAsm.image);
      });
      return { sys, expected: demo.expectedChecksum, chkAddr: demo.addresses.CHK };
    }

    const demo = uniprocMatmulDemo(profile.sharedBase, profile.memory.words);
    const asm = assemble(programA || demo.driver);
    if (!asm.ok) throw new Error(`program: line ${asm.errors[0]?.line}: ${asm.errors[0]?.message}`);
    profile.cores.forEach((c, i) => {
      sys.loadCore(i, i === Math.max(firstP, firstE, 0) ? asm.image : idleAsm.image);
    });
    return { sys, expected: demo.expectedChecksum, chkAddr: demo.addresses.CHK };
  }, [profile, programA, programB]);

  const doRun = useCallback(() => {
    setRunning(true);
    setTimeout(() => {
      try {
        const { sys, expected, chkAddr } = buildAndLoad();
        const r = sys.run();
        setOutcome({
          snapshot: sys.snapshot(),
          attestation: sys.attestation(),
          expected,
          checksum: sys.peekShared(chkAddr),
          chkAddr,
          ticks: r.ticks,
          errors: [],
        });
      } catch (e) {
        setOutcome({
          snapshot: null as unknown as SystemSnapshot,
          attestation: "",
          expected: 0,
          checksum: null,
          chkAddr: 0,
          ticks: 0,
          errors: [(e as Error).message],
        });
      }
      setReproof(null);
      setRunning(false);
    }, 30);
  }, [buildAndLoad]);

  const doReproof = useCallback(() => {
    try {
      const first = buildAndLoad();
      first.sys.run();
      const second = buildAndLoad();
      second.sys.run();
      setReproof({
        equal: first.sys.attestation() === second.sys.attestation(),
        a: first.sys.attestation(),
        b: second.sys.attestation(),
      });
    } catch (e) {
      setImportError((e as Error).message);
    }
  }, [buildAndLoad]);

  if (!profile) {
    return (
      <Card>
        <CardContent className="p-6 font-mono text-xs text-zinc-400">
          Import a profile JSON to begin.
        </CardContent>
      </Card>
    );
  }

  const hetero = profile.fabric && programB !== "";

  return (
    <div className="space-y-4">
      {/* ---- headline ---- */}
      <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-950/30 via-zinc-900 to-zinc-900">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm text-emerald-200">
            <Boxes className="h-4 w-4" aria-hidden />
            UNIVERSAL CHIP COMPATIBILITY — ANY CHIP IS A FILE
          </CardTitle>
          <CardDescription className="font-mono text-[11px] leading-relaxed text-zinc-400">
            Run M3-class and M5-class systems — the hybrid P/E topology, unified memory and
            accelerator complex of the public design archetypes, clean-room modeled — with the
            proprietary GPU <em>deleted</em> and the open TEJAS fabric in its seat. Every core is a
            real AISC-1 machine; the whole SoC is deterministic and attestable.
          </CardDescription>
        </CardHeader>
      </Card>

      {/* ---- profile picker ---- */}
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        {SYSTEM_PROFILES.map((p) => (
          <button
            key={p.id}
            onClick={() => switchProfile(p.id)}
            className={cn(
              "rounded-lg border p-3 text-left transition-colors",
              profileId === p.id
                ? "border-emerald-400/60 bg-emerald-500/10"
                : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-600",
            )}
          >
            <p className="font-mono text-xs font-bold text-zinc-100">{p.name}</p>
            <p className="mt-1 font-mono text-[10px] leading-snug text-zinc-500">{p.compatibility}</p>
            <div className="mt-2 flex flex-wrap gap-1">
              <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-amber-300">
                {p.cores.filter((c) => c.kind === "P").length}P
              </Badge>
              <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-emerald-300">
                {p.cores.filter((c) => c.kind === "E").length}E
              </Badge>
              {p.fabric ? (
                <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-violet-300">
                  {p.fabric.rows}×{p.fabric.cols} PE
                </Badge>
              ) : (
                <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-zinc-500">
                  no fabric
                </Badge>
              )}
              <Badge variant="outline" className="h-4 px-1 font-mono text-[9px] text-sky-300">
                {p.memory.words}w
              </Badge>
            </div>
          </button>
        ))}
      </div>

      {/* ---- import ---- */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-xs text-zinc-300">
            <Upload className="h-3.5 w-3.5" aria-hidden />
            IMPORT YOUR OWN CHIP CLASS · GSIC-SYSTEM-1
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            “any other chips or blocks” is a JSON file, not a permission — paste and run
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <textarea
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder={`{\n  "format": "GSIC-SYSTEM-1",\n  "id": "my-soc",\n  "name": "My SoC",\n  "cores": [{ "name": "P0", "kind": "P", "ipc": 2, "energyScale": 1 }],\n  "memory": { "words": 512 },\n  "fabric": { "rows": 4, "cols": 8 },\n  "sharedBase": 15856\n}`}
            className="h-24 w-full rounded-md border border-zinc-800 bg-zinc-950/80 p-2 font-mono text-[10px] text-zinc-300 outline-none focus:border-emerald-500/50"
          />
          <div className="flex items-center gap-2">
            <Button onClick={doImport} size="sm" variant="outline" className="gap-1.5 font-mono text-xs">
              Load Profile
            </Button>
            {importError && (
              <span className="font-mono text-[10px] text-red-300">
                <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
                {importError}
              </span>
            )}
            {profileId === "custom" && customProfile && (
              <span className="font-mono text-[10px] text-emerald-300">
                running custom profile “{customProfile.name}”
              </span>
            )}
          </div>
        </CardContent>
      </Card>

      {/* ---- topology ---- */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-mono text-xs text-zinc-300">
            SYSTEM TOPOLOGY · {profile.name.toUpperCase()}
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-stretch gap-3">
            {/* cores */}
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[9px] text-zinc-500">CORE COMPLEX</p>
              <div className="flex flex-wrap gap-1.5" style={{ maxWidth: 260 }}>
                {profile.cores.map((c) => (
                  <div
                    key={c.name}
                    className={cn(
                      "flex h-10 w-12 flex-col items-center justify-center rounded font-mono text-[10px] font-bold",
                      c.kind === "P"
                        ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                        : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40",
                    )}
                    title={`${c.name} · ${c.kind}-class · ipc ${c.ipc} · energy ×${c.energyScale}`}
                  >
                    <span>{c.name}</span>
                    <span className="text-[8px] font-normal opacity-60">{c.kind}·{c.ipc}</span>
                  </div>
                ))}
              </div>
            </div>
            {/* interconnect */}
            <div className="flex items-center px-1 font-mono text-[10px] text-zinc-600">⟷</div>
            {/* fabric */}
            <div className="flex flex-col gap-1.5">
              <p className="font-mono text-[9px] text-zinc-500">ACCELERATOR (OPEN)</p>
              {profile.fabric ? (
                <div className="flex flex-col gap-1 rounded-lg bg-violet-500/10 p-2 ring-1 ring-violet-500/30">
                  {Array.from({ length: profile.fabric.rows }).map((_, r) => (
                    <div key={r} className="flex gap-1">
                      {Array.from({ length: profile.fabric!.cols }).map((_, c) => (
                        <div key={c} className="h-3.5 w-5 rounded-sm bg-violet-500/40" />
                      ))}
                    </div>
                  ))}
                  <p className="font-mono text-[9px] text-violet-300">
                    TEJAS-1 · {profile.fabric.rows * profile.fabric.cols} PE
                  </p>
                </div>
              ) : (
                <div className="flex h-16 items-center rounded-lg bg-zinc-800/40 p-3 font-mono text-[10px] text-zinc-500 ring-1 ring-zinc-700">
                  none — an honest MCU
                </div>
              )}
            </div>
            {/* interconnect */}
            <div className="flex items-center px-1 font-mono text-[10px] text-zinc-600">⟷</div>
            {/* memory */}
            <div className="flex flex-1 flex-col gap-1.5">
              <p className="font-mono text-[9px] text-zinc-500">UNIFIED MEMORY + MMIO</p>
              <div className="flex-1 rounded-lg bg-sky-500/10 p-2 ring-1 ring-sky-500/30">
                <p className="font-mono text-[9px] leading-relaxed text-sky-200/80">
                  MMIO @ {profile.sharedBase} · TSTAT TCFG TA TB TOUT TFIRE
                  <br />
                  DATA @ {profile.sharedBase + 16}..{profile.sharedBase + 16 + profile.memory.words - 1}
                  <br />
                  {profile.memory.words} words · {profile.process}
                </p>
              </div>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap gap-1.5">
            {profile.notes.map((n, i) => (
              <Badge key={i} variant="outline" className="max-w-full truncate font-mono text-[9px] text-zinc-500">
                {n}
              </Badge>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* ---- programs ---- */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-xs text-zinc-300">
              {hetero ? "E-CORE PROGRAM · STREAMER" : profile.fabric ? "CORE PROGRAM · UNIPROCESSOR" : "CORE PROGRAM"}
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="h-[20rem]">
              <CodeEditor value={programA} onChange={setProgramA} errors={[]} />
            </div>
          </CardContent>
        </Card>
        {hetero ? (
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="font-mono text-xs text-zinc-300">P-CORE PROGRAM · DRIVER</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="h-[20rem]">
                <CodeEditor value={programB} onChange={setProgramB} errors={[]} />
              </div>
            </CardContent>
          </Card>
        ) : (
          <Card className="border-zinc-800/60 bg-zinc-900/30">
            <CardHeader className="pb-3">
              <CardTitle className="font-mono text-xs text-zinc-500">SYSTEM DISCIPLINE</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 font-mono text-[11px] leading-relaxed text-zinc-500">
              <p className="flex items-start gap-2">
                <Cpu className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/70" aria-hidden />
                P-cores retire {2} instructions per system tick; E-cores {1}. The tick is
                round-robin in core order — the interconnect is as deterministic as the cores.
              </p>
              <p className="flex items-start gap-2">
                <MemoryStick className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400/70" aria-hidden />
                Cores own their private program space below {profile.sharedBase}; the system owns
                the MMIO window and unified memory above it. Stacks are re-anchored below the
                window — a real SoC SRAM map, enforced.
              </p>
              <p className="flex items-start gap-2">
                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/70" aria-hidden />
                Fire-and-forget is impossible: TSTAT reports idle/busy/done/fault, and a bad
                kernel index or stream window faults loudly instead of silently corrupting.
              </p>
            </CardContent>
          </Card>
        )}
      </div>

      {/* ---- run ---- */}
      <Card className="border-emerald-500/20">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center justify-between font-mono text-xs text-zinc-300">
            <span className="flex items-center gap-2">
              <Play className="h-3.5 w-3.5" aria-hidden />
              RUN SYSTEM
            </span>
            <span className="flex gap-2">
              <Button
                onClick={doRun}
                disabled={running}
                size="sm"
                className="gap-1.5 bg-emerald-500 font-mono text-xs text-zinc-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" aria-hidden />
                {running ? "running…" : "Run"}
              </Button>
              <Button
                onClick={doReproof}
                disabled={running}
                size="sm"
                variant="outline"
                className="gap-1.5 font-mono text-xs"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                Determinism Re-Proof
              </Button>
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          {outcome?.errors.map((e, i) => (
            <p key={i} className="font-mono text-[11px] text-red-300">
              <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
              {e}
            </p>
          ))}
          {outcome && !outcome.errors.length && outcome.snapshot && (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <p className="font-mono text-[9px] text-zinc-500">SYSTEM TICKS</p>
                  <p className="font-mono text-sm font-bold text-zinc-100">{outcome.ticks}</p>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <p className="font-mono text-[9px] text-zinc-500">SYSTEM ENERGY</p>
                  <p className="font-mono text-sm font-bold text-orange-300">
                    {outcome.snapshot.systemEnergy}nJ
                  </p>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <p className="font-mono text-[9px] text-zinc-500">FABRIC RUNS</p>
                  <p className="font-mono text-sm font-bold text-violet-300">
                    {outcome.snapshot.fabric.runs} · {outcome.snapshot.fabric.totalCycles}c
                  </p>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2">
                  <p className="font-mono text-[9px] text-zinc-500">ATTESTATION</p>
                  <p className="flex items-center gap-1 font-mono text-sm font-bold text-emerald-300">
                    <Fingerprint className="h-3.5 w-3.5" aria-hidden />
                    {outcome.attestation}
                  </p>
                </div>
              </div>

              {/* verification */}
              <div
                className={cn(
                  "flex items-center gap-2 rounded-md border p-2 font-mono text-[11px]",
                  outcome.checksum === outcome.expected
                    ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300"
                    : "border-red-500/30 bg-red-500/5 text-red-300",
                )}
              >
                {outcome.checksum === outcome.expected ? (
                  <CheckCircle2 className="h-4 w-4" aria-hidden />
                ) : (
                  <AlertTriangle className="h-4 w-4" aria-hidden />
                )}
                checksum @ {outcome.chkAddr} = {outcome.checksum} · expected {outcome.expected} ·{" "}
                {outcome.checksum === outcome.expected
                  ? "the fabric and the cores agree — verified"
                  : "MISMATCH — investigate"}
              </div>

              {/* per-core table */}
              <div className="overflow-x-auto">
                <table className="w-full border-collapse font-mono text-[11px]">
                  <thead>
                    <tr className="border-b border-zinc-800 text-left text-zinc-500">
                      <th className="py-1.5 pr-3">CORE</th>
                      <th className="px-3">CLASS</th>
                      <th className="px-3">STATE</th>
                      <th className="px-3">CYCLES</th>
                      <th className="px-3">ENERGY</th>
                      <th className="px-3">INSTRS</th>
                      <th className="px-3">EXIT</th>
                    </tr>
                  </thead>
                  <tbody>
                    {outcome.snapshot.cores.map((c) => (
                      <tr key={c.name} className="border-b border-zinc-800/50">
                        <td className="py-1.5 pr-3 font-bold text-zinc-200">{c.name}</td>
                        <td className={cn("px-3", c.kind === "P" ? "text-amber-300" : "text-emerald-300")}>
                          {c.kind}
                        </td>
                        <td
                          className={cn(
                            "px-3",
                            c.state === "halted" ? "text-zinc-400" : "text-red-300",
                          )}
                        >
                          {c.state}
                          {c.fault ? ` (${c.fault})` : ""}
                        </td>
                        <td className="px-3 text-zinc-300">{c.cycle}</td>
                        <td className="px-3 text-zinc-300">{c.ereg}nJ</td>
                        <td className="px-3 text-zinc-500">{c.instrRetired}</td>
                        <td className="px-3 text-zinc-300">{c.exitCode ?? "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* UART */}
              {outcome.snapshot.cores.some((c) => c.tx.length > 0) && (
                <div>
                  <p className="mb-1 font-mono text-[10px] text-zinc-500">SYSTEM UART:</p>
                  <pre className="max-h-24 overflow-y-auto rounded bg-zinc-950/80 p-2 font-mono text-[11px] text-emerald-300/90">
                    {outcome.snapshot.cores
                      .map((c) => c.tx.map((b) => String.fromCharCode(b)).join(""))
                      .join("")}
                  </pre>
                </div>
              )}

              {/* fabric */}
              {outcome.snapshot.fabric.present && (
                <div className="rounded border border-violet-500/25 bg-violet-500/5 p-2 font-mono text-[11px] text-violet-200/90">
                  fabric · kernel “{outcome.snapshot.fabric.kernel}” · status {outcome.snapshot.fabric.status} ·{" "}
                  {outcome.snapshot.fabric.lastCycles}c ({outcome.snapshot.fabric.lastFirings} firings) ·{" "}
                  {outcome.snapshot.fabric.lastEnergy}nJ
                  {outcome.snapshot.fabric.error ? ` · FAULT: ${outcome.snapshot.fabric.error}` : ""}
                </div>
              )}

              <Separator />
            </>
          )}
          {reproof && (
            <div
              className={cn(
                "flex items-center gap-2 rounded-md border p-2 font-mono text-[11px]",
                reproof.equal
                  ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300"
                  : "border-red-500/30 bg-red-500/5 text-red-300",
              )}
            >
              {reproof.equal ? (
                <CheckCircle2 className="h-4 w-4" aria-hidden />
              ) : (
                <AlertTriangle className="h-4 w-4" aria-hidden />
              )}
              DETERMINISM RE-PROOF: run #1 {reproof.a} · run #2 {reproof.b} ·{" "}
              {reproof.equal ? "IDENTICAL — the system is a machine, not a mood" : "MISMATCH"}
            </div>
          )}
          {!outcome && !reproof && (
            <p className="font-mono text-[11px] text-zinc-600">
              press RUN — the E-core streams, the fabric fires, the P-core verifies and speaks
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
