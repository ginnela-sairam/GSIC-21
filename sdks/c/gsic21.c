/*
 * ============================================================================
 *  gsic21.c — the official GSIC-21 C SDK implementation
 * ============================================================================
 *  The AISC-1 golden Machine + GASM assembler in C99, bit-exact with the
 *  TypeScript and Python golden models (CROSS-LANGUAGE TWIN PROOF).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */
#include "gsic21.h"

#include <ctype.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

/* ============================ the ISA table ============================ */

typedef struct {
    const char *mnemonic;
    uint8_t opcode;
    char fmt;                   /* R I B X S */
    const char *operands;       /* canonical order string: e.g. "rd imm" */
    uint8_t cycles;
    uint16_t nano_joules;
} gsic_instr;

static const gsic_instr kISA[] = {
    {"LDI", 0x01, 'I', "rd imm", 1, 1},
    {"LDIH", 0x02, 'I', "rd imm", 1, 1},
    {"MOV", 0x03, 'R', "rd rs", 1, 1},
    {"LD", 0x04, 'I', "rd rs imm", 2, 2},
    {"ST", 0x05, 'I', "rs imm rt", 2, 2},
    {"PSH", 0x06, 'R', "rs", 2, 2},
    {"POP", 0x07, 'R', "rd", 2, 2},
    {"ADD", 0x10, 'R', "rd rs rt", 1, 1},
    {"ADDI", 0x11, 'I', "rd rs imm", 1, 1},
    {"SUB", 0x12, 'R', "rd rs rt", 1, 1},
    {"SUBI", 0x13, 'I', "rd rs imm", 1, 1},
    {"MUL", 0x14, 'R', "rd rs rt", 3, 5},
    {"DIV", 0x15, 'R', "rd rs rt", 8, 12},
    {"MOD", 0x16, 'R', "rd rs rt", 8, 12},
    {"INC", 0x17, 'R', "rd", 1, 1},
    {"DEC", 0x18, 'R', "rd", 1, 1},
    {"NEG", 0x19, 'R', "rd rs", 1, 1},
    {"ABS", 0x1A, 'R', "rd rs", 1, 1},
    {"AND", 0x20, 'R', "rd rs rt", 1, 1},
    {"ANDI", 0x21, 'I', "rd rs imm", 1, 1},
    {"OR", 0x22, 'R', "rd rs rt", 1, 1},
    {"ORI", 0x23, 'I', "rd rs imm", 1, 1},
    {"XOR", 0x24, 'R', "rd rs rt", 1, 1},
    {"XORI", 0x25, 'I', "rd rs imm", 1, 1},
    {"NOT", 0x26, 'R', "rd rs", 1, 1},
    {"SHL", 0x27, 'R', "rd rs rt", 1, 1},
    {"SHLI", 0x28, 'I', "rd rs imm", 1, 1},
    {"SHR", 0x29, 'R', "rd rs rt", 1, 1},
    {"SHRI", 0x2A, 'I', "rd rs imm", 1, 1},
    {"SAR", 0x2B, 'R', "rd rs rt", 1, 1},
    {"SARI", 0x2C, 'I', "rd rs imm", 1, 1},
    {"ROL", 0x2D, 'R', "rd rs rt", 1, 1},
    {"ROR", 0x2E, 'R', "rd rs rt", 1, 1},
    {"CMP", 0x30, 'R', "rs rt", 1, 1},
    {"CMPI", 0x31, 'I', "rs imm", 1, 1},
    {"TST", 0x32, 'R', "rs rt", 1, 1},
    {"JMP", 0x38, 'B', "addr", 1, 1},
    {"JZ", 0x39, 'B', "addr", 1, 1},
    {"JNZ", 0x3A, 'B', "addr", 1, 1},
    {"JGT", 0x3B, 'B', "addr", 1, 1},
    {"JLT", 0x3C, 'B', "addr", 1, 1},
    {"JGE", 0x3D, 'B', "addr", 1, 1},
    {"JLE", 0x3E, 'B', "addr", 1, 1},
    {"JCN", 0x3F, 'B', "addr", 1, 1},
    {"JNC", 0x40, 'B', "addr", 1, 1},
    {"CALL", 0x48, 'B', "addr", 2, 2},
    {"RET", 0x49, 'S', "", 2, 2},
    {"NOP", 0x4A, 'S', "", 1, 1},
    {"HALT", 0x4B, 'I', "imm", 1, 1},
    {"BRK", 0x4C, 'S', "", 1, 1},
    {"SLEEP", 0x4D, 'I', "imm", 1, 1},
    {"PINR", 0x50, 'I', "rd pin", 1, 1},
    {"PINW", 0x51, 'I', "rs pin", 1, 1},
    {"PINRB", 0x52, 'R', "rd", 1, 1},
    {"PINWB", 0x53, 'R', "rs", 1, 1},
    {"TXP", 0x58, 'R', "rs", 1, 1},
    {"RXP", 0x59, 'R', "rd", 1, 1},
    {"RDCY", 0x60, 'R', "rd", 1, 1},
    {"RDER", 0x61, 'R', "rd", 1, 1},
    {"XINS", 0x70, 'X', "xcode rd rs rt", 1, 1},
};
#define ISA_COUNT ((int)(sizeof(kISA) / sizeof(kISA[0])))

static const gsic_instr *find_mnemonic(const char *mn) {
    for (int i = 0; i < ISA_COUNT; i++)
        if (strcmp(kISA[i].mnemonic, mn) == 0) return &kISA[i];
    return NULL;
}

static const gsic_instr *find_opcode(uint8_t op) {
    for (int i = 0; i < ISA_COUNT; i++)
        if (kISA[i].opcode == op) return &kISA[i];
    return NULL;
}

static int count_operands(const char *operands) {
    if (!operands[0]) return 0;
    int n = 1;
    for (const char *p = operands; *p; p++)
        if (*p == ' ') n++;
    return n;
}

/* ========================= helpers ========================= */

static void str_copy(char *dst, int cap, const char *src) {
    int i = 0;
    for (; src[i] && i < cap - 1; i++) dst[i] = src[i];
    dst[i] = '\0';
}

static bool is_ident_start(char c) { return isalpha((unsigned char)c) || c == '_'; }
static bool is_ident_char(char c) { return isalnum((unsigned char)c) || c == '_'; }

/* ============================ the assembler ============================ */

#define MAX_SRC_LINES 8192
#define MAX_OPERANDS 8

typedef struct {
    char name[64];
    int value;
} gsic_symbol;

typedef enum { SLOT_INSTR, SLOT_WORD, SLOT_STRING, SLOT_SPACE } slot_kind;

typedef struct {
    bool is_reg;
    int reg;
    bool is_num;
    int32_t num;
    bool is_str;
    char value[256];            /* raw text */
} gsic_operand;

typedef struct {
    slot_kind kind;
    int addr, line;
    const gsic_instr *def;
    gsic_operand ops[MAX_OPERANDS];
    int op_count;
    int32_t word_value;
    char str_bytes[1024];       /* packed, NUL-terminated, 4-aligned */
    int str_len;
    int space_count;
} gsic_slot;

typedef struct {
    int line;
    char label[64];
    char mnemonic[32];
    bool has_mnemonic;
    gsic_operand ops[MAX_OPERANDS];
    int op_count;
} gsic_parsed_line;

typedef struct {
    gsic_error *errors;
    int error_count;
    gsic_symbol symbols[GSIC_MAX_SYMBOLS];
    int symbol_count;
    gsic_symbol constants[GSIC_MAX_SYMBOLS];
    int constant_count;
    gsic_slot slots[GSIC_MAX_SLOTS];
    int slot_count;
    const char **ext_names;
    const int *ext_slots;
    int ext_count;
    int addr;                   /* running address (auto-strings append here) */
} gsic_asm_ctx;

static void add_error(gsic_asm_ctx *c, int line, const char *msg) {
    if (c->error_count >= GSIC_MAX_ERRORS) return;
    c->errors[c->error_count].line = line;
    str_copy(c->errors[c->error_count].msg, GSIC_ERR_MSG, msg);
    c->error_count++;
}

