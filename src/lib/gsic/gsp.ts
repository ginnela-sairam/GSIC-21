/**
 * ============================================================================
 *  GSIC-21 · GSP-1 — The GSIC Socket Protocol (Iteration 4 "PROTOCOL")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  THE PROTOCOL — "Same chip, same determinism, browser or datacenter."
 *
 *  GSP-1 is the contract by which the world talks to a GSIC chip that runs
 *  somewhere else:
 *
 *    · A session is a chip + a program + a journal of every world input.
 *    · Artifacts (.gsa) travel over the wire — POST an artifact, receive
 *      a session. The server re-hashes and re-certifies it on admission:
 *      you never trust the sender, the artifact proves itself.
 *    · EVERY world input (pin change, RX byte, run, reset) is journaled
 *      with a sequence number and folded into a rolling worldHash.
 *    · At rest points the full machine state is hashed (stateHash) —
 *      regs + memory + pins + cycle + energy + every TX byte ever spoken.
 *    · REPLAY: re-executing an origin + journal on any conforming GSP-1
 *      runtime reproduces the identical stateHash. The protocol does not
 *      merely promise determinism — it carries the proof on every reply.
 *
 *  Transport: transport-neutral by design. The reference binding is
 *  REST + Server-Sent Events (works on any free host, zero dependencies);
 *  a WebSocket binding is specified for self-hosted runtimes. See
 *  docs/GSP-1-PROTOCOL.md.
 *
 *  This module is PURE — shared by the browser, the server runtime and
 *  the test suite. No platform APIs.
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { canonicalJson } from "./fabric";

/* ========================================================================== *
 *  Protocol identity & limits
 * ========================================================================== */

export const GSP_VERSION = "GSP-1 v1.0";
export const GSP_TOOL = "GSIC-21 SOCKET 1.0";

/** Hard resource limits — part of the protocol contract (spec §9). */
export const GSP_LIMITS = {
  /** Concurrent sessions per runtime instance (default single-tenant pool). */
  maxSessions: 24,
  /** Maximum cycles a single `run` call may retire. */
  maxCyclesPerRun: 5_000_000,
  /** Maximum journal events per session (the journal is the replay proof). */
  journalMax: 4096,
  /** Idle sessions are reaped / hibernated after this timeout (even if streams are open). */
  idleTimeoutMs: 30 * 60_000,
  /** SSE keepalive comment interval. */
  keepaliveMs: 15_000,
  /** Maximum accepted GASM source size. */
  maxGasmBytes: 262_144,
  /** Maximum accepted serialized artifact size. */
  maxArtifactBytes: 524_288,
  /** Maximum JSON request body size in bytes (1 MiB) to prevent memory DoS. */
  maxRequestBodyBytes: 1_048_576,
  /** Maximum pin operations in a single setPins() batch. */
  maxPinsBatch: 64,
  /** Maximum concurrent SSE/WS subscribers per session. */
  maxSubscribersPerSession: 16,
  /** Server tick rate (Hz) bounds for live-clock sessions (instructions/sec). */
  clockHzMin: 1,
  clockHzMax: 2_000_000,
  /** Default live-clock rate. */
  clockHzDefault: 10_000,
} as const;

/* ========================================================================== *
 *  Error catalog — stable codes are the protocol's promise (spec §8)
 * ========================================================================== */

export type GspErrorCode =
  | "GSP-E01" // unknown session
  | "GSP-E02" // assembly failed
  | "GSP-E03" // invalid request body / body too large
  | "GSP-E04" // artifact rejected (parse / integrity / certification)
  | "GSP-E05" // session / subscriber / quota limit reached
  | "GSP-E06" // journal full
  | "GSP-E07" // run budget exceeded
  | "GSP-E08" // invalid pin index / pin batch too large
  | "GSP-E09" // RX overflow
  | "GSP-E10" // unknown builtin chip
  | "GSP-E11" // replay mismatch (determinism violation — must never happen)
  | "GSP-E12" // chip not runnable (faulted); reset first
  | "GSP-E13" // method / route misuse
  | "GSP-E14" // internal error (catch-all, detail attached)
  | "GSP-E15" // authentication failed or cross-tenant isolation denied
  | "GSP-E16"; // per-tenant rate limit or CPU/GPU/RAM/storage quota exceeded

export interface GspError {
  code: GspErrorCode;
  message: string;
  detail?: unknown;
}

/** Uniform success/failure envelope — every REST reply, one shape (spec §4). */
export interface GspOk<T> {
  ok: true;
  data: T;
}
export interface GspErr {
  ok: false;
  error: GspError;
}
export type GspEnvelope<T> = GspOk<T> | GspErr;

