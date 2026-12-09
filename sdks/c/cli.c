/*
 * ============================================================================
 *  gsic21 CLI — same silicon law, straight from a shell or CI
 * ============================================================================
 *  gsic21 asm   program.gasm            (hex words, one per line)
 *  gsic21 run   program.gasm [--json] [--feed TEXT] [--pin N:on|off]
 *  gsic21 version
 *
 *  The --json output shape is FROZEN — identical to the Python SDK
 *  (python3 -m gsic21 run --json) and the TypeScript golden model.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */
#include "gsic21.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#ifndef GSIC21_NO_MAIN

static char *read_file(const char *path) {
    FILE *f = fopen(path, "rb");
    if (!f) return NULL;
    fseek(f, 0, SEEK_END);
    long n = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (n < 0 || n > 8 * 1024 * 1024) { fclose(f); return NULL; }
    char *buf = malloc((size_t)n + 1);
    if (!buf) { fclose(f); return NULL; }
    size_t got = fread(buf, 1, (size_t)n, f);
    fclose(f);
    buf[got] = '\0';
    return buf;
}

static bool parse_pin_spec(const char *spec, uint32_t *pins_mask) {
    const char *colon = strchr(spec, ':');
    if (!colon || colon == spec) return false;
    char *endp = NULL;
    long idx = strtol(spec, &endp, 10);
    if (endp != colon || idx < 0 || idx >= 32) return false;
    const char *val = colon + 1;
    if (strcmp(val, "on") == 0 || strcmp(val, "1") == 0 || strcmp(val, "true") == 0) {
        *pins_mask |= (1u << (unsigned)idx);
        return true;
    }
    if (strcmp(val, "off") == 0 || strcmp(val, "0") == 0 || strcmp(val, "false") == 0) {
        *pins_mask &= ~(1u << (unsigned)idx);
        return true;
    }
    return false;
}

int main(int argc, char **argv) {
    if (argc < 2) {
        fprintf(stderr,
            "usage: gsic21 asm <file.gasm>\n"
            "       gsic21 run <file.gasm> [--json] [--feed TEXT] [--pin N:on|off]\n"
            "       gsic21 version\n");
        return 2;
    }

    if (strcmp(argv[1], "version") == 0) {
        printf("gsic21-c %s · %s · Apache-2.0\n", GSIC21_VERSION, GSIC21_ISA);
        return 0;
    }

    const char *file = argc >= 3 ? argv[2] : NULL;
    if (!file) { fprintf(stderr, "error: missing file\n"); return 2; }
    char *src = read_file(file);
    if (!src) { fprintf(stderr, "error: cannot read '%s'\n", file); return 2; }

    if (strcmp(argv[1], "asm") == 0) {
        static const char *ext_names[] = { "CRC8", "SENS", "PACK" };
        static const int ext_slots[] = { 0, 1, 2 };
        gsic_asm_result *r = gsic_assemble(src, ext_names, ext_slots, 3);
        if (!r) { fprintf(stderr, "error: out of memory\n"); free(src); return 1; }
        if (!r->ok) {
            for (int i = 0; i < r->error_count; i++)
                fprintf(stderr, "error: line %d: %s\n", r->errors[i].line, r->errors[i].msg);
            free(r); free(src);
            return 1;
        }
        for (int i = 0; i < r->image_len; i++)
            printf("%04x: %08x\n", r->entry_addr + i, r->image[i]);
        free(r); free(src);
        return 0;
    }

    if (strcmp(argv[1], "run") == 0) {
        const char *feed = NULL;
        bool json = false;
        uint32_t pins_in = 0;
        for (int i = 3; i < argc; i++) {
            if (strcmp(argv[i], "--json") == 0) {
                json = true;
            } else if (strcmp(argv[i], "--feed") == 0 && i + 1 < argc) {
                feed = argv[++i];
            } else if (strcmp(argv[i], "--pin") == 0 && i + 1 < argc) {
                const char *spec = argv[++i];
                if (!parse_pin_spec(spec, &pins_in)) {
                    fprintf(stderr, "error: invalid --pin spec '%s' (expected N:on|off, 0 <= N < 32)\n", spec);
                    free(src);
                    return 2;
                }
            } else {
                fprintf(stderr, "error: unknown option '%s'\n", argv[i]);
                free(src);
                return 2;
            }
        }
        if (json) {
            /* Dynamic JSON buffer sizing (replaces static 64 MB allocation) */
            char *out = gsic_run_json_with_pins(src, feed, pins_in, NULL);
            if (!out) { fprintf(stderr, "error: out of memory\n"); free(src); return 1; }
            printf("%s\n", out);
            free(out);
        } else {
            static const char *ext_names[] = { "CRC8", "SENS", "PACK" };
            static const int ext_slots[] = { 0, 1, 2 };
            gsic_asm_result *r = gsic_assemble(src, ext_names, ext_slots, 3);
            if (!r || !r->ok) {
                if (r) {
                    for (int i = 0; i < r->error_count; i++)
                        fprintf(stderr, "error: line %d: %s\n", r->errors[i].line, r->errors[i].msg);
                    free(r);
                }
                free(src);
                return 1;
            }
            gsic_machine m;
            gsic_machine_init(&m);
            gsic_machine_load(&m, r->image, r->image_len, r->entry_addr);
            for (int p = 0; p < 32; p++) {
                gsic_set_pin(&m, p, ((pins_in >> p) & 1u) != 0);
            }
            if (feed) gsic_feed_rx(&m, feed);
            gsic_machine_run(&m, 2000000);
            char tx[2048];
            gsic_drain_tx(&m, tx, (int)sizeof(tx));
            printf("state  : %s%s\n",
                   m.state == GSIC_HALTED ? "halted" :
                   m.state == GSIC_RUNNING ? "running" :
                   m.state == GSIC_FAULT ? "fault" :
                   m.state == GSIC_BREAKPOINT ? "breakpoint" : "idle",
                   m.exit_code >= 0 ? "" : "");
            if (m.exit_code >= 0) printf("exit   : %d\n", m.exit_code);
            printf("cycles : %lld   energy: %.2f nJ   retired: %lld\n",
                   (long long)m.cycle, m.ereg, (long long)m.instr_retired);
            printf("uart   : \"%s\"\n", tx);
            printf("regs   : ");
            for (int i = 0; i < 16; i++) printf("%s%d", i ? "," : "", m.regs[i]);
            printf("\n");
            free(r);
        }
        free(src);
        return 0;
    }

    fprintf(stderr, "error: unknown command '%s'\n", argv[1]);
    free(src);
    return 2;
}

#endif /* GSIC21_NO_MAIN */
