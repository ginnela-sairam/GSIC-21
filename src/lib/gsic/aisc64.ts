/**
 * ============================================================================
 *  GSIC-21 · Iteration 23 "64-BIT PRIMARY-CAPABLE ARCHITECTURE"
 *  AISC-64 / RV64GC-X + Sv39/Sv48 MMU + M/S/U Privilege Rings + VirtIO MMIO
 * ============================================================================
 *  Upgrades GSIC-21 from a 32-bit 64 KiB word-addressed microcontroller into a
 *  full 64-bit OS-capable Primary & Secondary Super-SoC architecture:
 *
 *   - Base ISA      : RV64GC (RV64IMAFDC) + Vector (V) hooks + Custom-0..3
 *                     (0x0B, 0x2B, 0x5B, 0x7B) mapped to GSIC 64-bit XINS blocks.
 *   - Memory        : 64-bit byte-addressed flat address space backed by sparse
 *                     4 KiB physical pages (configurable up to multi-GB per die)
 *                     with hardware Sv39 (3-level) & Sv48 (4-level) MMU + TLB.
 *   - Privilege     : Full Machine (M=3), Supervisor (S=1), User (U=0) rings,
 *                     CSR file, medeleg/mideleg trap delegation, MRET/SRET,
 *                     16-region hardware PMP, CLINT timer, and PLIC interrupts.
 *   - Peripherals   : 16550A UART0 (0x10000000) + 7 VirtIO MMIO v2 devices
 *                     (virtio-console, virtio-blk, virtio-net, virtio-gpu,
 *                     virtio-input, virtio-audio, virtio-gsic-xins).
 *   - Determinism   : Architectural CYCLE and EREG (0xCC0) CSRs preserved for
 *                     bit-exact verifiable accounting.
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { crc8Update } from "./isa-spec";

export const AISC64_ISA_VERSION = "AISC-64 v2.0 (RV64GC-X / Sv39-Sv48)";

export enum PrivMode {
  U = 0,
  S = 1,
  M = 3,
}

export const CSR_ADDR = {
  FFLAGS: 0x001,
  FRM: 0x002,
  FCSR: 0x003,
  VSTART: 0x008,
  VL: 0xc20,
  VTYPE: 0xc21,
  VLENB: 0xc22,

  SSTATUS: 0x100,
  SIE: 0x104,
  STVEC: 0x105,
  SCOUNTEREN: 0x106,
  SSCRATCH: 0x140,
  SEPC: 0x141,
  SCAUSE: 0x142,
  STVAL: 0x143,
  SIP: 0x144,
  SATP: 0x180,

  MSTATUS: 0x300,
  MISA: 0x301,
  MEDELEG: 0x302,
  MIDELEG: 0x303,
  MIE: 0x304,
  MTVEC: 0x305,
  MCOUNTEREN: 0x306,
  MSCRATCH: 0x340,
  MEPC: 0x341,
  MCAUSE: 0x342,
  MTVAL: 0x343,
  MIP: 0x344,
  PMPCFG0: 0x3a0,
  PMPADDR0: 0x3b0,

  MCYCLE: 0xb00,
  MINSTRET: 0xb02,
  CYCLE: 0xc00,
  TIME: 0xc01,
  INSTRET: 0xc02,
  /** GSIC architectural energy counter (deci-nanojoules in integer CSR). */
  EREG: 0xcc0,

  MVENDORID: 0xf11,
  MARCHID: 0xf12,
  MIMPID: 0xf13,
  MHARTID: 0xf14,
} as const;

export const MSTATUS_SIE = 1n << 1n;
export const MSTATUS_MIE = 1n << 3n;
export const MSTATUS_SPIE = 1n << 5n;
export const MSTATUS_MPIE = 1n << 7n;
export const MSTATUS_SPP = 1n << 8n;
export const MSTATUS_MPP_MASK = 3n << 11n;
export const MSTATUS_SUM = 1n << 18n;
export const MSTATUS_MXR = 1n << 19n;

export const MIP_SSIP = 1n << 1n;
export const MIP_MSIP = 1n << 3n;
export const MIP_STIP = 1n << 5n;
export const MIP_MTIP = 1n << 7n;
export const MIP_SEIP = 1n << 9n;
export const MIP_MEIP = 1n << 11n;

export const PTE_V = 1n << 0n;
export const PTE_R = 1n << 1n;
export const PTE_W = 1n << 2n;
export const PTE_X = 1n << 3n;
export const PTE_U = 1n << 4n;
export const PTE_G = 1n << 5n;
export const PTE_A = 1n << 6n;
export const PTE_D = 1n << 7n;

export const PHYS_MAP = {
  BOOT_ROM_BASE: 0x00001000n,
  CLINT_BASE: 0x02000000n,
  CLINT_SIZE: 0x00010000n,
  PLIC_BASE: 0x0c000000n,
  PLIC_SIZE: 0x04000000n,
  UART0_BASE: 0x10000000n,
  UART0_SIZE: 0x00000100n,
  VIRTIO_BASE: 0x10001000n,
  VIRTIO_STRIDE: 0x00001000n,
  VIRTIO_COUNT: 7,
  DRAM_BASE: 0x80000000n,
} as const;

export const ABI_REG_NAMES = [
  "zero", "ra", "sp", "gp", "tp", "t0", "t1", "t2",
  "s0", "s1", "a0", "a1", "a2", "a3", "a4", "a5",
  "a6", "a7", "s2", "s3", "s4", "s5", "s6", "s7",
  "s8", "s9", "s10", "s11", "t3", "t4", "t5", "t6",
] as const;

export interface Xins64Def {
  name: string;
  /** Custom opcode group: 0..3 -> 0x0B, 0x2B, 0x5B, 0x7B. */
  customGroup: 0 | 1 | 2 | 3;
  funct3: number;
  funct7: number;
  cycles: number;
  nanoJoules: number;
  doc: string;
  execute: (m: Aisc64Machine, rs1Val: bigint, rs2Val: bigint, rd: number, rs1: number, rs2: number) => bigint;
}

export interface TlbEntry {
  vpn: bigint;
  ppn: bigint;
  pte: bigint;
  pageMask: bigint;
}

export interface VirtioDeviceState {
  slot: number;
  name: string;
  deviceId: number;
  baseAddr: bigint;
  deviceFeaturesSel: number;
  driverFeatures: number;
  driverFeaturesSel: number;
  queueSel: number;
  queueNum: number;
  queueReady: number;
  queueDesc: bigint;
  queueDriver: bigint;
  queueDevice: bigint;
  interruptStatus: number;
  status: number;
  configBytes: Uint8Array;
  storage: Uint8Array;
  txLog: number[];
  rxQueue: number[];
  notifiedCount: number;
}

export type SbiTrapCallback = (m: Aisc64Machine) => boolean;

const MASK64 = 0xffffffffffffffffn;
const MASK32 = 0xffffffffn;

export function u64(v: bigint): bigint {
  return v & MASK64;
}

export function i64(v: bigint): bigint {
  const u = v & MASK64;
  return u >= 0x8000000000000000n ? u - 0x10000000000000000n : u;
}

export function sext32(v: bigint | number): bigint {
  const low = BigInt(v) & MASK32;
  return low >= 0x80000000n ? (low | 0xffffffff00000000n) : low;
}

export function sext(val: bigint, bits: number): bigint {
  const signBit = 1n << BigInt(bits - 1);
  const mask = (1n << BigInt(bits)) - 1n;
  const v = val & mask;
  return (v & signBit) !== 0n ? u64(v - (1n << BigInt(bits))) : v;
}

export interface Aisc64Options {
  /** DRAM capacity in bytes (default 128 MiB; supports multi-GB sparse pages). */
  ramBytes?: bigint;
  hartId?: bigint;
  customXins?: Xins64Def[];
}

export class Aisc64Machine {
  readonly ramBytes: bigint;
  readonly hartId: bigint;

  /** 32 × 64-bit integer registers (x0 hardwired to 0n). */
  readonly regs = new BigUint64Array(32);
  /** 32 × 64-bit IEEE-754 floating-point registers (f0..f31). */
  readonly fregs = new Float64Array(32);
  readonly fregsBits = new BigUint64Array(32);
  fcsr = 0;

  /** Vector extension (RV64V) state: 32 × 128-bit vector registers (as 64 × u64 lanes). */
  readonly vregs = new BigUint64Array(64);
  vl = 0n;
  vtype = 0n;

  /** Program counter (64-bit virtual or physical address). */
  pc: bigint = PHYS_MAP.DRAM_BASE;
  priv: PrivMode = PrivMode.M;

  /** Deterministic architectural accounting counters. */
  cycle = 0;
  ereg = 0;
  instrRetired = 0;

  state: "running" | "halted" | "wfi" | "fault" = "running";
  exitCode: number | null = null;
  fault: string | null = null;

  /** Per-instance PRNG state for deterministic SENS_64 XINS. */
  lcgState = 0x2ec911a7;

  /** Load-Reserved / Store-Conditional reservation address. */
  lrAddr: bigint | null = null;

  /** Sparse 4 KiB physical memory pages (pageNumber -> 4096-byte Uint8Array). */
  readonly pages = new Map<bigint, Uint8Array>();

  /** CSR storage. */
  readonly csrs = new Map<number, bigint>();
  readonly pmpaddr = new BigUint64Array(16);
  pmpcfg0 = 0n;

  /** Sv39/Sv48 Hardware TLB. */
  readonly tlb = new Map<bigint, TlbEntry>();
  tlbHits = 0;
  tlbMisses = 0;
  pageTableWalks = 0;
  trapsTaken = 0;
  timerInterruptsHandled = 0;

  /** CLINT timer & IPI state. */
  msip = 0;
  mtimecmp = 0xffffffffffffffffn;
  mtime = 0n;
  timerEnableAuto = false;

  /** PLIC interrupt controller state. */
  readonly plicPriority = new Uint32Array(32);
  plicPending = 0;
  plicEnableM = 0;
  plicEnableS = 0;
  plicThresholdM = 0;
  plicThresholdS = 0;
  plicClaimed = 0;

  /** 16550A UART0 console buffers. */
  readonly uartTx: number[] = [];
  readonly uartRx: number[] = [];
  uartIer = 0;
  uartLcr = 0;
  uartMcr = 0;
  uartScr = 0;

  /** 7 VirtIO MMIO v2 devices. */
  readonly virtioDevices: VirtioDeviceState[] = [];

  /** Custom 64-bit XINS extension table keyed by (customGroup << 10) | (funct7 << 3) | funct3. */
  readonly xinsTable = new Map<number, Xins64Def>();
  readonly xinsLog: { name: string; rs1: bigint; rs2: bigint; rdVal: bigint; cycle: number }[] = [];

  /** Optional M-mode SBI firmware hook for S-mode ECALLs when medeleg bit 9 is clear. */
  sbiHandler: SbiTrapCallback | null = null;

  constructor(opts: Aisc64Options = {}) {
    this.ramBytes = opts.ramBytes ?? (128n * 1024n * 1024n); // 128 MiB default
    this.hartId = opts.hartId ?? 0n;
    this.initCsrs();
    this.initVirtio();
    this.registerBuiltinXins64();
    if (opts.customXins) {
      for (const def of opts.customXins) {
        this.registerXins64(def);
      }
    }
  }

