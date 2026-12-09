/**
 * ============================================================================
 *  GSIC-21 · GSP-1 Reference Server Runtime (Iteration 4 "PROTOCOL")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  The headless chip runtime: sessions live here, chips run here, the
 *  journal grows here. PURE TypeScript — no platform APIs — so the very
 *  same module powers:
 *    · the Next.js route handlers (the server),
 *    · the Bun verification suite (the tests),
 *    · the browser TWIN PROOF (the local twin — proving that the chip
 *      that ran in the datacenter is bit-identical to the one in your tab).
 *
 *  DESIGN CONTRACTS (locked):
 *    1. The journal is the ONLY record of world inputs. Results are derived,
 *       never stored as truth. Replay therefore cannot drift.
 *    2. Journal events are folded into worldHash BEFORE execution, in seq
 *       order; replay folds the same events and lands on the same hash.
 *    3. stateHash is computed at REST POINTS (after runs, on snapshot /
 *       journal / replay requests) — never per tick. It covers regs, FULL
 *       memory, pins, cycle, ereg, chip regs, state and every TX byte ever
 *       drained by the session.
 *    4. The live clock (SSE tick) journals each tick as a run event with an
 *       exact instruction budget — wall-clock timing affects only WHEN
 *       events are appended, never WHAT they are, so replay stays exact.
 *    5. Sessions are in-memory and ephemeral BY DESIGN (spec §10): the
 *       protocol is transport- and deployment-neutral; the .gsj export is
 *       the durable form of a session.
 * ============================================================================
 */

import { Machine } from "./simulator";
import { assemble, type AsmResult } from "./assembler";
import { getBuiltinChip } from "./chips";
import {
  certifyArtifact,
  parseArtifact,
  serializeArtifact,
} from "./fabric";
import { compileGsl } from "./gsl";
import {
  foldWorldHash,
  GSP_LIMITS,
  stateHashOf,
  WORLD_HASH_SEED,
  type GspError,
  type GspEvent,
  type JournalEvent,
  type JournalReport,
  type ReplayProof,
  type RunReport,
  type SessionDescriptor,
  type SessionOrigin,
  type SessionSnapshot,
  type GsjExport,
} from "./gsp";
import { GSP_TOOL } from "./gsp";

/* ========================================================================== *
 *  Errors
 * ========================================================================== */

export class GspSessionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly detail?: unknown
  ) {
    super(message);
    this.name = "GspSessionError";
  }
}

function err(code: string, message: string, detail?: unknown): never {
  throw new GspSessionError(code, message, detail);
}

/* ========================================================================== *
 *  Session shape (internal)
 * ========================================================================== */

interface Session {
  id: string;
  createdAt: number;
  lastTouch: number;
  origin: SessionOrigin;
  machine: Machine;
  asmImage: number[];
  asmEntry: number;
  journal: JournalEvent[];
  journalFull: boolean;
  worldHash: string;
  /** Every TX byte ever drained — part of the state attestation. */
  txAccum: number[];
  /** Cursor for "new TX" drains (host-side convenience; not state). */
  txCursor: number;
  /** Cached rest-point stateHash (recomputed on demand, never per tick). */
  stateHashCache: string | null;
  /** Number of times computeStateHash was evaluated on this session (telemetry for tick discipline). */
  stateHashComputations: number;
  tickTimer: ReturnType<typeof setInterval> | null;
  /** Live-clock armed flag — POST /clock {running:false} pauses the clock. */
  clockRunning: boolean;
  subscribers: Set<(ev: GspEvent) => void>;
}

/* ========================================================================== *
 *  Admission — artifacts prove themselves before they run (spec §3.4)
 * ========================================================================== */

export interface AdmissionResult {
  chipName: string;
  artifactId?: string;
  artifactText?: string;
  makeChip: () => Machine;
}

/**
 * Admit an artifact into the runtime: structural parse → integrity re-hash
 * → recompile embedded source → re-run embedded vectors. ANY failure rejects.
 */
