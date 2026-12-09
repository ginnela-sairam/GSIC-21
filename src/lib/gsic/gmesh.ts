/**
 * GSIC-21 · ITERATION 24 — MESH (GMESH-1 v1.0)
 * ============================================================
 * Zero-Backend Global Browser-to-Browser Cluster Fabric,
 * Byzantine Consensus Quorum & Verifiable Shard Execution
 *
 * Uses GSIC-21's zero-dependency `sha256.ts` and `ed25519.ts` so every
 * signature and Merkle tree runs identically in the browser and in Node.
 */

import { Machine, PRAGATI_G1, ChipDefinition } from "./aisc";
import { assemble } from "./assembler";
import { sha256Bytes, sha256Hex, utf8Bytes } from "./sha256";
import {
  bytesToHex,
  ed25519Keygen,
  ed25519Sign,
  ed25519Verify,
  hexToBytes,
} from "./ed25519";

export const GMESH_VERSION = "GMESH-1 v1.0" as const;
export const GMESH_TOOL = "GSIC-21 MESH 1.0" as const;
export const GMESH_FORMAT = "GMESH-1" as const;

export const GMESH_LIMITS = {
  MIN_PEERS: 3,
  MAX_PEERS: 64,
  MIN_SHARDS: 1,
  MAX_SHARDS: 32,
  REPLICATION_FACTOR: 3,
} as const;

export type GmeshErrorCode =
  | "GMESH-E01"
  | "GMESH-E02"
  | "GMESH-E03"
  | "GMESH-E04"
  | "GMESH-E05"
  | "GMESH-E06"
  | "GMESH-E07"
  | "GMESH-E08"
  | "GMESH-E09"
  | "GMESH-E10"
  | "GMESH-E11"
  | "GMESH-E12";

export const GMESH_ERROR_CATALOG: Readonly<Record<GmeshErrorCode, string>> = Object.freeze({
  "GMESH-E01": "Invalid mesh peer count (must be 3..64 peers)",
  "GMESH-E02": "Duplicate peer ID in mesh topology",
  "GMESH-E03": "Invalid shard count (must be 1..32 shards)",
  "GMESH-E04": "Invalid or malformed SDP/ICE signaling offer token",
  "GMESH-E05": "Ed25519 receipt signature verification failed",
  "GMESH-E06": "Byzantine quorum failure: fewer than 2 matching receipts for shard",
  "GMESH-E07": "Shard program assembly failed",
  "GMESH-E08": "Merkle root mismatch in mesh epoch certificate",
  "GMESH-E09": "Invalid fault injection mode",
  "GMESH-E10": "Shard execution faulted on all replicas",
  "GMESH-E11": "Epoch number must be a non-negative integer",
  "GMESH-E12": "Mesh Byzantine Twin Proof mismatch",
});

export class GmeshError extends Error {
  readonly code: GmeshErrorCode;
  constructor(code: GmeshErrorCode, detail?: string) {
    const base = GMESH_ERROR_CATALOG[code] ?? "Unknown GMESH-1 error";
    super(detail ? `${code}: ${base} (${detail})` : `${code}: ${base}`);
    this.name = "GmeshError";
    this.code = code;
  }
}

export type ByzantineBehavior =
  | "HONEST"
  | "CORRUPT_RESULT"
  | "INFLATE_CYCLES"
  | "FORGE_SIGNATURE";

export interface MeshPeerNode {
  peerId: string;
  region: string;
  seedHex: string;
  publicKeyHex: string;
  fingerprint: string;
  behavior: ByzantineBehavior;
  reputationScore: number;
  slashed: boolean;
}

export interface WebRtcSignalToken {
  protocol: "GMESH-1/SDP";
  peerId: string;
  fingerprint: string;
  iceUfrag: string;
  dataChannelLabel: string;
  sdpHash: string;
}

export interface MeshShardSpec {
  shardId: number;
  title: string;
  inputSeed: number;
  gasmSource: string;
}

export interface SignedShardReceipt {
  shardId: number;
  epoch: number;
  peerId: string;
  exitCode: number;
  cycles: number;
  deciNJ: number;
  stateHash: string;
  payloadDigest: string;
  signatureHex: string;
  signatureValid: boolean;
}

