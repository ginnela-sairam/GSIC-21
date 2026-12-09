/**
 * ============================================================================
 *  GSIC-21 · CLUSTER — the GICP-1 Virtual Backplane (Iteration 7 "CLUSTER")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  CHIPS FIND EACH OTHER.
 *
 *  A Backplane is MANY chips pretending to be ONE board:
 *
 *        ┌────────────────────────────────────────────────────┐
 *        │  socket A (PRAGATI-G1)      socket B (GAGAN-C1)    │
 *        │  socket C (ARYABHATA-G1)    …up to 12 sockets      │
 *        │                                                    │
 *        │  WIRES   A.OUT0 ──────────────► B.IN0   (level)    │
 *        │  BUSES   SENSE[4]: one driver, many listeners      │
 *        │  GICP    the mailbox window — word datagrams,      │
 *        │          discovery by name hash, reply-to-sender   │
 *        └────────────────────────────────────────────────────┘
 *
 *  THE TICK (the determinism contract, locked):
 *    PHASE A · SETTLE  — every net reads its driver's output pins (stable
 *                        since the last tick) and drives the receivers'
 *                        input pins. No in-tick racing: a wire is a
 *                        registered latch, one board tick of flight.
 *    PHASE B · EXECUTE — every socket, in DECLARATION ORDER, retires up to
 *                        its `rate` instructions on its own real machine.
 *    PHASE C · DELIVER — GICP outboxes drain into inboxes, socket 0's
 *                        words first, FIFO within a socket. A word posted in
 *                        tick N is readable in tick N+1.
 *    PHASE D · DRAIN   — each machine's TX bytes move to the session log.
 *
 *  Same board + same world journal ⇒ same tick, same wires, same mailboxes,
 *  same stateHash — on any conforming runtime, forever. LOCAL == REPLAY at
 *  cluster scale: the Cluster Twin Proof re-executes the board's journal on
 *  a fresh Backplane and compares attestations.
 *
 *  The AISC-1 ISA stays frozen. The mailbox is packaging, exactly like the
 *  TEJAS MMIO window of Iteration 5: a memory overlay, not an opcode.
 * ============================================================================
 */

import { Machine, type MemOverlay } from "./simulator";
import type { ChipDefinition } from "./isa-spec";
import { CHIP_ENTRIES } from "./chips";
import { compileGnet, type CheckedBoard, type ChipResolver } from "./gnet";
import { admitArtifact } from "./gsp-server";
import { stateHashOf } from "./gsp";
import { canonicalJson, HASH_ALGORITHM, type LintFinding } from "./fabric";
import { sha256Hex } from "./sha256";

/* ========================================================================== *
 *  Protocol identity
 * ========================================================================== */

export const GICP_VERSION = "GICP-1 v1.0";
export const GICP_TOOL = "GSIC-21 BOARD 1.0";
export const GSB_FORMAT = "GSB-1";

/** Hard limits — part of the board contract. */
export const GICP_LIMITS = {
  /** Maximum sockets on one board (GNet enforces the same bound). */
  maxSockets: 12,
  /** The GICP mailbox window, in words, reserved in each socket's map. */
  mailboxWindow: 16,
  /** Maximum RX bytes fed to one socket per journal event. */
  maxRxBatch: 1024,
  /** Default instructions per tick when a socket declares none. */
  defaultRate: 1,
  /** Maximum ticks a single run call may retire. */
  maxTicksPerRun: 200_000,
} as const;

/** GICP error catalog — stable codes are the cluster's promise. */
export type GicErrorCode =
  | "GIC-E01" // unknown socket index
  | "GIC-E02" // the world cannot fight a wire (net-owned input pin)
  | "GIC-E03" // pin index out of range
  | "GIC-E04" // RX batch too large
  | "GIC-E05" // artifact/board rejected (parse / integrity / certification)
  | "GIC-E06" // tick budget exceeded
  | "GIC-E07" // board source does not compile (parse / check)
  | "GIC-E08"; // internal misuse

export class GicError extends Error {
  constructor(
    public readonly code: GicErrorCode,
    message: string,
    public readonly detail?: unknown
  ) {
    super(message);
    this.name = "GicError";
  }
}

function gerr(code: GicErrorCode, message: string, detail?: unknown): never {
  throw new GicError(code, message, detail);
}

/* ========================================================================== *
 *  The GICP mailbox register file (offsets from the window base)
 * ========================================================================== */