  private initCsrs(): void {
    // MISA: RV64 (MXL=2 in bits 63:62) + A, C, D, F, I, M, S, U, V, X
    const misaExtensions =
      (1n << 0n) |  // A (Atomics)
      (1n << 2n) |  // C (Compressed)
      (1n << 3n) |  // D (Double-precision FP)
      (1n << 5n) |  // F (Single-precision FP)
      (1n << 8n) |  // I (Base integer)
      (1n << 12n) | // M (Multiply/Divide)
      (1n << 18n) | // S (Supervisor mode)
      (1n << 20n) | // U (User mode)
      (1n << 21n) | // V (Vector)
      (1n << 23n);  // X (GSIC XINS custom extensions)
    const misa = (2n << 62n) | misaExtensions;
    this.csrs.set(CSR_ADDR.MISA, misa);
    this.csrs.set(CSR_ADDR.MVENDORID, 0x47534943n); // "GSIC"
    this.csrs.set(CSR_ADDR.MARCHID, 23n);
    this.csrs.set(CSR_ADDR.MIMPID, 0x20260023n);
    this.csrs.set(CSR_ADDR.MHARTID, this.hartId);
    this.csrs.set(CSR_ADDR.MSTATUS, 0xa00000000n); // SXL=2, UXL=2
    this.csrs.set(CSR_ADDR.MEDELEG, 0n);
    this.csrs.set(CSR_ADDR.MIDELEG, 0n);
    this.csrs.set(CSR_ADDR.MIE, 0n);
    this.csrs.set(CSR_ADDR.MTVEC, 0n);
    this.csrs.set(CSR_ADDR.MIP, 0n);
    this.csrs.set(CSR_ADDR.STVEC, 0n);
    this.csrs.set(CSR_ADDR.SATP, 0n);
    // Default PMP0: unlock full physical space (NAPOT all-ones) unless restricted
    this.pmpaddr[0] = 0x3fffffffffffffn;
    this.pmpcfg0 = 0x1fn; // NAPOT + R/W/X
  }

  private initVirtio(): void {
    const specs: { name: string; deviceId: number }[] = [
      { name: "virtio-console", deviceId: 3 },
      { name: "virtio-blk", deviceId: 2 },
      { name: "virtio-net", deviceId: 1 },
      { name: "virtio-gpu", deviceId: 16 },
      { name: "virtio-input", deviceId: 18 },
      { name: "virtio-audio", deviceId: 25 },
      { name: "virtio-gsic-xins", deviceId: 0x5347 },
    ];
    this.virtioDevices.length = 0;
    for (let i = 0; i < specs.length; i++) {
      const cfg = new Uint8Array(64);
      // Console cols=80, rows=25 in config space; Blk capacity = 128 sectors (64 KiB)
      if (specs[i].deviceId === 3) {
        cfg[0] = 80; cfg[2] = 25;
      } else if (specs[i].deviceId === 2) {
        cfg[0] = 128; // 128 * 512B sectors
      }
      this.virtioDevices.push({
        slot: i,
        name: specs[i].name,
        deviceId: specs[i].deviceId,
        baseAddr: PHYS_MAP.VIRTIO_BASE + BigInt(i) * PHYS_MAP.VIRTIO_STRIDE,
        deviceFeaturesSel: 0,
        driverFeatures: 0,
        driverFeaturesSel: 0,
        queueSel: 0,
        queueNum: 16,
        queueReady: 0,
        queueDesc: 0n,
        queueDriver: 0n,
        queueDevice: 0n,
        interruptStatus: 0,
        status: 0,
        configBytes: cfg,
        storage: new Uint8Array(65536),
        txLog: [],
        rxQueue: [],
        notifiedCount: 0,
      });
    }
  }

  static xinsKey(customGroup: number, funct7: number, funct3: number): number {
    return ((customGroup & 3) << 10) | ((funct7 & 0x7f) << 3) | (funct3 & 7);
  }

  registerXins64(def: Xins64Def): void {
    this.xinsTable.set(Aisc64Machine.xinsKey(def.customGroup, def.funct7, def.funct3), def);
  }

  private registerBuiltinXins64(): void {
    // 0: CRC8_64 (custom-0, funct3=0, funct7=0)
    this.registerXins64({
      name: "CRC8_64",
      customGroup: 0,
      funct3: 0,
      funct7: 0,
      cycles: 1,
      nanoJoules: 2,
      doc: "Reflected CRC-8/MAXIM (poly 0x8C): fold byte rs2 into running CRC rs1.",
      execute: (_m, rs1Val, rs2Val) => {
        return BigInt(crc8Update(Number(rs1Val & 0xffn), Number(rs2Val & 0xffn)));
      },
    });

    // 1: SENS_64 (custom-0, funct3=1, funct7=0)
    this.registerXins64({
      name: "SENS_64",
      customGroup: 0,
      funct3: 1,
      funct7: 0,
      cycles: 2,
      nanoJoules: 3,
      doc: "Deterministic per-die LCG synthetic sensor sample.",
      execute: (m, _rs1Val, rs2Val) => {
        m.lcgState = (Math.imul(m.lcgState, 1664525) + 1013904223) >>> 0;
        const raw = m.lcgState >>> 16;
        const span = Number(rs2Val & 0xffffn) === 0 ? 1024 : Number(rs2Val & 0xffffn);
        return BigInt(raw % span);
      },
    });

    // 2: PACK_64 (custom-0, funct3=2, funct7=0)
    this.registerXins64({
      name: "PACK_64",
      customGroup: 0,
      funct3: 2,
      funct7: 0,
      cycles: 1,
      nanoJoules: 1,
      doc: "Pack two 32-bit halves into one 64-bit register: (rs1 << 32) | (rs2 & 0xFFFFFFFF).",
      execute: (_m, rs1Val, rs2Val) => {
        return u64(((rs1Val & MASK32) << 32n) | (rs2Val & MASK32));
      },
    });

    // 3: TENSOR_DOT64 (custom-0, funct3=3, funct7=0)
    this.registerXins64({
      name: "TENSOR_DOT64",
      customGroup: 0,
      funct3: 3,
      funct7: 0,
      cycles: 2,
      nanoJoules: 4,
      doc: "MANAS-64 8-lane signed INT8 dot product across two 64-bit packed operands.",
      execute: (_m, rs1Val, rs2Val) => {
        let sum = 0n;
        for (let lane = 0; lane < 8; lane++) {
          const shift = BigInt(lane * 8);
          const b1 = Number((rs1Val >> shift) & 0xffn);
          const b2 = Number((rs2Val >> shift) & 0xffn);
          const s1 = b1 >= 128 ? b1 - 256 : b1;
          const s2 = b2 >= 128 ? b2 - 256 : b2;
          sum += BigInt(s1 * s2);
        }
        return u64(sum);
      },
    });

    // 4: CRYPTO_MIX64 (custom-0, funct3=4, funct7=0)
    this.registerXins64({
      name: "CRYPTO_MIX64",
      customGroup: 0,
      funct3: 4,
      funct7: 0,
      cycles: 1,
      nanoJoules: 2,
      doc: "64-bit SipHash/ARX cryptographic mixing round.",
      execute: (_m, rs1Val, rs2Val) => {
        let v = u64(rs1Val + rs2Val + 0x9e3779b97f4a7c15n);
        v = u64((v ^ (v >> 30n)) * 0xbf58476d1ce4e5b9n);
        v = u64((v ^ (v >> 27n)) * 0x94d049bb133111ebn);
        return u64(v ^ (v >> 31n));
      },
    });
  }

  /* ======================================================================== *
   *  Physical Memory & MMIO Bus (CLINT, PLIC, UART0, VirtIO MMIO v2, DRAM)
   * ======================================================================== */

  private getPage(paddr: bigint, allocate: boolean): Uint8Array | null {
    const vpn = paddr >> 12n;
    let page = this.pages.get(vpn);
    if (!page && allocate) {
      page = new Uint8Array(4096);
      this.pages.set(vpn, page);
    }
    return page ?? null;
  }

  readPhys8(paddr: bigint): number {
    // UART0 MMIO: 0x10000000..0x100000FF
    if (paddr >= PHYS_MAP.UART0_BASE && paddr < PHYS_MAP.UART0_BASE + PHYS_MAP.UART0_SIZE) {
      const reg = Number(paddr - PHYS_MAP.UART0_BASE);
      if (reg === 0) {
        return this.uartRx.length > 0 ? this.uartRx.shift()! : 0;
      }
      if (reg === 1) return this.uartIer;
      if (reg === 2) return 0x01; // no interrupt pending
      if (reg === 3) return this.uartLcr;
      if (reg === 4) return this.uartMcr;
      if (reg === 5) return 0x60 | (this.uartRx.length > 0 ? 0x01 : 0x00); // LSR: THR empty | data ready
      if (reg === 7) return this.uartScr;
      return 0;
    }
    const page = this.getPage(paddr, false);
    if (!page) return 0;
    return page[Number(paddr & 0xfffn)];
  }

  writePhys8(paddr: bigint, val: number): void {
    const byte = val & 0xff;
    if (paddr >= PHYS_MAP.UART0_BASE && paddr < PHYS_MAP.UART0_BASE + PHYS_MAP.UART0_SIZE) {
      const reg = Number(paddr - PHYS_MAP.UART0_BASE);
      if (reg === 0) {
        if ((this.uartLcr & 0x80) === 0) {
          this.uartTx.push(byte);
        }
        return;
      }
      if (reg === 1) { this.uartIer = byte; return; }
      if (reg === 3) { this.uartLcr = byte; return; }
      if (reg === 4) { this.uartMcr = byte; return; }
      if (reg === 7) { this.uartScr = byte; return; }
      return;
    }
    // Also allow byte writes to VirtIO console fast data port (+0x100)
    if (
      paddr >= PHYS_MAP.VIRTIO_BASE &&
      paddr < PHYS_MAP.VIRTIO_BASE + BigInt(PHYS_MAP.VIRTIO_COUNT) * PHYS_MAP.VIRTIO_STRIDE
    ) {
      const slot = Number((paddr - PHYS_MAP.VIRTIO_BASE) / PHYS_MAP.VIRTIO_STRIDE);
      const off = Number((paddr - PHYS_MAP.VIRTIO_BASE) % PHYS_MAP.VIRTIO_STRIDE);
      const dev = this.virtioDevices[slot];
      if (dev && off >= 0x100 && off < 0x140) {
        if (dev.deviceId === 3 && off === 0x100) {
          dev.txLog.push(byte);
          this.uartTx.push(byte);
          return;
        }
        dev.configBytes[off - 0x100] = byte;
        return;
      }
    }
    const page = this.getPage(paddr, true)!;
    page[Number(paddr & 0xfffn)] = byte;
  }

  readPhys16(paddr: bigint): number {
    return this.readPhys8(paddr) | (this.readPhys8(paddr + 1n) << 8);
  }

  writePhys16(paddr: bigint, val: number): void {
    this.writePhys8(paddr, val & 0xff);
    this.writePhys8(paddr + 1n, (val >>> 8) & 0xff);
  }

  readPhys32(paddr: bigint): number {
    // CLINT MMIO
    if (paddr >= PHYS_MAP.CLINT_BASE && paddr < PHYS_MAP.CLINT_BASE + PHYS_MAP.CLINT_SIZE) {
      const off = paddr - PHYS_MAP.CLINT_BASE;
      if (off === 0x0000n) return this.msip & 1;
      if (off === 0x4000n) return Number(this.mtimecmp & MASK32) >>> 0;
      if (off === 0x4004n) return Number((this.mtimecmp >> 32n) & MASK32) >>> 0;
      if (off === 0xbff8n) return Number(this.mtime & MASK32) >>> 0;
      if (off === 0xbffcn) return Number((this.mtime >> 32n) & MASK32) >>> 0;
      return 0;
    }
    // PLIC MMIO
    if (paddr >= PHYS_MAP.PLIC_BASE && paddr < PHYS_MAP.PLIC_BASE + PHYS_MAP.PLIC_SIZE) {
      const off = Number(paddr - PHYS_MAP.PLIC_BASE);
      if (off >= 0 && off < 128) return this.plicPriority[off >>> 2];
      if (off === 0x1000) return this.plicPending;
      if (off === 0x2000) return this.plicEnableM;
      if (off === 0x2080) return this.plicEnableS;
      if (off === 0x200000) return this.plicThresholdM;
      if (off === 0x201000) return this.plicThresholdS;
      if (off === 0x200004 || off === 0x201004) {
        // Claim highest priority pending enabled IRQ
        const en = off === 0x200004 ? this.plicEnableM : this.plicEnableS;
        const active = this.plicPending & en;
        for (let irq = 1; irq < 32; irq++) {
          if (active & (1 << irq)) {
            this.plicPending &= ~(1 << irq);
            this.plicClaimed = irq;
            return irq;
          }
        }
        return 0;
      }
      return 0;
    }
    // VirtIO MMIO v2
    if (
      paddr >= PHYS_MAP.VIRTIO_BASE &&
      paddr < PHYS_MAP.VIRTIO_BASE + BigInt(PHYS_MAP.VIRTIO_COUNT) * PHYS_MAP.VIRTIO_STRIDE
    ) {
      const slot = Number((paddr - PHYS_MAP.VIRTIO_BASE) / PHYS_MAP.VIRTIO_STRIDE);
      const off = Number((paddr - PHYS_MAP.VIRTIO_BASE) % PHYS_MAP.VIRTIO_STRIDE);
      return this.readVirtio32(slot, off) >>> 0;
    }
    return (
      (this.readPhys8(paddr) |
        (this.readPhys8(paddr + 1n) << 8) |
        (this.readPhys8(paddr + 2n) << 16) |
        (this.readPhys8(paddr + 3n) << 24)) >>>
      0
    );
  }