export interface ShardQuorumVerdict {
  shardId: number;
  title: string;
  epoch: number;
  quorumReached: boolean;
  canonicalExitCode: number;
  canonicalCycles: number;
  canonicalDeciNJ: number;
  canonicalStateHash: string;
  canonicalDigest: string;
  agreeingPeers: string[];
  slashedPeers: { peerId: string; reason: string }[];
  receipts: SignedShardReceipt[];
}

export interface MeshEpochCertificate {
  format: typeof GMESH_FORMAT;
  version: typeof GMESH_VERSION;
  epoch: number;
  shardCount: number;
  peerCount: number;
  quorumAllPassed: boolean;
  totalCanonicalCycles: number;
  totalCanonicalEnergyNJ: number;
  merkleRoot: string;
  slashedPeerIds: string[];
  shards: ShardQuorumVerdict[];
  certificateHash: string;
}

export function createMeshPeer(
  peerId: string,
  region: string,
  behavior: ByzantineBehavior = "HONEST"
): MeshPeerNode {
  if (!peerId || typeof peerId !== "string") {
    throw new GmeshError("GMESH-E02", "Empty peerId");
  }
  const seed = sha256Bytes(`GMESH-1|PEER-SEED|${peerId}`);
  const kp = ed25519Keygen(seed);
  const publicKeyHex = bytesToHex(kp.publicKey);
  const seedHex = bytesToHex(seed);
  const fingerprint = sha256Hex(`${peerId}:${publicKeyHex}`).slice(0, 16);

  return {
    peerId,
    region,
    seedHex,
    publicKeyHex,
    fingerprint,
    behavior,
    reputationScore: 100,
    slashed: false,
  };
}

export function createSignalOfferToken(peer: MeshPeerNode, channel = "gsic-mesh-v1"): string {
  const iceUfrag = sha256Hex(peer.peerId).slice(0, 8);
  const payload = {
    protocol: "GMESH-1/SDP" as const,
    peerId: peer.peerId,
    fingerprint: peer.fingerprint,
    iceUfrag,
    dataChannelLabel: channel,
  };
  const sdpHash = sha256Hex(JSON.stringify(payload));
  const tokenObj: WebRtcSignalToken = { ...payload, sdpHash };
  return bytesToHex(utf8Bytes(JSON.stringify(tokenObj)));
}

export function parseSignalOfferToken(tokenHex: string): WebRtcSignalToken {
  try {
    const bytes = hexToBytes(tokenHex);
    if (!bytes) throw new Error("Invalid hex encoding");
    const raw = new TextDecoder().decode(bytes);
    const parsed = JSON.parse(raw) as WebRtcSignalToken;
    if (parsed.protocol !== "GMESH-1/SDP" || !parsed.peerId || !parsed.sdpHash) {
      throw new Error("Invalid protocol");
    }
    const expectedHash = sha256Hex(
      JSON.stringify({
        protocol: parsed.protocol,
        peerId: parsed.peerId,
        fingerprint: parsed.fingerprint,
        iceUfrag: parsed.iceUfrag,
        dataChannelLabel: parsed.dataChannelLabel,
      })
    );
    if (expectedHash !== parsed.sdpHash) {
      throw new Error("SDP hash mismatch");
    }
    return parsed;
  } catch (e) {
    throw new GmeshError("GMESH-E04", (e as Error).message);
  }
}

export function computeMerkleRoot(leafDigests: string[]): string {
  if (leafDigests.length === 0) {
    return sha256Hex("GMESH-EMPTY");
  }
  let layer = leafDigests.map((d) => d.toLowerCase());
  while (layer.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < layer.length; i += 2) {
      const left = layer[i];
      const right = i + 1 < layer.length ? layer[i + 1] : left;
      next.push(sha256Hex(`${left}:${right}`));
    }
    layer = next;
  }
  return layer[0];
}

