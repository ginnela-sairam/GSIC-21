"use client";

/**
 * ============================================================================
 *  GSIC-21 · CLOUD — the GSP-1 browser bridge (Iteration 4 "PROTOCOL")
 * ============================================================================
 *  Drive a chip that runs SOMEWHERE ELSE, from here.
 *
 *    · Create a remote session from the current artifact (.gsa travels over
 *      the wire) or a built-in chip + the current GASM program.
 *    · Run / step / reset it over REST; watch it LIVE over SSE — including
 *      a server-side live clock (the chip ticks in the datacenter).
 *    · Toggle its input pins, feed its RX stream, read its TX stream.
 *    · PROVE THE TWIN: re-execute the session's journal locally, in this
 *      browser tab, and compare state hashes — LOCAL == REMOTE == REPLAY.
 *
 *  Every wire message is shown in the protocol inspector: students SEE the
 *  protocol they will one day implement themselves.
 * ============================================================================
 */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  CheckCircle2,
  Cloud,
  CloudOff,
  Cpu,
  Download,
  FlaskConical,
  Gauge,
  Link2,
  Play,
  RotateCcw,
  ScanSearch,
  SkipForward,
  Square,
  Trash2,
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
import { useToast } from "@/hooks/use-toast";
import { PinBoard } from "./PinBoard";
import { UartConsole } from "./UartConsole";
import { GspClient, GspClientError, txToText } from "@/lib/gsic/gsp-client";
import { replayAttestation } from "@/lib/gsic/gsp-replay";
import type {
  GspEvent,
  JournalReport,
  ReplayProof,
  SessionDescriptor,
  SessionSnapshot,
} from "@/lib/gsic/gsp";
import { cn } from "@/lib/utils";

type Descriptor = Awaited<ReturnType<GspClient["describe"]>>;

interface TwinVerdict {
  match: boolean;
  browserHash: string;
  liveHash: string;
  serverReplayHash: string;
  events: number;
  cycle: number;
  ereg: number;
}

interface ProtoMessage {
  id: number;
  dir: "→" | "←";
  label: string;
  detail: string;
  ok: boolean;
}

const CLOCKS = [
  { id: "0", label: "MANUAL (REST runs)" },
  { id: "1000", label: "LIVE · 1 kHz" },
  { id: "10000", label: "LIVE · 10 kHz" },
  { id: "100000", label: "LIVE · 100 kHz" },
];

function shortHash(h: string): string {
  return `${h.slice(0, 10)}…${h.slice(-6)}`;
}

