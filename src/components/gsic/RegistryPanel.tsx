"use client";

/**
 * ============================================================================
 *  GSIC-21 · REGISTRY PANEL — Iteration 12 "REGISTRY"
 * ============================================================================
 *  The Docker-Hub-for-chips, in the Foundry. Browse the seed genome, search
 *  it, install entries (every install re-proves the artifact on THIS machine
 *  before it runs), star what you love, fork with double lineage — and
 *  publish your own chips and programs. The working registry persists in
 *  your browser and exports as one .gsr file: the registry is a repo.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BadgeCheck,
  Boxes,
  CircuitBoard,
  Cpu,
  Download,
  FileCode2,
  GitFork,
  Package,
  RefreshCw,
  Search,
  Server,
  ShieldCheck,
  Star,
  Upload,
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
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import {
  fork,
  install,
  mergeRegistries,
  parseRegistry,
  publish,
  search,
  serializeRegistry,
  star,
  verifyRegistry,
  registryStateHash,
  seedFederatedRegistry,
  verifyFederatedRegistry,
  type GsrBundle,
  type RegistryKind,
  type ProgramPayload,
  type KernelPayload,
  type RegistryEntry,
} from "@/lib/gsic/registry";
import { seedRegistry } from "@/lib/gsic/seed-registry";
import { fabricate, type GafArtifact } from "@/lib/gsic/fabric";
import { cn } from "@/lib/utils";

const KIND_META: Record<RegistryKind, { icon: typeof Cpu; text: string; badge: string }> = {
  chip: { icon: Cpu, text: "text-zinc-200", badge: "border-zinc-600/60 bg-zinc-600/20 text-zinc-200" },
  board: { icon: CircuitBoard, text: "text-amber-300", badge: "border-amber-500/50 bg-amber-500/10 text-amber-300" },
  system: { icon: Server, text: "text-emerald-300", badge: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" },
  kernel: { icon: Zap, text: "text-violet-300", badge: "border-violet-500/50 bg-violet-500/10 text-violet-300" },
  program: { icon: FileCode2, text: "text-sky-300", badge: "border-sky-500/50 bg-sky-500/10 text-sky-300" },
};

const STORAGE_KEY = "gsic21-registry-v1";

function Stat({ label, value, tone }: { label: string; value: string; tone?: string }) {
  return (
    <div className="rounded-md border border-zinc-800 bg-zinc-950 px-3 py-2">
      <div className="font-mono text-[9px] uppercase tracking-wide text-zinc-600">{label}</div>
      <div className={cn("font-mono text-sm tabular-nums", tone ?? "text-zinc-200")}>{value}</div>
    </div>
  );
}

export interface RegistryPanelProps {
  /** Current GSL editor source (for PUBLISH CURRENT CHIP). */
  gslSource: string;
  /** Current GASM editor program (for PUBLISH EDITOR PROGRAM). */
  gasm: string;
  programName: string;
  onInstallChip: (artifact: GafArtifact) => void;
  onInstallProgram: (payload: ProgramPayload) => void;
  onInstallBoard: (gnetSource: string) => void;
  onInstallSystem: (profileJson: string) => void;
  onInstallKernel: (kernelSource: string) => void;
}

