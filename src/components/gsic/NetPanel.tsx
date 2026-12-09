"use client";

/**
 * ============================================================================
 *  GSIC-21 · NET PANEL — Iteration 16 "NET"
 * ============================================================================
 *  The distributed fabric, in the Foundry. Three doors:
 *
 *    · THE DESIGNER  — eight topology families, exact metrics, routing
 *                      tables — and one click from paper to silicon
 *    · THE NETWORK   — GDN-1 source in, a live fabric out: nodes, links,
 *                      flights, edge agents, the fabric log
 *    · THE PROOF     — the NET Twin Proof (LOCAL == REPLAY), GSN-1 session
 *                      export and verification — the run, notarized
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ArrowLeftRight,
  CheckCircle2,
  Cpu,
  Download,
  GitBranch,
  Network as NetworkIcon,
  Play,
  Radio,
  RotateCcw,
  Scissors,
  ShieldCheck,
  SkipForward,
  Upload,
  Waypoints,
  XCircle,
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
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { toast } from "sonner";
import { CodeEditor } from "./CodeEditor";
import {
  analyzeTopology,
  buildRoutes,
  designTopology,
  emitNetSource,
  TOPOLOGY_KINDS,
  type TopologyKind,
} from "@/lib/gsic/topology";
import {
  compileNet,
  GdnError,
  netTwinProof,
  Network,
  parseNetSession,
  recordNetSession,
  serializeNetSession,
  verifyNetSession,
  type CheckedNet,
  type GdnNetworkSnapshot,
  type NetLogEntry,
  type NetTwinProof,
} from "@/lib/gsic/net";
import { builtinChipResolver } from "@/lib/gsic/cluster";
import { NET_TEMPLATES, NET_TEMPLATE_BLANK } from "@/lib/gsic/net-samples";
import { cn } from "@/lib/utils";

const SPEEDS = [
  { label: "1×", ticks: 1 },
  { label: "8×", ticks: 8 },
  { label: "64×", ticks: 64 },
];

/* ------------------------------------------------------------------ *
 *  SVG layout
 * ------------------------------------------------------------------ */

function circleLayout(count: number, w: number, h: number): { x: number; y: number }[] {
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) / 2 - 26;
  return Array.from({ length: count }, (_, i) => {
    const a = (i / count) * Math.PI * 2 - Math.PI / 2;
    return { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a) };
  });
}

function gridLayout(rows: number, cols: number, count: number, w: number, h: number): { x: number; y: number }[] {
  const padX = 34;
  const padY = 26;
  const dx = (w - 2 * padX) / Math.max(1, cols - 1);
  const dy = (h - 2 * padY) / Math.max(1, rows - 1);
  return Array.from({ length: count }, (_, i) => {
    const r = Math.floor(i / cols);
    const c = i % cols;
    return { x: padX + c * dx, y: padY + r * dy };
  });
}

function stateColor(state: string): string {
  if (state === "halted") return "#34d399";
  if (state === "fault") return "#f87171";
  if (state === "breakpoint") return "#fbbf24";
  return "#38bdf8"; // running
}

/* ------------------------------------------------------------------ *
 *  The panel
 * ------------------------------------------------------------------ */

interface DesignerState {
  kind: TopologyKind;
  nodes: number;
  cols: number;
  latency: number;
  bw: number;
}

