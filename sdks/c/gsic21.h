/*
 * ============================================================================
 *  gsic21.h — the official GSIC-21 C SDK (Iteration 19 · INDUSTRY)
 * ============================================================================
 *  Same chip, same determinism, C or datacenter.
 *
 *  The C golden Machine is bit-exact with the TypeScript Machine
 *  (src/lib/gsic/simulator.ts) and the Python Machine (sdks/python) —
 *  the CROSS-LANGUAGE TWIN PROOF: same program, same image, same CYCLE,
 *  same EREG, same TX bytes, same exit code, forever.
 *
 *  Scope, honestly: the frozen AISC-1 base ISA + the PRAGATI-G1 built-in
 *  extension pack (CRC8 / SENS / PACK). GSL-defined chips run server-side
 *  over GSP-1 or in the Foundry.
 *
 *  C99, zero dependencies, no dynamic allocation inside the core.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */
#ifndef GSIC21_H
#define GSIC21_H

#include <stdint.h>
#include <stdbool.h>
#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

#define GSIC21_VERSION "1.10.0"
#define GSIC21_TOOL "gsic21-c/1.10.0"
#define GSIC21_ISA "AISC-1 v1.0 PRAGATI"

/* ---- machine geometry (frozen, mirrors isa-spec.ts) ---- */
#define GSIC_MEM_WORDS 16384
#define GSIC_MEM_ADDR_MAX 16383
#define GSIC_NUM_REGS 16
#define GSIC_UART_FIFO 1024

/* ---- assembler limits ---- */
#define GSIC_MAX_ERRORS 64
#define GSIC_MAX_SYMBOLS 2048
#define GSIC_MAX_SLOTS 32768
#define GSIC_ERR_LINE 128
#define GSIC_ERR_MSG 160

typedef struct {
    int line;
    char msg[GSIC_ERR_MSG];
} gsic_error;

typedef struct {
    int ok;
    uint32_t image[GSIC_MEM_WORDS];
    int image_len;
    int entry_addr;
    int symbols;                /* count of recorded labels (info only) */
    int error_count;
    gsic_error errors[GSIC_MAX_ERRORS];
} gsic_asm_result;

/* Assemble GASM source (base ISA + XINS numeric slots).
 * ext_names/ext_slots optionally enable symbolic XINS (e.g. "MULH" -> 0):
 * pass ext_count = 0 for none. */
gsic_asm_result *gsic_assemble(const char *source,
                               const char **ext_names, const int *ext_slots,
                               int ext_count);

/* ---- the golden machine ---- */
typedef enum {
    GSIC_IDLE = 0, GSIC_RUNNING, GSIC_HALTED, GSIC_FAULT, GSIC_BREAKPOINT
} gsic_state;

typedef struct {
    int32_t regs[GSIC_NUM_REGS];
    int32_t mem[GSIC_MEM_WORDS];
    int pc;
    bool f_z, f_n, f_c, f_v;
    int64_t cycle;
    double ereg;
    uint32_t pins_in, pins_out;
    gsic_state state;
    int exit_code;              /* -1 when none */
    char fault[GSIC_ERR_MSG];
    int64_t instr_retired;
    uint8_t tx[GSIC_UART_FIFO];
    int tx_len;
    uint8_t rx[GSIC_UART_FIFO];
    int rx_head, rx_len;
    uint32_t lcg;               /* SENS deterministic sensor state */
    /* die geometry */
    int pins_in_count, pins_out_count;
    uint32_t pins_out_mask;
} gsic_machine;

void gsic_machine_init(gsic_machine *m);          /* PRAGATI-G1 geometry */
void gsic_machine_load(gsic_machine *m, const uint32_t *image, int len, int entry);
bool gsic_machine_step(gsic_machine *m);          /* true when an instruction retired */
int64_t gsic_machine_run(gsic_machine *m, int64_t max_instr); /* returns retired */
void gsic_set_pin(gsic_machine *m, int pin, bool on);
void gsic_feed_rx(gsic_machine *m, const char *text);
int  gsic_drain_tx(gsic_machine *m, char *out, int cap); /* returns byte count */

/* PRAGATI-G1 X0 extension — reflected CRC-8 (poly 0x8C). */
uint8_t gsic_crc8(uint8_t crc, uint8_t byte);

/* ---- the frozen JSON twin contract ----
 * Runs source through assemble + machine and writes the frozen-shape JSON
 * (see cli.c): tool/ok/image/entry/state/exit/cycles/ereg/retired/tx/regs/
 * pinsOut/fault. Returns the number of bytes written (0 on overflow). */
int gsic_run_json(const char *source, const char *feed,
                  char *out, int cap);

/* Dynamically-sized JSON runner supporting initial pins_in mask.
 * Caller owns the returned heap string (free() when done). */
char *gsic_run_json_with_pins(const char *source, const char *feed,
                              uint32_t pins_in, int *out_len);

/* Disassemble one word into text (best effort, cap >= 64). */
int gsic_disassemble(uint32_t word, char *out, int cap);

#ifdef __cplusplus
}
#endif
#endif /* GSIC21_H */