export const GICP_MMIO = {
  /** RW  write 1 → reset this socket's mailbox counters. Read → version 0x0100. */
  ICCTL: 0,
  /** RO  board tick counter. */
  ICCLK: 1,
  /** RO  number of sockets on the board. */
  ICNPE: 2,
  /** WO  select the peer socket (0..N-1) the next ICTX posts to. */
  ICSEL: 3,
  /** RO  selected peer descriptor: (pinsIn << 16) | (pinsOut << 8) | xinsCount. */
  ICDSC: 4,
  /** RO  selected peer name hash — FNV-1a 32 of the chip NAME. WHO are you? */
  ICNMH: 5,
  /** WO  post one word to the selected peer's inbox. */
  ICTX: 6,
  /** RO  pop one word from MY inbox (0 when empty — check ICSTAT bit 0). */
  ICRX: 7,
  /** RO  bit0 rxEmpty · bit1 peerValid · bits 16..31 rxPending (capped). */
  ICSTAT: 8,
  /** RO  socket index of the sender of the last popped word (-1 = none yet). */
  ICSRC: 9,
  /** RO  words this socket has posted since the last counter reset. */
  ICTXC: 10,
  /** RO  words delivered to this socket's inbox since the last counter reset. */
  ICRXC: 11,
} as const;