export function admitArtifact(text: string): AdmissionResult {
  if (text.length > GSP_LIMITS.maxArtifactBytes) {
    err("GSP-E04", "Artifact exceeds the size limit", {
      bytes: text.length,
      limit: GSP_LIMITS.maxArtifactBytes,
    });
  }
  const parsed = parseArtifact(text);
  if (!parsed.ok || !parsed.artifact) {
    err("GSP-E04", parsed.error ?? "Not a GSIC artifact", { stage: "parse" });
  }
  const art = parsed.artifact;
  const cert = certifyArtifact(art);
  if (!cert.integrityOk) {
    err("GSP-E04", "INTEGRITY FAILED — embedded hash does not match content", {
      stage: "integrity",
      embedded: art.integrity.payloadHash.slice(0, 16),
      recomputed: cert.recomputedHash.slice(0, 16),
    });
  }
  const rc = compileGsl(art.source);
  if (!rc.ok || !rc.chip) {
    err("GSP-E04", "Embedded source no longer compiles on this runtime", {
      stage: "compile",
      errors: rc.errors.slice(0, 5),
    });
  }
  if (!cert.certified) {
    const fails = cert.results.filter((v) => !v.pass).length;
    err("GSP-E04", `Self-certification failed on this runtime (${fails} vector(s))`, {
      stage: "vectors",
      results: cert.results.filter((v) => !v.pass).slice(0, 5).map((v) => ({
        ext: v.vector.ext,
        expected: v.expected,
        got: v.got,
      })),
    });
  }
  return {
    chipName: art.chip.name,
    artifactId: art.integrity.artifactId,
    artifactText: text,
    makeChip: () => new Machine(rc.chip!),
  };
}

/** Admit a built-in library chip. */
export function admitBuiltin(builtinId: string): AdmissionResult {
  const KNOWN = ["pragati", "pragati-gsl", "aryabhata", "gagan"];
  if (!KNOWN.includes(builtinId)) {
    err("GSP-E10", `Unknown builtin chip "${builtinId}"`, { known: KNOWN });
  }
  const chip = getBuiltinChip(builtinId);
  return {
    chipName: chip.name,
    makeChip: () => new Machine(chip),
  };
}

/* ========================================================================== *
 *  Session construction — shared by create + replay
 * ========================================================================== */

interface BuiltCore {
  machine: Machine;
  asmImage: number[];
  asmEntry: number;
}

/** Build the machine + assembled program from an origin. Throws GSP-E02/E04. */
function buildCore(origin: SessionOrigin, admission: AdmissionResult): BuiltCore {
  if (origin.gasm.length > GSP_LIMITS.maxGasmBytes) {
    err("GSP-E03", "GASM source exceeds the size limit", {
      bytes: origin.gasm.length,
      limit: GSP_LIMITS.maxGasmBytes,
    });
  }
  const machine = admission.makeChip();
  const asm: AsmResult = assemble(origin.gasm, machine.chip.extNames);
  if (!asm.ok) {
    err("GSP-E02", "Assembly failed on this runtime", {
      errors: asm.errors.slice(0, 8).map((e) => `line ${e.line}: ${e.message}`),
    });
  }
  machine.load(asm.image, asm.entryAddr);
  return { machine, asmImage: asm.image, asmEntry: asm.entryAddr };
}

function computeStateHash(s: Session): string {
  s.stateHashComputations = (s.stateHashComputations ?? 0) + 1;
  const snap = s.machine.snapshot();
  return stateHashOf({
    regs: snap.regs,
    pc: snap.pc,
    flags: snap.flags,
    cycle: snap.cycle,
    ereg: snap.ereg,
    pinsIn: snap.pinsIn,
    pinsOut: snap.pinsOut,
    machineState: snap.state,
    exitCode: snap.exitCode,
    fault: snap.fault,
    instrRetired: snap.instrRetired,
    chipRegs: snap.chipRegs,
    mem: Array.from(s.machine.mem),
    txAccum: s.txAccum,
  });
}

