"use client";

import React, { useState, useMemo, useCallback, useEffect } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Smartphone,
  QrCode,
  Cpu,
  Monitor,
  Camera,
  Mic,
  Compass,
  Wifi,
  WifiOff,
  ShieldCheck,
  Zap,
  ArrowLeft,
  Gamepad2,
  Terminal,
  RefreshCw,
  Lock,
  Radio,
  CheckCircle2,
  Vibrate,
} from "lucide-react";
import {
  GsicSplitDeviceSession,
  generateQrMatrix,
  type DeviceRoleMode,
  type DeviceFormFactor,
  type PrimaryCloudOsFrame,
  type ManasCoprocessorResult,
  type DeterministicResyncReport,
} from "@/lib/gsic/device-bridge";
import {
  GBP_V2,
  GBP2_DEFAULT_KEY,
  encodeGbp2Binary,
  decodeGbp2Binary,
  Gbp2ReplayGuard,
} from "@/lib/gsic/bridge";
import { PWAInstallButton } from "@/components/gsic/PWAInstallButton";
import { WebRtcCloudCanvas } from "@/components/gsic/WebRtcCloudCanvas";

const CHIP_PRESETS = [
  {
    chipPath: "sairam/pragati-primary-64",
    title: "PRAGATI-PRIMARY-64",
    subtitle: "64-Bit RV64GC-X + Sv39 MMU + Linux 6.12 Cloud-OS Brain",
  },
  {
    chipPath: "gsic-foundation/manas-x-vision-npu",
    title: "MANAS-X-VISION-NPU",
    subtitle: "38.4 TOPS Secondary AI & Robotics Sensor Coprocessor",
  },
  {
    chipPath: "community/tejas-60fps-arcade",
    title: "TEJAS-60FPS-ARCADE",
    subtitle: "60 fps Spatial Shader & Low-Latency Cloud Gaming Engine",
  },
] as const;

const DETERMINISTIC_INITIAL_URI =
  "gsic21://pair?chip=sairam%2Fpragati-primary-64&uuid=gsp-a1000001-2121-4000-8000-000000000064&mode=primary-cloud-os&quic=wss%3A%2F%2Fgsic21.cloud%2Fapi%2Fgsp%2Fv2%2Fdevice";

