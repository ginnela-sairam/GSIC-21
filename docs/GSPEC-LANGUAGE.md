# GSpec 1.0 — The Requirements Contract Language

**Language #11 of the GSIC-21 family · Iteration 19 "INDUSTRY"**

> *The requirements are the law.*

A GSpec contract is a requirements document a professional team writes
**before** the chip ships — and the GSIC gate then checks,
deterministically, against real silicon. Not a checklist someone reads. A
file the build runs.

```
gspec SENSOR-HUB/1.0
by "ACME Robotics"
program "aisc"
chip pragati

require INTERFACE "the chip binds its sensor, checksum and pack units"
    xins SENS exists
    xins SENS cycles <= 2
    xins CRC8 exists
    xins CRC8 energy <= 4 nJ
    xins PACK exists
end

require BEHAVIOR "a sample is taken, checksummed, spoken"
    exit == 0
    state == halted
    uart emits "141"
    reg R8 == 141
end
```

---

## The pipeline

```
contract  →  parseGspec()  →  GsContract   (the law, nothing else)
            →  runGate()    →  verdicts     (measured on the Machine)
            →  renderGateReport() / exit code  (CI)
```

## Contract structure

| Clause | Meaning | Required |
|---|---|---|
| `gspec NAME/MAJOR.MINOR` | the contract's identity | yes (first) |
| `by "vendor"` | who owns the law | no (default `unspecified`) |
| `program "name"` | the evidence program (sample id or file) | no* (default `main`) |
| `chip id` | the evidence chip (`pragati`, `aryabhata`, …) | no (default pragati) |
| `world { … }` | world inputs fed before the run | no |
| `require ID "intent"` … `end` | one requirement | at least one |

*Without a resolvable program the gate exits 2 — no evidence, no verdicts.

**World block**: `feed "text"` (bytes into the chip's RX stream, at most
one) and `pin N on|off` (input pins, up to 16). The evidence run then
measures the chip *in that world*.

## The thirteen assertion forms

| Assertion | Measures |
|---|---|
| `cycles <op> N` | the run's CYCLE register |
| `energy <op> N nJ` | the run's EREG accumulator |
| `exit == N` / `exit != N` | the HALT exit code |
| `state == halted\|fault\|breakpoint\|running` | the machine's end state |
| `pins in <op> N` | the die's input pin count |
| `pins out <op> N` | the die's output pin count |
| `mem <op> N words` | the die's memory in 32-bit words |
| `uart emits "TEXT"` | the drained TX journal contains TEXT |
| `uart empty` | the chip spoke nothing |
| `xins NAME exists` | the chip binds the extension |
| `xins NAME cycles <op> N` | the extension's declared latency |
| `xins NAME energy <op> N nJ` | the extension's declared energy |
| `reg RN <op> N` | the final value of register N |

Operators are exactly `==  !=  <=  >=  <  >`. Comments start with `#` or
`//` (quote-aware). Names are UPPER-CASE (2–24 chars); require ids are
UPPER-CASE (2–16 chars); versions are `MAJOR.MINOR`, 0..999 each.

## The three frozen properties

1. **THE CONTRACT IS THE LAW.** `canonicalGspec(x)` normalizes the text;
   `parseGspec(canonicalGspec(x))` is the same contract (line numbers are
   provenance, never meaning). `contractHash` is SHA-256 over
   `GSIC-GSPEC-V1` + the canonical form — same contract, same hash,
   forever. A reworded intent or a changed bound changes the hash.

2. **EVERY CLAIM IS MEASURED.** Each assertion evaluates against facts
   from ONE deterministic run on the REAL Machine: cycles from CYCLE,
   energy from EREG, UART from the drained TX journal, pins and memory
   from the die, extension costs from the pack, registers from the file.
   An assertion that cannot be measured is an **error**, never a pass.

3. **THE GATE NEVER LIES.** Same contract + same evidence = same verdicts
   and the same `gateHash`, on every machine on Earth, forever. If the
   instruction cap (2,000,000) is hit while still running, cycle/energy
   verdicts are annotated as *lower bounds* — a daemon's budget is judged
   honestly, not pretended.

## GSC-1 packs

`serializeContract()` / `parseContractPack()` carry a contract as one
self-verifying JSON file: format stamp, the parsed law, and an integrity
block (`contractHash`). The hash is computed over the canonical form
**derived from the fields** — tamper any value and the pack refuses to
load. Same contract, same pack, same bytes.

## The error catalog (frozen: GSC-E01..E16)

| Code | The refusal |
|---|---|
| GSC-E01 | the contract never names itself |
| GSC-E02 | a malformed name or version |
| GSC-E03 | a duplicate clause |
| GSC-E04 | an unrecognized line |
| GSC-E05 | a require without `ID "intent"` |
| GSC-E06 | an unreadable assertion |
| GSC-E07 | a number out of range |
| GSC-E08 | an unquoted string |
| GSC-E09 | an unterminated block |
| GSC-E10 | an empty requirement proves nothing |
| GSC-E11 | an unknown comparison operator |
| GSC-E12 | the chip does not bind that extension |
| GSC-E13 | too much law (32 requires, 64 assertions, 16 pins) |
| GSC-E14 | a stray `end` |
| GSC-E15 | a duplicate require id |
| GSC-E16 | evidence not found (program/chip unresolvable) |

## CI

```
bun scripts/ci-gate.ts --contract contract.gspec [--program FILE | --program-id ID] [--chip ID]
```

Exit **0** = every requirement passes · **1** = a requirement failed ·
**2** = the gate could not run. Templates for GitHub Actions (reusable
`gsic-verify` composite action), GitLab and Azure live in `ci/`; a
negative-control contract (`ci/samples/violation.gspec`) is gated in CI
to prove the gate can say NO.

## Where things are

| Piece | Path |
|---|---|
| Language engine | `src/lib/gsic/gspec.ts` |
| Showcase contracts + template | `src/lib/gsic/gspec-samples.ts` |
| Battery | `scripts/test-gspec.ts` (114 checks) |
| Gate runner | `scripts/ci-gate.ts` |
| Foundry tab | SPEC (`src/components/gsic/SpecPanel.tsx`) |
| CI templates | `ci/` + `.github/workflows/gsic.yml` |

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
