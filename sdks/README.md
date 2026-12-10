# GSIC-21 v3.0 Polyglot SDKs (Python · C99 · Rust)

**Same chip. Same determinism. Your language.**

Three official zero-dependency SDKs, one silicon law. The AISC-1 golden Machine —
the same deterministic core that powers GSIC-21 Studio, GSP-1/GSP-2, and every
conformance proof — now runs bit-exact in **TypeScript** (the golden model in
`packages/core/`), **Python**, **C99**, and **Rust**:

| SDK | Path | Dependencies | Status |
|---|---|---|---|
| Python 3.9+ | `sdks/python/` | **zero** (pure stdlib) | built + tested in the battery |
| C99 | `sdks/c/` | **zero** (libc + libm) | compiled with gcc, tested in the battery |
| Rust 2021 | `sdks/rust/` | **zero** | source + `cargo test` twin suite (compile-gated in the battery) |

## The Cross-Language Twin Proof

The battery (`scripts/test-gspec.ts`, sections S/T) proves it live:

```
program   cycles  energy  uart          TS == Python == C
add2       130    162 nJ  "3996\n"     MATCH (image, regs, tx, exit)
aisc       180    225 nJ  "36 116 "     MATCH (incl. XINS: SENS LCG + CRC8)
echo       —      —       "GSIC"        MATCH (world-fed RX, capped daemon run)
cycles     396    444 nJ  "202\n323\n"  MATCH
```

Same program + same world inputs = same image, same CYCLE, same EREG,
same TX bytes, same exit code, same register file — **in every language,
on every machine, forever.** That is the determinism contract of GSIC-21,
now portable to your build.

## The frozen JSON twin contract

Every SDK emits the same shape from `run --json`:

```json
{"tool":"gsic21-python/1.10.0","ok":true,
 "image":["011007b7", ...], "entry":0, "state":"halted", "exit":0,
 "cycles":130, "ereg":162.0, "retired":63, "tx":"3996\n",
 "regs":[0, 0, 2021, 3996, ...], "pinsOut":0, "fault":null}
```

CI scripts can diff two SDKs' outputs byte-for-byte (only `tool` differs).

## Quick start

**Python**
```bash
cd sdks/python
PYTHONPATH=. python3 -m gsic21 run ../../scripts/twin-fixtures/add2.gasm --json
PYTHONPATH=. python3 -m gsic21 asm  program.gasm
PYTHONPATH=. python3 -m gsic21 verify chip.gsa        # GAF-1 integrity
```

**C**
```bash
cd sdks/c && make && make test
./gsic21 run ../../scripts/twin-fixtures/add2.gasm --json
```

**Rust**
```bash
cd sdks/rust && cargo test && cargo run -- run ../../scripts/twin-fixtures/add2.gasm --json
```

## Scope, honestly

The SDK Machines implement the **frozen AISC-1 base ISA plus the
PRAGATI-G1 built-in extension pack** (CRC8 / SENS / PACK). Chips with
GSL-defined extensions (ARYABHATA-G1, GAGAN-C1, MANAS-T1, …) execute in
the Foundry or server-side over GSP-1 — the Python SDK ships a
dependency-free `GspClient` for exactly that.

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) · Apache-2.0
