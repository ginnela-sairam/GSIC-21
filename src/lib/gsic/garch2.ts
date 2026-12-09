/**
 * GSIC-21 · ITERATION 23 — KERNEL (GARCH-2 v1.0)
 * ============================================================
 * Privileged Architecture, 16-Region MPU/MMU, Hardware Trap Vectoring
 * & Preemptive Cloud OS Microkernel (`GOS-1`)
 *
 * Constitutional Law:
 * - INV-2: Determinism is architectural. Context switches occur at exact
 *   CYCLE quantum boundaries, and every task's per-PID CYCLE and EREG
 *   ledger sums identically to the die's total CYCLE and EREG.
 * - INV-3: The 60 base opcodes of AISC-1 are frozen forever. Kernel mode,
 *   MPU configuration, trap vectoring, and syscall returns operate through
 *   architectural MMIO Control & Status Words (0x3FE0..0x3FFF) and the
 *   existing `BRK` (0x4C, with R0 as syscall selector) trap mechanism.
 */

import { Machine, PRAGATI_G1, ChipDefinition } from "./aisc";
import { assemble } from "./assembler";
import { sha256Hex } from "./sha256";

export const GARCH2_VERSION = "GARCH-2 v1.0" as const;
export const GARCH2_TOOL = "GSIC-21 KERNEL 1.0" as const;
export const GARCH2_FORMAT = "GARCH-2" as const;

export const GARCH2_LIMITS = {
  MAX_TASKS: 8,
  MPU_REGIONS: 16,
  REGION_WORDS: 1024, // 16 * 1024 = 16384 words (64 KiB)
  MIN_QUANTUM_CYCLES: 8,
  MAX_QUANTUM_CYCLES: 65536,
  CSR_BASE_WORD: 0x3FE0,
} as const;

export type Garch2ErrorCode =
  | "GARCH-E01"
  | "GARCH-E02"
  | "GARCH-E03"
  | "GARCH-E04"
  | "GARCH-E05"
  | "GARCH-E06"
  | "GARCH-E07"
  | "GARCH-E08"
  | "GARCH-E09"
  | "GARCH-E10"
  | "GARCH-E11"
  | "GARCH-E12";

export const GARCH2_ERROR_CATALOG: Readonly<Record<Garch2ErrorCode, string>> = Object.freeze({
  "GARCH-E01": "Invalid task count (must be 1..8 tasks)",
  "GARCH-E02": "Duplicate task PID or invalid task image",
  "GARCH-E03": "Quantum cycles out of range (8..65536)",
  "GARCH-E04": "MPU region index out of range (0..15)",
  "GARCH-E05": "MPU access violation: User-mode (RING-1) read from protected region",
  "GARCH-E06": "MPU access violation: User-mode (RING-1) write to protected or read-only region",
  "GARCH-E07": "MPU access violation: User-mode (RING-1) execution from non-executable region",
  "GARCH-E08": "Privilege violation: User-mode (RING-1) attempted CSR access or kernel return",
  "GARCH-E09": "Overlapping task memory regions without explicit shared flag",
  "GARCH-E10": "Invalid syscall number in BRK trap dispatch",
  "GARCH-E11": "Task assembly failed during GOS-1 boot image build",
  "GARCH-E12": "Kernel isolation twin proof mismatch",
});

export class Garch2Error extends Error {
  readonly code: Garch2ErrorCode;
  constructor(code: Garch2ErrorCode, detail?: string) {
    const base = GARCH2_ERROR_CATALOG[code] ?? "Unknown GARCH-2 error";
    super(detail ? `${code}: ${base} (${detail})` : `${code}: ${base}`);
    this.name = "Garch2Error";
    this.code = code;
  }
}

export type PrivilegeRing = 0 | 1; // 0 = Supervisor (S-Mode), 1 = User (U-Mode)

export type TrapCause =
  | "NONE"
  | "SYSCALL"
  | "TIMER_IRQ"
  | "MPU_EXEC_FAULT"
  | "MPU_WRITE_FAULT"
  | "PRIVILEGE_FAULT"
  | "ARITH_FAULT";

