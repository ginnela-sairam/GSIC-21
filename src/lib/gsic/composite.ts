/**
 * ============================================================================
 *  GSIC-21 · COMPOSITE SYSTEMS — The Universal Chip Compatibility Runtime
 *  (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  A composite system is MANY machines pretending to be ONE chip:
 *
 *        ┌────────────────────────────────────────────┐
 *        │  P0  P1  P2  P3      ← performance cores   │
 *        │  E0  E1  E2  E3      ← efficiency cores    │
 *        │       ┌────────┐                          │
 *        │       │ TEJAS  │  ← the post-GPU fabric   │
 *        │       │ 8×6 PE │                          │
 *        │       └────────┘                          │
 *        │   SHARED MEMORY (unified, word-granular)  │
 *        │   MMIO window: TSTAT/TCFG/TA/TB/TOUT/FIRE │
 *        └────────────────────────────────────────────┘
 *
 *  This is how GSIC-21 answers "let a user run an M3-class or M5-class
 *  system": compatibility PROFILES (profiles.ts) describe the topology in
 *  the open — P/E core clusters, unified memory, accelerator blocks — and
 *  this runtime executes them deterministically. Every core is a real
 *  AISC-1 machine; the fabric is the real TEJAS-1; the interconnect is a
 *  deterministic round-robin tick.
 *
 *  DETERMINISM CONTRACT: same profiles + same programs + same initial
 *  shared memory ⇒ same system cycles, same per-core cycles, same shared
 *  memory, same attestation hash. LOCAL == REPLAY, at system scale.
 * ============================================================================
 */

import { Machine, type MemOverlay } from "./simulator";
import { pragatiG1 } from "./isa-spec";
import type { TejasConfig, TejasReport } from "./tejas";
import { TejasFabric } from "./tejas";

/* ========================================================================== *
 *  Profile types (the open "any chip" format — see profiles.ts & systems/)
 * ========================================================================== */

export interface CoreSpec {
  name: string;
  kind: "P" | "E";
  /** Instructions retired per system tick. */
  ipc: number;
  /** Energy multiplier applied to this core class (E-cores are frugal). */
  energyScale: number;
}

export interface SystemProfileDef {
  format: "GSIC-SYSTEM-1";
  id: string;
  name: string;
  /** Compatibility class label, e.g. "M3-class hybrid SoC". */
  compatibility: string;
  desc: string;
  process: string;
  cores: CoreSpec[];
  /** Shared (unified) memory in words, mapped after the MMIO window. */
  memory: { words: number };
  fabric: { rows: number; cols: number } | null;
  /** Base of the system window in every core's address space. */
  sharedBase: number;
  notes: string[];
}

/* ========================================================================== *
 *  Fabric MMIO map (offsets from sharedBase)
 * ========================================================================== */

export const FAB_MMIO = {
  TSTAT: 0,     // RO  0 idle · 1 busy · 2 done · 3 fault
  TCFG: 1,      // WO  kernel index to configure
  TA: 2,        // WO  shared-mem source address of stream A
  TB: 3,        // WO  shared-mem source address of stream B
  TOUT: 4,      // WO  shared-mem destination address of the drain
  TFIRE: 5,     // WO  write 1 → fire the configured kernel
  TCYC: 6,      // RO  cycles of the last fabric run (DMA included)
  TERG: 7,      // RO  energy of the last run, nJ × 100
  TFIR: 8,      // RO  PE firings of the last run
  TRUNS: 9,     // RO  total fabric runs since system start
  TTOTCYC: 10,  // RO  total fabric cycles since system start
} as const;

export const FAB_WINDOW = 16; // words reserved for the MMIO block

/* ========================================================================== *
 *  Snapshots & attestation
 * ========================================================================== */

export interface CoreSnapshot {
  name: string;
  kind: "P" | "E";
  state: string;
  pc: number;
  cycle: number;
  ereg: number;
  instrRetired: number;
  exitCode: number | null;
  fault: string | null;
  tx: number[];
}

