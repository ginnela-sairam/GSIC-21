# GQuery — The Telescope Over Time

**Iteration 17 "OBSERVE" · GSIC-21 — Global System of Integrated Circuits, 21st Century**

> *Every cycle is a fact. Every fact is queryable.*

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0

---

## 1. What GQuery is

Language #9 of the GSIC family — the **query language of machine time**.
GScript writes programs, GTest proves them, GPower prices them; GQuery
**watches them run** and lets you interrogate every cycle that ever happened.

Three capabilities, one deterministic core:

1. **The Flight Recorder (GTR-1)** — run any GASM program on the golden
   Machine and capture a full per-cycle state matrix: every register, pc,
   flags, pins, energy and UART byte at every cycle, folded into one
   SHA-256 `traceHash`.
2. **Time Travel** — `stateAt(N)` is the exact machine state at any past
   cycle; `diff A vs B` puts two moments side by side, word by word.
3. **Live Telemetry** — `watch` plans run LIVE during recording
   (`LiveProbe`) and over the recorded past (trace playback) — and the two
   agree **bit-exactly** (LIVE == PAST, a proven theorem, not a hope).

The AISC-1 ISA stays frozen. GQuery observes; it never perturbes
(**Observer Neutrality** is a proven property — a recorded run is
byte-identical to an unrecorded one).

```
   ┌──────────────────────────────────────────────────────────────┐
   │  GASM program  ──record──▶  GTR-1 TRACE (the flight recorder)│
   │                              │  full state matrix, 0..horizon│
   │                              │  write events · pin events    │
   │                              │  tx events · energy ledger    │
   │                              │  traceHash (SHA-256)          │
   │                              ▼                               │
   │        GQUERY  ·  select · timeline · count · heatmap        │
   │                 · energy · diff · first · last               │
   │                 · argmax · argmin · watch                    │
   │                              ▲                               │
   │  LIVE PROBES ────────────────┘   (same fire rule ⇒ same hits)│
   └──────────────────────────────────────────────────────────────┘
```

## 2. The row model (frozen semantics)

- **Row N** (for `0 ≤ N ≤ horizon`) is the machine state **at the end of
  cycle N**. Row 0 is the pre-run state (after `load`, before the first
  step — SP at the top of the die, pc at the entry).
- A multi-cycle instruction (LD is 2 cycles, MUL is 3, SQRT is 16, SLEEP
  is N) lands **all** of its effects — and its retirement — on the
  **final cycle** of its span. Cycles inside the span repeat the previous
  row with `retired = 0`. The ISA model materializes state only at
  instruction boundaries; this quantization is the trace model, and the
  **Time-Travel Twin Proof** validates it against fresh replays of the
  golden Machine at every boundary.
- `count cycles` therefore returns `horizon + 1` rows.

**Write semantics** (honest and explicit):

- `memwrite` events are **every store that reaches the die**, captured at
  the memory port (including stores that rewrite the same value).
- `regwrite` events are **register state transitions** — a write that
  changed the value.
- `flagEvents` / `pinEvents` are state transitions of the flags and pins.

## 3. The language

Statements are separated by `;` **or a newline**. `#` starts a comment.
Identifiers are case-insensitive; mnemonics are uppercase strings.

### 3.1 The row vocabulary

| Expression | Meaning |
|---|---|
| `r0` .. `r15` | the 16 registers at end of cycle N |
| `pc` | program counter |
| `cycle` | the row's cycle number |
| `ereg` | cumulative energy in **deci-nanojoules** (integer-honest: ×10) |
| `retired` | 1 if an instruction retired on this cycle |
| `mnemonic` | the retired mnemonic (`"LDI"`, `"MULH"`, …) or `""` |
| `halt` / `fault` / `exit` | terminal facts (halt: 1 on the final row of a halted run) |
| `tx` | cumulative UART TX bytes |
| `pins_in` / `pins_out` | the 32-bit pin banks |
| `pin_in(i)` / `pin_out(i)` | one pin (0..63; out-of-range reads 0) |
| `flag.z` `flag.n` `flag.c` `flag.v` | the condition flags |
| `mem[i]` | die word at end of cycle N (index wraps to the die) |

Operators (int32, matching the machine): `+ - * & | ^ << >>` (shifts mask
to 5 bits, `>>` is arithmetic), comparisons `== != < <= > >=`,
`and or not` (loosest), unary `-`. `mnemonic` is the only string value;
strings support `==` and `!=` against ISA mnemonic literals.

### 3.2 The eleven statements

```gquery
# project rows (sampled, filtered, capped)
select r3, pc, mem[100] over cycles 0..40 where r3 > 5 every 4 limit 10

# a value through time
timeline r3 over all where retired == 1

# counting
count retired | cycles | faults | txbytes [where …] [over …]

# histograms — the logic-analyzer views
heatmap mnemonic | opcode | regwrite | memwrite | pin [where …] [over …]

# the honest energy ledger (per-mnemonic, deci-nJ)
energy over cycles 10..90 where r3 > 0

# time travel, side by side (bounds are constants, 0..horizon)
diff 0 vs 20

# time search
first flag.c == 1        # first cycle where the condition is truthy
last r3 == 25            # last such cycle
argmax r3 over all       # the cycle where r3 peaks
argmin ereg over cycles 0..50

# live probes (also run over traces — same algorithm, same hits)
watch r3, pins_out where r3 > 2 limit 16
```