  writePhys32(paddr: bigint, val: number): void {
    const uval = val >>> 0;
    // CLINT MMIO
    if (paddr >= PHYS_MAP.CLINT_BASE && paddr < PHYS_MAP.CLINT_BASE + PHYS_MAP.CLINT_SIZE) {
      const off = paddr - PHYS_MAP.CLINT_BASE;
      if (off === 0x0000n) {
        this.msip = uval & 1;
        this.updateTimerAndIpiPending();
        return;
      }
      if (off === 0x4000n) {
        this.mtimecmp = (this.mtimecmp & 0xffffffff00000000n) | BigInt(uval);
        this.updateTimerAndIpiPending();
        return;
      }
      if (off === 0x4004n) {
        this.mtimecmp = (this.mtimecmp & MASK32) | (BigInt(uval) << 32n);
        this.updateTimerAndIpiPending();
        return;
      }
      if (off === 0xbff8n) {
        this.mtime = (this.mtime & 0xffffffff00000000n) | BigInt(uval);
        return;
      }
      if (off === 0xbffcn) {
        this.mtime = (this.mtime & MASK32) | (BigInt(uval) << 32n);
        return;
      }
      return;
    }
    // PLIC MMIO
    if (paddr >= PHYS_MAP.PLIC_BASE && paddr < PHYS_MAP.PLIC_BASE + PHYS_MAP.PLIC_SIZE) {
      const off = Number(paddr - PHYS_MAP.PLIC_BASE);
      if (off >= 0 && off < 128) { this.plicPriority[off >>> 2] = uval; return; }
      if (off === 0x2000) { this.plicEnableM = uval; return; }
      if (off === 0x2080) { this.plicEnableS = uval; return; }
      if (off === 0x200000) { this.plicThresholdM = uval; return; }
      if (off === 0x201000) { this.plicThresholdS = uval; return; }
      if (off === 0x200004 || off === 0x201004) {
        this.plicClaimed = 0;
        return;
      }
      return;
    }
    // VirtIO MMIO v2
    if (
      paddr >= PHYS_MAP.VIRTIO_BASE &&
      paddr < PHYS_MAP.VIRTIO_BASE + BigInt(PHYS_MAP.VIRTIO_COUNT) * PHYS_MAP.VIRTIO_STRIDE
    ) {
      const slot = Number((paddr - PHYS_MAP.VIRTIO_BASE) / PHYS_MAP.VIRTIO_STRIDE);
      const off = Number((paddr - PHYS_MAP.VIRTIO_BASE) % PHYS_MAP.VIRTIO_STRIDE);
      this.writeVirtio32(slot, off, uval);
      return;
    }
    this.writePhys8(paddr, uval & 0xff);
    this.writePhys8(paddr + 1n, (uval >>> 8) & 0xff);
    this.writePhys8(paddr + 2n, (uval >>> 16) & 0xff);
    this.writePhys8(paddr + 3n, (uval >>> 24) & 0xff);
  }

  readPhys64(paddr: bigint): bigint {
    if (paddr >= PHYS_MAP.CLINT_BASE && paddr < PHYS_MAP.CLINT_BASE + PHYS_MAP.CLINT_SIZE) {
      const off = paddr - PHYS_MAP.CLINT_BASE;
      if (off === 0x4000n) return this.mtimecmp;
      if (off === 0xbff8n) return this.mtime;
    }
    const lo = BigInt(this.readPhys32(paddr));
    const hi = BigInt(this.readPhys32(paddr + 4n));
    return (hi << 32n) | lo;
  }

  writePhys64(paddr: bigint, val: bigint): void {
    const u = u64(val);
    if (paddr >= PHYS_MAP.CLINT_BASE && paddr < PHYS_MAP.CLINT_BASE + PHYS_MAP.CLINT_SIZE) {
      const off = paddr - PHYS_MAP.CLINT_BASE;
      if (off === 0x4000n) {
        this.mtimecmp = u;
        this.updateTimerAndIpiPending();
        return;
      }
      if (off === 0xbff8n) {
        this.mtime = u;
        this.updateTimerAndIpiPending();
        return;
      }
    }
    this.writePhys32(paddr, Number(u & MASK32));
    this.writePhys32(paddr + 4n, Number((u >> 32n) & MASK32));
  }

  private readVirtio32(slot: number, off: number): number {
    const dev = this.virtioDevices[slot];
    if (!dev) return 0;
    switch (off) {
      case 0x000: return 0x74726976; // MagicValue "virt"
      case 0x004: return 2;          // Version 2 (non-legacy VirtIO MMIO)
      case 0x008: return dev.deviceId;
      case 0x00c: return 0x47534943; // VendorID "GSIC"
      case 0x010: return dev.deviceFeaturesSel === 1 ? 1 : 0x1; // VIRTIO_F_VERSION_1
      case 0x034: return 256;        // QueueNumMax
      case 0x044: return dev.queueReady;
      case 0x060: return dev.interruptStatus;
      case 0x070: return dev.status;
      case 0x0fc: return 1;          // ConfigGeneration
      default:
        if (off >= 0x100 && off + 4 <= 0x140) {
          const idx = off - 0x100;
          return (
            dev.configBytes[idx] |
            (dev.configBytes[idx + 1] << 8) |
            (dev.configBytes[idx + 2] << 16) |
            (dev.configBytes[idx + 3] << 24)
          );
        }
        return 0;
    }
  }

  private writeVirtio32(slot: number, off: number, val: number): void {
    const dev = this.virtioDevices[slot];
    if (!dev) return;
    switch (off) {
      case 0x014: dev.deviceFeaturesSel = val; break;
      case 0x020: dev.driverFeatures = val; break;
      case 0x024: dev.driverFeaturesSel = val; break;
      case 0x030: dev.queueSel = val; break;
      case 0x038: dev.queueNum = val; break;
      case 0x044: dev.queueReady = val & 1; break;
      case 0x050: {
        // QueueNotify — process Virtqueue descriptor chain if configured
        dev.notifiedCount++;
        this.processVirtioQueue(dev);
        break;
      }
      case 0x064: dev.interruptStatus &= ~val; break;
      case 0x070: {
        if (val === 0) {
          dev.status = 0;
          dev.queueReady = 0;
          dev.interruptStatus = 0;
        } else {
          dev.status = val;
        }
        break;
      }
      case 0x080: dev.queueDesc = (dev.queueDesc & 0xffffffff00000000n) | BigInt(val >>> 0); break;
      case 0x084: dev.queueDesc = (dev.queueDesc & MASK32) | (BigInt(val >>> 0) << 32n); break;
      case 0x090: dev.queueDriver = (dev.queueDriver & 0xffffffff00000000n) | BigInt(val >>> 0); break;
      case 0x094: dev.queueDriver = (dev.queueDriver & MASK32) | (BigInt(val >>> 0) << 32n); break;
      case 0x0a0: dev.queueDevice = (dev.queueDevice & 0xffffffff00000000n) | BigInt(val >>> 0); break;
      case 0x0a4: dev.queueDevice = (dev.queueDevice & MASK32) | (BigInt(val >>> 0) << 32n); break;
      default:
        if (off === 0x100 && dev.deviceId === 3) {
          // Direct MMIO console character write
          const ch = val & 0xff;
          dev.txLog.push(ch);
          this.uartTx.push(ch);
        } else if (off >= 0x100 && off + 4 <= 0x140) {
          const idx = off - 0x100;
          dev.configBytes[idx] = val & 0xff;
          dev.configBytes[idx + 1] = (val >>> 8) & 0xff;
          dev.configBytes[idx + 2] = (val >>> 16) & 0xff;
          dev.configBytes[idx + 3] = (val >>> 24) & 0xff;
        }
        break;
    }
  }

  private processVirtioQueue(dev: VirtioDeviceState): void {
    if (dev.queueDesc === 0n) return;
    // Virtqueue descriptor 0: [addr: u64, len: u32, flags: u16, next: u16]
    const bufAddr = this.readPhys64(dev.queueDesc);
    const bufLen = this.readPhys32(dev.queueDesc + 8n);
    if (bufAddr === 0n || bufLen === 0 || bufLen > 65536) return;

    if (dev.deviceId === 3) {
      // virtio-console TX queue
      for (let i = 0; i < bufLen; i++) {
        const b = this.readPhys8(bufAddr + BigInt(i));
        dev.txLog.push(b);
        this.uartTx.push(b);
      }
    } else if (dev.deviceId === 2) {
      // virtio-blk copy into storage
      const len = Math.min(bufLen, dev.storage.length);
      for (let i = 0; i < len; i++) {
        dev.storage[i] = this.readPhys8(bufAddr + BigInt(i));
      }
    }
    dev.interruptStatus |= 1;
    this.raisePlicIrq(1 + dev.slot);
  }

  raisePlicIrq(irq: number): void {
    if (irq <= 0 || irq >= 32) return;
    this.plicPending |= 1 << irq;
    let mip = this.csrs.get(CSR_ADDR.MIP) ?? 0n;
    if (this.plicPending & this.plicEnableS) mip |= MIP_SEIP;
    if (this.plicPending & this.plicEnableM) mip |= MIP_MEIP;
    this.csrs.set(CSR_ADDR.MIP, mip);
  }

  /* ======================================================================== *
   *  Sv39 / Sv48 Virtual Memory MMU + TLB + PMP
   * ======================================================================== */

  flushTlb(): void {
    this.tlb.clear();
  }

  checkPmp(paddr: bigint, access: "fetch" | "load" | "store"): boolean {
    if (this.priv === PrivMode.M) return true;
    // Check PMP entry 0 (configured via pmpcfg0[7:0] and pmpaddr[0])
    const cfg0 = Number(this.pmpcfg0 & 0xffn);
    const aMode = (cfg0 >>> 3) & 3;
    if (aMode === 0) return true; // OFF -> default allow when no restrictive PMP active
    const r = (cfg0 & 1) !== 0;
    const w = (cfg0 & 2) !== 0;
    const x = (cfg0 & 4) !== 0;
    let match = false;
    if (aMode === 1) {
      // TOR (Top of Range): 0 .. (pmpaddr[0] << 2)
      const top = this.pmpaddr[0] << 2n;
      match = paddr < top;
    } else {
      // NA4 / NAPOT
      match = true;
    }
    if (!match) return false;
    if (access === "fetch") return x;
    if (access === "load") return r;
    return w;
  }