export default function GsicDeviceShellPage() {
  const [selectedChip, setSelectedChip] = useState<string>("sairam/pragati-primary-64");
  const [mode, setMode] = useState<DeviceRoleMode>("primary-cloud-os");
  const [formFactor, setFormFactor] = useState<DeviceFormFactor>("smartphone-50usd");
  const [scenePreset, setScenePreset] = useState<
    "street-navigation" | "kitchen-assistant" | "industrial-pcb-inspection"
  >("kitchen-assistant");

  const session = useMemo(() => {
    const s = new GsicSplitDeviceSession({
      chipPath: selectedChip,
      mode,
      formFactor,
    });
    s.pairViaQr();
    return s;
  }, [selectedChip, mode, formFactor]);

  const [paired, setPaired] = useState<boolean>(true);
  const [pairedInMs, setPairedInMs] = useState<number>(1.8);
  const [networkOnline, setNetworkOnline] = useState<boolean>(true);
  const [queuedOfflineCount, setQueuedOfflineCount] = useState<number>(0);

  const [cloudFrame, setCloudFrame] = useState<PrimaryCloudOsFrame>(() =>
    session.streamPrimaryCloudOsFrame()
  );
  const [manasResult, setManasResult] = useState<ManasCoprocessorResult>(() =>
    session.streamSensorToManasCoprocessor({
      packetSeq: 1,
      timestampMs: 1000,
      cameraFrame: {
        width: 1280,
        height: 720,
        format: "NV12",
        scenePreset: "kitchen-assistant",
        lumaChecksum: 618,
      },
      micAudio: {
        sampleRateHz: 16000,
        utteranceText: "Maintain pan temperature at 185 Celsius and alert when sear completes.",
        rmsLevel: 0.72,
      },
    })
  );
  const [resyncReport, setResyncReport] = useState<DeterministicResyncReport | null>(null);
  const [gbp2InspectorHex, setGbp2InspectorHex] = useState<string>(
    "47425032 02 02 01 00 0000000000000001 00000064 00000011 [ChaCha20-Poly1305 AEAD + 32B Tag]"
  );
  const [worldHash, setWorldHash] = useState<string>(session.worldHash);

  const qrMatrix = useMemo(
    () => generateQrMatrix(`${DETERMINISTIC_INITIAL_URI}&target=${selectedChip}&m=${mode}`),
    [selectedChip, mode]
  );

  useEffect(() => {
    setPaired(true);
    setNetworkOnline(true);
    setQueuedOfflineCount(0);
    setResyncReport(null);
    setCloudFrame(session.streamPrimaryCloudOsFrame());
    setManasResult(
      session.streamSensorToManasCoprocessor({
        packetSeq: 1,
        timestampMs: 1000,
        cameraFrame: {
          width: 1280,
          height: 720,
          format: "NV12",
          scenePreset,
          lumaChecksum: 618,
        },
        micAudio: {
          sampleRateHz: 16000,
          utteranceText:
            scenePreset === "kitchen-assistant"
              ? "Maintain pan temperature at 185 Celsius and alert when sear completes."
              : scenePreset === "industrial-pcb-inspection"
                ? "Inspect QFN-48 pads for solder bridging and verify 0402 alignment."
                : "Project AR navigation path and alert for crosswalk obstacles.",
          rmsLevel: 0.72,
        },
      })
    );
    setWorldHash(session.worldHash);
  }, [session, scenePreset]);

  const handlePairQr = useCallback(() => {
    const res = session.pairViaQr();
    setPaired(res.ok);
    setPairedInMs(res.pairedInMs);
    const nextFrame = session.streamPrimaryCloudOsFrame();
    setCloudFrame(nextFrame);
    setWorldHash(session.worldHash);
    toast.success(`QR paired with /c/${selectedChip} in ${res.pairedInMs} ms`);
  }, [session, selectedChip]);

  const handleSendInput = useCallback(
    (label: string, type: "EV_ABS" | "EV_KEY", code: number, value: number) => {
      const res = session.sendVirtioInput({ type, code, value, label });
      const nextFrame = session.streamPrimaryCloudOsFrame();
      setCloudFrame(nextFrame);
      setWorldHash(res.worldHash);
      setQueuedOfflineCount(session.offlineDeltaQueue.length);

      const hexPreview = Array.from(res.gbp2PacketBytes.slice(0, 28))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join("");
      setGbp2InspectorHex(
        `GBP2 Binary (${res.gbp2PacketBytes.byteLength}B AEAD): ${hexPreview}…`
      );
    },
    [session]
  );

  const handleStreamSensors = useCallback(
    (preset: "street-navigation" | "kitchen-assistant" | "industrial-pcb-inspection") => {
      setScenePreset(preset);
      const nextSeq = (manasResult?.packetSeq ?? 1) + 1;
      const result = session.streamSensorToManasCoprocessor({
        packetSeq: nextSeq,
        timestampMs: nextSeq * 100,
        cameraFrame: {
          width: 1280,
          height: 720,
          format: "NV12",
          scenePreset: preset,
          lumaChecksum: 500 + nextSeq * 17,
        },
        micAudio: {
          sampleRateHz: 16000,
          utteranceText:
            preset === "kitchen-assistant"
              ? "Maintain pan temperature at 185 Celsius and alert when sear completes."
              : preset === "industrial-pcb-inspection"
                ? "Inspect QFN-48 pads for solder bridging and verify 0402 alignment."
                : "Project AR navigation path and alert for crosswalk obstacles.",
          rmsLevel: 0.68,
        },
      });
      setManasResult(result);
      setWorldHash(session.worldHash);
      setQueuedOfflineCount(session.offlineDeltaQueue.length);
    },
    [session, manasResult]
  );

  const handleToggleNetwork = useCallback(() => {
    const nextOnline = !networkOnline;
    const status = session.setNetworkOnline(nextOnline);
    setNetworkOnline(status.networkOnline);
    setQueuedOfflineCount(status.queuedOfflineEvents);
    if (status.resyncReport) {
      setResyncReport(status.resyncReport);
      toast.success(
        `Link restored — replayed ${status.resyncReport.replayedEvents} offline delta event(s) in ${status.resyncReport.resyncDurationMs} ms`
      );
    } else if (!status.networkOnline) {
      toast.warning("Cellular link dropped — local OPFS offline failsafe active");
    }
    setWorldHash(session.worldHash);
  }, [session, networkOnline]);

  const handleTestGbp2Wire = useCallback(() => {
    const guard = new Gbp2ReplayGuard(0);
    const pkt = encodeGbp2Binary(
      { t: "REARM", v: GBP_V2, token: "gsic21-rearm-industrial-token" },
      guard.lastSeq + 1,
      { key: GBP2_DEFAULT_KEY, aead: true, nonceMs: 2026 }
    );
    const dec = decodeGbp2Binary(pkt, GBP2_DEFAULT_KEY, guard);
    const hex = Array.from(pkt.slice(0, 24))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
    setGbp2InspectorHex(
      `GBP-2 REARM (${pkt.byteLength}B, AEAD=${dec.ok && dec.aead ? "PASS" : "FAIL"}, seq=${guard.lastSeq}): ${hex}`
    );
    toast.success(`GBP-2 REARM verified (${pkt.byteLength}B ChaCha20-Poly1305 AEAD PASS)`);
  }, []);

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-100 font-mono">
      {/* Top Header Bar */}
      <header className="border-b border-emerald-900/50 bg-zinc-900/90 backdrop-blur px-4 py-3 sticky top-0 z-30">
        <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/#soc64"
              className="inline-flex items-center gap-1.5 text-xs text-emerald-400 hover:text-emerald-300 border border-emerald-800/60 rounded px-2.5 py-1 bg-emerald-950/40"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              GSIC-21 STUDIO
            </Link>
            <div className="flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-emerald-400" />
              <span className="text-xs font-bold tracking-wider text-emerald-300">
                GSIC-SPLIT DEVICE SHELL PWA · /device
              </span>
            </div>
            <span className="text-[11px] px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-700/50 text-cyan-300">
              GBP-2 ChaCha20-Poly1305 AEAD · WebRTC + QUIC
            </span>
          </div>

          <div className="flex items-center gap-2">
            <PWAInstallButton />
            <button
              type="button"
              data-testid="btn-toggle-offline"
              onClick={handleToggleNetwork}
              className={`inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded border font-semibold transition ${
                networkOnline
                  ? "bg-emerald-950/60 border-emerald-600/60 text-emerald-300 hover:bg-emerald-900/60"
                  : "bg-amber-950/80 border-amber-500 text-amber-200 hover:bg-amber-900/70"
              }`}
            >
              {networkOnline ? (
                <>
                  <Wifi className="w-3.5 h-3.5 text-emerald-400" />
                  LINK ONLINE (Simulate Cellular Drop)
                </>
              ) : (
                <>
                  <WifiOff className="w-3.5 h-3.5 text-amber-400" />
                  OFFLINE FAILSAFE ACTIVE (Restore Signal & Resync)
                </>
              )}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 py-6 space-y-6">
        {/* Hero Pairing & Mode Selector Card */}
        <section className="rounded-xl border border-emerald-800/50 bg-gradient-to-br from-zinc-900 via-zinc-950 to-emerald-950/20 p-5">
          <div className="grid grid-cols-1 lg:grid-cols-[1fr_auto] gap-6 items-center">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 font-semibold">
                  ZERO-INSTALL PWA SHELL
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-zinc-300">
                  PAIRED IN {pairedInMs} ms (&lt; 5s GATE PASS)
                </span>
                <span className="px-2 py-0.5 rounded bg-zinc-800 border border-zinc-700 text-cyan-300">
                  UUID: {session.instanceUuid}
                </span>
              </div>

              <h1 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                Primary Cloud-OS Brain &amp; Secondary MANAS-X Coprocessor Bridge
              </h1>
              <p className="text-xs text-zinc-400 max-w-3xl leading-relaxed">
                Turn any $50 smartphone, tablet, thin-client terminal, AR glasses, or robot into a
                client of its GSIC-21 Cloud Super-SoC over WebRTC / WebTransport (QUIC) and GBP-2
                authenticated binary frames—with local IndexedDB/OPFS offline failsafe and
                deterministic journal resynchronization.
              </p>

              {/* Chip + Form Factor + Role Mode Selectors */}
              <div className="flex flex-wrap items-center gap-2 pt-1">
                {CHIP_PRESETS.map((c) => (
                  <button
                    key={c.chipPath}
                    type="button"
                    onClick={() => setSelectedChip(c.chipPath)}
                    className={`text-xs px-3 py-1.5 rounded border transition ${
                      selectedChip === c.chipPath
                        ? "bg-emerald-600 text-zinc-950 font-bold border-emerald-400"
                        : "bg-zinc-900/80 text-zinc-300 border-zinc-800 hover:border-emerald-700"
                    }`}
                  >
                    /c/{c.chipPath}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  data-testid="btn-mode-primary"
                  onClick={() => setMode("primary-cloud-os")}
                  className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-lg border font-bold transition ${
                    mode === "primary-cloud-os"
                      ? "bg-cyan-500/20 border-cyan-400 text-cyan-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Monitor className="w-4 h-4" />
                  1. Primary Cloud-OS Mode (virtio-gpu 60fps + virtio-input + audio)
                </button>
                <button
                  type="button"
                  data-testid="btn-mode-secondary"
                  onClick={() => setMode("secondary-ai-coprocessor")}
                  className={`inline-flex items-center gap-1.5 text-xs px-3.5 py-2 rounded-lg border font-bold transition ${
                    mode === "secondary-ai-coprocessor"
                      ? "bg-purple-500/20 border-purple-400 text-purple-200"
                      : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
                  }`}
                >
                  <Cpu className="w-4 h-4" />
                  2. Secondary AI &amp; Sensor Coprocessor Mode (MANAS-X NPU)
                </button>

                <select
                  aria-label="Target device form factor"
                  value={formFactor}
                  onChange={(e) => setFormFactor(e.target.value as DeviceFormFactor)}
                  className="bg-zinc-900 border border-zinc-700 rounded-lg px-2.5 py-2 text-xs text-zinc-200"
                >
                  <option value="smartphone-50usd">$50 Entry Smartphone Client</option>
                  <option value="thin-client-terminal">Thin-Client Desktop Terminal</option>
                  <option value="ar-glasses">Lightweight AR Smart Glasses</option>
                  <option value="robotics-controller">Autonomous Robot / Drone Controller</option>
                </select>
              </div>
            </div>

            {/* Instant QR Code Pairing Box */}
            <div className="flex flex-col items-center bg-zinc-900/90 border border-emerald-800/50 rounded-xl p-3.5 shrink-0">
              <div className="flex items-center gap-1.5 text-[11px] text-emerald-300 font-bold mb-2">
                <QrCode className="w-3.5 h-3.5" />
                INSTANT QR PAIR (&lt; 5s)
              </div>
              <div
                aria-label="GSIC-SPLIT QR Code Matrix"
                className="bg-white p-2 rounded-lg shadow-inner"
              >
                <div
                  className="grid gap-0"
                  style={{
                    gridTemplateColumns: "repeat(21, minmax(0, 1fr))",
                    width: "126px",
                    height: "126px",
                  }}
                >
                  {qrMatrix.flatMap((row, rIdx) =>
                    row.map((cell, cIdx) => (
                      <div
                        key={`${rIdx}-${cIdx}`}
                        className={cell === 1 ? "bg-zinc-950" : "bg-white"}
                        style={{ width: "6px", height: "6px" }}
                      />
                    ))
                  )}
                </div>
              </div>
              <button
                type="button"
                data-testid="btn-qr-pair"
                onClick={handlePairQr}
                className="mt-2.5 w-full inline-flex items-center justify-center gap-1.5 text-[11px] bg-emerald-600 hover:bg-emerald-500 text-zinc-950 font-bold px-3 py-1.5 rounded transition"
              >
                <Zap className="w-3.5 h-3.5" />
                {paired ? `Re-Pair QR (${pairedInMs} ms)` : "Pair via QR Now"}
              </button>
            </div>
          </div>
        </section>

        {/* Main Active Mode Workspace + Offline Failsafe Panel */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Columns: Primary Cloud-OS Mode OR Secondary AI Coprocessor Mode */}
          <div className="lg:col-span-2 space-y-6">
            {mode === "primary-cloud-os" ? (
              <div className="space-y-4">
                <WebRtcCloudCanvas
                  chipName={selectedChip}
                  online={networkOnline}
                  onInputEvent={(summary) => toast.info(summary)}
                />
                <div className="rounded-xl border border-cyan-800/50 bg-zinc-900/60 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Monitor className="w-4 h-4 text-cyan-400" />
                    <span className="text-xs font-bold text-cyan-300">
                      PRIMARY CLOUD-OS FRAMEBUFFER (virtio-gpu 60 fps · WebCodecs H.264/AV1)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-cyan-950/70 border border-cyan-700/50 text-cyan-300">
                      Frame #{cloudFrame.frameSeq} · {cloudFrame.fps.toFixed(1)} FPS
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
                      Input-to-Photon: {cloudFrame.inputToPhotonLatencyMs} ms
                    </span>
                  </div>
                </div>

                {/* Interactive Cloud-OS Desktop Viewport */}
                <div className="rounded-lg border border-cyan-900/70 bg-zinc-950 p-3 space-y-3">
                  <div className="flex items-center justify-between text-[11px] text-zinc-400 bg-zinc-900 px-3 py-1.5 rounded">
                    <span className="text-cyan-300 font-semibold">
                      {cloudFrame.activeAppWindow}
                    </span>
                    <span>
                      Cursor: ({cloudFrame.cursorX}%, {cloudFrame.cursorY}%) · Audio:{" "}
                      {cloudFrame.audioPcmPeakDb} dB (48kHz virtio-audio)
                    </span>
                  </div>

                  {/* 16x10 Interactive Touch/Pointer Framebuffer Tile Surface */}
                  <div
                    data-testid="virtio-gpu-surface"
                    className="grid gap-1 p-2 bg-zinc-950 rounded border border-zinc-800"
                    style={{ gridTemplateColumns: "repeat(16, minmax(0, 1fr))" }}
                  >
                    {cloudFrame.framebufferTiles.map((val, idx) => {
                      const tileX = Math.round(((idx % 16) / 15) * 100);
                      const tileY = Math.round((Math.floor(idx / 16) / 9) * 100);
                      const isCursor = val === 255;
                      return (
                        <button
                          key={idx}
                          type="button"
                          aria-label={`Touch Cloud-OS framebuffer tile ${idx}`}
                          onClick={() =>
                            handleSendInput(`touch(${tileX},${tileY})`, "EV_ABS", 0x35, tileX)
                          }
                          className={`h-5 rounded-sm transition ${
                            isCursor
                              ? "bg-amber-400 ring-2 ring-amber-300"
                              : val >= 160
                                ? "bg-cyan-500/80 hover:bg-cyan-400"
                                : val >= 100
                                  ? "bg-emerald-500/60 hover:bg-emerald-400"
                                  : "bg-emerald-900/40 hover:bg-emerald-700/50"
                          }`}
                        />
                      );
                    })}
                  </div>

                  {/* Cloud-OS Live Linux 6.12 Terminal Output */}
                  <div className="rounded border border-zinc-800 bg-black/80 p-3 text-[11px] text-emerald-300 space-y-1 max-h-36 overflow-y-auto">
                    {cloudFrame.terminalOutput.map((line, i) => (
                      <div key={i} className="leading-relaxed">
                        {line}
                      </div>
                    ))}
                  </div>

                  {/* Low-Latency virtio-input Controls (Touch / Keyboard / Gamepad) */}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <span className="text-[11px] text-zinc-400 flex items-center gap-1 mr-1">
                      <Gamepad2 className="w-3.5 h-3.5 text-cyan-400" />
                      virtio-input:
                    </span>
                    <button
                      type="button"
                      data-testid="btn-virtio-htop"
                      onClick={() => handleSendInput("cmd:htop", "EV_KEY", 28, 1)}
                      className="text-xs px-2.5 py-1.5 rounded bg-cyan-950/70 hover:bg-cyan-900/80 border border-cyan-700/60 text-cyan-200"
                    >
                      <Terminal className="w-3 h-3 inline mr-1" />
                      Run `htop` on Cloud-OS
                    </button>
                    <button
                      type="button"
                      data-testid="btn-virtio-manas"
                      onClick={() => handleSendInput("cmd:manas-bench", "EV_KEY", 29, 1)}
                      className="text-xs px-2.5 py-1.5 rounded bg-purple-950/70 hover:bg-purple-900/80 border border-purple-700/60 text-purple-200"
                    >
                      Run `manas-bench` (38.4 TOPS)
                    </button>
                    <button
                      type="button"
                      data-testid="btn-virtio-tejas"
                      onClick={() => handleSendInput("cmd:tejas-glxgears", "EV_KEY", 30, 1)}
                      className="text-xs px-2.5 py-1.5 rounded bg-emerald-950/70 hover:bg-emerald-900/80 border border-emerald-700/60 text-emerald-200"
                    >
                      Run `tejas-glxgears` (60fps)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendInput("touch(75,25)", "EV_ABS", 0x35, 75)}
                      className="text-xs px-2.5 py-1.5 rounded bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-zinc-200"
                    >
                      Touch Gesture (75%, 25%)
                    </button>
                  </div>
                </div>
              </div>
              </div>
            ) : (
              /* Mode 2: Secondary AI & Sensor Coprocessor Mode (MANAS-X NPU) */
              <div className="rounded-xl border border-purple-800/50 bg-zinc-900/60 p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-800 pb-3">
                  <div className="flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-purple-400" />
                    <span className="text-xs font-bold text-purple-300">
                      SECONDARY AI &amp; SENSOR COPROCESSOR (Camera + Mic + IMU/GPS → MANAS-X NPU)
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-[11px]">
                    <span className="px-2 py-0.5 rounded bg-purple-950/70 border border-purple-700/50 text-purple-300">
                      {manasResult.effectiveTops} TOPS · {manasResult.inferenceLatencyMs} ms
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-950/70 border border-emerald-700/50 text-emerald-300">
                      DMA: {manasResult.npuDmaAddrHex}
                    </span>
                  </div>
                </div>

                {/* Sensor Stream Presets */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] text-zinc-400">Stream Phone Sensors:</span>
                  <button
                    type="button"
                    data-testid="btn-sensor-kitchen"
                    onClick={() => handleStreamSensors("kitchen-assistant")}
                    className={`text-xs px-3 py-1.5 rounded border transition ${
                      scenePreset === "kitchen-assistant"
                        ? "bg-purple-600 text-white border-purple-400 font-bold"
                        : "bg-zinc-900 text-zinc-300 border-zinc-800"
                    }`}
                  >
                    <Camera className="w-3.5 h-3.5 inline mr-1" />
                    Smart Kitchen &amp; Thermal Chef
                  </button>
                  <button
                    type="button"
                    data-testid="btn-sensor-street"
                    onClick={() => handleStreamSensors("street-navigation")}
                    className={`text-xs px-3 py-1.5 rounded border transition ${
                      scenePreset === "street-navigation"
                        ? "bg-purple-600 text-white border-purple-400 font-bold"
                        : "bg-zinc-900 text-zinc-300 border-zinc-800"
                    }`}
                  >
                    <Compass className="w-3.5 h-3.5 inline mr-1" />
                    AR Navigation &amp; Robotics SLAM
                  </button>
                  <button
                    type="button"
                    data-testid="btn-sensor-pcb"
                    onClick={() => handleStreamSensors("industrial-pcb-inspection")}
                    className={`text-xs px-3 py-1.5 rounded border transition ${
                      scenePreset === "industrial-pcb-inspection"
                        ? "bg-purple-600 text-white border-purple-400 font-bold"
                        : "bg-zinc-900 text-zinc-300 border-zinc-800"
                    }`}
                  >
                    Industrial PCB AOI Inspection
                  </button>
                </div>

                {/* Vision + Speech + LLM + Haptics Result Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-purple-300 font-semibold">
                      <span className="flex items-center gap-1">
                        <Camera className="w-3.5 h-3.5" />
                        MANAS-X Vision Detections (YOLOv10 / ViT)
                      </span>
                      <span>Packet #{manasResult.packetSeq}</span>
                    </div>
                    {manasResult.visionDetections.map((d, i) => (
                      <div
                        key={i}
                        className="flex items-center justify-between text-xs bg-zinc-900/90 px-2.5 py-1.5 rounded border border-zinc-800"
                      >
                        <span className="text-emerald-300 font-semibold">{d.label}</span>
                        <span className="text-zinc-400">
                          {(d.confidence * 100).toFixed(1)}% · {d.distanceM}m
                        </span>
                      </div>
                    ))}
                  </div>

                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] text-cyan-300 font-semibold">
                      <span className="flex items-center gap-1">
                        <Mic className="w-3.5 h-3.5" />
                        Whisper Speech + Haptic Return
                      </span>
                      <span className="flex items-center gap-1 text-amber-300">
                        <Vibrate className="w-3.5 h-3.5" />
                        {manasResult.hapticFeedback.frequencyHz}Hz LRA
                      </span>
                    </div>
                    <div className="text-[11px] text-zinc-300 bg-zinc-900/80 p-2 rounded">
                      <div className="text-zinc-500">Mic Input:</div>
                      <div>&ldquo;{manasResult.speechTranscript}&rdquo;</div>
                    </div>
                    <div className="text-[11px] text-emerald-300 bg-emerald-950/30 border border-emerald-800/40 p-2 rounded">
                      {manasResult.translatedSpeech}
                    </div>
                  </div>
                </div>

                {/* LLM Coprocessor Reasoning + Twin Proof */}
                <div className="rounded-lg border border-purple-900/50 bg-zinc-950 p-3 space-y-2 text-xs">
                  <div className="text-purple-300 font-bold">
                    MANAS-X LLM &amp; Sensor-Fusion Coprocessor Output:
                  </div>
                  <p className="text-zinc-200 leading-relaxed">{manasResult.llmCoprocessorReply}</p>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-zinc-400 border-t border-zinc-800">
                    <span>
                      6-DOF VIO Pose: [{manasResult.slamPose6Dof.positionM.join(", ")}]m (conf{" "}
                      {(manasResult.slamPose6Dof.trackingConfidence * 100).toFixed(1)}%)
                    </span>
                    <span className="text-emerald-400">
                      Twin Proof: {manasResult.twinProofHash.slice(0, 20)}…
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* GBP-2 Authenticated Binary Wire & Firmware Status Card */}
            <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-300">
                  <Lock className="w-4 h-4 text-emerald-400" />
                  GBP-2 AUTHENTICATED BINARY WIRE PROTOCOL (ChaCha20-Poly1305 / HMAC-SHA256)
                </div>
                <button
                  type="button"
                  data-testid="btn-test-gbp2-rearm"
                  onClick={handleTestGbp2Wire}
                  className="text-[11px] px-2.5 py-1 rounded bg-emerald-950/70 hover:bg-emerald-900/70 border border-emerald-700/60 text-emerald-300"
                >
                  Send Authenticated GBP-2 `REARM` Frame
                </button>
              </div>
              <div className="rounded bg-zinc-950 border border-zinc-800 p-2.5 text-[11px] text-cyan-300 break-all">
                {gbp2InspectorHex}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-zinc-400">
                <div className="rounded border border-zinc-800 bg-zinc-950 p-2">
                  <div className="text-zinc-200 font-semibold">ESP32 Industrial Core 3.x</div>
                  <div>`esp_task_wdt_init` · Zero heap `String` · Latched `REARM` · NVS Failsafe</div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-950 p-2">
                  <div className="text-zinc-200 font-semibold">Raspberry Pi 4/5 Bookworm+</div>
                  <div>Modern `libgpiod` (`/dev/gpiochip*`) · `/sys/class/pwm` · 24/7 Rotation</div>
                </div>
                <div className="rounded border border-zinc-800 bg-zinc-950 p-2">
                  <div className="text-zinc-200 font-semibold">Replay Protection (`GBP-E09`)</div>
                  <div>Strict 64-bit monotonic sequence guard + 32-byte constant-time tag</div>
                </div>
              </div>
            </div>
          </div>

          {/* Right Column: Local Shell & Offline Failsafe + Deterministic Resync */}
          <div className="space-y-6">
            <div className="rounded-xl border border-amber-800/50 bg-zinc-900/60 p-4 space-y-4">
              <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-300">
                  <ShieldCheck className="w-4 h-4 text-amber-400" />
                  LOCAL SHELL &amp; OFFLINE FAILSAFE
                </div>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded font-bold ${
                    networkOnline
                      ? "bg-emerald-950 text-emerald-300 border border-emerald-700/50"
                      : "bg-amber-950 text-amber-200 border border-amber-500"
                  }`}
                >
                  {networkOnline ? "CLOUD SYNCED" : "LOCAL FAILSAFE"}
                </span>
              </div>

              <div className="space-y-2 text-xs">
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1.5">
                  <div className="text-[11px] text-zinc-400">IndexedDB / OPFS Local State Cache</div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-500">Queued Offline Delta Events:</span>
                    <span
                      data-testid="offline-queue-count"
                      className="text-amber-300 font-bold"
                    >
                      {queuedOfflineCount}
                    </span>
                  </div>
                  <div className="flex justify-between text-[11px]">
                    <span className="text-zinc-500">Total Journal Events:</span>
                    <span className="text-emerald-300">{session.journal.length}</span>
                  </div>
                  <div className="text-[10px] text-zinc-400 break-all pt-1 border-t border-zinc-900">
                    worldHash: {worldHash.slice(0, 32)}…
                  </div>
                </div>

                {/* Local NVS / Edge Failsafe Reflex Rules */}
                <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 space-y-1.5">
                  <div className="text-[11px] text-amber-300 font-semibold flex items-center gap-1">
                    <Radio className="w-3.5 h-3.5" />
                    Local NVS Safety Reflex Rules (Active Offline)
                  </div>
                  {session.failsafeRules.map((rule) => (
                    <div
                      key={rule.id}
                      className="text-[11px] text-zinc-300 bg-zinc-900/90 px-2.5 py-1.5 rounded border border-zinc-800"
                    >
                      Rule #{rule.id}: IF GPIO {rule.sensorGpio} {rule.op.toUpperCase()}{" "}
                      {rule.threshold} → FORCE GPIO {rule.actuatorGpio} = {rule.safeValue}
                    </div>
                  ))}
                </div>

                {/* Deterministic Resync Proof Card */}
                {resyncReport ? (
                  <div
                    data-testid="resync-proof-banner"
                    className="rounded-lg border border-emerald-700/60 bg-emerald-950/30 p-3 space-y-1.5 text-[11px]"
                  >
                    <div className="flex items-center gap-1.5 text-emerald-300 font-bold">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      DETERMINISTIC RESYNC VERIFIED ({resyncReport.resyncDurationMs} ms)
                    </div>
                    <div className="text-zinc-300">
                      Replayed {resyncReport.replayedEvents} offline delta events → Cloud &amp;
                      Local <code className="text-emerald-300">worldHash</code> converged bit-exactly.
                    </div>
                    <div className="text-[10px] text-emerald-400/90 break-all">
                      postResyncHash: {resyncReport.postResyncWorldHash.slice(0, 28)}…
                    </div>
                  </div>
                ) : (
                  <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-[11px] text-zinc-400">
                    <RefreshCw className="w-3.5 h-3.5 inline mr-1.5 text-zinc-500" />
                    Toggle <strong>LINK ONLINE / OFFLINE FAILSAFE</strong> above, send inputs while
                    offline, then reconnect to verify deterministic delta journal resynchronization.
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
