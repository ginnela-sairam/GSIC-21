# The GSIC-21 SDK Guide — Python, C, Rust

**Iteration 19 "INDUSTRY" · Same chip, same determinism, your language.**

The AISC-1 golden Machine — the same deterministic core behind the
Foundry, GSP-1 and every proof since Iteration 1 — runs **bit-exact** in
TypeScript (the golden model), Python, C and Rust. This guide shows what
each SDK offers and proves.

---

## The Cross-Language Twin Proof

The battery runs the same four programs through the TypeScript golden
Machine, the Python SDK and the C SDK, and compares every field of the
frozen JSON output:

| Program | Cycles | EREG | UART | Verdict |
|---|---|---|---|---|
| add2 | 130 | 162 nJ | `3996\n` | TS == Python == C, identical |
| aisc (XINS: SENS + CRC8 + PACK) | 180 | 225 nJ | `36 141 ` | identical |
| echo (world-fed, capped daemon) | cap | cap | `GSIC` | identical |
| cycles | 396 | 444 nJ | `202\n323\n` | identical |

Identical means: image words, entry, state, exit code, cycles, EREG,
retired count, TX bytes, all 16 registers, pins and fault — bit for bit.
The Rust crate ships the same frozen expectations in `tests/twin.rs`
(`cargo test` re-proves them; CI runs it).

**The frozen JSON contract** (every SDK, `run --json`):

```json
{"tool":"gsic21-python/1.10.0","ok":true,
 "image":["011007b7","012007e5"],"entry":0,"state":"halted","exit":0,
 "cycles":130,"ereg":162.0,"retired":63,"tx":"3996\n",
 "regs":[0,0,0,54,512,0,0,0,0,0,0,0,0,0,0,16383],
 "pinsOut":0,"fault":null}
```

Only `tool` differs between SDKs — diff two SDKs' outputs to verify the
law anywhere.

## Python SDK (`sdks/python/`)

Pure standard library, Python 3.9+, zero dependencies.

```python
from gsic21 import assemble, Machine

asm = assemble("LDI R1, 41\nADDI R1, R1, 1\nTXP R1\nHALT 0")
m = Machine()
m.load(asm.image, asm.entry_addr)
m.run(1_000_000)
print(m.drain_tx())        # [42]
print(m.snapshot())        # regs, flags, cycle, ereg, pins, state...
```

Modules:
- `gsic21.isa` — the frozen 60-instruction AISC-1 table
- `gsic21.assembler` — two-pass GASM assembler (labels, directives, char
  literals, symbolic XINS, auto-strings) — encoding-identical to TS
- `gsic21.machine` — the golden Machine (base ISA + PRAGATI-G1 pack:
  CRC8/SENS/PACK with the frozen LCG seed)
- `gsic21.gsaf` — GAF-1 artifact verification: canonical JSON + SHA-256
  payload hash + content-addressed id (tamper-evident; verifies the real
  shipped `.gsa` chips)
- `gsic21.gsp` — dependency-free GSP-1 REST client (create/load/run/pins/
  uart/journal/replay) for server-side chips with GSL extensions
- `gsic21.cli` — `python3 -m gsic21 asm|run|verify|version`

```bash
PYTHONPATH=. python3 -m gsic21 run program.gasm --json
PYTHONPATH=. python3 -m gsic21 verify chip.gsa
```

## C SDK (`sdks/c/`)

C99, zero dependencies (libc + libm), no allocation inside the core step.

```c
#include "gsic21.h"

gsic_asm_result *asmr = gsic_assemble("LDI R1, 41\nHALT 0", NULL, NULL, 0);
gsic_machine m;
gsic_machine_init(&m);
gsic_machine_load(&m, asmr->image, asmr->image_len, asmr->entry_addr);
gsic_machine_run(&m, 1000);
/* m.regs[1] == 41, m.cycle == 2 */
```

```bash
cd sdks/c && make && make test        # 43 self-test checks
./gsic21 run program.gasm --json
```

Builds warning-clean under `-Wall -Wextra -Wpedantic` and runs clean
under AddressSanitizer + UndefinedBehaviorSanitizer (the battery proves
both, plus a 4k-word stress program).

## Rust SDK (`sdks/rust/`)

Rust 2021 edition, zero dependencies.

```rust
use gsic21::{assemble, Machine};

let asm = assemble("LDI R1, 41\nHALT 0")?;
let mut m = Machine::new();
m.load(&asm.image, asm.entry_addr);
m.run(1_000);
assert_eq!(m.regs[1], 41);
```

```bash
cd sdks/rust && cargo test            # the frozen twin suite
cargo run -- run program.gasm --json
```

## Scope, honestly

The SDK Machines implement the **frozen AISC-1 base ISA plus the
PRAGATI-G1 built-in extension pack** (CRC8 / SENS / PACK). Chips with
GSL-defined extensions (ARYABHATA-G1, GAGAN-C1, MANAS-T1, …) execute in
the Foundry or server-side over GSP-1 — drive them from Python with
`gsic21.gsp.GspClient`.

## Verification

| Battery | Checks |
|---|---|
| `bun scripts/test-gspec.ts` | 114 (GSpec, incl. the twin-proof sections) |
| `bun scripts/test-sdk-python.ts` | 42 |
| `bun scripts/test-sdk-c.ts` | 24 (+ ASan/UBSan) |
| `bun scripts/test-sdk-rust.ts` | 18 (compile-gated cargo run in CI) |
| `bun scripts/test-ci.ts` | 36 |

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