static int sym_find(const gsic_symbol *tab, int n, const char *name) {
    for (int i = 0; i < n; i++)
        if (strcmp(tab[i].name, name) == 0) return i;
    return -1;
}

/* add or update; returns false when the table is full */
static bool sym_add(gsic_symbol *tab, int *n, const char *name, int value) {
    int i = sym_find(tab, *n, name);
    if (i >= 0) { tab[i].value = value; return true; }
    if (*n >= GSIC_MAX_SYMBOLS) return false;
    str_copy(tab[*n].name, 64, name);
    tab[*n].value = value;
    (*n)++;
    return true;
}

static int parse_number(const char *tok, int32_t *out) {
    if (!tok[0]) return 0;
    size_t n = strlen(tok);
    if (n >= 3 && tok[0] == '\'' && tok[n - 1] == '\'') {
        const char *inner = tok + 1;
        size_t il = n - 2;
        if (il == 2 && inner[0] == '\\') {
            switch (inner[1]) {
                case 'n': *out = 10; return 1;
                case 't': *out = 9; return 1;
                case 'r': *out = 13; return 1;
                case '\\': *out = 92; return 1;
                case '0': *out = 0; return 1;
                default: return 0;
            }
        }
        if (il == 1) { *out = (int32_t)(unsigned char)inner[0]; return 1; }
        return 0;
    }
    bool neg = tok[0] == '-';
    const char *body = neg ? tok + 1 : tok;
    if (!body[0]) return 0;
    int64_t v = 0;
    if (body[0] == '0' && (body[1] == 'x' || body[1] == 'X')) {
        if (!isxdigit((unsigned char)body[2])) return 0;
        v = (int64_t)strtoull(body + 2, NULL, 16);
    } else if (body[0] == '0' && (body[1] == 'b' || body[1] == 'B')) {
        if (body[2] != '0' && body[2] != '1') return 0;
        v = (int64_t)strtoull(body + 2, NULL, 2);
    } else {
        for (const char *p = body; *p; p++)
            if (!isdigit((unsigned char)*p)) return 0;
        v = (int64_t)strtoll(body, NULL, 10);
    }
    if (v > 0xFFFFFFFFll) return 0; /* out of 32-bit range — rejected like TS */
    *out = neg ? (int32_t)(-v) : (int32_t)v;
    return 1;
}

static void split_operands(const char *s, char out[][64], int *count, int max) {
    *count = 0;
    bool in_char = false;
    char cur[80];
    int cur_len = 0;
    for (const char *p = s; ; p++) {
        char ch = *p;
        if (ch == '\'') { in_char = !in_char; }
        if ((ch == ',' && !in_char) || ch == '\0') {
            int a = 0, b = cur_len - 1;
            while (a <= b && isspace((unsigned char)cur[a])) a++;
            while (b >= a && isspace((unsigned char)cur[b])) b--;
            if (b - a + 1 > 0 && *count < max) {
                int len = b - a + 1;
                if (len > 63) len = 63;
                memcpy(out[*count], cur + a, (size_t)len);
                out[*count][len] = '\0';
                (*count)++;
            }
            cur_len = 0;
            if (ch == '\0') break;
            continue;
        }
        if (cur_len < 79) cur[cur_len++] = ch;
    }
}

static void parse_operand_tok(const char *tok, gsic_operand *op) {
    memset(op, 0, sizeof(*op));
    str_copy(op->value, 256, tok);
    if ((tok[0] == 'R' || tok[0] == 'r') && isdigit((unsigned char)tok[1])) {
        if (tok[2] == '\0' || (isdigit((unsigned char)tok[2]) && tok[3] == '\0')) {
            int v = atoi(tok + 1);
            if (v >= 0 && v <= 15) { op->is_reg = true; op->reg = v; return; }
        }
    }
    if (parse_number(tok, &op->num)) { op->is_num = true; return; }
    if (tok[0] == '"') {
        size_t n = strlen(tok);
        if (n >= 2 && tok[n - 1] == '"') { op->is_str = true; return; }
    }
    /* identifier (label / constant / extension name) — validated by shape */
}

static int parse_line(const char *raw, gsic_parsed_line *pl) {
    memset(pl, 0, sizeof(*pl));
    /* strip comment (quote-aware for char literals) */
    char nc[600];
    int nlen = 0;
    bool in_char = false;
    for (const char *p = raw; *p; p++) {
        if (*p == '\'') { in_char = !in_char; if (nlen < 599) nc[nlen++] = *p; continue; }
        if (!in_char && *p == ';') break;
        if (!in_char && *p == '/' && p[1] == '/') break;
        if (nlen < 599) nc[nlen++] = *p;
    }
    nc[nlen] = '\0';
    char *s = nc;
    while (*s && isspace((unsigned char)*s)) s++;
    char *e = s + strlen(s) - 1;
    while (e >= s && isspace((unsigned char)*e)) *e-- = '\0';
    if (!*s) return 0;

    /* normalize memory-operand forms:
     *   Form A: ST [R4, 8], R3  ->  ST R4, 8, R3
     *   Form B: LD R1, [R3, 8]  ->  LD R1, R3, 8            */
    char norm[600];
    if (s[0] != '[' && strchr(s, '[')) {
        const char *lb = strchr(s, '[');
        const char *rb = strchr(lb, ']');
        if (rb) {
            const char *comma = strchr(rb, ',');
            if (comma && comma[1]) {
                /* Form A: MNEM[sp][inner], rest — find the mnemonic token */
                char mn[40];
                const char *me = lb;
                while (me > s && isspace((unsigned char)me[-1])) me--;
                while (me > s && !isspace((unsigned char)me[-1])) me--;
                size_t mnl = (size_t)(lb - me);
                if (mnl > 0 && mnl < 40) {
                    memcpy(mn, me, mnl);
                    mn[mnl] = '\0';
                    char inner[160];
                    size_t il = (size_t)(rb - lb - 1);
                    if (il < 160) {
                        memcpy(inner, lb + 1, il); inner[il] = '\0';
                        snprintf(norm, sizeof(norm), "%s %s, %s", mn, inner, comma + 1);
                        s = norm;
                    }
                }
            } else if (rb[1] == '\0') {
                /* Form B: MNEM op, [inner] */
                const char *comma = strchr(s, ',');
                if (comma && comma < lb) {
                    char head[300];
                    size_t hl = (size_t)(comma - s);
                    if (hl < 300) {
                        memcpy(head, s, hl); head[hl] = '\0';
                        char *sp = head;
                        while (*sp && !isspace((unsigned char)*sp)) sp++;
                        if (*sp) {
                            *sp++ = '\0';
                            while (*sp && isspace((unsigned char)*sp)) sp++;
                            char inner[160];
                            size_t il = (size_t)(rb - lb - 1);
                            if (il < 160) {
                                memcpy(inner, lb + 1, il); inner[il] = '\0';
                                snprintf(norm, sizeof(norm), "%s %s, %s", head, sp, inner);
                                s = norm;
                            }
                        }
                    }
                }
            }
        }
    }

    /* label: IDENT ':' rest */
    char *rest = s;
    if (is_ident_start(s[0])) {
        const char *q = s;
        while (is_ident_char(*q)) q++;
        if (*q == ':') {
            size_t ll = (size_t)(q - s);
            if (ll < 64) {
                memcpy(pl->label, s, ll);
                pl->label[ll] = '\0';
            }
            rest = (char *)q + 1;
            while (*rest && isspace((unsigned char)*rest)) rest++;
        }
    }
    if (!*rest) return pl->label[0] ? 1 : 0;

    /* mnemonic */
    const char *p = rest;
    int ml = 0;
    while (*p && !isspace((unsigned char)*p) && ml < 31) pl->mnemonic[ml++] = *p++;
    pl->mnemonic[ml] = '\0';
    for (char *q = pl->mnemonic; *q; q++) *q = (char)toupper((unsigned char)*q);
    pl->has_mnemonic = ml > 0;

    while (*p && isspace((unsigned char)*p)) p++;
    if (!*p) return 1; /* mnemonic only (or label + mnemonic) */

    char parts[MAX_OPERANDS][64];
    int np = 0;
    split_operands(p, parts, &np, MAX_OPERANDS);
    pl->op_count = np;
    for (int i = 0; i < np; i++) parse_operand_tok(parts[i], &pl->ops[i]);
    return 1;
}