/** FNV-1a 32-bit — the name hash a chip searches the backplane for. */
export function peerNameHash(name: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < name.length; i++) {
    h ^= name.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/* ========================================================================== *
 *  The cluster journal — the world's side of the board
 * ========================================================================== */

/**
 * A cluster journal event is a WORLD INPUT or a RUN BOUNDARY, nothing else.
 * `sock` disambiguates which socket heard the world. Results are derived,
 * never stored — that is why board replay cannot drift.
 */
export type ClusterEvent =
  | { seq: number; op: "pin"; sock: number; pin: number; value: 0 | 1 }
  | { seq: number; op: "rx"; sock: number; bytes: number[] }
  | { seq: number; op: "run"; ticks: number }
  | { seq: number; op: "reset" };

/** Domain-separated seed — the cluster hash starts from a fixed constant. */
export const CLUSTER_WORLD_SEED = sha256Hex("GSIC-GICP1-WORLD");

export function foldClusterHash(prev: string, ev: ClusterEvent): string {
  return sha256Hex(prev + canonicalJson(ev));
}

/* ========================================================================== *
 *  Mailbox state (per participating socket)
 * ========================================================================== */

interface MailboxState {
  /** Selected peer index for ICTX (defaults to self — introspection). */
  sel: number;
  /** Words this socket posted, since the last counter reset. */
  tx: number;
  /** Words delivered to this socket, since the last counter reset. */
  rx: number;
  /** Posts dropped (no valid peer selected). */
  dropped: number;
  /** Sender of the last popped word; -1 until the first pop. */
  lastSrc: number;
  /** The inbox: delivered words with their senders, FIFO. */
  inbox: { src: number; word: number }[];
  /** The outbox: words posted this tick, drained at PHASE C. */
  outbox: { dst: number; word: number }[];
}

/* ========================================================================== *
 *  Snapshots — what the board looks like at a rest point
 * ========================================================================== */

export interface SocketSnapshot {
  name: string;
  chip: string;
  chipRef: string;
  state: string;
  exitCode: number | null;
  fault: string | null;
  pc: number;
  cycle: number;
  ereg: number;
  instrRetired: number;
  rate: number;
  pinsIn: number;
  pinsOut: number;
  pinsInCount: number;
  pinsOutCount: number;
  /** Input pins the world may still drive (not owned by any net). */
  edgePins: number[];
  mailbox: {
    sel: number;
    peerValid: boolean;
    tx: number;
    rx: number;
    pending: number;
    lastSrc: number;
    dropped: number;
  } | null;
  txTotal: number;
}

export interface NetSnapshot {
  label: string;
  kind: "wire" | "bus";
  width: number;
  driver: string;
  receivers: string[];
  /** Live value: bit 0 = first pin of the net. */
  value: number;
}

export interface ClusterSnapshot {
  board: string;
  tick: number;
  sockets: SocketSnapshot[];
  nets: NetSnapshot[];
  mailbox: { present: boolean; base: number; sockets: string[] };
  journalLength: number;
  worldHash: string;
  stateHash: string;
  alive: boolean;
  haltedAll: boolean;
  faults: string[];
}

/* ========================================================================== *
 *  The Backplane
 * ========================================================================== */

export interface BackplaneOptions {
  /** Compiled board (from compileGnet). */
  board: CheckedBoard;
  /** The chip resolver the board was compiled with (replay needs it too). */
  resolver: ChipResolver;
}

/**
 * The multi-chip board runtime. Pure TypeScript, zero platform APIs — the
 * same object powers the Foundry CLUSTER tab, the verification suite and
 * the Cluster Twin Proof.
 */
export class Backplane {
  readonly board: CheckedBoard;
  readonly resolver: ChipResolver;
  readonly machines: Machine[] = [];
  readonly socketIndex = new Map<string, number>();

  /** Board ticks elapsed since construction (or the last reset). */
  boardTick = 0;

  /** The cluster journal — the replay truth. */
  journal: ClusterEvent[] = [];
  worldHash = CLUSTER_WORLD_SEED;

  /** Every TX byte every socket has ever spoken (per socket). */
  readonly txAccum: number[][] = [];
  private readonly txCursor: number[] = [];

  private readonly mailboxes: (MailboxState | null)[] = [];
  private readonly mailboxSockets: number[] = [];
  private nextSeq = 1;

  constructor(opts: BackplaneOptions) {
    this.board = opts.board;
    this.resolver = opts.resolver;

    this.board.sockets.forEach((s, i) => this.socketIndex.set(s.name, i));

    for (let i = 0; i < this.board.sockets.length; i++) {
      const spec = this.board.sockets[i];
      const m = new Machine(spec.chip);
      m.load(spec.image, spec.entry);
      this.machines.push(m);
      this.txAccum.push([]);
      this.txCursor.push(0);
      this.mailboxes.push(null);
    }

    if (this.board.mailbox.present) {
      for (const sockIdx of this.board.mailbox.sockets) {
        this.installMailbox(sockIdx);
        this.mailboxSockets.push(sockIdx);
      }
    }
  }

  /* ------------------------------ world inputs ---------------------------- */

  private sock(nameOrIndex: number | string): number {
    if (typeof nameOrIndex === "number") {
      if (nameOrIndex < 0 || nameOrIndex >= this.machines.length) {
        gerr("GIC-E01", `Unknown socket index ${nameOrIndex}`, { sockets: this.machines.length });
      }
      return nameOrIndex;
    }
    const i = this.socketIndex.get(nameOrIndex);
    if (i === undefined) gerr("GIC-E01", `Unknown socket '${nameOrIndex}'`);
    return i;
  }

  /** Input pins the world may still drive on this socket (edge pins). */
  edgePins(sock: number | string): number[] {
    const i = this.sock(sock);
    const out: number[] = [];
    for (let p = 0; p < this.machines[i].pinsInCount; p++) {
      if (!this.board.ownedInputs.has(`${this.board.sockets[i].name}:${p}`)) out.push(p);
    }
    return out;
  }

  /** Drive a world input pin on a socket — journaled, and only on EDGE pins. */
  setEdgePin(sock: number | string, pin: number, value: 0 | 1): void {
    const i = this.sock(sock);
    const name = this.board.sockets[i].name;
    if (!Number.isInteger(pin) || pin < 0 || pin >= this.machines[i].pinsInCount) {
      gerr("GIC-E03", `Input pin ${pin} does not exist on socket '${name}' (0..${this.machines[i].pinsInCount - 1})`);
    }
    if (this.board.ownedInputs.has(`${name}:${pin}`)) {
      gerr(
        "GIC-E02",
        `IN${pin} on socket '${name}' is owned by ${this.board.ownedInputs.get(`${name}:${pin}`)} — the world cannot fight a wire`,
      );
    }
    const ev: ClusterEvent = { seq: this.nextSeq++, op: "pin", sock: i, pin, value: value ? 1 : 0 };
    this.journal.push(ev);
    this.worldHash = foldClusterHash(this.worldHash, ev);
    this.machines[i].setPin(pin, value === 1);
  }

  /** Feed RX bytes to one socket — journaled. */
  feedRx(sock: number | string, bytes: number[] | string): void {
    const i = this.sock(sock);
    const clean = typeof bytes === "string"
      ? Array.from(bytes).map((c) => c.charCodeAt(0) & 0xff)
      : bytes.map((b) => b & 0xff);
    if (clean.length > GICP_LIMITS.maxRxBatch) {
      gerr("GIC-E04", `RX batch of ${clean.length} bytes exceeds ${GICP_LIMITS.maxRxBatch}`);
    }
    if (clean.length === 0) return;
    const ev: ClusterEvent = { seq: this.nextSeq++, op: "rx", sock: i, bytes: clean };
    this.journal.push(ev);
    this.worldHash = foldClusterHash(this.worldHash, ev);
    this.machines[i].feedRx(clean);
  }

  /* -------------------------------- the tick ------------------------------- */

  /**
   * One board tick, NOTARIZED: journals a run event {ticks: 1} before the
   * phases run. Every execution boundary is journaled — that is why the
   * Cluster Twin Proof can never drift.
   */
  tick(): void {
    const ev: ClusterEvent = { seq: this.nextSeq++, op: "run", ticks: 1 };
    this.journal.push(ev);
    this.worldHash = foldClusterHash(this.worldHash, ev);
    this.tickOnce();
  }

  /**
   * The raw tick, without journaling — SETTLE → EXECUTE → DELIVER → DRAIN.
   * Replay internals (the journal already carries the boundary); hosts use
   * tick() or runTicks() so every cycle they cause is on the record.
   */
  tickOnce(): void {
    // PHASE A — settle nets from the drivers' output pins.
    for (const w of this.board.wires) {
      const di = this.socketIndex.get(w.from.sock)!;
      const bit = ((this.machines[di].pinsOut >>> w.from.pin) & 1) === 1;
      for (const t of w.to) {
        const ti = this.socketIndex.get(t.sock)!;
        this.machines[ti].setPin(t.pin, bit);
      }
    }
    for (const b of this.board.buses) {
      const di = this.socketIndex.get(b.drive.sock)!;
      let word = 0;
      for (let k = 0; k < b.width; k++) {
        word |= ((this.machines[di].pinsOut >>> (b.drive.start + k)) & 1) << k;
      }
      for (const l of b.listens) {
        const li = this.socketIndex.get(l.sock)!;
        for (let k = 0; k < b.width; k++) {
          this.machines[li].setPin(l.start + k, ((word >>> k) & 1) === 1);
        }
      }
    }

    // PHASE B — execute every socket, in declaration order.
    for (let i = 0; i < this.machines.length; i++) {
      this.machines[i].runBatch(this.board.sockets[i].rate);
    }

    // PHASE C — deliver mailboxes, socket 0's words first (FIFO within).
    for (let i = 0; i < this.machines.length; i++) {
      const mb = this.mailboxes[i];
      if (!mb) continue;
      for (const msg of mb.outbox) {
        const dst = this.mailboxes[msg.dst];
        if (!dst) { mb.dropped++; continue; }
        dst.inbox.push({ src: i, word: msg.word });
        dst.rx++;
      }
      mb.outbox = [];
    }

    // PHASE D — drain TX streams into the session log.
    for (let i = 0; i < this.machines.length; i++) {
      this.txAccum[i].push(...this.machines[i].drainTx());
    }

    this.boardTick++;
  }

  /** Run exactly `ticks` board ticks as ONE journaled run event. */
  runTicks(ticks: number): { ticks: number; tick: number; haltedAll: boolean } {
    if (!Number.isInteger(ticks) || ticks < 1) {
      gerr("GIC-E06", `ticks must be a positive integer (got ${ticks})`);
    }
    if (ticks > GICP_LIMITS.maxTicksPerRun) {
      gerr("GIC-E06", `Run of ${ticks} ticks exceeds the ${GICP_LIMITS.maxTicksPerRun} budget`);
    }
    const ev: ClusterEvent = { seq: this.nextSeq++, op: "run", ticks };
    this.journal.push(ev);
    this.worldHash = foldClusterHash(this.worldHash, ev);
    for (let i = 0; i < ticks; i++) this.tickOnce();
    return { ticks, tick: this.boardTick, haltedAll: this.haltedAll };
  }

  get haltedAll(): boolean {
    return this.machines.every((m) => m.state === "halted" || m.state === "fault" || m.state === "idle");
  }

  get alive(): boolean {
    return this.machines.some((m) => m.state === "running" || m.state === "breakpoint");
  }

  /** Board power cycle: programs reload, mailboxes clear, tick restarts.
   *  Journaled — replay reconstructs the same fresh board. */
  reset(): void {
    const ev: ClusterEvent = { seq: this.nextSeq++, op: "reset" };
    this.journal.push(ev);
    this.worldHash = foldClusterHash(this.worldHash, ev);
    this.powerCycle();
  }

  /**
   * Reset WITHOUT journaling — the replay engine's private door. Users and
   * hosts call reset(); replayCluster re-applies the journaled event itself
   * and must not double-journal.
   */
  powerCycle(): void {
    for (let i = 0; i < this.machines.length; i++) {
      const spec = this.board.sockets[i];
      this.machines[i].overlay = undefined;
      this.machines[i].load(spec.image, spec.entry);
      this.machines[i].regs[15] = this.machines[i].memAddrMax;
    }
    if (this.board.mailbox.present) {
      for (const sockIdx of this.board.mailbox.sockets) this.installMailbox(sockIdx);
    }
    this.boardTick = 0;
  }

  /** Wire one socket's GICP window into its address space (constructor + reset). */
  private installMailbox(sockIdx: number): void {
    const base = this.board.mailbox.base;
    const overlay: MemOverlay = {
      base,
      read: (addr) => this.mailboxRead(sockIdx, addr - base),
      write: (addr, v) => this.mailboxWrite(sockIdx, addr - base, v),
    };
    this.machines[sockIdx].overlay = overlay;
    // The board owns the top of this die from `base` up — exactly like a
    // real SoC's peripheral window. The stack grows from just below it.
    this.machines[sockIdx].regs[15] = base - 1;
    this.mailboxes[sockIdx] = {
      sel: sockIdx, tx: 0, rx: 0, dropped: 0, lastSrc: -1, inbox: [], outbox: [],
    };
  }

  /* ------------------------------ the mailbox ------------------------------ */

  private mailboxRead(sockIdx: number, off: number): number {
    const mb = this.mailboxes[sockIdx];
    if (!mb || off < 0 || off >= GICP_LIMITS.mailboxWindow) return 0;
    switch (off) {
      case GICP_MMIO.ICCTL:
        return 0x0100; // GICP-1 v1.0
      case GICP_MMIO.ICCLK:
        return this.boardTick | 0;
      case GICP_MMIO.ICNPE:
        return this.machines.length;
      case GICP_MMIO.ICDSC: {
        const peer = this.machines[mb.sel];
        if (!peer) return 0;
        return (
          ((peer.pinsInCount & 0xff) << 16) |
          ((peer.pinsOutCount & 0xff) << 8) |
          (peer.chip.extensions.size & 0xff)
        );
      }
      case GICP_MMIO.ICNMH:
        return this.machines[mb.sel] ? peerNameHash(this.machines[mb.sel].chip.name) : 0;
      case GICP_MMIO.ICRX: {
        if (mb.inbox.length === 0) return 0;
        const msg = mb.inbox.shift()!;
        mb.lastSrc = msg.src;
        return msg.word | 0;
      }
      case GICP_MMIO.ICSTAT: {
        const empty = mb.inbox.length === 0 ? 1 : 0;
        const valid = mb.sel >= 0 && mb.sel < this.machines.length ? 2 : 0;
        const pending = Math.min(mb.inbox.length, 0xffff);
        return empty | valid | (pending << 16);
      }
      case GICP_MMIO.ICSRC:
        return mb.lastSrc;
      case GICP_MMIO.ICTXC:
        return mb.tx;
      case GICP_MMIO.ICRXC:
        return mb.rx;
      default:
        return 0;
    }
  }

  private mailboxWrite(sockIdx: number, off: number, value: number): void {
    const mb = this.mailboxes[sockIdx];
    if (!mb || off < 0 || off >= GICP_LIMITS.mailboxWindow) return;
    switch (off) {
      case GICP_MMIO.ICCTL:
        if (value === 1) {
          // counter reset (the board itself is not resettable from a socket)
          mb.tx = 0;
          mb.rx = 0;
          mb.dropped = 0;
        }
        return;
      case GICP_MMIO.ICSEL: {
        const v = value | 0;
        if (v >= 0 && v < this.machines.length) mb.sel = v;
        return;
      }
      case GICP_MMIO.ICTX: {
        if (mb.sel < 0 || mb.sel >= this.machines.length || !this.mailboxes[mb.sel]) {
          mb.dropped++;
          return;
        }
        mb.outbox.push({ dst: mb.sel, word: value | 0 });
        mb.tx++;
        return;
      }
      default:
        return; // read-only registers ignore writes
    }
  }

  /** Mailbox observability (UI + tests). */
  mailboxState(sock: number | string): MailboxState | null {
    return this.mailboxes[this.sock(sock)];
  }

  /* -------------------------------- reading -------------------------------- */

  /** New TX bytes since the last drain (host convenience, not state). */
  drainSocketTx(sock: number | string): number[] {
    const i = this.sock(sock);
    const bytes = this.txAccum[i].slice(this.txCursor[i]);
    this.txCursor[i] = this.txAccum[i].length;
    return bytes;
  }

  netValues(): NetSnapshot[] {
    const nets: NetSnapshot[] = [];
    for (const w of this.board.wires) {
      const di = this.socketIndex.get(w.from.sock)!;
      nets.push({
        label: w.label,
        kind: "wire",
        width: 1,
        driver: `${w.from.sock}.OUT${w.from.pin}`,
        receivers: w.to.map((t) => `${t.sock}.IN${t.pin}`),
        value: (this.machines[di].pinsOut >>> w.from.pin) & 1,
      });
    }
    for (const b of this.board.buses) {
      const di = this.socketIndex.get(b.drive.sock)!;
      let word = 0;
      for (let k = 0; k < b.width; k++) {
        word |= ((this.machines[di].pinsOut >>> (b.drive.start + k)) & 1) << k;
      }
      nets.push({
        label: b.name,
        kind: "bus",
        width: b.width,
        driver: `${b.drive.sock}.OUT[${b.drive.start}..${b.drive.start + b.width - 1}]`,
        receivers: b.listens.map((l) => `${l.sock}.IN[${l.start}..${l.start + b.width - 1}]`),
        value: word,
      });
    }
    return nets;
  }

  snapshot(): ClusterSnapshot {
    const sockets: SocketSnapshot[] = this.board.sockets.map((s, i) => {
      const m = this.machines[i];
      const snap = m.snapshot();
      const mb = this.mailboxes[i];
      return {
        name: s.name,
        chip: m.chip.name,
        chipRef: s.chipRef,
        state: snap.state,
        exitCode: snap.exitCode,
        fault: snap.fault,
        pc: snap.pc,
        cycle: snap.cycle,
        ereg: snap.ereg,
        instrRetired: snap.instrRetired,
        rate: s.rate,
        pinsIn: snap.pinsIn,
        pinsOut: snap.pinsOut,
        pinsInCount: m.pinsInCount,
        pinsOutCount: m.pinsOutCount,
        edgePins: this.edgePins(i),
        mailbox: mb
          ? {
              sel: mb.sel,
              peerValid: mb.sel >= 0 && mb.sel < this.machines.length,
              tx: mb.tx,
              rx: mb.rx,
              pending: mb.inbox.length,
              lastSrc: mb.lastSrc,
              dropped: mb.dropped,
            }
          : null,
        txTotal: this.txAccum[i].length,
      };
    });
    return {
      board: this.board.name,
      tick: this.boardTick,
      sockets,
      nets: this.netValues(),
      mailbox: {
        present: this.board.mailbox.present,
        base: this.board.mailbox.base,
        sockets: this.board.mailbox.sockets.map((i) => this.board.sockets[i].name),
      },
      journalLength: this.journal.length,
      worldHash: this.worldHash,
      stateHash: this.stateHash(),
      alive: this.alive,
      haltedAll: this.haltedAll,
      faults: this.machines
        .map((m, i) => (m.fault ? `[${this.board.sockets[i].name}] ${m.fault}` : null))
        .filter((x): x is string => x !== null),
    };
  }

  /** The cluster attestation: every socket's full machine + nets + mailboxes. */
  stateHash(): string {
    const sockHashes = this.machines.map((m, i) => {
      const snap = m.snapshot();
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
        mem: Array.from(m.mem),
        txAccum: this.txAccum[i],
      });
    });
    const nets = this.netValues().map((n) => [n.label, n.value >>> 0]);
    const mail = this.mailboxes.map((mb) =>
      mb
        ? {
            sel: mb.sel,
            tx: mb.tx,
            rx: mb.rx,
            dropped: mb.dropped,
            lastSrc: mb.lastSrc,
            inbox: mb.inbox.map((x) => [x.src, x.word >>> 0]),
          }
        : null
    );
    return sha256Hex(
      canonicalJson({
        v: 1,
        board: this.board.name,
        tick: this.boardTick,
        socks: sockHashes,
        nets,
        mail,
      })
    );
  }

  /** Short digest for UI badges. */
  get digest(): string {
    return this.stateHash().slice(0, 8);
  }
}

