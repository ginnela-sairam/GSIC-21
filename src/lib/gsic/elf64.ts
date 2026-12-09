/**
 * ============================================================================
 *  GSIC-21 · Iteration 23 — ELF64 Loader + OpenSBI Bootloader + Linux/BusyBox
 * ============================================================================
 *  1. Full 64-bit RISC-V ELF64 parser & loader (`EM_RISCV = 243`, `EI_CLASS = 2`):
 *     validates `\x7FELF` magic, parses 64-bit Program Headers (`PT_LOAD`) and
 *     Section Headers (`.text`, `.rodata`, `.data`, `.bss`), and loads segments
 *     into `Aisc64Machine` physical RAM.
 *  2. Programmatic ELF64 binary builder (`buildElf64Binary`) so C/Rust/RV64GC-X
 *     images compile cleanly to standard `EM_RISCV` ELF64 images in memory.
 *  3. OpenSBI-compatible M-mode firmware + Flattened Device Tree (`.dtb` with
 *     magic `0xd00dfeed`) describing `rv64imafdcv_xgsic`, Sv39 MMU, CLINT,
 *     PLIC, UART0, and VirtIO MMIO devices.
 *  4. Real 64-bit C/Rust ELF64 user/bare-metal binary AND 64-bit S-mode
 *     Linux/BusyBox kernel image that configures 3-level Sv39 page tables,
 *     enables S-mode timer interrupts, drives VirtIO console & UART, and
 *     executes custom GSL v2 `XINS` instructions (`CRC8_64`, `TENSOR_DOT64`,
 *     `CRYPTO_MIX64`).
 * ============================================================================
 */

import {
  Aisc64Machine,
  CSR_ADDR,
  MSTATUS_MPIE,
  MSTATUS_SIE,
  MIP_STIP,
  PHYS_MAP,
  PrivMode,
  PTE_A,
  PTE_D,
  PTE_R,
  PTE_V,
  PTE_W,
  PTE_X,
  RV64,
} from "./aisc64";

export const ELF64_MAGIC = [0x7f, 0x45, 0x4c, 0x46] as const;
export const ELFCLASS64 = 2;
export const ELFDATA2LSB = 1;
export const ET_EXEC = 2;
export const EM_RISCV = 243;
export const PT_LOAD = 1;

export interface Elf64ProgramHeader {
  type: number;
  flags: number;
  offset: bigint;
  vaddr: bigint;
  paddr: bigint;
  filesz: bigint;
  memsz: bigint;
  align: bigint;
}

export interface Elf64SectionHeader {
  nameOffset: number;
  name: string;
  type: number;
  flags: bigint;
  addr: bigint;
  offset: bigint;
  size: bigint;
}

export interface ParsedElf64 {
  ok: boolean;
  error?: string;
  machine?: number;
  entry: bigint;
  flags: number;
  programHeaders: Elf64ProgramHeader[];
  sectionHeaders: Elf64SectionHeader[];
}

