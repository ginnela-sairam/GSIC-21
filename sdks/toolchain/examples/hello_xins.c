/*
 * GSIC-21 Standard C ELF64 Example (`hello_xins.c`)
 *
 * Compiles with standard clang or riscv64-unknown-elf-gcc:
 *   clang --target=riscv64-unknown-elf -march=rv64gc -mabi=lp64d -O2 \
 *     -ffreestanding -nostdlib -I../include -T ../gsic64.ld hello_xins.c -o hello_xins.elf
 */

#include "gsic_xins.h"

__attribute__((section(".text.boot")))
void _start(void) {
    /* 1. Compute CRC-8/MAXIM over '1' (0x31) -> 0xF7 via custom-0 XINS */
    uint64_t crc = gsic_xins_crc8_64(0x00, 0x31);

    /* 2. Pack two 32-bit words via custom-0 funct3=2 XINS */
    uint64_t packed = gsic_xins_pack_64(0xCAFEBABEULL, 0xDEADBEEFULL);

    /* 3. Execute 4x INT16 SIMD tensor dot product via custom-1 XINS */
    int64_t dot = gsic_xins_tensor_dot64(0x0002000300040005ULL, 0x0001000100010001ULL);

    /* 4. Emit result over VirtIO console */
    gsic_virtio_console_puts("GSIC-64 ELF64 C/Rust XINS OK\n");

    /* 5. Pass verification tuple in a0..a3 and invoke SBI shutdown */
    register uint64_t a0 __asm__("a0") = crc;
    register uint64_t a1 __asm__("a1") = packed;
    register uint64_t a2 __asm__("a2") = (uint64_t)dot;
    register uint64_t a7 __asm__("a7") = 8; /* SBI_EXT_0_1_SHUTDOWN */
    __asm__ volatile ("ecall" : "+r"(a0) : "r"(a1), "r"(a2), "r"(a7) : "memory");
    for (;;) {}
}