static void pack_string(const char *text, gsic_slot *slot) {
    int n = 0;
    for (const char *q = text; *q && n < 1016; q++) slot->str_bytes[n++] = *q;
    slot->str_bytes[n++] = 0;
    while (n % 4 != 0) slot->str_bytes[n++] = 0;
    slot->str_len = n;
}

static void unescape_into(const char *quoted, char *out, int cap) {
    /* quoted includes the surrounding quotes */
    int o = 0;
    for (const char *q = quoted + 1; *q && q[1] && o < cap - 1; q++) {
        if (*q == '\\' && q[1]) {
            q++;
            switch (*q) {
                case 'n': out[o++] = '\n'; break;
                case 't': out[o++] = '\t'; break;
                case '"': out[o++] = '"'; break;
                case '\\': out[o++] = '\\'; break;
                default: out[o++] = *q; break;
            }
        } else out[o++] = *q;
    }
    out[o] = '\0';
}

/* pass-1 constant resolution (constants only — no forward labels, TS parity) */
static bool resolve_const(gsic_asm_ctx *c, const gsic_operand *op, int32_t *out) {
    if (op->is_num) { *out = op->num; return true; }
    int i = sym_find(c->constants, c->constant_count, op->value);
    if (i >= 0) { *out = c->constants[i].value; return true; }
    return false;
}

/* pass-2 value resolution (labels + constants + auto-strings) */
static bool resolve_value(gsic_asm_ctx *c, const gsic_operand *op, int line, int32_t *out);

static bool append_string_slot(gsic_asm_ctx *c, const char *quoted, int line, int *addr_out) {
    if (c->slot_count >= GSIC_MAX_SLOTS) return false;
    char text[512];
    unescape_into(quoted, text, (int)sizeof(text));
    gsic_slot *slot = &c->slots[c->slot_count++];
    memset(slot, 0, sizeof(*slot));
    slot->kind = SLOT_STRING;
    slot->line = line;
    slot->addr = c->addr;
    pack_string(text, slot);
    *addr_out = c->addr;
    c->addr += slot->str_len / 4;
    return true;
}

static bool resolve_value(gsic_asm_ctx *c, const gsic_operand *op, int line, int32_t *out) {
    if (op->is_num) { *out = op->num; return true; }
    if (op->is_reg) { *out = op->reg; return true; }
    if (op->is_str) {
        char key[300];
        snprintf(key, sizeof(key), "__str:%s", op->value);
        int i = sym_find(c->symbols, c->symbol_count, key);
        if (i >= 0) { *out = c->symbols[i].value; return true; }
        int a;
        if (!append_string_slot(c, op->value, line, &a)) return false;
        sym_add(c->symbols, &c->symbol_count, key, a);
        *out = a;
        return true;
    }
    int i = sym_find(c->symbols, c->symbol_count, op->value);
    if (i >= 0) { *out = c->symbols[i].value; return true; }
    i = sym_find(c->constants, c->constant_count, op->value);
    if (i >= 0) { *out = c->constants[i].value; return true; }
    char msg[GSIC_ERR_MSG];
    snprintf(msg, sizeof(msg), "Undefined symbol '%.100s'.", op->value);
    add_error(c, line, msg);
    return false;
}

static void reg_or_error(gsic_asm_ctx *c, const gsic_operand *op, int line, int *reg) {
    if (op->is_reg) { *reg = op->reg; return; }
    char msg[GSIC_ERR_MSG];
    snprintf(msg, sizeof(msg), "Expected a register (R0..R15), got '%.100s'.", op->value);
    add_error(c, line, msg);
}

static bool encode_instruction(gsic_asm_ctx *c, const gsic_instr *def,
                               const gsic_operand *ops, int line, uint32_t *out) {
    uint32_t base = (uint32_t)def->opcode << 24;
    int rd = 0, rs = 0, rt = 0, imm = 0;
    int nops = count_operands(def->operands);
    int32_t v;

    switch (def->fmt) {
        case 'R': {
            const char *q = def->operands;
            for (int i = 0; i < nops; i++) {
                if (strncmp(q, "rd", 2) == 0) reg_or_error(c, &ops[i], line, &rd);
                else if (strncmp(q, "rs", 2) == 0) reg_or_error(c, &ops[i], line, &rs);
                else reg_or_error(c, &ops[i], line, &rt);
                q = strchr(q, ' ') + 1;
            }
            *out = base | ((uint32_t)rd << 20) | ((uint32_t)rs << 16) | ((uint32_t)rt << 12);
            return true;
        }
        case 'I': {
            if (strcmp(def->mnemonic, "ST") == 0) {
                reg_or_error(c, &ops[0], line, &rs);
                if (!resolve_value(c, &ops[1], line, &v)) return false;
                if (v < -32768 || v > 65535) { add_error(c, line, "Immediate out of 16-bit range."); return false; }
                imm = (int)(uint16_t)v;
                reg_or_error(c, &ops[2], line, &rd); /* source register lives in the rd field */
            } else if (strcmp(def->mnemonic, "CMPI") == 0) {
                reg_or_error(c, &ops[0], line, &rs);
                if (!resolve_value(c, &ops[1], line, &v)) return false;
                if (v < -32768 || v > 65535) { add_error(c, line, "Immediate out of 16-bit range."); return false; }
                imm = (int)(uint16_t)v;
            } else if (nops == 2 && strncmp(def->operands + 3, "pin", 3) == 0) {
                if (def->operands[0] == 'r' && def->operands[1] == 'd') reg_or_error(c, &ops[0], line, &rd);
                else reg_or_error(c, &ops[0], line, &rs);
                if (!resolve_value(c, &ops[1], line, &v)) return false;
                if (v < 0 || v > 31) { add_error(c, line, "Pin index must be 0..31."); return false; }
                imm = (int)v;
            } else if (nops == 2) { /* rd, imm */
                reg_or_error(c, &ops[0], line, &rd);
                if (!resolve_value(c, &ops[1], line, &v)) return false;
                if (v < -32768 || v > 65535) { add_error(c, line, "Immediate out of 16-bit range."); return false; }
                imm = (int)(uint16_t)v;
            } else if (nops == 1) { /* imm only: HALT / SLEEP */
                if (!resolve_value(c, &ops[0], line, &v)) return false;
                imm = (int)(uint16_t)v;
            } else { /* rd, rs, imm */
                reg_or_error(c, &ops[0], line, &rd);
                reg_or_error(c, &ops[1], line, &rs);
                if (!resolve_value(c, &ops[2], line, &v)) return false;
                if (v < -32768 || v > 65535) { add_error(c, line, "Immediate out of 16-bit range."); return false; }
                imm = (int)(uint16_t)v;
            }
            *out = base | ((uint32_t)rd << 20) | ((uint32_t)rs << 16) | (uint32_t)imm;
            return true;
        }
        case 'B': {
            if (!resolve_value(c, &ops[0], line, &v)) return false;
            if (v < 0 || v > GSIC_MEM_ADDR_MAX) { add_error(c, line, "Address outside 0..16383."); return false; }
            *out = base | (uint32_t)v;
            return true;
        }
        case 'X': {
            if (!ops[0].is_num && !ops[0].is_reg && !ops[0].is_str && ops[0].value[0]) {
                int found = -1;
                for (int i = 0; i < c->ext_count; i++)
                    if (strcmp(c->ext_names[i], ops[0].value) == 0) { found = c->ext_slots[i]; break; }
                if (found < 0) {
                    char msg[GSIC_ERR_MSG];
                    snprintf(msg, sizeof(msg), "Unknown extension '%.60s'.", ops[0].value);
                    add_error(c, line, msg);
                    return false;
                }
                imm = found;
            } else {
                if (!resolve_value(c, &ops[0], line, &v)) return false;
                if (v < 0 || v > 15) { add_error(c, line, "Extension opcode must be 0..15."); return false; }
                imm = (int)v;
            }
            reg_or_error(c, &ops[1], line, &rd);
            reg_or_error(c, &ops[2], line, &rs);
            reg_or_error(c, &ops[3], line, &rt);
            *out = base | ((uint32_t)imm << 20) | ((uint32_t)rd << 16) | ((uint32_t)rs << 12) | ((uint32_t)rt << 8);
            return true;
        }
        default:
            *out = base;
            return true;
    }
}

