//! GSIC-21 Iteration 23 — Standard Rust `#![no_std]` RV64GC-X Intrinsics
//!
//! Target: `rustc --target=riscv64gc-unknown-none-elf`
//! Invokes custom-0..3 (`0x0B`, `0x2B`, `0x5B`, `0x7B`) instructions synthesized
//! from GSL v2 hardware blocks, plus architectural `CYCLE` and `EREG` CSRs.

#![no_std]

pub const GSIC_UART0_BASE: usize = 0x1000_0000;
pub const GSIC_VIRTIO_CONSOLE_BASE: usize = 0x1000_1000;
pub const GSIC_VIRTIO_GSIC_XINS_BASE: usize = 0x1000_7000;
pub const GSIC_DRAM_BASE: usize = 0x8000_0000;

/// Execute `custom-0` (`0x0B`), `funct3 = 0`, `funct7 = 0`: CRC-8/MAXIM step.
#[inline(always)]
pub fn xins_crc8_64(crc: u64, byte_val: u64) -> u64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let rd: u64;
        core::arch::asm!(
            ".insn r 0x0b, 0, 0, {rd}, {rs1}, {rs2}",
            rd = lateout(reg) rd,
            rs1 = in(reg) crc,
            rs2 = in(reg) byte_val,
            options(nomem, nostack, preserves_flags)
        );
        rd
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        let mut c = (crc & 0xFF) as u32;
        let mut b = (byte_val & 0xFF) as u32;
        for _ in 0..8 {
            let mix = (c ^ b) & 1;
            c >>= 1;
            if mix != 0 {
                c ^= 0x8C;
            }
            b >>= 1;
        }
        (c & 0xFF) as u64
    }
}

/// Execute `custom-0` (`0x0B`), `funct3 = 2`, `funct7 = 0`: Pack two 32-bit words into 64-bit.
#[inline(always)]
pub fn xins_pack_64(hi32: u64, lo32: u64) -> u64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let rd: u64;
        core::arch::asm!(
            ".insn r 0x0b, 2, 0, {rd}, {rs1}, {rs2}",
            rd = lateout(reg) rd,
            rs1 = in(reg) hi32,
            rs2 = in(reg) lo32,
            options(nomem, nostack, preserves_flags)
        );
        rd
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        ((hi32 & 0xFFFF_FFFF) << 32) | (lo32 & 0xFFFF_FFFF)
    }
}

/// Execute `custom-1` (`0x2B`), `funct3 = 0`, `funct7 = 0`: 4x INT16 SIMD Tensor Dot Product.
#[inline(always)]
pub fn xins_tensor_dot64(packed_a: u64, packed_b: u64) -> i64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let rd: i64;
        core::arch::asm!(
            ".insn r 0x2b, 0, 0, {rd}, {rs1}, {rs2}",
            rd = lateout(reg) rd,
            rs1 = in(reg) packed_a,
            rs2 = in(reg) packed_b,
            options(nomem, nostack, preserves_flags)
        );
        rd
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        let mut sum: i64 = 0;
        for i in 0..4 {
            let a = ((packed_a >> (i * 16)) & 0xFFFF) as i16 as i64;
            let b = ((packed_b >> (i * 16)) & 0xFFFF) as i16 as i64;
            sum += a * b;
        }
        sum
    }
}

/// Execute `custom-2` (`0x5B`), `funct3 = 0`, `funct7 = 0`: 64-bit SplitMix64 Cryptographic Round.
#[inline(always)]
pub fn xins_crypto_mix64(state: u64, key: u64) -> u64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let rd: u64;
        core::arch::asm!(
            ".insn r 0x5b, 0, 0, {rd}, {rs1}, {rs2}",
            rd = lateout(reg) rd,
            rs1 = in(reg) state,
            rs2 = in(reg) key,
            options(nomem, nostack, preserves_flags)
        );
        rd
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        let mut z = state.wrapping_add(key).wrapping_add(0x9E37_79B9_7F4A_7C15);
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }
}

/// Read architectural `CYCLE` CSR (`0xC00`).
#[inline(always)]
pub fn rdcycle() -> u64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let c: u64;
        core::arch::asm!("csrr {c}, 0xC00", c = lateout(reg) c, options(nomem, nostack));
        c
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        0
    }
}

/// Read architectural `EREG` CSR (`0xCC0`, picojoules).
#[inline(always)]
pub fn rdereg() -> u64 {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let e: u64;
        core::arch::asm!("csrr {e}, 0xCC0", e = lateout(reg) e, options(nomem, nostack));
        e
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        0
    }
}

/// Write a single byte to the GSIC-21 VirtIO Console MMIO port (`0x10001100`).
#[inline(always)]
pub fn virtio_console_putc(b: u8) {
    #[cfg(all(target_arch = "riscv64"))]
    unsafe {
        let ptr = (GSIC_VIRTIO_CONSOLE_BASE + 0x100) as *mut u32;
        core::ptr::write_volatile(ptr, b as u32);
    }
    #[cfg(not(target_arch = "riscv64"))]
    {
        let _ = b;
    }
}
