/**
 * GSIC-21 · Universal Browser & Node AISC-1 Compatibility Bridge
 * ============================================================
 * Exposes a clean, zero-dependency, browser-compatible `Machine`
 * wrapper (with `.state`, `.loadImage()`, `.run()`, `.step()`,
 * `.setInputPin()`, `.feedRx()`) alongside `PRAGATI_G1`, `ARYABHATA_G1`,
 * `GAGAN_C1`, and `ChipDefinition` so all Phase II engines run
 * identically in Next.js client components and Node CLI test suites.
 */

import { pragatiG1, type ChipDefinition } from "./isa-spec";
import { getBuiltinChip } from "./chips";
import { Machine as CoreMachine, type StepInfo } from "./simulator";

export type { ChipDefinition };

export const PRAGATI_G1: ChipDefinition = pragatiG1();
export const ARYABHATA_G1: ChipDefinition = getBuiltinChip("aryabhata");
export const GAGAN_C1: ChipDefinition = getBuiltinChip("gagan");

export interface AiscStateView {
  pc: number;
  regs: Int32Array;
  mem: Int32Array;
  flags: { Z: boolean; N: boolean; C: boolean; V: boolean };
  status: "READY" | "RUNNING" | "HALTED" | "FAULT";
  exitCode: number | null;
  faultReason: string | null;
  cycles: number;
  energyNJ: number;
  pinsIn: number;
  pinsOut: number;
  uartTx: number[];
  uartRx: number[];
}

export class Machine {
  readonly chip: ChipDefinition;
  readonly core: CoreMachine;
  readonly state: AiscStateView;
  private readonly txLog: number[] = [];
  private readonly rxLog: number[] = [];

  constructor(chip: ChipDefinition = PRAGATI_G1) {
    this.chip = chip;
    const core = new CoreMachine(chip);
    this.core = core;
    const txLog = this.txLog;
    const rxLog = this.rxLog;

    this.state = {
      get pc() {
        return core.pc;
      },
      set pc(v: number) {
        core.pc = v & core.memAddrMax;
      },
      get regs() {
        return core.regs;
      },
      get mem() {
        return core.mem;
      },
      get flags() {
        return {
          Z: core.flags.z,
          N: core.flags.n,
          C: core.flags.c,
          V: core.flags.v,
        };
      },
      set flags(f: { Z: boolean; N: boolean; C: boolean; V: boolean }) {
        core.flags = { z: !!f.Z, n: !!f.N, c: !!f.C, v: !!f.V };
      },
      get status(): "READY" | "RUNNING" | "HALTED" | "FAULT" {
        const s = core.state;
        if (s === "running" || s === "breakpoint") return "RUNNING";
        if (s === "halted") return "HALTED";
        if (s === "fault") return "FAULT";
        return "READY";
      },
      set status(st: "READY" | "RUNNING" | "HALTED" | "FAULT") {
        if (st === "RUNNING") core.state = "running";
        else if (st === "HALTED") core.state = "halted";
        else if (st === "FAULT") core.state = "fault";
        else core.state = "idle";
      },
      get exitCode() {
        return core.exitCode;
      },
      set exitCode(v: number | null) {
        core.exitCode = v;
      },
      get faultReason() {
        return core.fault;
      },
      set faultReason(v: string | null) {
        core.fault = v;
      },
      get cycles() {
        return core.cycle;
      },
      set cycles(v: number) {
        core.cycle = v;
      },
      get energyNJ() {
        return Math.round(core.ereg * 100) / 100;
      },
      set energyNJ(v: number) {
        core.ereg = v;
      },
      get pinsIn() {
        return core.pinsIn >>> 0;
      },
      set pinsIn(v: number) {
        core.pinsIn = v >>> 0;
      },
      get pinsOut() {
        return core.pinsOut >>> 0;
      },
      set pinsOut(v: number) {
        core.pinsOut = v >>> 0;
      },
      get uartTx() {
        return txLog;
      },
      set uartTx(arr: number[]) {
        txLog.length = 0;
        for (const b of arr) txLog.push(b & 0xff);
      },
      get uartRx() {
        return rxLog;
      },
      set uartRx(arr: number[]) {
        rxLog.length = 0;
        for (const b of arr) rxLog.push(b & 0xff);
      },
    };
  }

  loadImage(image: number[], entryAddr = 0): void {
    this.txLog.length = 0;
    this.rxLog.length = 0;
    this.core.load(image, entryAddr);
  }

  setInputPin(pin: number, bit: number | boolean): void {
    this.core.setPin(pin, Boolean(bit));
  }

  feedRx(bytes: number[]): void {
    for (const b of bytes) this.rxLog.push(b & 0xff);
    this.core.feedRx(bytes);
  }

  step(): StepInfo {
    const info = this.core.step();
    const drained = this.core.drainTx();
    for (const b of drained) {
      this.txLog.push(b & 0xff);
    }
    return info;
  }

  run(maxSteps = 50_000): void {
    let steps = 0;
    while (this.core.state === "running" && steps < maxSteps) {
      const info = this.step();
      if (!info.retired) break;
      steps++;
    }
  }
}