/* ========================================================================== *
 *  The replay engine — the protocol's crown jewel
 * ========================================================================== */

export interface Attestation {
  worldHash: string;
  stateHash: string;
  cycle: number;
  ereg: number;
  state: string;
  exitCode: number | null;
  fault: string | null;
  txTotal: number;
  eventsApplied: number;
}

/**
 * Deterministically re-execute an origin + journal on a FRESH private machine.
 * This is the function that makes "same chip, same determinism" provable:
 * the browser twin and the server replay both call it, and both must land on
 * the same stateHash as the live session.
 *
 * The run semantics below mirror SessionManager.executeRun EXACTLY — same
 * guards, same budgets, same boundaries. Any divergence here would be a
 * determinism bug; the verification suite cross-checks it.
 */
export function replayAttestation(
  origin: SessionOrigin,
  journal: JournalEvent[]
): Attestation {
  const admission =
    origin.kind === "artifact" && origin.artifactText
      ? admitArtifact(origin.artifactText)
      : admitBuiltin(origin.builtinId ?? "pragati");
  const core = buildCore(origin, admission);
  const machine = core.machine;
  const txAccum: number[] = [];
  let worldHash = WORLD_HASH_SEED;

  for (const ev of journal) {
    switch (ev.op) {
      case "pin":
        machine.setPin(ev.pin, ev.value === 1);
        break;
      case "rx":
        machine.feedRx(ev.bytes);
        break;
      case "reset":
        machine.load(core.asmImage, core.asmEntry);
        break;
      case "run": {
        const startCycle = machine.cycle;
        if (machine.state === "running" || machine.state === "breakpoint") {
          if (machine.state === "breakpoint") machine.resumeFromBreakpoint();
          if (ev.mode === "step") {
            machine.step();
          } else if (ev.mode === "tick") {
            machine.runBatch(ev.n ?? 0);
          } else if (ev.mode === "cycles") {
            const target = startCycle + (ev.n ?? 0);
            while (machine.state === "running" && machine.cycle < target) {
              machine.runBatch(4096);
            }
          } else {
            // halt — run to completion under the protocol budget
            while (machine.state === "running") {
              if (machine.cycle - startCycle >= GSP_LIMITS.maxCyclesPerRun) break;
              machine.runBatch(4096);
            }
          }
        }
        txAccum.push(...machine.drainTx());
        break;
      }
    }
    worldHash = foldWorldHash(worldHash, ev);
  }

  const snap = machine.snapshot();
  return {
    worldHash,
    stateHash: stateHashOf({
      regs: snap.regs,
      pc: snap.pc,
      flags: snap.flags,
      cycle: snap.cycle,
      ereg: snap.ereg,
      pinsIn: snap.pinsIn,
      pinsOut: snap.pinsOut,
      machineState: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      instrRetired: snap.instrRetired,
      chipRegs: snap.chipRegs,
      mem: Array.from(machine.mem),
      txAccum,
    }),
    cycle: snap.cycle,
    ereg: snap.ereg,
    state: snap.state,
    exitCode: snap.exitCode,
    fault: snap.fault,
    txTotal: txAccum.length,
    eventsApplied: journal.length,
  };
}

/* ========================================================================== *
 *  SessionManager
 * ========================================================================== */

interface ManagerState {
  sessions: Map<string, Session>;
  reaperRunning: boolean;
}

/** HMR/dev-safe global anchor (spec §10 — in-memory by design). */
const G = globalThis as unknown as { __gsic_gsp_manager?: ManagerState };

function managerState(): ManagerState {
  if (!G.__gsic_gsp_manager) {
    G.__gsic_gsp_manager = { sessions: new Map(), reaperRunning: false };
  }
  return G.__gsic_gsp_manager;
}

