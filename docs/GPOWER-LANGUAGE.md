# GPower — The GSIC Energy Language (Language #7)

**Iteration 10 "ENERGY" · GSIC-21 · Apache-2.0 · Authors: Sairam Ginnela & Z.AI**

> EREG becomes a first-class optimization target. GPower executes a subject
> once, with a full instruction trace, and reports what the energy register
> actually saw: totals, breakdowns, hot spots, busy-waits with priced SLEEP
> fixes, budgets, and an EU-style green certificate. Nothing is estimated
> from vibes — every number is measured from EREG.

---

## 1. The Model

A GPower **profile** names a **subject** (same grammar as GTest: built-in
program, inline GASM, or inline GScript), optional **budgets**, and analysis
knobs. The analyzer:

1. runs the subject once, tracing every instruction (address, mnemonic,
   cycles, nano-joules) until it halts or the **window** closes;
2. aggregates energy **by mnemonic** and **by ISA category**;
3. ranks **hot spots** (with GScript line mapping when the subject is
   high-level);
4. detects **idle loops** — pure register/branch loops with no loads, stores,
   stack traffic, calls, XINS or world outputs — and prices the SLEEP fix;
5. checks **budgets** and issues the **green certificate**.

Same profile, same numbers, forever.

## 2. Profile Grammar

```text
# comments start with '#'

profile "sensor node · green"     # required: the profile's name

subject program "blinky"          # built-in program (by id)
subject gasm                      # inline GASM — verbatim until a lone 'end'
  LDI R2, 200
wait:
  DEC R2
  JNZ wait
  HALT 0
end
subject gscript                   # inline GScript — compiled through GASM
  sleep(120)
end

chip "GAGAN-C1"                   # optional silicon override

budget energy <= 25000            # total EREG nano-joules
budget cycles <= 200000           # total CYCLE
budget nJ-per-instr <= 1.6        # energy per retired instruction

threshold idle 40                 # idle-loop reporting threshold, cycles
                                   # (default 40; loops shorter than this
                                   #  are not reported)
report top 6                      # hot-spot list size, 1..32 (default 6)
window 100000                     # cycle window for endless subjects
                                   # (default 100000; the run stops at the
                                   #  window even if the program never halts)
```

One profile per file, one subject per profile, one budget per kind.
Limits are positive numbers (decimals allowed).

## 3. What the Report Contains

### Totals
`cycles`, `energy` (nJ), `instr` (retired), `nJPerInstr`, `nJPerCycle`,
`halted`, `windowed`.

### Breakdown
Per mnemonic and per ISA category: execution count, cycles, nano-joules and
the share of total energy — sorted by energy, descending.

### Hot spots
The top addresses by execution count, with resolved disassembly (labels
included) and, for GScript subjects, the source line through the contractual
`; [line N]` markers.

### Idle loops — the honest detector

A loop is reported idle only when **all** of these hold:

- it is a backward-branch region, executed at least twice;
- its body contains **no** observable-effect instructions: no `ST`, no `LD`
  (memory or MMIO can change under you), no `PSH`/`POP` (stack traffic is
  work — the add2 lesson), no `TXP`, no `PINW`/`PINWB`, no `XINS`, no `CALL`;
- the cycles it burned meet the `threshold idle` minimum.

For every idle loop the report prices the fix:

```text
loop wait @4–5 · 200 iterations · 400 cycles · 400 nJ
→ SLEEP 400 costs 40 nJ — saves 360 nJ (90%)
```

The math is the ISA's own contract: `SLEEP n` advances `n` cycles at
`0.1 nJ` each (`MACHINE.sleepNanoJoules`). No other cost is invented.

### Budgets
Each `budget` line becomes `{kind, limit, actual, pass, margin}`. The
certificate is **CERTIFIED GREEN** only when at least one budget is declared
and every budget holds.

### Green class

The class measures **nano-joules per cycle** — the price of the chip's time.
By ISA design an active cycle costs at least 1 nJ, so the A-classes can only
be earned one way: SLEEP discipline. **Green silicon is quiet silicon.**

| Class | nJ / cycle |
|---|---|
| A+++ | ≤ 0.12 |
| A++ | ≤ 0.20 |
| A+ | ≤ 0.35 |
| A | ≤ 0.60 |
| B | ≤ 0.90 |
| C | ≤ 1.20 |
| D | ≤ 1.60 |
| E | > 1.60 |

Typical readings: a SLEEP-waiting blinky ≈ 0.1 (A+++); ordinary active
code ≈ 1.0 (C); division-heavy compute (like decimal printing) ≈ 1.25 (D).
The certificate also reports the **potential class** — the class the subject
would earn after applying every SLEEP suggestion — and the total savings in
nJ and percent.

## 4. Error Catalog (frozen)

| Code | Meaning |
|---|---|
| GP-E01 | unrecognized token |
| GP-E02 | unterminated string literal |
| GP-E03 | malformed number |
| GP-E04 | a string literal is required here |
| GP-E05 | unknown statement |
| GP-E06 | duplicate statement |
| GP-E07 | missing `end` for this block |
| GP-E08 | unknown budget kind (`energy` \| `cycles` \| `nJ-per-instr`) |
| GP-E09 | the limit must be a positive number |
| GP-E10 | value out of range |
| GP-E11 | no subject defined |
| GP-E12 | unknown built-in program id |
| GP-E13 | the subject failed to assemble or compile |
| GP-E14 | the profile name is required |

## 5. API

```ts
import { runGpower, greenClassOf, GPOWER_SAMPLES } from "@/lib/gsic/gpower";

const r = runGpower(source);
// r.totals        — cycles, energy, instr, nJPerInstr, nJPerCycle, halted, windowed
// r.byMnemonic[]  — { mnemonic, count, cycles, nJ, pctEnergy }
// r.byCategory[]  — { category, count, cycles, nJ, pctEnergy }
// r.hot[]         — { addr, count, cycles, nJ, text, gsLine }
// r.idle[]        — { from, to, label, iterations, cycles, nJ,
//                     sleepCycles, savedNJ, savedPct }
// r.budgets[]     — { kind, limit, actual, pass, margin }
// r.green         — { cls, potentialCls, nJPerCycle, savingsNJ,
//                     savingsPct, idlePct, certified, note }
```

## 6. The Contract

Same profile, same subject, same window, same numbers — measured from the
architectural energy register, on every honest AISC-1 machine, forever.
GPower turns GSIC's accountability inward: **the chip can now be held
responsible not only for what it computes, but for what it spends.**