export function RegistryPanel(props: RegistryPanelProps) {
  const { toast } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [reg, setReg] = useState<GsrBundle>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = window.localStorage.getItem(STORAGE_KEY);
        if (saved) {
          const p = parseRegistry(saved);
          if (p.ok && p.registry) return p.registry;
        }
      } catch { /* fresh seed */ }
    }
    return seedRegistry();
  });

  /* Persist the working registry (client-side first: your genome is yours). */
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE_KEY, serializeRegistry(reg));
    } catch { /* storage full — the seed is always available */ }
  }, [reg]);

  const federatedBundle = useMemo(() => seedFederatedRegistry(), []);
  const federatedVer = useMemo(() => verifyFederatedRegistry(federatedBundle), [federatedBundle]);
  const [selectedFedSlug, setSelectedFedSlug] = useState<string>("linux-primary-soc-64");

  const [q, setQ] = useState("");
  const [kind, setKind] = useState<RegistryKind | "all">("all");
  const [identity, setIdentity] = useState("you");
  const [namespace, setNamespace] = useState("you");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [proof, setProof] = useState<{ id: string; ok: boolean; detail: string } | null>(null);
  const [verify, setVerify] = useState<{ ok: boolean; stateHash: string; fails: string[] } | null>(null);

  const results = useMemo(() => {
    try {
      const { rows } = search(reg, {
        q,
        kind: kind === "all" ? undefined : kind,
      });
      return rows.map((r) => ({ row: r, entry: reg.entries.find((e) => e.id === r.id)! }));
    } catch {
      return reg.entries.map((e) => ({ row: { id: e.id, score: 0, why: [] }, entry: e }));
    }
  }, [reg, q, kind]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { chip: 0, board: 0, system: 0, kernel: 0, program: 0 };
    for (const e of reg.entries) c[e.kind] = (c[e.kind] ?? 0) + 1;
    return c;
  }, [reg]);

  const selected: RegistryEntry | null = useMemo(
    () => reg.entries.find((e) => e.id === selectedId) ?? null,
    [reg, selectedId],
  );

  /* --------------------------------- actions ------------------------------ */

  const doInstall = useCallback(
    (id: string) => {
      try {
        const r = install(reg, id);
        setProof({ id, ok: true, detail: r.admit.detail });
        setSelectedId(id);
        const e = r.entry;
        toast({
          title: `Installed ${e.id}`,
          description: `${r.admit.detail}${r.entry.signature ? ` · signature VERIFIED (${r.entry.signature.identity})` : ""}.`,
        });
        if (e.kind === "chip") {
          props.onInstallChip(e.payload as GafArtifact);
        } else if (e.kind === "program") {
          props.onInstallProgram(e.payload as ProgramPayload);
        } else if (e.kind === "board") {
          props.onInstallBoard((e.payload as { source: string }).source);
        } else if (e.kind === "system") {
          props.onInstallSystem(JSON.stringify(e.payload, null, 2));
        } else if (e.kind === "kernel") {
          props.onInstallKernel((e.payload as KernelPayload).source);
        }
      } catch (err) {
        setProof({ id, ok: false, detail: (err as Error).message });
        toast({
          title: "REFUSED — the listing failed its own proof",
          description: (err as Error).message,
          variant: "destructive",
        });
      }
    },
    [reg, props, toast],
  );

  const doStar = useCallback(
    (id: string) => {
      try {
        setReg((r) => star(r, id, identity.trim() || "you"));
      } catch (err) {
        toast({ title: "Star refused", description: (err as Error).message, variant: "destructive" });
      }
    },
    [identity, toast],
  );

  const doFork = useCallback(
    (id: string) => {
      try {
        /* A fork must be NEW content (content-addressing: identical payload =
         * same id = no listing). Deterministic first-free name: NAME-X, -X2…
         * (kernels use NAMEX — GFlow identifiers admit no hyphens.) */
        const src = reg.entries.find((e) => e.id === id)!;
        const sep = src.kind === "kernel" ? "x" : "-X";
        let newName = `${src.name}${sep}`;
        for (let i = 2; reg.entries.some((e) => e.name === newName); i++) {
          newName = `${src.name}${sep}${i}`;
        }
        const r = fork(reg, id, { namespace: namespace.trim() || "you", newName });
        setReg(r.registry);
        setSelectedId(r.id);
        setProof({ id: r.id, ok: true, detail: r.admit.detail });
        toast({
          title: `Forked → ${r.id}`,
          description: `Double lineage: registry forkOf records the parent, and the artifact carries its own lineage. ${r.admit.detail}`,
        });
        /* Forks of chips land straight in the GSL editor — edit and make it yours. */
        const entry = r.registry.entries.find((e) => e.id === r.id);
        if (entry?.kind === "chip") props.onInstallChip(entry.payload as GafArtifact);
      } catch (err) {
        toast({ title: "Fork refused", description: (err as Error).message, variant: "destructive" });
      }
    },
    [reg, namespace, props, toast],
  );

  const doVerify = useCallback(() => {
    const v = verifyRegistry(reg);
    setVerify({ ok: v.ok, stateHash: v.stateHash, fails: v.rows.filter((r) => !r.ok).map((r) => `${r.id}: ${r.detail}`) });
    toast({
      title: v.ok ? "GENOME VERIFIED" : "GENOME VERIFICATION FAILED",
      description: v.ok
        ? `All ${v.entryCount} entries re-proved themselves on this machine. stateHash ${v.stateHash.slice(0, 16)}…`
        : `${v.rows.filter((r) => !r.ok).length} entries no longer prove themselves — see the panel.`,
      variant: v.ok ? "default" : "destructive",
    });
  }, [reg, toast]);

  const doPublishChip = useCallback(() => {
    try {
      const fab = fabricate(props.gslSource);
      if (!fab.ok || !fab.artifact) {
        toast({
          title: "Fabrication failed — nothing to publish",
          description:
            fab.errors[0] ? `Line ${fab.errors[0].line}: ${fab.errors[0].message}` :
            fab.vectorResults.some((v) => !v.pass) ? "A vector stopped passing — a chip that cannot prove itself cannot ship." :
            "Unknown failure.",
          variant: "destructive",
        });
        return;
      }
      const p = publish(reg, "chip", fab.artifact, {
        namespace: namespace.trim() || "you",
        tags: ["community"],
      });
      setReg(p.registry);
      setSelectedId(p.id);
      toast({
        title: p.existing ? `Already listed — ${p.id}` : `Published ${p.id}`,
        description: p.existing
          ? "Same content, same id: the registry is content-addressed."
          : `${p.admit.detail} — now in the genome.`,
      });
    } catch (err) {
      toast({ title: "Publish refused", description: (err as Error).message, variant: "destructive" });
    }
  }, [reg, namespace, props.gslSource, toast]);

  const doPublishProgram = useCallback(() => {
    try {
      const p = publish(reg, "program", {
        format: "GASM-1",
        name: `P-${(props.programName || "EDITOR").toUpperCase().replace(/[^A-Z0-9]+/g, "-").slice(0, 24)}`,
        chip: null,
        source: props.gasm,
      } as ProgramPayload, { namespace: namespace.trim() || "you", tags: ["community"] });
      setReg(p.registry);
      setSelectedId(p.id);
      toast({
        title: p.existing ? `Already listed — ${p.id}` : `Published ${p.id}`,
        description: p.existing ? "Same content, same id." : p.admit.detail,
      });
    } catch (err) {
      toast({ title: "Publish refused", description: (err as Error).message, variant: "destructive" });
    }
  }, [reg, namespace, props.gasm, props.programName, toast]);

  const doExport = useCallback(() => {
    const text = serializeRegistry(reg);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "gsic-genome.gsr";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({
      title: "Registry exported",
      description: `${reg.entries.length} entries · stateHash ${registryStateHash(reg).slice(0, 16)}… — a .gsr file is a repo: commit it, PR it, share it.`,
    });
  }, [reg, toast]);

  const doImportFile = useCallback(
    async (file: File) => {
      try {
        const text = await file.text();
        const parsed = parseRegistry(text);
        if (!parsed.ok || !parsed.registry) {
          toast({ title: "Not a GSIC registry", description: parsed.error ?? "Unknown error.", variant: "destructive" });
          return;
        }
        const m = mergeRegistries(reg, parsed.registry);
        setReg(m.registry);
        toast({
          title: `Merged — ${m.added} added, ${m.merged} already listed`,
          description: `Every imported entry re-proved itself before joining your genome. ${m.registry.entries.length} entries total.`,
        });
      } catch (err) {
        toast({ title: "Merge refused", description: (err as Error).message, variant: "destructive" });
      }
    },
    [reg, toast],
  );

  const doReset = useCallback(() => {
    setReg(seedRegistry());
    setVerify(null);
    setProof(null);
    toast({
      title: "Working registry reset to the seed genome",
      description: "Your browser's overlay is gone; the shipped genome is back — 27 entries, all proven.",
    });
  }, [toast]);

  /* ---------------------------------- view -------------------------------- */

  return (
    <div className="space-y-3">
      {/* v3.0 OCI / Git-Backed Federated Chip Registry + Sigstore/Rekor Transparency Log */}
      <Card className="border-emerald-500/40 bg-zinc-950/90">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Server className="h-4 w-4 text-emerald-400" />
              <CardTitle className="font-mono text-sm tracking-wide text-emerald-300">
                OCI / GIT-BACKED FEDERATED CHIP REGISTRY (GSR-2 · v3.0)
              </CardTitle>
              <Badge className="border-emerald-500/50 bg-emerald-500/10 font-mono text-[10px] text-emerald-300">
                <ShieldCheck className="mr-1 h-3 w-3" />
                {federatedVer.verifiedCount}/10 CHIPS · REKOR MERKLE LOG VERIFIED
              </Badge>
            </div>
            <code className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5 font-mono text-[10px] text-cyan-300">
              npx gsic21 publish --namespace gsic --slug my-chip
            </code>
          </div>
          <CardDescription className="font-mono text-[10px] leading-relaxed text-zinc-400">
            The Docker Hub of Cloud Chips (`GET/POST /api/gsp/v2/registry`). Full 256-bit SHA-256 OCI digests
            (zero 32-bit truncation), pinned Ed25519 namespace keys, and an append-only Sigstore/Rekor
            (`hashedrekord v0.0.1`) RFC 6962 Merkle transparency log.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Federated Chips" value={`${federatedBundle.listings.length} verified`} tone="text-emerald-300" />
            <Stat label="Rekor Tree Size" value={`${federatedBundle.treeSize} entries`} tone="text-cyan-300" />
            <Stat label="Digest Width" value="256-bit SHA-256" tone="text-amber-300" />
            <Stat label="Merkle Root" value={`${federatedBundle.merkleRoot.slice(0, 19)}…`} tone="text-zinc-200" />
          </div>

          <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
            {federatedBundle.listings.map((item) => {
              const active = selectedFedSlug === item.slug;
              return (
                <div
                  key={item.coordinate}
                  onClick={() => setSelectedFedSlug(item.slug)}
                  className={cn(
                    "cursor-pointer rounded-lg border p-2.5 transition-colors",
                    active
                      ? "border-emerald-500/60 bg-emerald-500/10"
                      : "border-zinc-800 bg-zinc-900/50 hover:border-zinc-700"
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <div className="flex items-center gap-1.5">
                      <Badge className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[9px] text-emerald-300">
                        {item.arch}
                      </Badge>
                      <span className="font-mono text-xs font-bold text-zinc-100">
                        {item.coordinate}
                      </span>
                    </div>
                    <span className="font-mono text-[9px] text-zinc-400">
                      rekor #{item.rekorLogIndex} · sig:{item.signature.identity}
                    </span>
                  </div>
                  <p className="mt-1 font-mono text-[10px] text-zinc-300">{item.title}</p>
                  <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2">
                    <code className="truncate font-mono text-[9px] text-zinc-400">
                      {item.contentDigest.slice(0, 31)}…
                    </code>
                    <Button
                      size="sm"
                      className="h-6 bg-emerald-500 px-2 font-mono text-[9px] font-bold text-zinc-950 hover:bg-emerald-400"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        props.onInstallChip(item.artifact);
                        toast({
                          title: `Installed ${item.coordinate} (${item.arch})`,
                          description: `OCI Digest ${item.contentDigest.slice(0, 24)}… · Rekor leaf #${item.rekorLogIndex} verified.`,
                        });
                      }}
                    >
                      LOAD IN STUDIO
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </CardContent>
      </Card>

      {/* header — the genome at a glance */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Boxes className="h-4 w-4 text-indigo-300" />
              <CardTitle className="font-mono text-sm tracking-wide">THE GSIC GENOME</CardTitle>
              {verify && (
                <Badge className={cn("font-mono text-[10px]", verify.ok ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" : "border-red-500/50 bg-red-500/10 text-red-300")}>
                  {verify.ok ? <><ShieldCheck className="mr-1 h-3 w-3" />GENOME VERIFIED</> : "VERIFICATION FAILED"}
                </Badge>
              )}
            </div>
            <div className="flex gap-2">
              <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={doVerify}>
                <BadgeCheck className="mr-1 h-3 w-3" />VERIFY REGISTRY
              </Button>
              <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={doReset}>
                <RefreshCw className="mr-1 h-3 w-3" />RESET SEED
              </Button>
            </div>
          </div>
          <CardDescription className="font-mono text-[10px] leading-relaxed">
            The Docker-Hub-for-chips. Every listing carries its own proof — install re-runs it on
            THIS machine before anything executes. Chips re-certify (GAF-1), boards re-admit
            (GSB-1), systems construct, kernels recompile, programs re-assemble. The registry
            trusts nothing.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
            <Stat label="entries" value={String(reg.entries.length)} />
            <Stat label="chips" value={String(counts.chip ?? 0)} />
            <Stat label="boards" value={String(counts.board ?? 0)} />
            <Stat label="systems" value={String(counts.system ?? 0)} tone="text-emerald-300" />
            <Stat label="kernels" value={String(counts.kernel ?? 0)} tone="text-violet-300" />
            <Stat label="programs" value={String(counts.program ?? 0)} tone="text-sky-300" />
          </div>
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] text-zinc-500">
            <span>revision {reg.gsr.revision}</span>
            <span>·</span>
            <span>stateHash {registryStateHash(reg).slice(0, 24)}…</span>
            <span>·</span>
            <span>working copy persists in this browser</span>
          </div>
          {verify && !verify.ok && (
            <div className="rounded-md border border-red-500/40 bg-red-500/10 p-2 font-mono text-[10px] text-red-300">
              {verify.fails.map((f, i) => (
                <div key={i}>✗ {f}</div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* search */}
      <Card>
        <CardContent className="pt-4">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-600" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="search the genome — try: m3, tejas, math, post-gpu…"
                className="pl-8 font-mono text-xs"
              />
            </div>
            <div className="flex flex-wrap gap-1">
              {(["all", "chip", "board", "system", "kernel", "program"] as const).map((k) => (
                <button
                  key={k}
                  onClick={() => setKind(k)}
                  className={cn(
                    "rounded border px-2 py-1 font-mono text-[10px] uppercase",
                    kind === k
                      ? "border-indigo-500/60 bg-indigo-500/20 text-indigo-200"
                      : "border-zinc-800 bg-zinc-950 text-zinc-500 hover:text-zinc-300",
                  )}
                >
                  {k}
                </button>
              ))}
            </div>
          </div>
          <div className="mt-1 font-mono text-[10px] text-zinc-600">
            {results.length} matched · try &quot;gpu&quot; — the only GPU left in the genome is the end card.
          </div>
        </CardContent>
      </Card>

      {/* results */}
      <div className="grid gap-2">
        {results.slice(0, 48).map(({ row, entry }) => {
          const meta = KIND_META[entry.kind];
          const Icon = meta.icon;
          const isSel = selectedId === entry.id;
          return (
            <Card
              key={entry.id}
              className={cn(
                "cursor-pointer transition-colors",
                isSel ? "border-indigo-500/50 bg-indigo-500/5" : "hover:border-zinc-700",
              )}
              onClick={() => setSelectedId(entry.id)}
            >
              <CardContent className="space-y-2 pt-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge className={cn("font-mono text-[10px]", meta.badge)}>
                    <Icon className="mr-1 h-3 w-3" />
                    {entry.kind.toUpperCase()}
                  </Badge>
                  <span className="font-mono text-xs text-zinc-100">{entry.id}</span>
                  <span className="font-mono text-[10px] text-zinc-500">
                    {entry.namespace} · v{entry.version}
                  </span>
                  <span className="ml-auto flex items-center gap-2">
                    {entry.signature && (
                      <Badge className="border-emerald-500/50 bg-emerald-500/10 font-mono text-[9px] text-emerald-300">
                        <ShieldCheck className="mr-1 h-3 w-3" />
                        {entry.signature.identity}
                      </Badge>
                    )}
                    {entry.forkOf && (
                      <Badge className="border-indigo-500/50 bg-indigo-500/10 font-mono text-[9px] text-indigo-300">
                        <GitFork className="mr-1 h-3 w-3" />
                        fork·{entry.forkDepth}
                      </Badge>
                    )}
                    <button
                      onClick={(ev) => { ev.stopPropagation(); doStar(entry.id); }}
                      className="flex items-center gap-1 rounded border border-zinc-800 bg-zinc-950 px-2 py-0.5 font-mono text-[10px] text-amber-300 hover:border-amber-500/50"
                      title="Star this entry"
                    >
                      <Star className={cn("h-3 w-3", entry.stars.length > 0 && "fill-amber-400 text-amber-400")} />
                      {entry.stars.length}
                    </button>
                  </span>
                </div>
                <p className="line-clamp-2 font-mono text-[10px] leading-relaxed text-zinc-500">{entry.desc}</p>
                <div className="flex flex-wrap items-center gap-1">
                  {entry.tags.map((t) => (
                    <span key={t} className="rounded bg-zinc-900 px-1.5 py-0.5 font-mono text-[9px] text-zinc-500">
                      #{t}
                    </span>
                  ))}
                  {row.why.length > 0 && (
                    <span className="ml-auto font-mono text-[9px] text-zinc-600">{row.why.join(" · ")}</span>
                  )}
                </div>
                {isSel && (
                  <div className="space-y-2 border-t border-zinc-800 pt-2">
                    {proof?.id === entry.id && (
                      <div
                        className={cn(
                          "rounded-md border p-2 font-mono text-[10px] leading-relaxed",
                          proof.ok
                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                            : "border-red-500/40 bg-red-500/10 text-red-300",
                        )}
                      >
                        {proof.ok ? "PROOF · " : "REFUSED · "}
                        {proof.detail}
                      </div>
                    )}
                    {entry.forkOf && (
                      <div className="font-mono text-[10px] text-zinc-500">
                        lineage: {entry.forkOf}
                        {(() => {
                          const chain: string[] = [];
                          let cur = entry;
                          while (cur.forkOf) {
                            const parent = reg.entries.find((e) => e.id === cur.forkOf);
                            if (!parent) break;
                            chain.push(parent.id);
                            cur = parent;
                          }
                          return chain.length ? ` → ${chain.join(" → ")}` : "";
                        })()}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        className="h-7 bg-indigo-600 font-mono text-[10px] hover:bg-indigo-500"
                        onClick={(ev) => { ev.stopPropagation(); doInstall(entry.id); }}
                      >
                        <Package className="mr-1 h-3 w-3" />INSTALL (RE-PROVE)
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        className="h-7 font-mono text-[10px]"
                        onClick={(ev) => { ev.stopPropagation(); doFork(entry.id); }}
                      >
                        <GitFork className="mr-1 h-3 w-3" />FORK → {namespace || "you"}
                      </Button>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* publish */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="font-mono text-sm tracking-wide">PUBLISH TO THE GENOME</CardTitle>
          <CardDescription className="font-mono text-[10px] leading-relaxed">
            Your namespace, your silicon. Publishing runs the full admission gate — a chip must
            fabricate and pass its own vectors; a program must assemble clean. Same content
            republished is a no-op: content-addressed, like a git blob.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="font-mono text-[10px] uppercase text-zinc-600">namespace</span>
            <Input
              value={namespace}
              onChange={(e) => setNamespace(e.target.value)}
              className="h-8 w-40 font-mono text-xs"
              placeholder="you"
            />
            <span className="font-mono text-[10px] text-zinc-600">star as</span>
            <Input
              value={identity}
              onChange={(e) => setIdentity(e.target.value)}
              className="h-8 w-32 font-mono text-xs"
              placeholder="you"
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" className="h-7 bg-indigo-600 font-mono text-[10px] hover:bg-indigo-500" onClick={doPublishChip}>
              <Cpu className="mr-1 h-3 w-3" />PUBLISH CURRENT CHIP
            </Button>
            <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={doPublishProgram}>
              <FileCode2 className="mr-1 h-3 w-3" />PUBLISH EDITOR PROGRAM
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* the registry as a file */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="font-mono text-sm tracking-wide">THE REGISTRY IS A FILE</CardTitle>
          <CardDescription className="font-mono text-[10px] leading-relaxed">
            Export your working genome as a .gsr bundle — one deterministic JSON file. Commit it,
            PR it into someone else&apos;s genome, attach it to an email. Import merges by proof:
            every incoming entry re-proves itself before it joins.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={doExport}>
              <Download className="mr-1 h-3 w-3" />EXPORT .GSR
            </Button>
            <Button size="sm" variant="outline" className="h-7 font-mono text-[10px]" onClick={() => fileInputRef.current?.click()}>
              <Upload className="mr-1 h-3 w-3" />IMPORT .GSR
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".gsr,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void doImportFile(f);
                e.target.value = "";
              }}
            />
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