gsic_asm_result *gsic_assemble(const char *source,
                               const char **ext_names, const int *ext_slots,
                               int ext_count) {
    gsic_asm_result *res = calloc(1, sizeof(gsic_asm_result));
    if (!res) return NULL;

    gsic_asm_ctx *ctxp = calloc(1, sizeof(gsic_asm_ctx));
    if (!ctxp) { free(res); return NULL; }
    gsic_asm_ctx *const c = ctxp;
    c->errors = res->errors;
    c->ext_names = ext_names;
    c->ext_slots = ext_slots;
    c->ext_count = ext_count;

    int addr = 0, min_addr = -1;
    int line_no = 0;
    const char *p = source;
    int max_touch = -1;         /* highest addressed word we EMIT to */

    while (*p) {
        line_no++;
        const char *nl = strchr(p, '\n');
        size_t len = nl ? (size_t)(nl - p) : strlen(p);
        char raw[1024];
        if (len > 1023) len = 1023;
        memcpy(raw, p, len);
        raw[len] = '\0';
        p = nl ? nl + 1 : p + strlen(p);

        gsic_parsed_line pl;
        if (!parse_line(raw, &pl)) continue;
        if (!pl.has_mnemonic) {
            if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
            continue;
        }

        const char *mn = pl.mnemonic;

        if (strcmp(mn, ".ORG") == 0) {
            int32_t v;
            if (pl.op_count != 1 || !resolve_const(c, &pl.ops[0], &v) ||
                v < 0 || v > GSIC_MEM_ADDR_MAX) {
                add_error(c, line_no, ".org needs a word address between 0 and 16383.");
            } else if (min_addr >= 0 && v < addr) {
                add_error(c, line_no, ".org overlaps previous section.");
            } else {
                addr = (int)v;
            }
            if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
            continue;
        }
        if (strcmp(mn, ".EQU") == 0) {
            int32_t v;
            if (pl.op_count != 2 || !pl.ops[0].value[0] || !is_ident_start(pl.ops[0].value[0]) ||
                !resolve_const(c, &pl.ops[1], &v)) {
                add_error(c, line_no, ".equ needs a name and a numeric value:  .equ NAME, 42");
            } else {
                sym_add(c->constants, &c->constant_count, pl.ops[0].value, v);
            }
            continue;
        }

        if (min_addr < 0) min_addr = addr;

        if (strcmp(mn, ".WORD") == 0) {
            if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
            for (int i = 0; i < pl.op_count; i++) {
                int32_t v;
                if (!resolve_const(c, &pl.ops[i], &v)) {
                    char msg[GSIC_ERR_MSG];
                    snprintf(msg, sizeof(msg), "Unknown symbol '%.100s'.", pl.ops[i].value);
                    add_error(c, line_no, msg);
                    continue;
                }
                /* every int32 value is a legal .word (TS range -2^31..2^32-1
                 * wraps to identical encodings through uint32_t) */
                if (c->slot_count >= GSIC_MAX_SLOTS) break;
                gsic_slot *slot = &c->slots[c->slot_count++];
                memset(slot, 0, sizeof(*slot));
                slot->kind = SLOT_WORD;
                slot->addr = addr++;
                slot->line = line_no;
                slot->word_value = v;
            }
            if (pl.op_count == 0) add_error(c, line_no, ".word needs at least one value.");
            continue;
        }
        if (strcmp(mn, ".STRING") == 0) {
            char quoted[512];
            quoted[0] = '\0';
            for (int i = 0; i < pl.op_count; i++)
                if (pl.ops[i].is_str) { str_copy(quoted, 512, pl.ops[i].value); break; }
            if (!quoted[0]) {
                add_error(c, line_no, ".string needs a double-quoted string.");
            } else {
                if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
                c->addr = addr;
                int a;
                if (append_string_slot(c, quoted, line_no, &a)) addr = c->addr;
            }
            continue;
        }
        if (strcmp(mn, ".SPACE") == 0) {
            if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
            int32_t v;
            if (pl.op_count != 1 || !resolve_const(c, &pl.ops[0], &v) || v < 0) {
                add_error(c, line_no, ".space needs a non-negative word count.");
            } else {
                if (c->slot_count < GSIC_MAX_SLOTS) {
                    gsic_slot *slot = &c->slots[c->slot_count++];
                    memset(slot, 0, sizeof(*slot));
                    slot->kind = SLOT_SPACE;
                    slot->addr = addr;
                    slot->line = line_no;
                    slot->space_count = (int)v;
                }
                addr += (int)v;
            }
            continue;
        }

        const gsic_instr *def = find_mnemonic(mn);
        if (!def) {
            char msg[GSIC_ERR_MSG];
            snprintf(msg, sizeof(msg), "Unknown instruction or directive '%s'.", mn);
            add_error(c, line_no, msg);
            continue;
        }
        if (pl.op_count != count_operands(def->operands)) {
            char msg[GSIC_ERR_MSG];
            snprintf(msg, sizeof(msg), "%s expects %d operand(s), got %d.",
                     def->mnemonic, count_operands(def->operands), pl.op_count);
            add_error(c, line_no, msg);
            continue;
        }
        if (pl.label[0]) sym_add(c->symbols, &c->symbol_count, pl.label, addr);
        if (c->slot_count >= GSIC_MAX_SLOTS) break;
        gsic_slot *slot = &c->slots[c->slot_count++];
        memset(slot, 0, sizeof(*slot));
        slot->kind = SLOT_INSTR;
        slot->addr = addr++;
        slot->line = line_no;
        slot->def = def;
        slot->op_count = pl.op_count;
        for (int i = 0; i < pl.op_count && i < MAX_OPERANDS; i++) slot->ops[i] = pl.ops[i];

        if (addr > GSIC_MEM_ADDR_MAX + 1) {
            add_error(c, line_no, "Program exceeds cloud-die memory (16384 words).");
            break;
        }
    }

    /* labels that never landed on content point at the end address */
    for (int i = 0; i < c->symbol_count; i++)
        if (c->symbols[i].value == -1) c->symbols[i].value = addr;

    /* ---- pass 2: encode ---- */
    c->addr = addr;
    int entry = min_addr < 0 ? 0 : min_addr;
    res->entry_addr = entry;

    for (int si = 0; si < c->slot_count; si++) {
        gsic_slot *slot = &c->slots[si];
        int a = slot->addr - entry;
        if (slot->kind == SLOT_INSTR) {
            uint32_t word;
            if (encode_instruction(c, slot->def, slot->ops, slot->line, &word)) {
                if (a >= 0 && a < GSIC_MEM_WORDS) { res->image[a] = word; if (a > max_touch) max_touch = a; }
            }
        } else if (slot->kind == SLOT_WORD) {
            if (a >= 0 && a < GSIC_MEM_WORDS) { res->image[a] = (uint32_t)slot->word_value; if (a > max_touch) max_touch = a; }
        } else if (slot->kind == SLOT_STRING) {
            for (int i = 0; i < slot->str_len; i += 4) {
                uint32_t w = (uint8_t)slot->str_bytes[i]
                           | ((uint32_t)(uint8_t)slot->str_bytes[i + 1] << 8)
                           | ((uint32_t)(uint8_t)slot->str_bytes[i + 2] << 16)
                           | ((uint32_t)(uint8_t)slot->str_bytes[i + 3] << 24);
                int ia = a + i / 4;
                if (ia >= 0 && ia < GSIC_MEM_WORDS) { res->image[ia] = w; if (ia > max_touch) max_touch = ia; }
            }
        } else {
            for (int i = 0; i < slot->space_count; i++) {
                int ia = a + i;
                if (ia >= 0 && ia < GSIC_MEM_WORDS) { res->image[ia] = 0; if (ia > max_touch) max_touch = ia; }
            }
        }
    }

    res->image_len = (max_touch < 0) ? 0 : max_touch + 1;
    res->error_count = c->error_count;
    res->symbols = c->symbol_count;
    res->ok = (c->error_count == 0) && res->image_len > 0;
    free(ctxp);
    return res;
}

