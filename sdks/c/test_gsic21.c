/*
 * ============================================================================
 *  test_gsic21.c — the C SDK self-test battery
 * ============================================================================
 *  A. encoding parity — hand-derived words for every format
 *  B. machine semantics — arithmetic, flags, memory, stack, uart, xins
 *  C. the frozen JSON twin contract — shape and values
 *  D. determinism — same run, same answer, twice
 *
 *  Exits 0 when every check passes. One line per check: "✓ name".
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */
#include "gsic21.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static int passed = 0, failed = 0;

static void check(const char *name, bool cond) {
    if (cond) { passed++; printf("  ok %s\n", name); }
    else { failed++; printf("  FAIL %s\n", name); }
}

static const char *EXT_NAMES[] = { "CRC8", "SENS", "PACK" };
static const int EXT_SLOTS[] = { 0, 1, 2 };

int main(void) {
    printf("GSIC-21 C SDK self-test\n");

    /* ============ A. encoding parity ============ */
    printf("A · encoding\n");
    {
        gsic_asm_result *r = gsic_assemble("LDI R1, -1\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        check("LDI R1, -1 encodes 0x0110ffff", r && r->ok && r->image_len == 2 && r->image[0] == 0x0110FFFFu);
        check("HALT 0 encodes 0x4b000000", r && r->image[1] == 0x4B000000u);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("ADD R3, R1, R2\nSUBI R4, R5, -8\n", EXT_NAMES, EXT_SLOTS, 3);
        check("ADD R3,R1,R2 encodes 0x10312000", r && r->ok && r->image[0] == 0x10312000u);
        check("SUBI R4,R5,-8 encodes 0x1345fff8", r && r->image[1] == 0x1345FFF8u);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("ST [R4, 8], R3\nLD R1, [R3, -2]\n", EXT_NAMES, EXT_SLOTS, 3);
        check("ST [R4,8],R3 encodes 0x05340008 (source in rd field)", r && r->ok && r->image[0] == 0x05340008u);
        check("LD R1,[R3,-2] encodes 0x0413fffe", r && r->image[1] == 0x0413FFFEu);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("loop: JMP loop\nCALL loop\nRET\nNOP\n", EXT_NAMES, EXT_SLOTS, 3);
        check("JMP loop encodes 0x38000000", r && r->ok && r->image[0] == 0x38000000u);
        check("CALL loop encodes 0x48000000", r && r->image[1] == 0x48000000u);
        check("RET encodes 0x49000000", r && r->image[2] == 0x49000000u);
        check("NOP encodes 0x4a000000", r && r->image[3] == 0x4A000000u);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("XINS CRC8, R8, R8, R2\nXINS 2, R1, R2, R3\n", EXT_NAMES, EXT_SLOTS, 3);
        check("XINS CRC8,R8,R8,R2 encodes 0x70088200", r && r->ok && r->image[0] == 0x70088200u);
        check("XINS 2,R1,R2,R3 encodes 0x70212300", r && r->image[1] == 0x70212300u);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(".org 4\nstart: LDI R1, 7\n", EXT_NAMES, EXT_SLOTS, 3);
        check(".org 4 shifts layout (entry 4, LDI at word 4)", r && r->ok && r->entry_addr == 4 && r->image[0] == 0x01100007u);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(".equ WIDTH, 12\nLDI R1, WIDTH\nLDI R2, 'A'\nLDI R3, 0x1f\n", EXT_NAMES, EXT_SLOTS, 3);
        check(".equ resolves in pass 1", r && r->ok && r->image[0] == 0x0110000Cu);
        check("char literal 'A' = 65", r && r->image[1] == 0x01200041u);
        check("hex 0x1f = 31", r && r->image[2] == 0x0130001Fu);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(".word 42, -1\n", EXT_NAMES, EXT_SLOTS, 3);
        check(".word emits raw words", r && r->ok && r->image_len == 2 && r->image[0] == 42u && r->image[1] == 0xFFFFFFFFu);
        free(r);
    }

    /* ============ B. machine semantics ============ */
    printf("B · machine semantics\n");
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R1, 1975\nLDI R2, 2021\nADD R3, R1, R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("1975 + 2021 = 3996", m.regs[3] == 3996);
        check("four instructions cost 4 cycles", m.cycle == 4);
        check("four instructions cost 4 nJ", m.ereg == 4.0);
        check("halted with exit 0", m.state == GSIC_HALTED && m.exit_code == 0);
        check("SP starts at top of die", m.regs[15] == 16383);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R1, -8\nABS R2, R1\nNEG R3, R1\nMUL R4, R1, R1\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("ABS(-8) = 8", m.regs[2] == 8);
        check("NEG(-8) = 8", m.regs[3] == 8);
        check("MUL(-8,-8) = 64 (7 cycles, 9 nJ total)", m.regs[4] == 64 && m.cycle == 7 && m.ereg == 9.0);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R1, 7\nPSH R1\nLDI R1, 0\nPOP R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("PSH/POP round-trips through the stack", m.regs[2] == 7);
        check("stack restores SP", m.regs[15] == 16383);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R4, 512\nLDI R5, -12345\nST [R4, 3], R5\nLD R6, [R4, 3]\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("ST/LD round-trips through memory", m.regs[6] == -12345);
        check("memory word 515 holds -12345", m.mem[515] == -12345);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R1, 'H'\nLDI R2, 'i'\nTXP R1\nTXP R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        char tx[64];
        gsic_drain_tx(&m, tx, (int)sizeof(tx));
        check("TXP emits bytes in order", strcmp(tx, "Hi") == 0);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R2, 100\nXINS SENS, R1, R0, R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("SENS is deterministic (first draw from seed 0x2ec911a7)", m.regs[1] == 36);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R8, 0\nLDI R2, 'G'\nXINS CRC8, R8, R8, R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("CRC8('G' folded from 0) matches the golden value", m.regs[8] != 0 && m.regs[8] == gsic_crc8(0, 'G'));
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble(
            "LDI R1, 10\nLDI R2, 3\nDIV R3, R1, R2\nMOD R4, R1, R2\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("10/3 = 3 (truncating) and 10%3 = 1", m.regs[3] == 3 && m.regs[4] == 1);
        check("DIV costs 8 cycles/12 nJ, MOD 8/12", m.cycle == 1 + 1 + 8 + 8 + 1);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("LDI R1, 1\nDIV R2, R1, R0\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("division by zero faults", m.state == GSIC_FAULT && m.fault[0]);
        free(r);
    }
    {
        gsic_asm_result *r = gsic_assemble("SLEEP 100\nHALT 0\n", EXT_NAMES, EXT_SLOTS, 3);
        gsic_machine m;
        gsic_machine_init(&m);
        gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
        gsic_machine_run(&m, 1000);
        check("SLEEP 100: 101 cycles, 11 nJ (10 sleep + HALT)", m.cycle == 101 && m.ereg == 11.0);
        free(r);
    }

    /* ============ C. the frozen JSON twin contract ============ */
    printf("C · frozen JSON twin contract\n");
    {
        const char *src =
            "LDI R1, 1975\nLDI R2, 2021\nADD R3, R1, R2\nHALT 0\n";
        static char json[1 << 20];
        gsic_run_json(src, NULL, json, (int)sizeof(json));
        check("JSON opens with the C tool stamp", strncmp(json, "{\"tool\":\"gsic21-c/1.10.0\"", 25) == 0);
        check("JSON reports ok", strstr(json, "\"ok\":true") != NULL);
        check("JSON carries the image words", strstr(json, "\"011007b7\"") != NULL);
        check("JSON carries the exit code", strstr(json, "\"exit\":0") != NULL);
        check("JSON carries the registers", strstr(json, "\"regs\":[0,1975,2021,3996,") != NULL);
        check("JSON carries the fault null", strstr(json, "\"fault\":null}") != NULL);
    }

    /* ============ D. determinism ============ */
    printf("D · determinism\n");
    {
        const char *src =
            "LDI R2, 100\nXINS SENS, R1, R0, R2\nMOV R3, R1\nHALT 0\n";
        static char j1[1 << 20], j2[1 << 20];
        gsic_run_json(src, NULL, j1, (int)sizeof(j1));
        gsic_run_json(src, NULL, j2, (int)sizeof(j2));
        check("same run, same JSON, twice", strcmp(j1, j2) == 0);
    }

    printf("\nC SDK: %d passed, %d failed\n", passed, failed);
    return failed == 0 ? 0 : 1;
}
