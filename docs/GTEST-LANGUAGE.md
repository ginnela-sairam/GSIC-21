# GTest — The GSIC Verification Language (Language #6)

**Iteration 9 "VERIFY" · GSIC-21 · Apache-2.0 · Authors: Sairam Ginnela & Z.AI**

> Trustworthy silicon, community-grade cost. A test file is a program about a
> program: it drives the world into the chip, runs it, and demands the machine
> answer for its registers, memory, console, pins, cycles, energy — and its
> own determinism.

---

## 1. The Model

A GTest **file** describes one **subject** and any number of **tests** and
**properties**. The runner:

1. loads the subject (a built-in program, inline GASM, or inline GScript
   compiled through GASM);
2. for every test/property **case**: builds a fresh `Machine`, applies the
   world setup, runs, and evaluates every `expect` in order;
3. measures **coverage** across the whole suite;
4. **runs the entire suite twice** and compares per-test state hashes —
   the determinism proof. If the two passes disagree, the suite fails.

Same file, same verdict, forever. Nothing sleeps, nothing flakes.

## 2. File Grammar

```text
# comments start with '#' and run to end of line

subject program "add2"            # a built-in showcase program (by id)
subject gasm                      # inline GASM — verbatim until a lone 'end'
  LDI R1, 5
  HALT 0
end
subject gscript                   # inline GScript — compiled through GASM
  print("hello")
end

chip "ARYABHATA-G1"               # optional: run the subject on other silicon
                                   # (name or registry id; default PRAGATI-G1,
                                   #  or the program's own chip)

test "the sum lands in memory"    # a named test
  pins 3 = 1                      # drive one input pin
  pins = 0b1011                   # drive the whole input bank
  mem 512 = 42                    # seed one memory word
  feed "bytes for RX"             # feed the UART receive stream
  run                             # run to halt/fault/BRK (cap 250000 instr)
  run steps 50                    # run exactly N instructions
  expect mem[512] == 3996         # assertions, evaluated in order
  expect uart == "3996\n"
  expect uart contains "99"
  expect cycles <= 800
end

property "doubling is exact" cases 32 seed 7
  pins = rand                     # deterministic random world per case
  run
  expect mem[600] == (pins_in & 15) * 2
end
```

Blocks close with a lone `end`. GASM and GScript bodies are captured
verbatim — neither language uses `end`, so the boundary is unambiguous.

## 3. Expressions

Every `expect` compares two expressions with `==`, `!=`, `<`, `<=`, `>`,
`>=` (and `contains` for `uart`). Integer expressions may use:

| Category | Terms |
|---|---|
| **Views** | `R0`…`R15`, `mem[expr]`, `cycle` (alias `cycles`), `energy`, `instr`, `exit`, `pins_in`, `pins_out`, `state` (string), `uart` (string), `case`, `seed`, `rand` (setup only) |
| **Operators** | `|` `^` `&` `<<` `>>` `+` `-` `*` `//` `%` `~` `-` (unary), parentheses |
| **Literals** | decimal, `0x` hex, `0b` binary, strings with `\n \t \r \\ \" \xNN` |

Precedence matches GScript exactly (loosest → tightest):
`|` → `^` → `&` → `<< >>` → `+ -` → `* // %` → unary.

Notes:

- `//` is truncating integer division; division or modulo by zero yields
  *undefined*, which never compares equal — a failing `expect`, never a
  false pass.
- `exit` is undefined unless the machine has halted; comparing it then fails
  with a note naming the machine state.
- `state` compares against `"idle" | "running" | "halted" | "fault" |
  "breakpoint"`.
- `energy` is the EREG accumulator in nano-joules, rounded to 2 decimals.

## 4. Semantics That Matter

- **Fresh machine per case.** Every case starts from a reset subject. Setup
  lines apply in order; later lines win.
- **`run` resumes from BRK.** A second `run` in the same test continues from
  a breakpoint — the debug-loop pattern.
- **Endless subjects** must use `run steps N`; a bare `run` that hits the
  250,000-instruction cap fails the test with guidance.
- **UART accumulates** across `run`s within a case; `feed` queues bytes for
  `RXP`.
- **Properties** run `cases` (1..4096) deterministic worlds derived from
  `seed` (0..2³¹−1). `rand` (a 31-bit value) is available **only in `pins`/
  `mem` setup lines of a property** — assertions must be functions of the
  world, not re-rolls of it. A failing case records its index; the same seed
  always fails at the same case.
- **The determinism proof** re-executes the whole suite and compares the
  GSP-1 `stateHash` (registers, memory, pins, cycle, energy, every TX byte)
  of each test in both passes.

## 5. Coverage

Every suite reports, measured across all tests:

- **ISA mnemonics executed** — distinct mnemonics out of the 60-instruction
  AISC-1 catalogue, with per-mnemonic counts, cycles and nJ;
- **program words executed** — dynamic footprint vs. static image;
- **assembly lines reached** — via the assembler's address→line map;
- **GScript lines reached** — for GScript subjects, through the contractual
  `; [line N]` markers; untaken branches are listed by line number.

## 6. Error Catalog (frozen)

| Code | Meaning |
|---|---|
| GT-E01 | unrecognized token |
| GT-E02 | unterminated string literal |
| GT-E03 | malformed number |
| GT-E04 | a string literal is required here |
| GT-E05 | unknown statement |
| GT-E06 | statement only allowed inside a test or property |
| GT-E07 | missing `end` for this block |
| GT-E08 | duplicate test or property name |
| GT-E09 | unknown name in expression |
| GT-E10 | register expected R0..R15 |
| GT-E11 | comparison operator expected |
| GT-E12 | memory index out of range 0..16383 (runtime) |
| GT-E13 | pin index out of range 0..31 (runtime) |
| GT-E14 | cases must be 1..4096 |
| GT-E15 | seed must be 0..2147483647 |
| GT-E16 | no subject defined before the first test |
| GT-E17 | unknown built-in program id |
| GT-E18 | the subject failed to assemble or compile |
| GT-E19 | `rand` is only allowed in property setup lines |
| GT-E20 | steps must be 1..250000 |

Diagnostics are part of the spec; new diagnostics get new codes.

## 7. API

```ts
import { compileGtest, runGtest, GTEST_SAMPLES } from "@/lib/gsic/gtest";

const result = runGtest(source);
// result.ok            — compiled AND every test passed AND determinism held
// result.compiled      — parse + subject load succeeded
// result.errors        — GT-E diagnostics with line numbers
// result.tests[]       — per-test: pass, outcomes (line, text, detail),
//                        ran, failedAt, runtimeError, cycle/energy/instr, hash
// result.coverage      — mnemonics, words, asm lines, GScript lines
// result.determinism   — { proven, detail }
// result.totals        — passed/failed, suite cycles, suite energy
```

## 8. The Contract

Same file, same subject, same worlds, same verdict — on every machine that
implements AISC-1 honestly. GTest inherits the project's core promise and
turns it outward: **not only does the chip behave deterministically, you can
now demand proof of it, in a file, forever.**