/* ========================================================================== *
 *  The journal — the world's side of the determinism contract
 * ========================================================================== */

/**
 * A journal event is a WORLD INPUT or a RUN BOUNDARY, nothing else.
 * Results are never journaled — they are derived. That is why replay works.
 */
export type JournalEvent =
  | { seq: number; op: "pin"; pin: number; value: 0 | 1 }
  | { seq: number; op: "rx"; bytes: number[] }
  | { seq: number; op: "run"; mode: "halt" | "cycles" | "step" | "tick"; n?: number }
  | { seq: number; op: "reset" };

/** Session origin — everything needed to reconstruct the chip + program. */
export interface SessionOrigin {
  /** "artifact" = a .gsa traveled over the wire; "builtin" = a library chip. */
  kind: "artifact" | "builtin";
  chipName: string;
  /** NAME@hash8 — present when kind === "artifact". */
  artifactId?: string;
  /** The serialized .gsa (kept verbatim for replay + export). */
  artifactText?: string;
  /** Library chip id — present when kind === "builtin". */
  builtinId?: string;
  /** The GASM program assembled into the session. */
  gasm: string;
  /** Live-clock rate in instructions/sec; 0 = manual (client-driven runs). */
  clockHz: number;
}

/* ========================================================================== *
 *  Hashes — the proof layer
 * ========================================================================== */

/** Domain-separated seed: the journal hash starts from a fixed constant. */
export const WORLD_HASH_SEED = sha256Hex("GSIC-GSP1-WORLD");

/** Fold one journal event into the rolling world hash. */
export function foldWorldHash(prev: string, ev: JournalEvent): string {
  return sha256Hex(prev + canonicalJson(ev));
}

/**
 * stateHash — the rest-point attestation. Covers EVERY observable element
 * of the machine: registers, full memory, flags, PC, CYCLE, EREG, pins,
 * chip registers, state, exit code, fault, retired count, and every TX
 * byte the session has ever drained (spec §6).
 */
export function stateHashOf(state: {
  regs: number[];
  pc: number;
  flags: { z: boolean; n: boolean; c: boolean; v: boolean };
  cycle: number;
  ereg: number;
  pinsIn: number;
  pinsOut: number;
  machineState: string;
  exitCode: number | null;
  fault: string | null;
  instrRetired: number;
  chipRegs: { name: string; width: number; value: number }[];
  mem: number[];
  txAccum: number[];
}): string {
  return sha256Hex(
    canonicalJson({
      v: 1,
      pc: state.pc,
      regs: state.regs,
      flags: state.flags,
      cycle: state.cycle,
      ereg: state.ereg,
      pinsIn: state.pinsIn >>> 0,
      pinsOut: state.pinsOut >>> 0,
      machineState: state.machineState,
      exitCode: state.exitCode,
      fault: state.fault,
      instrRetired: state.instrRetired,
      chipRegs: state.chipRegs,
      mem: state.mem,
      tx: state.txAccum,
    })
  );
}

/* ========================================================================== *
 *  Wire types — what a session looks like on the protocol
 * ========================================================================== */

export interface SessionDescriptor {
  id: string;
  createdAt: string;
  origin: SessionOrigin;
  /** Chip name from the socketed definition. */
  chip: string;
  state: string;
  exitCode: number | null;
  cycle: number;
  ereg: number;
  /** Rest-point attestation — recomputed on demand, cached at rest points. */
  worldHash: string;
  stateHash: string;
  journalLength: number;
  journalFull: boolean;
  txTotal: number;
  subscribers: number;
}

export interface SessionSnapshot {
  id: string;
  chip: string;
  regs: number[];
  pc: number;
  flags: { z: boolean; n: boolean; c: boolean; v: boolean };
  cycle: number;
  ereg: number;
  pinsIn: number;
  pinsOut: number;
  /** Pin geometry — so any client can render the world-facing side. */
  pinsInCount: number;
  pinsOutCount: number;
  banksIn: { name: string; count: number }[];
  banksOut: { name: string; count: number }[];
  state: string;
  exitCode: number | null;
  fault: string | null;
  instrRetired: number;
  chipRegs: { name: string; width: number; value: number }[];
  worldHash: string;
  stateHash: string;
  txPending: number;
  rxAwaiting: number;
  journalLength: number;
  journalFull: boolean;
}