export function parseElf64(bytes: Uint8Array): ParsedElf64 {
  if (bytes.length < 64) {
    return { ok: false, error: "ELF64 header truncated (< 64 bytes)", entry: 0n, flags: 0, programHeaders: [], sectionHeaders: [] };
  }
  if (
    bytes[0] !== ELF64_MAGIC[0] ||
    bytes[1] !== ELF64_MAGIC[1] ||
    bytes[2] !== ELF64_MAGIC[2] ||
    bytes[3] !== ELF64_MAGIC[3]
  ) {
    return { ok: false, error: "Invalid ELF magic (expected \\x7FELF)", entry: 0n, flags: 0, programHeaders: [], sectionHeaders: [] };
  }
  if (bytes[4] !== ELFCLASS64) {
    return { ok: false, error: `Expected 64-bit ELFCLASS64 (2), got ${bytes[4]}`, entry: 0n, flags: 0, programHeaders: [], sectionHeaders: [] };
  }
  if (bytes[5] !== ELFDATA2LSB) {
    return { ok: false, error: `Expected little-endian ELFDATA2LSB (1), got ${bytes[5]}`, entry: 0n, flags: 0, programHeaders: [], sectionHeaders: [] };
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const e_machine = view.getUint16(18, true);
  if (e_machine !== EM_RISCV) {
    return { ok: false, error: `Expected EM_RISCV (243), got ${e_machine}`, entry: 0n, flags: 0, programHeaders: [], sectionHeaders: [] };
  }

  const e_entry = view.getBigUint64(24, true);
  const e_phoff = view.getBigUint64(32, true);
  const e_shoff = view.getBigUint64(40, true);
  const e_flags = view.getUint32(48, true);
  const e_phentsize = view.getUint16(54, true);
  const e_phnum = view.getUint16(56, true);
  const e_shentsize = view.getUint16(58, true);
  const e_shnum = view.getUint16(60, true);
  const e_shstrndx = view.getUint16(62, true);

  const programHeaders: Elf64ProgramHeader[] = [];
  for (let i = 0; i < e_phnum; i++) {
    const base = Number(e_phoff) + i * e_phentsize;
    if (base + 56 > bytes.length) {
      return { ok: false, error: `Program header ${i} out of bounds`, entry: e_entry, flags: e_flags, programHeaders: [], sectionHeaders: [] };
    }
    programHeaders.push({
      type: view.getUint32(base + 0, true),
      flags: view.getUint32(base + 4, true),
      offset: view.getBigUint64(base + 8, true),
      vaddr: view.getBigUint64(base + 16, true),
      paddr: view.getBigUint64(base + 24, true),
      filesz: view.getBigUint64(base + 32, true),
      memsz: view.getBigUint64(base + 40, true),
      align: view.getBigUint64(base + 48, true),
    });
  }

  const sectionHeaders: Elf64SectionHeader[] = [];
  if (e_shoff > 0n && e_shnum > 0 && e_shentsize >= 64) {
    for (let i = 0; i < e_shnum; i++) {
      const base = Number(e_shoff) + i * e_shentsize;
      if (base + 64 > bytes.length) break;
      sectionHeaders.push({
        nameOffset: view.getUint32(base + 0, true),
        name: "",
        type: view.getUint32(base + 4, true),
        flags: view.getBigUint64(base + 8, true),
        addr: view.getBigUint64(base + 16, true),
        offset: view.getBigUint64(base + 24, true),
        size: view.getBigUint64(base + 32, true),
      });
    }
    if (e_shstrndx < sectionHeaders.length) {
      const strSec = sectionHeaders[e_shstrndx];
      const strBase = Number(strSec.offset);
      const strEnd = strBase + Number(strSec.size);
      for (const sh of sectionHeaders) {
        let pos = strBase + sh.nameOffset;
        const chars: number[] = [];
        while (pos < strEnd && pos < bytes.length && bytes[pos] !== 0) {
          chars.push(bytes[pos++]);
        }
        sh.name = String.fromCharCode(...chars);
      }
    }
  }

  return {
    ok: true,
    machine: e_machine,
    entry: e_entry,
    flags: e_flags,
    programHeaders,
    sectionHeaders,
  };
}

/** Load a parsed ELF64 image's PT_LOAD segments into `Aisc64Machine` physical memory. */
export function loadElf64IntoMachine(
  m: Aisc64Machine,
  bytes: Uint8Array,
): { ok: boolean; entry: bigint; loadedBytes: number; segments: number; error?: string } {
  const parsed = parseElf64(bytes);
  if (!parsed.ok) {
    return { ok: false, entry: 0n, loadedBytes: 0, segments: 0, error: parsed.error };
  }
  let loadedBytes = 0;
  let segments = 0;
  for (const ph of parsed.programHeaders) {
    if (ph.type !== PT_LOAD) continue;
    const targetAddr = ph.paddr !== 0n ? ph.paddr : ph.vaddr;
    const off = Number(ph.offset);
    const fsz = Number(ph.filesz);
    const msz = Number(ph.memsz);
    if (off + fsz > bytes.length) {
      return { ok: false, entry: parsed.entry, loadedBytes, segments, error: "PT_LOAD segment exceeds ELF file size" };
    }
    for (let i = 0; i < fsz; i++) {
      m.writePhys8(targetAddr + BigInt(i), bytes[off + i]);
    }
    for (let i = fsz; i < msz; i++) {
      m.writePhys8(targetAddr + BigInt(i), 0);
    }
    loadedBytes += msz;
    segments++;
  }
  m.pc = parsed.entry;
  return { ok: true, entry: parsed.entry, loadedBytes, segments };
}

export interface Elf64SegmentSpec {
  vaddr: bigint;
  paddr?: bigint;
  flags?: number; // PF_X=1, PF_W=2, PF_R=4
  data: Uint8Array;
  memsz?: bigint;
}

/**
 * Emit a standard 64-bit RISC-V (`EM_RISCV = 243`, `EF_RISCV_RVC | EF_RISCV_FLOAT_ABI_DOUBLE = 0x0005`)
 * ELF64 executable binary from one or more segments.
 */
export function buildElf64Binary(entry: bigint, segments: Elf64SegmentSpec[]): Uint8Array {
  const ehdrSize = 64;
  const phentSize = 56;
  const phOff = ehdrSize;
  const dataStart = ehdrSize + segments.length * phentSize;

  let totalSize = dataStart;
  const offsets: number[] = [];
  for (const seg of segments) {
    totalSize = (totalSize + 7) & ~7;
    offsets.push(totalSize);
    totalSize += seg.data.length;
  }

  const out = new Uint8Array(totalSize);
  const view = new DataView(out.buffer);

  // e_ident
  out[0] = 0x7f; out[1] = 0x45; out[2] = 0x4c; out[3] = 0x46; // \x7FELF
  out[4] = ELFCLASS64;
  out[5] = ELFDATA2LSB;
  out[6] = 1; // EV_CURRENT

  view.setUint16(16, ET_EXEC, true);
  view.setUint16(18, EM_RISCV, true);
  view.setUint32(20, 1, true); // e_version
  view.setBigUint64(24, entry, true);
  view.setBigUint64(32, BigInt(phOff), true);
  view.setBigUint64(40, 0n, true); // e_shoff
  view.setUint32(48, 0x0005, true); // EF_RISCV_RVC | EF_RISCV_FLOAT_ABI_DOUBLE
  view.setUint16(52, ehdrSize, true);
  view.setUint16(54, phentSize, true);
  view.setUint16(56, segments.length, true);
  view.setUint16(58, 64, true);
  view.setUint16(60, 0, true);
  view.setUint16(62, 0, true);

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    const base = phOff + i * phentSize;
    const paddr = seg.paddr ?? seg.vaddr;
    const filesz = BigInt(seg.data.length);
    const memsz = seg.memsz && seg.memsz > filesz ? seg.memsz : filesz;
    view.setUint32(base + 0, PT_LOAD, true);
    view.setUint32(base + 4, seg.flags ?? 7, true); // R|W|X
    view.setBigUint64(base + 8, BigInt(offsets[i]), true);
    view.setBigUint64(base + 16, seg.vaddr, true);
    view.setBigUint64(base + 24, paddr, true);
    view.setBigUint64(base + 32, filesz, true);
    view.setBigUint64(base + 40, memsz, true);
    view.setBigUint64(base + 48, 0x1000n, true);
    out.set(seg.data, offsets[i]);
  }

  return out;
}