function newSessionId(): string {
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.randomUUID === "function") {
    return `gsp-${globalThis.crypto.randomUUID()}`;
  }
  const t = Date.now().toString(36);
  const r = Math.floor(Math.random() * 0xffffffff).toString(36);
  return `gsp-${t}-${r.padStart(7, "0")}`;
}

export class SessionManager {
  /* ------------------------------ lifecycle ------------------------------ */

  create(origin: SessionOrigin): SessionDescriptor {
    const st = managerState();
    this.reapIdle();

    const clockHz = Math.max(
      0,
      Math.min(GSP_LIMITS.clockHzMax, Math.floor(origin.clockHz || 0))
    );

    const admission =
      origin.kind === "artifact" && origin.artifactText
        ? admitArtifact(origin.artifactText)
        : admitBuiltin(origin.builtinId ?? "pragati");

    if (st.sessions.size >= GSP_LIMITS.maxSessions) {
      err("GSP-E05", "Session limit reached — destroy an idle session first", {
        active: st.sessions.size,
        limit: GSP_LIMITS.maxSessions,
      });
    }

    const core = buildCore({ ...origin, clockHz }, admission);
    const s: Session = {
      id: newSessionId(),
      createdAt: Date.now(),
      lastTouch: Date.now(),
      origin: {
        ...origin,
        clockHz,
        chipName: admission.chipName,
        artifactId: admission.artifactId,
        artifactText: admission.artifactText ?? origin.artifactText,
      },
      machine: core.machine,
      asmImage: core.asmImage,
      asmEntry: core.asmEntry,
      journal: [],
      journalFull: false,
      worldHash: WORLD_HASH_SEED,
      txAccum: [],
      txCursor: 0,
      stateHashCache: null,
      stateHashComputations: 0,
      tickTimer: null,
      clockRunning: true,
      subscribers: new Set(),
    };
    st.sessions.set(s.id, s);
    this.broadcast(s, {
      type: "session",
      id: s.id,
      chip: s.machine.chip.name,
      cycle: 0,
      ereg: 0,
      state: s.machine.state,
    });
    return this.describe(s);
  }

  get(id: string): Session {
    const s = managerState().sessions.get(id);
    if (!s) err("GSP-E01", `Unknown session ${id}`, { id });
    s.lastTouch = Date.now();
    return s;
  }

  list(): SessionDescriptor[] {
    this.reapIdle();
    return [...managerState().sessions.values()]
      .sort((a, b) => a.createdAt - b.createdAt)
      .map((s) => this.describe(s));
  }

  destroy(id: string): void {
    const st = managerState();
    const s = st.sessions.get(id);
    if (!s) err("GSP-E01", `Unknown session ${id}`, { id });
    this.stopTick(s);
    this.broadcast(s, { type: "destroy" });
    st.sessions.delete(id);
  }

  /** Drop sessions that have exceeded idleTimeoutMs — even if open streams exist (DoS fix). */
  reapIdle(timeoutMs: number = GSP_LIMITS.idleTimeoutMs): number {
    const st = managerState();
    if (st.reaperRunning) return 0;
    st.reaperRunning = true;
    let reaped = 0;
    try {
      const now = Date.now();
      for (const [id, s] of st.sessions) {
        if (now - s.lastTouch > timeoutMs) {
          this.stopTick(s);
          this.broadcast(s, { type: "destroy" });
          s.subscribers.clear();
          st.sessions.delete(id);
          reaped++;
        }
      }
    } finally {
      st.reaperRunning = false;
    }
    return reaped;
  }

  /** Return how many times computeStateHash was evaluated on this session. */
  getStateHashComputations(id: string): number {
    const s = managerState().sessions.get(id);
    if (!s) err("GSP-E01", `Unknown session ${id}`, { id });
    return s.stateHashComputations ?? 0;
  }

  /* ------------------------------- world I/O ----------------------------- */