/* ============================ the machine ============================ */

uint8_t gsic_crc8(uint8_t crc, uint8_t byte) {
    for (int i = 0; i < 8; i++) {
        uint8_t mix = (uint8_t)((crc ^ byte) & 1);
        crc >>= 1;
        if (mix) crc ^= 0x8C;
        byte >>= 1;
    }
    return crc;
}

void gsic_machine_init(gsic_machine *m) {
    memset(m, 0, sizeof(*m));
    m->exit_code = -1;
    m->pins_in_count = 32;
    m->pins_out_count = 32;
    m->pins_out_mask = 0xFFFFFFFFu;
    m->lcg = 0x2EC911A7u;
    m->state = GSIC_IDLE;
}

void gsic_machine_load(gsic_machine *m, const uint32_t *image, int len, int entry) {
    memset(m->regs, 0, sizeof(m->regs));
    memset(m->mem, 0, sizeof(m->mem));
    m->pc = entry & GSIC_MEM_ADDR_MAX;
    m->f_z = m->f_n = m->f_c = m->f_v = false;
    m->cycle = 0;
    m->ereg = 0.0;
    m->pins_in = 0;
    m->pins_out = 0;
    m->tx_len = 0;
    m->rx_head = m->rx_len = 0;
    m->state = len > 0 ? GSIC_RUNNING : GSIC_IDLE;
    m->exit_code = -1;
    m->fault[0] = '\0';
    m->instr_retired = 0;
    m->lcg = 0x2EC911A7u;
    m->regs[15] = GSIC_MEM_ADDR_MAX; /* SP convention — top of the die */
    for (int i = 0; i < len && i < GSIC_MEM_WORDS; i++)
        m->mem[(entry + i) & GSIC_MEM_ADDR_MAX] = (int32_t)image[i];
}

void gsic_set_pin(gsic_machine *m, int pin, bool on) {
    if (pin < 0 || pin >= m->pins_in_count) return;
    if (on) m->pins_in |= 1u << pin;
    else m->pins_in &= ~(1u << pin);
}

void gsic_feed_rx(gsic_machine *m, const char *text) {
    for (const char *q = text; *q; q++) {
        if (m->rx_len >= GSIC_UART_FIFO) {
            m->rx_head = (m->rx_head + 1) % GSIC_UART_FIFO;
            m->rx_len--;
        }
        m->rx[(m->rx_head + m->rx_len) % GSIC_UART_FIFO] = (uint8_t)*q;
        m->rx_len++;
    }
}

int gsic_drain_tx(gsic_machine *m, char *out, int cap) {
    int n = m->tx_len < cap - 1 ? m->tx_len : cap - 1;
    for (int i = 0; i < n; i++) out[i] = (char)m->tx[i];
    out[n] = '\0';
    m->tx_len = 0;
    return n;
}

static void set_zn(gsic_machine *m, int32_t v) {
    m->f_z = v == 0;
    m->f_n = v < 0;
}

static void fault_at(gsic_machine *m, int pc, const char *msg) {
    m->state = GSIC_FAULT;
    str_copy(m->fault, GSIC_ERR_MSG, msg);
    m->pc = pc;
}

bool gsic_machine_step(gsic_machine *m) {
    if (m->state != GSIC_RUNNING) return false;

    uint32_t word = (uint32_t)m->mem[m->pc & GSIC_MEM_ADDR_MAX];
    uint8_t opcode = (uint8_t)(word >> 24);
    int pc0 = m->pc;
    m->pc = (m->pc + 1) & GSIC_MEM_ADDR_MAX;

    const gsic_instr *def = find_opcode(opcode);
    if (!def) {
        char msg[GSIC_ERR_MSG];
        snprintf(msg, sizeof(msg), "Illegal opcode 0x%02x at word address %d.", opcode, pc0);
        fault_at(m, pc0, msg);
        return false;
    }

    int f_rd = (int)((word >> 20) & 0xF);
    int f_rs = (int)((word >> 16) & 0xF);
    int f_rt = (int)((word >> 12) & 0xF);
    uint32_t imm_raw = word & 0xFFFF;
    int32_t simm = (imm_raw >= 0x8000) ? (int32_t)(imm_raw - 0x10000) : (int32_t)imm_raw;
    int xcode = (int)((word >> 20) & 0xF);
    int x_rd = (int)((word >> 16) & 0xF);
    int x_rs = (int)((word >> 12) & 0xF);
    int x_rt = (int)((word >> 8) & 0xF);

    int cycles = def->cycles;
    double energy = (double)def->nano_joules;
    int32_t *R = m->regs;
    uint32_t ua, ub, ur;
    bool zn_cv = false;         /* logic ops: set Z/N, clear C/V at the end */

#define ADD_FLAGS(a, b) do { \
        ua = (uint32_t)(int32_t)(a); ub = (uint32_t)(int32_t)(b); ur = ua + ub; \
        m->f_c = ur < ua; \
        m->f_v = ((~(ua ^ ub)) & (ua ^ ur) & 0x80000000u) != 0; \
        R[f_rd] = (int32_t)ur; set_zn(m, R[f_rd]); \
    } while (0)

#define SUB_FLAGS_WR(a, b) do { \
        ua = (uint32_t)(int32_t)(a); ub = (uint32_t)(int32_t)(b); ur = ua - ub; \
        m->f_c = ua < ub; \
        m->f_v = ((ua ^ ub) & (ua ^ ur) & 0x80000000u) != 0; \
        R[f_rd] = (int32_t)ur; set_zn(m, R[f_rd]); \
    } while (0)