export function CloudChip({
  gasm,
  programName,
  artifactText,
  artifactId,
}: {
  /** Current GASM editor source — sent to the remote session on create. */
  gasm: string;
  programName: string;
  /** Serialized .gsa of the fabricated/imported artifact, if any. */
  artifactText: string | null;
  artifactId: string | null;
}) {
  const { toast } = useToast();
  const clientRef = useRef<GspClient | null>(null);
  const unsubRef = useRef<(() => void) | null>(null);
  const protoIdRef = useRef(0);

  const [descriptor, setDescriptor] = useState<Descriptor | null>(null);
  const [serverUp, setServerUp] = useState<boolean | null>(null);
  const [originChoice, setOriginChoice] = useState<string>("pragati");
  const [clockChoice, setClockChoice] = useState("10000");
  const [session, setSession] = useState<SessionDescriptor | null>(null);
  const [snap, setSnap] = useState<SessionSnapshot | null>(null);
  const [txLog, setTxLog] = useState("");
  const [pinsUI, setPinsUI] = useState(0);
  const [events, setEvents] = useState<string[]>([]);
  const [proto, setProto] = useState<ProtoMessage[]>([]);
  const [twin, setTwin] = useState<TwinVerdict | null>(null);
  const [busy, setBusy] = useState(false);
  const [sseUp, setSseUp] = useState(false);
  const [clockRunning, setClockRunning] = useState(true);

  if (!clientRef.current) clientRef.current = new GspClient();

  /* --------------------------- protocol inspector ------------------------- */

  const logProto = useCallback(
    (dir: "→" | "←", label: string, detail: unknown, ok: boolean) => {
      const id = ++protoIdRef.current;
      const text =
        typeof detail === "string" ? detail : JSON.stringify(detail);
      setProto((p) =>
        [...p, { id, dir, label, detail: text.length > 220 ? `${text.slice(0, 220)}…` : text, ok }].slice(-14)
      );
    },
    []
  );

  /** Wrap a client call with protocol logging + error toasts. */
  const call = useCallback(
    async <T,>(label: string, fn: () => Promise<T>): Promise<T | null> => {
      logProto("→", label, label, true);
      try {
        const r = await fn();
        logProto("←", label, r, true);
        return r;
      } catch (e) {
        const msg =
          e instanceof GspClientError ? `${e.code}: ${e.message}` : String(e);
        logProto("←", label, { error: msg }, false);
        toast({
          title: "GSP-1 call failed",
          description: msg,
          variant: "destructive",
        });
        return null;
      }
    },
    [logProto, toast]
  );

  /* ------------------------------ descriptor ------------------------------ */

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const d = await clientRef.current!.describe();
        if (!alive) return;
        setDescriptor(d);
        setServerUp(true);
      } catch {
        if (alive) setServerUp(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ------------------------------ SSE plumbing ---------------------------- */

  const handleEvent = useCallback((ev: GspEvent) => {
    switch (ev.type) {
      case "session":
        setEvents((p) => [`◈ session ${ev.chip} · cycle ${ev.cycle} · ${ev.state}`, ...p].slice(0, 40));
        break;
      case "run":
        if (ev.tx.length) setTxLog((p) => (p + txToText(ev.tx)).slice(-8000));
        setEvents((p) =>
          [
            `run ${ev.mode} · cycle ${ev.cycle} · ereg ${ev.ereg} nJ · ${ev.state}${ev.fault ? ` · ⚠ ${ev.fault}` : ""}`,
            ...p,
          ].slice(0, 40)
        );
        setSnap((prev) =>
          prev
            ? {
                ...prev,
                cycle: ev.cycle,
                ereg: ev.ereg,
                state: ev.state,
                exitCode: ev.exitCode,
                fault: ev.fault,
                pinsOut: ev.pinsOut,
              }
            : prev
        );
        break;
      case "world":
        setEvents((p) =>
          [
            ev.op === "pin"
              ? `world pin ${ev.pin} ← ${ev.value}`
              : `world rx ← ${ev.bytes?.length} bytes`,
            ...p,
          ].slice(0, 40)
        );
        break;
      case "reset":
        setEvents((p) => ["reset — program reloaded", ...p].slice(0, 40));
        break;
      case "destroy":
        setEvents((p) => ["◈ session destroyed", ...p].slice(0, 40));
        break;
      case "notice":
        setEvents((p) => [`!! ${ev.message}`, ...p].slice(0, 40));
        break;
    }
  }, []);

  const detachSse = useCallback(() => {
    unsubRef.current?.();
    unsubRef.current = null;
    setSseUp(false);
  }, []);

  const attachSse = useCallback(
    (id: string) => {
      detachSse();
      unsubRef.current = clientRef.current!.events(
        id,
        handleEvent,
        () => setSseUp(true)
      );
    },
    [detachSse, handleEvent]
  );

  useEffect(() => () => detachSse(), [detachSse]);

  /* ------------------------------- actions -------------------------------- */

  const doCreate = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setTwin(null);
    try {
      const clockHz = Number(clockChoice);
      const req =
        originChoice === "artifact" && artifactText
          ? { artifact: artifactText, gasm, clockHz }
          : { builtinId: originChoice, gasm, clockHz };
      const s = await call("POST /sessions", () =>
        clientRef.current!.createSession(req)
      );
      if (!s) return;
      detachSse();
      setSession(s);
      setTxLog("");
      setEvents([`◈ session ${s.id} created — ${s.chip}`]);
      const fresh = await call(`GET /sessions/{id}`, () =>
        clientRef.current!.snapshot(s.id)
      );
      if (fresh) {
        setSnap(fresh);
        setPinsUI(fresh.pinsIn);
      }
      setClockRunning(true);
      attachSse(s.id);
      toast({
        title: `Remote session live — ${s.chip}`,
        description: `${s.id} · runs server-side over GSP-1${clockHz ? ` · live clock ${clockHz} Hz` : " · manual clock"}. ${
          s.origin.kind === "artifact" ? "The artifact traveled over the wire and proved itself." : "Built-in chip admitted."
        }`,
      });
    } finally {
      setBusy(false);
    }
  }, [busy, clockChoice, originChoice, artifactText, gasm, call, detachSse, attachSse, toast]);

  const doRun = useCallback(
    async (mode: "halt" | "cycles" | "step") => {
      if (!session || busy) return;
      setBusy(true);
      try {
        await call(
          `POST /run ${mode}`,
          () => clientRef.current!.run(session.id, { mode, n: mode === "cycles" ? 100_000 : undefined })
        );
        const s = await call("GET /sessions/{id}", () =>
          clientRef.current!.snapshot(session.id)
        );
        if (s) setSnap(s);
      } finally {
        setBusy(false);
      }
    },
    [session, busy, call]
  );

  const doReset = useCallback(async () => {
    if (!session || busy) return;
    setBusy(true);
    try {
      const s = await call("POST /reset", () => clientRef.current!.reset(session.id));
      if (s) {
        setSnap(s);
        setPinsUI(s.pinsIn);
        setTxLog("");
      }
    } finally {
      setBusy(false);
    }
  }, [session, busy, call]);

  const doDestroy = useCallback(async () => {
    if (!session || busy) return;
    setBusy(true);
    try {
      await call("DELETE /sessions/{id}", () => clientRef.current!.destroy(session.id));
      detachSse();
      setSession(null);
      setSnap(null);
      setTwin(null);
      setTxLog("");
      if (descriptor) {
        void (async () => {
          try {
            const d = await clientRef.current!.describe();
            setDescriptor(d);
          } catch {
            /* ignore */
          }
        })();
      }
    } finally {
      setBusy(false);
    }
  }, [session, busy, call, detachSse, descriptor]);

  const toggleRemotePin = useCallback(
    (pin: number) => {
      if (!session) return;
      const next = (pinsUI ^ (1 << pin)) >>> 0;
      const value: 0 | 1 = ((next >>> pin) & 1) === 1 ? 1 : 0;
      setPinsUI(next);
      void call(`POST /pins ${pin}=${value}`, () =>
        clientRef.current!.setPins(session.id, [{ pin, value }])
      );
    },
    [session, pinsUI, call]
  );

  const feedRemoteRx = useCallback(
    (text: string) => {
      if (!session) return;
      void call("POST /rx", () => clientRef.current!.feedRx(session.id, text));
    },
    [session, call]
  );

  const doExportGsj = useCallback(async () => {
    if (!session) return;
    const gsj = await call("GET /export", () => clientRef.current!.exportGsj(session.id));
    if (!gsj) return;
    const blob = new Blob([JSON.stringify(gsj, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${session.id}.gsj`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({
      title: "Exported the session journal (.gsj)",
      description: `GSJ-1 · ${gsj.journal.length} world events · result attestation ${gsj.result.stateHash.slice(0, 12)}… — replayable on any conforming GSP-1 runtime.`,
    });
  }, [session, call, toast]);

  /**
   * THE TWIN PROOF — the crown of Iteration 4.
   * 1. Freeze the world: POST /clock {running:false} — the live clock pauses
   *    (a host action, never a journal event; the journal records WHAT ran,
   *    never WHEN, so replay is unaffected).
   * 2. Fetch the journal (one atomic rest point).
   * 3. Re-execute origin + journal LOCALLY, in this browser tab.
   * 4. Ask the SERVER to do the same.
   * 5. All three attestations must match: LOCAL == REMOTE == REPLAY.
   */
  const doTwinProof = useCallback(async () => {
    if (!session || busy) return;
    setBusy(true);
    setTwin(null);
    try {
      // 1. deterministic freeze — works whether or not SSE is attached
      await call("POST /clock pause", () => clientRef.current!.setClock(session.id, false));

      // 2. the journal — the replayable truth at this rest point
      const j: JournalReport | null = await call("GET /journal", () =>
        clientRef.current!.journal(session.id)
      );
      if (!j) return;

      // 3. the local twin — pure, synchronous, IN THIS TAB.
      let browserHash = "";
      let browserCycle = 0;
      let browserEreg = 0;
      try {
        const att = replayAttestation(session.origin, j.events);
        browserHash = att.stateHash;
        browserCycle = att.cycle;
        browserEreg = att.ereg;
      } catch (e) {
        toast({
          title: "Local twin execution failed",
          description: e instanceof Error ? e.message : String(e),
          variant: "destructive",
        });
        return;
      }

      // 4. the server's own re-execution (fresh rest point — never a stale cache)
      const serverProof: ReplayProof | null = await call("POST /replay", () =>
        clientRef.current!.replay(session.id)
      );
      if (!serverProof) return;

      const verdict: TwinVerdict = {
        match:
          browserHash === j.stateHash &&
          serverProof.match &&
          serverProof.replay.stateHash === j.stateHash,
        browserHash,
        liveHash: j.stateHash,
        serverReplayHash: serverProof.replay.stateHash,
        events: j.events.length,
        cycle: browserCycle,
        ereg: browserEreg,
      };
      setTwin(verdict);
      toast({
        title: verdict.match
          ? "TWIN PROOF — TRIPLE MATCH"
          : "TWIN PROOF FAILED",
        description: verdict.match
          ? `Local browser twin, live server session and server replay all landed on stateHash ${j.stateHash.slice(0, 14)}… after ${j.events.length} journaled world events. Same chip, same determinism, anywhere.`
          : "Divergence detected between the local twin and the remote session — a determinism violation. This should be impossible; please report it.",
        variant: verdict.match ? "default" : "destructive",
      });
    } finally {
      // 5. thaw the world — the live clock resumes
      if (session.origin.clockHz > 0) {
        void call("POST /clock resume", () =>
          clientRef.current!.setClock(session.id, true)
        ).then((r) => {
          if (r) setClockRunning(r.clockRunning);
        });
      }
      setBusy(false);
    }
  }, [session, busy, call, toast]);

  /* -------------------------------- render -------------------------------- */

  const originOptions = [
    ...(artifactText && artifactId
      ? [
          {
            id: "artifact",
            label: `★ ${artifactId}`,
            note: "the fabricated artifact — travels over the wire",
          },
        ]
      : []),
    { id: "pragati", label: "PRAGATI-G1", note: "reference chip (built-in)" },
    { id: "pragati-gsl", label: "PRAGATI-GSL", note: "GSL twin (built-in)" },
    { id: "aryabhata", label: "ARYABHATA-G1", note: "math pack (built-in)" },
    { id: "gagan", label: "GAGAN-C1", note: "cloud-mapped I/O (built-in)" },
  ];

  const stateBadge = snap?.state ?? session?.state ?? "idle";
  const stateStyle: Record<string, string> = {
    running: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
    halted: "border-zinc-600 bg-zinc-800 text-zinc-300",
    fault: "border-red-500/50 bg-red-500/10 text-red-300",
    breakpoint: "border-amber-500/50 bg-amber-500/10 text-amber-300",
    idle: "border-zinc-700 bg-zinc-900 text-zinc-500",
  };

  return (
    <div className="space-y-3">
      {/* ---- server + origin ---- */}
      <div className="grid gap-3 md:grid-cols-2">
        <Card className="border-border/80 bg-card/60 backdrop-blur">
          <CardHeader className="pb-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-lg border",
                    serverUp
                      ? "border-sky-500/40 bg-sky-500/10"
                      : "border-red-500/40 bg-red-500/10"
                  )}
                >
                  {serverUp ? (
                    <Cloud className="h-5 w-5 text-sky-400" aria-hidden />
                  ) : (
                    <CloudOff className="h-5 w-5 text-red-400" aria-hidden />
                  )}
                </span>
                <div>
                  <CardTitle className="font-mono text-base tracking-tight">
                    GSP-1 REMOTE FAB
                  </CardTitle>
                  <CardDescription className="font-mono text-[11px] text-zinc-500">
                    {descriptor?.protocol ?? "connecting…"} · REST + SSE
                  </CardDescription>
                </div>
              </div>
              <Badge
                variant="outline"
                className={cn(
                  "font-mono text-[11px]",
                  serverUp === null
                    ? "border-zinc-700 bg-zinc-900 text-zinc-500"
                    : serverUp
                      ? "border-sky-500/50 bg-sky-500/10 text-sky-300"
                      : "border-red-500/50 bg-red-500/10 text-red-300"
                )}
              >
                {serverUp === null ? "…" : serverUp ? "ONLINE" : "OFFLINE"}
              </Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-2">
            <div className="grid grid-cols-3 gap-2">
              <div className="rounded-md border border-border bg-zinc-900/60 px-2.5 py-2 font-mono">
                <div className="text-[10px] text-zinc-500">SESSIONS</div>
                <div className="text-[15px] font-bold tabular-nums text-sky-300">
                  {descriptor?.sessions.active ?? "—"}/{descriptor?.sessions.limit ?? "—"}
                </div>
              </div>
              <div className="rounded-md border border-border bg-zinc-900/60 px-2.5 py-2 font-mono">
                <div className="text-[10px] text-zinc-500">RUN BUDGET</div>
                <div className="text-[15px] font-bold tabular-nums text-zinc-200">
                  {descriptor ? `${descriptor.limits.maxCyclesPerRun / 1_000_000}M` : "—"}
                </div>
                <div className="text-[9px] text-zinc-600">cycles / call</div>
              </div>
              <div className="rounded-md border border-border bg-zinc-900/60 px-2.5 py-2 font-mono">
                <div className="text-[10px] text-zinc-500">JOURNAL</div>
                <div className="text-[15px] font-bold tabular-nums text-zinc-200">
                  {descriptor?.limits.journalMax ?? "—"}
                </div>
                <div className="text-[9px] text-zinc-600">events max</div>
              </div>
            </div>
            <p className="font-mono text-[10px] leading-relaxed text-zinc-500">
              {descriptor?.determinism.contract ??
                "Same artifact + same program + same journal → identical stateHash, anywhere, forever."}
            </p>
          </CardContent>
        </Card>

        <Card className="border-border/80 bg-card/60 backdrop-blur">
          <CardHeader className="pb-3">
            <div className="flex items-center gap-2.5">
              <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10">
                <Cpu className="h-5 w-5 text-emerald-400" aria-hidden />
              </span>
              <div>
                <CardTitle className="font-mono text-base tracking-tight">
                  INSTANTIATE A REMOTE CHIP
                </CardTitle>
                <CardDescription className="font-mono text-[11px] text-zinc-500">
                  POST /sessions — the chip runs server-side
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <Select
              value={originChoice}
              onValueChange={(v) => setOriginChoice(v)}
            >
              <SelectTrigger
                className="w-full gap-1.5 border-emerald-500/30 font-mono text-xs [&>span]:min-w-0 [&>span]:truncate"
                aria-label="Remote chip origin"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {originOptions.map((o) => (
                  <SelectItem key={o.id} value={o.id} className="font-mono text-xs">
                    <span className={o.id === "artifact" ? "text-amber-300" : "text-emerald-300"}>
                      {o.label}
                    </span>
                    <span className="ml-1.5 text-zinc-500">— {o.note}</span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={clockChoice} onValueChange={setClockChoice}>
              <SelectTrigger className="w-full gap-1.5 border-sky-500/30 font-mono text-xs [&>span]:min-w-0 [&>span]:truncate" aria-label="Live clock">
                <Gauge className="h-3.5 w-3.5 text-sky-400" aria-hidden />
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {CLOCKS.map((c) => (
                  <SelectItem key={c.id} value={c.id} className="font-mono text-xs">
                    {c.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="font-mono text-[10px] leading-relaxed text-zinc-500">
              program: <span className="text-emerald-400">{programName}</span> (
              {gasm.split("\n").length} lines, from the GASM editor) — sent with
              the create call. LIVE clocks tick server-side while you watch over
              SSE; every tick is journaled, so replay stays bit-exact.
            </p>
            <Button
              onClick={doCreate}
              disabled={busy || serverUp === false}
              className="w-full gap-1.5 bg-sky-500 font-mono text-xs text-zinc-950 hover:bg-sky-400"
            >
              <Link2 className="h-4 w-4" aria-hidden />
              CREATE REMOTE SESSION
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* ---- session dashboard ---- */}
      {!session ? (
        <div className="rounded-md border border-dashed border-zinc-700 bg-zinc-950/50 p-6 text-center">
          <Cloud className="mx-auto h-6 w-6 text-sky-400" aria-hidden />
          <p className="mt-2 font-mono text-sm font-bold text-zinc-200">
            NO REMOTE SESSION
          </p>
          <p className="mx-auto mt-1.5 max-w-lg font-mono text-[11px] leading-relaxed text-zinc-500">
            Create one above — the chip will instantiate on the server, admit
            its artifact through integrity + vector re-certification, and run
            with identical semantics to your browser. Try program{" "}
            <span className="text-emerald-400">10 · Cloud Heartbeat</span> with
            a LIVE clock, then press PROVE THE TWIN.
          </p>
        </div>
      ) : (
        <Card className="border-border/80 bg-card/60 backdrop-blur">
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-sky-500/40 bg-sky-500/10">
                  <Activity className="h-5 w-5 text-sky-400" aria-hidden />
                  {sseUp && (
                    <span className="absolute -right-1 -top-1 h-2.5 w-2.5 animate-pulse rounded-full bg-emerald-400" />
                  )}
                </span>
                <div>
                  <CardTitle className="font-mono text-base tracking-tight">
                    {snap?.chip ?? session.chip}
                  </CardTitle>
                  <CardDescription className="font-mono text-[11px] text-zinc-500">
                    {session.id} ·{" "}
                    {session.origin.kind === "artifact"
                      ? `artifact ${session.origin.artifactId}`
                      : `built-in ${session.origin.builtinId}`}{" "}
                    · clock {session.origin.clockHz || "manual"}
                    {session.origin.clockHz ? " Hz" : ""}
                  </CardDescription>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={cn("font-mono text-[11px]", stateStyle[stateBadge] ?? stateStyle.idle)}
                >
                  {stateBadge.toUpperCase()}
                  {snap?.exitCode !== null && snap?.exitCode !== undefined
                    ? ` · EXIT ${snap.exitCode}`
                    : ""}
                </Badge>
                <Badge variant="outline" className="border-border font-mono text-[11px] text-zinc-400">
                  CYCLE {snap?.cycle ?? 0}
                </Badge>
                <Badge variant="outline" className="border-border font-mono text-[11px] text-amber-400/90">
                  EREG {snap?.ereg ?? 0} nJ
                </Badge>
                <Badge
                  variant="outline"
                  className={cn(
                    "font-mono text-[11px]",
                    sseUp
                      ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                      : "border-zinc-700 bg-zinc-900 text-zinc-500"
                  )}
                >
                  SSE {sseUp ? "LIVE" : "OFF"}
                </Badge>
              </div>
            </div>
          </CardHeader>
          <CardContent className="space-y-3">
            {/* hash strip */}
            <div className="grid gap-2 sm:grid-cols-2">
              <div
                className="rounded-md border border-sky-500/25 bg-sky-500/5 px-2.5 py-2 font-mono"
                title={snap?.worldHash ?? session.worldHash}
              >
                <div className="text-[10px] text-sky-400/80">WORLD HASH — every input, folded</div>
                <div className="text-[12px] font-semibold tabular-nums text-sky-200">
                  {shortHash(snap?.worldHash ?? session.worldHash)}
                </div>
                <div className="text-[9px] text-zinc-600">
                  {snap?.journalLength ?? session.journalLength} journaled events
                  {snap?.journalFull ? " · JOURNAL FULL" : ""}
                </div>
              </div>
              <div
                className="rounded-md border border-emerald-500/25 bg-emerald-500/5 px-2.5 py-2 font-mono"
                title={snap?.stateHash ?? session.stateHash}
              >
                <div className="text-[10px] text-emerald-400/80">STATE HASH — the rest-point attestation</div>
                <div className="text-[12px] font-semibold tabular-nums text-emerald-200">
                  {shortHash(snap?.stateHash ?? session.stateHash)}
                </div>
                <div className="text-[9px] text-zinc-600">
                  regs · memory · pins · cycle · energy · every TX byte
                </div>
              </div>
            </div>

            {/* controls */}
            <div className="flex flex-wrap items-center gap-2">
              <Button
                onClick={() => doRun("halt")}
                disabled={busy}
                size="sm"
                className="gap-1.5 bg-emerald-500 font-mono text-xs text-zinc-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" aria-hidden />
                RUN TO HALT
              </Button>
              <Button
                onClick={() => doRun("cycles")}
                disabled={busy}
                size="sm"
                variant="outline"
                className="gap-1.5 border-emerald-500/40 font-mono text-xs text-emerald-300 hover:bg-emerald-500/10 hover:text-emerald-200"
              >
                <Zap className="h-4 w-4" aria-hidden />
                +100k CYCLES
              </Button>
              <Button
                onClick={() => doRun("step")}
                disabled={busy}
                size="sm"
                variant="outline"
                className="gap-1.5 border-border font-mono text-xs"
              >
                <SkipForward className="h-4 w-4" aria-hidden />
                STEP
              </Button>
              {session.origin.clockHz > 0 && (
                <Button
                  onClick={() => {
                    void call("POST /clock", () =>
                      clientRef.current!.setClock(session.id, !clockRunning)
                    ).then((r) => {
                      if (r) setClockRunning(r.clockRunning);
                    });
                  }}
                  disabled={busy}
                  size="sm"
                  variant="outline"
                  className="gap-1.5 border-sky-500/40 font-mono text-xs text-sky-300 hover:bg-sky-500/10 hover:text-sky-200"
                >
                  {clockRunning ? (
                    <>
                      <Square className="h-4 w-4" aria-hidden />
                      PAUSE CLOCK
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" aria-hidden />
                      RESUME CLOCK
                    </>
                  )}
                </Button>
              )}
              <Button
                onClick={doReset}
                disabled={busy}
                size="sm"
                variant="outline"
                className="gap-1.5 border-border font-mono text-xs"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                RESET
              </Button>
              <Button
                onClick={doExportGsj}
                disabled={busy}
                size="sm"
                variant="outline"
                className="gap-1.5 border-sky-500/40 font-mono text-xs text-sky-300 hover:bg-sky-500/10 hover:text-sky-200"
              >
                <Download className="h-4 w-4" aria-hidden />
                EXPORT .GSJ
              </Button>
              <Button
                onClick={doDestroy}
                disabled={busy}
                size="sm"
                variant="outline"
                className="gap-1.5 border-red-500/40 font-mono text-xs text-red-300 hover:bg-red-500/10 hover:text-red-200"
              >
                <Trash2 className="h-4 w-4" aria-hidden />
                DESTROY
              </Button>
            </div>

            {snap?.fault && (
              <p
                role="alert"
                className="rounded-md border border-red-500/40 bg-red-500/10 p-2 font-mono text-[11px] text-red-300"
              >
                ⚠ REMOTE FAULT — {snap.fault}
              </p>
            )}

            {/* remote pins + uart */}
            <div className="grid gap-3 lg:grid-cols-2">
              <div>
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  Remote pin board — the world speaks over GSP-1
                </p>
                <PinBoard
                  pinsIn={pinsUI}
                  pinsOut={snap?.pinsOut ?? 0}
                  onToggle={toggleRemotePin}
                  banksIn={snap?.banksIn ?? []}
                  banksOut={snap?.banksOut ?? []}
                  countIn={snap?.pinsInCount ?? 32}
                  countOut={snap?.pinsOutCount ?? 32}
                />
              </div>
              <div className="flex flex-col">
                <p className="mb-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  Remote serial console — TX streams over SSE
                </p>
                <UartConsole
                  log={txLog}
                  onSend={feedRemoteRx}
                  onSendNewline={() => feedRemoteRx("\n")}
                />
              </div>
            </div>

            {/* twin proof */}
            <div
              className={cn(
                "rounded-md border p-3",
                twin
                  ? twin.match
                    ? "border-emerald-500/40 bg-emerald-500/5"
                    : "border-red-500/50 bg-red-500/10"
                  : "border-amber-500/30 bg-amber-500/5"
              )}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <FlaskConical className="h-4 w-4 text-amber-400" aria-hidden />
                  <p className="font-mono text-sm font-bold text-zinc-100">
                    THE TWIN PROOF
                  </p>
                  {twin && (
                    <Badge
                      variant="outline"
                      className={cn(
                        "font-mono text-[10px]",
                        twin.match
                          ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-300"
                          : "border-red-500/50 bg-red-500/10 text-red-300"
                      )}
                    >
                      {twin.match ? "TRIPLE MATCH ✓" : "MISMATCH ✗"}
                    </Badge>
                  )}
                </div>
                <Button
                  onClick={doTwinProof}
                  disabled={busy}
                  size="sm"
                  className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
                >
                  <ScanSearch className="h-4 w-4" aria-hidden />
                  PROVE THE TWIN
                </Button>
              </div>
              <p className="mt-1.5 font-mono text-[10px] leading-relaxed text-zinc-400">
                Freezes the world, fetches the journal, re-executes your session{" "}
                <span className="text-emerald-300">locally in this browser tab</span>,
                and asks the server to replay it too. Three attestations, one
                truth: <span className="text-emerald-300">LOCAL == REMOTE == REPLAY</span>.
              </p>
              {twin && (
                <div className="mt-2 space-y-1 font-mono text-[10px]">
                  <div className="flex items-center justify-between gap-2 rounded border border-border bg-zinc-950 px-2 py-1">
                    <span className="text-zinc-500">LOCAL · this browser tab</span>
                    <span className={cn("tabular-nums", twin.match ? "text-emerald-300" : "text-red-300")}>
                      {shortHash(twin.browserHash)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded border border-border bg-zinc-950 px-2 py-1">
                    <span className="text-zinc-500">REMOTE · live server session</span>
                    <span className={cn("tabular-nums", twin.match ? "text-emerald-300" : "text-red-300")}>
                      {shortHash(twin.liveHash)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 rounded border border-border bg-zinc-950 px-2 py-1">
                    <span className="text-zinc-500">REPLAY · server re-execution</span>
                    <span className={cn("tabular-nums", twin.match ? "text-emerald-300" : "text-red-300")}>
                      {shortHash(twin.serverReplayHash)}
                    </span>
                  </div>
                  <p className="text-zinc-500">
                    {twin.events} world events · cycle {twin.cycle} · {twin.ereg} nJ
                    {twin.match
                      ? " — the same chip, bit-exact, in two places at once."
                      : " — DIVERGENCE: report this."}
                  </p>
                </div>
              )}
            </div>

            {/* SSE event stream */}
            <div className="rounded-md border border-border bg-zinc-950">
              <p className="border-b border-border/40 px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                Live event stream · SSE {sseUp ? "connected" : "detached"}
              </p>
              <div className="max-h-36 overflow-y-auto px-3 py-2 font-mono text-[10px] leading-relaxed text-zinc-400">
                {events.length === 0 ? (
                  <span className="text-zinc-600">— events will stream here —</span>
                ) : (
                  events.map((e, i) => (
                    <p key={i} className="whitespace-pre-wrap break-words">
                      {e}
                    </p>
                  ))
                )}
              </div>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ---- protocol inspector ---- */}
      <details className="group rounded-md border border-border bg-zinc-950">
        <summary className="cursor-pointer list-none px-3 py-2 font-mono text-[10px] uppercase tracking-widest text-zinc-500 hover:text-zinc-300">
          Protocol inspector · the actual GSP-1 wire messages ({proto.length})
        </summary>
        <div className="max-h-56 space-y-1 overflow-y-auto px-3 pb-3">
          {proto.length === 0 && (
            <p className="font-mono text-[10px] text-zinc-600">
              — no calls yet —
            </p>
          )}
          {proto.map((m) => (
            <div key={m.id} className="flex items-start gap-2 font-mono text-[10px]">
              <span
                className={cn(
                  "shrink-0 rounded px-1 py-0.5 font-bold",
                  m.dir === "→"
                    ? "bg-sky-500/15 text-sky-300"
                    : m.ok
                      ? "bg-emerald-500/15 text-emerald-300"
                      : "bg-red-500/20 text-red-300"
                )}
              >
                {m.dir}
              </span>
              <span className="w-40 shrink-0 truncate text-zinc-300">{m.label}</span>
              <span className="min-w-0 break-all text-zinc-500">{m.detail}</span>
            </div>
          ))}
        </div>
      </details>

      <p className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-600">
        <Square className="h-3 w-3" aria-hidden />
        GSP-1 v1.0 · Apache-2.0 · Ginnela Someswara Sai Ram Prasad (Sairam
        Ginnela) &amp; gsic.tsc · artifacts admitted by proof, sessions proven by
        replay.
      </p>
    </div>
  );
}