  setPins(id: string, pins: { pin: number; value: 0 | 1 }[]): void {
    const s = this.get(id);
    if (pins.length > GSP_LIMITS.maxPinsBatch) {
      err("GSP-E08", `Pin batch exceeds maximum batch size (${GSP_LIMITS.maxPinsBatch})`, {
        count: pins.length,
        limit: GSP_LIMITS.maxPinsBatch,
      });
    }
    if (s.journalFull || s.journal.length + pins.length > GSP_LIMITS.journalMax) {
      s.journalFull = true;
      err(
        "GSP-E06",
        "Journal is full — the session can no longer prove itself; export the .gsj and start a new session",
        { journalLength: s.journal.length, limit: GSP_LIMITS.journalMax }
      );
    }
    for (const p of pins) {
      if (
        !Number.isInteger(p.pin) ||
        p.pin < 0 ||
        p.pin >= s.machine.pinsInCount
      ) {
        err("GSP-E08", `Invalid pin index ${p.pin}`, {
          pin: p.pin,
          pinsInCount: s.machine.pinsInCount,
        });
      }
    }
    for (const p of pins) {
      const ev: JournalEvent = {
        seq: s.journal.length + 1,
        op: "pin",
        pin: p.pin,
        value: p.value ? 1 : 0,
      };
      s.worldHash = foldWorldHash(s.worldHash, ev);
      s.journal.push(ev);
      s.journalFull = s.journal.length >= GSP_LIMITS.journalMax;
      s.machine.setPin(p.pin, p.value === 1);
      this.broadcast(s, {
        type: "world",
        op: "pin",
        pin: p.pin,
        value: p.value ? 1 : 0,
        worldHash: s.worldHash,
      });
    }
    s.stateHashCache = null;
    s.lastTouch = Date.now();
  }

  feedRx(id: string, bytes: number[]): void {
    const s = this.get(id);
    if (bytes.length > 1024) {
      err("GSP-E09", "RX batch exceeds 1024 bytes", { bytes: bytes.length });
    }
    if (s.journalFull || s.journal.length + 1 > GSP_LIMITS.journalMax) {
      s.journalFull = true;
      err(
        "GSP-E06",
        "Journal is full — the session can no longer prove itself; export the .gsj and start a new session",
        { journalLength: s.journal.length, limit: GSP_LIMITS.journalMax }
      );
    }
    const clean = bytes.map((b) => b & 0xff);
    const ev: JournalEvent = { seq: s.journal.length + 1, op: "rx", bytes: clean };
    s.worldHash = foldWorldHash(s.worldHash, ev);
    s.journal.push(ev);
    s.journalFull = s.journal.length >= GSP_LIMITS.journalMax;
    s.machine.feedRx(clean);
    this.broadcast(s, {
      type: "world",
      op: "rx",
      bytes: clean,
      worldHash: s.worldHash,
    });
    s.stateHashCache = null;
    s.lastTouch = Date.now();
  }

  /* --------------------------------- run --------------------------------- */

  run(
    id: string,
    mode: "halt" | "cycles" | "step",
    n?: number
  ): RunReport {
    const s = this.get(id);
    if (s.journalFull) {
      err("GSP-E06", "Journal is full — the session can no longer prove itself; export the .gsj and start a new session");
    }
    if (s.machine.state === "fault") {
      err("GSP-E12", "Chip has FAULTED — reset the session before running", {
        fault: s.machine.fault,
      });
    }

    let budget = 0;
    if (mode === "cycles") {
      budget = Math.max(1, Math.floor(n ?? 1000));
      if (budget > GSP_LIMITS.maxCyclesPerRun) {
        err("GSP-E07", "Run budget exceeds the protocol limit", {
          requested: budget,
          limit: GSP_LIMITS.maxCyclesPerRun,
        });
      }
    }

    const ev: JournalEvent = { seq: s.journal.length + 1, op: "run", mode, n: mode === "cycles" ? budget : undefined };
    s.worldHash = foldWorldHash(s.worldHash, ev);
    s.journal.push(ev);
    s.journalFull = s.journal.length >= GSP_LIMITS.journalMax;

    const report = this.executeRun(s, mode, budget);
    s.stateHashCache = report.stateHash;
    s.lastTouch = Date.now();
    return report;
  }

