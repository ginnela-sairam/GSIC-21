# The GSIC Academy — Silicon for Every Student

**Iteration 18 "ACADEMY" · `src/lib/gsic/academy.ts` + `academy-courses.ts` ·
battery: `scripts/test-academy.ts` (156 checks) · course text: CC BY-SA 4.0**

> *Teach it, and it is proven.*

A real computer-architecture lab with zero install: every course, lesson and
exercise runs on the same deterministic Machine the Foundry runs — in the
browser, free, forever. The grader is not a diff against a text file; it
assembles the student's work, loads a real die and runs it.

## 1. The three frozen guarantees

1. **THE COURSE PROVES ITSELF** — every lab ships with a reference solution
   that passes every one of its own criteria, and no starter is a free pass.
   `verifyCourse()` is the gate — at build time (the battery), at pack time
   and again at pack-import time. A course that cannot be solved cannot
   ship; a course that grades itself too easily is caught by the same gate.
2. **GRADING IS A PURE FUNCTION** — `gradeLab(lab, submission)` runs real
   silicon and returns the same verdicts, the same score, the same
   **labHash** (SHA-256 over labId + verdicts) for the same work, forever.
   No timestamps, no randomness, no partial credit for effort.
3. **THE TRANSCRIPT IS A LEDGER** — each graded lab folds into a
   `CourseProgress`; the whole course folds into one SHA-256
   **transcriptHash**. Same completed work, same transcript. Passing is
   sticky (a later failure never un-passes a lesson); the score keeps the
   best attempt.

## 2. The curriculum (3 course packs · 18 lessons)

### SILICON-101 — Your First Cloud Chip *(Beginner)*
1. **The Machine Awakens** — registers, cycles, exit codes (lab: your first `HALT 42`)
2. **Loops and the Sum of Numbers** — compare-and-branch, the countdown idiom (lab: sum 1..10 → MEM[100])
3. **Memory Is a Big Array** — base+offset addressing (lab: squares into MEM[200..207])
4. **The Machine Decides** — flags and signed branches (lab: find the maximum)
5. **Pins: The Chip Reaches Out** — PINW/PINWB, the pin bank image (lab: drive `0b1010`)
6. **The Chip Speaks** — UART, ASCII as your alphabet (lab: send `GSIC-21!` byte-exact)

### CHIPMAKER-201 — Describe Your Own Silicon *(Intermediate)*
1. **Your First Chip in GSL** — pins/mem/regs blocks (lab: compile CLASSROOM-1 with real banks)
2. **Teach It a New Instruction** — XINS: operands, latency, energy (lab: DOUBLE, proven)
3. **Speak a Chip into Existence** — GVox (lab: voice SPOKEN-1 with a proven vector)
4. **The Self-Certifying Chip** — vectors as promises (lab: fix the lying vector)
5. **Energy Is Architecture** — EREG, the busy-wait scam, SLEEP at 10% (lab: wait 50 cycles under 8 nJ)
6. **The Honest Counter** — chip registers as bookkeeping (lab: HONEST-1 counts its own ops)

### CLOUDSILICON-301 — Systems, Proofs and the Final Project *(Advanced)*
1. **GScript: the Python of Silicon** — recursion on real stack frames (lab: fib(10) over UART)
2. **Prove It Before You Ship It** — the sieve as verification (lab: primes under thirty)
3. **Ask the Machine: Cycles Are Real** — RDCY/RDER, measure don't guess (lab: the 35-cycle loop, computed)
4. **The Tensor Mind** — MANAS-T1, Q16.16, deterministic QRAND (lab: the first random number, bit-exact)
5. **Checksums: Trust on a Wire** — the XOR fold (lab: fold eight words, exit with the fold)
6. **The Final Project: GRADUATE-1** — everything, spoken (lab: CLAMP with two proven vectors + honest ops)

Readings are real teaching (2–3 paragraphs per lesson, CC BY-SA 4.0); every
lab is graded on real silicon.

## 3. The criterion kinds (the grader's vocabulary)

| Kind | Checks |
|---|---|
| `exit` | the program's exit code |
| `tx` | the exact UART byte stream |
| `mem` | one memory word, after the run |
| `reg` | one core register, after the run |
| `pinsOut` | the output pin-bank image |
| `cyclesMax` | cycle budget (honest, measured) |
| `energyMax` | nanojoule budget (honest, measured) |
| `chipReg` | a chip-defined register, after the run |
| `bank` | the die's pin-bank geometry (GSL/GVox labs) |
| `vectorsPass` | the chip's self-certification vectors all pass (≥ 1 required) |

Lab kinds: `gasm` (run on a built-in chip), `gscript` (compiled through
GASM by the GScript compiler), `gsl` (compiled by the GSL toolchain, then
probed), `gvox` (spoken by GVox, then probed). Measured honesty, from the
battery: the 50-cycle busy wait burns **152 cycles / 152 nJ**; `SLEEP 50`
costs **51 cycles / 6 nJ**. The energy lab grades against those real numbers.

## 4. GAC-1 course packs (.gac.json)

A course is one file: format `GAC-1`, the full course (readings, labs,
starters, solutions, criteria), license `CC BY-SA 4.0`, and a `packHash` —
SHA-256 over the canonical course. **The pack proves itself on install**:
`parsePack()` re-hashes the course, then re-runs every reference solution
against its own criteria. A tampered title, solution or criterion is refused
(hash mismatch); a correctly re-hashed pack whose solutions cannot pass is
refused too (the self-certification gate). Tampering is proven by the
battery from four directions.

## 5. The educator console

- **Classroom codes** — `classroomCode(educator, term)` → `GSIC-XXXX`:
  deterministic, case/space-insensitive, different per educator. Same class,
  same code, forever.
- **Student exports** — a student's progress JSON (name + CourseProgress +
  transcriptHash) parses into a gradebook record; garbage is refused.
- **The gradebook** — roster × labs, PASS/—/FAIL per lab, completion
  fraction, transcript prefix — exported as deterministic CSV.

## 6. API surface (`src/lib/gsic/academy.ts`)

```ts
COURSES                                  // the three course packs
gradeLab(lab, submission): GradeResult   // run real silicon, grade, notarize
verifyCourse(course) / verifyAllCourses()// the self-certification gate
freshProgress / recordProgress           // the pure progress ledger
courseCompletion / transcriptText        // fractions and the human transcript
packCourse / serializePack / parsePack   // GAC-1 artifacts
classroomCode / parseStudentExport / gradebookCsv   // the educator console
```

## 7. Where it runs

The ACADEMY tab in the Foundry: the student view (courses → lessons →
reading → lab → GRADE, with live criteria results and the transcript), the
Voice Studio (GVox: speak a chip, run a probe on the fresh die) and the
educator view (classroom codes, pack export/import with live verification,
the gradebook). Progress persists in the browser; transcripts and packs are
files. Free forever, for all humanity — Apache-2.0 code, CC BY-SA 4.0 text.