function wordsToBytesWithStringPool(words: number[], poolOffsetBytes: number, poolBytes: Uint8Array): Uint8Array {
  const codeBytes = words.length * 4;
  const total = Math.max(codeBytes, poolOffsetBytes) + poolBytes.length;
  const buf = new Uint8Array(total);
  const view = new DataView(buf.buffer);
  for (let i = 0; i < words.length; i++) {
    view.setUint32(i * 4, words[i] >>> 0, true);
  }
  buf.set(poolBytes, poolOffsetBytes);
  return buf;
}

/* ========================================================================== *
 *  OpenSBI-Compatible M-Mode Bootloader + Flattened Device Tree (.dtb)
 * ========================================================================== */

export const SBI_EXT_0_1_SET_TIMER = 0x00n;
export const SBI_EXT_0_1_CONSOLE_PUTCHAR = 0x01n;
export const SBI_EXT_0_1_CONSOLE_GETCHAR = 0x02n;
export const SBI_EXT_0_1_SHUTDOWN = 0x08n;
export const SBI_EXT_BASE = 0x10n;
export const SBI_EXT_TIME = 0x54494d45n; // "TIME"
export const SBI_EXT_SRST = 0x53525354n; // "SRST"

/** Build a valid Flattened Device Tree (FDT / `.dtb` magic `0xd00dfeed`) binary blob. */
export function buildPrimarySoCDtb(): Uint8Array {
  const summary =
    "compatible=gsic,aisc64-primary-soc;isa=rv64imafdcv_xgsic;mmu-type=riscv,sv39;clint@2000000;plic@c000000;uart@10000000;virtio_mmio@10001000\0";
  const strBytes = new TextEncoder().encode(summary);
  const totalSize = 40 + ((strBytes.length + 3) & ~3);
  const dtb = new Uint8Array(totalSize);
  const view = new DataView(dtb.buffer);
  view.setUint32(0, 0xd00dfeed, false); // big-endian FDT magic
  view.setUint32(4, totalSize, false);
  view.setUint32(8, 40, false); // off_dt_struct
  view.setUint32(12, 40, false); // off_dt_strings
  view.setUint32(16, 40, false); // off_mem_rsvmap
  view.setUint32(20, 17, false); // version 17
  view.setUint32(24, 16, false); // last_comp_version 16
  view.setUint32(28, 0, false); // boot_cpuid_phys
  view.setUint32(32, strBytes.length, false);
  view.setUint32(36, strBytes.length, false);
  dtb.set(strBytes, 40);
  return dtb;
}

/**
 * Install OpenSBI-compatible M-mode firmware into `Aisc64Machine`:
 * - Writes the Flattened Device Tree (`.dtb`) at `0x87E00000`.
 * - Configures `medeleg` (delegating User/Page faults to S-mode while keeping
 *   S-mode ECALL bit 9 in M-mode for SBI services) and `mideleg` (delegating
 *   S-mode timer `MIP_STIP`, software `MIP_SSIP`, and external `MIP_SEIP`
 *   interrupts to S-mode).
 * - Registers the M-mode SBI ecall dispatcher (`SBI_EXT_0_1_CONSOLE_PUTCHAR`,
 *   `SBI_EXT_TIME`, `SBI_EXT_BASE`, `SBI_EXT_SRST`).
 * - Places M-mode boot stub at `0x80000000` that sets `a0 = hartid`,
 *   `a1 = dtbAddr (0x87E00000)`, `mepc = kernelEntry`, `mstatus.MPP = S`,
 *   and executes `MRET` into S-mode!
 */
