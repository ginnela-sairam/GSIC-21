/**
 * ============================================================================
 *  GSIC-21 · Deterministic AISC-1 Core Simulator ("the cloud die")
 * ============================================================================
 *  Executes AISC-1 machine words with:
 *    - deterministic CYCLE and EREG (energy) accounting
 *    - chip-defined pin banks (up to 32 in / 32 out) — the physical-world window
 *    - byte-stream UART (TX spoken by the chip, RX fed by the world)
 *    - XINS dispatch into the chip's AISC extension pack:
 *        · TypeScript behaviors (built-in chips)
 *        · GSL extension bodies, executed by the deterministic GSL runtime
 *    - chip-defined architectural registers (reset on every load)
 *    - fault model with precise diagnostics
 *
 *  ITERATION 2: the Machine is now fully chip-driven. PRAGATI-G1 (32/32 pins,
 *  64 KiB) remains the default and behaves bit-identically to Iteration 1.
 * ============================================================================
 */

import {
  BY_OPCODE,
  MACHINE,
  pragatiG1,
  type ChipDefinition,
  type XinsContextLike,
} from "./isa-spec";
import type { XinsContext } from "./gsl-runtime";

export type MachineState = "idle" | "running" | "halted" | "fault" | "breakpoint";

export interface Flags {
  z: boolean;
  n: boolean;
  c: boolean;
  v: boolean;
}

export interface StepInfo {
  pc: number;             // PC of the instruction that executed
  opcode: number;
  cycles: number;         // cycles consumed by this instruction
  retired: boolean;
}

export interface RunSummary {
  retired: number;
  state: MachineState;
  exitCode: number | null;
  fault: string | null;
}

export interface ChipRegSnapshot {
  name: string;
  width: number;
  value: number;
}

export interface MachineSnapshot {
  regs: number[];
  pc: number;
  flags: Flags;
  cycle: number;
  ereg: number;
  pinsIn: number;
  pinsOut: number;
  state: MachineState;
  exitCode: number | null;
  fault: string | null;
  txPending: number;
  rxAwaiting: number;
  instrRetired: number;
  /** Chip-defined architectural registers (live values). */
  chipRegs: ChipRegSnapshot[];
}

/**
 * Memory overlay — ITERATION 5 (composite systems).
 *
 * A block of a core's address space can be routed to an external device:
 * shared system memory, the TEJAS fabric's MMIO register file, anything a
 * composite system wires up. LD/ST at or above `base` route through the
 * overlay instead of the core's private SRAM. The AISC-1 ISA itself is
 * untouched — this is chip packaging, not architecture.
 */
export interface MemOverlay {
  /** First address routed to the overlay (inclusive). */
  base: number;
  read(addr: number): number;
  write(addr: number, value: number): void;
}

export class Machine {
  regs = new Int32Array(MACHINE.numRegs);
  mem: Int32Array;
  pc = 0;
  flags: Flags = { z: false, n: false, c: false, v: false };
  cycle = 0;
  ereg = 0;
  pinsIn = 0;      // bit i = IN pin i
  pinsOut = 0;     // bit i = OUT pin i
  state: MachineState = "idle";
  exitCode: number | null = null;
  fault: string | null = null;
  instrRetired = 0;

  /* chip-defined geometry */
  readonly chip: ChipDefinition;
  readonly memWords: number;
  readonly memAddrMax: number;
  readonly pinsInCount: number;
  readonly pinsOutCount: number;
  private readonly pinsOutMask: number;
  private readonly chipRegValues: Int32Array;
  private readonly chipRegIndex = new Map<string, number>();

  /** Per-machine deterministic PRNG state for SENS so concurrent machines never collide. */
  lcgState = 0x2ec9_11a7;

  /**
   * Optional memory overlay for composite systems (Iteration 5):
   * accesses at or above `overlay.base` route to the system interconnect.
   * Undefined for plain single-chip machines — zero behavior change.
   */
  private _overlay?: MemOverlay;