/* ========================================================================== *
 *  Replay — the Cluster Twin Proof
 * ========================================================================== */

export interface ClusterReplayAttestation {
  worldHash: string;
  stateHash: string;
  tick: number;
  eventsApplied: number;
  faults: string[];
}

/**
 * Deterministically re-execute a checked board + cluster journal on a FRESH
 * private Backplane. Mirrors the Backplane's own semantics exactly: same
 * guards, same tick phases, same delivery order. The browser twin and the
 * verification suite both call this — both must land on the live hashes.
 */
export function replayCluster(
  board: CheckedBoard,
  resolver: ChipResolver,
  journal: ClusterEvent[]
): ClusterReplayAttestation {
  const bp = new Backplane({ board, resolver });
  for (const ev of journal) {
    switch (ev.op) {
      case "pin":
        bp.machines[ev.sock].setPin(ev.pin, ev.value === 1);
        break;
      case "rx":
        bp.machines[ev.sock].feedRx(ev.bytes);
        break;
      case "reset":
        bp.powerCycle();
        break;
      case "run":
        for (let i = 0; i < ev.ticks; i++) bp.tickOnce();
        break;
    }
    bp.worldHash = foldClusterHash(bp.worldHash, ev);
  }
  return {
    worldHash: bp.worldHash,
    stateHash: bp.stateHash(),
    tick: bp.boardTick,
    eventsApplied: journal.length,
    faults: bp.machines
      .map((m, i) => (m.fault ? `[${board.sockets[i].name}] ${m.fault}` : null))
      .filter((x): x is string => x !== null),
  };
}