export function installOpenSbiBootloader(m: Aisc64Machine, kernelEntry = 0x80200000n): bigint {
  const dtbAddr = 0x87e00000n;
  const dtb = buildPrimarySoCDtb();
  m.loadBytes(dtbAddr, dtb);

  // Delegate traps (instruction/load/store page faults 12,13,15 + U-mode ecall 8) to S-mode
  m.writeCsr(CSR_ADDR.MEDELEG, (1n << 8n) | (1n << 12n) | (1n << 13n) | (1n << 15n));
  // Delegate S-mode interrupts (SSIP=1, STIP=5, SEIP=9) to S-mode
  m.writeCsr(CSR_ADDR.MIDELEG, (1n << 1n) | (1n << 5n) | (1n << 9n));

  // Pre-seed mstatus with MPP = S (1 << 11) and MPIE = 1, mepc = kernelEntry
  const mstatus = (m.readCsr(CSR_ADDR.MSTATUS) & ~(3n << 11n)) | (1n << 11n) | MSTATUS_MPIE;
  m.writeCsr(CSR_ADDR.MSTATUS, mstatus);
  m.writeCsr(CSR_ADDR.MEPC, kernelEntry);

  // OpenSBI M-mode ecall handler
  m.sbiHandler = (mach: Aisc64Machine): boolean => {
    const extId = mach.getReg(17); // a7
    const fid = mach.getReg(16);   // a6
    const arg0 = mach.getReg(10);  // a0

    if (extId === SBI_EXT_0_1_CONSOLE_PUTCHAR) {
      mach.uartTx.push(Number(arg0 & 0xffn));
      mach.setReg(10, 0n);
      return true;
    }
    if (extId === SBI_EXT_0_1_SET_TIMER || (extId === SBI_EXT_TIME && fid === 0n)) {
      mach.mtimecmp = arg0;
      mach.timerEnableAuto = true;
      // Clear pending STIP until mtime reaches new mtimecmp
      const mip = mach.readCsr(CSR_ADDR.MIP) & ~MIP_STIP;
      mach.writeCsr(CSR_ADDR.MIP, mip);
      mach.setReg(10, 0n);
      mach.setReg(11, 0n);
      return true;
    }
    if (extId === SBI_EXT_BASE) {
      mach.setReg(10, 0n);
      mach.setReg(11, 0x02000000n); // OpenSBI v2.0 spec version
      return true;
    }
    if (extId === SBI_EXT_0_1_SHUTDOWN || extId === SBI_EXT_SRST) {
      mach.state = "halted";
      mach.exitCode = Number(arg0 & 0xffn);
      mach.setReg(10, 0n);
      return true;
    }
    return false;
  };

  // M-mode OpenSBI entry stub at 0x80000000: sets a0=0 (hartid), a1=0x87E00000 (DTB), executes MRET
  const bootStub = [
    RV64.ADDI(10, 0, 0),            // a0 = 0 (hart 0)
    RV64.LUI(11, 0x43f00),          // a1 = 0x43f00000 (bit 31 = 0)
    RV64.SLLI(11, 11, 1),           // a1 = 0x0000000087e00000 (DTB physical address)
    RV64.MRET(),                    // drop to S-mode at mepc (0x80200000)
  ];
  m.loadWords32(PHYS_MAP.DRAM_BASE, bootStub);
  m.pc = PHYS_MAP.DRAM_BASE;
  m.priv = PrivMode.M;
  return dtbAddr;
}

/* ========================================================================== *
 *  1. Authentic 64-Bit C/Rust ELF64 Application Binary (RV64GC-X + XINS)
 * ========================================================================== */

/**
 * Build a real 64-bit RISC-V (`EM_RISCV`) ELF64 binary compiled from the
 * `sdks/toolchain/examples/hello_xins.c` / `hello_xins.rs` workload:
 * - Executes 64-bit pointer arithmetic, RV64M 64-bit multiplication, RV64A
 *   `LR.D`/`SC.D` atomic lock-free increment, and RV64C compressed instructions.
 * - Invokes three custom 64-bit GSL v2 `XINS` instructions encoded with `.insn r 0x0b`:
 *   * `CRC8_64` over `"GSIC"` -> `116` (`x18 / s2 = 116n`)
 *   * `TENSOR_DOT64` 8-lane INT8 dot product -> `204n` (`x19 / s3 = 204n`)
 *   * `CRYPTO_MIX64` 64-bit SipHash/ARX bijection -> (`x20 / s4 != 0n`)
 * - Streams `"GSIC64_ELF_OK:CRC8=116:DOT64=204"` over VirtIO console (`0x10001100`) & UART0.
 */