  get overlay(): MemOverlay | undefined {
    return this._overlay;
  }

  set overlay(ov: MemOverlay | undefined) {
    const prevTop = this.spTop;
    this._overlay = ov;
    const nextTop = this.spTop;
    if (this.regs[15] === prevTop || this.regs[15] > nextTop) {
      this.regs[15] = nextTop;
    }
  }

  /** Top of stack word address, safely below any mounted shared memory overlay base. */
  get spTop(): number {
    if (this._overlay && this._overlay.base > 0) {
      return Math.min(this.memAddrMax, this._overlay.base - 1);
    }
    return this.memAddrMax;
  }

  private wrapAddr(addr: number): number {
    const n = this.memWords;
    if (n <= 0) return 0;
    return ((addr % n) + n) % n;
  }

  /** Bytes the chip has spoken; the host drains these. */
  tx: number[] = [];
  /** Bytes the world has fed to the chip, awaiting RXP. */
  private rx: number[] = [];

  get ext_names(): Map<string, number> {
    return this.chip.extNames;
  }

  constructor(chip?: ChipDefinition) {
    this.chip = chip ?? pragatiG1();
    this.memWords = this.chip.memWords;
    this.memAddrMax = this.memWords - 1;
    this.pinsInCount = this.chip.pinsInCount;
    this.pinsOutCount = this.chip.pinsOutCount;
    this.pinsOutMask =
      this.pinsOutCount >= 32 ? 0xffffffff : (((1 << this.pinsOutCount) - 1) >>> 0);
    this.mem = new Int32Array(this.memWords);
    this.chipRegValues = new Int32Array(this.chip.regs.length);
    this.chip.regs.forEach((r, i) => this.chipRegIndex.set(r.name, i));
    this.resetChipRegs();
    this.regs[15] = this.spTop;
  }

  private resetChipRegs(): void {
    this.chip.regs.forEach((r, i) => {
      this.chipRegValues[i] = r.init | 0;
    });
  }

  /** Load a program image and prepare to run. Resets all architectural state. */
  load(image: number[], entryAddr = 0): void {
    this.regs.fill(0);
    this.mem.fill(0);
    this.pc = this.wrapAddr(entryAddr);
    this.flags = { z: false, n: false, c: false, v: false };
    this.cycle = 0;
    this.ereg = 0;
    this.pinsIn = 0;
    this.pinsOut = 0;
    this.tx = [];
    this.rx = [];
    this.state = image.length > 0 ? "running" : "idle";
    this.exitCode = null;
    this.fault = null;
    this.instrRetired = 0;
    this.resetChipRegs();
    this.lcgState = 0x2ec9_11a7; // deterministic SENS sequence per run (per-machine)
    this.regs[15] = this.spTop; // SP convention — safely below sharedBase (or top of this die)
    for (let i = 0; i < image.length && i < this.memWords; i++) {
      this.mem[this.wrapAddr(entryAddr + i)] = image[i] | 0;
    }
  }

  /* ------------------------- host-side interfaces ------------------------- */

  /** Drive a virtual input pin (the physical world speaks). */
  setPin(pin: number, value: boolean): void {
    if (pin < 0 || pin >= this.pinsInCount) return;
    if (value) this.pinsIn |= 1 << pin;
    else this.pinsIn &= ~(1 << pin) & 0xffffffff;
  }

  /** Read a virtual output pin (the physical world listens). */
  getPin(pin: number): boolean {
    return pin >= 0 && pin < this.pinsOutCount && ((this.pinsOut >>> pin) & 1) === 1;
  }

  /** Feed bytes into the chip's RX stream (the world types). */
  feedRx(bytes: number[] | string): void {
    if (typeof bytes === "string") {
      for (let i = 0; i < bytes.length; i++) this.rx.push(bytes.charCodeAt(i) & 0xff);
    } else {
      for (const b of bytes) this.rx.push(b & 0xff);
    }
    if (this.rx.length > MACHINE.uartFifoDepth) {
      this.rx = this.rx.slice(-MACHINE.uartFifoDepth);
    }
  }

