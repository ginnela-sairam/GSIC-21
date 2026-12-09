/*
 * GSIC-21 Iteration 23 — Standard C / C++ RV64GC-X Intrinsics Header
 *
 * Compatible with:
 *   - clang --target=riscv64-unknown-elf -march=rv64gc
 *   - riscv64-unknown-elf-gcc -march=rv64gc -mabi=lp64d
 *   - riscv64-linux-gnu-gcc -march=rv64gc -mabi=lp64d
 *
 * Maps standard RISC-V custom-0..3 opcodes (0x0B, 0x2B, 0x5B, 0x7B) to
 * synthesized GSIC-21 GSL v2 XINS hardware blocks, plus deterministic
 * CYCLE (0xC00) and EREG (0xCC0) CSR accounting and VirtIO / UART MMIO helpers.
 */

#ifndef GSIC_XINS_H
#define GSIC_XINS_H

#include <stdint.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

/* =========================================================================
 * 1. Architectural CSRs & MMIO Base Addresses
 * ========================================================================= */
#define GSIC_CSR_CYCLE          0xC00
#define GSIC_CSR_TIME           0xC01
#define GSIC_CSR_INSTRET        0xC02
#define GSIC_CSR_EREG           0xCC0

#define GSIC_CLINT_BASE         0x02000000ULL
#define GSIC_PLIC_BASE          0x0C000000ULL
#define GSIC_UART0_BASE         0x10000000ULL
#define GSIC_VIRTIO_CONSOLE     0x10001000ULL
#define GSIC_VIRTIO_BLK         0x10002000ULL
#define GSIC_VIRTIO_NET         0x10003000ULL
#define GSIC_VIRTIO_GPU         0x10004000ULL
#define GSIC_VIRTIO_INPUT       0x10005000ULL
#define GSIC_VIRTIO_AUDIO       0x10006000ULL
#define GSIC_VIRTIO_GSIC_XINS   0x10007000ULL
#define GSIC_DRAM_BASE          0x80000000ULL

/* =========================================================================
 * 2. Generic RV64GC-X custom-0..3 R-Type Inline Assembly Macros
 * ========================================================================= */
#if defined(__riscv) && (__riscv_xlen == 64)

#define GSIC_XINS0(funct3, funct7, rs1, rs2) ({                         \
    uint64_t __rd;                                                      \
    uint64_t __rs1 = (uint64_t)(rs1);                                   \
    uint64_t __rs2 = (uint64_t)(rs2);                                   \
    __asm__ volatile (                                                  \
        ".insn r 0x0b, %1, %2, %0, %3, %4"                              \
        : "=r"(__rd)                                                    \
        : "i"(funct3), "i"(funct7), "r"(__rs1), "r"(__rs2)              \
    );                                                                  \
    __rd;                                                               \
})

#define GSIC_XINS1(funct3, funct7, rs1, rs2) ({                         \
    uint64_t __rd;                                                      \
    uint64_t __rs1 = (uint64_t)(rs1);                                   \
    uint64_t __rs2 = (uint64_t)(rs2);                                   \
    __asm__ volatile (                                                  \
        ".insn r 0x2b, %1, %2, %0, %3, %4"                              \
        : "=r"(__rd)                                                    \
        : "i"(funct3), "i"(funct7), "r"(__rs1), "r"(__rs2)              \
    );                                                                  \
    __rd;                                                               \
})

#define GSIC_XINS2(funct3, funct7, rs1, rs2) ({                         \
    uint64_t __rd;                                                      \
    uint64_t __rs1 = (uint64_t)(rs1);                                   \
    uint64_t __rs2 = (uint64_t)(rs2);                                   \
    __asm__ volatile (                                                  \
        ".insn r 0x5b, %1, %2, %0, %3, %4"                              \
        : "=r"(__rd)                                                    \
        : "i"(funct3), "i"(funct7), "r"(__rs1), "r"(__rs2)              \
    );                                                                  \
    __rd;                                                               \
})

#define GSIC_XINS3(funct3, funct7, rs1, rs2) ({                         \
    uint64_t __rd;                                                      \
    uint64_t __rs1 = (uint64_t)(rs1);                                   \
    uint64_t __rs2 = (uint64_t)(rs2);                                   \
    __asm__ volatile (                                                  \
        ".insn r 0x7b, %1, %2, %0, %3, %4"                              \
        : "=r"(__rd)                                                    \
        : "i"(funct3), "i"(funct7), "r"(__rs1), "r"(__rs2)              \
    );                                                                  \
    __rd;                                                               \
})

