"use client";

/**
 * ============================================================================
 *  GSIC-21 · BRIDGE PANEL — the Physical Bridge workbench (Iteration 6 "BRIDGE")
 * ============================================================================
 *  Pick a gateway (the built-in deterministic Virtual Gateway, or REAL
 *  hardware over Web Serial / WebUSB) · wire the pin map through the Silicon
 *  Firewall · watch the real world flow into the chip and the chip answer
 *  back · then prove it: the Physical Twin Proof replays the world's journal
 *  bit-exactly.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Cable,
  CheckCircle2,
  Cpu,
  Download,
  Fingerprint,
  Gauge,
  Lightbulb,
  PlugZap,
  Radio,
  ShieldAlert,
  ShieldCheck,
  Siren,
  Thermometer,
  ToggleLeft,
  Usb,
  Waves,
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
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import type { Machine } from "@/lib/gsic/simulator";
import {
  BRIDGE_RECIPE,
  DEFAULT_SAFETY,
  GBP_VERSION,
  VirtualGateway,
  BridgeSession,
  makeLocalTarget,
  exportGbj,
  bridgeTwinProof,
  validatePinMap,
  type MappedPin,
  type GatewayDescriptor,
  type BridgeTwinProof,
  type PumpReport,
} from "@/lib/gsic/bridge";
import {
  webBridgeSupport,
  SerialGateway,
  UsbGateway,
  WireBridgeGateway,
} from "@/lib/gsic/webbridge";
import { cn } from "@/lib/utils";

type GatewayKind = "virtual" | "serial" | "usb";

interface WorldState {
  pot: number;
  tempRaw: number;
  btn: boolean;
  pir: boolean;
  ledDuty: number;
  relayOn: boolean;
  buzzOn: boolean;
  servoPos: number;
}

interface PanelStats {
  pumps: number;
  samples: number;
  journalLen: number;
  pinEvents: number;
  outputs: number;
  cycle: number;
  ereg: number;
  millis: number;
  outWord: number;
  faults: string[];
}

const STARTER_WORLD: WorldState = {
  pot: 512, tempRaw: 512, btn: false, pir: false,
  ledDuty: 0, relayOn: false, buzzOn: false, servoPos: 0,
};

export function BridgePanel({
  gasm,
  makeMachine,
  programName,
}: {
  /** The current GASM program (edited in the editor above). */
  gasm: string;
  /** Builds a fresh, identical machine (chip + assembled program) — used for the live run AND the twin proof. */
  makeMachine: () => Machine;
  programName: string;
}) {
  const { toast } = useToast();
  const support = useMemo(() => webBridgeSupport(), []);

  /* ------------------------------- state -------------------------------- */
  const [gatewayKind, setGatewayKind] = useState<GatewayKind>("virtual");
  const [seed, setSeed] = useState(21);
  const [pinMap, setPinMap] = useState<MappedPin[]>(() => BRIDGE_RECIPE.map((m) => ({ ...m })));
  const [running, setRunning] = useState(false);
  const [descriptor, setDescriptor] = useState<GatewayDescriptor | null>(null);
  const [world, setWorld] = useState<WorldState>(STARTER_WORLD);
  const [stats, setStats] = useState<PanelStats | null>(null);
  const [proof, setProof] = useState<BridgeTwinProof | null>(null);
  const [journalTail, setJournalTail] = useState<string[]>([]);
  const [txText, setTxText] = useState("");
  const [error, setError] = useState<string | null>(null);

  /* -------------------------------- refs -------------------------------- */
  const sessionRef = useRef<BridgeSession | null>(null);
  const targetRef = useRef<ReturnType<typeof makeLocalTarget> | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const serialRef = useRef<SerialGateway | null>(null);
  const usbRef = useRef<UsbGateway | null>(null);

  /* --------------------------- derived state ---------------------------- */
  const validation = useMemo(
    () =>
      descriptor
        ? validatePinMap(descriptor, pinMap, DEFAULT_SAFETY)
        : validatePinMap(VIRTUAL_DESC, pinMap, DEFAULT_SAFETY),
    [descriptor, pinMap]
  );
  const currentPct = Math.min(
    100,
    Math.round((validation.totalCurrentMa / DEFAULT_SAFETY.totalCurrentBudgetMa) * 100)
  );

  /* ------------------------------ lifecycle ----------------------------- */
  const stopBridge = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    sessionRef.current?.stop();
    sessionRef.current = null;
    targetRef.current = null;
    serialRef.current?.close();
    serialRef.current = null;
    usbRef.current?.close();
    usbRef.current = null;
    setRunning(false);
  }, []);

  useEffect(() => () => stopBridge(), [stopBridge]);

  /* --------------------------- the pump loop ---------------------------- */
  const beginPumping = useCallback(
    (session: BridgeSession, gateway: VirtualGateway | WireBridgeGateway) => {
      const dt = 200;
      const tickBridge = () => {
        try {
          const report: PumpReport = session.pump(dt);
          const vg = gateway instanceof VirtualGateway ? gateway : null;
          if (vg) {
            setWorld({
              pot: vg.periph.pot, tempRaw: vg.periph.tempRaw,
              btn: vg.periph.btn, pir: vg.periph.pir,
              ledDuty: vg.periph.ledDuty, relayOn: vg.periph.relayOn,
              buzzOn: vg.periph.buzzOn, servoPos: vg.periph.servoPos,
            });
          }
          const t = targetRef.current;
          setStats({
            pumps: session.pumps,
            samples: session.samplesSeen,
            journalLen: session.journal.length,
            pinEvents: session.journal.filter((e) => e.op === "pin").length,
            outputs: session.outputsWrittenCount,
            cycle: t ? t.machine.cycle : 0,
            ereg: t ? t.machine.ereg : 0,
            millis: gateway.millis,
            outWord: t ? (t.machine.pinsOut >>> 0) : 0,
            faults: session.faults.slice(-3),
          });
          setJournalTail(
            session.physicalEvents
              .slice(-9)
              .reverse()
              .map((p) => `#${p.seq} IN${p.pin} ← ${p.value === 1 ? "HIGH" : "LOW"}  @${p.gatewayMs}ms  (GPIO${p.raw?.gpio})`)
          );
          if (t) {
            const txt = t.txAccum
              .slice(-160)
              .map((b) => (b === 10 ? "\n" : b >= 32 && b < 127 ? String.fromCharCode(b) : ""))
              .join("");
            setTxText((prev) => (prev.length > 4000 ? "" : prev) + (txt || ""));
          }
          if (report.faults.length > 0) {
            setError(report.faults[report.faults.length - 1]);
          }
        } catch (e) {
          setError((e as Error).message);
          stopBridge();
        }
      };
      tickBridge();
      timerRef.current = setInterval(tickBridge, dt);
    },
    [stopBridge]
  );

  /* ------------------------------ actions ------------------------------- */
  const startBridge = useCallback(async () => {
    setError(null);
    setProof(null);
    setTxText("");
    try {
      const machine = makeMachine(); // throws if the program does not assemble
      const target = makeLocalTarget(machine);
      targetRef.current = target;

      let session: BridgeSession;
      if (gatewayKind === "virtual") {
        const gateway = new VirtualGateway({ seed });
        session = new BridgeSession(gateway, target, {
          pinMap,
          intervalMs: 100,
          runPolicy: { mode: "cycles", n: 2000 },
        });
        const desc = session.start();
        setDescriptor(desc);
        beginPumping(session, gateway);
      } else if (gatewayKind === "serial") {
        const serial = new SerialGateway();
        const desc = await serial.connect();
        serialRef.current = serial;
        setDescriptor(desc);
        const gateway = new WireBridgeGateway(serial, desc);
        session = new BridgeSession(gateway, target, {
          pinMap,
          intervalMs: 100,
          runPolicy: { mode: "cycles", n: 2000 },
        });
        await session.startAsync();
        beginPumping(session, gateway);
      } else {
        const usb = new UsbGateway();
        const desc = await usb.connect();
        usbRef.current = usb;
        setDescriptor(desc);
        const gateway = new WireBridgeGateway(usb, desc);
        session = new BridgeSession(gateway, target, {
          pinMap,
          intervalMs: 100,
          runPolicy: { mode: "cycles", n: 2000 },
        });
        await session.startAsync();
        beginPumping(session, gateway);
      }
      sessionRef.current = session;
      setRunning(true);
      toast({
        title: gatewayKind === "virtual" ? "Virtual Gateway online" : "Real hardware online",
        description:
          gatewayKind === "virtual"
            ? `VGW-1 seed ${seed} — the deterministic world is speaking to ${programName}.`
            : `The physical world is speaking to ${programName}.`,
      });
    } catch (e) {
      setError((e as Error).message);
      toast({
        title: "The bridge did not start",
        description: (e as Error).message,
        variant: "destructive",
      });
      stopBridge();
    }
  }, [gatewayKind, seed, pinMap, makeMachine, programName, beginPumping, stopBridge, toast]);

  const runTwinProof = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const p = bridgeTwinProof(session, makeMachine);
    setProof(p);
    toast({
      title: p.match ? "THE PHYSICAL TWIN PROOF HOLDS" : "PROOF FAILED",
      description: p.match
        ? `${p.eventsReplayed} journal events re-executed — the real world's inputs reproduce this chip bit-exactly.`
        : "The journal and the machine disagree — this must never be silent.",
      variant: p.match ? undefined : "destructive",
    });
  }, [makeMachine, toast]);

  const exportSession = useCallback(() => {
    const session = sessionRef.current;
    if (!session) return;
    const gbj = exportGbj(session);
    const blob = new Blob([JSON.stringify(gbj, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gsic21-bridge-${session.descriptor?.gatewayId ?? "session"}.gbj`;
    a.click();
    URL.revokeObjectURL(url);
  }, []);

  const manualActuator = useCallback((gpio: number, value: 0 | 1 | number) => {
    sessionRef.current?.manualWrite(gpio, value);
  }, []);

  const resetRecipe = useCallback(() => {
    setPinMap(BRIDGE_RECIPE.map((m) => ({ ...m })));
  }, []);

  /* --------------------------- pin map editing -------------------------- */
  const updatePin = useCallback((idx: number, patch: Partial<MappedPin>) => {
    setPinMap((prev) => prev.map((m, i) => (i === idx ? { ...m, ...patch } : m)));
  }, []);

  /* ------------------------------ rendering ----------------------------- */
  return (
    <div className="space-y-4">
      {/* ================= gateway + start ================= */}
      <div className="grid gap-4 lg:grid-cols-[1.15fr_1fr]">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-mono text-sm">
              <Cable className="h-4 w-4 text-cyan-400" aria-hidden />
              THE PHYSICAL BRIDGE
            </CardTitle>
            <CardDescription className="font-mono text-[11px]">
              Real sensors feed cloud silicon; cloud silicon answers to real actuators.
              The journal notarizes reality.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-3 gap-2">
              {( [
                { kind: "virtual", label: "VIRTUAL GATEWAY", icon: Waves, hint: "deterministic world, no hardware needed", ok: true },
                { kind: "serial", label: "WEB SERIAL", icon: PlugZap, hint: "real ESP32 / RPi over 115200 8N1", ok: support.serial },
                { kind: "usb", label: "WEBUSB", icon: Usb, hint: "CDC-ACM gateway devices", ok: support.usb },
              ] as const ).map((g) => (
                <button
                  key={g.kind}
                  type="button"
                  disabled={!g.ok || running}
                  onClick={() => setGatewayKind(g.kind)}
                  className={cn(
                    "rounded-md border p-2.5 text-left transition-colors",
                    gatewayKind === g.kind
                      ? "border-cyan-500/60 bg-cyan-500/10"
                      : "border-border bg-zinc-950 hover:border-zinc-700",
                    (!g.ok || running) && "cursor-not-allowed opacity-40"
                  )}
                >
                  <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold tracking-wider text-zinc-200">
                    <g.icon className="h-3.5 w-3.5 text-cyan-400" aria-hidden />
                    {g.label}
                  </div>
                  <div className="mt-1 font-mono text-[9px] leading-tight text-zinc-500">{g.hint}</div>
                  {!g.ok && (
                    <div className="mt-1 font-mono text-[9px] leading-tight text-amber-500">
                      not in this browser
                    </div>
                  )}
                </button>
              ))}
            </div>

            {gatewayKind === "virtual" && (
              <div className="flex items-center gap-3 rounded-md border border-border bg-zinc-950 px-3 py-2">
                <span className="font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                  world seed
                </span>
                <Input
                  type="number"
                  value={seed}
                  min={1}
                  max={99999}
                  disabled={running}
                  onChange={(e) => setSeed(Math.max(1, Math.min(99999, Number(e.target.value) || 1)))}
                  className="h-7 w-24 font-mono text-xs"
                />
                <span className="font-mono text-[10px] text-zinc-500">
                  same seed → the same physical world, forever
                </span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {!running ? (
                <Button
                  onClick={() => void startBridge()}
                  disabled={!validation.ok}
                  className="font-mono"
                  size="sm"
                >
                  <PlugZap className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  START BRIDGE
                </Button>
              ) : (
                <Button onClick={stopBridge} variant="destructive" className="font-mono" size="sm">
                  <XCircle className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                  STOP BRIDGE
                </Button>
              )}
              <Button
                onClick={runTwinProof}
                disabled={!running}
                variant="outline"
                className="font-mono"
                size="sm"
              >
                <Fingerprint className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                PHYSICAL TWIN PROOF
              </Button>
              <Button
                onClick={exportSession}
                disabled={!running}
                variant="outline"
                className="font-mono"
                size="sm"
              >
                <Download className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                EXPORT .GBJ
              </Button>
              <a
                href="/device"
                className="inline-flex items-center rounded-md border border-emerald-600/60 bg-emerald-950/40 px-2.5 py-1.5 font-mono text-[11px] font-semibold text-emerald-300 hover:bg-emerald-900/50"
              >
                DEVICE SHELL PWA (/device) →
              </a>
              <span className="ml-auto font-mono text-[10px] text-zinc-500">
                {programName} · GBP-1/GBP-2
              </span>
            </div>

            {error && (
              <div className="rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 font-mono text-[11px] text-red-300">
                {error}
              </div>
            )}
            {support.hint && gatewayKind !== "virtual" && (
              <div className="font-mono text-[10px] leading-relaxed text-amber-400/90">{support.hint}</div>
            )}
          </CardContent>
        </Card>

        {/* ================= silicon firewall ================= */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-mono text-sm">
              <ShieldCheck className="h-4 w-4 text-emerald-400" aria-hidden />
              THE SILICON FIREWALL
            </CardTitle>
            <CardDescription className="font-mono text-[11px]">
              Typed pins · direction locks · current budget · rate limits · watchdog
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2.5">
            <div className="flex items-center justify-between font-mono text-[11px]">
              <span className="text-zinc-400">mapped load</span>
              <span className={cn("tabular-nums", validation.totalCurrentMa > DEFAULT_SAFETY.totalCurrentBudgetMa ? "text-red-400" : "text-emerald-300")}>
                {validation.totalCurrentMa} mA / {DEFAULT_SAFETY.totalCurrentBudgetMa} mA
              </span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
              <div
                className={cn(
                  "h-full transition-all",
                  currentPct > 100 ? "bg-red-500" : currentPct > 70 ? "bg-amber-400" : "bg-emerald-500"
                )}
                style={{ width: `${Math.min(100, currentPct)}%` }}
              />
            </div>
            {validation.ok ? (
              <div className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> pin map verified — the bridge may start
              </div>
            ) : (
              <div className="space-y-1">
                {validation.diagnostics.slice(0, 4).map((d, i) => (
                  <div key={i} className="flex items-start gap-1.5 font-mono text-[10px] text-red-300">
                    <ShieldAlert className="mt-0.5 h-3 w-3 shrink-0" aria-hidden />
                    <span>
                      <span className="text-red-400">[{d.code}]</span> {d.message}
                    </span>
                  </div>
                ))}
              </div>
            )}
            <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1 font-mono text-[10px] text-zinc-500">
              <span>watchdog · {DEFAULT_SAFETY.watchdogMs / 1000}s → outputs safe</span>
              <span>rate caps · {DEFAULT_SAFETY.maxSamplesPerSecPerPin}/s per pin</span>
              <span>boot-safe · outputs LOW until configured</span>
              <span>journal · sequence + worldHash fold</span>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ================= pin map editor ================= */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm">
            <Radio className="h-4 w-4 text-cyan-400" aria-hidden />
            PIN MAP — virtual pins ⇄ physical GPIO
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            ain level mode spreads a 4-bit reading over IN0..IN3 (little-endian, like PINRB+ANDI) · pwm
            output groups set duty from consecutive OUT pins
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full font-mono text-[11px]">
              <thead>
                <tr className="border-b border-border text-left text-[10px] uppercase tracking-wider text-zinc-500">
                  <th className="pb-1.5 pr-3">virtual</th>
                  <th className="pb-1.5 pr-3">gpio</th>
                  <th className="pb-1.5 pr-3">name</th>
                  <th className="pb-1.5 pr-3">type</th>
                  <th className="pb-1.5 pr-3">mode</th>
                  <th className="pb-1.5 pr-3">bits/threshold</th>
                  <th className="pb-1.5 pr-3">invert</th>
                </tr>
              </thead>
              <tbody>
                {pinMap.map((m, idx) => {
                  const dev = (descriptor ?? VIRTUAL_DESC).pins.find((p) => p.gpio === m.physical);
                  const isInput = m.type === "din" || m.type === "ain";
                  return (
                    <tr key={idx} className="border-b border-border/40">
                      <td className="py-1 pr-3">
                        <Input
                          type="number"
                          value={m.virtual}
                          min={0}
                          max={31}
                          disabled={running}
                          onChange={(e) => updatePin(idx, { virtual: Number(e.target.value) })}
                          className="h-6 w-16 px-1.5 text-xs"
                        />
                      </td>
                      <td className="py-1 pr-3">
                        <select
                          value={m.physical}
                          disabled={running}
                          onChange={(e) => updatePin(idx, { physical: Number(e.target.value) })}
                          className="h-6 rounded-md border border-input bg-zinc-950 px-1.5 text-xs"
                        >
                          {(descriptor ?? VIRTUAL_DESC).pins.map((p) => (
                            <option key={p.gpio} value={p.gpio}>
                              {p.gpio} · {p.name}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="py-1 pr-3 text-zinc-400">
                        {dev ? `${dev.name}${dev.notes ? ` (${dev.notes.split(",")[0]})` : ""}` : "—"}
                      </td>
                      <td className="py-1 pr-3">
                        <Badge
                          variant="outline"
                          className={cn(
                            "font-mono text-[10px]",
                            m.type === "ain" && "border-sky-600/50 text-sky-300",
                            m.type === "din" && "border-teal-600/50 text-teal-300",
                            m.type === "dout" && "border-amber-600/50 text-amber-300",
                            m.type === "pwm" && "border-fuchsia-600/50 text-fuchsia-300"
                          )}
                        >
                          {isInput ? `IN${m.virtual}${m.bits && m.bits > 1 ? `..${m.virtual + m.bits - 1}` : ""}` : `OUT${m.virtual}${m.bits && m.bits > 1 ? `..${m.virtual + m.bits - 1}` : ""}`} ← {m.type}
                        </Badge>
                      </td>
                      <td className="py-1 pr-3">
                        {m.type === "ain" ? (
                          <select
                            value={m.mode ?? "digital"}
                            disabled={running}
                            onChange={(e) => updatePin(idx, { mode: e.target.value as "digital" | "level" })}
                            className="h-6 rounded-md border border-input bg-zinc-950 px-1.5 text-xs"
                          >
                            <option value="digital">digital</option>
                            <option value="level">level</option>
                          </select>
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-1 pr-3">
                        {m.type === "ain" && m.mode === "digital" ? (
                          <Input
                            type="number"
                            value={m.threshold ?? 512}
                            min={1}
                            max={1023}
                            disabled={running}
                            onChange={(e) => updatePin(idx, { threshold: Number(e.target.value) })}
                            className="h-6 w-20 px-1.5 text-xs"
                          />
                        ) : m.type === "ain" || m.type === "pwm" ? (
                          <Input
                            type="number"
                            value={m.bits ?? 1}
                            min={1}
                            max={6}
                            disabled={running}
                            onChange={(e) => updatePin(idx, { bits: Number(e.target.value) })}
                            className="h-6 w-16 px-1.5 text-xs"
                          />
                        ) : (
                          <span className="text-zinc-600">—</span>
                        )}
                      </td>
                      <td className="py-1 pr-3">
                        <input
                          type="checkbox"
                          checked={m.invert === true}
                          disabled={running}
                          onChange={(e) => updatePin(idx, { invert: e.target.checked })}
                          className="h-3.5 w-3.5 accent-cyan-500"
                        />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-2 flex items-center gap-2">
            <Button onClick={resetRecipe} variant="outline" size="sm" className="font-mono" disabled={running}>
              reset to starter recipe
            </Button>
            <span className="font-mono text-[10px] text-zinc-500">
              the VGW-1 reference: POT drives the IN0..IN3 sensor bank · LED bar ← OUT0..OUT3 ·
              relay, buzzer, servo answer on OUT4..OUT9
            </span>
          </div>
        </CardContent>
      </Card>

      {/* ================= the world + the chip ================= */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-mono text-sm">
              <Waves className="h-4 w-4 text-sky-400" aria-hidden />
              THE WORLD {running ? "· LIVE" : ""}
            </CardTitle>
            <CardDescription className="font-mono text-[11px]">
              {gatewayKind === "virtual"
                ? `VGW-1 seed ${seed} — deterministic physics (LCG-driven)`
                : "real hardware — sampled over GBP-1"}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* sensors */}
            <div className="space-y-3">
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span>POT · potentiometer (AIN, GPIO 34)</span>
                  <span className="tabular-nums text-sky-300">{world.pot} / 1023</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full bg-sky-500 transition-all duration-200" style={{ width: `${(world.pot / 1023) * 100}%` }} />
                </div>
              </div>
              <div>
                <div className="mb-1 flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Thermometer className="h-3 w-3" aria-hidden /> TEMP (AIN, GPIO 35)
                  </span>
                  <span className="tabular-nums text-teal-300">
                    {(20 + (world.tempRaw / 1023) * 15).toFixed(1)} °C · raw {world.tempRaw}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full bg-teal-500 transition-all duration-200" style={{ width: `${(world.tempRaw / 1023) * 100}%` }} />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <SensorBit label="BTN · button (IN4)" on={world.btn} />
                <SensorBit label="PIR · motion (IN5)" on={world.pir} />
              </div>
            </div>

            <Separator />

            {/* actuators */}
            <div className="grid grid-cols-2 gap-2">
              <div className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Lightbulb className="h-3 w-3" aria-hidden /> LED · PWM
                  </span>
                  <span className="tabular-nums text-fuchsia-300">{world.ledDuty}/255</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full bg-fuchsia-400 transition-all duration-200" style={{ width: `${(world.ledDuty / 255) * 100}%` }} />
                </div>
                <Button
                  onClick={() => manualActuator(18, world.ledDuty > 127 ? 0 : 255)}
                  disabled={!running}
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-6 w-full font-mono text-[10px]"
                >
                  manual override
                </Button>
              </div>
              <div className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="flex items-center justify-between font-mono text-[10px] text-zinc-400">
                  <span className="flex items-center gap-1">
                    <Gauge className="h-3 w-3" aria-hidden /> SERVO · position
                  </span>
                  <span className="tabular-nums text-amber-300">{Math.round((world.servoPos / 255) * 180)}°</span>
                </div>
                <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-zinc-800">
                  <div className="h-full bg-amber-400 transition-all duration-200" style={{ width: `${(world.servoPos / 255) * 100}%` }} />
                </div>
                <Button
                  onClick={() => manualActuator(22, world.servoPos > 127 ? 0 : 255)}
                  disabled={!running}
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-6 w-full font-mono text-[10px]"
                >
                  manual override
                </Button>
              </div>
              <div className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="flex items-center gap-1.5 font-mono text-[10px]">
                  <Siren className={cn("h-3.5 w-3.5", world.relayOn ? "text-red-400" : "text-zinc-600")} aria-hidden />
                  <span className={world.relayOn ? "text-red-300" : "text-zinc-500"}>
                    RELAY {world.relayOn ? "· CLOSED" : "· open"}
                  </span>
                </div>
                <Button
                  onClick={() => manualActuator(19, world.relayOn ? 0 : 1)}
                  disabled={!running}
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-6 w-full font-mono text-[10px]"
                >
                  manual override
                </Button>
              </div>
              <div className="rounded-md border border-border bg-zinc-950 p-2.5">
                <div className="flex items-center gap-1.5 font-mono text-[10px]">
                  <Activity className={cn("h-3.5 w-3.5", world.buzzOn ? "text-amber-400" : "text-zinc-600")} aria-hidden />
                  <span className={world.buzzOn ? "text-amber-300" : "text-zinc-500"}>
                    BUZZER {world.buzzOn ? "· ON" : "· silent"}
                  </span>
                </div>
                <Button
                  onClick={() => manualActuator(21, world.buzzOn ? 0 : 1)}
                  disabled={!running}
                  variant="outline"
                  size="sm"
                  className="mt-1.5 h-6 w-full font-mono text-[10px]"
                >
                  manual override
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* the chip side */}
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="flex items-center gap-2 font-mono text-sm">
              <Cpu className="h-4 w-4 text-violet-400" aria-hidden />
              THE CHIP ANSWERS
            </CardTitle>
            <CardDescription className="font-mono text-[11px]">
              {programName} — physical inputs journaled, outputs driving the world
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-4 gap-2">
              <Stat label="CYCLE" value={stats ? stats.cycle.toLocaleString() : "—"} />
              <Stat label="EREG nJ" value={stats ? stats.ereg.toLocaleString() : "—"} />
              <Stat label="PUMPS" value={stats ? String(stats.pumps) : "—"} />
              <Stat label="SAMPLES" value={stats ? String(stats.samples) : "—"} />
              <Stat label="PIN EVENTS" value={stats ? String(stats.pinEvents) : "—"} />
              <Stat label="ACTUATIONS" value={stats ? String(stats.outputs) : "—"} />
              <Stat label="GW ms" value={stats ? String(stats.millis) : "—"} />
              <Stat
                label="WATCHDOG"
                value={stats && stats.faults.some((f) => f.startsWith("watchdog")) ? "FIRED" : "fed"}
                warn={stats?.faults.some((f) => f.startsWith("watchdog")) ?? false}
              />
            </div>

            <div>
              <div className="mb-1 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                output word — the chip → the world
              </div>
              <div className="flex flex-wrap gap-1">
                {Array.from({ length: 12 }, (_, i) => {
                  const on = stats ? ((stats.outWord >>> i) & 1) === 1 : false;
                  return (
                    <span
                      key={i}
                      className={cn(
                        "flex h-6 w-9 items-center justify-center rounded-sm border font-mono text-[9px]",
                        on ? "border-violet-500 bg-violet-500/30 text-violet-200" : "border-zinc-800 bg-zinc-950 text-zinc-600"
                      )}
                    >
                      O{i}
                    </span>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-1 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                the physical journal — what the world told the chip
              </div>
              <div className="h-36 overflow-y-auto rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-400">
                {journalTail.length === 0 ? (
                  <span className="text-zinc-600">
                    {running ? "waiting for the world to change…" : "start the bridge to notarize reality"}
                  </span>
                ) : (
                  journalTail.map((l, i) => <div key={i}>{l}</div>)
                )}
              </div>
            </div>

            <div>
              <div className="mb-1 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                serial console — the chip speaks about the world
              </div>
              <pre className="h-20 overflow-y-auto whitespace-pre-wrap rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-emerald-300">
                {txText || "—"}
              </pre>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* ================= the proof ================= */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm">
            <Fingerprint className="h-4 w-4 text-emerald-400" aria-hidden />
            THE PHYSICAL TWIN PROOF
          </CardTitle>
          <CardDescription className="font-mono text-[11px]">
            Re-execute the world's journal on a fresh machine — if the record of reality is honest,
            the attestations match. Edit one bit of history and they never will.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {!proof ? (
            <div className="font-mono text-[11px] text-zinc-500">
              {running
                ? "the bridge is running — press PHYSICAL TWIN PROOF to notarize this session."
                : "start the bridge, let the world speak, then prove it."}
            </div>
          ) : proof.match ? (
            <div className="flex flex-wrap items-center gap-3 rounded-md border border-emerald-800/60 bg-emerald-950/30 px-3 py-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" aria-hidden />
              <div className="font-mono text-[11px] text-emerald-200">
                LOCAL == REPLAY · {proof.eventsReplayed} journal events re-executed · the real world's
                inputs reproduce this chip bit-exactly
              </div>
              <div className="ml-auto font-mono text-[10px] text-zinc-500">
                live {proof.live.stateHash.slice(0, 16)}… · replay {proof.replay.stateHash.slice(0, 16)}…
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-3 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2.5">
              <XCircle className="h-5 w-5 text-red-400" aria-hidden />
              <div className="font-mono text-[11px] text-red-300">
                PROOF FAILED — the journal and the machine disagree (a determinism alarm; this must
                never be silent)
              </div>
            </div>
          )}

          <details className="group mt-3 rounded-md border border-border bg-zinc-950">
            <summary className="cursor-pointer list-none px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500 hover:text-zinc-300">
              <ToggleLeft className="mr-1.5 inline h-3 w-3" aria-hidden />
              REAL HARDWARE — firmware & wiring
            </summary>
            <div className="space-y-2 px-3 pb-3 font-mono text-[10px] leading-relaxed text-zinc-400">
              <p>
                <span className="text-zinc-200">ESP32:</span> flash{" "}
                <code className="text-cyan-300">firmware/esp32-gsic-gateway/gsic-gateway.ino</code>{" "}
                (Arduino, zero libraries), wire POT→34, TEMP→35, BTN→25, PIR→26, LED→18, RELAY→19,
                BUZZ→21, SERVO→22, then pick WEB SERIAL above.
              </p>
              <p>
                <span className="text-zinc-200">Raspberry Pi:</span>{" "}
                <code className="text-cyan-300">python3 firmware/raspberry-pi/gsic_gateway.py</code>{" "}
                — GBP-1 stdio relay, or GSP-1 direct cloud agent:{" "}
                <code className="text-cyan-300">
                  --gsp https://host/api/gsp/v1 --builtin pragati --program p.gasm
                </code>
              </p>
              <p>
                Both firmwares enforce the same Silicon Firewall in device code, and both speak
                byte-identical GBP-1 (verified:{" "}
                <code className="text-cyan-300">bun scripts/test-rpi-gateway.ts</code>).
              </p>
            </div>
          </details>
        </CardContent>
      </Card>
    </div>
  );
}

/* ------------------------------ little parts ----------------------------- */

const VIRTUAL_DESC: GatewayDescriptor = {
  model: "VGW-1",
  firmware: "gsic-vgw 1.0",
  gatewayId: "virtual",
  gbp: 1,
  pins: [
    { gpio: 34, name: "POT", type: "ain", currentMa: 0, notes: "potentiometer 0..1023" },
    { gpio: 35, name: "TEMP", type: "ain", currentMa: 0, notes: "temperature, raw ≈ 512 (25 °C)" },
    { gpio: 25, name: "BTN", type: "din", currentMa: 0, notes: "pushbutton (active high)" },
    { gpio: 26, name: "PIR", type: "din", currentMa: 0, notes: "motion detector (active high)" },
    { gpio: 18, name: "LED", type: "pwm", currentMa: 20, notes: "LED, PWM brightness" },
    { gpio: 19, name: "RELAY", type: "dout", currentMa: 35, notes: "relay module (coil)" },
    { gpio: 21, name: "BUZZ", type: "dout", currentMa: 12, notes: "piezo buzzer" },
    { gpio: 22, name: "SERVO", type: "pwm", currentMa: 5, notes: "servo signal" },
  ],
};

function SensorBit({ label, on }: { label: string; on: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-md border px-2.5 py-2 font-mono text-[10px]",
        on ? "border-emerald-600/60 bg-emerald-950/40 text-emerald-300" : "border-border bg-zinc-950 text-zinc-500"
      )}
    >
      <span className={cn("h-2 w-2 rounded-full", on ? "bg-emerald-400" : "bg-zinc-700")} />
      {label}
    </div>
  );
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <div className="rounded-md border border-border bg-zinc-950 px-2 py-1.5">
      <div className="font-mono text-[9px] uppercase tracking-widest text-zinc-500">{label}</div>
      <div
        className={cn(
          "font-mono text-[13px] font-semibold tabular-nums",
          warn ? "text-red-400" : "text-zinc-100"
        )}
      >
        {value}
      </div>
    </div>
  );
}