Clauses: `where <expr>` · `over all | cycles a..b` (inclusive, clamped to
the horizon) · `every n` (keep rows with `cycle ≡ 0 mod n`) · `limit k`
(select ≤ 1000 rows, timeline ≤ 512 points, watch ≤ 128 hits; `k ≤ 10000`).

**The watch fire rule** (one algorithm, two worlds): evaluate the plan at
every row — the pre-run baseline first, then every boundary; a **hit
fires** when the condition is truthy **and** at least one watched
expression changed value since the previous evaluation. Because the rule
is identical for live probes and trace playback, **LIVE == PAST**.

### 3.3 Results

Every result carries `stats { scanned, matched, horizon, truncated?,
resultHash }` — the resultHash folds the canonical answer, so *same query
+ same trace = same hash, forever*.

## 4. The frozen error catalog (GQ-E01..EQ-E16)

| Code | Stage | Meaning |
|---|---|---|
| GQ-E01 | lexer | invalid character |
| GQ-E02 | lexer | unterminated string literal |
| GQ-E03 | parser | unexpected token / missing expected |
| GQ-E04 | parser+checker | malformed or inverted `over cycles a..b` |
| GQ-E05 | parser | duplicate clause |
| GQ-E06 | parser | unknown statement |
| GQ-E07 | checker | unknown identifier |
| GQ-E08 | checker | unknown mnemonic literal (not in the ISA) |
| GQ-E09 | checker | string/number type violation |
| GQ-E10 | checker | pin index literal out of 0..63 |
| GQ-E11 | checker | limit/every out of 1..10000 |
| GQ-E12 | checker | expression must be numeric (timeline/argmax/argmin/diff) |
| GQ-E13 | exec | diff bound non-constant or beyond the horizon |
| GQ-E14 | recorder | trace horizon exceeded (max 65536 cycles; instructions are atomic) |
| GQ-E15 | checker | too many expressions (max 6) |
| GQ-E16 | checker | reserved keyword used as an identifier |

## 5. GTR-1 trace artifacts

`serializeTrace()` produces a `.gtr.json` artifact: the program image, the
compact event stream (steps with fetch+post pc, per-step cumulative
energy; memory/register/flag/pin/tx events; the end block) and the
`traceHash`. `parseTrace()` **rebuilds the full state matrix** from the
events and re-folds the hash — any tampering is caught. `verifyTrace()`
then goes further and **replays the program on a fresh golden Machine**:
the replay must reproduce the trace bit-exactly. Forge the image, an
event, the end block or the hash — verification fails. Custom (GSL)
chips verify through a caller-supplied resolver; a trace replayed on the
*wrong* chip diverges and fails.

## 6. The proofs (all in `scripts/test-gquery.ts`, 145 checks)

| Proof | What it establishes |
|---|---|
| **Observer Neutrality** | recording changes nothing: registers, pc, flags, pins, exit code, retirements, energy, tx — all identical with and without the recorder |
| **Time-Travel Twin** | `stateAt(N)` equals a fresh golden replay at **every** instruction boundary (103/103 on the reference loop), and the pre-run row matches `load()` |
| **LIVE == PAST** | live probe hits are deep-equal to trace playback hits, across loops, UART streams, pin programs and XINS math |
| **Query Determinism** | every resultHash is stable across runs; recording twice yields identical traceHashes |
| **Tamper Evidence** | five mutations of a GTR-1 artifact (image, step, memory event, hash, end block) all fail verification; a wrong-chip replay diverges |
| **Semantic Golds** | hand-computed answers (the 25-iteration loop, flag transitions at exact cycles, SLEEP energy to the deci-nanojoule, the hunt for 42) |

## 7. API surface (`src/lib/gsic/gquery.ts`)

```ts
compileGq(source)                       // lexer → parser → checker
recordTrace(chip, image, entry, opts)   // the flight recorder (+ probes)
stateAt(trace, cycle)                   // time travel
serializeTrace / parseTrace / verifyTrace   // GTR-1 artifacts
runQuery(trace, sourceOrProgram)        // the executor
class LiveProbe                         // live telemetry (watch plans)
GQ_ERRORS, GQ_LIMITS, GQ_VERSION, GTR_FORMAT
```

Seven showcase samples ship in `src/lib/gsic/gquery-samples.ts` —
LOOP ANATOMY, MEMORY EVOLUTION, FLAG STORIES, PIN WAVEFORMS, UART
FORENSICS, THE SLEEP AUDIT, THE HUNT — each a real program plus the
queries that answer real questions about it, verified against
hand-computed golds.

## 8. Where it runs

The OBSERVE tab in the Foundry records the current program on the current
chip, runs live probes beside the query editor, and renders every result
kind — tables, timelines, heatmaps, energy ledgers, temporal diffs.
Client-side, zero dependencies, free forever — same as everything in
GSIC-21.