  /**
   * Translate a 64-bit virtual address through Sv39 (MODE=8) or Sv48 (MODE=9)
   * page tables when effective privilege is S or U. Returns physical address
   * or null (after raising a precise Page Fault or Access Fault trap).
   */
  translate(vaddr: bigint, access: "fetch" | "load" | "store"): bigint | null {
    const satp = this.csrs.get(CSR_ADDR.SATP) ?? 0n;
    const mode = Number((satp >> 60n) & 0xfn);
    const mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;

    // Effective privilege (MPRV not needed unless set; in M-mode fetch is always physical)
    const effPriv = this.priv;
    if (effPriv === PrivMode.M || mode === 0) {
      if (!this.checkPmp(vaddr, access)) {
        this.raisePageOrAccessFault(vaddr, access, false);
        return null;
      }
      return vaddr;
    }

    if (mode !== 8 && mode !== 9) {
      return vaddr;
    }

    const levels = mode === 8 ? 3 : 4;
    const vaBits = mode === 8 ? 39 : 48;
    // Verify canonical sign extension of upper bits
    const signBit = (vaddr >> BigInt(vaBits - 1)) & 1n;
    const upperMask = MASK64 << BigInt(vaBits);
    const expectedUpper = signBit === 1n ? (upperMask & MASK64) : 0n;
    if ((vaddr & upperMask) !== expectedUpper) {
      this.raisePageOrAccessFault(vaddr, access, true);
      return null;
    }

    const vpnKey = vaddr >> 12n;
    const cached = this.tlb.get(vpnKey);
    if (cached) {
      this.tlbHits++;
      if (!this.checkPtePermissions(cached.pte, effPriv, access, mstatus)) {
        this.raisePageOrAccessFault(vaddr, access, true);
        return null;
      }
      const paddr = ((cached.ppn << 12n) & ~cached.pageMask) | (vaddr & cached.pageMask);
      return paddr;
    }

    this.tlbMisses++;
    this.pageTableWalks++;

    let tablePaddr = (satp & 0xfffffffffffn) << 12n;
    for (let level = levels - 1; level >= 0; level--) {
      const shift = BigInt(12 + level * 9);
      const vpnSlice = (vaddr >> shift) & 0x1ffn;
      const pteAddr = tablePaddr + vpnSlice * 8n;
      const pte = this.readPhys64(pteAddr);

      if ((pte & PTE_V) === 0n || ((pte & PTE_R) === 0n && (pte & PTE_W) !== 0n)) {
        this.raisePageOrAccessFault(vaddr, access, true);
        return null;
      }

      if ((pte & PTE_R) !== 0n || (pte & PTE_X) !== 0n) {
        // Leaf PTE found at this level
        if (!this.checkPtePermissions(pte, effPriv, access, mstatus)) {
          this.raisePageOrAccessFault(vaddr, access, true);
          return null;
        }
        const pageMask = (1n << shift) - 1n;
        const ptePpn = (pte >> 10n) & 0xfffffffffffn;
        // Superpage alignment check
        if (level > 0) {
          const lowPpnMask = (1n << BigInt(level * 9)) - 1n;
          if ((ptePpn & lowPpnMask) !== 0n) {
            this.raisePageOrAccessFault(vaddr, access, true);
            return null;
          }
        }
        // Hardware A/D bit update
        let updatedPte = pte | PTE_A;
        if (access === "store") updatedPte |= PTE_D;
        if (updatedPte !== pte) {
          this.writePhys64(pteAddr, updatedPte);
        }

        this.tlb.set(vpnKey, { vpn: vpnKey, ppn: ptePpn, pte: updatedPte, pageMask });
        const paddr = ((ptePpn << 12n) & ~pageMask) | (vaddr & pageMask);
        if (!this.checkPmp(paddr, access)) {
          this.raisePageOrAccessFault(vaddr, access, false);
          return null;
        }
        return paddr;
      }

      // Non-leaf pointer to next level
      if (level === 0) {
        this.raisePageOrAccessFault(vaddr, access, true);
        return null;
      }
      const nextPpn = (pte >> 10n) & 0xfffffffffffn;
      tablePaddr = nextPpn << 12n;
    }

    this.raisePageOrAccessFault(vaddr, access, true);
    return null;
  }

  private checkPtePermissions(
    pte: bigint,
    effPriv: PrivMode,
    access: "fetch" | "load" | "store",
    mstatus: bigint,
  ): boolean {
    const isU = (pte & PTE_U) !== 0n;
    if (effPriv === PrivMode.U && !isU) return false;
    if (effPriv === PrivMode.S && isU) {
      if (access === "fetch") return false;
      if ((mstatus & MSTATUS_SUM) === 0n) return false;
    }
    const r = (pte & PTE_R) !== 0n || ((mstatus & MSTATUS_MXR) !== 0n && (pte & PTE_X) !== 0n);
    const w = (pte & PTE_W) !== 0n;
    const x = (pte & PTE_X) !== 0n;
    if (access === "fetch") return x;
    if (access === "load") return r;
    return w;
  }

  private raisePageOrAccessFault(vaddr: bigint, access: "fetch" | "load" | "store", isPageFault: boolean): void {
    const cause = isPageFault
      ? (access === "fetch" ? 12n : access === "load" ? 13n : 15n)
      : (access === "fetch" ? 1n : access === "load" ? 5n : 7n);
    this.takeTrap(cause, vaddr, false);
  }

  /* ======================================================================== *
   *  Privilege Rings, CSR Access, Traps & Interrupts
   * ======================================================================== */

  readCsr(addr: number): bigint {
    const sstatusMask = MSTATUS_SIE | MSTATUS_SPIE | MSTATUS_SPP | MSTATUS_SUM | MSTATUS_MXR | 0x300000000n;
    switch (addr) {
      case CSR_ADDR.SSTATUS:
        return (this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n) & sstatusMask;
      case CSR_ADDR.SIE:
        return (this.csrs.get(CSR_ADDR.MIE) ?? 0n) & (this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n);
      case CSR_ADDR.SIP:
        return (this.csrs.get(CSR_ADDR.MIP) ?? 0n) & (this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n);
      case CSR_ADDR.FFLAGS:
        return BigInt(this.fcsr & 0x1f);
      case CSR_ADDR.FRM:
        return BigInt((this.fcsr >>> 5) & 7);
      case CSR_ADDR.FCSR:
        return BigInt(this.fcsr & 0xff);
      case CSR_ADDR.VL:
        return this.vl;
      case CSR_ADDR.VTYPE:
        return this.vtype;
      case CSR_ADDR.VLENB:
        return 16n; // 128-bit vector register width = 16 bytes
      case CSR_ADDR.MCYCLE:
      case CSR_ADDR.CYCLE:
        return BigInt(this.cycle);
      case CSR_ADDR.TIME:
        return this.mtime;
      case CSR_ADDR.MINSTRET:
      case CSR_ADDR.INSTRET:
        return BigInt(this.instrRetired);
      case CSR_ADDR.EREG:
        return BigInt(Math.round(this.ereg));
      case CSR_ADDR.PMPCFG0:
        return this.pmpcfg0;
      default:
        if (addr >= CSR_ADDR.PMPADDR0 && addr < CSR_ADDR.PMPADDR0 + 16) {
          return this.pmpaddr[addr - CSR_ADDR.PMPADDR0];
        }
        return this.csrs.get(addr) ?? 0n;
    }
  }

  writeCsr(addr: number, val: bigint): void {
    const u = u64(val);
    const sstatusMask = MSTATUS_SIE | MSTATUS_SPIE | MSTATUS_SPP | MSTATUS_SUM | MSTATUS_MXR;
    switch (addr) {
      case CSR_ADDR.SSTATUS: {
        const mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;
        this.csrs.set(CSR_ADDR.MSTATUS, (mstatus & ~sstatusMask) | (u & sstatusMask));
        break;
      }
      case CSR_ADDR.SIE: {
        const mideleg = this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n;
        const mie = this.csrs.get(CSR_ADDR.MIE) ?? 0n;
        this.csrs.set(CSR_ADDR.MIE, (mie & ~mideleg) | (u & mideleg));
        break;
      }
      case CSR_ADDR.SIP: {
        const mideleg = this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n;
        const mip = this.csrs.get(CSR_ADDR.MIP) ?? 0n;
        this.csrs.set(CSR_ADDR.MIP, (mip & ~mideleg) | (u & mideleg));
        break;
      }
      case CSR_ADDR.SATP:
        this.csrs.set(CSR_ADDR.SATP, u);
        this.flushTlb();
        break;
      case CSR_ADDR.FFLAGS:
        this.fcsr = (this.fcsr & ~0x1f) | Number(u & 0x1fn);
        break;
      case CSR_ADDR.FRM:
        this.fcsr = (this.fcsr & ~0xe0) | (Number(u & 7n) << 5);
        break;
      case CSR_ADDR.FCSR:
        this.fcsr = Number(u & 0xffn);
        break;
      case CSR_ADDR.PMPCFG0:
        this.pmpcfg0 = u;
        break;
      default:
        if (addr >= CSR_ADDR.PMPADDR0 && addr < CSR_ADDR.PMPADDR0 + 16) {
          this.pmpaddr[addr - CSR_ADDR.PMPADDR0] = u;
        } else {
          this.csrs.set(addr, u);
        }
        break;
    }
  }

  takeTrap(causeCode: bigint, tval: bigint, isInterrupt: boolean): void {
    this.trapsTaken++;
    if (isInterrupt && (causeCode === 5n || causeCode === 7n)) {
      this.timerInterruptsHandled++;
    }
    const cause = isInterrupt ? ((1n << 63n) | causeCode) : causeCode;
    const delegCsr = isInterrupt
      ? (this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n)
      : (this.csrs.get(CSR_ADDR.MEDELEG) ?? 0n);

    const delegatedToS =
      this.priv !== PrivMode.M && ((delegCsr >> (causeCode & 63n)) & 1n) === 1n;

    let mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;

    if (delegatedToS) {
      this.csrs.set(CSR_ADDR.SEPC, this.pc);
      this.csrs.set(CSR_ADDR.SCAUSE, cause);
      this.csrs.set(CSR_ADDR.STVAL, u64(tval));
      const sie = (mstatus & MSTATUS_SIE) !== 0n;
      mstatus = (mstatus & ~(MSTATUS_SPIE | MSTATUS_SIE | MSTATUS_SPP)) |
        (sie ? MSTATUS_SPIE : 0n) |
        (this.priv === PrivMode.S ? MSTATUS_SPP : 0n);
      this.csrs.set(CSR_ADDR.MSTATUS, mstatus);
      this.priv = PrivMode.S;
      const stvec = this.csrs.get(CSR_ADDR.STVEC) ?? 0n;
      const base = stvec & ~3n;
      const vectored = (stvec & 3n) === 1n && isInterrupt;
      this.pc = vectored ? (base + 4n * causeCode) : base;
    } else {
      this.csrs.set(CSR_ADDR.MEPC, this.pc);
      this.csrs.set(CSR_ADDR.MCAUSE, cause);
      this.csrs.set(CSR_ADDR.MTVAL, u64(tval));
      const mie = (mstatus & MSTATUS_MIE) !== 0n;
      mstatus = (mstatus & ~(MSTATUS_MPIE | MSTATUS_MIE | MSTATUS_MPP_MASK)) |
        (mie ? MSTATUS_MPIE : 0n) |
        (BigInt(this.priv) << 11n);
      this.csrs.set(CSR_ADDR.MSTATUS, mstatus);
      this.priv = PrivMode.M;
      const mtvec = this.csrs.get(CSR_ADDR.MTVEC) ?? 0n;
      const base = mtvec & ~3n;
      const vectored = (mtvec & 3n) === 1n && isInterrupt;
      this.pc = vectored ? (base + 4n * causeCode) : base;
    }
    if (this.state === "wfi") this.state = "running";
  }

  private updateTimerAndIpiPending(): void {
    let mip = this.csrs.get(CSR_ADDR.MIP) ?? 0n;
    if (this.mtime >= this.mtimecmp) {
      mip |= MIP_MTIP;
      if (this.timerEnableAuto) mip |= MIP_STIP;
    } else {
      mip &= ~MIP_MTIP;
      if (this.timerEnableAuto) mip &= ~MIP_STIP;
    }
    if (this.msip & 1) mip |= MIP_MSIP;
    else mip &= ~MIP_MSIP;
    this.csrs.set(CSR_ADDR.MIP, mip);
  }