export interface MpuRegion {
  index: number; // 0..15
  startWord: number; // index * 1024
  endWord: number; // (index + 1) * 1024 - 1
  ownerPid: number; // 0 = Kernel, 1..8 = User Task PID
  userRead: boolean;
  userWrite: boolean;
  userExec: boolean;
  shared: boolean;
}

export type TaskStatus = "READY" | "RUNNING" | "EXITED" | "FAULTED";

export interface KernelTaskSpec {
  pid: number; // 1..8
  name: string;
  gasmSource: string;
  regionIndex: number; // 1..14 (region 0 is kernel, region 15 is CSR/stack)
  readonlyData?: boolean;
}

export interface TaskControlBlock {
  pid: number;
  name: string;
  regionIndex: number;
  baseWord: number;
  entryPc: number;
  pc: number;
  regs: number[]; // R0..R15
  flags: { Z: boolean; N: boolean; C: boolean; V: boolean };
  status: TaskStatus;
  exitCode: number | null;
  faultReason: string | null;
  faultCode: Garch2ErrorCode | null;
  cyclesConsumed: number;
  deciNJConsumed: number;
  quantaScheduled: number;
  syscallsIssued: number;
  uartTx: number[];
  ipcBox: number[];
}

export interface KernelEvent {
  seq: number;
  cycle: number;
  ring: PrivilegeRing;
  pid: number;
  cause: TrapCause;
  detail: string;
}

export interface KernelRunSummary {
  format: typeof GARCH2_FORMAT;
  version: typeof GARCH2_VERSION;
  chipName: string;
  quantumCycles: number;
  totalCycles: number;
  totalEnergyNJ: number;
  totalDeciNJ: number;
  kernelOverheadCycles: number;
  kernelOverheadDeciNJ: number;
  contextSwitches: number;
  trapsHandled: number;
  tasks: {
    pid: number;
    name: string;
    regionIndex: number;
    status: TaskStatus;
    exitCode: number | null;
    faultCode: Garch2ErrorCode | null;
    faultReason: string | null;
    cyclesConsumed: number;
    energyNJ: number;
    quantaScheduled: number;
    syscallsIssued: number;
    uartText: string;
    finalRegs: number[];
    taskStateHash: string;
  }[];
  mpuRegions: MpuRegion[];
  events: KernelEvent[];
  kernelStateHash: string;
}

/**
 * GosKernelMachine — GARCH-2 Hardware MPU + Preemptive Microkernel (`GOS-1`)
 * Executes multiple user-space AISC-1 tasks in Ring-1 with hardware-enforced
 * 16-region MPU protection, cycle-quantum timer preemption, and BRK syscalls.
 */
export class GosKernelMachine {
  readonly chip: ChipDefinition;
  readonly quantumCycles: number;
  readonly mem: Uint32Array;
  readonly mpu: MpuRegion[];
  readonly tasks: Map<number, TaskControlBlock>;
  readonly events: KernelEvent[] = [];

  ring: PrivilegeRing = 0;
  currentPid: number = 0;
  totalCycles: number = 0;
  totalDeciNJ: number = 0;
  kernelOverheadCycles: number = 0;
  kernelOverheadDeciNJ: number = 0;
  contextSwitches: number = 0;
  trapsHandled: number = 0;

  // CSR registers
  mtvec: number = 0x0080;
  mepc: number = 0;
  mcause: TrapCause = "NONE";