export function executeShardOnPeer(
  shard: MeshShardSpec,
  peer: MeshPeerNode,
  epoch: number,
  chip: ChipDefinition = PRAGATI_G1
): SignedShardReceipt {
  if (!Number.isInteger(epoch) || epoch < 0) {
    throw new GmeshError("GMESH-E11", `got ${epoch}`);
  }
  const asm = assemble(shard.gasmSource, chip);
  if (asm.errors.length > 0) {
    throw new GmeshError("GMESH-E07", asm.errors[0].message);
  }

  const m = new Machine(chip);
  m.loadImage(asm.image, asm.entryAddr);
  m.setInputPin(0, shard.inputSeed & 1);
  m.run(50_000);

  let exitCode = m.state.exitCode ?? 0;
  let cycles = m.state.cycles;
  const deciNJ = Math.round(m.state.energyNJ * 10);

  if (peer.behavior === "CORRUPT_RESULT") {
    exitCode = (exitCode ^ 0xdead) & 0xffff;
  } else if (peer.behavior === "INFLATE_CYCLES") {
    cycles += 999;
  }

  const stateHash = sha256Hex(
    JSON.stringify({
      shardId: shard.shardId,
      exitCode,
      cycles,
      deciNJ,
      r0_3: Array.from(m.state.regs.slice(0, 4)),
      uartTx: m.state.uartTx,
    })
  );

  const payloadDigest = sha256Hex(
    `${GMESH_FORMAT}|epoch=${epoch}|shard=${shard.shardId}|exit=${exitCode}|cycles=${cycles}|deciNJ=${deciNJ}|state=${stateHash}`
  );

  const seedBytes = hexToBytes(peer.seedHex)!;
  const kp = ed25519Keygen(seedBytes);
  const sigBytes = ed25519Sign(kp, utf8Bytes(payloadDigest));
  let signatureHex = bytesToHex(sigBytes);

  if (peer.behavior === "FORGE_SIGNATURE") {
    const flipped = (parseInt(signatureHex.slice(0, 2), 16) ^ 0xff)
      .toString(16)
      .padStart(2, "0");
    signatureHex = flipped + signatureHex.slice(2);
  }

  const signatureValid = verifyShardReceiptSignature(
    payloadDigest,
    signatureHex,
    peer.publicKeyHex
  );

  return {
    shardId: shard.shardId,
    epoch,
    peerId: peer.peerId,
    exitCode,
    cycles,
    deciNJ,
    stateHash,
    payloadDigest,
    signatureHex,
    signatureValid,
  };
}

export function verifyShardReceiptSignature(
  payloadDigest: string,
  signatureHex: string,
  publicKeyHex: string
): boolean {
  const pub = hexToBytes(publicKeyHex);
  const sig = hexToBytes(signatureHex);
  if (!pub || !sig) return false;
  return ed25519Verify(pub, utf8Bytes(payloadDigest), sig);
}