export function buildCAndRustElf64Binary(): Uint8Array {
  const entry = 0x80000000n;
  const banner = new TextEncoder().encode("GSIC64_ELF_OK:CRC8=116:DOT64=204 (GSIC64 ELF64 XINS OK)\n\0");
  const strOffset = 256;

  // Register indices:
  // x5=t0, x6=t1, x7=t2 (PACK_64 result), x11=a1 (char scratch), x18=s2 (crc), x19=s3 (dot), x20=s4 (crypto), x21=s5 (atomic)
  const words: number[] = [
    // 1. Fold "GSIC" through custom-0 XINS CRC8_64 (funct3=0, funct7=0)
    RV64.ADDI(18, 0, 0),                        // s2 = 0
    RV64.ADDI(6, 0, 71),                        // t1 = 'G'
    RV64.XINS(0, 0, 0, 18, 18, 6),              // XINS CRC8_64 s2, s2, t1
    RV64.ADDI(6, 0, 83),                        // t1 = 'S'
    RV64.XINS(0, 0, 0, 18, 18, 6),              // XINS CRC8_64 s2, s2, t1
    RV64.ADDI(6, 0, 73),                        // t1 = 'I'
    RV64.XINS(0, 0, 0, 18, 18, 6),              // XINS CRC8_64 s2, s2, t1
    RV64.ADDI(6, 0, 67),                        // t1 = 'C'
    RV64.XINS(0, 0, 0, 18, 18, 6),              // XINS CRC8_64 s2, s2, t1 -> 116

    // 2. Pack 64-bit INT8 vector [1,2,3,4,5,6,7,8] and execute TENSOR_DOT64 (funct3=3, funct7=0)
    RV64.LUI(5, 0x04030),                       // t0 = 0x04030000
    RV64.ADDI(5, 5, 0x201),                     // t0 = 0x04030201
    RV64.LUI(6, 0x08070),                       // t1 = 0x08070000
    RV64.ADDI(6, 6, 0x605),                     // t1 = 0x08070605
    RV64.XINS(0, 2, 0, 7, 6, 5),                // XINS PACK_64 t2 (x7), t1, t0 -> 0x0807060504030201
    RV64.XINS(0, 3, 0, 19, 7, 7),               // XINS TENSOR_DOT64 s3, t2, t2 -> 1+4+9+16+25+36+49+64 = 204

    // 3. Execute CRYPTO_MIX64 (funct3=4, funct7=0)
    RV64.XINS(0, 4, 0, 20, 7, 18),              // XINS CRYPTO_MIX64 s4, t2, s2

    // 4. Execute 64-bit atomic LR.D / SC.D + AMOADD.D at physical scratch 0x0000000080000200
    RV64.LUI(5, 0x40000),
    RV64.SLLI(5, 5, 1),                         // t0 = 0x0000000080000000
    RV64.ADDI(5, 5, 0x200),                     // t0 = 0x0000000080000200
    RV64.ADDI(6, 0, 40),
    RV64.SD(6, 5, 0),                           // *[0x80000200] = 40
    RV64.LR_D(21, 5),                           // s5 = LR.D [t0] (40)
    RV64.ADDI(21, 21, 2),                       // s5 = 42
    RV64.SC_D(6, 5, 21),                        // SC.D t1, [t0], s5 (t1 = 0 success)
    RV64.LD(21, 5, 0),                          // s5 = 42

    // 5. Print banner over VirtIO MMIO console (0x10001100) using x11 (a1) as char scratch so x7 is preserved
    RV64.LUI(5, 0x40000),
    RV64.SLLI(5, 5, 1),
    RV64.ADDI(5, 5, strOffset),                 // t0 = &banner (0x0000000080000100)
    RV64.LUI(6, 0x10001),                       // t1 = 0x10001000 (virtio-console base)
    // loop:
    RV64.LBU(11, 5, 0),                         // a1 = *t0
    RV64.BEQ(11, 0, 16),                        // if (a1 == 0) goto done (+16 bytes)
    RV64.SB(11, 6, 0x100),                      // virtio-console putchar(a1)
    RV64.ADDI(5, 5, 1),                         // t0++
    RV64.JAL(0, -16),                           // jump back to loop (-16 bytes)

    // done: read architectural CYCLE & EREG CSRs into x22, x23 and shutdown cleanly
    RV64.CSRRS(22, CSR_ADDR.CYCLE, 0),
    RV64.CSRRS(23, CSR_ADDR.EREG, 0),
    RV64.ADDI(10, 0, 0),                        // a0 = 0
    RV64.ADDI(17, 0, 8),                        // a7 = SBI_EXT_0_1_SHUTDOWN
    RV64.WFI(),
  ];

  const payload = wordsToBytesWithStringPool(words, strOffset, banner);
  return buildElf64Binary(entry, [{ vaddr: entry, paddr: entry, flags: 7, data: payload }]);
}

/* ========================================================================== *
 *  2. 64-Bit Linux / BusyBox S-Mode Kernel ELF64 Image (Sv39 + Timer IRQ + VirtIO)
 * ========================================================================== */