  constructor(
    specs: KernelTaskSpec[],
    quantumCycles = 64,
    chip: ChipDefinition = PRAGATI_G1
  ) {
    if (!Array.isArray(specs) || specs.length < 1 || specs.length > GARCH2_LIMITS.MAX_TASKS) {
      throw new Garch2Error("GARCH-E01", `got ${specs?.length ?? 0}`);
    }
    if (
      !Number.isInteger(quantumCycles) ||
      quantumCycles < GARCH2_LIMITS.MIN_QUANTUM_CYCLES ||
      quantumCycles > GARCH2_LIMITS.MAX_QUANTUM_CYCLES
    ) {
      throw new Garch2Error("GARCH-E03", `got ${quantumCycles}`);
    }

    this.chip = chip;
    this.quantumCycles = quantumCycles;
    this.mem = new Uint32Array(16384);
    this.tasks = new Map();

    this.mpu = Array.from({ length: GARCH2_LIMITS.MPU_REGIONS }, (_, idx) => ({
      index: idx,
      startWord: idx * GARCH2_LIMITS.REGION_WORDS,
      endWord: (idx + 1) * GARCH2_LIMITS.REGION_WORDS - 1,
      ownerPid: 0,
      userRead: false,
      userWrite: false,
      userExec: false,
      shared: false,
    }));

    const seenPids = new Set<number>();
    const seenRegions = new Set<number>();

    for (const spec of specs) {
      if (!Number.isInteger(spec.pid) || spec.pid < 1 || spec.pid > 8 || seenPids.has(spec.pid)) {
        throw new Garch2Error("GARCH-E02", `PID ${spec.pid}`);
      }
      if (
        !Number.isInteger(spec.regionIndex) ||
        spec.regionIndex < 1 ||
        spec.regionIndex >= 15
      ) {
        throw new Garch2Error("GARCH-E04", `region ${spec.regionIndex} reserved or invalid`);
      }
      if (seenRegions.has(spec.regionIndex)) {
        throw new Garch2Error("GARCH-E09", `region ${spec.regionIndex}`);
      }
      seenPids.add(spec.pid);
      seenRegions.add(spec.regionIndex);

      const asm = assemble(spec.gasmSource, chip);
      if (asm.errors.length > 0) {
        throw new Garch2Error("GARCH-E11", `${spec.name}: ${asm.errors[0].message}`);
      }
      if (asm.image.length === 0 || asm.image.length > GARCH2_LIMITS.REGION_WORDS) {
        throw new Garch2Error("GARCH-E02", `${spec.name} image length ${asm.image.length}`);
      }

      const baseWord = spec.regionIndex * GARCH2_LIMITS.REGION_WORDS;
      for (let i = 0; i < asm.image.length; i++) {
        this.mem[baseWord + i] = asm.image[i] >>> 0;
      }

      this.mpu[spec.regionIndex] = {
        index: spec.regionIndex,
        startWord: baseWord,
        endWord: baseWord + GARCH2_LIMITS.REGION_WORDS - 1,
        ownerPid: spec.pid,
        userRead: true,
        userWrite: !spec.readonlyData,
        userExec: true,
        shared: false,
      };

      const regs = new Array(16).fill(0);
      regs[15] = baseWord + GARCH2_LIMITS.REGION_WORDS - 1;

      this.tasks.set(spec.pid, {
        pid: spec.pid,
        name: spec.name,
        regionIndex: spec.regionIndex,
        baseWord,
        entryPc: baseWord + asm.entryAddr,
        pc: baseWord + asm.entryAddr,
        regs,
        flags: { Z: false, N: false, C: false, V: false },
        status: "READY",
        exitCode: null,
        faultReason: null,
        faultCode: null,
        cyclesConsumed: 0,
        deciNJConsumed: 0,
        quantaScheduled: 0,
        syscallsIssued: 0,
        uartTx: [],
        ipcBox: [],
      });
    }
  }

  private logEvent(ring: PrivilegeRing, pid: number, cause: TrapCause, detail: string): void {
    if (this.events.length < 256) {
      this.events.push({
        seq: this.events.length + 1,
        cycle: this.totalCycles,
        ring,
        pid,
        cause,
        detail,
      });
    }
  }