  /** Drain bytes the chip has transmitted. */
  drainTx(): number[] {
    const out = this.tx;
    this.tx = [];
    return out;
  }

  snapshot(): MachineSnapshot {
    return {
      regs: Array.from(this.regs),
      pc: this.pc,
      flags: { ...this.flags },
      cycle: this.cycle,
      ereg: Math.round(this.ereg * 100) / 100,
      pinsIn: this.pinsIn >>> 0,
      pinsOut: this.pinsOut >>> 0,
      state: this.state,
      exitCode: this.exitCode,
      fault: this.fault,
      txPending: this.tx.length,
      rxAwaiting: this.rx.length,
      instrRetired: this.instrRetired,
      chipRegs: this.chip.regs.map((r, i) => ({
        name: r.name,
        width: r.width,
        value: this.chipRegValues[i],
      })),
    };
  }

  /* ------------------------------ execution ------------------------------- */

  /** Memory read with optional composite-system overlay routing. */
  private readMem(addr: number): number {
    if (this.overlay && addr >= this.overlay.base) return this.overlay.read(addr);
    return this.mem[addr];
  }

  /** Memory write with optional composite-system overlay routing. */
  private writeMem(addr: number, value: number): void {
    if (this.overlay && addr >= this.overlay.base) {
      this.overlay.write(addr, value);
      return;
    }
    this.mem[addr] = value;
  }