export interface ClusterTwinProof {
  match: boolean;
  live: { worldHash: string; stateHash: string; tick: number };
  replay: { worldHash: string; stateHash: string; tick: number };
  eventsReplayed: number;
}

/**
 * THE CLUSTER TWIN PROOF — re-execute the board's journal on a fresh,
 * identically-constructed Backplane and compare attestations. If the world
 * inputs and the board's reaction are honestly recorded, the hashes match.
 */
export function clusterTwinProof(bp: Backplane): ClusterTwinProof {
  const rep = replayCluster(bp.board, bp.resolver, bp.journal);
  const live = { worldHash: bp.worldHash, stateHash: bp.stateHash(), tick: bp.boardTick };
  return {
    match:
      rep.worldHash === live.worldHash &&
      rep.stateHash === live.stateHash &&
      rep.tick === live.tick,
    live,
    replay: { worldHash: rep.worldHash, stateHash: rep.stateHash, tick: rep.tick },
    eventsReplayed: rep.eventsApplied,
  };
}

/* ========================================================================== *
 *  Chip resolution — built-ins, artifacts, session chips
 * ========================================================================== */

/** The standard resolver: built-in library chips by name or id. */
export function builtinChipResolver(ref: string): ChipDefinition | null {
  const entry = CHIP_ENTRIES.find((e) => e.label === ref || e.id === ref);
  return entry ? entry.make() : null;
}