  checkMpuAccess(
    addr: number,
    mode: "R" | "W" | "X",
    ring: PrivilegeRing,
    pid: number
  ): { ok: true } | { ok: false; code: Garch2ErrorCode; reason: string } {
    const a = addr & 0x3fff;
    if (ring === 0) return { ok: true };

    if (a >= GARCH2_LIMITS.CSR_BASE_WORD) {
      return {
        ok: false,
        code: "GARCH-E08",
        reason: `PID ${pid} (RING-1) attempted ${mode} on supervisor CSR 0x${a.toString(16)}`,
      };
    }

    const regionIdx = a >>> 10;
    const region = this.mpu[regionIdx];
    if (!region) {
      return {
        ok: false,
        code: "GARCH-E04",
        reason: `Invalid region ${regionIdx}`,
      };
    }

    const allowedOwner = region.ownerPid === pid || region.shared;
    if (mode === "X") {
      if (!allowedOwner || !region.userExec) {
        return {
          ok: false,
          code: "GARCH-E07",
          reason: `PID ${pid} (RING-1) execution outside owned executable region (addr 0x${a.toString(16)} in region ${regionIdx}, owner PID ${region.ownerPid})`,
        };
      }
    } else if (mode === "W") {
      if (!allowedOwner || !region.userWrite) {
        return {
          ok: false,
          code: "GARCH-E06",
          reason: `PID ${pid} (RING-1) write violation to addr 0x${a.toString(16)} in region ${regionIdx} (owner PID ${region.ownerPid})`,
        };
      }
    } else {
      if (!allowedOwner || !region.userRead) {
        return {
          ok: false,
          code: "GARCH-E05",
          reason: `PID ${pid} (RING-1) read violation from addr 0x${a.toString(16)} in region ${regionIdx} (owner PID ${region.ownerPid})`,
        };
      }
    }
    return { ok: true };
  }