export function NetPanel() {
  /* ---- designer ---- */
  const [design, setDesign] = useState<DesignerState>({
    kind: "ring",
    nodes: 6,
    cols: 3,
    latency: 1,
    bw: 2,
  });
  const plan = useMemo(() => {
    try {
      return designTopology(design.kind, {
        nodes: design.nodes,
        cols: design.cols,
        latency: design.latency,
        bw: design.bw,
      });
    } catch {
      return null;
    }
  }, [design]);
  const metrics = useMemo(() => (plan ? analyzeTopology(plan) : null), [plan]);
  const routesFromFirst = useMemo(() => {
    if (!plan) return null;
    return buildRoutes(plan.nodes.length, plan.links);
  }, [plan]);

  /* ---- source + compile ---- */
  const [templateId, setTemplateId] = useState(NET_TEMPLATES[0].id);
  const [source, setSource] = useState(NET_TEMPLATES[0].source);
  const [checked, setChecked] = useState<CheckedNet | null>(null);
  const [compileErrors, setCompileErrors] = useState<{ line: number; message: string }[]>([]);

  /* ---- runtime ---- */
  const nwRef = useRef<Network | null>(null);
  const [snap, setSnap] = useState<GdnNetworkSnapshot | null>(null);
  const [logView, setLogView] = useState<NetLogEntry[]>([]);
  const [running, setRunning] = useState(false);

  /* ---- proof + session ---- */
  const [proof, setProof] = useState<NetTwinProof | null>(null);
  const [sessionVerdict, setSessionVerdict] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  /* ---- world controls ---- */
  const [injectNode, setInjectNode] = useState("");
  const [injectWord, setInjectWord] = useState("170");

  const refresh = useCallback(() => {
    const nw = nwRef.current;
    if (!nw) return;
    setSnap(nw.snapshot());
    setLogView(nw.netLog.slice(-26).reverse());
  }, []);

  const doCompile = useCallback(
    (src: string, silent = false) => {
      const r = compileNet(src, builtinChipResolver);
      if (r.ok && r.net) {
        setChecked(r.net);
        setCompileErrors([]);
        nwRef.current = new Network({ net: r.net });
        setProof(null);
        setSessionVerdict(null);
        const gateways = r.net.agents.filter((a) => a.kind === "gateway");
        setInjectNode(gateways.length > 0 ? r.net.nodes[gateways[0].node].name : "");
        refresh();
        if (!silent) {
          toast.success(`Net ${r.net.name} is live — ${r.net.nodes.length} nodes, ${r.net.links.length} links`);
        }
      } else {
        setChecked(null);
        setSnap(null);
        setCompileErrors(r.errors);
      }
    },
    [refresh],
  );

  const initialNetCompiled = useRef(false);
  useEffect(() => {
    if (initialNetCompiled.current) return;
    initialNetCompiled.current = true;
    doCompile(NET_TEMPLATES[0].source, true);
  }, [doCompile]);

  const step = useCallback(
    (ticks: number) => {
      const nw = nwRef.current;
      if (!nw) return;
      nw.runTicks(ticks);
      refresh();
    },
    [refresh],
  );

  const resetNet = useCallback(() => {
    const nw = nwRef.current;
    if (!nw) return;
    nw.reset();
    setProof(null);
    refresh();
  }, [refresh]);

  const runProof = useCallback(() => {
    const nw = nwRef.current;
    if (!nw) return;
    setProof(netTwinProof(nw));
  }, []);

  const cutOrRestore = useCallback(
    (a: string, b: string, up: boolean) => {
      const nw = nwRef.current;
      if (!nw) return;
      try {
        if (up) nw.failLink(a, b);
        else nw.restoreLink(a, b);
        refresh();
      } catch (e) {
        toast.error(e instanceof Error ? e.message : "link operation failed");
      }
    },
    [refresh],
  );

  const doInject = useCallback(() => {
    const nw = nwRef.current;
    if (!nw || !injectNode) return;
    const words = injectWord
      .split(/[,\s]+/)
      .map((w) => parseInt(w, 10))
      .filter((n) => Number.isFinite(n));
    if (words.length === 0) {
      toast.error("Give the datagram at least one word (e.g. 170 or 1,2,3)");
      return;
    }
    try {
      nw.inject(injectNode, words);
      refresh();
      toast.success(`The world spoke ${words.length} word${words.length > 1 ? "s" : ""} into ${injectNode}`);
    } catch (e) {
      if (e instanceof GdnError) toast.error(e.message);
      else toast.error("inject failed");
    }
  }, [injectNode, injectWord, refresh]);

  const exportSession = useCallback(() => {
    const nw = nwRef.current;
    if (!nw) return;
    const art = recordNetSession(nw);
    const text = serializeNetSession(art);
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${art.net.name.replace(/[^A-Za-z0-9-]+/g, "_")}-session.gsn.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("GSN-1 session exported — the run, notarized");
  }, []);

  const importSession = useCallback(
    (file: File) => {
      void file.text().then((text) => {
        const parsed = parseNetSession(text);
        if (!parsed.ok || !parsed.artifact) {
          setSessionVerdict(`✗ ${parsed.error}`);
          return;
        }
        const v = verifyNetSession(parsed.artifact, builtinChipResolver);
        setSessionVerdict(
          v.ok
            ? `✓ VERIFIED — replay reproduces the embedded attestation (tick ${v.replay?.tick}, hash ${v.replay?.stateHash.slice(0, 12)}…)`
            : `✗ REJECTED — ${v.reason}`,
        );
      });
    },
    [],
  );

  const generateFromDesigner = useCallback(() => {
    if (!plan) return;
    const src = emitNetSource(plan, {
      name: `FABRIC-${design.kind.toUpperCase().replace("-", "")}-${design.nodes}`,
    });
    setSource(src);
    doCompile(src);
    toast.success(`Generated a ${design.kind} fabric of ${design.nodes} nodes — compiled and live`);
  }, [plan, design, doCompile]);

  /* ---------------------------------------------------------------- */

  const designerPos = useMemo(() => {
    if (!plan) return [];
    const W = 340;
    const H = 250;
    if ((design.kind === "mesh" || design.kind === "torus") && plan.rows && plan.cols) {
      return gridLayout(plan.rows, plan.cols, plan.nodes.length, W, H);
    }
    return circleLayout(plan.nodes.length, W, H);
  }, [plan, design.kind]);

  const livePos = useMemo(() => {
    if (!snap) return [];
    return circleLayout(snap.nodes.length, 340, 250);
  }, [snap]);

  const gatewayNodes = useMemo(() => {
    if (!checked) return [] as string[];
    return checked.agents.filter((a) => a.kind === "gateway").map((a) => checked.nodes[a.node].name);
  }, [checked]);

  return (
    <div className="space-y-4">
      {/* ================= THE DESIGNER ================= */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm">
            <Waypoints className="h-4 w-4 text-sky-300" />
            THE TOPOLOGY DESIGNER
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            Eight families · exact diameter, bisection and vertex-cut analysis · topology to silicon in one click
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={design.kind}
              onValueChange={(v) => {
                const kind = v as TopologyKind;
                setDesign((d) => ({
                  ...d,
                  kind,
                  nodes: kind === "fat-tree" ? Math.max(6, d.nodes) : d.nodes,
                  cols: kind === "mesh" || kind === "torus" ? d.cols : d.cols,
                }));
              }}
            >
              <SelectTrigger className="w-36 font-mono text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TOPOLOGY_KINDS.map((k) => (
                  <SelectItem key={k} value={k} className="font-mono text-xs">
                    {k}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <label className="flex items-center gap-1 font-mono text-[10px] text-zinc-400">
              NODES
              <Input
                type="number"
                min={2}
                max={16}
                value={design.nodes}
                onChange={(e) => setDesign((d) => ({ ...d, nodes: Math.max(2, Math.min(16, parseInt(e.target.value) || 2)) }))}
                className="h-8 w-16 font-mono text-xs"
              />
            </label>
            {(design.kind === "mesh" || design.kind === "torus") && (
              <label className="flex items-center gap-1 font-mono text-[10px] text-zinc-400">
                COLS
                <Input
                  type="number"
                  min={1}
                  max={design.nodes}
                  value={design.cols}
                  onChange={(e) => setDesign((d) => ({ ...d, cols: Math.max(1, Math.min(d.nodes, parseInt(e.target.value) || 3)) }))}
                  className="h-8 w-16 font-mono text-xs"
                />
              </label>
            )}
            <label className="flex items-center gap-1 font-mono text-[10px] text-zinc-400">
              LATENCY
              <Input
                type="number"
                min={1}
                max={8}
                value={design.latency}
                onChange={(e) => setDesign((d) => ({ ...d, latency: Math.max(1, Math.min(8, parseInt(e.target.value) || 1)) }))}
                className="h-8 w-16 font-mono text-xs"
              />
            </label>
            <label className="flex items-center gap-1 font-mono text-[10px] text-zinc-400">
              BW
              <Input
                type="number"
                min={1}
                max={8}
                value={design.bw}
                onChange={(e) => setDesign((d) => ({ ...d, bw: Math.max(1, Math.min(8, parseInt(e.target.value) || 2)) }))}
                className="h-8 w-16 font-mono text-xs"
              />
            </label>
            <Button size="sm" onClick={generateFromDesigner} className="font-mono text-xs" disabled={!plan}>
              <GitBranch className="mr-1 h-3.5 w-3.5" />
              GENERATE NET
            </Button>
          </div>

          {plan && metrics && (
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-md border border-border bg-zinc-950 p-2">
                <svg viewBox="0 0 340 250" className="w-full">
                  {plan.links.map((l, i) => (
                    <line
                      key={i}
                      x1={designerPos[l.a]?.x ?? 0}
                      y1={designerPos[l.a]?.y ?? 0}
                      x2={designerPos[l.b]?.x ?? 0}
                      y2={designerPos[l.b]?.y ?? 0}
                      stroke="#3f3f46"
                      strokeWidth={1.4}
                    />
                  ))}
                  {plan.nodes.map((n, i) => (
                    <g key={n}>
                      <circle cx={designerPos[i]?.x ?? 0} cy={designerPos[i]?.y ?? 0} r={13} fill="#0c4a6e" stroke="#38bdf8" strokeWidth={1.4} />
                      <text
                        x={designerPos[i]?.x ?? 0}
                        y={(designerPos[i]?.y ?? 0) + 3.5}
                        textAnchor="middle"
                        className="fill-sky-100"
                        style={{ fontSize: 9, fontFamily: "var(--font-mono)" }}
                      >
                        {n}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>
              <div className="space-y-2">
                <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                  {[
                    ["NODES", String(metrics.nodes)],
                    ["LINKS", String(metrics.links)],
                    ["DEGREE", `${metrics.degreeMin}–${metrics.degreeMax}`],
                    ["DIAMETER", String(metrics.diameter)],
                    ["AVG HOPS", String(metrics.avgHops)],
                    ["BISECTION", String(metrics.bisectionBw)],
                    ["VERTEX CUT", metrics.vertexCutExact ? String(metrics.vertexCut) : `${metrics.vertexCut}+`],
                    ["CONNECTED", metrics.connected ? "YES" : "NO"],
                    ["EXACT", metrics.bisectionApprox ? "APPROX" : "FULL"],
                  ].map(([k, v]) => (
                    <div key={k} className="rounded border border-border bg-zinc-950 px-2 py-1.5">
                      <div className="text-zinc-500">{k}</div>
                      <div className="text-sm text-sky-200">{v}</div>
                    </div>
                  ))}
                </div>
                {routesFromFirst && (
                  <div className="rounded border border-border bg-zinc-950 p-2">
                    <div className="mb-1 font-mono text-[9px] uppercase tracking-widest text-zinc-500">
                      ROUTING FROM N1 — next hop per destination
                    </div>
                    <div className="flex flex-wrap gap-1 font-mono text-[10px]">
                      {plan.nodes.slice(1).map((dst, di) => (
                        <span key={dst} className="rounded bg-zinc-900 px-1.5 py-0.5 text-zinc-300">
                          {dst}
                          <span className="text-zinc-500"> via </span>
                          <span className="text-emerald-300">{plan.nodes[routesFromFirst.next[0][di + 1]] ?? "—"}</span>
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* ================= THE NETWORK ================= */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm">
            <NetworkIcon className="h-4 w-4 text-sky-300" />
            THE NETWORK — GDN-1
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            Nodes, links, routes and agents as one text file — compile it and the fabric is live
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Select
              value={templateId}
              onValueChange={(v) => {
                setTemplateId(v);
                const t = NET_TEMPLATES.find((x) => x.id === v);
                if (t) {
                  setSource(t.source);
                  doCompile(t.source);
                } else if (v === "blank") {
                  setSource(NET_TEMPLATE_BLANK);
                  doCompile(NET_TEMPLATE_BLANK);
                }
              }}
            >
              <SelectTrigger className="w-64 font-mono text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {NET_TEMPLATES.map((t) => (
                  <SelectItem key={t.id} value={t.id} className="font-mono text-xs">
                    {t.name} — {t.title}
                  </SelectItem>
                ))}
                <SelectItem value="blank" className="font-mono text-xs">
                  BLANK — your network
                </SelectItem>
              </SelectContent>
            </Select>
            <Button size="sm" onClick={() => doCompile(source)} className="font-mono text-xs">
              <Play className="mr-1 h-3.5 w-3.5" />
              COMPILE
            </Button>
            {checked && (
              <Badge variant="outline" className="font-mono text-[10px] text-emerald-300">
                {checked.name} · {checked.nodes.length} nodes · {checked.links.length} links · window @{checked.windowBase}
              </Badge>
            )}
          </div>

          <CodeEditor value={source} onChange={setSource} errors={compileErrors} />

          {compileErrors.length > 0 && (
            <div className="space-y-1 rounded-md border border-red-500/40 bg-red-500/10 p-2 font-mono text-[11px] text-red-300">
              {compileErrors.slice(0, 6).map((e, i) => (
                <div key={i}>
                  line {e.line} — {e.message}
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* ================= LIVE FABRIC ================= */}
      {snap && checked && (
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-mono text-sm">
              <Activity className="h-4 w-4 text-emerald-300" />
              LIVE FABRIC
              <Badge variant="outline" className="ml-2 font-mono text-[10px]">
                tick {snap.tick}
              </Badge>
              <Badge variant="outline" className="font-mono text-[10px] text-amber-200">
                {snap.stateHash.slice(0, 10)}
              </Badge>
              {snap.flights > 0 && (
                <Badge variant="outline" className="font-mono text-[10px] text-sky-300">
                  {snap.flights} in flight
                </Badge>
              )}
            </CardTitle>
            <CardDescription className="font-mono text-[11px]">
              ARRIVE → AGENTS → EXECUTE → ROUTE → DRAIN — one tick, five phases, zero surprises
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              {SPEEDS.map((s) => (
                <Button key={s.label} size="sm" variant="outline" className="font-mono text-xs" onClick={() => step(s.ticks)} disabled={running}>
                  <SkipForward className="mr-1 h-3.5 w-3.5" />
                  RUN {s.label}
                </Button>
              ))}
              <Button size="sm" variant="outline" className="font-mono text-xs" onClick={resetNet}>
                <RotateCcw className="mr-1 h-3.5 w-3.5" />
                RESET
              </Button>
              <Separator orientation="vertical" className="h-6" />
              <span className="font-mono text-[10px] text-zinc-500">
                sent {snap.totals.sent} · delivered {snap.totals.delivered}
                {snap.totals.postDrops > 0 && ` · post-drops ${snap.totals.postDrops}`}
                {Object.entries(snap.totals.drops).some(([, v]) => v > 0) &&
                  ` · drops ${Object.entries(snap.totals.drops)
                    .filter(([, v]) => v > 0)
                    .map(([k, v]) => `${k}:${v}`)
                    .join(" ")}`}
              </span>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {/* the fabric graph */}
              <div className="rounded-md border border-border bg-zinc-950 p-2">
                <svg viewBox="0 0 340 250" className="w-full">
                  {snap.links.map((l, i) => {
                    const ai = snap.nodes.findIndex((n) => n.name === l.a);
                    const bi = snap.nodes.findIndex((n) => n.name === l.b);
                    return (
                      <g key={l.label}>
                        <line
                          x1={livePos[ai]?.x ?? 0}
                          y1={livePos[ai]?.y ?? 0}
                          x2={livePos[bi]?.x ?? 0}
                          y2={livePos[bi]?.y ?? 0}
                          stroke={l.up ? "#059669" : "#7f1d1d"}
                          strokeWidth={l.up ? 1.6 : 1.2}
                          strokeDasharray={l.up ? undefined : "4 3"}
                        />
                        {l.inFlight > 0 && (
                          <g>
                            <circle
                              cx={((livePos[ai]?.x ?? 0) + (livePos[bi]?.x ?? 0)) / 2}
                              cy={((livePos[ai]?.y ?? 0) + (livePos[bi]?.y ?? 0)) / 2}
                              r={9}
                              fill="#082f49"
                              stroke="#38bdf8"
                            />
                            <text
                              x={((livePos[ai]?.x ?? 0) + (livePos[bi]?.x ?? 0)) / 2}
                              y={((livePos[ai]?.y ?? 0) + (livePos[bi]?.y ?? 0)) / 2 + 3}
                              textAnchor="middle"
                              className="fill-sky-200"
                              style={{ fontSize: 9, fontFamily: "var(--font-mono)" }}
                            >
                              {l.inFlight}
                            </text>
                          </g>
                        )}
                      </g>
                    );
                  })}
                  {snap.nodes.map((n, i) => (
                    <g key={n.name}>
                      <circle
                        cx={livePos[i]?.x ?? 0}
                        cy={livePos[i]?.y ?? 0}
                        r={15}
                        fill={n.state === "fault" ? "#450a0a" : "#0c4a6e"}
                        stroke={stateColor(n.state)}
                        strokeWidth={1.6}
                      />
                      <text
                        x={livePos[i]?.x ?? 0}
                        y={(livePos[i]?.y ?? 0) + 3.5}
                        textAnchor="middle"
                        className="fill-sky-100"
                        style={{ fontSize: 8.5, fontFamily: "var(--font-mono)" }}
                      >
                        {n.name.slice(0, 5)}
                      </text>
                    </g>
                  ))}
                </svg>
              </div>

              {/* links table */}
              <div className="space-y-1.5">
                <div className="font-mono text-[9px] uppercase tracking-widest text-zinc-500">
                  LINKS — cut one and watch the drops land
                </div>
                <div className="max-h-56 space-y-1 overflow-auto pr-1">
                  {snap.links.map((l) => (
                    <div
                      key={l.label}
                      className="flex items-center justify-between gap-2 rounded border border-border bg-zinc-950 px-2 py-1 font-mono text-[10px]"
                    >
                      <span className={l.up ? "text-zinc-300" : "text-red-300"}>
                        {l.label} <span className="text-zinc-500">L{l.latency}·BW{l.bw}</span>
                      </span>
                      <span className="text-zinc-500">
                        <span className="text-emerald-300">{l.delivered}</span> dl ·{" "}
                        <span className="text-sky-300">{l.inFlight}</span> fly
                        {l.cutDrops > 0 && <span className="text-red-300"> · {l.cutDrops} cut</span>}
                      </span>
                      <Button
                        size="sm"
                        variant={l.up ? "destructive" : "outline"}
                        className="h-6 px-2 font-mono text-[9px]"
                        onClick={() => cutOrRestore(l.a, l.b, l.up)}
                      >
                        {l.up ? <Scissors className="mr-0.5 h-3 w-3" /> : <ArrowLeftRight className="mr-0.5 h-3 w-3" />}
                        {l.up ? "CUT" : "RESTORE"}
                      </Button>
                    </div>
                  ))}
                </div>
                {checked.agents.length > 0 && (
                  <>
                    <div className="pt-1 font-mono text-[9px] uppercase tracking-widest text-zinc-500">
                      EDGE AGENTS
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {snap.agents.map((a) => (
                        <span
                          key={a.name}
                          className={cn(
                            "rounded px-1.5 py-0.5 font-mono text-[10px]",
                            a.kind === "sensor" && "bg-amber-500/15 text-amber-300",
                            a.kind === "monitor" && "bg-lime-500/15 text-lime-300",
                            a.kind === "gateway" && "bg-cyan-500/15 text-cyan-300",
                          )}
                        >
                          {a.kind === "sensor" ? "📡" : a.kind === "monitor" ? "👁" : "🌍"} {a.name}@{a.node}
                          <span className="opacity-60"> ×{a.emissions}</span>
                        </span>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            {/* node cards */}
            <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-4">
              {snap.nodes.map((n) => (
                <div key={n.name} className="rounded border border-border bg-zinc-950 p-2 font-mono text-[10px]">
                  <div className="flex items-center justify-between">
                    <span className="text-sky-200">{n.name}</span>
                    <span style={{ color: stateColor(n.state) }}>{n.state}</span>
                  </div>
                  <div className="text-zinc-500">
                    {n.chip} · rate {n.rate} · cyc {n.cycle} · ereg {n.ereg}
                  </div>
                  <div className="text-zinc-500">
                    rx <span className="text-emerald-300">{n.gdn.inboxPending}</span> · q{" "}
                    <span className="text-amber-300">{n.gdn.outboxPending}</span> · tx {n.gdn.txCount} · rx'd {n.gdn.rxCount}
                    {(n.gdn.postDrops > 0 || n.gdn.overflow > 0) && (
                      <span className="text-red-300">
                        {" "}
                        · drops {n.gdn.postDrops + n.gdn.overflow}
                      </span>
                    )}
                  </div>
                  {n.fault && <div className="text-red-300">FAULT {n.fault}</div>}
                </div>
              ))}
            </div>

            {/* world controls + fabric log */}
            <div className="grid gap-3 md:grid-cols-2">
              <div className="space-y-2 rounded-md border border-border bg-zinc-950 p-2">
                <div className="flex items-center gap-1 font-mono text-[9px] uppercase tracking-widest text-zinc-500">
                  <Radio className="h-3 w-3" /> SPEAK INTO THE FABRIC
                </div>
                {gatewayNodes.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Select value={injectNode} onValueChange={setInjectNode}>
                      <SelectTrigger className="h-8 w-28 font-mono text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {gatewayNodes.map((g) => (
                          <SelectItem key={g} value={g} className="font-mono text-xs">
                            {g}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    <Input
                      value={injectWord}
                      onChange={(e) => setInjectWord(e.target.value)}
                      className="h-8 w-28 font-mono text-xs"
                      placeholder="170 or 1,2,3"
                    />
                    <Button size="sm" className="h-8 font-mono text-xs" onClick={doInject}>
                      INJECT
                    </Button>
                  </div>
                ) : (
                  <div className="font-mono text-[10px] text-zinc-500">
                    This net has no gateway agent — add{" "}
                    <span className="text-cyan-300">agent WORLD {"{ kind gateway attach N1 }"}</span> and the world
                    gets a door.
                  </div>
                )}
                <div className="font-mono text-[10px] text-zinc-500">
                  Every world input — pins, injects, cuts, restores — is journaled. That journal is the twin proof.
                </div>
              </div>
              <div className="rounded-md border border-border bg-zinc-950 p-2">
                <div className="mb-1 font-mono text-[9px] uppercase tracking-widest text-zinc-500">
                  FABRIC LOG — deliveries, monitors, drops
                </div>
                <div className="max-h-28 space-y-0.5 overflow-auto font-mono text-[10px]">
                  {logView.length === 0 && <div className="text-zinc-600">quiet wire…</div>}
                  {logView.map((e, i) => (
                    <div key={i} className="flex gap-2">
                      <span className="text-zinc-600">t{e.tick}</span>
                      {e.kind === "deliver" && (
                        <span className="text-cyan-300">
                          {snap.nodes[e.node]?.name} ← {e.src === -1 ? "WORLD" : snap.nodes[e.src]?.name} [{e.words.join(",")}]
                        </span>
                      )}
                      {e.kind === "monitor" && (
                        <span className="text-lime-300">
                          {snap.nodes[e.node]?.name} OUT{e.pin}: {e.from}→{e.to}
                        </span>
                      )}
                      {e.kind === "drop" && (
                        <span className="text-red-300">
                          DROP({e.reason}) {snap.nodes[e.src]?.name ?? "?"}→{snap.nodes[e.dst]?.name ?? "?"} at {snap.nodes[e.node]?.name}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ================= THE PROOF ================= */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm">
            <ShieldCheck className="h-4 w-4 text-amber-300" />
            THE NET TWIN PROOF
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            Re-execute the journal on a fresh fabric — LOCAL == REPLAY, or the network tells you why
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" onClick={runProof} className="font-mono text-xs" disabled={!nwRef.current}>
              <ShieldCheck className="mr-1 h-3.5 w-3.5" />
              RUN PROOF
            </Button>
            <Button size="sm" variant="outline" onClick={exportSession} className="font-mono text-xs" disabled={!nwRef.current}>
              <Download className="mr-1 h-3.5 w-3.5" />
              EXPORT .GSN
            </Button>
            <Button size="sm" variant="outline" onClick={() => fileRef.current?.click()} className="font-mono text-xs">
              <Upload className="mr-1 h-3.5 w-3.5" />
              IMPORT + VERIFY
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,.gsn,.gsn.json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) importSession(f);
                e.target.value = "";
              }}
            />
          </div>

          {proof && (
            <div
              className={cn(
                "rounded-md border p-2 font-mono text-[11px]",
                proof.match
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-red-500/40 bg-red-500/10 text-red-300",
              )}
            >
              <div className="flex items-center gap-2">
                {proof.match ? <CheckCircle2 className="h-4 w-4" /> : <XCircle className="h-4 w-4" />}
                {proof.match ? "TWIN PROOF HOLDS" : "TWIN PROOF FAILED"} · {proof.eventsReplayed} journal events replayed
              </div>
              <div className="mt-1 grid gap-0.5 text-[10px] opacity-80">
                <div>live   · tick {proof.live.tick} · world {proof.live.worldHash.slice(0, 16)}… · state {proof.live.stateHash.slice(0, 16)}…</div>
                <div>replay · tick {proof.replay.tick} · world {proof.replay.worldHash.slice(0, 16)}… · state {proof.replay.stateHash.slice(0, 16)}…</div>
              </div>
            </div>
          )}

          {sessionVerdict && (
            <div
              className={cn(
                "rounded-md border p-2 font-mono text-[11px]",
                sessionVerdict.startsWith("✓")
                  ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                  : "border-red-500/40 bg-red-500/10 text-red-300",
              )}
            >
              {sessionVerdict}
            </div>
          )}

          <div className="font-mono text-[10px] text-zinc-500">
            <Cpu className="mr-1 inline h-3 w-3" />
            GDN-1 v1.0 · GSN-1 sessions · the ISA stays frozen — the network is a memory overlay, never an opcode
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