/**
 * Build a resolver over embedded artifacts (GSB-1 `chips` map) with the
 * built-ins as fallback. Artifacts are admitted BY PROOF — re-hashed,
 * re-compiled, vectors re-run — exactly like GSP-1 admission.
 */
export function makeArtifactResolver(
  artifacts: Record<string, string>,
  fallback: ChipResolver = builtinChipResolver
): { resolver: ChipResolver; admitted: string[]; rejected: { ref: string; reason: string }[] } {
  const cache = new Map<string, ChipDefinition | null>();
  const admitted: string[] = [];
  const rejected: { ref: string; reason: string }[] = [];
  for (const [ref, text] of Object.entries(artifacts)) {
    try {
      const a = admitArtifact(text);
      admitted.push(a.artifactId ?? ref);
      cache.set(ref, a.makeChip().chip);
    } catch (e) {
      rejected.push({ ref, reason: e instanceof Error ? e.message : String(e) });
      cache.set(ref, null);
    }
  }
  return {
    resolver: (ref) => {
      if (cache.has(ref)) return cache.get(ref) ?? null;
      return fallback(ref);
    },
    admitted,
    rejected,
  };
}

/* ========================================================================== *
 *  GSB-1 — the board artifact ("a board is a file")
 * ========================================================================== */