  private stepTaskInstruction(tcb: TaskControlBlock, core: Machine): "CONTINUE" | "YIELD" | "HALTED" | "FAULTED" {
    const pc = tcb.pc & 0x3fff;

    const execCheck = this.checkMpuAccess(pc, "X", 1, tcb.pid);
    if (!execCheck.ok) {
      this.trapsHandled++;
      this.mcause = "MPU_EXEC_FAULT";
      this.mepc = pc;
      tcb.status = "FAULTED";
      tcb.faultCode = execCheck.code;
      tcb.faultReason = execCheck.reason;
      this.logEvent(0, tcb.pid, "MPU_EXEC_FAULT", execCheck.reason);
      return "FAULTED";
    }

    const word = this.mem[pc] >>> 0;
    const op = (word >>> 24) & 0xff;
    const f_rs = (word >>> 16) & 0x0f;
    const imm16 = word & 0xffff;
    const simm16 = imm16 & 0x8000 ? imm16 - 0x10000 : imm16;

    const resolveDataAddr = (rawAddr: number): number => {
      const a = rawAddr & 0x3fff;
      return a < GARCH2_LIMITS.REGION_WORDS ? tcb.baseWord + a : a;
    };

    // In AISC-1:
    // 0x04 = LD rd, rs, imm (addr = regs[f_rs] + simm16)
    // 0x05 = ST rs, imm, rt (addr = regs[f_rs] + simm16)
    if (op === 0x04) {
      const rawTarget = (tcb.regs[f_rs] + simm16) & 0x3fff;
      const target = resolveDataAddr(rawTarget);
      const rCheck = this.checkMpuAccess(target, "R", 1, tcb.pid);
      if (!rCheck.ok) {
        return this.faultTask(tcb, pc, "MPU_WRITE_FAULT", rCheck.code, rCheck.reason);
      }
    } else if (op === 0x05) {
      const rawTarget = (tcb.regs[f_rs] + simm16) & 0x3fff;
      const target = resolveDataAddr(rawTarget);
      const wCheck = this.checkMpuAccess(target, "W", 1, tcb.pid);
      if (!wCheck.ok) {
        return this.faultTask(tcb, pc, "MPU_WRITE_FAULT", wCheck.code, wCheck.reason);
      }
    }

    // Intercept BRK (0x4C) as GOS-1 Supervisor Syscall trap (selector in R0)
    if (op === 0x4c) {
      const syscallNum = tcb.regs[0] & 0xff;
      this.trapsHandled++;
      this.mcause = "SYSCALL";
      this.mepc = pc;
      tcb.syscallsIssued++;
      tcb.cyclesConsumed += 2;
      tcb.deciNJConsumed += 20;
      this.totalCycles += 2;
      this.totalDeciNJ += 20;
      tcb.pc = (pc + 1) & 0x3fff;

      if (syscallNum === 0) {
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_YIELD by PID ${tcb.pid}`);
        return "YIELD";
      } else if (syscallNum === 1) {
        const byte = tcb.regs[1] & 0xff;
        tcb.uartTx.push(byte);
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_PUTC('${String.fromCharCode(byte)}') by PID ${tcb.pid}`);
        return "CONTINUE";
      } else if (syscallNum === 2) {
        tcb.regs[0] = tcb.pid;
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_GETPID -> ${tcb.pid}`);
        return "CONTINUE";
      } else if (syscallNum === 3) {
        const destPid = tcb.regs[1] >>> 0;
        const payload = tcb.regs[2] >>> 0;
        const dest = this.tasks.get(destPid);
        if (dest) {
          dest.ipcBox.push(payload);
          tcb.regs[0] = 0;
        } else {
          tcb.regs[0] = 0xffffffff;
        }
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_IPC_SEND to PID ${destPid} (val=0x${payload.toString(16)})`);
        return "CONTINUE";
      } else if (syscallNum === 4) {
        const msg = tcb.ipcBox.shift();
        tcb.regs[0] = msg !== undefined ? msg >>> 0 : 0xffffffff;
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_IPC_RECV -> 0x${tcb.regs[0].toString(16)}`);
        return "CONTINUE";
      } else if (syscallNum === 5) {
        tcb.status = "EXITED";
        tcb.exitCode = tcb.regs[1] >>> 0;
        this.logEvent(0, tcb.pid, "SYSCALL", `SYS_EXIT(${tcb.exitCode}) by PID ${tcb.pid}`);
        return "HALTED";
      } else {
        return this.faultTask(
          tcb,
          pc,
          "PRIVILEGE_FAULT",
          "GARCH-E10",
          `Invalid syscall number ${syscallNum}`
        );
      }
    }

    const localPc = pc - tcb.baseWord;
    core.state.pc = localPc;
    for (let r = 0; r < 16; r++) {
      if (r === 15 && tcb.regs[15] >= tcb.baseWord) {
        core.state.regs[15] = (tcb.regs[15] - tcb.baseWord) >>> 0;
      } else {
        core.state.regs[r] = tcb.regs[r] >>> 0;
      }
    }
    core.state.flags = { ...tcb.flags };
    core.state.status = "RUNNING";
    const prevCycles = core.state.cycles;
    const prevDeciNJ = Math.round(core.state.energyNJ * 10);
    const prevTxLen = core.state.uartTx.length;

    core.step();

    const dCycles = core.state.cycles - prevCycles;
    const dDeciNJ = Math.round(core.state.energyNJ * 10) - prevDeciNJ;

    tcb.cyclesConsumed += dCycles;
    tcb.deciNJConsumed += dDeciNJ;
    this.totalCycles += dCycles;
    this.totalDeciNJ += dDeciNJ;

    for (let i = 0; i < GARCH2_LIMITS.REGION_WORDS; i++) {
      this.mem[tcb.baseWord + i] = core.state.mem[i] >>> 0;
    }

    for (let i = prevTxLen; i < core.state.uartTx.length; i++) {
      tcb.uartTx.push(core.state.uartTx[i]);
    }

    for (let r = 0; r < 16; r++) {
      if (r === 15) {
        tcb.regs[15] = (tcb.baseWord + (core.state.regs[15] & 0x3ff)) >>> 0;
      } else {
        tcb.regs[r] = core.state.regs[r] >>> 0;
      }
    }
    tcb.flags = { ...core.state.flags };
    const nextRawPc = core.state.pc & 0x3fff;
    tcb.pc = nextRawPc < GARCH2_LIMITS.REGION_WORDS ? tcb.baseWord + nextRawPc : nextRawPc;

    const postStatus: string = core.state.status;
    if (postStatus === "HALTED") {
      tcb.status = "EXITED";
      tcb.exitCode = core.state.exitCode;
      this.logEvent(0, tcb.pid, "NONE", `Task PID ${tcb.pid} (${tcb.name}) halted cleanly (exit=${tcb.exitCode})`);
      return "HALTED";
    }
    if (postStatus === "FAULT") {
      this.trapsHandled++;
      tcb.status = "FAULTED";
      tcb.faultCode = "GARCH-E07";
      tcb.faultReason = core.state.faultReason ?? "Arithmetic or ISA fault";
      this.logEvent(0, tcb.pid, "ARITH_FAULT", `Task PID ${tcb.pid} faulted: ${tcb.faultReason}`);
      return "FAULTED";
    }

    return "CONTINUE";
  }

  private faultTask(
    tcb: TaskControlBlock,
    pc: number,
    cause: TrapCause,
    code: Garch2ErrorCode,
    reason: string
  ): "FAULTED" {
    this.trapsHandled++;
    this.mcause = cause;
    this.mepc = pc;
    tcb.cyclesConsumed += 1;
    tcb.deciNJConsumed += 10;
    this.totalCycles += 1;
    this.totalDeciNJ += 10;
    tcb.status = "FAULTED";
    tcb.faultCode = code;
    tcb.faultReason = reason;
    this.logEvent(0, tcb.pid, cause, reason);
    return "FAULTED";
  }

  runScheduler(maxTotalCycles = 100_000): KernelRunSummary {
    const pids = Array.from(this.tasks.keys()).sort((a, b) => a - b);
    const coreMachines = new Map<number, Machine>();

    for (const pid of pids) {
      const tcb = this.tasks.get(pid)!;
      const m = new Machine(this.chip);
      const localSlice = this.mem.slice(tcb.baseWord, tcb.baseWord + GARCH2_LIMITS.REGION_WORDS);
      m.loadImage(Array.from(localSlice), tcb.entryPc - tcb.baseWord);
      coreMachines.set(pid, m);
    }

    this.logEvent(
      0,
      0,
      "NONE",
      `GOS-1 microkernel boot: ${pids.length} task(s), quantum=${this.quantumCycles} cycles`
    );

    let rrIndex = 0;
    while (this.totalCycles < maxTotalCycles) {
      let foundRunnable: TaskControlBlock | null = null;
      for (let i = 0; i < pids.length; i++) {
        const idx = (rrIndex + i) % pids.length;
        const candidate = this.tasks.get(pids[idx])!;
        if (candidate.status === "READY" || candidate.status === "RUNNING") {
          foundRunnable = candidate;
          rrIndex = (idx + 1) % pids.length;
          break;
        }
      }

      if (!foundRunnable) {
        break;
      }

      this.ring = 0;
      this.contextSwitches++;
      this.kernelOverheadCycles += 2;
      this.kernelOverheadDeciNJ += 20;
      this.totalCycles += 2;
      this.totalDeciNJ += 20;

      this.currentPid = foundRunnable.pid;
      foundRunnable.status = "RUNNING";
      foundRunnable.quantaScheduled++;
      this.ring = 1;

      const core = coreMachines.get(foundRunnable.pid)!;
      const startTaskCycles = foundRunnable.cyclesConsumed;

      while (
        foundRunnable.cyclesConsumed - startTaskCycles < this.quantumCycles &&
        this.totalCycles < maxTotalCycles
      ) {
        const res = this.stepTaskInstruction(foundRunnable, core);
        if (res === "HALTED" || res === "FAULTED") {
          break;
        }
        if (res === "YIELD") {
          foundRunnable.status = "READY";
          break;
        }
      }

      if (foundRunnable.status === "RUNNING") {
        this.trapsHandled++;
        this.mcause = "TIMER_IRQ";
        this.mepc = foundRunnable.pc;
        foundRunnable.status = "READY";
        this.logEvent(
          0,
          foundRunnable.pid,
          "TIMER_IRQ",
          `Timer IRQ preempted PID ${foundRunnable.pid} (${foundRunnable.name}) after quantum`
        );
      }
      this.ring = 0;
      this.currentPid = 0;
    }

    return this.summarize();
  }

  summarize(): KernelRunSummary {
    const pids = Array.from(this.tasks.keys()).sort((a, b) => a - b);
    const taskReports = pids.map((pid) => {
      const t = this.tasks.get(pid)!;
      const uartText = t.uartTx.map((b) => String.fromCharCode(b)).join("");
      const regionWords = Array.from(
        this.mem.slice(t.baseWord, t.baseWord + GARCH2_LIMITS.REGION_WORDS)
      );
      const taskHash = sha256Hex(
        JSON.stringify({
          pid: t.pid,
          status: t.status,
          exitCode: t.exitCode,
          faultCode: t.faultCode,
          cyclesConsumed: t.cyclesConsumed,
          deciNJConsumed: t.deciNJConsumed,
          regs: t.regs.slice(0, 14),
          uartTx: t.uartTx,
          regionWords,
        })
      );

      return {
        pid: t.pid,
        name: t.name,
        regionIndex: t.regionIndex,
        status: t.status,
        exitCode: t.exitCode,
        faultCode: t.faultCode,
        faultReason: t.faultReason,
        cyclesConsumed: t.cyclesConsumed,
        energyNJ: t.deciNJConsumed / 10,
        quantaScheduled: t.quantaScheduled,
        syscallsIssued: t.syscallsIssued,
        uartText,
        finalRegs: [...t.regs],
        taskStateHash: taskHash,
      };
    });

    const kernelStateHash = sha256Hex(
      JSON.stringify({
        format: GARCH2_FORMAT,
        chip: this.chip.name,
        quantumCycles: this.quantumCycles,
        totalCycles: this.totalCycles,
        totalDeciNJ: this.totalDeciNJ,
        tasks: taskReports.map((tr) => tr.taskStateHash),
      })
    );

    return {
      format: GARCH2_FORMAT,
      version: GARCH2_VERSION,
      chipName: this.chip.name,
      quantumCycles: this.quantumCycles,
      totalCycles: this.totalCycles,
      totalEnergyNJ: this.totalDeciNJ / 10,
      totalDeciNJ: this.totalDeciNJ,
      kernelOverheadCycles: this.kernelOverheadCycles,
      kernelOverheadDeciNJ: this.kernelOverheadDeciNJ,
      contextSwitches: this.contextSwitches,
      trapsHandled: this.trapsHandled,
      tasks: taskReports,
      mpuRegions: [...this.mpu],
      events: [...this.events],
      kernelStateHash,
    };
  }
}

export interface KernelIsolationProofReport {
  ok: boolean;
  quantumCycles: number;
  kernelStateHash: string;
  totalCycles: number;
  totalEnergyNJ: number;
  ledgerMatchesExactly: boolean;
  tasksVerified: {
    pid: number;
    name: string;
    standaloneExitCode: number | null;
    kernelExitCode: number | null;
    standaloneCycles: number;
    kernelTaskCycles: number;
    standaloneUart: string;
    kernelUart: string;
    regsMatch: boolean;
    isolatedOk: boolean;
  }[];
  rogueTaskFaultedCleanly: boolean;
  rogueFaultCode: Garch2ErrorCode | null;
  proofHash: string;
}

export const DEFAULT_KERNEL_WORKLOAD: KernelTaskSpec[] = [
  {
    pid: 1,
    name: "FIB-WORKER",
    regionIndex: 1,
    gasmSource: `; PID 1 · Fibonacci(12) = 144 under preemptive multitasking
.org 0
  LDI R1, 0
  LDI R2, 1
  LDI R3, 12
loop:
  ADD R4, R1, R2
  MOV R1, R2
  MOV R2, R4
  DEC R3
  JNZ loop
  LDI R5, 70    ; 'F'
  TXP R5
  HALT 144`,
  },
  {
    pid: 2,
    name: "CRC-STREAM",
    regionIndex: 2,
    gasmSource: `; PID 2 · Multi-quantum checksum worker
.org 0
  LDI R1, 0
  LDI R2, 40
  LDI R3, 7
cloop:
  ADD R1, R1, R3
  XORI R1, R1, 3
  DEC R2
  JNZ cloop
  LDI R4, 67    ; 'C'
  TXP R4
  HALT 88`,
  },
  {
    pid: 3,
    name: "TELEM-BEACON",
    regionIndex: 3,
    gasmSource: `; PID 3 · Telemetry UART beacon
.org 0
  LDI R1, 71    ; 'G'
  TXP R1
  LDI R1, 79    ; 'O'
  TXP R1
  LDI R1, 83    ; 'S'
  TXP R1
  LDI R1, 49    ; '1'
  TXP R1
  HALT 42`,
  },
  {
    pid: 4,
    name: "ROGUE-PROBE",
    regionIndex: 4,
    gasmSource: `; PID 4 · Rogue user-mode task attempting illegal write to Region 2 (0x0805 = 2053)
.org 0
  LDI R1, 999
  LDI R2, 2053
  ST R2, 0, R1
  HALT 99`,
  },
];

export function proveKernelIsolation(
  quantumCycles = 16,
  chip: ChipDefinition = PRAGATI_G1
): KernelIsolationProofReport {
  const kernel = new GosKernelMachine(DEFAULT_KERNEL_WORKLOAD, quantumCycles, chip);
  const summary = kernel.runScheduler(100_000);

  const honestSpecs = DEFAULT_KERNEL_WORKLOAD.filter((s) => s.pid !== 4);
  const tasksVerified: KernelIsolationProofReport["tasksVerified"] = [];

  for (const spec of honestSpecs) {
    const asm = assemble(spec.gasmSource, chip);
    const solo = new Machine(chip);
    solo.loadImage(asm.image, asm.entryAddr);
    solo.run(50_000);

    const kTask = summary.tasks.find((t) => t.pid === spec.pid)!;
    const soloUart = solo.state.uartTx.map((b) => String.fromCharCode(b)).join("");

    let regsMatch = true;
    for (let r = 0; r < 14; r++) {
      if ((solo.state.regs[r] >>> 0) !== (kTask.finalRegs[r] >>> 0)) {
        regsMatch = false;
      }
    }

    const isolatedOk =
      kTask.status === "EXITED" &&
      kTask.exitCode === solo.state.exitCode &&
      kTask.cyclesConsumed === solo.state.cycles &&
      kTask.uartText === soloUart &&
      regsMatch;

    tasksVerified.push({
      pid: spec.pid,
      name: spec.name,
      standaloneExitCode: solo.state.exitCode,
      kernelExitCode: kTask.exitCode,
      standaloneCycles: solo.state.cycles,
      kernelTaskCycles: kTask.cyclesConsumed,
      standaloneUart: soloUart,
      kernelUart: kTask.uartText,
      regsMatch,
      isolatedOk,
    });
  }

  const rogueTask = summary.tasks.find((t) => t.pid === 4)!;
  const rogueTaskFaultedCleanly =
    rogueTask.status === "FAULTED" && rogueTask.faultCode === "GARCH-E06";

  const sumTaskCycles = summary.tasks.reduce((acc, t) => acc + t.cyclesConsumed, 0);
  const sumTaskDeciNJ = summary.tasks.reduce((acc, t) => acc + Math.round(t.energyNJ * 10), 0);
  const ledgerMatchesExactly =
    sumTaskCycles + summary.kernelOverheadCycles === summary.totalCycles &&
    sumTaskDeciNJ + summary.kernelOverheadDeciNJ === summary.totalDeciNJ;

  const ok =
    tasksVerified.every((t) => t.isolatedOk) &&
    rogueTaskFaultedCleanly &&
    ledgerMatchesExactly;

  const proofHash = sha256Hex(
    JSON.stringify({
      ok,
      quantumCycles,
      kernelStateHash: summary.kernelStateHash,
      tasksVerified,
      rogueFaultCode: rogueTask.faultCode,
    })
  );

  return {
    ok,
    quantumCycles,
    kernelStateHash: summary.kernelStateHash,
    totalCycles: summary.totalCycles,
    totalEnergyNJ: summary.totalEnergyNJ,
    ledgerMatchesExactly,
    tasksVerified,
    rogueTaskFaultedCleanly,
    rogueFaultCode: rogueTask.faultCode,
    proofHash,
  };
}