export interface FabricSnapshot {
  present: boolean;
  status: number;
  kernel: string | null;
  lastCycles: number;
  lastEnergy: number;
  lastFirings: number;
  runs: number;
  totalCycles: number;
  rows: number;
  cols: number;
  error: string | null;
}

export interface SystemSnapshot {
  system: string;
  compatibility: string;
  systemCycle: number;
  systemEnergy: number;
  cores: CoreSnapshot[];
  fabric: FabricSnapshot;
}

/* ========================================================================== *
 *  The Composite Machine
 * ========================================================================== */

export class CompositeMachine {
  readonly profile: SystemProfileDef;
  readonly cores: { spec: CoreSpec; machine: Machine }[] = [];
  readonly shared: Int32Array;
  readonly fabric: TejasFabric | null;
  readonly kernels: { name: string; config: TejasConfig }[];

  /** System ticks elapsed. */
  systemCycle = 0;

  /* fabric MMIO state */
  private fStat = 0;
  private fCfg = -1;
  private fTa = 0;
  private fTb = 0;
  private fTout = 0;
  private fLastCycles = 0;
  private fLastEnergy = 0;
  private fLastFirings = 0;
  private fError: string | null = null;

  constructor(profile: SystemProfileDef, kernels: { name: string; config: TejasConfig }[] = []) {
    this.profile = profile;
    this.kernels = kernels;

    // Shared memory lives after the MMIO window.
    const sharedSpan = FAB_WINDOW + profile.memory.words;
    this.shared = new Int32Array(sharedSpan);

    // The fabric (if the profile has one).
    this.fabric = profile.fabric
      ? new TejasFabric({
          format: "TEJAS-CFG-1",
          kernel: "idle",
          rows: profile.fabric.rows,
          cols: profile.fabric.cols,
          aLen: 0,
          bLen: 0,
          outLen: 0,
          waves: [],
        })
      : null;

    // Cores — each a real AISC-1 machine with the system overlay wired in.
    for (const spec of profile.cores) {
      const m = new Machine(pragatiG1());
      const overlay: MemOverlay = {
        base: profile.sharedBase,
        read: (addr) => this.systemRead(addr),
        write: (addr, v) => this.systemWrite(addr, v),
      };
      m.overlay = overlay;
      this.cores.push({ spec, machine: m });
    }

    if (this.cores.length === 0 || profile.sharedBase + sharedSpan > this.cores[0].machine.memWords) {
      throw new Error(
        `Profile '${profile.id}': system window [${profile.sharedBase}..${profile.sharedBase + sharedSpan}) ` +
          `exceeds core address space (${this.cores[0]?.machine.memWords ?? 0} words), or no cores defined.`,
      );
    }
  }

  /** Load a program image into core i. Re-anchors SP below the system window. */
  loadCore(i: number, image: number[], entryAddr = 0): void {
    const core = this.cores[i];
    core.machine.load(image, entryAddr);
    // Composite platforms own the top of the address space (MMIO + shared
    // memory) — exactly like a real SoC's SRAM map. The core's stack grows
    // down from just below the system window.
    core.machine.regs[15] = this.profile.sharedBase - 1;
  }

  /** Direct shared-memory poke (loader/host side). addr is system-wide. */
  pokeShared(addr: number, value: number): void {
    const off = addr - this.profile.sharedBase - FAB_WINDOW;
    if (off < 0 || off >= this.shared.length) {
      throw new Error(`pokeShared: address ${addr} outside the shared window.`);
    }
    this.shared[off] = value | 0;
  }

  peekShared(addr: number): number {
    const off = addr - this.profile.sharedBase - FAB_WINDOW;
    if (off < 0 || off >= this.shared.length) return 0;
    return this.shared[off];
  }

  /* ----------------------------- the interconnect ----------------------------- */

  private systemRead(addr: number): number {
    const off = addr - this.profile.sharedBase;
    if (off < 0) return 0;
    if (off < FAB_WINDOW) return this.readFabReg(off);
    return this.shared[off - FAB_WINDOW];
  }