  /** Execute a journaled run event. Also used by the tick engine. */
  private executeRun(
    s: Session,
    mode: "halt" | "cycles" | "step" | "tick",
    budget: number
  ): RunReport {
    const startCycle = s.machine.cycle;
    const startState = s.machine.state;

    if (startState === "running" || startState === "breakpoint") {
      if (startState === "breakpoint") s.machine.resumeFromBreakpoint();
      if (mode === "step") {
        s.machine.step();
      } else if (mode === "tick") {
        s.machine.runBatch(budget);
      } else if (mode === "cycles") {
        const target = startCycle + budget;
        while (s.machine.state === "running" && s.machine.cycle < target) {
          s.machine.runBatch(4096);
        }
      } else {
        // halt — run to completion under the protocol budget
        while (s.machine.state === "running") {
          if (s.machine.cycle - startCycle >= GSP_LIMITS.maxCyclesPerRun) break;
          s.machine.runBatch(4096);
        }
      }
    }

    const tx = s.machine.drainTx();
    s.txAccum.push(...tx);
    const snap = s.machine.snapshot();
    // Performance rule (spec §6): stateHash is computed ONLY at rest points,
    // NEVER on every 100 ms tick!
    const stateHash = mode === "tick" ? (s.stateHashCache ?? "") : computeStateHash(s);

    this.broadcast(s, {
      type: "run",
      mode,
      retired: snap.instrRetired,
      cycle: snap.cycle,
      ereg: snap.ereg,
      state: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      pinsOut: snap.pinsOut,
      tx,
    });

    return {
      mode,
      retired: snap.instrRetired,
      cyclesConsumed: snap.cycle - startCycle,
      state: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      cycle: snap.cycle,
      ereg: snap.ereg,
      tx,
      worldHash: s.worldHash,
      stateHash,
    };
  }

  reset(id: string): SessionSnapshot {
    const s = this.get(id);
    if (s.journalFull) {
      err("GSP-E06", "Journal is full — export the .gsj and start a new session");
    }
    const ev: JournalEvent = { seq: s.journal.length + 1, op: "reset" };
    s.worldHash = foldWorldHash(s.worldHash, ev);
    s.journal.push(ev);
    s.journalFull = s.journal.length >= GSP_LIMITS.journalMax;
    s.machine.load(s.asmImage, s.asmEntry);
    s.stateHashCache = null;
    const snap = this.snapshot(id);
    this.broadcast(s, { type: "reset", cycle: 0, state: s.machine.state });
    return snap;
  }

  /* ------------------------------- reading ------------------------------- */

  snapshot(id: string): SessionSnapshot {
    const s = this.get(id);
    const snap = s.machine.snapshot();
    if (s.stateHashCache === null) s.stateHashCache = computeStateHash(s);
    return {
      id: s.id,
      chip: s.machine.chip.name,
      regs: snap.regs,
      pc: snap.pc,
      flags: snap.flags,
      cycle: snap.cycle,
      ereg: snap.ereg,
      pinsIn: snap.pinsIn,
      pinsOut: snap.pinsOut,
      pinsInCount: s.machine.pinsInCount,
      pinsOutCount: s.machine.pinsOutCount,
      banksIn: s.machine.chip.banksIn,
      banksOut: s.machine.chip.banksOut,
      state: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      instrRetired: snap.instrRetired,
      chipRegs: snap.chipRegs,
      worldHash: s.worldHash,
      stateHash: s.stateHashCache,
      txPending: snap.txPending,
      rxAwaiting: snap.rxAwaiting,
      journalLength: s.journal.length,
      journalFull: s.journalFull,
    };
  }