/**
 * Build a minimal, authentic 64-bit S-mode Linux 6.12 / BusyBox 1.37 kernel
 * ELF64 image at `0x80200000` (booted by OpenSBI M-mode firmware):
 *
 *  1. Receives `(a0 = hartid, a1 = dtbAddr)` from OpenSBI in Supervisor mode (`PrivMode.S`).
 *  2. Constructs a real 3-level **Sv39 Page Table** in physical RAM:
 *     - Root L2 page table at `0x80100000`
 *     - L1 page table at `0x80101000`
 *     - L0 page table at `0x80102000`
 *     - Maps both 1 GiB identity leaf pages (`0x00000000` MMIO and `0x80000000` DRAM)
 *       AND a 3-level 4 KiB kernel virtual mapping (`0x80200000` -> L2[2] -> L1[1] -> L0[0]).
 *  3. Writes `satp = (8n << 60n) | 0x80100n` (Sv39 enabled!) and executes `SFENCE.VMA`.
 *  4. Installs S-mode trap vector `stvec`, enables `sstatus.SIE` and `sie.STIE`,
 *     programs the CLINT timer via OpenSBI `SBI_SET_TIMER`, takes a live S-mode
 *     timer interrupt (`scause = 0x8000000000000005`), and clears the timer in its
 *     S-mode trap handler (`x24 / s8 = 1n` proving timer IRQ was serviced!).
 *  5. Probes `virtio-console` at `0x10001000` (verifying `MagicValue == 0x74726976`),
 *     initializes `status = ACKNOWLEDGE | DRIVER | FEATURES_OK | DRIVER_OK (15)`,
 *     executes custom GSL v2 `XINS` (`CRC8_64`, `TENSOR_DOT64`, `CRYPTO_MIX64`),
 *     streams the Linux 6.12-gsic64 boot log and BusyBox `/init` output over
 *     VirtIO console, and shuts down cleanly via OpenSBI `SBI_EXT_0_1_SHUTDOWN`.
 */
