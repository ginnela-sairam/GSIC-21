"use client";

import React, { useMemo, useState } from "react";
import {
  ByzantineBehavior,
  createMeshPeer,
  createSignalOfferToken,
  DEFAULT_MESH_SHARDS,
  GMESH_VERSION,
  MeshByzantineProofReport,
  proveMeshByzantineTwin,
  runMeshEpoch,
} from "@/lib/gsic/gmesh";
import { Network, ShieldCheck, AlertOctagon, Play, Radio } from "lucide-react";

const PEER_REGIONS = [
  "ap-south-1 (Hyderabad)",
  "eu-central-1 (Frankfurt)",
  "us-west-2 (Oregon)",
  "ap-northeast-1 (Tokyo)",
  "sa-east-1 (São Paulo)",
  "eu-west-1 (Dublin)",
  "us-east-1 (Virginia)",
];

export function MeshPanel() {
  const [faultMode, setFaultMode] = useState<ByzantineBehavior>("CORRUPT_RESULT");
  const [proof, setProof] = useState<MeshByzantineProofReport | null>(null);

  const { peers, cert, sampleToken } = useMemo(() => {
    const peerList = PEER_REGIONS.map((reg, i) =>
      createMeshPeer(`PEER-NODE-${i + 1}`, reg, i === 2 ? faultMode : "HONEST")
    );
    const epochCert = runMeshEpoch(peerList, DEFAULT_MESH_SHARDS, 42);
    const token = createSignalOfferToken(peerList[0]);
    return { peers: peerList, cert: epochCert, sampleToken: token };
  }, [faultMode]);

  const handleRunProof = () => {
    const mode = faultMode === "HONEST" ? "CORRUPT_RESULT" : faultMode;
    setProof(proveMeshByzantineTwin(mode));
  };

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-indigo-500/30 bg-indigo-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4 text-indigo-400" />
            <span className="font-bold tracking-wider text-indigo-300">
              ITERATION 24 · MESH — P2P BROWSER SUPERCOMPUTER &amp; BYZANTINE QUORUM
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-indigo-500/40 bg-indigo-500/10 px-2 py-0.5 text-[10px] text-indigo-300">
              {GMESH_VERSION}
            </span>
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              SPEC #18 · GMESH-1
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Zero-backend peer-to-peer compute fabric. Every shard executes across{" "}
          <code className="text-indigo-300">2f + 1 = 3</code> Ed25519-signed replicas; Byzantine liars
          are mathematically outvoted and slashed before committing the epoch Merkle root.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <span className="text-[10px] text-zinc-400">PEER-NODE-3 BEHAVIOR:</span>
          {(
            [
              { id: "HONEST", label: "ALL 7 HONEST" },
              { id: "CORRUPT_RESULT", label: "BYZANTINE STATE LIAR" },
              { id: "INFLATE_CYCLES", label: "BYZANTINE CYCLE LIAR" },
              { id: "FORGE_SIGNATURE", label: "ED25519 FORGER" },
            ] as const
          ).map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                setFaultMode(b.id);
                setProof(null);
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                faultMode === b.id
                  ? "bg-indigo-500 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-indigo-500/50"
              }`}
            >
              {b.label}
            </button>
          ))}

          <button
            type="button"
            onClick={handleRunProof}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN BYZANTINE TWIN PROOF
          </button>
        </div>
      </div>

      {/* Summary Cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">ACTIVE MESH PEERS</div>
          <div className="mt-1 text-base font-bold text-zinc-100">
            {cert.peerCount} nodes
          </div>
          <div className="text-[10px] text-zinc-500">3× replication (2f+1)</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">CANONICAL CYCLES</div>
          <div className="mt-1 text-base font-bold text-indigo-300">
            {cert.totalCanonicalCycles}c
          </div>
          <div className="text-[10px] text-zinc-500">across {cert.shardCount} shards</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">CANONICAL ENERGY</div>
          <div className="mt-1 text-base font-bold text-amber-400">
            {cert.totalCanonicalEnergyNJ.toFixed(1)} nJ
          </div>
          <div className="text-[10px] text-zinc-500">quorum verified</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">SLASHED BYZANTINE PEERS</div>
          <div className="mt-1 text-base font-bold text-red-400">
            {cert.slashedPeerIds.length > 0 ? cert.slashedPeerIds.join(", ") : "0 (NONE)"}
          </div>
          <div className="text-[10px] text-zinc-500">2/3 quorum survived</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-zinc-500">EPOCH MERKLE ROOT</div>
          <div className="mt-1 truncate text-xs font-bold text-emerald-400">
            {cert.merkleRoot.slice(0, 16)}…
          </div>
          <div className="text-[10px] text-zinc-500">invariant under attack</div>
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                MESH BYZANTINE TWIN PROOF VERIFIED — HONEST MESH ≡ BYZANTINE MESH ≡ SINGLE DIE
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3 text-[11px]">
            <div className="rounded border border-emerald-500/20 bg-zinc-950/70 p-2">
              <div className="text-zinc-400">Honest Mesh Merkle Root</div>
              <div className="truncate font-bold text-emerald-300">{proof.honestMerkleRoot}</div>
            </div>
            <div className="rounded border border-emerald-500/20 bg-zinc-950/70 p-2">
              <div className="text-zinc-400">Under-Attack Mesh Merkle Root</div>
              <div className="truncate font-bold text-emerald-300">{proof.byzantineMerkleRoot}</div>
            </div>
            <div className="rounded border border-amber-500/30 bg-zinc-950/70 p-2">
              <div className="text-zinc-400">Cycle Equivalence &amp; Slashing</div>
              <div className="font-bold text-amber-300">
                {proof.meshTotalCycles}c === {proof.standaloneTotalCycles}c · Slashed:{" "}
                {proof.slashedPeerIds.join(", ")}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Shard Quorum Table */}
      <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
        <div className="mb-2 font-bold text-zinc-300">
          SHARD QUORUM VERDICTS (2f + 1 ED25519 RECEIPT CONSENSUS)
        </div>
        <div className="space-y-2">
          {cert.shards.map((s) => (
            <div
              key={s.shardId}
              className="rounded border border-zinc-800/90 bg-zinc-900/50 p-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-indigo-300">{s.title}</span>
                <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                  ✓ QUORUM ({s.agreeingPeers.length}/3 REPLICAS) · EXIT={s.canonicalExitCode} ·{" "}
                  {s.canonicalCycles}c · {(s.canonicalDeciNJ / 10).toFixed(1)} nJ
                </span>
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[10px]">
                <span className="text-zinc-500">Agreeing Replicas:</span>
                {s.agreeingPeers.map((pid) => (
                  <span
                    key={pid}
                    className="rounded border border-emerald-500/30 bg-emerald-950/30 px-1.5 py-0.5 text-emerald-300"
                  >
                    ✓ {pid}
                  </span>
                ))}
                {s.slashedPeers.map((sp) => (
                  <span
                    key={sp.peerId}
                    className="inline-flex items-center gap-1 rounded border border-red-500/40 bg-red-950/40 px-1.5 py-0.5 text-red-300"
                  >
                    <AlertOctagon className="h-3 w-3" />
                    SLASHED {sp.peerId}: {sp.reason}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Peer Ring & Serverless Signaling Token */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 font-bold text-zinc-300">GLOBAL P2P MESH TOPOLOGY</div>
          <div className="grid grid-cols-2 gap-1.5">
            {peers.map((p) => (
              <div
                key={p.peerId}
                className={`rounded border p-2 text-[10px] ${
                  p.slashed
                    ? "border-red-500/40 bg-red-950/20 text-red-300"
                    : "border-zinc-800 bg-zinc-900/60 text-zinc-300"
                }`}
              >
                <div className="flex items-center justify-between font-bold">
                  <span>{p.peerId}</span>
                  <span>{p.slashed ? "SLASHED (0)" : `REP ${p.reputationScore}`}</span>
                </div>
                <div className="text-zinc-500">{p.region}</div>
                <div className="truncate text-[9px] text-zinc-500">
                  ed25519:{p.fingerprint}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-2 flex items-center gap-1.5 font-bold text-zinc-300">
            <Radio className="h-3.5 w-3.5 text-indigo-400" />
            SERVERLESS WEBRTC / BROADCASTCHANNEL SDP PAIRING TOKEN
          </div>
          <p className="text-[10px] text-zinc-400">
            Copy this signed <code className="text-indigo-300">GMESH-1/SDP</code> token into any peer
            tab or edge worker to join the cluster with zero central signaling server:
          </p>
          <div className="mt-2 break-all rounded border border-zinc-800 bg-zinc-900 p-2 text-[10px] text-indigo-300">
            {sampleToken}
          </div>
        </div>
      </div>
    </div>
  );
}