export interface RunReport {
  mode: "halt" | "cycles" | "step" | "tick";
  retired: number;
  cyclesConsumed: number;
  state: string;
  exitCode: number | null;
  fault: string | null;
  cycle: number;
  ereg: number;
  tx: number[];
  worldHash: string;
  stateHash: string;
}

export interface JournalReport {
  events: JournalEvent[];
  worldHash: string;
  stateHash: string;
  counts: { total: number; pin: number; rx: number; run: number; reset: number };
}

export interface ReplayProof {
  match: boolean;
  /** Attestation of the live session at replay time. */
  live: { worldHash: string; stateHash: string; cycle: number; ereg: number; state: string };
  /** Attestation of the private replay execution. */
  replay: { worldHash: string; stateHash: string; cycle: number; ereg: number; state: string };
  eventsReplayed: number;
}

/** .gsj — GSIC Session Journal export (spec §7). */
export interface GsjExport {
  gsj: {
    format: "GSJ-1";
    tool: string;
    protocol: string;
    exported: string;
    authors: string[];
    license: string;
  };
  origin: SessionOrigin;
  journal: JournalEvent[];
  result: {
    worldHash: string;
    stateHash: string;
    cycle: number;
    ereg: number;
    state: string;
    exitCode: number | null;
    fault: string | null;
    txTotal: number;
  };
}

/* ========================================================================== *
 *  SSE event payloads (the /events stream, spec §5)
 * ========================================================================== */

export type GspEvent =
  | { type: "session"; id: string; chip: string; cycle: number; ereg: number; state: string }
  | {
      type: "run";
      mode: "halt" | "cycles" | "step" | "tick";
      retired: number;
      cycle: number;
      ereg: number;
      state: string;
      exitCode: number | null;
      fault: string | null;
      pinsOut: number;
      tx: number[];
    }
  | { type: "world"; op: "pin" | "rx"; pin?: number; value?: 0 | 1; bytes?: number[]; worldHash: string }
  | { type: "reset"; cycle: number; state: string }
  | { type: "destroy" }
  | { type: "notice"; message: string };

/* ========================================================================== *
 *  Protocol descriptor — GET /api/gsp/v1 (machine-readable, spec §3)
 * ========================================================================== */

export function protocolDescriptor(sessionCount: number) {
  return {
    protocol: GSP_VERSION,
    tool: GSP_TOOL,
    authors: [
      "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
      "Z.AI",
    ],
    license: "Apache-2.0",
    transport: ["REST+HTTP/1.1", "SSE (text/event-stream)"],
    determinism: {
      contract:
        "Same artifact + same program + same journal of world inputs → identical stateHash on every conforming runtime, forever.",
      worldHash: "sha256 rolling fold over canonical journal events (seed: GSIC-GSP1-WORLD)",
      stateHash:
        "sha256 over canonical {pc, regs, flags, cycle, ereg, pins, chipRegs, mem, all TX bytes} at rest points",
    },
    admission:
      "Artifacts are re-hashed and re-certified (embedded vectors re-run) before any session runs.",
    sessions: { active: sessionCount, limit: GSP_LIMITS.maxSessions },
    limits: GSP_LIMITS,
    endpoints: [
      "GET  /api/gsp/v1                                          — this descriptor",
      "POST /api/gsp/v1/fabricate                                — GSL → certified .gsa artifact (admission over the wire)",
      "GET  /api/gsp/v1/sessions                                 — list sessions",
      "POST /api/gsp/v1/sessions                                 — create session (artifact or builtin chip + GASM)",
      "GET  /api/gsp/v1/sessions/{id}                            — full snapshot + hashes",
      "DELETE /api/gsp/v1/sessions/{id}                          — destroy session",
      "POST /api/gsp/v1/sessions/{id}/run                        — run {mode: halt|cycles|step, n?}",
      "POST /api/gsp/v1/sessions/{id}/reset                      — reload the program (journaled)",
      "POST /api/gsp/v1/sessions/{id}/clock                      — arm/pause the live clock {running: bool}",
      "POST /api/gsp/v1/sessions/{id}/pins                       — set input pins (journaled)",
      "POST /api/gsp/v1/sessions/{id}/rx                         — feed the RX stream (journaled)",
      "GET  /api/gsp/v1/sessions/{id}/tx                         — drain new TX bytes",
      "GET  /api/gsp/v1/sessions/{id}/journal                    — the journal + hashes",
      "POST /api/gsp/v1/sessions/{id}/replay                     — deterministic replay proof",
      "GET  /api/gsp/v1/sessions/{id}/events                     — SSE live stream",
      "GET  /api/gsp/v1/sessions/{id}/export                     — .gsj session journal export",
    ],
  };
}