  /** Drain TX bytes produced since the last drain (host convenience). */
  drainTx(id: string): { bytes: number[]; total: number } {
    const s = this.get(id);
    const bytes = s.txAccum.slice(s.txCursor);
    s.txCursor = s.txAccum.length;
    s.lastTouch = Date.now();
    return { bytes, total: s.txAccum.length };
  }

  journal(id: string): JournalReport {
    const s = this.get(id);
    if (s.stateHashCache === null) s.stateHashCache = computeStateHash(s);
    const counts = { total: 0, pin: 0, rx: 0, run: 0, reset: 0 };
    for (const ev of s.journal) counts[ev.op]++;
    counts.total = s.journal.length;
    return {
      events: s.journal,
      worldHash: s.worldHash,
      stateHash: s.stateHashCache,
      counts,
    };
  }

  describe(s: Session): SessionDescriptor {
    const snap = s.machine.snapshot();
    if (s.stateHashCache === null) s.stateHashCache = computeStateHash(s);
    return {
      id: s.id,
      createdAt: new Date(s.createdAt).toISOString(),
      origin: s.origin,
      chip: s.machine.chip.name,
      state: snap.state,
      exitCode: snap.exitCode,
      cycle: snap.cycle,
      ereg: snap.ereg,
      worldHash: s.worldHash,
      stateHash: s.stateHashCache,
      journalLength: s.journal.length,
      journalFull: s.journalFull,
      txTotal: s.txAccum.length,
      subscribers: s.subscribers.size,
    };
  }

  /* ---------------------------- the twin proof ---------------------------- */

  /** Arm / pause the live clock. A HOST action — not a world input: the journal
   *  records what ran, never when, so pausing cannot affect replay. */
  setClock(id: string, running: boolean): { clockRunning: boolean; cycle: number; state: string } {
    const s = this.get(id);
    s.clockRunning = running;
    if (!running) {
      this.stopTick(s);
    } else if (s.subscribers.size > 0) {
      this.startTick(s);
    }
    s.lastTouch = Date.now();
    const snap = s.machine.snapshot();
    return { clockRunning: s.clockRunning, cycle: snap.cycle, state: snap.state };
  }

  replay(id: string): ReplayProof {
    const s = this.get(id);
    // NEVER trust a cached rest-point hash here: the journal may have grown
    // since it was set. Force a fresh computation — this whole method is
    // synchronous, so live state and journal cannot interleave with ticks.
    s.stateHashCache = null;
    const live = this.describe(s);
    const rep = replayAttestation(s.origin, s.journal);
    const liveAt = {
      worldHash: live.worldHash,
      stateHash: live.stateHash,
      cycle: live.cycle,
      ereg: live.ereg,
      state: live.state,
    };
    const replayAt = {
      worldHash: rep.worldHash,
      stateHash: rep.stateHash,
      cycle: rep.cycle,
      ereg: rep.ereg,
      state: rep.state,
    };
    const match =
      liveAt.worldHash === replayAt.worldHash &&
      liveAt.stateHash === replayAt.stateHash &&
      liveAt.cycle === replayAt.cycle &&
      liveAt.ereg === replayAt.ereg;
    if (!match) {
      // Determinism violation — this is the alarm the protocol exists to raise.
      this.broadcast(s, {
        type: "notice",
        message: "REPLAY MISMATCH — determinism violation detected (GSP-E11).",
      });
    }
    return {
      match,
      live: liveAt,
      replay: replayAt,
      eventsReplayed: rep.eventsApplied,
    };
  }

  /* -------------------------------- export ------------------------------- */