  private checkPendingInterrupts(): boolean {
    this.mtime = BigInt(this.cycle);
    this.updateTimerAndIpiPending();

    const mip = this.csrs.get(CSR_ADDR.MIP) ?? 0n;
    const mie = this.csrs.get(CSR_ADDR.MIE) ?? 0n;
    const pending = mip & mie;
    if (pending === 0n) return false;

    const mideleg = this.csrs.get(CSR_ADDR.MIDELEG) ?? 0n;
    const mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;

    // Machine-mode non-delegated interrupts
    const mPending = pending & ~mideleg;
    const mEnabled = this.priv < PrivMode.M || (this.priv === PrivMode.M && (mstatus & MSTATUS_MIE) !== 0n);
    if (mPending !== 0n && mEnabled) {
      if (mPending & MIP_MEIP) { this.takeTrap(11n, 0n, true); return true; }
      if (mPending & MIP_MSIP) { this.takeTrap(3n, 0n, true); return true; }
      if (mPending & MIP_MTIP) { this.takeTrap(7n, 0n, true); return true; }
    }

    // Supervisor-mode delegated interrupts
    const sPending = pending & mideleg;
    const sEnabled = this.priv < PrivMode.S || (this.priv === PrivMode.S && (mstatus & MSTATUS_SIE) !== 0n);
    if (sPending !== 0n && sEnabled) {
      if (sPending & MIP_SEIP) { this.takeTrap(9n, 0n, true); return true; }
      if (sPending & MIP_SSIP) { this.takeTrap(1n, 0n, true); return true; }
      if (sPending & MIP_STIP) { this.takeTrap(5n, 0n, true); return true; }
    }
    return false;
  }

  /* ======================================================================== *
   *  Execution Engine: RV64I + M + A + F + D + C + V + Custom-0..3 (XINS)
   * ======================================================================== */

  setReg(rd: number, val: bigint): void {
    if (rd > 0 && rd < 32) {
      this.regs[rd] = u64(val);
    }
  }

  getReg(rs: number): bigint {
    return rs === 0 ? 0n : this.regs[rs & 31];
  }

  getSReg(rs: number): bigint {
    return i64(this.getReg(rs));
  }

  loadBytes(paddr: bigint, bytes: Uint8Array): void {
    for (let i = 0; i < bytes.length; i++) {
      this.writePhys8(paddr + BigInt(i), bytes[i]);
    }
  }

  loadWords32(paddr: bigint, words: number[]): void {
    for (let i = 0; i < words.length; i++) {
      this.writePhys32(paddr + BigInt(i * 4), words[i]);
    }
  }

  feedUartRx(text: string): void {
    for (let i = 0; i < text.length; i++) {
      this.uartRx.push(text.charCodeAt(i) & 0xff);
    }
  }

  drainUartTxText(): string {
    const s = String.fromCharCode(...this.uartTx);
    return s;
  }

  step(): boolean {
    if (this.state === "halted" || this.state === "fault") return false;
    if (this.checkPendingInterrupts()) {
      this.cycle += 1;
      this.ereg += 1;
      return true;
    }
    if (this.state === "wfi") {
      this.cycle += 1;
      this.ereg += 0.1;
      return true;
    }

    const fetchPaddr = this.translate(this.pc, "fetch");
    if (fetchPaddr === null) {
      this.cycle += 1;
      this.ereg += 1;
      return true;
    }

    const low16 = this.readPhys16(fetchPaddr);
    this.regs[0] = 0n;

    // Check if 16-bit compressed RV64C instruction ((low16 & 3) !== 3)
    if ((low16 & 3) !== 3) {
      const ok = this.execCompressed(low16);
      this.regs[0] = 0n;
      return ok;
    }

    const high16 = this.readPhys16(fetchPaddr + 2n);
    const word = ((high16 << 16) | low16) >>> 0;
    const ok = this.exec32(word);
    this.regs[0] = 0n;
    return ok;
  }

  run(maxSteps = 200_000): number {
    let steps = 0;
    while (steps < maxSteps && (this.state === "running" || this.state === "wfi")) {
      if (!this.step()) break;
      steps++;
      if (this.state === "wfi" && (this.csrs.get(CSR_ADDR.MIE) ?? 0n) === 0n) {
        break;
      }
    }
    return steps;
  }

  private advance(nextPc: bigint, cycles = 1, nJ = 1): boolean {
    this.pc = u64(nextPc);
    this.cycle += cycles;
    this.ereg += nJ;
    this.instrRetired++;
    return true;
  }

  private execCompressed(c: number): boolean {
    const op = c & 3;
    const funct3 = (c >>> 13) & 7;
    const nextPc = this.pc + 2n;

    if (c === 0) {
      this.takeTrap(2n, BigInt(c), false);
      return true;
    }

    if (op === 0) {
      // Quadrant 0
      const rdPrime = 8 + ((c >>> 2) & 7);
      const rs1Prime = 8 + ((c >>> 7) & 7);
      if (funct3 === 0) {
        // C.ADDI4SPN
        const nzuimm =
          (((c >>> 6) & 1) << 2) |
          (((c >>> 5) & 1) << 3) |
          (((c >>> 11) & 3) << 4) |
          (((c >>> 7) & 0xf) << 6);
        this.setReg(rdPrime, this.getReg(2) + BigInt(nzuimm));
        return this.advance(nextPc);
      }
      if (funct3 === 2) {
        // C.LW
        const uimm = (((c >>> 6) & 1) << 2) | (((c >>> 10) & 7) << 3) | (((c >>> 5) & 1) << 6);
        const pa = this.translate(this.getReg(rs1Prime) + BigInt(uimm), "load");
        if (pa === null) return true;
        this.setReg(rdPrime, sext32(this.readPhys32(pa)));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 3) {
        // C.LD
        const uimm = (((c >>> 10) & 7) << 3) | (((c >>> 5) & 3) << 6);
        const pa = this.translate(this.getReg(rs1Prime) + BigInt(uimm), "load");
        if (pa === null) return true;
        this.setReg(rdPrime, this.readPhys64(pa));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 6) {
        // C.SW
        const uimm = (((c >>> 6) & 1) << 2) | (((c >>> 10) & 7) << 3) | (((c >>> 5) & 1) << 6);
        const pa = this.translate(this.getReg(rs1Prime) + BigInt(uimm), "store");
        if (pa === null) return true;
        this.writePhys32(pa, Number(this.getReg(rdPrime) & MASK32));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 7) {
        // C.SD
        const uimm = (((c >>> 10) & 7) << 3) | (((c >>> 5) & 3) << 6);
        const pa = this.translate(this.getReg(rs1Prime) + BigInt(uimm), "store");
        if (pa === null) return true;
        this.writePhys64(pa, this.getReg(rdPrime));
        return this.advance(nextPc, 2, 2);
      }
    } else if (op === 1) {
      // Quadrant 1
      const rd = (c >>> 7) & 31;
      const imm6 = (((c >>> 12) & 1) << 5) | ((c >>> 2) & 0x1f);
      const simm6 = sext(BigInt(imm6), 6);
      if (funct3 === 0) {
        // C.NOP / C.ADDI
        this.setReg(rd, this.getReg(rd) + simm6);
        return this.advance(nextPc);
      }
      if (funct3 === 1) {
        // C.ADDIW
        this.setReg(rd, sext32((this.getReg(rd) + simm6) & MASK32));
        return this.advance(nextPc);
      }
      if (funct3 === 2) {
        // C.LI
        this.setReg(rd, simm6);
        return this.advance(nextPc);
      }
      if (funct3 === 3) {
        if (rd === 2) {
          // C.ADDI16SP
          const nzimm =
            (((c >>> 6) & 1) << 4) |
            (((c >>> 2) & 1) << 5) |
            (((c >>> 5) & 1) << 6) |
            (((c >>> 3) & 3) << 7) |
            (((c >>> 12) & 1) << 9);
          this.setReg(2, this.getReg(2) + sext(BigInt(nzimm), 10));
        } else {
          // C.LUI
          this.setReg(rd, sext(BigInt(imm6) << 12n, 18));
        }
        return this.advance(nextPc);
      }
      if (funct3 === 4) {
        const subop = (c >>> 10) & 3;
        const rdPrime = 8 + ((c >>> 7) & 7);
        const rs2Prime = 8 + ((c >>> 2) & 7);
        if (subop === 0) {
          // C.SRLI
          this.setReg(rdPrime, this.getReg(rdPrime) >> BigInt(imm6));
          return this.advance(nextPc);
        }
        if (subop === 1) {
          // C.SRAI
          this.setReg(rdPrime, u64(this.getSReg(rdPrime) >> BigInt(imm6)));
          return this.advance(nextPc);
        }
        if (subop === 2) {
          // C.ANDI
          this.setReg(rdPrime, this.getReg(rdPrime) & simm6);
          return this.advance(nextPc);
        }
        const funct2 = (c >>> 5) & 3;
        const bit12 = (c >>> 12) & 1;
        const a = this.getReg(rdPrime);
        const b = this.getReg(rs2Prime);
        if (bit12 === 0) {
          if (funct2 === 0) this.setReg(rdPrime, a - b); // C.SUB
          else if (funct2 === 1) this.setReg(rdPrime, a ^ b); // C.XOR
          else if (funct2 === 2) this.setReg(rdPrime, a | b); // C.OR
          else this.setReg(rdPrime, a & b); // C.AND
        } else {
          if (funct2 === 0) this.setReg(rdPrime, sext32((a - b) & MASK32)); // C.SUBW
          else if (funct2 === 1) this.setReg(rdPrime, sext32((a + b) & MASK32)); // C.ADDW
        }
        return this.advance(nextPc);
      }
      if (funct3 === 5) {
        // C.J
        const jimm =
          (((c >>> 3) & 7) << 1) |
          (((c >>> 11) & 1) << 4) |
          (((c >>> 2) & 1) << 5) |
          (((c >>> 7) & 1) << 6) |
          (((c >>> 6) & 1) << 7) |
          (((c >>> 9) & 3) << 8) |
          (((c >>> 8) & 1) << 10) |
          (((c >>> 12) & 1) << 11);
        return this.advance(this.pc + sext(BigInt(jimm), 12));
      }
      if (funct3 === 6 || funct3 === 7) {
        // C.BEQZ / C.BNEZ
        const rs1Prime = 8 + ((c >>> 7) & 7);
        const bimm =
          (((c >>> 3) & 3) << 1) |
          (((c >>> 10) & 3) << 3) |
          (((c >>> 2) & 1) << 5) |
          (((c >>> 5) & 3) << 6) |
          (((c >>> 12) & 1) << 8);
        const v = this.getReg(rs1Prime);
        const taken = funct3 === 6 ? v === 0n : v !== 0n;
        return this.advance(taken ? this.pc + sext(BigInt(bimm), 9) : nextPc);
      }
    } else if (op === 2) {
      // Quadrant 2
      const rd = (c >>> 7) & 31;
      const rs2 = (c >>> 2) & 31;
      const bit12 = (c >>> 12) & 1;
      if (funct3 === 0) {
        // C.SLLI
        const shamt = (bit12 << 5) | rs2;
        this.setReg(rd, this.getReg(rd) << BigInt(shamt));
        return this.advance(nextPc);
      }
      if (funct3 === 2) {
        // C.LWSP
        const uimm = (bit12 << 5) | (((c >>> 4) & 7) << 2) | (((c >>> 2) & 3) << 6);
        const pa = this.translate(this.getReg(2) + BigInt(uimm), "load");
        if (pa === null) return true;
        this.setReg(rd, sext32(this.readPhys32(pa)));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 3) {
        // C.LDSP
        const uimm = (bit12 << 5) | (((c >>> 5) & 3) << 3) | (((c >>> 2) & 7) << 6);
        const pa = this.translate(this.getReg(2) + BigInt(uimm), "load");
        if (pa === null) return true;
        this.setReg(rd, this.readPhys64(pa));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 4) {
        if (bit12 === 0) {
          if (rs2 === 0) {
            // C.JR
            return this.advance(this.getReg(rd) & ~1n);
          } else {
            // C.MV
            this.setReg(rd, this.getReg(rs2));
            return this.advance(nextPc);
          }
        } else {
          if (rd === 0 && rs2 === 0) {
            // C.EBREAK
            this.takeTrap(3n, this.pc, false);
            return true;
          } else if (rs2 === 0) {
            // C.JALR
            const target = this.getReg(rd) & ~1n;
            this.setReg(1, nextPc);
            return this.advance(target);
          } else {
            // C.ADD
            this.setReg(rd, this.getReg(rd) + this.getReg(rs2));
            return this.advance(nextPc);
          }
        }
      }
      if (funct3 === 6) {
        // C.SWSP
        const uimm = (((c >>> 9) & 0xf) << 2) | (((c >>> 7) & 3) << 6);
        const pa = this.translate(this.getReg(2) + BigInt(uimm), "store");
        if (pa === null) return true;
        this.writePhys32(pa, Number(this.getReg(rs2) & MASK32));
        return this.advance(nextPc, 2, 2);
      }
      if (funct3 === 7) {
        // C.SDSP
        const uimm = (((c >>> 10) & 7) << 3) | (((c >>> 7) & 7) << 6);
        const pa = this.translate(this.getReg(2) + BigInt(uimm), "store");
        if (pa === null) return true;
        this.writePhys64(pa, this.getReg(rs2));
        return this.advance(nextPc, 2, 2);
      }
    }

    this.takeTrap(2n, BigInt(c), false);
    return true;
  }

