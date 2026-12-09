"use client";

/**
 * ============================================================================
 *  GSIC-21 · THE BACKPLANE — the Board Composer (Iteration 7 "CLUSTER")
 * ============================================================================
 *  Mount chips in sockets. Wire their pins. Open the GICP mailbox.
 *  Watch the board live — then prove it: LOCAL == REPLAY at cluster scale.
 *
 *  The GNet source is the truth: the composer edits text, the diagram,
 *  the socket cards and the net table all render the compiled board.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Boxes,
  CheckCircle2,
  CircuitBoard,
  Cpu,
  Download,
  GitFork,
  Hammer,
  Mail,
  Pause,
  Play,
  Radio,
  RotateCcw,
  ShieldCheck,
  SkipForward,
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
import { useToast } from "@/hooks/use-toast";
import { CodeEditor } from "./CodeEditor";
import { compileGnet, type CheckedBoard, type ChipResolver } from "@/lib/gsic/gnet";
import {
  Backplane,
  buildBoardArtifact,
  builtinChipResolver,
  certifyBoardArtifact,
  clusterTwinProof,
  parseBoardArtifact,
  recordSession,
  serializeBoardArtifact,
  type ClusterSnapshot,
  type ClusterTwinProof,
  type GsbArtifact,
} from "@/lib/gsic/cluster";
import { BOARD_TEMPLATES, BOARD_TEMPLATE_BLANK } from "@/lib/gsic/boards";
import type { ChipDefinition } from "@/lib/gsic/isa-spec";
import { cn } from "@/lib/utils";

const SPEEDS = [
  { label: "1×", ticks: 1 },
  { label: "8×", ticks: 8 },
  { label: "64×", ticks: 64 },
  { label: "512×", ticks: 512 },
];

function bytesToText(bytes: number[]): string {
  let out = "";
  for (const b of bytes) {
    if (b === 10) out += "\n";
    else if (b === 13) out += "";
    else if (b >= 32 && b < 127) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, "0")}`;
  }
  return out;
}

const STATE_STYLE: Record<string, string> = {
  running: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
  halted: "border-zinc-600 bg-zinc-800 text-zinc-300",
  fault: "border-red-500/50 bg-red-500/10 text-red-300",
  breakpoint: "border-amber-500/50 bg-amber-500/10 text-amber-300",
  idle: "border-zinc-700 bg-zinc-900 text-zinc-500",
};

interface ClusterPanelProps {
  /** The chip fabricated in this session (if any) — mountable as chip "MY CHIP". */
  myChip?: ChipDefinition | null;
  /** Iteration 12: a board installed from the REGISTRY lands here (the
   * Foundry remounts this panel on handoff — pure initial state; the mount
   * effect compiles and mounts it automatically). */
  inject?: { text: string } | null;
}