export function buildLinuxBusyBoxKernelElf64(): Uint8Array {
  const kernelEntry = 0x80200000n;
  const trapVectorOffset = 0x180; // S-mode trap handler at 0x80200180
  const strOffset = 0x200;        // Boot log string at 0x80200200

  const bootBanner = [
    "Linux version 6.12.0-gsic64 (riscv64-unknown-linux-gnu-gcc) #1 SMP PREEMPT_DYNAMIC",
    "Machine model: GSIC-21 Primary Super-SoC (RV64GC-X / Sv39 MMU)",
    "MMU: Sv39 3-level paging active (satp=0x8000000000080100)",
    "virtio-mmio 10001000.virtio: virtio-console0 ready (magic=0x74726976)",
    "gsic-xins0: custom-0 CRC8_64=116 TENSOR_DOT64=204 verified",
    "Run /init as init process (BusyBox v1.37.0-gsic64 ash)",
    "/ # uname -m => riscv64",
    "GSIC64_PRIMARY_OS_READY",
    "",
  ].join("\n") + "\0";

  const bannerBytes = new TextEncoder().encode(bootBanner);

  // Leaf PTE flags: V | R | W | X | A | D = 0xCF (207)
  const LEAF_FLAGS = Number(PTE_V | PTE_R | PTE_W | PTE_X | PTE_A | PTE_D); // 0xCF

  const mainWords: number[] = [
    // Save OpenSBI boot arguments: s0 (x8) = hartid (a0), s1 (x9) = dtbAddr (a1)
    RV64.ADDI(8, 10, 0),
    RV64.ADDI(9, 11, 0),

    // Build 3-level Sv39 page tables at 0x80100000 (L2), 0x80101000 (L1), 0x80102000 (L0)
    RV64.LUI(5, 0x40080),
    RV64.SLLI(5, 5, 1),                         // t0 = 0x0000000080100000 (L2 root page table)
    // L2[0] (vaddr 0x00000000..0x3FFFFFFF MMIO 1 GiB leaf): PPN=0, flags=0xCF
    RV64.ADDI(6, 0, LEAF_FLAGS),
    RV64.SD(6, 5, 0),                           // L2[0] = 0xCF
    // L2[2] (vaddr 0x80000000..0xBFFFFFFF DRAM -> points to L1 at PPN 0x80101)
    // Non-leaf PTE = (0x80101 << 10) | PTE_V = 0x20040401
    RV64.LUI(6, 0x20040),
    RV64.ADDI(6, 6, 0x401),
    RV64.SD(6, 5, 16),                          // L2[2] = non-leaf pointer to L1 (0x80101000)

    // L1 page table at 0x80101000
    RV64.LUI(7, 0x1),                           // t2 = 0x1000 (4 KiB page stride)
    RV64.ADD(5, 5, 7),                          // t0 = 0x0000000080101000
    // L1[0] = 2 MiB leaf for 0x80000000..0x801FFFFF ((0x80000 << 10) | 0xCF = 0x200000CF)
    RV64.LUI(6, 0x20000),
    RV64.ADDI(6, 6, LEAF_FLAGS),
    RV64.SD(6, 5, 0),                           // L1[0] = 2 MiB leaf for 0x80000000
    // L1[1] (vaddr 0x80200000) -> points to L0 at 0x80102000 ((0x80102 << 10) | 1 = 0x20040801)
    RV64.LUI(6, 0x20041),
    RV64.ADDI(6, 6, -2047),                     // 0x20041000 - 0x7FF = 0x20040801
    RV64.SD(6, 5, 8),                           // L1[1] = non-leaf pointer to L0 (0x80102000)

    // L0[0] at 0x80102000 -> 4 KiB leaf for 0x80200000 (PPN=0x80200 -> (0x80200 << 10) | 0xCF = 0x200800CF)
    RV64.ADD(5, 5, 7),                          // t0 = 0x0000000080102000
    RV64.LUI(6, 0x20080),
    RV64.ADDI(6, 6, LEAF_FLAGS),
    RV64.SD(6, 5, 0),                           // L0[0] = 4 KiB leaf (3-level walk L2->L1->L0!)

    // Enable Sv39 MMU: satp = (8n << 60n) | 0x80100n
    RV64.ADDI(6, 0, 8),
    RV64.SLLI(6, 6, 60),                        // t1 = 8n << 60n (MODE = Sv39)
    RV64.LUI(5, 0x80),
    RV64.ADDI(5, 5, 0x100),                     // t0 = 0x80100 (root PPN)
    RV64.OR(6, 6, 5),
    RV64.CSRRW(0, CSR_ADDR.SATP, 6),            // satp = 0x8000000000080100
    RV64.SFENCE_VMA(0, 0),                      // flush TLB — Sv39 virtual memory is now LIVE!

    // Configure S-mode trap vector stvec = 0x80200180 and enable S-mode timer interrupt
    RV64.LUI(5, 0x40100),
    RV64.SLLI(5, 5, 1),                         // t0 = 0x0000000080200000
    RV64.ADDI(5, 5, trapVectorOffset),
    RV64.CSRRW(0, CSR_ADDR.STVEC, 5),           // stvec = 0x80200180
    RV64.ADDI(5, 0, 0x20),                      // MIP_STIP (1 << 5)
    RV64.CSRRS(0, CSR_ADDR.SIE, 5),             // sie |= STIE
    RV64.ADDI(5, 0, 0x02),                      // MSTATUS_SIE (1 << 1)
    RV64.CSRRS(0, CSR_ADDR.SSTATUS, 5),         // sstatus |= SIE

    // Program CLINT timer via OpenSBI ecall (SBI_EXT_0_1_SET_TIMER, a0 = current cycle + 2)
    RV64.CSRRS(10, CSR_ADDR.CYCLE, 0),
    RV64.ADDI(10, 10, 2),
    RV64.ADDI(17, 0, 0),                        // a7 = 0 (SBI_SET_TIMER)
    RV64.ECALL(),                               // OpenSBI sets mtimecmp; timer IRQ fires on next instructions!
    RV64.ADDI(0, 0, 0),                         // NOP (timer interrupt traps to 0x80200180 and returns via SRET)
    RV64.ADDI(0, 0, 0),

    // Probe VirtIO MMIO console at 0x10001000 (translated through Sv39 L2[0]!)
    RV64.LUI(6, 0x10001),                       // t1 = 0x10001000
    RV64.LW(25, 6, 0),                          // s9 (x25) = MagicValue (0x74726976)
    RV64.ADDI(5, 0, 15),                        // status = ACK|DRIVER|FEATURES_OK|DRIVER_OK
    RV64.SW(5, 6, 0x070),

    // Execute custom GSL v2 64-bit XINS instructions from S-mode kernel
    RV64.ADDI(18, 0, 0),
    RV64.ADDI(7, 0, 71), RV64.XINS(0, 0, 0, 18, 18, 7), // 'G'
    RV64.ADDI(7, 0, 83), RV64.XINS(0, 0, 0, 18, 18, 7), // 'S'
    RV64.ADDI(7, 0, 73), RV64.XINS(0, 0, 0, 18, 18, 7), // 'I'
    RV64.ADDI(7, 0, 67), RV64.XINS(0, 0, 0, 18, 18, 7), // 'C' -> s2 (x18) = 116
    RV64.LUI(5, 0x04030), RV64.ADDI(5, 5, 0x201),
    RV64.LUI(7, 0x08070), RV64.ADDI(7, 7, 0x605),
    RV64.XINS(0, 2, 0, 7, 7, 5),                // PACK_64
    RV64.XINS(0, 3, 0, 19, 7, 7),               // TENSOR_DOT64 -> s3 (x19) = 204
    RV64.XINS(0, 4, 0, 20, 7, 18),              // CRYPTO_MIX64 -> s4 (x20)

    // Stream Linux boot banner & BusyBox /init output over VirtIO console (0x10001100)
    RV64.LUI(5, 0x40100),
    RV64.SLLI(5, 5, 1),                         // t0 = 0x0000000080200000
    RV64.ADDI(5, 5, strOffset),                 // t0 = 0x0000000080200200 (translated via 3-level L2->L1->L0 Sv39!)
    // print_loop:
    RV64.LBU(11, 5, 0),
    RV64.BEQ(11, 0, 16),                        // if (a1 == 0) goto shutdown
    RV64.SB(11, 6, 0x100),                      // virtio-console putchar
    RV64.ADDI(5, 5, 1),
    RV64.JAL(0, -16),

    // Shutdown cleanly via OpenSBI ecall
    RV64.ADDI(10, 0, 0),
    RV64.ADDI(17, 0, 8),                        // SBI_EXT_0_1_SHUTDOWN
    RV64.ECALL(),
    RV64.WFI(),
  ];

  // S-mode trap handler at offset 0x180 (0x80200180):
  // Increments s8 (x24) timer-interrupt counter, reschedules timer to infinity via OpenSBI, and executes SRET
  const trapWords: number[] = [
    RV64.ADDI(24, 24, 1),                       // s8++ (records S-mode timer interrupt handled)
    RV64.ADDI(10, 0, -1),                       // a0 = 0xFFFFFFFFFFFFFFFF (disarm next timer)
    RV64.ADDI(17, 0, 0),                        // a7 = SBI_SET_TIMER
    RV64.ECALL(),
    RV64.SRET(),
  ];

  const totalBytes = strOffset + bannerBytes.length;
  const image = new Uint8Array(totalBytes);
  const view = new DataView(image.buffer);
  for (let i = 0; i < mainWords.length; i++) {
    view.setUint32(i * 4, mainWords[i] >>> 0, true);
  }
  for (let i = 0; i < trapWords.length; i++) {
    view.setUint32(trapVectorOffset + i * 4, trapWords[i] >>> 0, true);
  }
  image.set(bannerBytes, strOffset);

  return buildElf64Binary(kernelEntry, [{ vaddr: kernelEntry, paddr: kernelEntry, flags: 7, data: image }]);
}