static inline uint64_t gsic_rdcycle(void) {
    uint64_t val;
    __asm__ volatile ("csrr %0, 0xC00" : "=r"(val));
    return val;
}

static inline uint64_t gsic_rdereg(void) {
    uint64_t val;
    __asm__ volatile ("csrr %0, 0xCC0" : "=r"(val));
    return val;
}

#else /* Host fallback for portable unit testing on x86_64 / aarch64 */

static inline uint64_t gsic_host_crc8_maxim(uint64_t crc_in, uint64_t byte_in) {
    uint32_t crc = (uint32_t)(crc_in & 0xFFu);
    uint32_t b   = (uint32_t)(byte_in & 0xFFu);
    for (int i = 0; i < 8; i++) {
        uint32_t mix = (crc ^ b) & 1u;
        crc >>= 1;
        if (mix) crc ^= 0x8Cu;
        b >>= 1;
    }
    return (uint64_t)(crc & 0xFFu);
}

#define GSIC_XINS0(funct3, funct7, rs1, rs2) gsic_host_crc8_maxim((rs1), (rs2))
#define GSIC_XINS1(funct3, funct7, rs1, rs2) ((uint64_t)(rs1) ^ (uint64_t)(rs2))
#define GSIC_XINS2(funct3, funct7, rs1, rs2) ((uint64_t)(rs1) + (uint64_t)(rs2))
#define GSIC_XINS3(funct3, funct7, rs1, rs2) ((uint64_t)(rs1) ^ (uint64_t)(rs2))

static inline uint64_t gsic_rdcycle(void) { return 0; }
static inline uint64_t gsic_rdereg(void)  { return 0; }

#endif /* __riscv */

/* =========================================================================
 * 3. Standard Built-In GSL v2 64-Bit XINS Intrinsics
 * ========================================================================= */

/* custom-0, funct3=0, funct7=0: CRC-8/MAXIM step over 1 byte */
static inline uint64_t gsic_xins_crc8_64(uint64_t crc, uint64_t byte_val) {
    return GSIC_XINS0(0, 0, crc, byte_val);
}

/* custom-0, funct3=1, funct7=0: Hardware sensor / pin sampling */
static inline uint64_t gsic_xins_sens_64(uint64_t channel, uint64_t scale) {
    return GSIC_XINS0(1, 0, channel, scale);
}

/* custom-0, funct3=2, funct7=0: Pack two 32-bit words into 64-bit register */
static inline uint64_t gsic_xins_pack_64(uint64_t hi32, uint64_t lo32) {
    return GSIC_XINS0(2, 0, hi32, lo32);
}

/* custom-1, funct3=0, funct7=0: 4x INT16 SIMD Tensor Dot Product */
static inline int64_t gsic_xins_tensor_dot64(uint64_t packed_a, uint64_t packed_b) {
    return (int64_t)GSIC_XINS1(0, 0, packed_a, packed_b);
}

/* custom-2, funct3=0, funct7=0: 64-bit SplitMix64 Cryptographic Round */
static inline uint64_t gsic_xins_crypto_mix64(uint64_t state, uint64_t key) {
    return GSIC_XINS2(0, 0, state, key);
}

/* =========================================================================
 * 4. VirtIO Console & 16550A UART MMIO Helpers
 * ========================================================================= */
static inline void gsic_uart_putc(char c) {
    volatile uint8_t *uart = (volatile uint8_t *)(uintptr_t)GSIC_UART0_BASE;
    *uart = (uint8_t)c;
}

static inline void gsic_virtio_console_putc(char c) {
    volatile uint32_t *vcon = (volatile uint32_t *)(uintptr_t)(GSIC_VIRTIO_CONSOLE + 0x100u);
    *vcon = (uint32_t)(uint8_t)c;
}

static inline void gsic_virtio_console_puts(const char *s) {
    while (s && *s) {
        gsic_virtio_console_putc(*s++);
    }
}

#ifdef __cplusplus
}
#endif

#endif /* GSIC_XINS_H */