export interface BoardSocketManifest {
  name: string;
  chipRef: string;
  chip: string;
  rate: number;
  programWords: number;
}

export interface BoardManifest {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  sockets: BoardSocketManifest[];
  wires: { from: string; to: string[] }[];
  buses: { name: string; width: number; drive: string; listens: string[] }[];
  mailbox: { present: boolean; base: number; sockets: string[] };
}

export interface BoardResources {
  sockets: number;
  wires: number;
  buses: number;
  netBits: number;
  mailboxSockets: number;
  programWords: number;
  totalRate: number;
  maxRate: number;
}

export interface BoardSessionRecord {
  journal: ClusterEvent[];
  result: {
    tick: number;
    worldHash: string;
    stateHash: string;
    journalLength: number;
    perSocket: { name: string; cycle: number; ereg: number; exitCode: number | null; txTotal: number }[];
  };
}

export interface GsbArtifact {
  gsb: {
    format: typeof GSB_FORMAT;
    tool: string;
    authors: string[];
    license: string;
    created: string;
  };
  board: BoardManifest;
  /** The GNet source — the board, as written. */
  source: string;
  /** Embedded chip artifacts: chipRef → .gsa JSON (admitted by proof on load). */
  chips: Record<string, string>;
  resources: BoardResources;
  lint: LintFinding[];
  lineage: { parent: string | null; note: string };
  integrity: {
    algorithm: string;
    payloadHash: string;
    artifactId: string;
  };
  /** Optional: the record of a run — re-livable via replay. */
  session?: BoardSessionRecord;
}

export const GSB_AUTHORS = [
  "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
  "Z.AI",
];

function boardManifestOf(b: CheckedBoard): BoardManifest {
  return {
    name: b.name,
    version: b.version,
    vendor: b.vendor,
    desc: b.desc,
    sockets: b.sockets.map((s) => ({
      name: s.name,
      chipRef: s.chipRef,
      chip: s.chip.name,
      rate: s.rate,
      programWords: s.image.length,
    })),
    wires: b.wires.map((w) => ({
      from: `${w.from.sock}.OUT${w.from.pin}`,
      to: w.to.map((t) => `${t.sock}.IN${t.pin}`),
    })),
    buses: b.buses.map((x) => ({
      name: x.name,
      width: x.width,
      drive: `${x.drive.sock}.OUT[${x.drive.start}..${x.drive.start + x.width - 1}]`,
      listens: x.listens.map((l) => `${l.sock}.IN[${l.start}..${l.start + x.width - 1}]`),
    })),
    mailbox: {
      present: b.mailbox.present,
      base: b.mailbox.base,
      sockets: b.mailbox.sockets.map((i) => b.sockets[i].name),
    },
  };
}

function boardResourcesOf(b: CheckedBoard): BoardResources {
  const netBits =
    b.wires.reduce((a, w) => a + 1 + w.to.length, 0) + // each endpoint is a routed bit
    b.buses.reduce((a, x) => a + x.width * (1 + x.listens.length), 0);
  return {
    sockets: b.sockets.length,
    wires: b.wires.length,
    buses: b.buses.length,
    netBits,
    mailboxSockets: b.mailbox.present ? b.mailbox.sockets.length : 0,
    programWords: b.sockets.reduce((a, s) => a + s.image.length, 0),
    totalRate: b.sockets.reduce((a, s) => a + s.rate, 0),
    maxRate: Math.max(...b.sockets.map((s) => s.rate)),
  };
}

function gsbPayloadOf(
  board: BoardManifest,
  source: string,
  chips: Record<string, string>,
  resources: BoardResources,
  lint: LintFinding[]
): unknown {
  return { format: GSB_FORMAT, board, source, chips, resources, lint };
}

export function buildBoardArtifact(
  board: CheckedBoard,
  opts: {
    source: string;
    chips?: Record<string, string>;
    parent?: string | null;
    created?: string;
    session?: BoardSessionRecord;
  }
): GsbArtifact {
  const manifest = boardManifestOf(board);
  const resources = boardResourcesOf(board);
  const chips = opts.chips ?? {};
  const payloadHash = sha256Hex(
    canonicalJson(gsbPayloadOf(manifest, opts.source, chips, resources, board.lint))
  );
  return {
    gsb: {
      format: GSB_FORMAT,
      tool: GICP_TOOL,
      authors: [...GSB_AUTHORS],
      license: "Apache-2.0",
      created: opts.created ?? new Date().toISOString(),
    },
    board: manifest,
    source: opts.source,
    chips,
    resources,
    lint: board.lint,
    lineage: {
      parent: opts.parent ?? null,
      note: "Fork lineage — the board this one was edited from. Recorded outside the content hash.",
    },
    integrity: {
      algorithm: HASH_ALGORITHM,
      payloadHash,
      artifactId: `${board.name}@${payloadHash.slice(0, 8)}`,
    },
    session: opts.session,
  };
}