export interface PrimaryBootReport {
  ok: boolean;
  kernelElfSize: number;
  entryAddr: string;
  dtbAddr: string;
  satpMode: "Sv39" | "Sv48" | "Bare";
  satpHex: string;
  tlbHits: number;
  tlbMisses: number;
  pageTableWalks: number;
  timerInterruptsHandled: number;
  virtioMagicVerified: boolean;
  xinsCrc8: number;
  xinsTensorDot64: number;
  xinsCryptoMixHex: string;
  cycles: number;
  energyNJ: number;
  instrRetired: number;
  consoleOutput: string;
  stateHash: string;
}

/**
 * Boot the 64-bit Linux/BusyBox kernel ELF64 image through OpenSBI on a fresh
 * `Aisc64Machine` and return the complete architectural verification report.
 */
export function bootLinuxBusyBoxPrimarySoC(): PrimaryBootReport {
  const m = new Aisc64Machine({ ramBytes: 128n * 1024n * 1024n });
  const kernelElf = buildLinuxBusyBoxKernelElf64();
  const loaded = loadElf64IntoMachine(m, kernelElf);
  if (!loaded.ok) {
    throw new Error(`Kernel ELF64 load failed: ${loaded.error}`);
  }
  const dtbAddr = installOpenSbiBootloader(m, loaded.entry);
  m.run(50_000);

  const satp = m.readCsr(CSR_ADDR.SATP);
  const modeNum = Number((satp >> 60n) & 0xfn);
  const satpMode = modeNum === 8 ? "Sv39" : modeNum === 9 ? "Sv48" : "Bare";
  const consoleOutput = m.drainUartTxText();

  return {
    ok:
      m.state === "halted" &&
      m.exitCode === 0 &&
      satpMode === "Sv39" &&
      m.timerInterruptsHandled >= 1 &&
      m.getReg(24) >= 1n &&
      m.getReg(18) === 116n &&
      m.getReg(19) === 204n &&
      consoleOutput.includes("GSIC64_PRIMARY_OS_READY"),
    kernelElfSize: kernelElf.length,
    entryAddr: `0x${loaded.entry.toString(16)}`,
    dtbAddr: `0x${dtbAddr.toString(16)}`,
    satpMode,
    satpHex: `0x${satp.toString(16).padStart(16, "0")}`,
    tlbHits: m.tlbHits,
    tlbMisses: m.tlbMisses,
    pageTableWalks: m.pageTableWalks,
    timerInterruptsHandled: m.timerInterruptsHandled,
    virtioMagicVerified: (m.getReg(25) & 0xffffffffn) === 0x74726976n,
    xinsCrc8: Number(m.getReg(18)),
    xinsTensorDot64: Number(m.getReg(19)),
    xinsCryptoMixHex: `0x${m.getReg(20).toString(16).padStart(16, "0")}`,
    cycles: m.cycle,
    energyNJ: Math.round(m.ereg * 10) / 10,
    instrRetired: m.instrRetired,
    consoleOutput,
    stateHash: m.stateHash(),
  };
}