  private exec32(word: number): boolean {
    const opcode = word & 0x7f;
    const rd = (word >>> 7) & 0x1f;
    const funct3 = (word >>> 12) & 0x7;
    const rs1 = (word >>> 15) & 0x1f;
    const rs2 = (word >>> 20) & 0x1f;
    const funct7 = (word >>> 25) & 0x7f;
    const nextPc = this.pc + 4n;

    switch (opcode) {
      case 0x37: {
        // LUI
        const imm = sext32(word & 0xfffff000);
        this.setReg(rd, imm);
        return this.advance(nextPc);
      }
      case 0x17: {
        // AUIPC
        const imm = sext32(word & 0xfffff000);
        this.setReg(rd, this.pc + imm);
        return this.advance(nextPc);
      }
      case 0x6f: {
        // JAL
        const imm20 = (word >>> 31) & 1;
        const imm10_1 = (word >>> 21) & 0x3ff;
        const imm11 = (word >>> 20) & 1;
        const imm19_12 = (word >>> 12) & 0xff;
        const jimm = (imm20 << 20) | (imm19_12 << 12) | (imm11 << 11) | (imm10_1 << 1);
        const offset = sext(BigInt(jimm), 21);
        this.setReg(rd, nextPc);
        return this.advance(this.pc + offset);
      }
      case 0x67: {
        // JALR
        const imm = sext(BigInt(word >>> 20), 12);
        const target = (this.getReg(rs1) + imm) & ~1n;
        this.setReg(rd, nextPc);
        return this.advance(target);
      }
      case 0x63: {
        // B-type branches: BEQ, BNE, BLT, BGE, BLTU, BGEU
        const imm12 = (word >>> 31) & 1;
        const imm10_5 = (word >>> 25) & 0x3f;
        const imm4_1 = (word >>> 8) & 0xf;
        const imm11 = (word >>> 7) & 1;
        const bimm = (imm12 << 12) | (imm11 << 11) | (imm10_5 << 5) | (imm4_1 << 1);
        const offset = sext(BigInt(bimm), 13);
        const a = this.getReg(rs1);
        const b = this.getReg(rs2);
        const sa = i64(a);
        const sb = i64(b);
        let taken = false;
        switch (funct3) {
          case 0: taken = a === b; break;      // BEQ
          case 1: taken = a !== b; break;      // BNE
          case 4: taken = sa < sb; break;      // BLT
          case 5: taken = sa >= sb; break;     // BGE
          case 6: taken = a < b; break;        // BLTU
          case 7: taken = a >= b; break;       // BGEU
          default:
            this.takeTrap(2n, BigInt(word), false);
            return true;
        }
        return this.advance(taken ? this.pc + offset : nextPc);
      }
      case 0x03: {
        // Loads: LB, LH, LW, LD, LBU, LHU, LWU
        const imm = sext(BigInt(word >>> 20), 12);
        const vaddr = u64(this.getReg(rs1) + imm);
        const paddr = this.translate(vaddr, "load");
        if (paddr === null) return true;
        switch (funct3) {
          case 0: this.setReg(rd, sext(BigInt(this.readPhys8(paddr)), 8)); break;   // LB
          case 1: this.setReg(rd, sext(BigInt(this.readPhys16(paddr)), 16)); break; // LH
          case 2: this.setReg(rd, sext32(this.readPhys32(paddr))); break;           // LW
          case 3: this.setReg(rd, this.readPhys64(paddr)); break;                   // LD
          case 4: this.setReg(rd, BigInt(this.readPhys8(paddr))); break;            // LBU
          case 5: this.setReg(rd, BigInt(this.readPhys16(paddr))); break;           // LHU
          case 6: this.setReg(rd, BigInt(this.readPhys32(paddr) >>> 0)); break;     // LWU
          default:
            this.takeTrap(2n, BigInt(word), false);
            return true;
        }
        return this.advance(nextPc, 2, 2);
      }
      case 0x23: {
        // Stores: SB, SH, SW, SD
        const simm = ((word >>> 25) << 5) | ((word >>> 7) & 0x1f);
        const imm = sext(BigInt(simm), 12);
        const vaddr = u64(this.getReg(rs1) + imm);
        const paddr = this.translate(vaddr, "store");
        if (paddr === null) return true;
        const val = this.getReg(rs2);
        switch (funct3) {
          case 0: this.writePhys8(paddr, Number(val & 0xffn)); break;
          case 1: this.writePhys16(paddr, Number(val & 0xffffn)); break;
          case 2: this.writePhys32(paddr, Number(val & MASK32)); break;
          case 3: this.writePhys64(paddr, val); break;
          default:
            this.takeTrap(2n, BigInt(word), false);
            return true;
        }
        return this.advance(nextPc, 2, 2);
      }
      case 0x13: {
        // OP-IMM (64-bit immediate ALU)
        const imm12 = word >>> 20;
        const simm = sext(BigInt(imm12), 12);
        const shamt = BigInt(imm12 & 0x3f);
        const a = this.getReg(rs1);
        const sa = i64(a);
        switch (funct3) {
          case 0: this.setReg(rd, a + simm); break;                         // ADDI
          case 1: this.setReg(rd, a << shamt); break;                       // SLLI
          case 2: this.setReg(rd, sa < i64(simm) ? 1n : 0n); break;         // SLTI
          case 3: this.setReg(rd, a < u64(simm) ? 1n : 0n); break;          // SLTIU
          case 4: this.setReg(rd, a ^ simm); break;                         // XORI
          case 5:
            if ((imm12 & 0x400) !== 0) this.setReg(rd, u64(sa >> shamt));   // SRAI
            else this.setReg(rd, a >> shamt);                               // SRLI
            break;
          case 6: this.setReg(rd, a | simm); break;                         // ORI
          case 7: this.setReg(rd, a & simm); break;                         // ANDI
        }
        return this.advance(nextPc);
      }
      case 0x1b: {
        // OP-IMM-32 (ADDIW, SLLIW, SRLIW, SRAIW)
        const imm12 = word >>> 20;
        const simm = sext(BigInt(imm12), 12);
        const shamt = imm12 & 0x1f;
        const a32 = Number(this.getReg(rs1) & MASK32);
        switch (funct3) {
          case 0: this.setReg(rd, sext32(BigInt(a32) + simm)); break;       // ADDIW
          case 1: this.setReg(rd, sext32(a32 << shamt)); break;             // SLLIW
          case 5:
            if ((imm12 & 0x400) !== 0) this.setReg(rd, sext32(a32 >> shamt)); // SRAIW
            else this.setReg(rd, sext32(a32 >>> shamt));                      // SRLIW
            break;
          default:
            this.takeTrap(2n, BigInt(word), false);
            return true;
        }
        return this.advance(nextPc);
      }
      case 0x33: {
        // OP (64-bit R-type ALU + RV64M multiply/divide)
        const a = this.getReg(rs1);
        const b = this.getReg(rs2);
        const sa = i64(a);
        const sb = i64(b);
        if (funct7 === 0x01) {
          // RV64M
          switch (funct3) {
            case 0: this.setReg(rd, u64(sa * sb)); break; // MUL
            case 1: this.setReg(rd, u64((sa * sb) >> 64n)); break; // MULH
            case 2: this.setReg(rd, u64((sa * b) >> 64n)); break; // MULHSU
            case 3: this.setReg(rd, u64((a * b) >> 64n)); break; // MULHU
            case 4: // DIV
              if (sb === 0n) this.setReg(rd, MASK64);
              else if (sa === -0x8000000000000000n && sb === -1n) this.setReg(rd, a);
              else this.setReg(rd, u64(sa / sb));
              break;
            case 5: // DIVU
              this.setReg(rd, b === 0n ? MASK64 : a / b);
              break;
            case 6: // REM
              if (sb === 0n) this.setReg(rd, a);
              else if (sa === -0x8000000000000000n && sb === -1n) this.setReg(rd, 0n);
              else this.setReg(rd, u64(sa % sb));
              break;
            case 7: // REMU
              this.setReg(rd, b === 0n ? a : a % b);
              break;
          }
          return this.advance(nextPc, 3, 4);
        }
        const shamt = b & 0x3fn;
        switch (funct3) {
          case 0: this.setReg(rd, funct7 === 0x20 ? a - b : a + b); break;  // ADD / SUB
          case 1: this.setReg(rd, a << shamt); break;                       // SLL
          case 2: this.setReg(rd, sa < sb ? 1n : 0n); break;                // SLT
          case 3: this.setReg(rd, a < b ? 1n : 0n); break;                  // SLTU
          case 4: this.setReg(rd, a ^ b); break;                            // XOR
          case 5:
            this.setReg(rd, funct7 === 0x20 ? u64(sa >> shamt) : a >> shamt); // SRL / SRA
            break;
          case 6: this.setReg(rd, a | b); break;                            // OR
          case 7: this.setReg(rd, a & b); break;                            // AND
        }
        return this.advance(nextPc);
      }
      case 0x3b: {
        // OP-32 (ADDW, SUBW, SLLW, SRLW, SRAW, MULW, DIVW, DIVUW, REMW, REMUW)
        const a32 = (Number(this.getReg(rs1) & MASK32)) | 0;
        const b32 = (Number(this.getReg(rs2) & MASK32)) | 0;
        const ua = a32 >>> 0;
        const ub = b32 >>> 0;
        if (funct7 === 0x01) {
          switch (funct3) {
            case 0: this.setReg(rd, sext32(Math.imul(a32, b32))); break; // MULW
            case 4: // DIVW
              if (b32 === 0) this.setReg(rd, MASK64);
              else if (a32 === -2147483648 && b32 === -1) this.setReg(rd, sext32(a32));
              else this.setReg(rd, sext32((a32 / b32) | 0));
              break;
            case 5: // DIVUW
              this.setReg(rd, ub === 0 ? MASK64 : sext32(Math.floor(ua / ub)));
              break;
            case 6: // REMW
              if (b32 === 0) this.setReg(rd, sext32(a32));
              else if (a32 === -2147483648 && b32 === -1) this.setReg(rd, 0n);
              else this.setReg(rd, sext32((a32 % b32) | 0));
              break;
            case 7: // REMUW
              this.setReg(rd, ub === 0 ? sext32(ua) : sext32(ua % ub));
              break;
          }
          return this.advance(nextPc, 3, 4);
        }
        const sh = ub & 31;
        switch (funct3) {
          case 0: this.setReg(rd, sext32(funct7 === 0x20 ? (a32 - b32) : (a32 + b32))); break;
          case 1: this.setReg(rd, sext32(a32 << sh)); break;
          case 5: this.setReg(rd, sext32(funct7 === 0x20 ? (a32 >> sh) : (ua >>> sh))); break;
        }
        return this.advance(nextPc);
      }
      case 0x2f: {
        // RV64A Atomics (LR.W/D, SC.W/D, AMO*.W/D)
        return this.execAtomic(word, rd, funct3, rs1, rs2, funct7, nextPc);
      }
      case 0x07: // FLW / FLD
      case 0x27: // FSW / FSD
      case 0x43: // FMADD
      case 0x53: {
        // RV64F / RV64D / BF16 floating-point
        return this.execFloat(word, opcode, rd, funct3, rs1, rs2, funct7, nextPc);
      }
      case 0x57: {
        // RV64V Vector Extension
        return this.execVector(word, rd, funct3, rs1, rs2, funct7, nextPc);
      }
      case 0x0f: {
        // FENCE / FENCE.I
        return this.advance(nextPc);
      }
      case 0x73: {
        // SYSTEM (ECALL, EBREAK, MRET, SRET, WFI, SFENCE.VMA, CSR*)
        return this.execSystem(word, rd, funct3, rs1, rs2, funct7, nextPc);
      }
      case 0x0b: // custom-0 (GSIC XINS group 0)
      case 0x2b: // custom-1 (GSIC XINS group 1)
      case 0x5b: // custom-2 (GSIC XINS group 2)
      case 0x7b: {
        // custom-3 (GSIC XINS group 3)
        const group = (opcode === 0x0b ? 0 : opcode === 0x2b ? 1 : opcode === 0x5b ? 2 : 3) as 0 | 1 | 2 | 3;
        const key = Aisc64Machine.xinsKey(group, funct7, funct3);
        const ext = this.xinsTable.get(key);
        if (!ext) {
          this.takeTrap(2n, BigInt(word), false);
          return true;
        }
        const v1 = this.getReg(rs1);
        const v2 = this.getReg(rs2);
        const res = u64(ext.execute(this, v1, v2, rd, rs1, rs2));
        this.setReg(rd, res);
        this.xinsLog.push({ name: ext.name, rs1: v1, rs2: v2, rdVal: res, cycle: this.cycle });
        return this.advance(nextPc, ext.cycles, ext.nanoJoules);
      }
      default:
        this.takeTrap(2n, BigInt(word), false);
        return true;
    }
  }

