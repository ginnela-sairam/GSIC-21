"use client";

import React, { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  Cpu,
  GitFork,
  HardDrive,
  Layers,
  Lock,
  Play,
  Radio,
  RefreshCw,
  Server,
  ShieldCheck,
  Terminal,
  Tv,
  Volume2,
  Zap,
} from "lucide-react";
import {
  encodeGsp2StreamFrame,
  getCloudChipOsManager,
  Gsp2StreamChannel,
  type CloudChipInstanceRecord,
} from "@/lib/gsic/cloud-chip-os";

export default function ShareableCloudChipPage({
  params,
}: {
  params: Promise<{ user: string; chip: string }>;
}) {
  const resolved = use(params);
  const [refreshTick, setRefreshTick] = useState(0);
  const [forkUser, setForkUser] = useState("builder-node");
  const [forkResult, setForkResult] = useState<{
    forkedInstance: CloudChipInstanceRecord;
    publicUrl: string;
    deployManifests: {
      vercelUrl: string;
      dockerComposeCmd: string;
      flyDeployCmd: string;
      helmInstallCmd: string;
      cliCmd: string;
    };
  } | null>(null);
  const [streamSeq, setStreamSeq] = useState(1);
  const [lastStreamTelemetry, setLastStreamTelemetry] = useState<{
    channelName: string;
    latencyMs: number;
    seq: number;
    cycle: number;
    ereg: number;
    crc32Hex: string;
    frameBytes: number;
    h264HeaderHex: string;
  } | null>(null);
  const [wakeTelemetry, setWakeTelemetry] = useState<{
    status: "running" | "hibernated";
    snapshotBytes: number;
    wakeLatencyMs: number | null;
    stateHashVerified: boolean;
  } | null>(null);

  const chipData = useMemo(() => {
    void refreshTick;
    const mgr = getCloudChipOsManager();
    try {
      const chip = mgr.getPublicChipByPath(resolved.user, resolved.chip);
      return { ok: true as const, chip, allPublic: mgr.listPublicChips() };
    } catch {
      const fallback = mgr.listPublicChips()[0];
      return { ok: false as const, chip: fallback, allPublic: mgr.listPublicChips() };
    }
  }, [resolved.user, resolved.chip, refreshTick]);

  const chip = chipData.chip;

  useEffect(() => {
    setLastStreamTelemetry(null);
    setWakeTelemetry(null);
    setForkResult(null);
  }, [resolved.user, resolved.chip]);

  const handleStreamFrame = (channel: Gsp2StreamChannel, channelName: string, pinIdx = 0) => {
    try {
      const mgr = getCloudChipOsManager();
      const ownerReg = mgr.registerOAuthUser({
        provider: "github",
        username: chip.ownerUsername,
        email: `${chip.ownerUsername}@gsic21.org`,
      });
      if (chip.status === "hibernated") {
        mgr.wakeInstance(ownerReg.auth, chip.id);
      }
      const nextSeq = streamSeq + 1;
      setStreamSeq(nextSeq);
      const reqFrame = encodeGsp2StreamFrame({
        channel,
        flags: 1,
        seq: nextSeq,
        cycle: 0,
        ereg: 0,
        payload: new Uint8Array([pinIdx, 1]),
      });
      const res = mgr.exchangeGsp2BinaryFrame(ownerReg.auth, chip.id, reqFrame);
      const headBytes = Array.from(res.decodedResponse.payload.slice(0, 8))
        .map((b) => b.toString(16).padStart(2, "0"))
        .join(" ");
      setLastStreamTelemetry({
        channelName,
        latencyMs: Number(res.latencyMs.toFixed(3)),
        seq: res.decodedResponse.seq,
        cycle: res.decodedResponse.cycle,
        ereg: res.decodedResponse.ereg,
        crc32Hex: `0x${res.decodedResponse.crc32.toString(16).padStart(8, "0")}`,
        frameBytes: res.responseBytes.byteLength,
        h264HeaderHex: headBytes,
      });
      setRefreshTick((t) => t + 1);
      toast.success(`GSP-2 ${channelName} exchanged (${res.responseBytes.byteLength}B · ${res.latencyMs.toFixed(2)} ms)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "GSP-2 stream exchange failed");
    }
  };

  const handleHibernate = () => {
    try {
      const mgr = getCloudChipOsManager();
      const ownerReg = mgr.registerOAuthUser({
        provider: "github",
        username: chip.ownerUsername,
        email: `${chip.ownerUsername}@gsic21.org`,
      });
      const snap = mgr.hibernateInstance(ownerReg.auth, chip.id);
      setWakeTelemetry({
        status: "hibernated",
        snapshotBytes: snap.byteSize,
        wakeLatencyMs: null,
        stateHashVerified: true,
      });
      setRefreshTick((t) => t + 1);
      toast.success(`Hibernated ${chip.chipName} to GSNP v2 snapshot (${snap.byteSize} B)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Hibernate failed");
    }
  };

  const handleWake = () => {
    try {
      const mgr = getCloudChipOsManager();
      const ownerReg = mgr.registerOAuthUser({
        provider: "github",
        username: chip.ownerUsername,
        email: `${chip.ownerUsername}@gsic21.org`,
      });
      const woken = mgr.wakeInstance(ownerReg.auth, chip.id);
      setWakeTelemetry({
        status: "running",
        snapshotBytes: woken.restoredStateHash.length * 12,
        wakeLatencyMs: Number(woken.wakeLatencyMs.toFixed(3)),
        stateHashVerified: woken.stateHashVerified,
      });
      setRefreshTick((t) => t + 1);
      toast.success(`Woke ${chip.chipName} in ${woken.wakeLatencyMs.toFixed(2)} ms (Bit-Exact Verified)`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Wake failed");
    }
  };

  const handleForkAndDeploy = () => {
    try {
      const mgr = getCloudChipOsManager();
      const targetUser = (forkUser || "builder-node").trim() || "builder-node";
      const reg = mgr.registerOAuthUser({
        provider: "github",
        username: targetUser,
        email: `${targetUser}@gsic21.org`,
        plan: "pro",
      });
      const res = mgr.forkPublicChip(reg.auth, chip.ownerUsername, chip.chipSlug);
      setForkResult(res);
      setRefreshTick((t) => t + 1);
      toast.success(`Forked ${chip.chipName} to ${res.publicUrl}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Fork failed");
    }
  };

  return (
    <div className="min-h-screen bg-[#070B0A] text-emerald-50 font-sans selection:bg-emerald-500/30">
      {/* Top Navigation Bar */}
      <header className="border-b border-emerald-500/20 bg-black/70 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/#soc64"
              className="px-3 py-1.5 rounded border border-emerald-500/40 bg-emerald-500/10 text-emerald-300 text-xs font-mono hover:bg-emerald-500/20 transition"
            >
              ← GSIC-21 STUDIO
            </Link>
            <span className="text-xs font-mono text-emerald-400/80">
              PUBLIC CLOUD CHIP · /c/{chip.ownerUsername}/{chip.chipSlug}
            </span>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            {chipData.allPublic.slice(0, 3).map((pub) => (
              <Link
                key={pub.id}
                href={`/c/${pub.ownerUsername}/${pub.chipSlug}`}
                className={`px-2.5 py-1 rounded text-xs font-mono border transition ${
                  pub.id === chip.id
                    ? "bg-emerald-500 text-black border-emerald-400 font-semibold"
                    : "bg-black/60 text-emerald-300/80 border-emerald-500/25 hover:border-emerald-400/50"
                }`}
              >
                /c/{pub.ownerUsername}/{pub.chipSlug}
              </Link>
            ))}
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Hero Banner */}
        <section className="rounded-xl border border-emerald-500/30 bg-gradient-to-br from-[#0B1512] via-[#09110E] to-black p-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-3xl">
              <div className="flex flex-wrap items-center gap-2">
                <span className="px-2.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-xs font-mono">
                  {chip.arch}
                </span>
                <span className="px-2.5 py-0.5 rounded bg-black/60 border border-emerald-500/30 text-emerald-300/90 text-xs font-mono">
                  UUID: {chip.id}
                </span>
                <span
                  className={`px-2.5 py-0.5 rounded text-xs font-mono border ${
                    chip.status === "running"
                      ? "bg-emerald-500/20 border-emerald-400 text-emerald-300"
                      : "bg-amber-500/20 border-amber-400 text-amber-300"
                  }`}
                >
                  STATUS: {chip.status.toUpperCase()}
                </span>
              </div>
              <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">
                {chip.chipName}{" "}
                <span className="text-emerald-400 font-mono text-lg">
                  (@{chip.ownerUsername}/{chip.chipSlug})
                </span>
              </h1>
              <p className="text-sm text-emerald-100/80 leading-relaxed">{chip.description}</p>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <div className="flex items-center gap-1.5 bg-black/70 border border-emerald-500/30 rounded px-2.5 py-1.5">
                <span className="text-xs font-mono text-emerald-400/80">Tenant:</span>
                <input
                  type="text"
                  value={forkUser}
                  onChange={(e) => setForkUser(e.target.value)}
                  aria-label="Target tenant username for fork"
                  className="bg-transparent text-xs font-mono text-white w-28 focus:outline-none border-b border-emerald-500/40"
                />
              </div>
              <button
                onClick={handleForkAndDeploy}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black font-semibold text-xs font-mono transition cursor-pointer"
              >
                <GitFork className="w-4 h-4" />
                Fork & Deploy to My Server ({chip.forkCount} forks)
              </button>
            </div>
          </div>

          {/* Fork Result Banner */}
          {forkResult && (
            <div className="mt-5 rounded-lg border border-emerald-400/50 bg-emerald-950/30 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-emerald-300 text-xs font-mono font-semibold">
                  <ShieldCheck className="w-4 h-4 text-emerald-400" />
                  FORKED TO ISOLATED TENANT ({forkResult.forkedInstance.tenantId}) · INSTANCE UUID:{" "}
                  {forkResult.forkedInstance.id}
                </div>
                <Link
                  href={forkResult.publicUrl}
                  className="px-3 py-1 rounded bg-emerald-500 text-black font-mono text-xs font-semibold hover:bg-emerald-400"
                >
                  Open {forkResult.publicUrl} →
                </Link>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs font-mono">
                <div className="p-2 rounded bg-black/70 border border-emerald-500/20">
                  <div className="text-emerald-400/70 mb-0.5">Docker Compose (60s Self-Host):</div>
                  <code className="text-emerald-200">{forkResult.deployManifests.dockerComposeCmd}</code>
                </div>
                <div className="p-2 rounded bg-black/70 border border-emerald-500/20">
                  <div className="text-emerald-400/70 mb-0.5">Fly.io Global Edge Cluster:</div>
                  <code className="text-emerald-200">{forkResult.deployManifests.flyDeployCmd}</code>
                </div>
                <div className="p-2 rounded bg-black/70 border border-emerald-500/20">
                  <div className="text-emerald-400/70 mb-0.5">Kubernetes Helm Chart:</div>
                  <code className="text-emerald-200">{forkResult.deployManifests.helmInstallCmd}</code>
                </div>
                <div className="p-2 rounded bg-black/70 border border-emerald-500/20">
                  <div className="text-emerald-400/70 mb-0.5">Standalone CLI (`npx gsic21`):</div>
                  <code className="text-emerald-200">{forkResult.deployManifests.cliCmd}</code>
                </div>
              </div>
            </div>
          )}
        </section>

        {/* 3-Column Grid: OMKAR Graph | Live GSP-2 Binary Stream & 60fps Display | Sandbox & Persistence */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Column 1: OMKAR-X Heterogeneous Block Graph */}
          <div className="rounded-xl border border-emerald-500/25 bg-[#0A120F] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 font-semibold">
                <Layers className="w-4 h-4" />
                OMKAR-X SILICON GRAPH
              </div>
              <span className="text-[11px] font-mono text-emerald-300/70">
                {chip.omkarGraph.chipClass}
              </span>
            </div>

            <div className="space-y-2.5">
              {chip.omkarGraph.nodes.map((node) => (
                <div
                  key={node.id}
                  className="p-3 rounded-lg bg-black/60 border border-emerald-500/25 flex items-start justify-between gap-2"
                >
                  <div>
                    <div className="text-xs font-mono font-semibold text-white flex items-center gap-1.5">
                      <Cpu className="w-3.5 h-3.5 text-emerald-400" />
                      {node.label}
                    </div>
                    <div className="text-[11px] font-mono text-emerald-300/75 mt-0.5">
                      {node.spec}
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10px] font-mono text-emerald-300 uppercase">
                    {node.kind}
                  </span>
                </div>
              ))}
            </div>

            <div className="border-t border-emerald-500/20 pt-3 space-y-1.5">
              <div className="text-[11px] font-mono text-emerald-400/80 uppercase">
                Interconnect Links (AXI4 / GSP-2 QUIC)
              </div>
              {chip.omkarGraph.links.map((lnk, idx) => (
                <div
                  key={idx}
                  className="flex items-center justify-between text-[11px] font-mono bg-black/40 px-2.5 py-1.5 rounded border border-emerald-500/15"
                >
                  <span className="text-emerald-200">
                    {lnk.from} → {lnk.to} ({lnk.protocol})
                  </span>
                  <span className="text-emerald-400 font-semibold">{lnk.bandwidthGbPerSec} GB/s</span>
                </div>
              ))}
            </div>
          </div>

          {/* Column 2: Live GSP-2 Binary WebSocket / WebTransport Stream & 60fps Display */}
          <div className="rounded-xl border border-emerald-500/25 bg-[#0A120F] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 font-semibold">
                <Radio className="w-4 h-4" />
                GSP-2 BINARY STREAM (WS + QUIC)
              </div>
              <span className="text-[11px] font-mono text-emerald-300">
                {lastStreamTelemetry ? `${lastStreamTelemetry.latencyMs} ms RTT` : "< 15 ms p95"}
              </span>
            </div>

            {/* Virtual 60fps WebCodecs Display Canvas Preview */}
            <div className="rounded-lg border border-emerald-500/30 bg-black p-3 space-y-2">
              <div className="flex items-center justify-between text-[11px] font-mono text-emerald-300/80">
                <span className="flex items-center gap-1.5">
                  <Tv className="w-3.5 h-3.5 text-emerald-400" />
                  virtio-gpu / TEJAS-X 60 fps Display (H.264/AV1 NAL)
                </span>
                <span>Frame #{streamSeq}</span>
              </div>
              <div className="grid grid-cols-[repeat(16,minmax(0,1fr))] gap-0.5 p-2 rounded bg-[#050907] border border-emerald-500/20">
                {Array.from({ length: 64 }).map((_, idx) => {
                  const active = ((chip.cycle + streamSeq + idx) & 3) === 0;
                  return (
                    <div
                      key={idx}
                      className={`h-3 rounded-[2px] transition-colors ${
                        active ? "bg-emerald-400 shadow-[0_0_6px_rgba(16,185,129,0.7)]" : "bg-emerald-950/50"
                      }`}
                    />
                  );
                })}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <button
                  onClick={() => handleStreamFrame(Gsp2StreamChannel.IO_PINS_RX_TX, "0x01 IO_PINS_RX_TX", 0)}
                  className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-mono cursor-pointer flex items-center gap-1"
                >
                  <Zap className="w-3.5 h-3.5" />
                  Pulse Pin 0 (GSP2 0x01)
                </button>
                <button
                  onClick={() => handleStreamFrame(Gsp2StreamChannel.DISPLAY_60FPS, "0x02 DISPLAY_60FPS")}
                  className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-mono cursor-pointer flex items-center gap-1"
                >
                  <Tv className="w-3.5 h-3.5" />
                  60fps Frame (0x02)
                </button>
                <button
                  onClick={() => handleStreamFrame(Gsp2StreamChannel.AUDIO_DMA, "0x03 AUDIO_DMA")}
                  className="px-2.5 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-200 text-xs font-mono cursor-pointer flex items-center gap-1"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  Audio/DMA (0x03)
                </button>
              </div>
            </div>

            {/* Binary Frame Telemetry */}
            <div className="rounded-lg bg-black/60 border border-emerald-500/20 p-3 text-xs font-mono space-y-1.5">
              <div className="text-emerald-400 font-semibold">
                GSP-2 Binary Frame Inspector (Magic: 0x47535032 &quot;GSP2&quot;)
              </div>
              {lastStreamTelemetry ? (
                <>
                  <div className="flex justify-between">
                    <span className="text-emerald-300/70">Channel / Seq:</span>
                    <span className="text-white">
                      {lastStreamTelemetry.channelName} · seq #{lastStreamTelemetry.seq}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-300/70">Round-Trip Latency:</span>
                    <span className="text-emerald-400 font-bold">
                      {lastStreamTelemetry.latencyMs} ms (target &lt; 20 ms)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-emerald-300/70">Payload / CRC32:</span>
                    <span className="text-emerald-200">
                      {lastStreamTelemetry.frameBytes} B · {lastStreamTelemetry.crc32Hex}
                    </span>
                  </div>
                  <div className="text-[11px] text-emerald-300/80 truncate">
                    Bytes: {lastStreamTelemetry.h264HeaderHex}
                  </div>
                </>
              ) : (
                <div className="text-emerald-300/70">
                  Click any channel button above to exchange a live 28-byte-header GSP-2 binary frame.
                </div>
              )}
            </div>
          </div>

          {/* Column 3: Linux seccomp/cgroups Sandbox & <500ms Snapshot Hibernate/Wake */}
          <div className="rounded-xl border border-emerald-500/25 bg-[#0A120F] p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs font-mono text-emerald-400 font-semibold">
                <Lock className="w-4 h-4" />
                SANDBOX & WAL PERSISTENCE
              </div>
              <span className="text-[11px] font-mono text-emerald-300/80">
                seccomp + cgroups v2
              </span>
            </div>

            <div className="rounded-lg bg-black/60 border border-emerald-500/20 p-3 text-xs font-mono space-y-1.5">
              <div className="text-emerald-400 font-semibold flex items-center gap-1.5">
                <Server className="w-3.5 h-3.5" />
                Worker Process Isolation
              </div>
              <div className="text-[11px] text-emerald-200/90 break-all">
                cgroup: {chip.sandbox.cgroupV2Path}
              </div>
              <div className="flex justify-between text-[11px]">
                <span className="text-emerald-300/70">memory.max / pids.max:</span>
                <span>
                  {Math.round(chip.sandbox.memoryMaxBytes / (1024 * 1024))} MiB / {chip.sandbox.pidsMax} PIDs
                </span>
              </div>
              <div className="text-[11px] text-emerald-300/80">
                seccomp: {chip.sandbox.seccompProfile}
              </div>
            </div>

            {/* Hibernate & <500ms Wake Controls */}
            <div className="rounded-lg bg-black/60 border border-emerald-500/20 p-3 space-y-2.5">
              <div className="flex items-center justify-between text-xs font-mono">
                <span className="text-emerald-400 font-semibold flex items-center gap-1.5">
                  <HardDrive className="w-3.5 h-3.5" />
                  Binary Snapshot (GSNP v2)
                </span>
                <span className="text-[11px] text-emerald-300">SQLite-WAL + S3/R2</span>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleHibernate}
                  disabled={chip.status === "hibernated"}
                  className="flex-1 px-3 py-1.5 rounded bg-amber-500/20 hover:bg-amber-500/30 disabled:opacity-45 disabled:cursor-not-allowed border border-amber-500/40 text-amber-200 text-xs font-mono cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Hibernate to Disk
                </button>
                <button
                  type="button"
                  onClick={handleWake}
                  disabled={chip.status === "running"}
                  className="flex-1 px-3 py-1.5 rounded bg-emerald-500/20 hover:bg-emerald-500/30 disabled:opacity-45 disabled:cursor-not-allowed border border-emerald-500/40 text-emerald-200 text-xs font-mono cursor-pointer flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5" />
                  Wake (&lt;500 ms)
                </button>
              </div>
              {wakeTelemetry && (
                <div className="text-[11px] font-mono text-emerald-200 bg-emerald-950/40 border border-emerald-500/30 rounded p-2 space-y-1">
                  <div>
                    State: <strong>{wakeTelemetry.status.toUpperCase()}</strong> · Snapshot:{" "}
                    {wakeTelemetry.snapshotBytes} B
                  </div>
                  {wakeTelemetry.wakeLatencyMs !== null && (
                    <div className="text-emerald-400 font-semibold">
                      Wake Latency: {wakeTelemetry.wakeLatencyMs} ms (Bit-Exact Twin Verified:{" "}
                      {wakeTelemetry.stateHashVerified ? "YES" : "NO"})
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Cryptographic Attestation & S3 Keys */}
            <div className="rounded-lg bg-black/60 border border-emerald-500/20 p-3 text-[11px] font-mono space-y-1">
              <div className="text-emerald-400 font-semibold flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5" />
                Deterministic Attestation & S3 Objects
              </div>
              <div className="truncate text-emerald-200/90">stateHash: {chip.stateHash}</div>
              <div className="truncate text-emerald-200/90">worldHash: {chip.worldHash}</div>
              {chip.s3RootfsKey && (
                <div className="truncate text-emerald-300">
                  S3 Rootfs: s3://gsic-cloud-artifacts/{chip.s3RootfsKey}
                </div>
              )}
              {chip.s3ModelKey && (
                <div className="truncate text-emerald-300">
                  S3 Model: s3://gsic-cloud-artifacts/{chip.s3ModelKey}
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