  /** Execute exactly one instruction (or one whole SLEEP). */
  step(): StepInfo {
    const info: StepInfo = { pc: this.pc, opcode: 0, cycles: 0, retired: false };
    if (this.state !== "running") return info;

    const pc0 = this.wrapAddr(this.pc);
    const word = this.mem[pc0] >>> 0;
    const opcode = (word >>> 24) & 0xff;
    info.opcode = opcode;
    this.pc = this.wrapAddr(pc0 + 1);

    const def = BY_OPCODE[opcode];
    if (!def) {
      this.faultAt(pc0, `Illegal opcode 0x${opcode.toString(16).padStart(2, "0")} at word address ${pc0}.`);
      return info;
    }

    // decode fields
    const f_rd = (word >>> 20) & 0xf;
    const f_rs = (word >>> 16) & 0xf;
    const f_rt = (word >>> 12) & 0xf;
    const immRaw = word & 0xffff;
    const simm = immRaw >= 0x8000 ? immRaw - 0x10000 : immRaw;
    const xcode = (word >>> 20) & 0xf;
    const x_rd = (word >>> 16) & 0xf;
    const x_rs = (word >>> 12) & 0xf;
    const x_rt = (word >>> 8) & 0xf;

    let cycles = def.cycles;
    let energy = def.nanoJoules;

    const setZN = (v: number) => {
      this.flags.z = v === 0;
      this.flags.n = v < 0;
    };
    const clearCV = () => {
      this.flags.c = false;
      this.flags.v = false;
    };
    const addFlags = (a: number, b: number) => {
      const r = (a + b) | 0;
      this.flags.c = (a >>> 0) + (b >>> 0) > 0xffffffff;
      this.flags.v = (~(a ^ b) & (a ^ r) & 0x80000000) !== 0;
      setZN(r);
      return r;
    };
    const subFlags = (a: number, b: number) => {
      const r = (a - b) | 0;
      this.flags.c = (a >>> 0) < (b >>> 0); // borrow
      this.flags.v = ((a ^ b) & (a ^ r) & 0x80000000) !== 0;
      setZN(r);
      return r;
    };
    const memAddr = (base: number, off: number): number => {
      const a = (base + off) | 0;
      if (a < 0 || a > this.memAddrMax) {
        this.faultAt(pc0, `Memory address ${a} out of range 0..${this.memAddrMax} (base R${f_rs} + offset ${off}).`);
        return -1;
      }
      return a;
    };

    switch (def.mnemonic) {
      /* ---- data movement ---- */
      case "LDI": this.regs[f_rd] = simm | 0; break;
      case "LDIH": this.regs[f_rd] = (((simm & 0xffff) << 16) | (this.regs[f_rd] & 0xffff)) | 0; break;
      case "MOV": this.regs[f_rd] = this.regs[f_rs]; break;
      case "LD": {
        const a = memAddr(this.regs[f_rs], simm);
        if (a < 0) return info;
        this.regs[f_rd] = this.readMem(a);
        break;
      }
      case "ST": {
        // encoding: rd field = source register, rs field = base
        const a = memAddr(this.regs[f_rs], simm);
        if (a < 0) return info;
        this.writeMem(a, this.regs[f_rd]);
        break;
      }
      case "PSH": {
        const sp = (this.regs[15] - 1) | 0;
        if (sp < 0 || sp > this.memAddrMax) { this.faultAt(pc0, "Stack overflow (SP below word 0)."); return info; }
        this.regs[15] = sp;
        this.writeMem(sp, this.regs[f_rs]);
        break;
      }
      case "POP": {
        const sp = this.regs[15];
        if (sp < 0 || sp === this.spTop || sp > this.memAddrMax) { this.faultAt(pc0, "Stack underflow (POP with empty stack)."); return info; }
        this.regs[f_rd] = this.readMem(sp);
        this.regs[15] = (sp + 1) | 0;
        break;
      }

      /* ---- arithmetic ---- */
      case "ADD": this.regs[f_rd] = addFlags(this.regs[f_rs], this.regs[f_rt]); break;
      case "ADDI": this.regs[f_rd] = addFlags(this.regs[f_rs], simm); break;
      case "SUB": this.regs[f_rd] = subFlags(this.regs[f_rs], this.regs[f_rt]); break;
      case "SUBI": this.regs[f_rd] = subFlags(this.regs[f_rs], simm); break;
      case "MUL": {
        const r = Math.imul(this.regs[f_rs], this.regs[f_rt]);
        setZN(r); clearCV();
        this.regs[f_rd] = r;
        break;
      }
      case "DIV": {
        const d = this.regs[f_rt];
        if (d === 0) { this.faultAt(pc0, "Division by zero (FAULT)."); return info; }
        const r = (this.regs[f_rs] / d) | 0;
        setZN(r); clearCV();
        this.regs[f_rd] = r;
        break;
      }
      case "MOD": {
        const d = this.regs[f_rt];
        if (d === 0) { this.faultAt(pc0, "Modulo by zero (FAULT)."); return info; }
        const r = (this.regs[f_rs] % d) | 0;
        setZN(r); clearCV();
        this.regs[f_rd] = r;
        break;
      }
      case "INC": this.regs[f_rd] = addFlags(this.regs[f_rd], 1); break;
      case "DEC": this.regs[f_rd] = subFlags(this.regs[f_rd], 1); break;
      case "NEG": { this.regs[f_rd] = subFlags(0, this.regs[f_rs]); break; }
      case "ABS": { const v = this.regs[f_rs]; this.regs[f_rd] = v < 0 ? (v === -2147483648 ? v : -v) : v; setZN(this.regs[f_rd]); break; }

      /* ---- logic & shift ---- */
      case "AND": {
        this.regs[f_rd] = (this.regs[f_rs] & this.regs[f_rt]) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "ANDI": {
        this.regs[f_rd] = (this.regs[f_rs] & (simm & 0xffff)) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "OR": {
        this.regs[f_rd] = (this.regs[f_rs] | this.regs[f_rt]) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "ORI": {
        this.regs[f_rd] = (this.regs[f_rs] | (simm & 0xffff)) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "XOR": {
        this.regs[f_rd] = (this.regs[f_rs] ^ this.regs[f_rt]) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "XORI": {
        this.regs[f_rd] = (this.regs[f_rs] ^ (simm & 0xffff)) | 0;
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "NOT": {
        this.regs[f_rd] = ~this.regs[f_rs];
        setZN(this.regs[f_rd]);
        clearCV();
        break;
      }
      case "SHL": {
        const s = this.regs[f_rt] & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >>> (32 - s)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] << s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "SHLI": {
        const s = immRaw & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >>> (32 - s)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] << s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "SHR": {
        const s = this.regs[f_rt] & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >>> (s - 1)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] >>> s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "SHRI": {
        const s = immRaw & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >>> (s - 1)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] >>> s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "SAR": {
        const s = this.regs[f_rt] & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >> (s - 1)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] >> s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "SARI": {
        const s = immRaw & 31;
        this.flags.c = s > 0 ? (((this.regs[f_rs] >> (s - 1)) & 1) === 1) : false;
        this.regs[f_rd] = (this.regs[f_rs] >> s) | 0;
        setZN(this.regs[f_rd]); this.flags.v = false;
        break;
      }
      case "ROL": {
        const s = this.regs[f_rt] & 31;
        const u = this.regs[f_rs] >>> 0;
        this.regs[f_rd] = s === 0 ? (u | 0) : (((u << s) | (u >>> (32 - s))) | 0);
        setZN(this.regs[f_rd]); clearCV();
        break;
      }
      case "ROR": {
        const s = this.regs[f_rt] & 31;
        const u = this.regs[f_rs] >>> 0;
        this.regs[f_rd] = s === 0 ? (u | 0) : (((u >>> s) | (u << (32 - s))) | 0);
        setZN(this.regs[f_rd]); clearCV();
        break;
      }

      /* ---- compare ---- */
      case "CMP": subFlags(this.regs[f_rs], this.regs[f_rt]); break;
      case "CMPI": subFlags(this.regs[f_rs], simm); break;
      case "TST": { const r = this.regs[f_rs] & this.regs[f_rt]; this.flags.z = r === 0; clearCV(); break; }

      /* ---- branches ---- */
      case "JMP": this.pc = this.wrapAddr(immRaw); break;
      case "JZ": if (this.flags.z) this.pc = this.wrapAddr(immRaw); break;
      case "JNZ": if (!this.flags.z) this.pc = this.wrapAddr(immRaw); break;
      case "JGT": if (this.flags.n === this.flags.v && !this.flags.z) this.pc = this.wrapAddr(immRaw); break;
      case "JLT": if (this.flags.n !== this.flags.v) this.pc = this.wrapAddr(immRaw); break;
      case "JGE": if (this.flags.n === this.flags.v) this.pc = this.wrapAddr(immRaw); break;
      case "JLE": if (this.flags.n !== this.flags.v || this.flags.z) this.pc = this.wrapAddr(immRaw); break;
      case "JCN": if (this.flags.c) this.pc = this.wrapAddr(immRaw); break;
      case "JNC": if (!this.flags.c) this.pc = this.wrapAddr(immRaw); break;

      /* ---- control ---- */
      case "CALL": this.regs[14] = this.pc; this.pc = this.wrapAddr(immRaw); break;
      case "RET": this.pc = this.wrapAddr(this.regs[14]); break;
      case "NOP": break;
      case "HALT":
        this.state = "halted";
        this.exitCode = immRaw & 0xffff;
        this.cycle += def.cycles;
        this.ereg += def.nanoJoules;
        this.instrRetired++;
        return { ...info, cycles: def.cycles, retired: true };
      case "BRK":
        this.state = "breakpoint";
        this.cycle += def.cycles;
        this.ereg += def.nanoJoules;
        this.instrRetired++;
        return { ...info, cycles: def.cycles, retired: true };
      case "SLEEP": {
        const n = immRaw & 0xffff;
        this.cycle += n;
        this.ereg += n * MACHINE.sleepNanoJoules;
        this.instrRetired++;
        return { ...info, cycles: n, retired: true };
      }

      /* ---- virtual pins (chip-defined geometry) ---- */
      case "PINR": {
        const p = immRaw & 31;
        if (p >= this.pinsInCount) {
          this.faultAt(pc0, `Input pin ${p} does not exist on chip '${this.chip.name}' (valid: 0..${this.pinsInCount - 1}).`);
          return info;
        }
        this.regs[f_rd] = ((this.pinsIn >>> p) & 1) | 0;
        break;
      }
      case "PINW": {
        const p = immRaw & 31;
        if (p >= this.pinsOutCount) {
          this.faultAt(pc0, `Output pin ${p} does not exist on chip '${this.chip.name}' (valid: 0..${this.pinsOutCount - 1}).`);
          return info;
        }
        if ((this.regs[f_rs] & 1) === 1) this.pinsOut |= (1 << p);
        else this.pinsOut &= ~(1 << p) & 0xffffffff;
        this.pinsOut = this.pinsOut >>> 0;
        break;
      }
      case "PINRB": this.regs[f_rd] = this.pinsIn | 0; break;
      case "PINWB": this.pinsOut = (this.regs[f_rs] & this.pinsOutMask) >>> 0; break;

      /* ---- serial ---- */
      case "TXP":
        if (this.tx.length < MACHINE.uartFifoDepth) this.tx.push(this.regs[f_rs] & 0xff);
        break;
      case "RXP": {
        if (this.rx.length > 0) {
          this.regs[f_rd] = this.rx.shift() as number;
          this.flags.z = false;
        } else {
          this.regs[f_rd] = 0;
          this.flags.z = true;
        }
        break;
      }

      /* ---- introspection ---- */
      case "RDCY": this.regs[f_rd] = this.cycle | 0; break;
      case "RDER": this.regs[f_rd] = Math.round(this.ereg) | 0; break;

      /* ---- AISC extension: the living instruction set ---- */
      case "XINS": {
        const ext = this.chip.extensions.get(xcode);
        if (!ext) {
          this.faultAt(pc0, `XINS ${xcode}: chip '${this.chip.name}' does not bind extension opcode ${xcode}.`);
          return info;
        }
        if (ext.execute) {
          // GSL-defined extension — run its body under the deterministic runtime
          const ctx = this.makeXinsContext(pc0, x_rd, x_rs, x_rt);
          try {
            ext.execute(ctx);
          } catch (e) {
            this.faultAt(pc0, `GSL extension ${ext.name} raised an internal error: ${String(e)}`);
            return info;
          }
          if (ctx.faulted) {
            this.faultAt(pc0, ctx.faultMessage ?? `GSL extension ${ext.name} faulted.`);
            return info;
          }
        } else if (ext.behavior) {
          // TypeScript-defined extension (built-in chips)
          const result = ext.behavior({
            rs: this.regs[x_rs],
            rt: this.regs[x_rt],
            rd: this.regs[x_rd],
            getLcg: () => this.lcgState,
            setLcg: (v: number) => {
              this.lcgState = v >>> 0;
            },
          });
          if (result !== null) this.regs[x_rd] = result | 0;
        }
        cycles = ext.cycles;
        energy = ext.nanoJoules;
        break;
      }

      default:
        this.faultAt(pc0, `Opcode 0x${opcode.toString(16)} (${def.mnemonic}) not yet implemented in this core.`);
        return info;
    }

    this.cycle += cycles;
    this.ereg += energy;
    this.instrRetired++;
    info.cycles = cycles;
    info.retired = true;
    return info;
  }

  /** Build the machine window a GSL extension executes against. */
  private makeXinsContext(pc0: number, x_rd: number, x_rs: number, x_rt: number): XinsContext {
    let faulted = false;
    let faultMessage: string | null = null;
    const ctx: XinsContextLike = {
      rs: this.regs[x_rs],
      rt: this.regs[x_rt],
      rd: this.regs[x_rd],
      setRd: (v: number) => { this.regs[x_rd] = v | 0; },
      getChipReg: (name: string): number => {
        const i = this.chipRegIndex.get(name);
        if (i === undefined) {
          faulted = true;
          faultMessage = `GSL: unknown chip register '${name}'.`;
          return 0;
        }
        return this.chipRegValues[i];
      },
      setChipReg: (name: string, v: number): void => {
        const i = this.chipRegIndex.get(name);
        if (i === undefined) {
          faulted = true;
          faultMessage = `GSL: unknown chip register '${name}'.`;
          return;
        }
        const width = this.chip.regs[i].width;
        const masked = width === 8 ? v & 0xff : width === 16 ? v & 0xffff : v | 0;
        this.chipRegValues[i] = masked | 0;
      },
      readMem: (addr: number): number => {
        const a = addr | 0;
        if (a < 0 || a > this.memAddrMax) {
          faulted = true;
          faultMessage = `GSL: memory address ${a} out of range 0..${this.memAddrMax}.`;
          return 0;
        }
        return this.readMem(a);
      },
      writeMem: (addr: number, v: number): void => {
        const a = addr | 0;
        if (a < 0 || a > this.memAddrMax) {
          faulted = true;
          faultMessage = `GSL: memory address ${a} out of range 0..${this.memAddrMax}.`;
          return;
        }
        this.writeMem(a, v | 0);
      },
      pinIn: (i: number): number => {
        const p = i | 0;
        if (p < 0 || p >= this.pinsInCount) {
          faulted = true;
          faultMessage = `GSL: input pin ${p} does not exist on chip '${this.chip.name}' (valid: 0..${this.pinsInCount - 1}).`;
          return 0;
        }
        return (this.pinsIn >>> p) & 1;
      },
      pinOut: (i: number): number => {
        const p = i | 0;
        if (p < 0 || p >= this.pinsOutCount) {
          faulted = true;
          faultMessage = `GSL: output pin ${p} does not exist on chip '${this.chip.name}' (valid: 0..${this.pinsOutCount - 1}).`;
          return 0;
        }
        return (this.pinsOut >>> p) & 1;
      },
      setPinOut: (i: number, v: number): void => {
        const p = i | 0;
        if (p < 0 || p >= this.pinsOutCount) {
          faulted = true;
          faultMessage = `GSL: output pin ${p} does not exist on chip '${this.chip.name}' (valid: 0..${this.pinsOutCount - 1}).`;
          return;
        }
        if ((v & 1) === 1) this.pinsOut |= (1 << p);
        else this.pinsOut &= ~(1 << p) & 0xffffffff;
        this.pinsOut = this.pinsOut >>> 0;
      },
      emitByte: (b: number): void => {
        if (this.tx.length < MACHINE.uartFifoDepth) this.tx.push(b & 0xff);
      },
      raiseFault: (message: string): void => {
        faulted = true;
        faultMessage = message;
      },
      cycle: this.cycle,
      ereg: this.ereg,
      memAddrMax: this.memAddrMax,
      pinsInCount: this.pinsInCount,
      pinsOutCount: this.pinsOutCount,
      get faulted() { return faulted; },
      get faultMessage() { return faultMessage; },
    };
    void pc0;
    return ctx as XinsContext;
  }

  /** Run up to maxInstr instructions or until the machine leaves RUNNING. */
  runBatch(maxInstr: number): RunSummary {
    let retired = 0;
    while (retired < maxInstr && this.state === "running") {
      const info = this.step();
      if (!info.retired) break;
      retired++;
    }
    return {
      retired,
      state: this.state,
      exitCode: this.exitCode,
      fault: this.fault,
    };
  }

  /** Continue after a breakpoint (BRK). */
  resumeFromBreakpoint(): void {
    if (this.state === "breakpoint") this.state = "running";
  }

  private faultAt(pc: number, message: string): void {
    this.state = "fault";
    this.fault = message;
    this.pc = pc; // point PC back at the faulting instruction for inspection
  }
}