  private systemWrite(addr: number, value: number): void {
    const off = addr - this.profile.sharedBase;
    if (off < 0) return;
    if (off < FAB_WINDOW) {
      this.writeFabReg(off, value);
      return;
    }
    this.shared[off - FAB_WINDOW] = value | 0;
  }

  private readFabReg(off: number): number {
    switch (off) {
      case FAB_MMIO.TSTAT: return this.fStat;
      case FAB_MMIO.TCYC: return this.fLastCycles;
      case FAB_MMIO.TERG: return Math.round(this.fLastEnergy * 100);
      case FAB_MMIO.TFIR: return this.fLastFirings;
      case FAB_MMIO.TRUNS: return this.fabric ? this.fabric.runs : 0;
      case FAB_MMIO.TTOTCYC: return this.fabric ? this.fabric.totalCycles : 0;
      default: return 0;
    }
  }

  private writeFabReg(off: number, value: number): void {
    switch (off) {
      case FAB_MMIO.TCFG: {
        if (value >= 0 && value < this.kernels.length) {
          this.fCfg = value;
          if (this.fStat === 3) this.fStat = 0;
        } else {
          this.fStat = 3;
          this.fError = `TCFG: no kernel at index ${value} (${this.kernels.length} registered)`;
        }
        return;
      }
      case FAB_MMIO.TA: this.fTa = value; return;
      case FAB_MMIO.TB: this.fTb = value; return;
      case FAB_MMIO.TOUT: this.fTout = value; return;
      case FAB_MMIO.TFIRE: {
        if (value !== 1) return;
        this.fireFabric();
        return;
      }
      default: return; // read-only registers ignore writes
    }
  }

  /** Fire the configured kernel: DMA in → run → DMA out. Synchronous, honest. */
  private fireFabric(): void {
    if (!this.fabric) {
      this.fStat = 3;
      this.fError = "TFIRE: this profile has no TEJAS fabric";
      return;
    }
    if (this.fCfg < 0 || this.fCfg >= this.kernels.length) {
      this.fStat = 3;
      this.fError = "TFIRE: no kernel configured (write TCFG first)";
      return;
    }
    const entry = this.kernels[this.fCfg];
    const cfg = entry.config;

    // Re-bind the fabric to the selected kernel configuration.
    const fab = new TejasFabric(cfg);
    const aOff = this.fTa - this.profile.sharedBase - FAB_WINDOW;
    const bOff = this.fTb - this.profile.sharedBase - FAB_WINDOW;
    const oOff = this.fTout - this.profile.sharedBase - FAB_WINDOW;
    if (cfg.aLen > 0 && (aOff < 0 || aOff + cfg.aLen > this.shared.length)) {
      this.fStat = 3;
      this.fError = `TFIRE: stream A window [${this.fTa}..${this.fTa + cfg.aLen}) outside shared memory`;
      return;
    }
    if (cfg.bLen > 0 && (bOff < 0 || bOff + cfg.bLen > this.shared.length)) {
      this.fStat = 3;
      this.fError = `TFIRE: stream B window [${this.fTb}..${this.fTb + cfg.bLen}) outside shared memory`;
      return;
    }
    if (cfg.outLen > 0 && (oOff < 0 || oOff + cfg.outLen > this.shared.length)) {
      this.fStat = 3;
      this.fError = `TFIRE: drain window [${this.fTout}..${this.fTout + cfg.outLen}) outside shared memory`;
      return;
    }

    const a = Array.from(this.shared.slice(aOff, aOff + cfg.aLen));
    const b = Array.from(this.shared.slice(bOff, bOff + cfg.bLen));
    fab.loadStreams(a, b);
    const rep: TejasReport = fab.run();

    for (let i = 0; i < cfg.outLen; i++) this.shared[oOff + i] = rep.out[i];

    // Bank the run into the persistent fabric identity.
    this.fabric.totalCycles += rep.cycles;
    this.fabric.totalEnergy += rep.energy;
    this.fabric.runs++;
    this.fStat = 2;
    this.fError = null;
    this.fLastCycles = rep.cycles;
    this.fLastEnergy = rep.energy;
    this.fLastFirings = rep.firings;
  }

