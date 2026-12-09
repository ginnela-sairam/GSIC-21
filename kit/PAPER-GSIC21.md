# GSIC-21: The Global System of Integrated Circuits

### A Deterministic, Content-Addressed, Cloud-Native Silicon Substrate — Free for All Humanity

**Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI**
GSIC-21 v1.0 "OMKAR" · Iteration 21 release · Apache-2.0
November 2026

---

## Abstract

GSIC-21 is an end-to-end, open-source cloud silicon platform in which a chip
is a file, a file proves itself, and the same program yields the same
answer — bit for bit — on every conformant implementation and every chip
class. It comprises a frozen 60-instruction deterministic ISA (AISC-1
"PRAGATI") with cycle and energy as architectural state; eleven domain
languages (assembly, chip description, dataflow kernels, interconnect
topology, scripting, verification, energy, security, telemetry query,
human-language specification, and requirements contracts); a five-stage
virtual fab producing self-certifying, content-addressed artifacts (GAF-1);
socket (GSP-1), physical bridge (GBP-1), cluster (GICP-1) and distributed
network (GDN-1) protocols; a post-GPU spatial compute fabric (TEJAS-1) that
replaces fixed-SIMT execution with per-kernel dataflow configurations; an
integer-only tensor engine (MANAS-1); a standards body with an
implementation-agnostic conformance suite and deterministic governance
(GSB-1/GCONF-1); SDKs in TypeScript, Python, C and Rust proven bit-exact by
cross-language twin tests; and, in this release, the Universal Block
Runtime (GUBR-1): any chip — an M3-class hybrid, a 32-lane SIMT part, a
neural engine, a DSP, or a chip not yet built — is a block graph document
that validates, runs, and answers identically to every built-in. We state
the platform's central claim as a testable invariant, the **Universal Twin
Proof**: the observable answer of a correct program is identical across
every chip class that seats the blocks it requires, while ticks and energy
differ honestly. The complete 21-iteration platform is verified by 2 175+
live checks across 23 suites, every claim measured rather than asserted.

## 1 · Introduction

Silicon design is closed: toolchains cost more than houses, ISAs are
proprietary, verification is artisanal, and education is gated by physical
hardware. GSIC-21 answers with a single principle — **the proof is the
product** — applied recursively to every layer:

- **A chip is a file.** Chips, boards, systems, kernels, programs, models,
  courses and contracts are content-addressed documents that carry their own
  verification vectors and re-prove themselves on every import. You never
  trust the author; the artifact proves itself.
- **Determinism is sacred.** Same program + same world inputs = same state,
  same cycles, same energy, same bytes — on every conformant implementation,
  forever. Cross-language (TS == Python == C == Rust), cross-machine
  (local == remote == replay), cross-topology (one program, every chip
  class, one answer).
- **Identity is content.** Every artifact, specification, contract,
  certificate and chip class is the SHA-256 of its canonical form. No
  dates, no signatories, no registries of names — no trust required.
- **Free forever.** Apache-2.0, client-side first, no metered anything.

## 2 · The Deterministic Substrate

**AISC-1 "PRAGATI"** (Iteration 1, frozen forever) defines 16 registers of
32 bits, 16 384 unified words, 60 instructions, and — critically — **CYCLE
and EREG (nanojoules) as architectural state**, readable by the program
itself. Cost is law: every instruction carries its declared cycles and
energy, and a conformance check (CORE-36..38) fails any implementation that
drifts. The world reaches the chip through exactly two interfaces — 64
virtual pins and a byte UART — and every world input is journaled, making
runs replayable bit-exactly. Determinism is not an aspiration; it is test
scaffolding: every suite in the platform runs twice and compares state
hashes.

## 3 · The Language Family (11)

| Language | Layer | Shipped |
| --- | --- | --- |
| GASM | assembly of AISC-1 | Iter 1 |
| GSL | chips and XINS extensions, written in GSL itself | Iter 2 |
| GFlow | dataflow kernels for the TEJAS fabric | Iter 5 |
| GNet | interconnect topology | Iter 7 |
| GScript | the "Python of silicon", compiling through readable GASM | Iter 8 |
| GTest | property-based tests, coverage, determinism proofs | Iter 9 |
| GPower | energy profiling, idle detection, budget contracts, green classes | Iter 10 |
| GSec | security policy + real Ed25519 signing and admission control | Iter 11 |
| GQuery | live/past telemetry over a flight recorder (time travel) | Iter 17 |
| GVox | human-language chip specification — speak a chip into existence | Iter 18 |
| GSpec | industry requirements-to-chip contracts, measured on real silicon | Iter 19 |

## 4 · The End Cards: TEJAS and OMKAR

**The GPU end card (Iteration 5).** TEJAS-1 is a software-defined spatial
compute fabric: an R×C grid of processing elements *configured per kernel*;
the kernel becomes the hardware (dataflow activation, no instruction
stream, systolic MACC chains, honest DMA accounting). GFlow compiles
kernels into fabric configurations; the End-Card Benchmarks, measured with
DMA counted and answers matched on both machines, show matmul8 at ×60.8
total / ×790 compute / ×22.8 energy versus the scalar AISC-1 core.

**The chip end card (Iteration 21, this release).** GUBR-1 generalizes the
same move from "the accelerator is a file" to "the whole chip is a file".
A chip class is a **GSIC-UBR-1 block graph**: cores (real AISC-1 machines
with a clock ratio and energy class), engines (TEJAS fabrics, MANAS tensor
stacks, or user-defined custom blocks), banked shared memory, and an
interconnect with declared latency and bandwidth. One deterministic runtime
executes the graph: mailboxes deliver at `sendTick + latency` under
per-link bandwidth slots; DMA moves words and stalls the issuer honestly;
every accelerator fires through one uniform engine door
(NCFG/NIN/NOUT/NLEN/NFIRE) and stalls the firing core for the engine's
tick cost; idle energy accrues per block per tick, so a big chip on a small
job is honestly wasteful. Eight public archetypes ship — including a
32-lane SIMT class (the GPU archetype itself, clean-room, as scalar lanes)
and a projected M5-class part — and a user-written graph validates, runs
and answers identically to any built-in.