  private execAtomic(
    word: number,
    rd: number,
    funct3: number,
    rs1: number,
    rs2: number,
    funct7: number,
    nextPc: bigint,
  ): boolean {
    const funct5 = funct7 >>> 2;
    const vaddr = this.getReg(rs1);
    const is64 = funct3 === 3; // .W = 2, .D = 3
    if (funct5 === 0x02) {
      // LR.W / LR.D
      const paddr = this.translate(vaddr, "load");
      if (paddr === null) return true;
      this.lrAddr = paddr;
      const val = is64 ? this.readPhys64(paddr) : sext32(this.readPhys32(paddr));
      this.setReg(rd, val);
      return this.advance(nextPc, 2, 2);
    }
    if (funct5 === 0x03) {
      // SC.W / SC.D
      const paddr = this.translate(vaddr, "store");
      if (paddr === null) return true;
      if (this.lrAddr === paddr) {
        if (is64) this.writePhys64(paddr, this.getReg(rs2));
        else this.writePhys32(paddr, Number(this.getReg(rs2) & MASK32));
        this.setReg(rd, 0n); // success = 0
      } else {
        this.setReg(rd, 1n); // failure = 1
      }
      this.lrAddr = null;
      return this.advance(nextPc, 2, 3);
    }

    // AMO operations require both load and store permission
    const paddr = this.translate(vaddr, "store");
    if (paddr === null) return true;
    const oldVal = is64 ? this.readPhys64(paddr) : sext32(this.readPhys32(paddr));
    const srcVal = is64 ? this.getReg(rs2) : sext32(this.getReg(rs2));
    const sOld = i64(oldVal);
    const sSrc = i64(srcVal);
    const uOld = is64 ? oldVal : (oldVal & MASK32);
    const uSrc = is64 ? srcVal : (srcVal & MASK32);
    let newVal = oldVal;
    switch (funct5) {
      case 0x01: newVal = srcVal; break;                           // AMOSWAP
      case 0x00: newVal = oldVal + srcVal; break;                  // AMOADD
      case 0x04: newVal = oldVal ^ srcVal; break;                  // AMOXOR
      case 0x0c: newVal = oldVal & srcVal; break;                  // AMOAND
      case 0x08: newVal = oldVal | srcVal; break;                  // AMOOR
      case 0x10: newVal = sOld < sSrc ? oldVal : srcVal; break;    // AMOMIN
      case 0x14: newVal = sOld > sSrc ? oldVal : srcVal; break;    // AMOMAX
      case 0x18: newVal = uOld < uSrc ? oldVal : srcVal; break;    // AMOMINU
      case 0x1c: newVal = uOld > uSrc ? oldVal : srcVal; break;    // AMOMAXU
      default:
        this.takeTrap(2n, BigInt(word), false);
        return true;
    }
    if (is64) this.writePhys64(paddr, newVal);
    else this.writePhys32(paddr, Number(newVal & MASK32));
    this.setReg(rd, oldVal);
    return this.advance(nextPc, 3, 4);
  }

  private execFloat(
    word: number,
    opcode: number,
    rd: number,
    funct3: number,
    rs1: number,
    rs2: number,
    funct7: number,
    nextPc: bigint,
  ): boolean {
    const buf = new ArrayBuffer(8);
    const view = new DataView(buf);

    if (opcode === 0x07) {
      // FLW (funct3=2) / FLD (funct3=3)
      const imm = sext(BigInt(word >>> 20), 12);
      const pa = this.translate(u64(this.getReg(rs1) + imm), "load");
      if (pa === null) return true;
      if (funct3 === 2) {
        const u32 = this.readPhys32(pa);
        view.setUint32(0, u32, true);
        this.fregs[rd] = view.getFloat32(0, true);
        this.fregsBits[rd] = 0xffffffff00000000n | BigInt(u32 >>> 0);
      } else {
        const u64v = this.readPhys64(pa);
        view.setBigUint64(0, u64v, true);
        this.fregs[rd] = view.getFloat64(0, true);
        this.fregsBits[rd] = u64v;
      }
      return this.advance(nextPc, 2, 2);
    }
    if (opcode === 0x27) {
      // FSW (funct3=2) / FSD (funct3=3)
      const simm = ((word >>> 25) << 5) | ((word >>> 7) & 0x1f);
      const imm = sext(BigInt(simm), 12);
      const pa = this.translate(u64(this.getReg(rs1) + imm), "store");
      if (pa === null) return true;
      if (funct3 === 2) {
        view.setFloat32(0, this.fregs[rs2], true);
        this.writePhys32(pa, view.getUint32(0, true));
      } else {
        view.setFloat64(0, this.fregs[rs2], true);
        this.writePhys64(pa, view.getBigUint64(0, true));
      }
      return this.advance(nextPc, 2, 2);
    }
    if (opcode === 0x43) {
      // FMADD.S / FMADD.D
      const rs3 = (word >>> 27) & 0x1f;
      const res = this.fregs[rs1] * this.fregs[rs2] + this.fregs[rs3];
      this.fregs[rd] = res;
      view.setFloat64(0, res, true);
      this.fregsBits[rd] = view.getBigUint64(0, true);
      return this.advance(nextPc, 3, 4);
    }

    // OP-FP (0x53)
    const a = this.fregs[rs1];
    const b = this.fregs[rs2];
    const funct5 = funct7 >>> 2;
    let res = 0;
    switch (funct5) {
      case 0x00: res = a + b; break;              // FADD.S/D
      case 0x01: res = a - b; break;              // FSUB.S/D
      case 0x02: res = a * b; break;              // FMUL.S/D
      case 0x03: res = a / b; break;              // FDIV.S/D
      case 0x0b: res = Math.sqrt(a); break;       // FSQRT.S/D
      case 0x14: {
        // FEQ / FLT / FLE
        if (funct3 === 2) this.setReg(rd, a === b ? 1n : 0n);
        else if (funct3 === 1) this.setReg(rd, a < b ? 1n : 0n);
        else this.setReg(rd, a <= b ? 1n : 0n);
        return this.advance(nextPc, 1, 2);
      }
      case 0x18: {
        // FCVT.W.S/D or FCVT.L.S/D
        this.setReg(rd, u64(BigInt(Math.trunc(a))));
        return this.advance(nextPc, 2, 2);
      }
      case 0x1a: {
        // FCVT.S/D.W or FCVT.S/D.L
        res = Number(this.getSReg(rs1));
        break;
      }
      case 0x1c: {
        // FMV.X.W / FMV.X.D
        this.setReg(rd, this.fregsBits[rs1]);
        return this.advance(nextPc);
      }
      case 0x1e: {
        // FMV.W.X / FMV.D.X (or BF16 when funct3 === 2)
        const bits = this.getReg(rs1);
        if ((funct7 & 3) === 0) {
          view.setUint32(0, Number(bits & MASK32), true);
          res = view.getFloat32(0, true);
        } else {
          view.setBigUint64(0, bits, true);
          res = view.getFloat64(0, true);
        }
        break;
      }
      default:
        res = a;
        break;
    }
    this.fregs[rd] = res;
    view.setFloat64(0, res, true);
    this.fregsBits[rd] = view.getBigUint64(0, true);
    return this.advance(nextPc, 2, 3);
  }

  private execVector(
    word: number,
    rd: number,
    funct3: number,
    rs1: number,
    rs2: number,
    funct7: number,
    nextPc: bigint,
  ): boolean {
    if (funct3 === 7) {
      // VSETVLI / VSETIVLI / VSETVL
      const avl = rs1 === 0 ? 16n : this.getReg(rs1);
      this.vtype = BigInt((word >>> 20) & 0x7ff);
      this.vl = avl > 16n ? 16n : avl;
      this.setReg(rd, this.vl);
      return this.advance(nextPc, 1, 2);
    }
    // OPIVV vector lane arithmetic across 2 × 64-bit lanes per vector register
    const funct6 = funct7 >>> 1;
    for (let lane = 0; lane < 2; lane++) {
      const a = this.vregs[rs1 * 2 + lane];
      const b = this.vregs[rs2 * 2 + lane];
      this.vregs[rd * 2 + lane] = funct6 === 0x25 ? u64(a * b) : u64(a + b);
    }
    return this.advance(nextPc, 2, 4);
  }

