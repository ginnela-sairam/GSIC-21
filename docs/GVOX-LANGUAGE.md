# GVox — Speak a Chip into Existence

**Language #10 of the 11-language GSIC family · Iteration 18 "ACADEMY" ·
`src/lib/gsic/gvox.ts` · battery: `scripts/test-academy.ts` (156 checks)**

> *Speak it, and it is silicon.*

GVox is a constrained human language for describing chips. Every line is one
sentence of intent; the whole voice compiles deterministically through

```
voice  →  parseVox()    →  VoxIntent      (the meaning — nothing else)
        →  scaffoldVox()→  readable GSL   (the chip, written by the voice)
        →  compileGsl() →  ChipDefinition (runnable silicon, same machine)
```

One call does it all: `speakChip(voice)` → a live chip.

## 1. The three frozen properties

1. **THE SCAFFOLD IS SOUND** — every voice that parses compiles to GSL that
   compiles to a chip that runs. The pipeline never emits broken GSL
   (GVox limits mirror the GSL die limits exactly).
2. **THE NARRATOR IS THE TWIN** — `narrateVox(intent)` speaks the chip back
   in canonical English, and `parseVox(narrateVox(x))` is `x`, deep-equal
   after canonicalization. **The GVox TWIN PROOF: what you said is what you
   got.** Proven for every shipped voice by the battery.
3. **THE VOICE IS THE IDENTITY** — `voiceHash(intent)` is a SHA-256 over the
   canonical meaning (`canonicalIntent`): same voice, same chip identity,
   forever. Rephrase the English (articles, synonyms, plurals) and the hash
   does not move; change the meaning and it does.

## 2. The language

Line-oriented. `#` and `//` start comments. Articles (`a`, `an`, `the`) are
optional noise. Keywords are case-insensitive; names are case-sensitive.
**The first sentence must name the chip.**

```
# GVox — a complete weather station, spoken
a chip called WEATHER-1
version 1.2.0
by "Sairam & Friends"
describe "a weather station on one die"

8 input pins called sensors          # banks: in 0..32 pins, out 0..32 pins
2 input pins called buttons
6 output pins called lamps

2048 words of memory                 # 256..16384 words

a register called samples that is 32 bits starting at 0
a register called peak that is 16 bits starting at 0

an instruction called AVG that takes 2 cycles and 2 nanojoules "rd <- (rs + rt) >> 1"
it computes {
    rd = (rs + rt) >> 1;
    samples = samples + 1;
}
an instruction called HIFIND that takes 2 cycles and 3 nanojoules
it computes {
    let m = rs;
    if (rt > m) { m = rt; }
    rd = m;
    peak = m;
}

prove AVG with the vector (7, 10) gives 8
prove AVG with the vector (-7, -10) gives -9
prove HIFIND with the vector (3, 9) gives 9
```

### 2.1 Sentence forms (all of them)

| Meaning | Forms |
|---|---|
| name (first) | `a chip called NAME` · `chip NAME` · `name it NAME` · `call it NAME` |
| version | `version 1.2.0` · `version "1.2.0"` (X.Y or X.Y.Z) |
| vendor | `by "V"` · `vendor "V"` · `made by "V"` |
| description | `describe "D"` · `describe it as "D"` · `desc "D"` · `it is "D"` |
| input bank | `N input pins called BANK` / `named BANK` (N = 1..32 per direction) |
| output bank | `N output pins called BANK` / `named BANK` |
| memory | `N words of memory` · `N words of ram` · `memory of N words` (256..16384) |
| register | `a register called NAME that is B bits starting at V` · `a B-bit register called NAME starting at V` (B = 8/16/32) |
| instruction | `an instruction called NAME that takes C cycles [and E nanojoules] ["doc"]` + a following `it computes { … }` block |
| vector | `prove NAME with the vector (rs, rt) gives V` · `… => V` · `… faults` · short form without `with the vector` |

### 2.2 Semantics, honestly

- **Everything has a default**: version `0.1.0`, vendor `you`, description
  `"A chip spoken into existence."`, memory `4096` words, energy `1 nJ`.
  The narrator always speaks the defaults, so a roundtrip is stable.