export function ClusterPanel({ myChip, inject }: ClusterPanelProps) {
  const { toast } = useToast();

  /* ------------------------------ composer state ------------------------- */

  const [templateId, setTemplateId] = useState("");
  const [gnetSource, setGnetSource] = useState(inject?.text ?? BOARD_TEMPLATES[0].source);
  const [board, setBoard] = useState<CheckedBoard | null>(null);
  const [compileErrors, setCompileErrors] = useState<{ line: number; message: string }[]>([]);
  const [compileWarnings, setCompileWarnings] = useState<{ line: number; message: string }[]>([]);
  const [artifact, setArtifact] = useState<GsbArtifact | null>(null);
  const [importedCert, setImportedCert] = useState<{ id: string; integrityOk: boolean; compiles: boolean } | null>(null);

  /* ------------------------------ runtime state -------------------------- */

  const bpRef = useRef<Backplane | null>(null);
  const [snap, setSnap] = useState<ClusterSnapshot | null>(null);
  const [uartLog, setUartLog] = useState("");
  const [running, setRunning] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [proof, setProof] = useState<ClusterTwinProof | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  /* ------------------------------ world feed ----------------------------- */

  const [feedSock, setFeedSock] = useState("");
  const [feedText, setFeedText] = useState("");

  /** The chip resolver: built-ins (+ MY CHIP when the session fabricated one). */
  const resolver = useCallback<ChipResolver>(
    (ref) => {
      if (myChip && (ref === "MY CHIP" || ref === "MYCHIP" || ref === myChip.name)) return myChip;
      return builtinChipResolver(ref);
    },
    [myChip]
  );

  /* ------------------------------ actions -------------------------------- */

  const compileBoard = useCallback(
    (src: string, quiet = false): CheckedBoard | null => {
      const r = compileGnet(src, resolver);
      setCompileErrors(r.errors);
      setCompileWarnings(r.warnings);
      if (!r.ok || !r.board) {
        setBoard(null);
        if (!quiet) {
          toast({
            title: "Board does not compile",
            description: r.errors[0] ? `Line ${r.errors[0].line}: ${r.errors[0].message}` : "Unknown error.",
            variant: "destructive",
          });
        }
        return null;
      }
      setBoard(r.board);
      return r.board;
    },
    [resolver, toast]
  );

  /** Mount a compiled board: fresh backplane, clear logs. */
  const mountBoard = useCallback((b: CheckedBoard, src: string) => {
    const bp = new Backplane({ board: b, resolver });
    bpRef.current = bp;
    setSnap(bp.snapshot());
    setUartLog("");
    setProof(null);
    setRunning(false);
    setArtifact(buildBoardArtifact(b, { source: src }));
    setImportedCert(null);
    const first = b.sockets[0]?.name ?? "";
    setFeedSock(first);
  }, [resolver]);

  const doCompileAndMount = useCallback(() => {
    const b = compileBoard(gnetSource);
    if (b) {
      mountBoard(b, gnetSource);
      toast({
        title: `Board ${b.name} mounted`,
        description: `${b.sockets.length} sockets · ${b.wires.length} wires · ${b.buses.length} buses · ${b.mailbox.present ? `GICP mailbox @ ${b.mailbox.base}` : "no mailbox"} — TICK it.`,
      });
    }
  }, [compileBoard, gnetSource, mountBoard, toast]);

  /* Iteration 12 inject is consumed as initial state above (remount pattern). */

  const selectTemplate = useCallback((id: string) => {
    const t = BOARD_TEMPLATES.find((x) => x.id === id);
    const src = t ? t.source : BOARD_TEMPLATE_BLANK;
    setTemplateId(id);
    setGnetSource(src);
    const r = compileGnet(src, resolver);
    setCompileErrors(r.errors);
    setCompileWarnings(r.warnings);
    if (r.ok && r.board) mountBoard(r.board, src);
    else {
      bpRef.current = null;
      setSnap(null);
      setBoard(null);
    }
  }, [resolver, mountBoard]);

  const refresh = useCallback(() => {
    const bp = bpRef.current;
    if (!bp) return;
    setSnap(bp.snapshot());
    for (let i = 0; i < bp.machines.length; i++) {
      const bytes = bp.drainSocketTx(i);
      if (bytes.length) {
        setUartLog((p) => p + `[${bp.board.sockets[i].name}] ${bytesToText(bytes)}\n`);
      }
    }
  }, []);

  const doTick = useCallback(() => {
    const bp = bpRef.current;
    if (!bp) return;
    setRunning(false);
    bp.tick();
    refresh();
  }, [refresh]);

  const doRun = useCallback(() => {
    if (!bpRef.current) return;
    setRunning(true);
  }, []);

  const doPause = useCallback(() => setRunning(false), []);

  const doReset = useCallback(() => {
    const bp = bpRef.current;
    if (!bp) return;
    setRunning(false);
    bp.reset();
    refresh();
  }, [refresh]);

  const doProve = useCallback(() => {
    const bp = bpRef.current;
    if (!bp) return;
    const p = clusterTwinProof(bp);
    setProof(p);
    // keep the artifact's session record fresh with the proven run
    if (board) setArtifact(buildBoardArtifact(board, { source: gnetSource, session: recordSession(bp) }));
    toast({
      title: p.match ? "THE CLUSTER TWIN PROOF HOLDS" : "REPLAY MISMATCH — determinism violation",
      description: p.match
        ? `${p.eventsReplayed} journal events re-executed on a fresh backplane — identical world, state and tick.`
        : "The journal and the machine disagree. This is the alarm GICP exists to raise.",
      variant: p.match ? "default" : "destructive",
    });
  }, [board, gnetSource, toast]);

  const toggleEdgePin = useCallback(
    (sock: string, pin: number) => {
      const bp = bpRef.current;
      if (!bp) return;
      const s = snap?.sockets.find((x) => x.name === sock);
      if (!s) return;
      const cur = ((s.pinsIn >>> pin) & 1) === 1;
      try {
        bp.setEdgePin(sock, pin, cur ? 0 : 1);
        refresh();
      } catch (e) {
        toast({
          title: "The world cannot fight a wire",
          description: e instanceof Error ? e.message : String(e),
          variant: "destructive",
        });
      }
    },
    [snap, refresh, toast]
  );

  const doFeedRx = useCallback(() => {
    const bp = bpRef.current;
    if (!bp || !feedSock || !feedText) return;
    bp.feedRx(feedSock, feedText + "\n");
    setFeedText("");
    refresh();
  }, [feedSock, feedText, refresh]);

  /* ------------------------------ run loop ------------------------------- */

  useEffect(() => {
    if (!running) return;
    const ticks = SPEEDS[speedIdx].ticks;
    const t = setInterval(() => {
      const bp = bpRef.current;
      if (!bp) {
        setRunning(false);
        return;
      }
      bp.runTicks(ticks);
      refresh();
      if (bp.haltedAll) setRunning(false);
    }, 60);
    return () => clearInterval(t);
  }, [running, speedIdx, refresh]);

  /* ------------------------------ artifact I/O --------------------------- */

  const doExport = useCallback(() => {
    const bp = bpRef.current;
    const art = artifact
      ? bp
        ? buildBoardArtifact(board!, { source: gnetSource, session: recordSession(bp) })
        : artifact
      : null;
    if (!art) {
      toast({
        title: "Nothing to export yet",
        description: "Compile a board first.",
        variant: "destructive",
      });
      return;
    }
    const text = serializeBoardArtifact(art);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${art.board.name}_${art.integrity.payloadHash.slice(0, 8)}.gsb`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({
      title: `Exported ${art.integrity.artifactId}`,
      description: art.session
        ? "A .gsb board artifact with its session record — the board and the run, one file."
        : "A .gsb board artifact — publish it anywhere: a repo, a gist, an email attachment.",
    });
  }, [artifact, board, gnetSource, toast]);

  const doImportFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = parseBoardArtifact(text);
      if (!parsed.ok || !parsed.artifact) {
        toast({ title: "Not a GSIC board", description: parsed.error ?? "Unknown error.", variant: "destructive" });
        return;
      }
      const art = parsed.artifact;
      const cert = certifyBoardArtifact(art);
      if (!cert.integrityOk) {
        toast({
          title: "INTEGRITY FAILED — board rejected",
          description: `Embedded hash ${art.integrity.payloadHash.slice(0, 12)}… but the content hashes to ${cert.recomputedHash.slice(0, 12)}…`,
          variant: "destructive",
        });
        return;
      }
      if (cert.rejected.length > 0) {
        toast({
          title: "Embedded chip artifact rejected",
          description: cert.rejected[0].reason,
          variant: "destructive",
        });
        return;
      }
      if (!cert.compiles || !cert.checked || !cert.resolver) {
        toast({
          title: "Board source does not compile on this runtime",
          description: cert.compileErrors[0] ? `Line ${cert.compileErrors[0].line}: ${cert.compileErrors[0].message}` : "Unknown error.",
          variant: "destructive",
        });
        return;
      }
      setGnetSource(art.source);
      setCompileErrors([]);
      setCompileWarnings([]);
      setBoard(cert.checked);
      mountBoard(cert.checked, art.source);
      setImportedCert({ id: cert.artifactId, integrityOk: true, compiles: true });
      setArtifact(art);
      toast({
        title: `Board ${cert.artifactId} CERTIFIED`,
        description: `Integrity verified · source re-compiled · ${art.session ? "session record attached — PROVE to re-live the run" : "no session record"}. Source loaded into the composer.`,
      });
    },
    [mountBoard, toast]
  );

  /* ------------------------------ wire builder --------------------------- */

  const driverOptions = useMemo(() => {
    if (!board) return [];
    const out: { value: string; label: string }[] = [];
    for (const s of board.sockets) {
      for (let p = 0; p < s.chip.pinsOutCount; p++) {
        out.push({ value: `${s.name}.OUT${p}`, label: `${s.name}.OUT${p} · ${s.chip.name}` });
      }
    }
    return out;
  }, [board]);

  const receiverOptions = useMemo(() => {
    if (!board) return [];
    const out: { value: string; label: string }[] = [];
    for (const s of board.sockets) {
      for (let p = 0; p < s.chip.pinsInCount; p++) {
        if (board.ownedInputs.has(`${s.name}:${p}`)) continue;
        out.push({ value: `${s.name}.IN${p}`, label: `${s.name}.IN${p} · ${s.chip.name}` });
      }
    }
    return out;
  }, [board]);

  const [wireFrom, setWireFrom] = useState("");
  const [wireTo, setWireTo] = useState("");

  const doAddWire = useCallback(() => {
    if (!wireFrom || !wireTo) return;
    const line = `    wire { ${wireFrom} -> ${wireTo} }`;
    const next = gnetSource.endsWith("\n") ? gnetSource + line + "\n" : gnetSource + "\n" + line + "\n";
    setGnetSource(next);
    const b = compileBoard(next);
    if (b) mountBoard(b, next);
    setWireFrom("");
    setWireTo("");
    toast({
      title: `Wire added: ${wireFrom} → ${wireTo}`,
      description: "The GNet source is the truth — edit it directly for anything fancier.",
    });
  }, [wireFrom, wireTo, gnetSource, compileBoard, mountBoard, toast]);

  /* ------------------------------ mount on first load -------------------- */

  // Mount the first template once, on first render only. Re-running this on
  // resolver changes (e.g. when MY CHIP appears) would remount the board
  // mid-session — the user re-compiles deliberately instead.
  const selectTemplateRef = useRef(selectTemplate);
  selectTemplateRef.current = selectTemplate;
  const compileBoardRef = useRef(compileBoard);
  compileBoardRef.current = compileBoard;
  const mountBoardRef = useRef(mountBoard);
  mountBoardRef.current = mountBoard;
  const injectTextRef = useRef(inject?.text ?? null);
  useEffect(() => {
    if (injectTextRef.current) {
      setGnetSource(injectTextRef.current);
      const b = compileBoardRef.current(injectTextRef.current);
      if (b) mountBoardRef.current(b, injectTextRef.current);
    } else {
      selectTemplateRef.current(BOARD_TEMPLATES[0].id);
    }
  }, []);

  /* ------------------------------ derived -------------------------------- */

  const template = BOARD_TEMPLATES.find((t) => t.id === templateId);
  const activeBoard = snap;

  /* socket positions on the topology circle */
  const layout = useMemo(() => {
    if (!activeBoard) return { sockets: [] as { name: string; x: number; y: number }[], w: 440, h: 300 };
    const n = Math.max(activeBoard.sockets.length, 1);
    const cx = 220;
    const cy = 150;
    const r = n <= 2 ? 70 : 104;
    return {
      sockets: activeBoard.sockets.map((s, i) => {
        const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
        return { name: s.name, x: cx + r * Math.cos(ang), y: cy + r * Math.sin(ang) };
      }),
      w: 440,
      h: 300,
    };
  }, [activeBoard]);

  const posOf = (name: string) => layout.sockets.find((s) => s.name === name);

  /* ------------------------------ render --------------------------------- */

  return (
    <div className="space-y-3">
      {/* ---- template picker + controls ---- */}
      <div className="flex flex-wrap items-center gap-2">
        <Select value={templateId} onValueChange={selectTemplate}>
          <SelectTrigger
            className="w-full gap-1.5 border-amber-500/30 font-mono text-xs sm:w-60 [&>span]:min-w-0 [&>span]:truncate"
            aria-label="Board template"
          >
            <CircuitBoard className="h-3.5 w-3.5 text-amber-400" aria-hidden />
            <SelectValue placeholder="Board" />
          </SelectTrigger>
          <SelectContent>
            {BOARD_TEMPLATES.map((t) => (
              <SelectItem key={t.id} value={t.id} className="font-mono text-xs">
                <span className="text-amber-300">{t.title}</span>
              </SelectItem>
            ))}
            <SelectItem value="blank" className="font-mono text-xs">
              <span className="text-zinc-400">✎ BLANK — my first board</span>
            </SelectItem>
          </SelectContent>
        </Select>

        <Button
          onClick={doCompileAndMount}
          size="sm"
          className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
        >
          <Hammer className="h-4 w-4" aria-hidden />
          Compile Board
        </Button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button
            onClick={doTick}
            variant="outline"
            size="sm"
            disabled={!activeBoard}
            className="gap-1.5 border-border font-mono text-xs"
          >
            <SkipForward className="h-4 w-4" aria-hidden />
            Tick
          </Button>
          {running ? (
            <Button
              onClick={doPause}
              size="sm"
              className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
            >
              <Pause className="h-4 w-4" aria-hidden />
              Pause
            </Button>
          ) : (
            <Button
              onClick={doRun}
              size="sm"
              disabled={!activeBoard}
              className="gap-1.5 bg-emerald-500 font-mono text-xs text-zinc-950 hover:bg-emerald-400"
            >
              <Play className="h-4 w-4" aria-hidden />
              Run
            </Button>
          )}
          <Button
            onClick={doReset}
            variant="outline"
            size="sm"
            disabled={!activeBoard}
            className="gap-1.5 border-border font-mono text-xs"
          >
            <RotateCcw className="h-4 w-4" aria-hidden />
            Reset
          </Button>
          <Select value={String(speedIdx)} onValueChange={(v) => setSpeedIdx(Number(v))}>
            <SelectTrigger className="w-20 font-mono text-xs" aria-label="Board speed">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SPEEDS.map((s, i) => (
                <SelectItem key={s.label} value={String(i)} className="font-mono text-xs">
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      {template && (
        <p className="font-mono text-[11px] leading-relaxed text-zinc-500">
          <span className="text-amber-400">▸ {template.name}</span> — {template.blurb}
        </p>
      )}

      <div className="grid gap-3 xl:grid-cols-2">
        {/* ---- composer: GNet source ---- */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-sm">GNET SOURCE · LANGUAGE #4</CardTitle>
            <CardDescription className="font-mono text-[11px]">
              sockets · wires · buses · mailbox — the board, as text
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="h-72">
              <CodeEditor value={gnetSource} onChange={setGnetSource} errors={compileErrors} />
            </div>
            {compileErrors.length > 0 && (
              <div role="alert" className="max-h-24 space-y-1 overflow-y-auto rounded-md border border-red-500/30 bg-red-500/5 p-2">
                {compileErrors.slice(0, 6).map((e, i) => (
                  <p key={i} className="font-mono text-[11px] text-red-300">
                    <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
                    line {e.line}: {e.message}
                  </p>
                ))}
              </div>
            )}
            {compileWarnings.length > 0 && (
              <p className="font-mono text-[10px] text-amber-400/80">
                ⚠ {compileWarnings[0].line}: {compileWarnings[0].message}
              </p>
            )}
            {activeBoard && (
              <p className="font-mono text-[11px] text-emerald-500/80">
                ✓ board {activeBoard.board} · {activeBoard.sockets.length} sockets · {activeBoard.nets.length} nets ·{" "}
                {activeBoard.mailbox.present ? `GICP @ ${activeBoard.mailbox.base}` : "no mailbox"} · digest {snap?.stateHash.slice(0, 8)}
              </p>
            )}

            {/* wire builder */}
            {activeBoard && (
              <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-border bg-zinc-900/40 p-2">
                <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">wire builder</span>
                <Select value={wireFrom} onValueChange={setWireFrom}>
                  <SelectTrigger className="h-7 w-full min-w-0 flex-1 font-mono text-[11px] sm:w-40" aria-label="Driver pin">
                    <SelectValue placeholder="driver…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {driverOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value} className="font-mono text-[11px]">
                        {o.value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <span className="font-mono text-[11px] text-amber-400">→</span>
                <Select value={wireTo} onValueChange={setWireTo}>
                  <SelectTrigger className="h-7 w-full min-w-0 flex-1 font-mono text-[11px] sm:w-40" aria-label="Receiver pin">
                    <SelectValue placeholder="receiver…" />
                  </SelectTrigger>
                  <SelectContent className="max-h-64">
                    {receiverOptions.map((o) => (
                      <SelectItem key={o.value} value={o.value} className="font-mono text-[11px]">
                        {o.value}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={!wireFrom || !wireTo}
                  onClick={doAddWire}
                  className="h-7 gap-1 border-amber-500/40 px-2 font-mono text-[11px] text-amber-300 hover:bg-amber-500/10"
                >
                  add wire
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* ---- topology diagram ---- */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-sm">THE BACKPLANE · LIVE</CardTitle>
            <CardDescription className="font-mono text-[11px]">
              {activeBoard
                ? `tick ${snap?.tick ?? 0} · ${activeBoard.board} · wires settle once per tick`
                : "compile a board to see it breathe"}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {activeBoard ? (
              <svg
                viewBox={`0 0 ${layout.w} ${layout.h}`}
                className="w-full rounded-md border border-border bg-zinc-950"
                role="img"
                aria-label={`Topology of board ${activeBoard.board}`}
              >
                {/* mailbox hub */}
                {activeBoard.mailbox.present && (
                  <>
                    <circle cx={220} cy={150} r={26} className="fill-violet-500/10 stroke-violet-500/50" strokeWidth={1.5} />
                    <text x={220} y={147} textAnchor="middle" className="fill-violet-300 font-mono" fontSize={9}>
                      GICP
                    </text>
                    <text x={220} y={158} textAnchor="middle" className="fill-violet-400/70 font-mono" fontSize={7}>
                      @{activeBoard.mailbox.base}
                    </text>
                    {activeBoard.mailbox.sockets.map((s) => {
                      const p = posOf(s);
                      if (!p) return null;
                      return (
                        <line
                          key={`mb-${s}`}
                          x1={220}
                          y1={150}
                          x2={p.x}
                          y2={p.y}
                          className="stroke-violet-500/30"
                          strokeWidth={1}
                          strokeDasharray="3 3"
                        />
                      );
                    })}
                  </>
                )}

                {/* wires + buses */}
                {activeBoard.nets.map((net) => {
                  const [driverSock] = net.driver.split(".");
                  const from = posOf(driverSock);
                  if (!from) return null;
                  return net.receivers.map((rec) => {
                    const [recSock] = rec.split(".");
                    const to = posOf(recSock);
                    if (!to) return null;
                    const live = net.value > 0;
                    const isBus = net.kind === "bus";
                    const midx = (from.x + to.x) / 2 + (220 - (from.x + to.x) / 2) * 0.18;
                    const midy = (from.y + to.y) / 2 + (150 - (from.y + to.y) / 2) * 0.18 - 14;
                    return (
                      <g key={`${net.label}-${rec}`}>
                        <path
                          d={`M ${from.x} ${from.y} Q ${midx} ${midy} ${to.x} ${to.y}`}
                          fill="none"
                          className={cn(
                            isBus
                              ? live
                                ? "stroke-sky-400"
                                : "stroke-sky-500/30"
                              : live
                                ? "stroke-emerald-400"
                                : "stroke-emerald-500/25"
                          )}
                          strokeWidth={live ? 2.2 : 1.2}
                        />
                        <text
                          x={midx}
                          y={midy - 3}
                          textAnchor="middle"
                          className={cn(
                            "font-mono",
                            isBus ? (live ? "fill-sky-300" : "fill-sky-500/50") : live ? "fill-emerald-300" : "fill-emerald-500/40"
                          )}
                          fontSize={7.5}
                        >
                          {isBus ? `${net.label}=0x${net.value.toString(16)}` : net.label.split(".")[1]}
                        </text>
                      </g>
                    );
                  });
                })}

                {/* sockets */}
                {layout.sockets.map((p, i) => {
                  const s = activeBoard.sockets[i];
                  return (
                    <g key={s.name}>
                      <rect
                        x={p.x - 44}
                        y={p.y - 21}
                        width={88}
                        height={42}
                        rx={6}
                        className={cn(
                          "fill-zinc-900 stroke-zinc-600",
                          s.state === "running" && "stroke-emerald-500/70",
                          s.state === "fault" && "stroke-red-500/70",
                          s.state === "halted" && "stroke-zinc-500"
                        )}
                        strokeWidth={1.5}
                      />
                      <text x={p.x} y={p.y - 8} textAnchor="middle" className="fill-zinc-100 font-mono" fontSize={10} fontWeight="bold">
                        {s.name}
                      </text>
                      <text x={p.x} y={p.y + 3} textAnchor="middle" className="fill-zinc-400 font-mono" fontSize={7}>
                        {s.chip}
                      </text>
                      <text
                        x={p.x}
                        y={p.y + 14}
                        textAnchor="middle"
                        className={cn(
                          "font-mono",
                          s.state === "running" ? "fill-emerald-400" : s.state === "fault" ? "fill-red-400" : "fill-zinc-500"
                        )}
                        fontSize={6.5}
                      >
                        {s.state === "halted" && s.exitCode !== null ? `halt ${s.exitCode}` : s.state} · c{s.cycle} · e{s.ereg}
                      </text>
                    </g>
                  );
                })}
              </svg>
            ) : (
              <div className="flex h-48 items-center justify-center rounded-md border border-dashed border-zinc-700 font-mono text-[11px] text-zinc-600">
                compile a board to see its topology
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* ---- socket cards ---- */}
      {activeBoard && (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {activeBoard.sockets.map((s) => (
            <Card key={s.name} className="border-border/80">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="font-mono text-sm">
                    {s.name} <span className="text-zinc-500">· {s.chip}</span>
                  </CardTitle>
                  <Badge variant="outline" className={cn("font-mono text-[10px]", STATE_STYLE[s.state] ?? STATE_STYLE.idle)}>
                    {s.state.toUpperCase()}
                    {s.exitCode !== null ? ` · ${s.exitCode}` : ""}
                  </Badge>
                </div>
                <CardDescription className="font-mono text-[10px]">
                  rate {s.rate}/tick · pc 0x{s.pc.toString(16)} · {s.instrRetired} retired · {s.ereg} nJ
                  {s.fault ? ` · ⚠ ${s.fault.slice(0, 40)}` : ""}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {/* pin LEDs */}
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="w-8 font-mono text-[9px] text-zinc-500">OUT</span>
                    {Array.from({ length: Math.min(s.pinsOutCount, 16) }, (_, i) => (
                      <span
                        key={i}
                        title={`${s.name}.OUT${i}`}
                        className={cn(
                          "h-3 w-2 rounded-sm",
                          ((s.pinsOut >>> i) & 1) === 1 ? "bg-emerald-400" : "bg-zinc-800"
                        )}
                      />
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="w-8 font-mono text-[9px] text-zinc-500">IN</span>
                    {Array.from({ length: Math.min(s.pinsInCount, 16) }, (_, i) => (
                      <span
                        key={i}
                        title={`${s.name}.IN${i}`}
                        className={cn("h-3 w-2 rounded-sm", ((s.pinsIn >>> i) & 1) === 1 ? "bg-sky-400" : "bg-zinc-800")}
                      />
                    ))}
                  </div>
                </div>

                {/* edge pins (world inputs) */}
                {s.edgePins.length > 0 ? (
                  <div className="flex flex-wrap items-center gap-1">
                    <span className="font-mono text-[9px] uppercase tracking-widest text-amber-500/70">edge</span>
                    {s.edgePins.slice(0, 12).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => toggleEdgePin(s.name, p)}
                        title={`drive ${s.name}.IN${p} — a journaled world input`}
                        className={cn(
                          "rounded border px-1.5 py-0.5 font-mono text-[10px] transition-colors",
                          ((s.pinsIn >>> p) & 1) === 1
                            ? "border-amber-400/60 bg-amber-500/20 text-amber-200"
                            : "border-zinc-700 bg-zinc-900 text-zinc-500 hover:border-amber-500/40 hover:text-amber-300"
                        )}
                      >
                        IN{p}
                      </button>
                    ))}
                  </div>
                ) : (
                  <p className="font-mono text-[10px] text-zinc-600">all inputs are net-driven</p>
                )}

                {/* mailbox */}
                {s.mailbox && (
                  <div className="rounded-md border border-violet-500/25 bg-violet-500/5 px-2 py-1.5 font-mono text-[10px] text-violet-300">
                    <div className="flex items-center gap-1">
                      <Mail className="h-3 w-3" aria-hidden />
                      <span>
                        sel {s.mailbox.sel}
                        {s.mailbox.peerValid ? "" : " ✗"} · tx {s.mailbox.tx} · rx {s.mailbox.rx} · pending {s.mailbox.pending}
                        {s.mailbox.lastSrc >= 0 ? ` · last from #${s.mailbox.lastSrc}` : ""}
                        {s.mailbox.dropped > 0 ? ` · dropped ${s.mailbox.dropped}` : ""}
                      </span>
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* ---- nets + console ---- */}
      <div className="grid gap-3 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-sm">NETS & MAILBOX</CardTitle>
            <CardDescription className="font-mono text-[11px]">
              one driver per net · socket-order delivery · one-tick flight
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="max-h-36 overflow-y-auto rounded-md border border-border bg-zinc-950 font-mono text-[11px]">
              {activeBoard && activeBoard.nets.length > 0 ? (
                activeBoard.nets.map((n) => (
                  <div key={n.label} className="flex items-baseline gap-2 border-b border-border/30 px-3 py-1.5 last:border-b-0">
                    <span className={cn("rounded px-1", n.kind === "bus" ? "bg-sky-500/15 text-sky-300" : "bg-emerald-500/15 text-emerald-300")}>
                      {n.kind === "bus" ? "BUS" : "WIRE"}
                    </span>
                    <span className="text-zinc-300">{n.driver}</span>
                    <span className="text-zinc-600">→</span>
                    <span className="min-w-0 flex-1 truncate text-zinc-500">{n.receivers.join(" · ")}</span>
                    <span className={cn("tabular-nums", n.value > 0 ? "text-amber-300" : "text-zinc-600")}>
                      {n.kind === "bus" ? `0x${n.value.toString(16)}` : n.value}
                    </span>
                  </div>
                ))
              ) : (
                <p className="px-3 py-2 text-zinc-600">no nets — wire something up</p>
              )}
            </div>

            {/* world feed */}
            {activeBoard && (
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">feed rx</span>
                <Select value={feedSock} onValueChange={setFeedSock}>
                  <SelectTrigger className="h-7 w-24 font-mono text-[11px]" aria-label="Target socket">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {activeBoard.sockets.map((s) => (
                      <SelectItem key={s.name} value={s.name} className="font-mono text-[11px]">
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Input
                  value={feedText}
                  onChange={(e) => setFeedText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") doFeedRx();
                  }}
                  placeholder="type a line for the chip…"
                  className="h-7 min-w-0 flex-1 font-mono text-[11px]"
                  aria-label="RX text"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={doFeedRx}
                  disabled={!feedText}
                  className="h-7 gap-1 border-sky-500/40 px-2 font-mono text-[11px] text-sky-300 hover:bg-sky-500/10"
                >
                  <Radio className="h-3 w-3" aria-hidden />
                  send
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="font-mono text-sm">BOARD CONSOLE</CardTitle>
            <CardDescription className="font-mono text-[11px]">
              every socket&apos;s TX, prefixed — the board speaks with many voices
            </CardDescription>
          </CardHeader>
          <CardContent>
            <pre
              aria-label="Board console output"
              className="h-44 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-300"
            >
              {uartLog || "— run the board —"}
            </pre>
          </CardContent>
        </Card>
      </div>

      {/* ---- proof + artifact I/O ---- */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="font-mono text-sm">THE CLUSTER TWIN PROOF</CardTitle>
          <CardDescription className="font-mono text-[11px]">
            re-execute the board&apos;s journal on a fresh backplane — LOCAL == REPLAY, at cluster scale
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={doProve}
              disabled={!activeBoard}
              size="sm"
              className="gap-1.5 bg-violet-500 font-mono text-xs text-zinc-50 hover:bg-violet-400"
            >
              <ShieldCheck className="h-4 w-4" aria-hidden />
              Prove the cluster
            </Button>
            <Button
              onClick={doExport}
              disabled={!artifact}
              size="sm"
              variant="outline"
              className="gap-1.5 border-emerald-500/40 font-mono text-xs text-emerald-300 hover:bg-emerald-500/10"
            >
              <Download className="h-4 w-4" aria-hidden />
              Export .gsb
            </Button>
            <Button
              onClick={() => fileInputRef.current?.click()}
              size="sm"
              variant="outline"
              className="gap-1.5 border-sky-500/40 font-mono text-xs text-sky-300 hover:bg-sky-500/10"
            >
              <Upload className="h-4 w-4" aria-hidden />
              Import .gsb
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".gsb,.json,application/json"
              className="hidden"
              aria-label="Import a .gsb board"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void doImportFile(f);
                e.target.value = "";
              }}
            />
            {artifact && (
              <span className="font-mono text-[10px] text-zinc-500">
                <Boxes className="mr-1 inline h-3 w-3" aria-hidden />
                {artifact.integrity.artifactId}
                {artifact.session ? " · session attached" : ""}
              </span>
            )}
            {importedCert && (
              <span className="inline-flex items-center gap-1 font-mono text-[10px] text-emerald-400">
                <CheckCircle2 className="h-3 w-3" aria-hidden />
                verified on this machine
              </span>
            )}
          </div>

          {proof && (
            <div
              role="status"
              className={cn(
                "rounded-md border p-3 font-mono text-[11px]",
                proof.match
                  ? "border-violet-500/40 bg-violet-500/10 text-violet-200"
                  : "border-red-500/50 bg-red-500/10 text-red-200"
              )}
            >
              {proof.match ? (
                <p className="font-bold">✓ THE CLUSTER TWIN PROOF HOLDS</p>
              ) : (
                <p className="font-bold">⚠ REPLAY MISMATCH — determinism violation (GSP-E11&apos;s cluster sibling)</p>
              )}
              <div className="mt-1.5 grid gap-1 text-[10px] text-zinc-400 sm:grid-cols-2">
                <p>
                  live · world {proof.live.worldHash.slice(0, 12)}… · state {proof.live.stateHash.slice(0, 12)}… · tick {proof.live.tick}
                </p>
                <p>
                  replay · world {proof.replay.worldHash.slice(0, 12)}… · state {proof.replay.stateHash.slice(0, 12)}… · tick{" "}
                  {proof.replay.tick}
                </p>
              </div>
              <p className="mt-1 text-[10px] text-zinc-500">
                {proof.eventsReplayed} journal events · the board and its record agree bit-exactly
              </p>
            </div>
          )}

          <Separator />

          {/* journal strip */}
          <div>
            <p className="mb-1 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
              cluster journal · {snap?.journalLength ?? 0} events
            </p>
            <div className="flex flex-wrap gap-1">
              {bpRef.current?.journal.slice(-24).map((e, i) => (
                <span
                  key={i}
                  title={JSON.stringify(e)}
                  className={cn(
                    "rounded px-1.5 py-0.5 font-mono text-[9px]",
                    e.op === "run" && "bg-zinc-800 text-zinc-400",
                    e.op === "pin" && "bg-amber-500/15 text-amber-300",
                    e.op === "rx" && "bg-sky-500/15 text-sky-300",
                    e.op === "reset" && "bg-red-500/15 text-red-300"
                  )}
                >
                  {e.op === "run" ? `run ${e.ticks}t` : e.op === "pin" ? `${bpRef.current!.board.sockets[e.sock].name}.IN${e.pin}=${e.value}` : e.op === "rx" ? `${bpRef.current!.board.sockets[e.sock].name}.rx` : "reset"}
                </span>
              ))}
              {(snap?.journalLength ?? 0) === 0 && <span className="font-mono text-[10px] text-zinc-600">— the world has not spoken yet —</span>}
            </div>
          </div>

          {(board?.lint.length ?? 0) > 0 && (
            <div className="rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px]">
              <p className="mb-1 uppercase tracking-widest text-zinc-500">board lint</p>
              {board!.lint.map((l, i) => (
                <p key={i} className={cn(l.severity === "warn" ? "text-amber-300" : "text-zinc-400")}>
                  [{l.code}] {l.message}
                </p>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