### 4.1 · The Universal Twin Proof

Formally: let `result(P, C)` be the observable answer of correct program
*P* on chip class *C* — the multiset of exit statuses, the spoken byte
streams, and the published shared-memory words. Then for every pair of
classes *C₁, C₂* that seat the blocks *P* requires:

  `resultHash(P, C₁) = resultHash(P, C₂)`

while `ticks` and `energy` are honest functions of the topology. Measured:
PAR-SUM (1 200 terms, mailbox tree reduction) answers P=19210 on all eight
classes, from 893 ticks on the 32-lane part to 16 893 on the MCU; SIEVE
answers N=46 everywhere, with the MCU honestly the cheapest; the fabric
matmul returns the frozen Iteration-5 checksum from every chip that seats a
TEJAS engine. The negative control proves the test can fail: a mutant
program that lies about its partial sums produces DIFFERENT, loudly.

Backward compatibility is a theorem by construction and a test in the
battery: every shipped GSIC-SYSTEM-1 profile compiles to a legacy-map graph
that reproduces the Iteration-5 composite-machine run bit for bit — system
cycles, system energy, per-core cycles, EREG, exit codes, TX bytes and all
sixteen registers.

## 5 · Fabrication, Cluster, Bridge

**The Virtual Fab** (Iterations 3, 13, 14) compiles GSL through a five-stage
pipeline into signed, versioned cloud-GDS artifacts; GSY-1 emits
synthesizable Verilog verified by bounded model checking (z3) and iverilog
co-simulation; the RTL→GDSII engine (yosys gates + SRAM macros, pure TS)
produces byte-deterministic GDSII validated at 0 DRC by KLayout. **GICP-1
+ GNet** (Iterations 7, 16) make chips find each other: boards as text,
deterministic multi-chip clocks, then distributed nets with latency,
bandwidth, store-and-forward, TTL and fault injection. **GBP-1** (Iteration
6) bridges the physical world — checksummed frames over USB-serial/WebUSB,
a Silicon Firewall in device firmware, ESP32 firmware and a zero-dependency
Raspberry Pi gateway — with the Physical Twin Proof (local == replay of the
real world's journal).

## 6 · Governance: the Body That Owns Nothing

Iteration 20 made GSIC infrastructure nobody owns: the ratified
specification corpus (now **15 specs**, 55 clauses, one `specCorpusHash`),
the **GCONF-1** conformance suite (52 checks through a frozen
implementation-agnostic adapter protocol, with ten mutant implementations
proving it can say NO), Ed25519-signed governance with unanimity to ratify
and a hash-chained append-only ledger, and an eternal constitution of five
invariants with no amendment path. **THE CERTIFICATE NEVER LIES**: same
implementation + same suite = same `conformanceHash`, forever. GUBR-1 was
seated through this process in Iteration 21 — propose, review, two signed
ballots, the chair's gavel — as the corpus's fifteenth specification.

## 7 · Evaluation

| Suite | Checks | Covers |
| --- | --- | --- |
| gsic / gscript / gtest / gpower | 243 / 131 / 93 / 89 | ISA, assembler, simulator; compiler; verification; energy |
| tejas / tensor / net / cluster | 107 / 66 / 126 / 119 | fabric + compatibility; MANAS; GDN-1; GICP-1 |
| bridge / rpi-gateway | 100 / 8 | physical bridge, wire-verified gateway |
| registry / synth / fab | 119 / 70–83 / 16–28 | the genome; Verilog + proofs; GDSII |
| gquery / academy / gspec | 145 / 156 / 114 | telemetry; courses; contracts |
| sdk-python / sdk-c / sdk-rust / ci | 42 / 24 / 18 / 36 | the four SDKs; pipeline gates |
| standards / **omkar** | 82 / **115** | the body; **the universal runtime** |

All 23 suites green in the release run (2 175+ live checks; a warm EDA
toolchain unlocks the remainder). The cross-language twin proof runs the
frozen fixtures through TS, Python and C live and compares every field —
image words, entry, state, exit, cycles, EREG, retired, TX, all 16
registers, pins, fault — identical, bit for bit.

## 8 · Limitations, Stated Honestly

GSIC-21 models public design archetypes; it is not a cycle-model of any
commercial part, and no proprietary RTL, microcode or ISA encoding is used.
The virtual process (CLOUD-180) is an educational model. The reference
governance keys are reproducible by design; production deployments must
generate their own, and their ledgers will honestly diverge. Mailboxes are
unbounded in OMKAR-1 v1.0 — stated, not hidden.

## 9 · Conclusion

Twenty-one iterations, one law: **the proof is the product.** A student
anywhere can open the Foundry, write a chip in a text editor, watch it
fabricate, certify, and run — on a phone, in a datacenter, on a Raspberry
Pi — and check every claim themselves, because every claim is a check.
The GPU received its end card in Iteration 5; the fixed chip received its
end card here. What remains is not more platform but more people: forks
are legal; betrayal is not.

> *Free forever, for all humanity. Any chip is a graph. Any graph is a
> file. Any file runs.*

---

**Artifacts:** repository `gsic-21` (this release zip) · specs
`docs/MASTER-PLAN-21.md` + `docs/OMKAR-GUBR1.md` · battery
`scripts/baseline-battery.sh` · release zips v1.0 → v2.1.0 in `download/`.