#define SUB_FLAGS_ONLY(a, b) do { \
        ua = (uint32_t)(int32_t)(a); ub = (uint32_t)(int32_t)(b); ur = ua - ub; \
        m->f_c = ua < ub; \
        m->f_v = ((ua ^ ub) & (ua ^ ur) & 0x80000000u) != 0; \
        set_zn(m, (int32_t)ur); \
    } while (0)

    const char *mn = def->mnemonic;
    bool done_early = false;

    if (strcmp(mn, "LDI") == 0) R[f_rd] = simm;
    else if (strcmp(mn, "LDIH") == 0) R[f_rd] = (int32_t)((((uint32_t)simm & 0xFFFFu) << 16) | ((uint32_t)R[f_rd] & 0xFFFFu));
    else if (strcmp(mn, "MOV") == 0) R[f_rd] = R[f_rs];
    else if (strcmp(mn, "LD") == 0) {
        int32_t a = (int32_t)((uint32_t)R[f_rs] + (uint32_t)simm);
        if (a < 0 || a > GSIC_MEM_ADDR_MAX) { fault_at(m, pc0, "Memory address out of range."); return false; }
        R[f_rd] = m->mem[a];
    } else if (strcmp(mn, "ST") == 0) {
        int32_t a = (int32_t)((uint32_t)R[f_rs] + (uint32_t)simm);
        if (a < 0 || a > GSIC_MEM_ADDR_MAX) { fault_at(m, pc0, "Memory address out of range."); return false; }
        m->mem[a] = R[f_rd];
    } else if (strcmp(mn, "PSH") == 0) {
        int32_t sp = (int32_t)((uint32_t)R[15] - 1u);
        if (sp < 0) { fault_at(m, pc0, "Stack overflow (SP below word 0)."); return false; }
        R[15] = sp;
        m->mem[sp] = R[f_rs];
    } else if (strcmp(mn, "POP") == 0) {
        int32_t sp = R[15];
        if (sp > GSIC_MEM_ADDR_MAX) { fault_at(m, pc0, "Stack underflow (POP with empty stack)."); return false; }
        R[f_rd] = m->mem[sp];
        R[15] = (int32_t)((uint32_t)(sp + 1) & GSIC_MEM_ADDR_MAX);
    }
    else if (strcmp(mn, "ADD") == 0) ADD_FLAGS(R[f_rs], R[f_rt]);
    else if (strcmp(mn, "ADDI") == 0) ADD_FLAGS(R[f_rs], simm);
    else if (strcmp(mn, "SUB") == 0) SUB_FLAGS_WR(R[f_rs], R[f_rt]);
    else if (strcmp(mn, "SUBI") == 0) SUB_FLAGS_WR(R[f_rs], simm);
    else if (strcmp(mn, "MUL") == 0) {
        int32_t r = (int32_t)((uint64_t)(uint32_t)R[f_rs] * (uint64_t)(uint32_t)R[f_rt]);
        set_zn(m, r); m->f_c = false; m->f_v = false; R[f_rd] = r;
    } else if (strcmp(mn, "DIV") == 0 || strcmp(mn, "MOD") == 0) {
        int32_t d = R[f_rt];
        if (d == 0) { fault_at(m, pc0, mn[0] == 'D' ? "Division by zero (FAULT)." : "Modulo by zero (FAULT)."); return false; }
        int32_t r;
        if (R[f_rs] == INT32_MIN && d == -1) r = (mn[0] == 'D') ? INT32_MIN : 0;
        else r = (mn[0] == 'D') ? R[f_rs] / d : R[f_rs] % d;
        set_zn(m, r); m->f_c = false; m->f_v = false; R[f_rd] = r;
    }
    else if (strcmp(mn, "INC") == 0) ADD_FLAGS(R[f_rd], 1);
    else if (strcmp(mn, "DEC") == 0) SUB_FLAGS_WR(R[f_rd], 1);
    else if (strcmp(mn, "NEG") == 0) SUB_FLAGS_WR(0, R[f_rs]);
    else if (strcmp(mn, "ABS") == 0) {
        int32_t v = R[f_rs];
        R[f_rd] = (v < 0 && v != INT32_MIN) ? -v : v;
        set_zn(m, R[f_rd]);
    }
    else if (strcmp(mn, "AND") == 0) { R[f_rd] = (int32_t)((uint32_t)R[f_rs] & (uint32_t)R[f_rt]); zn_cv = true; }
    else if (strcmp(mn, "ANDI") == 0) { R[f_rd] = (int32_t)((uint32_t)R[f_rs] & ((uint32_t)simm & 0xFFFFu)); zn_cv = true; }
    else if (strcmp(mn, "OR") == 0)  { R[f_rd] = (int32_t)((uint32_t)R[f_rs] | (uint32_t)R[f_rt]); zn_cv = true; }
    else if (strcmp(mn, "ORI") == 0)  { R[f_rd] = (int32_t)((uint32_t)R[f_rs] | ((uint32_t)simm & 0xFFFFu)); zn_cv = true; }
    else if (strcmp(mn, "XOR") == 0) { R[f_rd] = (int32_t)((uint32_t)R[f_rs] ^ (uint32_t)R[f_rt]); zn_cv = true; }
    else if (strcmp(mn, "XORI") == 0) { R[f_rd] = (int32_t)((uint32_t)R[f_rs] ^ ((uint32_t)simm & 0xFFFFu)); zn_cv = true; }
    else if (strcmp(mn, "NOT") == 0) { R[f_rd] = (int32_t)(~(uint32_t)R[f_rs]); zn_cv = true; }
    else if (strcmp(mn, "SHL") == 0 || strcmp(mn, "SHLI") == 0) {
        int s = (mn[3] == 'I') ? (int)(imm_raw & 31) : (R[f_rt] & 31);
        m->f_c = s > 0 ? ((((uint32_t)R[f_rs]) >> (32 - s)) & 1u) == 1u : false;
        R[f_rd] = (int32_t)(((uint32_t)R[f_rs]) << s);
        set_zn(m, R[f_rd]); m->f_v = false;
    }
    else if (strcmp(mn, "SHR") == 0 || strcmp(mn, "SHRI") == 0) {
        int s = (mn[3] == 'I') ? (int)(imm_raw & 31) : (R[f_rt] & 31);
        m->f_c = s > 0 ? ((((uint32_t)R[f_rs]) >> (s - 1)) & 1u) == 1u : false;
        R[f_rd] = (int32_t)(((uint32_t)R[f_rs]) >> s);
        set_zn(m, R[f_rd]); m->f_v = false;
    }
    else if (strcmp(mn, "SAR") == 0 || strcmp(mn, "SARI") == 0) {
        int s = (mn[3] == 'I') ? (int)(imm_raw & 31) : (R[f_rt] & 31);
        m->f_c = s > 0 ? (((int64_t)R[f_rs] >> (s - 1)) & 1) == 1 : false;
        R[f_rd] = (int32_t)((int64_t)R[f_rs] >> s);
        set_zn(m, R[f_rd]); m->f_v = false;
    }
    else if (strcmp(mn, "ROL") == 0) {
        int s = R[f_rt] & 31;
        uint32_t x = (uint32_t)R[f_rs];
        R[f_rd] = s == 0 ? (int32_t)x : (int32_t)((x << s) | (x >> (32 - s)));
        set_zn(m, R[f_rd]); m->f_c = false; m->f_v = false;
    }
    else if (strcmp(mn, "ROR") == 0) {
        int s = R[f_rt] & 31;
        uint32_t x = (uint32_t)R[f_rs];
        R[f_rd] = s == 0 ? (int32_t)x : (int32_t)((x >> s) | (x << (32 - s)));
        set_zn(m, R[f_rd]); m->f_c = false; m->f_v = false;
    }
    else if (strcmp(mn, "CMP") == 0) SUB_FLAGS_ONLY(R[f_rs], R[f_rt]);
    else if (strcmp(mn, "CMPI") == 0) SUB_FLAGS_ONLY(R[f_rs], simm);
    else if (strcmp(mn, "TST") == 0) {
        m->f_z = (R[f_rs] & R[f_rt]) == 0;
        m->f_c = false; m->f_v = false;
    }
    else if (strcmp(mn, "JMP") == 0) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX);
    else if (strcmp(mn, "JZ") == 0)  { if (m->f_z) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JNZ") == 0) { if (!m->f_z) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JGT") == 0) { if ((m->f_n == m->f_v) && !m->f_z) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JLT") == 0) { if (m->f_n != m->f_v) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JGE") == 0) { if (m->f_n == m->f_v) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JLE") == 0) { if ((m->f_n != m->f_v) || m->f_z) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JCN") == 0) { if (m->f_c) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "JNC") == 0) { if (!m->f_c) m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "CALL") == 0) { R[14] = m->pc; m->pc = (int)(imm_raw & GSIC_MEM_ADDR_MAX); }
    else if (strcmp(mn, "RET") == 0) m->pc = (int32_t)((uint32_t)R[14] & GSIC_MEM_ADDR_MAX);
    else if (strcmp(mn, "NOP") == 0) { /* burn exactly one */ }
    else if (strcmp(mn, "HALT") == 0) {
        m->state = GSIC_HALTED;
        m->exit_code = (int)(imm_raw & 0xFFFF);
        m->cycle += def->cycles;
        m->ereg += (double)def->nano_joules;
        m->instr_retired++;
        return true;
    }
    else if (strcmp(mn, "BRK") == 0) {
        m->state = GSIC_BREAKPOINT;
        m->cycle += def->cycles;
        m->ereg += (double)def->nano_joules;
        m->instr_retired++;
        return true;
    }
    else if (strcmp(mn, "SLEEP") == 0) {
        int n = (int)(imm_raw & 0xFFFF);
        m->cycle += n;
        m->ereg += n * 0.1;
        m->instr_retired++;
        return true;
    }
    else if (strcmp(mn, "PINR") == 0) {
        int pin = (int)(imm_raw & 31);
        if (pin >= m->pins_in_count) { fault_at(m, pc0, "Input pin does not exist on this chip."); return false; }
        R[f_rd] = (int32_t)((m->pins_in >> pin) & 1u);
    }
    else if (strcmp(mn, "PINW") == 0) {
        int pin = (int)(imm_raw & 31);
        if (pin >= m->pins_out_count) { fault_at(m, pc0, "Output pin does not exist on this chip."); return false; }
        if ((R[f_rs] & 1) == 1) m->pins_out |= 1u << pin;
        else m->pins_out &= ~(1u << pin);
    }
    else if (strcmp(mn, "PINRB") == 0) R[f_rd] = (int32_t)m->pins_in;
    else if (strcmp(mn, "PINWB") == 0) m->pins_out = (uint32_t)R[f_rs] & m->pins_out_mask;
    else if (strcmp(mn, "TXP") == 0) {
        if (m->tx_len < GSIC_UART_FIFO) m->tx[m->tx_len++] = (uint8_t)(R[f_rs] & 0xFF);
    }
    else if (strcmp(mn, "RXP") == 0) {
        if (m->rx_len > 0) {
            R[f_rd] = m->rx[m->rx_head];
            m->rx_head = (m->rx_head + 1) % GSIC_UART_FIFO;
            m->rx_len--;
            m->f_z = false;
        } else {
            R[f_rd] = 0;
            m->f_z = true;
        }
    }
    else if (strcmp(mn, "RDCY") == 0) R[f_rd] = (int32_t)m->cycle;
    else if (strcmp(mn, "RDER") == 0) R[f_rd] = (int32_t)floor(m->ereg + 0.5);
    else if (strcmp(mn, "XINS") == 0) {
        /* the PRAGATI-G1 built-in pack: X0 CRC8 · X1 SENS · X2 PACK */
        if (xcode == 0) {
            R[x_rd] = (int32_t)gsic_crc8((uint8_t)R[x_rs], (uint8_t)R[x_rt]);
            cycles = 1; energy = 2.0;
        } else if (xcode == 1) {
            m->lcg = (uint32_t)((uint64_t)m->lcg * 1664525u + 1013904223u);
            int64_t raw = (int64_t)(m->lcg >> 16);
            int64_t span = (R[x_rt] == 0) ? 1024 : R[x_rt];
            R[x_rd] = (int32_t)(raw % span);
            cycles = 2; energy = 3.0;
        } else if (xcode == 2) {
            R[x_rd] = (int32_t)((((uint32_t)R[x_rs] & 0xFFFFu) << 16) | ((uint32_t)R[x_rt] & 0xFFFFu));
            cycles = 1; energy = 1.0;
        } else {
            char msg[GSIC_ERR_MSG];
            snprintf(msg, sizeof(msg), "XINS %d: this chip does not bind extension opcode %d.", xcode, xcode);
            fault_at(m, pc0, msg);
            return false;
        }
    }
    else {
        fault_at(m, pc0, "Instruction not implemented in this core.");
        return false;
    }
    (void)done_early;

    if (zn_cv) {
        set_zn(m, R[f_rd]);
        m->f_c = false;
        m->f_v = false;
    }

    m->cycle += cycles;
    m->ereg += energy;
    m->instr_retired++;
    return true;