  exportGsj(id: string): GsjExport {
    const s = this.get(id);
    const d = this.describe(s);
    const snap = s.machine.snapshot();
    return {
      gsj: {
        format: "GSJ-1",
        tool: GSP_TOOL,
        protocol: "GSP-1 v1.0",
        exported: new Date().toISOString(),
        authors: [
          "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
          "Z.AI",
        ],
        license: "Apache-2.0",
      },
      origin: s.origin,
      journal: s.journal,
      result: {
        worldHash: d.worldHash,
        stateHash: d.stateHash,
        cycle: snap.cycle,
        ereg: snap.ereg,
        state: snap.state,
        exitCode: snap.exitCode,
        fault: snap.fault,
        txTotal: s.txAccum.length,
      },
    };
  }

  /* ---------------------------- SSE / live clock -------------------------- */

  subscribe(id: string, fn: (ev: GspEvent) => void): () => void {
    const s = this.get(id);
    if (s.subscribers.size >= GSP_LIMITS.maxSubscribersPerSession) {
      err("GSP-E05", "Subscriber limit reached for session", {
        active: s.subscribers.size,
        limit: GSP_LIMITS.maxSubscribersPerSession,
      });
    }
    s.subscribers.add(fn);
    this.startTick(s);
    s.lastTouch = Date.now();
    return () => {
      s.subscribers.delete(fn);
      if (s.subscribers.size === 0) this.stopTick(s);
    };
  }

  private startTick(s: Session): void {
    if (s.tickTimer || s.origin.clockHz <= 0 || s.journalFull || !s.clockRunning) return;
    const instrPerTick = Math.max(1, Math.floor(s.origin.clockHz / 10));
    s.tickTimer = setInterval(() => {
      if (s.machine.state !== "running" || s.journalFull || !s.clockRunning) {
        this.stopTick(s);
        return;
      }
      const ev: JournalEvent = {
        seq: s.journal.length + 1,
        op: "run",
        mode: "tick",
        n: instrPerTick,
      };
      s.worldHash = foldWorldHash(s.worldHash, ev);
      s.journal.push(ev);
      s.journalFull = s.journal.length >= GSP_LIMITS.journalMax;
      this.executeRun(s, "tick", instrPerTick);
      s.stateHashCache = null; // tick results are not rest points
    }, 100);
  }

  private stopTick(s: Session): void {
    if (s.tickTimer) {
      clearInterval(s.tickTimer);
      s.tickTimer = null;
    }
  }

  private broadcast(s: Session, ev: GspEvent): void {
    for (const fn of s.subscribers) {
      try {
        fn(ev);
      } catch {
        // a broken subscriber must never break the runtime
      }
    }
  }
}

/** Process-wide singleton (HMR-safe).
 *
 *  The singleton is validated against the class PROTOCOL_REV: when the module
 *  is hot-reloaded with new methods, the stale instance (which lacks them) is
 *  replaced by a fresh one — while every live Session survives, because they
 *  live in the globalThis state map, not on the manager instance.
 */
export const GSP_MANAGER_REV = 3;

export function getSessionManager(): SessionManager {
  const G2 = globalThis as unknown as {
    __gsic_gsp_singleton?: SessionManager;
    __gsic_gsp_rev?: number;
  };
  if (!G2.__gsic_gsp_singleton || G2.__gsic_gsp_rev !== GSP_MANAGER_REV) {
    G2.__gsic_gsp_singleton = new SessionManager();
    G2.__gsic_gsp_rev = GSP_MANAGER_REV;
  }
  return G2.__gsic_gsp_singleton;
}

/** Test/admin helper — wipe every session (verification suite only). */
export function resetManagerForTests(): void {
  const st = managerState();
  for (const [, s] of st.sessions) {
    if (s.tickTimer) clearInterval(s.tickTimer);
  }
  st.sessions.clear();
  const G2 = globalThis as unknown as { __gsic_gsp_singleton?: SessionManager };
  G2.__gsic_gsp_singleton = undefined;
}

/** Serialize a GSJ export to text (used by the export route). */
export function serializeGsj(x: GsjExport): string {
  void serializeArtifact; // (fabric serialization stays the artifact's domain)
  return JSON.stringify(x, null, 2) + "\n";
}

export type { GspError };