- **Operands are inferred**: the scaffolder scans the body for `rd`, `rs`,
  `rt` (word-boundary) and emits the operand list in canonical order. A body
  that touches none of them is GV-E11.
- **The body is GSL's expression language, verbatim** — int32 arithmetic,
  shifts (`<<`, `>>`, `>>>`), bitwise ops, comparisons, `if`/`while`,
  `let` locals, chip registers. House style: compute in locals, write `rd`
  once at the end (reads of `rd` see the value at XINS entry — the die's
  documented semantics).
- **Multi-line bodies** balance braces; the captured block is canonicalized
  (dedented, trailing spaces stripped) so identical bodies yield identical
  hashes.
- **A doc containing a double quote** is sanitized to an apostrophe in the
  scaffold (GSL strings do not escape); the intent keeps the original.

## 3. The frozen error catalog (GV-E01..GV-E16)

| Code | Meaning |
|---|---|
| GV-E01 | A voice must open by naming the chip |
| GV-E02 | Chip name must be UPPER-CASE letters/digits/dashes, 2–24 chars |
| GV-E03 | Duplicate clause |
| GV-E04 | Unrecognized sentence |
| GV-E05 | Pin count must be 1..32 per direction |
| GV-E06 | Bank name must be lower-case letters/digits/underscores |
| GV-E07 | Memory must be 256..16384 words |
| GV-E08 | Register width must be 8, 16 or 32 bits |
| GV-E09 | Register start value must fit the declared width |
| GV-E10 | Instruction name must be UPPER-CASE, ≤ 16 chars |
| GV-E11 | An instruction must touch at least one operand |
| GV-E12 | Cycles 1..256, energy 0..65535 nJ |
| GV-E13 | The body must be an `it computes { … }` block |
| GV-E14 | A vector must name a declared instruction |
| GV-E15 | Too much of one thing (banks/pins/regs/instructions/vectors) |
| GV-E16 | A vector must be `(rs, rt) gives V` or `… faults` |

## 4. The showcase voices (`src/lib/gsic/gvox-samples.ts`)

Six voices, each spoken, compiled, probed on fresh silicon and twin-proven:
**BLINKY-1** (the first words), **WEATHER-1** (the sensor hub), **ARYA-X1**
(the math pack), **CRYPTON-1** (the scrambler), **QUIET-1** (the green die —
8-cycle division priced honestly), **ECHO-1** (the talking die). Each ships
a GASM probe and hand-derived expectations; the battery proves the engine
agrees, every time.

## 5. The proofs (all in `scripts/test-academy.ts`)

- **Soundness** — every sample's scaffold compiles; every sample speaks into
  a chip whose probe runs to the expected exit code and UART stream.
- **The twin proof** — `parseVox(narrateVox(intent)) === intent` for all six
  voices and synthetic ones; narrated voices re-scaffold identically.
- **Identity** — rephrased voices hash identically; different meanings hash
  differently; the scaffold carries the voice hash in its banner.
- **The catalog** — one provable trigger per error code.

## 6. API surface (`src/lib/gsic/gvox.ts`)

```ts
parseVox(source): GvParseResult          // voice → intent (+ GV-Exx errors)
scaffoldVox(intent): string              // intent → readable, deterministic GSL
narrateVox(intent): string               // intent → canonical English
canonicalIntent(intent): string          // stable-key canonical JSON
voiceHash(intent): string                // SHA-256 of the meaning
speakChip(source): GvCompileResult       // one call: intent + gsl + chip + hash
inferOperands(body): string[]            // rd/rs/rt referenced by a body
GVOX_VERSION, GVOX_TOOL, GVOX_FORMAT, GV_ERRORS, GVOX_LIMITS, VOX_DEFAULTS
```

## 7. Where it runs

Everywhere the machine runs: the ACADEMY tab's **Voice Studio** (speak →
scaffold → run a probe on the fresh die), every GVox lab in the three course
packs, and headless via `speakChip` (the battery, the release artifact kit).
Zero dependencies, pure TypeScript, Apache-2.0 — free for all humanity.