#undef ADD_FLAGS
#undef SUB_FLAGS_WR
#undef SUB_FLAGS_ONLY
}

int64_t gsic_machine_run(gsic_machine *m, int64_t max_instr) {
    int64_t retired = 0;
    while (retired < max_instr && m->state == GSIC_RUNNING) {
        if (!gsic_machine_step(m)) break;
        retired++;
    }
    return retired;
}

/* ======================== JSON (frozen twin shape) ======================== */

static void json_escape(const char *s, char *out, int cap) {
    int o = 0;
    for (const char *q = s; *q && o < cap - 8; q++) {
        unsigned char ch = (unsigned char)*q;
        if (ch == '\n') { out[o++] = '\\'; out[o++] = 'n'; }
        else if (ch == '\t') { out[o++] = '\\'; out[o++] = 't'; }
        else if (ch == '\r') { out[o++] = '\\'; out[o++] = 'r'; }
        else if (ch == '"') { out[o++] = '\\'; out[o++] = '"'; }
        else if (ch == '\\') { out[o++] = '\\'; out[o++] = '\\'; }
        else if (ch < 0x20) { o += snprintf(out + o, 8, "\\u%04x", ch); }
        else out[o++] = (char)ch;
    }
    out[o] = '\0';
}

int gsic_run_json(const char *source, const char *feed, char *out, int cap) {
    static const char *ext_names[] = { "CRC8", "SENS", "PACK" };
    static const int ext_slots[] = { 0, 1, 2 };
    gsic_asm_result *asmr = gsic_assemble(source, ext_names, ext_slots, 3);
    if (!asmr) return snprintf(out, cap, "{\"tool\":\"%s\",\"ok\":false,\"errors\":[\"out of memory\"]}", GSIC21_TOOL);
    if (!asmr->ok) {
        int n = snprintf(out, cap, "{\"tool\":\"%s\",\"ok\":false,\"errors\":[", GSIC21_TOOL);
        for (int i = 0; i < asmr->error_count && n < cap - 256; i++) {
            char emsg[GSIC_ERR_MSG * 2];
            json_escape(asmr->errors[i].msg, emsg, (int)sizeof(emsg));
            n += snprintf(out + n, (size_t)(cap - n), "%s\"line %d: %s\"", i ? "," : "", asmr->errors[i].line, emsg);
        }
        snprintf(out + n, (size_t)(cap - n), "]}");
        int len = (int)strlen(out);
        free(asmr);
        return len;
    }

    gsic_machine m;
    gsic_machine_init(&m);
    gsic_machine_load(&m, asmr->image, asmr->image_len, asmr->entry_addr);
    if (feed && feed[0]) gsic_feed_rx(&m, feed);
    gsic_machine_run(&m, 2000000);

    char tx[GSIC_UART_FIFO + 8];
    gsic_drain_tx(&m, tx, (int)sizeof(tx));
    char txj[(GSIC_UART_FIFO + 8) * 2];
    json_escape(tx, txj, (int)sizeof(txj));

    double ereg2 = floor(m.ereg * 100.0 + 0.5) / 100.0; /* JS Math.round(x*100)/100 */
    const char *state =
        m.state == GSIC_IDLE ? "idle" :
        m.state == GSIC_RUNNING ? "running" :
        m.state == GSIC_HALTED ? "halted" :
        m.state == GSIC_BREAKPOINT ? "breakpoint" : "fault";

    int n = snprintf(out, (size_t)cap, "{\"tool\":\"%s\",\"ok\":true,\"image\":[", GSIC21_TOOL);
    for (int i = 0; i < asmr->image_len && n < cap - 32; i++)
        n += snprintf(out + n, (size_t)(cap - n), "%s\"%08x\"", i ? "," : "", asmr->image[i]);
    n += snprintf(out + n, (size_t)(cap - n), "],\"entry\":%d,\"state\":\"%s\",\"exit\":", asmr->entry_addr, state);
    if (m.exit_code < 0) n += snprintf(out + n, (size_t)(cap - n), "null");
    else n += snprintf(out + n, (size_t)(cap - n), "%d", m.exit_code);
    n += snprintf(out + n, (size_t)(cap - n),
                  ",\"cycles\":%lld,\"ereg\":%.2f,\"retired\":%lld,\"tx\":\"%s\",\"regs\":[",
                  (long long)m.cycle, ereg2, (long long)m.instr_retired, txj);
    for (int i = 0; i < 16 && n < cap - 32; i++)
        n += snprintf(out + n, (size_t)(cap - n), "%s%d", i ? "," : "", m.regs[i]);
    n += snprintf(out + n, (size_t)(cap - n), "],\"pinsOut\":%u,\"fault\":", m.pins_out);
    if (m.fault[0]) {
        char fj[GSIC_ERR_MSG * 2];
        json_escape(m.fault, fj, (int)sizeof(fj));
        snprintf(out + n, (size_t)(cap - n), "\"%s\"}", fj);
    } else {
        snprintf(out + n, (size_t)(cap - n), "null}");
    }
    free(asmr);
    return (int)strlen(out);
}