export function serializeBoardArtifact(a: GsbArtifact): string {
  return JSON.stringify(a, null, 2) + "\n";
}

export interface ParsedBoardArtifact {
  ok: boolean;
  artifact?: GsbArtifact;
  error?: string;
}

export function parseBoardArtifact(text: string): ParsedBoardArtifact {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON — a .gsb board must be a GSB-1 JSON document." };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Board must be a JSON object." };
  const a = raw as Partial<GsbArtifact> & Record<string, unknown>;
  if (!a.gsb || typeof a.gsb !== "object" || a.gsb.format !== GSB_FORMAT) {
    return { ok: false, error: `Missing gsb.format "${GSB_FORMAT}" — this is not a GSIC board.` };
  }
  if (!a.board || typeof a.board.name !== "string") return { ok: false, error: "Missing board manifest." };
  if (typeof a.source !== "string") return { ok: false, error: "Missing embedded GNet source." };
  if (!a.integrity || typeof a.integrity.payloadHash !== "string") return { ok: false, error: "Missing integrity block." };
  if (!Array.isArray(a.board.sockets) || a.board.sockets.length === 0) {
    return { ok: false, error: "Board manifest has no sockets." };
  }
  if (!a.chips || typeof a.chips !== "object") a.chips = {};
  if (!Array.isArray(a.lint)) a.lint = [];
  if (!a.resources) return { ok: false, error: "Missing resource report." };
  if (!a.lineage) a.lineage = { parent: null, note: "" };
  return { ok: true, artifact: a as GsbArtifact };
}

export interface BoardCertResult {
  /** True when the recomputed content hash matches the embedded one. */
  integrityOk: boolean;
  recomputedHash: string;
  artifactId: string;
  /** True when the GNet source re-compiles and every socket program assembles. */
  compiles: boolean;
  /** Per-artifact admission verdicts for embedded chips. */
  admitted: string[];
  rejected: { ref: string; reason: string }[];
  compileErrors: { line: number; message: string }[];
  lint: LintFinding[];
  checked?: CheckedBoard;
  resolver?: ChipResolver;
}

/**
 * Certify a parsed board: re-hash the payload, admit every embedded chip
 * artifact by proof, re-compile the GNet source, re-assemble the programs.
 * ANY failure rejects. You never trust the author — the board proves itself.
 */
export function certifyBoardArtifact(a: GsbArtifact): BoardCertResult {
  const recomputedHash = sha256Hex(
    canonicalJson(gsbPayloadOf(a.board, a.source, a.chips, a.resources, a.lint))
  );
  const integrityOk = recomputedHash === a.integrity.payloadHash;
  const artifactId = `${a.board.name}@${recomputedHash.slice(0, 8)}`;

  const { resolver, admitted, rejected } = makeArtifactResolver(a.chips);
  const compile = compileGnet(a.source, resolver);
  const compileErrors = compile.errors;

  return {
    integrityOk,
    recomputedHash,
    artifactId,
    compiles: compile.ok && !!compile.board && rejected.length === 0,
    admitted,
    rejected,
    compileErrors,
    lint: compile.board?.lint ?? [],
    checked: compile.board,
    resolver,
  };
}

/** Build a live Backplane from a certified board artifact. */
export function backplaneFromArtifact(a: GsbArtifact, cert?: BoardCertResult): Backplane {
  const c = cert ?? certifyBoardArtifact(a);
  if (!c.integrityOk) {
    gerr("GIC-E05", "INTEGRITY FAILED — embedded hash does not match content", {
      embedded: a.integrity.payloadHash.slice(0, 16),
      recomputed: c.recomputedHash.slice(0, 16),
    });
  }
  if (c.rejected.length > 0) {
    gerr("GIC-E05", "Embedded chip artifact rejected", { rejected: c.rejected });
  }
  if (!c.compiles || !c.checked || !c.resolver) {
    gerr("GIC-E07", "Board source does not compile on this runtime", {
      errors: c.compileErrors.slice(0, 5),
    });
  }
  return new Backplane({ board: c.checked, resolver: c.resolver });
}

/** Record a live run into a GSB-1 session section — the board remembers. */
export function recordSession(bp: Backplane): BoardSessionRecord {
  const snap = bp.snapshot();
  return {
    journal: bp.journal,
    result: {
      tick: bp.boardTick,
      worldHash: bp.worldHash,
      stateHash: bp.stateHash(),
      journalLength: bp.journal.length,
      perSocket: snap.sockets.map((s) => ({
        name: s.name,
        cycle: s.cycle,
        ereg: s.ereg,
        exitCode: s.exitCode,
        txTotal: s.txTotal,
      })),
    },
  };
}