  private execSystem(
    word: number,
    rd: number,
    funct3: number,
    rs1: number,
    rs2: number,
    funct7: number,
    nextPc: bigint,
  ): boolean {
    const imm12 = (word >>> 20) & 0xfff;
    if (funct3 === 0) {
      if (imm12 === 0x000) {
        // ECALL
        if (this.priv === PrivMode.S && this.sbiHandler) {
          const medeleg = this.csrs.get(CSR_ADDR.MEDELEG) ?? 0n;
          if (((medeleg >> 9n) & 1n) === 0n) {
            if (this.sbiHandler(this)) {
              return this.advance(nextPc, 2, 2);
            }
          }
        }
        const cause = this.priv === PrivMode.U ? 8n : this.priv === PrivMode.S ? 9n : 11n;
        this.takeTrap(cause, 0n, false);
        return true;
      }
      if (imm12 === 0x001) {
        // EBREAK
        this.takeTrap(3n, this.pc, false);
        return true;
      }
      if (imm12 === 0x302) {
        // MRET
        if (this.priv !== PrivMode.M) {
          this.takeTrap(2n, BigInt(word), false);
          return true;
        }
        let mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;
        const mpp = Number((mstatus >> 11n) & 3n) as PrivMode;
        const mpie = (mstatus & MSTATUS_MPIE) !== 0n;
        mstatus = (mstatus & ~(MSTATUS_MIE | MSTATUS_MPP_MASK)) |
          (mpie ? MSTATUS_MIE : 0n) |
          MSTATUS_MPIE;
        this.csrs.set(CSR_ADDR.MSTATUS, mstatus);
        this.priv = mpp;
        return this.advance(this.csrs.get(CSR_ADDR.MEPC) ?? 0n);
      }
      if (imm12 === 0x102) {
        // SRET
        if (this.priv < PrivMode.S) {
          this.takeTrap(2n, BigInt(word), false);
          return true;
        }
        let mstatus = this.csrs.get(CSR_ADDR.MSTATUS) ?? 0n;
        const spp = (mstatus & MSTATUS_SPP) !== 0n ? PrivMode.S : PrivMode.U;
        const spie = (mstatus & MSTATUS_SPIE) !== 0n;
        mstatus = (mstatus & ~(MSTATUS_SIE | MSTATUS_SPP)) |
          (spie ? MSTATUS_SIE : 0n) |
          MSTATUS_SPIE;
        this.csrs.set(CSR_ADDR.MSTATUS, mstatus);
        this.priv = spp;
        return this.advance(this.csrs.get(CSR_ADDR.SEPC) ?? 0n);
      }
      if (imm12 === 0x105) {
        // WFI
        this.state = "wfi";
        return this.advance(nextPc, 1, 0.1);
      }
      if (funct7 === 0x09) {
        // SFENCE.VMA rs1, rs2
        void rs1; void rs2;
        this.flushTlb();
        return this.advance(nextPc);
      }
    }

    // CSR instructions: CSRRW (1), CSRRS (2), CSRRC (3), CSRRWI (5), CSRRSI (6), CSRRCI (7)
    const csrRequiredPriv = (imm12 >>> 8) & 3;
    if (this.priv < csrRequiredPriv) {
      this.takeTrap(2n, BigInt(word), false);
      return true;
    }

    const oldVal = this.readCsr(imm12);
    const src = (funct3 & 4) !== 0 ? BigInt(rs1) : this.getReg(rs1);
    const op = funct3 & 3;
    if (op === 1) {
      this.writeCsr(imm12, src);
    } else if (op === 2 && rs1 !== 0) {
      this.writeCsr(imm12, oldVal | src);
    } else if (op === 3 && rs1 !== 0) {
      this.writeCsr(imm12, oldVal & ~src);
    }
    this.setReg(rd, oldVal);
    return this.advance(nextPc);
  }

  stateHash(): string {
    const regStr = Array.from(this.regs, (r) => r.toString(16).padStart(16, "0")).join(",");
    const satp = (this.csrs.get(CSR_ADDR.SATP) ?? 0n).toString(16);
    return sha256Hex(
      `AISC64|pc=${this.pc.toString(16)}|priv=${this.priv}|cycle=${this.cycle}|ereg=${this.ereg}|satp=${satp}|regs=${regStr}|tx=${this.uartTx.join(".")}`,
    );
  }
}

/* ========================================================================== *
 *  RV64I/M/A/C/Zicsr + Custom-0..3 (XINS) Instruction Encoders
 * ========================================================================== */

export const RV64 = {
  r(opcode: number, rd: number, funct3: number, rs1: number, rs2: number, funct7: number): number {
    return (
      ((funct7 & 0x7f) << 25) |
      ((rs2 & 0x1f) << 20) |
      ((rs1 & 0x1f) << 15) |
      ((funct3 & 0x7) << 12) |
      ((rd & 0x1f) << 7) |
      (opcode & 0x7f)
    ) >>> 0;
  },
  i(opcode: number, rd: number, funct3: number, rs1: number, imm12: number): number {
    return (
      ((imm12 & 0xfff) << 20) |
      ((rs1 & 0x1f) << 15) |
      ((funct3 & 0x7) << 12) |
      ((rd & 0x1f) << 7) |
      (opcode & 0x7f)
    ) >>> 0;
  },
  s(opcode: number, funct3: number, rs1: number, rs2: number, imm12: number): number {
    const u = imm12 & 0xfff;
    return (
      (((u >>> 5) & 0x7f) << 25) |
      ((rs2 & 0x1f) << 20) |
      ((rs1 & 0x1f) << 15) |
      ((funct3 & 0x7) << 12) |
      ((u & 0x1f) << 7) |
      (opcode & 0x7f)
    ) >>> 0;
  },
  b(opcode: number, funct3: number, rs1: number, rs2: number, offsetBytes: number): number {
    const u = offsetBytes & 0x1ffe;
    const b12 = (u >>> 12) & 1;
    const b11 = (u >>> 11) & 1;
    const b10_5 = (u >>> 5) & 0x3f;
    const b4_1 = (u >>> 1) & 0xf;
    return (
      (b12 << 31) |
      (b10_5 << 25) |
      ((rs2 & 0x1f) << 20) |
      ((rs1 & 0x1f) << 15) |
      ((funct3 & 0x7) << 12) |
      (b4_1 << 8) |
      (b11 << 7) |
      (opcode & 0x7f)
    ) >>> 0;
  },
  u(opcode: number, rd: number, upper20: number): number {
    return (((upper20 & 0xfffff) << 12) | ((rd & 0x1f) << 7) | (opcode & 0x7f)) >>> 0;
  },
  j(opcode: number, rd: number, offsetBytes: number): number {
    const u = offsetBytes & 0x1ffffe;
    const b20 = (u >>> 20) & 1;
    const b19_12 = (u >>> 12) & 0xff;
    const b11 = (u >>> 11) & 1;
    const b10_1 = (u >>> 1) & 0x3ff;
    return (
      (b20 << 31) |
      (b10_1 << 21) |
      (b11 << 20) |
      (b19_12 << 12) |
      ((rd & 0x1f) << 7) |
      (opcode & 0x7f)
    ) >>> 0;
  },

  LUI: (rd: number, imm20: number) => RV64.u(0x37, rd, imm20),
  AUIPC: (rd: number, imm20: number) => RV64.u(0x17, rd, imm20),
  ADDI: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 0, rs1, imm12),
  SLTI: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 2, rs1, imm12),
  SLTIU: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 3, rs1, imm12),
  XORI: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 4, rs1, imm12),
  ORI: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 6, rs1, imm12),
  ANDI: (rd: number, rs1: number, imm12: number) => RV64.i(0x13, rd, 7, rs1, imm12),
  SLLI: (rd: number, rs1: number, shamt: number) => RV64.i(0x13, rd, 1, rs1, shamt & 0x3f),
  SRLI: (rd: number, rs1: number, shamt: number) => RV64.i(0x13, rd, 5, rs1, shamt & 0x3f),
  SRAI: (rd: number, rs1: number, shamt: number) => RV64.i(0x13, rd, 5, rs1, 0x400 | (shamt & 0x3f)),
  ADDIW: (rd: number, rs1: number, imm12: number) => RV64.i(0x1b, rd, 0, rs1, imm12),

  ADD: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 0, rs1, rs2, 0x00),
  SUB: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 0, rs1, rs2, 0x20),
  SLL: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 1, rs1, rs2, 0x00),
  SLT: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 2, rs1, rs2, 0x00),
  SLTU: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 3, rs1, rs2, 0x00),
  XOR: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 4, rs1, rs2, 0x00),
  SRL: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 5, rs1, rs2, 0x00),
  SRA: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 5, rs1, rs2, 0x20),
  OR: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 6, rs1, rs2, 0x00),
  AND: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 7, rs1, rs2, 0x00),

  MUL: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 0, rs1, rs2, 0x01),
  DIV: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 4, rs1, rs2, 0x01),
  DIVU: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 5, rs1, rs2, 0x01),
  REM: (rd: number, rs1: number, rs2: number) => RV64.r(0x33, rd, 6, rs1, rs2, 0x01),

  LD: (rd: number, rs1: number, imm12: number) => RV64.i(0x03, rd, 3, rs1, imm12),
  LW: (rd: number, rs1: number, imm12: number) => RV64.i(0x03, rd, 2, rs1, imm12),
  LBU: (rd: number, rs1: number, imm12: number) => RV64.i(0x03, rd, 4, rs1, imm12),
  SD: (rs2: number, rs1: number, imm12: number) => RV64.s(0x23, 3, rs1, rs2, imm12),
  SW: (rs2: number, rs1: number, imm12: number) => RV64.s(0x23, 2, rs1, rs2, imm12),
  SB: (rs2: number, rs1: number, imm12: number) => RV64.s(0x23, 0, rs1, rs2, imm12),

  BEQ: (rs1: number, rs2: number, off: number) => RV64.b(0x63, 0, rs1, rs2, off),
  BNE: (rs1: number, rs2: number, off: number) => RV64.b(0x63, 1, rs1, rs2, off),
  BLT: (rs1: number, rs2: number, off: number) => RV64.b(0x63, 4, rs1, rs2, off),
  BGE: (rs1: number, rs2: number, off: number) => RV64.b(0x63, 5, rs1, rs2, off),
  JAL: (rd: number, off: number) => RV64.j(0x6f, rd, off),
  JALR: (rd: number, rs1: number, imm12: number) => RV64.i(0x67, rd, 0, rs1, imm12),

  LR_D: (rd: number, rs1: number) => RV64.r(0x2f, rd, 3, rs1, 0, 0x02 << 2),
  SC_D: (rd: number, rs1: number, rs2: number) => RV64.r(0x2f, rd, 3, rs1, rs2, 0x03 << 2),
  AMOADD_D: (rd: number, rs1: number, rs2: number) => RV64.r(0x2f, rd, 3, rs1, rs2, 0x00 << 2),

  CSRRW: (rd: number, csr: number, rs1: number) => RV64.i(0x73, rd, 1, rs1, csr),
  CSRRS: (rd: number, csr: number, rs1: number) => RV64.i(0x73, rd, 2, rs1, csr),
  CSRRC: (rd: number, csr: number, rs1: number) => RV64.i(0x73, rd, 3, rs1, csr),
  ECALL: () => 0x00000073,
  EBREAK: () => 0x00100073,
  SRET: () => 0x10200073,
  MRET: () => 0x30200073,
  WFI: () => 0x10500073,
  SFENCE_VMA: (rs1 = 0, rs2 = 0) => RV64.r(0x73, 0, 0, rs1, rs2, 0x09),

  /** Custom-0..3 (0x0B, 0x2B, 0x5B, 0x7B) -> GSIC 64-bit XINS instruction. */
  XINS: (group: 0 | 1 | 2 | 3, funct3: number, funct7: number, rd: number, rs1: number, rs2: number) => {
    const op = group === 0 ? 0x0b : group === 1 ? 0x2b : group === 2 ? 0x5b : 0x7b;
    return RV64.r(op, rd, funct3, rs1, rs2, funct7);
  },
} as const;

export const RV64_OP = {
  LOAD: 0x03,
  LOAD_FP: 0x07,
  CUSTOM_0: 0x0b,
  MISC_MEM: 0x0f,
  OP_IMM: 0x13,
  AUIPC: 0x17,
  OP_IMM_32: 0x1b,
  STORE: 0x23,
  STORE_FP: 0x27,
  CUSTOM_1: 0x2b,
  AMO: 0x2f,
  OP: 0x33,
  LUI: 0x37,
  OP_32: 0x3b,
  OP_FP: 0x53,
  OP_V: 0x57,
  CUSTOM_2: 0x5b,
  BRANCH: 0x63,
  JALR: 0x67,
  JAL: 0x6f,
  SYSTEM: 0x73,
  CUSTOM_3: 0x7b,
} as const;

export const CSR_CYCLE = CSR_ADDR.CYCLE;
export const CSR_EREG = CSR_ADDR.EREG;
export const CSR_SATP = CSR_ADDR.SATP;
export const CSR_MSTATUS = CSR_ADDR.MSTATUS;
export const SATP_MODE_SV39 = 8n;
export const SATP_MODE_SV48 = 9n;

export const encR = RV64.r;
export const encI = RV64.i;
export const encS = RV64.s;
export const encB = RV64.b;
export const encU = RV64.u;
export const encJ = RV64.j;
export function encAmo(funct5: number, rd: number, rs1: number, rs2: number, widthFunct3 = 3): number {
  return RV64.r(0x2f, rd, widthFunct3, rs1, rs2, (funct5 & 0x1f) << 2);
}
export function encXins(
  customSlot: 0 | 1 | 2 | 3,
  rd: number,
  funct3: number,
  rs1: number,
  rs2: number,
  funct7 = 0,
): number {
  return RV64.XINS(customSlot, funct3, funct7, rd, rs1, rs2);
}