  /* ------------------------------ the system clock ------------------------------ */

  /** One deterministic system tick: every core advances by its IPC. */
  tick(): void {
    for (const core of this.cores) {
      for (let i = 0; i < core.spec.ipc; i++) {
        if (core.machine.state !== "running") break;
        core.machine.step();
      }
    }
    this.systemCycle++;
  }

  get alive(): boolean {
    return this.cores.some((c) => c.machine.state === "running");
  }

  /** Run until every core halts (or the tick bound — safety only). */
  run(maxTicks = 2_000_000): { completed: boolean; ticks: number } {
    let ticks = 0;
    while (this.alive && ticks < maxTicks) {
      this.tick();
      ticks++;
    }
    return { completed: !this.alive, ticks };
  }

  /** Total system energy: per-core EREG scaled by class + fabric energy. */
  systemEnergy(): number {
    let e = 0;
    for (const c of this.cores) e += c.machine.ereg * c.spec.energyScale;
    if (this.fabric) e += this.fabric.totalEnergy;
    return Math.round(e * 100) / 100;
  }

  snapshot(): SystemSnapshot {
    return {
      system: this.profile.name,
      compatibility: this.profile.compatibility,
      systemCycle: this.systemCycle,
      systemEnergy: this.systemEnergy(),
      cores: this.cores.map((c) => ({
        name: c.spec.name,
        kind: c.spec.kind,
        state: c.machine.state,
        pc: c.machine.pc,
        cycle: c.machine.cycle,
        ereg: Math.round(c.machine.ereg * 100) / 100,
        instrRetired: c.machine.instrRetired,
        exitCode: c.machine.exitCode,
        fault: c.machine.fault,
        tx: c.machine.drainTx(),
      })),
      fabric: {
        present: !!this.fabric,
        status: this.fStat,
        kernel: this.fCfg >= 0 ? this.kernels[this.fCfg]?.name ?? null : null,
        lastCycles: this.fLastCycles,
        lastEnergy: this.fLastEnergy,
        lastFirings: this.fLastFirings,
        runs: this.fabric ? this.fabric.runs : 0,
        totalCycles: this.fabric ? this.fabric.totalCycles : 0,
        rows: this.profile.fabric?.rows ?? 0,
        cols: this.profile.fabric?.cols ?? 0,
        error: this.fError,
      },
    };
  }

  /**
   * Deterministic attestation over the WHOLE system: every core's registers,
   * PC, cycle, energy, state, the shared memory, and the fabric counters.
   * Same system run twice → identical string. The system-scale Twin Proof.
   */
  attestation(): string {
    let acc = 0x811c9dc5;
    const mix = (s: string) => {
      for (let i = 0; i < s.length; i++) {
        acc ^= s.charCodeAt(i);
        acc = Math.imul(acc, 0x01000193) >>> 0;
      }
    };
    mix(this.profile.id);
    mix(`t${this.systemCycle}e${Math.round(this.systemEnergy() * 100)}`);
    for (const c of this.cores) {
      mix(`${c.spec.name}:${c.machine.state}:${c.machine.pc}:${c.machine.cycle}:` +
          `${Math.round(c.machine.ereg * 100)}:${c.machine.exitCode ?? -1};`);
      for (const r of c.machine.regs) mix((r >>> 0).toString(36) + ",");
    }
    for (let i = 0; i < this.shared.length; i++) mix((this.shared[i] >>> 0).toString(36) + ".");
    mix(`f${this.fStat}:${this.fLastCycles}:${Math.round(this.fLastEnergy * 100)}:` +
        `${this.fabric ? this.fabric.runs : 0}:${this.fabric ? this.fabric.totalCycles : 0}`);
    return acc.toString(16).padStart(8, "0");
  }
}