export function runMeshEpoch(
  peers: MeshPeerNode[],
  shards: MeshShardSpec[],
  epoch = 1,
  chip: ChipDefinition = PRAGATI_G1
): MeshEpochCertificate {
  if (!Array.isArray(peers) || peers.length < GMESH_LIMITS.MIN_PEERS || peers.length > GMESH_LIMITS.MAX_PEERS) {
    throw new GmeshError("GMESH-E01", `got ${peers?.length ?? 0}`);
  }
  if (!Array.isArray(shards) || shards.length < GMESH_LIMITS.MIN_SHARDS || shards.length > GMESH_LIMITS.MAX_SHARDS) {
    throw new GmeshError("GMESH-E03", `got ${shards?.length ?? 0}`);
  }
  const seenPeers = new Set<string>();
  for (const p of peers) {
    if (seenPeers.has(p.peerId)) {
      throw new GmeshError("GMESH-E02", p.peerId);
    }
    seenPeers.add(p.peerId);
  }

  const verdicts: ShardQuorumVerdict[] = [];
  const slashedSet = new Set<string>();

  for (let sIdx = 0; sIdx < shards.length; sIdx++) {
    const shard = shards[sIdx];
    const replicas: MeshPeerNode[] = [
      peers[(sIdx * 2) % peers.length],
      peers[(sIdx * 2 + 1) % peers.length],
      peers[(sIdx * 2 + 2) % peers.length],
    ];

    const receipts = replicas.map((peer) => executeShardOnPeer(shard, peer, epoch, chip));

    const tallies = new Map<
      string,
      { count: number; sample: SignedShardReceipt; peers: string[] }
    >();
    const slashedPeers: { peerId: string; reason: string }[] = [];

    for (const r of receipts) {
      const peerObj = peers.find((p) => p.peerId === r.peerId)!;
      if (!r.signatureValid) {
        slashedPeers.push({
          peerId: r.peerId,
          reason: "GMESH-E05: Forged Ed25519 receipt signature",
        });
        slashedSet.add(r.peerId);
        peerObj.slashed = true;
        peerObj.reputationScore = 0;
        continue;
      }
      const cur = tallies.get(r.payloadDigest);
      if (cur) {
        cur.count++;
        cur.peers.push(r.peerId);
      } else {
        tallies.set(r.payloadDigest, { count: 1, sample: r, peers: [r.peerId] });
      }
    }

    let winning: { count: number; sample: SignedShardReceipt; peers: string[] } | null = null;
    for (const entry of tallies.values()) {
      if (entry.count >= 2) {
        winning = entry;
        break;
      }
    }

    if (!winning) {
      throw new GmeshError(
        "GMESH-E06",
        `Shard ${shard.shardId} (${shard.title}) failed to reach 2/3 quorum`
      );
    }

    for (const r of receipts) {
      if (r.signatureValid && r.payloadDigest !== winning.sample.payloadDigest) {
        const peerObj = peers.find((p) => p.peerId === r.peerId)!;
        slashedPeers.push({
          peerId: r.peerId,
          reason: `Byzantine state/cycle divergence against 2/3 quorum (exit=${r.exitCode}, cycles=${r.cycles})`,
        });
        slashedSet.add(r.peerId);
        peerObj.slashed = true;
        peerObj.reputationScore = 0;
      }
    }

    verdicts.push({
      shardId: shard.shardId,
      title: shard.title,
      epoch,
      quorumReached: true,
      canonicalExitCode: winning.sample.exitCode,
      canonicalCycles: winning.sample.cycles,
      canonicalDeciNJ: winning.sample.deciNJ,
      canonicalStateHash: winning.sample.stateHash,
      canonicalDigest: winning.sample.payloadDigest,
      agreeingPeers: winning.peers,
      slashedPeers,
      receipts,
    });
  }

  const merkleRoot = computeMerkleRoot(verdicts.map((v) => v.canonicalDigest));
  const totalCanonicalCycles = verdicts.reduce((acc, v) => acc + v.canonicalCycles, 0);
  const totalCanonicalDeciNJ = verdicts.reduce((acc, v) => acc + v.canonicalDeciNJ, 0);

  const certificateHash = sha256Hex(
    JSON.stringify({
      format: GMESH_FORMAT,
      epoch,
      merkleRoot,
      totalCanonicalCycles,
      totalCanonicalDeciNJ,
      slashedPeerIds: Array.from(slashedSet).sort(),
    })
  );

  return {
    format: GMESH_FORMAT,
    version: GMESH_VERSION,
    epoch,
    shardCount: shards.length,
    peerCount: peers.length,
    quorumAllPassed: verdicts.every((v) => v.quorumReached),
    totalCanonicalCycles,
    totalCanonicalEnergyNJ: totalCanonicalDeciNJ / 10,
    merkleRoot,
    slashedPeerIds: Array.from(slashedSet).sort(),
    shards: verdicts,
    certificateHash,
  };
}