char *gsic_run_json_with_pins(const char *source, const char *feed, uint32_t pins_in, int *out_len) {
    static const char *ext_names[] = { "CRC8", "SENS", "PACK" };
    static const int ext_slots[] = { 0, 1, 2 };
    gsic_asm_result *asmr = gsic_assemble(source, ext_names, ext_slots, 3);
    size_t cap = 4096 + (asmr && asmr->ok ? (size_t)asmr->image_len * 12 : 2048);
    char *out = (char *)malloc(cap);
    if (!out) {
        if (asmr) free(asmr);
        if (out_len) *out_len = 0;
        return NULL;
    }
    if (!asmr) {
        int n = snprintf(out, cap, "{\"tool\":\"%s\",\"ok\":false,\"errors\":[\"out of memory\"]}", GSIC21_TOOL);
        if (out_len) *out_len = n;
        return out;
    }
    if (!asmr->ok) {
        int n = snprintf(out, cap, "{\"tool\":\"%s\",\"ok\":false,\"errors\":[", GSIC21_TOOL);
        for (int i = 0; i < asmr->error_count && (size_t)n < cap - 256; i++) {
            char emsg[GSIC_ERR_MSG * 2];
            json_escape(asmr->errors[i].msg, emsg, (int)sizeof(emsg));
            n += snprintf(out + n, cap - (size_t)n, "%s\"line %d: %s\"", i ? "," : "", asmr->errors[i].line, emsg);
        }
        snprintf(out + n, cap - (size_t)n, "]}");
        if (out_len) *out_len = (int)strlen(out);
        free(asmr);
        return out;
    }

    gsic_machine m;
    gsic_machine_init(&m);
    gsic_machine_load(&m, asmr->image, asmr->image_len, asmr->entry_addr);
    m.pins_in = pins_in;
    if (feed && feed[0]) gsic_feed_rx(&m, feed);
    gsic_machine_run(&m, 2000000);

    char tx[GSIC_UART_FIFO + 8];
    gsic_drain_tx(&m, tx, (int)sizeof(tx));
    char txj[(GSIC_UART_FIFO + 8) * 2];
    json_escape(tx, txj, (int)sizeof(txj));

    double ereg2 = floor(m.ereg * 100.0 + 0.5) / 100.0;
    const char *state =
        m.state == GSIC_IDLE ? "idle" :
        m.state == GSIC_RUNNING ? "running" :
        m.state == GSIC_HALTED ? "halted" :
        m.state == GSIC_BREAKPOINT ? "breakpoint" : "fault";

    int n = snprintf(out, cap, "{\"tool\":\"%s\",\"ok\":true,\"image\":[", GSIC21_TOOL);
    for (int i = 0; i < asmr->image_len && (size_t)n < cap - 32; i++)
        n += snprintf(out + n, cap - (size_t)n, "%s\"%08x\"", i ? "," : "", asmr->image[i]);
    n += snprintf(out + n, cap - (size_t)n, "],\"entry\":%d,\"state\":\"%s\",\"exit\":", asmr->entry_addr, state);
    if (m.exit_code < 0) n += snprintf(out + n, cap - (size_t)n, "null");
    else n += snprintf(out + n, cap - (size_t)n, "%d", m.exit_code);
    n += snprintf(out + n, cap - (size_t)n,
                  ",\"cycles\":%lld,\"ereg\":%.2f,\"retired\":%lld,\"tx\":\"%s\",\"regs\":[",
                  (long long)m.cycle, ereg2, (long long)m.instr_retired, txj);
    for (int i = 0; i < 16 && (size_t)n < cap - 32; i++)
        n += snprintf(out + n, cap - (size_t)n, "%s%d", i ? "," : "", m.regs[i]);
    n += snprintf(out + n, cap - (size_t)n, "],\"pinsOut\":%u,\"fault\":", m.pins_out);
    if (m.fault[0]) {
        char fj[GSIC_ERR_MSG * 2];
        json_escape(m.fault, fj, (int)sizeof(fj));
        snprintf(out + n, cap - (size_t)n, "\"%s\"}", fj);
    } else {
        snprintf(out + n, cap - (size_t)n, "null}");
    }
    free(asmr);
    if (out_len) *out_len = (int)strlen(out);
    return out;
}

int gsic_disassemble(uint32_t word, char *out, int cap) {
    uint8_t op = (uint8_t)(word >> 24);
    const gsic_instr *def = find_opcode(op);
    if (!def) return snprintf(out, (size_t)cap, ".word 0x%08x   ; ???", word);
    int rd = (int)((word >> 20) & 0xF), rs = (int)((word >> 16) & 0xF), rt = (int)((word >> 12) & 0xF);
    uint32_t imm = word & 0xFFFF;
    int32_t simm = (imm >= 0x8000) ? (int32_t)(imm - 0x10000) : (int32_t)imm;
    const char *mn = def->mnemonic;
    if (!strcmp(mn, "LDI") || !strcmp(mn, "LDIH")) return snprintf(out, (size_t)cap, "%s R%d, %d", mn, rd, simm);
    if (!strcmp(mn, "SLEEP") || !strcmp(mn, "HALT")) return snprintf(out, (size_t)cap, "%s %d", mn, simm);
    if (!strcmp(mn, "LD")) return snprintf(out, (size_t)cap, "LD R%d, [R%d, %d]", rd, rs, simm);
    if (!strcmp(mn, "ST")) return snprintf(out, (size_t)cap, "ST [R%d, %d], R%d", rs, simm, rd);
    if (!strcmp(mn, "XINS")) return snprintf(out, (size_t)cap, "XINS %d, R%d, R%d, R%d", (int)((word >> 20) & 0xF), (int)((word >> 16) & 0xF), (int)((word >> 12) & 0xF), (int)((word >> 8) & 0xF));
    if (def->fmt == 'B') return snprintf(out, (size_t)cap, "%s 0x%x", mn, imm);
    if (def->fmt == 'S') return snprintf(out, (size_t)cap, "%s", mn);
    if (def->fmt == 'I') {
        if (!strcmp(mn, "CMPI")) return snprintf(out, (size_t)cap, "CMPI R%d, %d", rs, simm);
        if (!strcmp(mn, "PINR")) return snprintf(out, (size_t)cap, "PINR R%d, %d", rd, imm);
        if (!strcmp(mn, "PINW")) return snprintf(out, (size_t)cap, "PINW R%d, %d", rs, imm);
        if (count_operands(def->operands) == 2) return snprintf(out, (size_t)cap, "%s R%d, %d", mn, rd, simm);
        return snprintf(out, (size_t)cap, "%s R%d, R%d, %d", mn, rd, rs, simm);
    }
    if (!strcmp(mn, "CMP") || !strcmp(mn, "TST")) return snprintf(out, (size_t)cap, "%s R%d, R%d", mn, rs, rt);
    if (count_operands(def->operands) == 1) {
        if (!strcmp(mn, "PSH")) return snprintf(out, (size_t)cap, "PSH R%d", rs);
        if (!strcmp(mn, "TXP")) return snprintf(out, (size_t)cap, "TXP R%d", rs);
        return snprintf(out, (size_t)cap, "%s R%d", mn, rd);
    }
    if (count_operands(def->operands) == 2) return snprintf(out, (size_t)cap, "%s R%d, R%d", mn, rd, rs);
    return snprintf(out, (size_t)cap, "%s R%d, R%d, R%d", mn, rd, rs, rt);
}