export const DEFAULT_MESH_SHARDS: MeshShardSpec[] = [
  {
    shardId: 0,
    title: "SHARD-0 · Tensor Tile Dot-Product [0..63]",
    inputSeed: 1,
    gasmSource: `.org 0
  LDI R1, 0
  LDI R2, 16
  LDI R3, 5
loop:
  MUL R4, R2, R3
  ADD R1, R1, R4
  DEC R2
  JNZ loop
  HALT 680`,
  },
  {
    shardId: 1,
    title: "SHARD-1 · Polynomial Hash Fold [64..127]",
    inputSeed: 0,
    gasmSource: `.org 0
  LDI R1, 17
  LDI R2, 20
  LDI R3, 13
loop:
  XOR R1, R1, R2
  ADD R1, R1, R3
  DEC R2
  JNZ loop
  HALT 277`,
  },
  {
    shardId: 2,
    title: "SHARD-2 · Prime Sieve Segment [128..191]",
    inputSeed: 1,
    gasmSource: `.org 0
  LDI R1, 1
  LDI R2, 12
loop:
  SHLI R3, R2, 1
  ADD R1, R1, R3
  DEC R2
  JNZ loop
  HALT 157`,
  },
  {
    shardId: 3,
    title: "SHARD-3 · Telemetry Reduction Aggregator",
    inputSeed: 1,
    gasmSource: `.org 0
  LDI R1, 100
  LDI R2, 25
loop:
  ADD R1, R1, R2
  DEC R2
  JNZ loop
  HALT 425`,
  },
];

export interface MeshByzantineProofReport {
  ok: boolean;
  epoch: number;
  honestMerkleRoot: string;
  byzantineMerkleRoot: string;
  merkleRootsIdentical: boolean;
  standaloneTotalCycles: number;
  meshTotalCycles: number;
  cyclesIdentical: boolean;
  slashedPeerIds: string[];
  proofHash: string;
}

export function proveMeshByzantineTwin(
  byzantineMode: Exclude<ByzantineBehavior, "HONEST"> = "CORRUPT_RESULT"
): MeshByzantineProofReport {
  const regions = [
    "ap-south-1 (Hyderabad)",
    "eu-central-1 (Frankfurt)",
    "us-west-2 (Oregon)",
    "ap-northeast-1 (Tokyo)",
    "sa-east-1 (São Paulo)",
    "eu-west-1 (Dublin)",
    "us-east-1 (Virginia)",
  ];

  const honestPeers = regions.map((reg, idx) =>
    createMeshPeer(`PEER-NODE-${idx + 1}`, reg, "HONEST")
  );
  const byzantinePeers = regions.map((reg, idx) =>
    createMeshPeer(
      `PEER-NODE-${idx + 1}`,
      reg,
      idx === 2 ? byzantineMode : "HONEST"
    )
  );

  const honestCert = runMeshEpoch(honestPeers, DEFAULT_MESH_SHARDS, 42);
  const byzCert = runMeshEpoch(byzantinePeers, DEFAULT_MESH_SHARDS, 42);

  let standaloneTotalCycles = 0;
  for (const shard of DEFAULT_MESH_SHARDS) {
    const asm = assemble(shard.gasmSource, PRAGATI_G1);
    const m = new Machine(PRAGATI_G1);
    m.loadImage(asm.image, asm.entryAddr);
    m.setInputPin(0, shard.inputSeed & 1);
    m.run(50_000);
    standaloneTotalCycles += m.state.cycles;
  }

  const merkleRootsIdentical = honestCert.merkleRoot === byzCert.merkleRoot;
  const cyclesIdentical =
    honestCert.totalCanonicalCycles === byzCert.totalCanonicalCycles &&
    byzCert.totalCanonicalCycles === standaloneTotalCycles;
  const slashedCorrectly = byzCert.slashedPeerIds.includes("PEER-NODE-3");

  const ok = merkleRootsIdentical && cyclesIdentical && slashedCorrectly;
  const proofHash = sha256Hex(
    JSON.stringify({
      ok,
      byzantineMode,
      honestMerkleRoot: honestCert.merkleRoot,
      byzantineMerkleRoot: byzCert.merkleRoot,
      slashedPeerIds: byzCert.slashedPeerIds,
    })
  );

  return {
    ok,
    epoch: 42,
    honestMerkleRoot: honestCert.merkleRoot,
    byzantineMerkleRoot: byzCert.merkleRoot,
    merkleRootsIdentical,
    standaloneTotalCycles,
    meshTotalCycles: byzCert.totalCanonicalCycles,
    cyclesIdentical,
    slashedPeerIds: byzCert.slashedPeerIds,
    proofHash,
  };
}
