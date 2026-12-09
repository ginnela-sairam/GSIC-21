# GSIC-21 — The 21-Iteration Master Plan

**From GENESIS to OMKAR: the full journey to the ultimate version.**

Every iteration is a complete, shippable milestone — never a half-step. The user
experience after each iteration must be strictly better than before.

---

## Phase I · Foundation (Iterations 1–6)
*The chip becomes a cloud artifact.*

### 1 · GENESIS ✅ (SHIPPED)
The complete foundation: AISC-1 PRAGATI ISA (60 instructions), GASM language +
assembler, deterministic simulator with CYCLE/EREG accounting, 64 virtual pins,
UART, the XINS extension mechanism, the Foundry web IDE, 7 showcase programs,
Apache-2.0 scaffolding. **Verification: 40/40 architectural checks.**

### 2 · LANGUAGE ✅ (SHIPPED)
GSL — the GSIC Specification Language (Language #2): define chips (pin banks,
memory maps, chip registers) and write custom XINS extensions in GSL itself.
The Foundry gained a chip picker (run YOUR silicon), a GSL editor with one-click
compile, an EXTENSIONS inspector and live chip registers. Ships with four chips:
the frozen PRAGATI-G1, its **bit-exact GSL twin**, ARYABHATA-G1 (math pack) and
GAGAN-C1 — the founder's GISC-21 CMIO cloud-I/O concepts as living silicon.
Symbolic XINS assembly (XINS MULH, …). **Verification: 101/101 checks.**

### 3 · FABRIC ✅ (SHIPPED)
The Virtual Fab: GSL compiles to a signed, versioned **cloud-GDS artifact**
(`.gsa`, format GAF-1) through a five-stage pipeline — parse, lint (DRC-lite),
resources (the CLOUD-180 virtual process: die area, EU-style energy class,
complexity), **self-certification vectors**, and SHA-256 signing. Artifacts are
content-addressed (`NAME@hash` — same chip, same ID, forever), carry their own
proof (embedded vectors re-run on every import: you never trust the author, the
artifact proves itself), and record fork lineage. The Foundry gained a FABRIC
tab with the die floorplan; `chips/` in the repo is a living gallery. **A chip
is a file. A chip is a repo. Verification: 168/168 checks.**

### 4 · PROTOCOL ✅ (SHIPPED)
GSP-1 — the GSIC Socket Protocol: a REST + SSE contract (15 endpoints) to
instantiate, program, feed and read chips running server-side. Artifacts
travel over the wire and are **admitted by proof** — re-hashed, embedded
vectors re-run — before any session exists. Every world input is journaled
and folded into a rolling **worldHash**; every rest point carries a
**stateHash** over the full machine (registers, memory, pins, cycle, energy,
every TX byte). `POST /replay` re-executes the journal bit-exactly; the
`.gsj` session export makes a run shareable and re-livable. The Foundry's
CLOUD tab drives remote chips live over SSE with a remote pin board and
serial console — and **the Twin Proof** re-executes the same journal locally
in the browser: LOCAL == REMOTE == REPLAY. Ships with the GspClient SDK
(browser + Node/Bun, zero dependencies), the Cloud Heartbeat program, and a
14-code error catalog. **Same chip, same determinism, browser or datacenter.
Verification: 237/237 checks, including live HTTP end-to-end.**

### 5 · TEJAS ✅ (SHIPPED — replanned by Advanced Awareness Autonomous mode)
The GPU receives its end card. **TEJAS-1**: a software-defined spatial compute fabric —
an R×C grid of processing elements configured *per kernel*; the kernel becomes the
hardware (dataflow activation, no instruction stream, MACC systolic chains, honest DMA
accounting). **GFlow** (Language #3, pulled forward from slot 6): a dataflow kernel
language whose compiler fuses 512 multiplies into 64 PEs across 2 deterministic waves.
**The End-Card Benchmarks** (measured, DMA counted, answers matched on both machines):
matmul8 at ×60.8 total / ×790 compute / ×22.8 energy vs the scalar AISC-1 core. And the
**Universal Chip Compatibility Layer**: clean-room GSIC-SYSTEM-1 profiles (M3-CLASS,
M5-CLASS, GSIC-ONE, MCU-CLASS + any user JSON) run as deterministic composite machines
— P/E core clusters, unified memory, MMIO-mapped fabric, system-scale attestations.
*Any chip is a file.* **Verification: 344/344 checks (237 legacy + 107 new).**

### 6 · BRIDGE ✅ (SHIPPED — moved from slot 5 by the re-plan; GFlow vacated it)
The original dream becomes physical. **GBP-1**, the GSIC Bridge Protocol:
checksummed JSON frames over USB-serial/stdio/WebUSB — and the physical world
enters the chip through the SAME journal GSP-1 defined (time never enters the
machine). The **Silicon Firewall** enforces safety in device firmware:
boot-safe outputs, direction locks, current budgets, rate limits, a fail-safe
watchdog. Ships with the deterministic **Virtual Gateway VGW-1** (a seeded
world — hardware or not, anyone can bridge today), real WebUSB/WebSerial
transports, flashable **ESP32 firmware** and a zero-dependency **Raspberry Pi
gateway** that also runs headless as a GSP-1 cloud agent. And the **Physical
Twin Proof**: re-execute the real world's journal on a fresh machine —
LOCAL == REPLAY. Reality, notarized, exportable as `.gbj`.
**Verification: 445/445 checks (344 legacy + 100 BRIDGE + 8 RPi wire).**

## Phase II · Language Renaissance (Iterations 7–11)
*The language family continues.*

### 7 · CLUSTER ✅ (SHIPPED)
**GICP-1 + GNet (Language #4)**: chips find each other. The virtual backplane —
boards as text, deterministic multi-chip clocks, discovery by name hash, the
Cluster Twin Proof, .gsb board artifacts.
**Verification: 119/119 new checks (577 total).**

### 8 · SCRIPT ✅ (SHIPPED)
**GScript (Language #5) — the Python of silicon.** Python-flavored significant
whitespace, functions with real stack frames (recursion included), if/elif/else,
while, for-in-range, bounds-checked arrays, and the GS standard library —
compiling **through GASM**: every line of high-level code becomes readable,
marked assembly (`; [line N] your source`) you can inspect and tweak. A
classic four-stage compiler (lexer → parser → checker → codegen) with a frozen
30-code diagnostic catalog, deterministic register allocation (R0..R10 pool,
R12 globals base, R13 FP, R14 LR, R15 SP), int32 semantics that match the
machine (wraparound, truncating division, arithmetic shift), and on-demand
runtime helpers. **Runs unchanged on every GSIC chip** — base ISA only.
**Verification: 131/131 new checks (708 total).**

### 9 · VERIFY ✅ (SHIPPED)
**GTest (Language #6)**: property-based tests over deterministic random worlds,
formal assertions over CYCLE/EREG bounds, measured coverage (ISA mnemonics,
words, assembly lines, GScript lines), and the determinism proof — every
suite runs twice and every state hash must match. Frozen GT-E01..E20
diagnostics. **Verification: 93/93 new checks (801 total).**

### 10 · ENERGY ✅ (SHIPPED)
**GPower (Language #7)**: EREG-driven optimization. Traced profiling with
energy by mnemonic and category, hot spots with GScript line mapping, the
honest idle-loop detector with priced SLEEP fixes, budget contracts and the
green class ladder (A+++…E from nJ per cycle — green silicon is quiet
silicon). **Verification: 89/89 new checks (890 total).**

### 11 · SHIELD ✅ (SHIPPED)
**GSec (Language #8): security policy for chips & artifacts.** Trust becomes
proof and policy becomes law. **Real Ed25519 signing** (RFC 8032, implemented
dependency-free in `ed25519.ts` — SHA-512 + the full curve, verified against
the RFC test vectors and cross-checked against node:crypto): a GSec identity
derives a true keypair; `sign chip` signs the canonical chip manifest
(GSIC-CHIP-1, domain-separated); `require signature` is the gate — a tampered
chip refuses to run at zero cycles. **Capability-scoped pins**: the die starts
DARK — no input pin, no output pin, no UART, no memory denial; the policy
grants exactly what the program needs (`pin out 0..5 allow`, `pin bank
"actuators" allow`, `uart allow`, `mem 90..110 deny`), and a pre-decode guard
enforces every PINW/PINR/PINWB/PINRB/TXP/RXP/LD/ST/PSH/POP before it
executes — violations fault (or **safe-halt**, exit 253) with cycle, address,
rule and action. **Sandboxed XINS**: `sandbox xins` means no extension runs
unless allowed, under declared cycle/energy budgets, with REAL static
reachability — the extension's GSL AST is analyzed for the surfaces it touches
(memory, pins, UART), and a denied surface is a policy error before a single
cycle runs (GS-E15). **The audit never lies**: every grant, signature,
violation and verdict lands in a deterministic ordered log — same policy +
same subject = the same audit, forever. Ships with the auto-policy generator
(least privilege, scanned from your program), 4 showcase policies, and the
SHIELD tab in the Foundry. **Verification: 133/133 checks (1023 total).**
*Trust is proof. Policy is law.*

## Phase III · Ecosystem (Iterations 12–16)
*Chips that find each other.*

### 12 · REGISTRY ✅ (SHIPPED)
The Docker-Hub-for-chips — and every listing carries its own proof. **GSR-1**: the
registry is a file (serialize your working genome to one `.gsr` bundle — commit it,
PR it, share it; import merges by replaying publishes + stars, deterministically).
**Admission by proof for five kinds**: chips re-hash + re-compile + re-run their
vectors (GAF-1), boards re-compile + re-admit embedded chips (GSB-1), systems
validate + construct as live composite machines (GSIC-SYSTEM-1 — the M3/M5 post-GPU
classes included), kernels recompile (GFlow), programs re-assemble (GASM). The gate
runs at publish AND again at install — a tampered listing cannot install.
**Content-addressed entries** (same artifact → same id, forever) with a per-package
version ladder; **forks carry double lineage** (the re-fabricated artifact's own
GAF-1/GSB-1 parent + the registry `forkOf` chain); **stars** are deterministic
sorted identities; **search** ranks deterministically (stars → name → tags →
namespace → description). **Real Ed25519 signatures stack**: chip listings sign the
exact GSec chip manifest — the seed genome's GAGAN-C1 signature is bit-identical to
the shipped GSec sample. The **seed genome** ships all 27 shipped artifacts (4 chips
including ARYABHATA-X1 — a REAL re-fabricated fork — 3 boards, 4 systems, 5 kernels,
11 programs), served read-only over GSP-1 (`GET /api/gsp/v1/registry`), and the
Foundry's REGISTRY tab makes installs functional: chips socket into the machine,
programs load the editor (and select their chip), boards mount in CLUSTER, systems
become the SYSTEM custom profile, kernels land in TEJAS. One `registryStateHash`
over the whole listing state; a frozen GR-E01..E16 catalog.
**Verification: 119/119 new checks (1142 total).** *The registry trusts nothing.*

### 13 · SYNTH — GSL → synthesizable Verilog (Yosys-validated)
### 14 · FAB-REAL — True RTL→GDS via OpenLane/OpenROAD (Sky130, GF180MCU)
### 15 · TENSOR ✅ (SHIPPED — replanned as MANAS-1, "the tensor mind")
Neural networks on PURE INTEGERS: the MANAS-1 Q16.16 engine (exact int32-limb
multiply proven against BigInt, frozen polynomial activations, a canonical
integer SGD trainer), the MANAS-T1 GSL chip (QMUL/QMAC/TACT/QRAND — bit-exact
with the golden model, self-certified through GAF-1), on-chip inference with
the TENSOR TWIN PROOF, the scalar base-ISA fallback, THE LEARNING CHIP (the
network retrains itself on-chip and reproduces the shipped weights
bit-exactly), GTDX-1 model artifacts (content-hashed, vector-proven,
tamper-evident), the honest end-card benchmark (15× cycles, 14× energy vs
the scalar core) and the TENSOR tab in the Foundry.
**Verification: 66/66 new checks (1319 total).** *AI you can notarize.*
### 16 · NET ✅ (SHIPPED — GDN-1, "the network becomes the machine")
Distributed silicon, honest to the wire. **GDN-1**: nets as text — nodes
(chips + GASM programs), links with real flight time (latency 1..8 ticks) and
bandwidth (1..8 datagrams/tick/direction), store-and-forward routing through
transit outboxes (the datagram hops, it never teleports), TTL 1..16, live
**link CUT/RESTORE** with counted loss, and the 16-word GDN window in every
node — discovery by name hash, 4-word datagrams, reply-to-sender, loopback.
**Edge agents**: seeded sensors (random/ramp/pulse streams onto owned input
pins — the world cannot fight a sensor), monitors (every watched pin
transition journaled), gateways (the world's door — injects journaled,
deliveries tapped). **The topology designer**: eight families (line, ring,
star, mesh, torus, tree, fat-tree, full) with EXACT analysis — diameter,
average hops, exhaustive bisection bandwidth, brute-force vertex cut — one
shared routing algorithm for designer, checker and runtime, and one click
from a designed topology to a compiled, running net (FABRIC-8 ships exactly
that output). The frozen GN-E01..E16 catalog. **The NET TWIN PROOF**: the
whole world journal (pins, injects, cuts, restores) re-executed on a fresh
fabric — LOCAL == REPLAY, network hash over every machine, queue, flight and
agent. **GSN-1 sessions** (.gsn.json): the net source + journal + attestation,
self-verifying on any runtime — forge the hash, the journal or the source and
verification fails. Five showcase nets (ECHO-2, RING-PIPE, SENSOR-MESH,
FAULT-LINE, FABRIC-8) and the NET tab in the Foundry.
**Verification: 126/126 new checks (1445 total).** *The network is the machine.*

## Phase IV · The World (Iterations 17–21)
*From classrooms to industry silicon.*

### 17 · OBSERVE ✅ (SHIPPED — GQuery, "the telescope over time")
Language #9: the past becomes queryable and the present observable —
deterministically, forever. **The GTR-1 flight recorder**: every run captured
as a full per-cycle state matrix (every register, pc, flag, pin, store, tx
byte and nanojoule at every cycle, 0..65,536), folded into one SHA-256
`traceHash` — and **Observer Neutrality is proven** (recording changes
nothing: a recorded run is byte-identical to an unrecorded one). **GQuery**:
eleven statements (`select / timeline / count / heatmap / energy / diff /
first / last / argmax / argmin / watch`) with the frozen GQ-E01..E16 catalog,
int32 semantics that match the machine, per-result `resultHash` (same query +
same trace = same hash, forever). **Time travel**: `stateAt(N)` at any past
cycle and `diff A vs B` temporal diffs — twin-proven against fresh golden
replays at EVERY instruction boundary. **Live telemetry**: `watch` plans run
LIVE during recording (LiveProbe) and over the recorded past — one fire rule,
two worlds, and **LIVE == PAST is a proven theorem**. **GTR-1 artifacts**
(`.gtr.json`): self-verifying by matrix rebuild + golden-machine replay —
five tamperings all caught, and a trace replayed on the wrong chip diverges.
**Verification: 145/145 new checks (1596 total).** *Every cycle is a fact.
Every fact is queryable.* The OBSERVE tab ships in the Foundry (record →
query → verify, with the LIVE==PAST badge shown live).
### 18 · ACADEMY ✅ (SHIPPED — GVox, "speak a chip into existence" + the full Academy)
Language #10 and the classroom. **GVox**: plain-English sentences compile
through a deterministic intent → readable GSL → runnable silicon — `a chip
called WEATHER-1`, `8 input pins called sensors`, `an instruction called AVG
that takes 2 cycles and 2 nanojoules` + `it computes { … }`, `prove AVG with
the vector (7, 10) gives 8`. The frozen GV-E01..GV-E16 catalog; operands
inferred from the body; defaults for everything optional; the **narrator**
speaks a chip back in canonical English and the **GVox TWIN PROOF** holds:
parse(narrate(x)) === x. **voiceHash** — SHA-256 over the canonical meaning:
same voice, same chip identity, forever. Six showcase voices (BLINKY-1,
WEATHER-1, ARYA-X1, CRYPTON-1, QUIET-1, ECHO-1), each spoken, compiled,
probed on fresh silicon and twin-proven.
**The Academy**: three course packs (SILICON-101 · CHIPMAKER-201 ·
CLOUDSILICON-301), eighteen lessons with real reading and real labs —
graded by RUNNING REAL SILICON: exit codes, UART bytes, memory words,
registers, pins, cycle budgets, nanojoule budgets, chip registers and
self-certification vectors. Grading is a pure function (same work = same
verdicts = same **labHash**, forever); transcripts fold into one SHA-256
**transcriptHash** per course. **The course proves itself**: every lab ships
a reference solution that passes its own criteria and no starter is a free
pass — verifyCourse() gates the build and every pack import. **GAC-1 course
packs** (.gac.json): a course as one content-hashed file, re-proven on
install. **The educator console**: deterministic classroom codes
(GSIC-XXXX), pack export/import, the gradebook with CSV export. The
ACADEMY tab ships in the Foundry (student view + the Voice Studio +
educator console). **Verification: 156/156 new checks (1746 total).**
*Speak it, and it is silicon. Teach it, and it is proven.*
### 19 · INDUSTRY ✅ (SHIPPED — GSpec + the SDK fleet + CI)
Language #11 and the professional stack: **the requirements are the law**.
**GSpec**: requirements-to-chip contracts — plain text that names its
evidence (`program "add2"`, `chip pragati`, an optional `world { feed …,
pin … }`) and writes `require ID "intent"` blocks of **measured
assertions** (thirteen forms: cycles, energy, exit, state, pins in/out,
mem, uart emits/empty, xins exists/cycles/energy, reg) — and the gate
checks every claim on the REAL golden Machine. The frozen triple:
**THE CONTRACT IS THE LAW** (canonical form + contractHash over
GSIC-GSPEC-V1; parse(canonical(x)) === x), **EVERY CLAIM IS MEASURED**
(cycles from CYCLE, energy from EREG, UART from the drained TX journal,
extension costs from the pack — unmeasurable is an error, never a pass),
**THE GATE NEVER LIES** (same contract + same evidence = same verdicts +
same gateHash, forever; capped daemon runs annotated as lower bounds).
GSC-1 packs: a contract as one self-verifying, tamper-evident file (the
canonical form is DERIVED from the fields — tamper any value and the
hash breaks). Frozen GSC-E01..E16 catalog. Five showcase contracts.
**The SDK fleet**: official **Python** (pure stdlib), **C99** (zero
dependency, gcc -Wall -Wextra -Wpedantic clean, ASan/UBSan clean) and
**Rust** (2021, zero dependency, frozen cargo twin suite) SDKs — each a
full GASM assembler + the AISC-1 golden Machine + the frozen JSON twin
contract — and the **CROSS-LANGUAGE TWIN PROOF** proven live in the
battery: add2 (130 cycles/162 nJ), aisc (180/225, incl. XINS SENS/CRC8),
echo (world-fed daemon) and cycles (396/444) produce IDENTICAL image,
cycles, EREG, TX bytes, exit codes and register files in TypeScript,
Python and C. The Python SDK also ships GAF-1 artifact verification
(canonicalJson + SHA-256 + content-addressed ids — verifies the real
shipped chips) and a dependency-free **GSP-1 client** for server-side
silicon. **CI integrations**: the `gsic-verify` composite GitHub Action,
this repo's own workflow, GitLab and Azure templates, and the gate
runner with honest exit codes (0 law holds / 1 a requirement failed / 2
no evidence) — plus a **negative-control contract** gated in CI to prove
the gate can say NO. The **on-prem gateway appliance spec** (three
profiles: Desk Fab / Team Gateway / Air-Gapped Fab) ships in
`docs/ONPREM-GATEWAY.md` — the appliance of GSIC-21 is a folder.
**Verification: 234/234 new checks (1980 total).** *Same chip, same
determinism — your language, your pipeline, your walls.* The SPEC tab
ships in the Foundry (contract studio + verdicts + SDK cards).
### 20 · STANDARD ✅ (SHIPPED — GSB-1, the GSIC Standards Body)
GSIC stops being a project and becomes infrastructure nobody owns and
everybody trusts. **The specification registry**: 14 ratified specs
(AISC-1 … GSB-1) with 48 normative clauses — the law of the stack, as
data — folded into one SHA-256 `specCorpusHash`, with a REG-01 drift gate
proving the registry and the live modules can never silently disagree.
**The GCONF-1 conformance suite**: 46 L1-CORE checks (AISC-1 — every
instruction family, int32 semantics, faults, pins, UART, declared
cycle/energy costs, determinism) + 6 L2-ARTIFACTS checks (GAF-1 —
format, content addressing, tamper detection), all through a frozen
**implementation-agnostic adapter protocol** (assemble / run / verify):
the same suite certifies the TypeScript reference live in the browser AND
the Python SDK live in the battery through its CLI — the suite has no
favorite child, and it can say NO (ten mutant implementations that lie
about cycles, bytes, registers, exits, pins, energy, images, faults or
artifacts all fail, loudly). The Iteration-19 frozen twin-contract
fixtures (add2 130/162, aisc 180/225, cycles 396/444, echo world-fed)
are standard test vectors. **THE CERTIFICATE NEVER LIES**: same
implementation + same suite = same `conformanceHash`, forever — no
dates, no signatories, no trust; the verdicts are their own proof.
**The governance engine**: the standards process as a deterministic
machine — Ed25519 board identities, proposals with constitutional
gates, signed ballots (one member, one vote), UNANIMITY to ratify, the
CHAIR's gavel, and an append-only hash-chained ledger whose history
cannot be rewritten (`verifyLedger` recomputes the chain, re-verifies
every signature and every quorum). The frozen GSB-E01..E16 catalog —
every code has a provable trigger. **The eternal constitution**: five
invariants (FREE FOREVER · DETERMINISM IS SACRED · THE ISA FREEZES ·
IDENTITY IS CONTENT · THE PROOF IS THE PRODUCT) with NO amendment path —
forks are legal, betrayal is not. The deterministic **charter**
(`charterHash`), the STANDARD tab in the Foundry (registry → certify →
constitution → live ledger → charter) and docs/STANDARDS-BODY.md.
**Verification: 80/80 new checks (2060 total).** *Nobody owns GSIC —
everybody can verify it.*

### 21 · OMKAR ✅ (SHIPPED — OMKAR-1 / GUBR-1, the Universal Block Runtime)

The chip's end card: **ANY CHIP IS A GRAPH. ANY GRAPH IS A FILE. ANY FILE
RUNS.** A chip class — an M3-class hybrid, an M5-class projection, a
32-lane SIMT part, a neural engine, a DSP, a dual-core in-order part, a
microcontroller, or a chip nobody has built yet — is a **GSIC-UBR-1 block
graph**: CORE blocks (real AISC-1 machines with a clock ratio and an energy
class), ENGINE blocks (TEJAS fabrics, MANAS tensor engines, or three-field
user-defined custom blocks), banked shared memory, and an interconnect with
a declared latency and bandwidth. The **OmkMachine** is one deterministic
clock: cores retire their `clock` instructions per tick in index order,
mailboxes deliver at `sendTick + latency` with per-link bandwidth slots,
DMA moves words at the declared bandwidth and stalls the issuer, and every
accelerator — fabric, tensor or custom — fires through **one uniform engine
door** (NCFG/NIN/NOUT/NLEN/NFIRE) that stalls the firing core for the
engine's honest tick cost. Energy is honest: the chip is ON for every tick
(idle nJ per block per tick), so a 10-core part on a one-core job is
honestly wasteful — the table says so. **THE UNIVERSAL TWIN PROOF** is the
headline: one program written once against the UBR-1 map runs on every
chip class that seats the blocks it needs, and the observable answer (exit
status, spoken bytes, published words) folds into one `resultHash`
**identical across topologies** while ticks and nanojoules differ honestly
— PAR-SUM: 893 ticks on the 32-lane class vs 16 893 on the MCU, same
answer; SIEVE: the MCU is honestly the cheapest chip; FABRIC MATMUL: the
Iteration-5 end-card checksum from any chip with a fabric. A GPU cannot
promise topology-independent answers; here it is a test — including the
NO-case (a mutant program that lies produces DIFFERENT, loudly).
**Backward compatibility is proven, not promised**: every shipped
GSIC-SYSTEM-1 profile compiles to a legacy-map graph that reproduces the
Iteration-5 CompositeMachine run bit for bit — system cycles, system
energy, per-core cycles/EREG/exit/TX and all 16 registers. **Any chip is
a file**: a user-written graph validates, runs, earns its `chipHash`
(SHA-256 of the canonical form — identity is content) and answers
identically to every built-in; the OMKAR tab's importer proves it live in
the browser. The 32-lane SIMT class is the GPU archetype itself,
clean-room, running as scalar AISC-1 lanes beside the fabric that ended
it — the end card, honoured honestly. **GUBR-1** was seated as the **15th
ratified specification** through the body's own process (propose → review
→ two Ed25519-signed ballots → the CHAIR's gavel, ledger verified), with
seven normative clauses. Ships with the OMKAR tab (class gallery, the
universal twin table, the legacy twin table, the importer, the release
banner), docs/OMKAR-GUBR1.md, the foundational paper, the global launch
kit, and GSIC-21 v1.0. **Verification: 115/115 new checks (2175 live this
session; standards battery 82/82 with GUBR-1 seated).** *Free forever, for
all humanity — our names, and everyone who joins after us, written into
the silicon of the cloud.*

---

## The 11-Language Family

| # | Language | Purpose | Iteration |
|---|----------|---------|-----------|
| 1 | GASM | Assembly of the AISC-1 core — the bedrock | 1 ✅ |
| 2 | GSL | Hardware description: define your own chips | 2 ✅ |
| 3 | GFlow | Dataflow kernels for the TEJAS post-GPU fabric | 5 ✅ |
| 4 | GNet | Interconnect topology between chips | 7 ✅ |
| 5 | GScript | High-level language — the Python of silicon | 8 ✅ |
| 6 | GTest | Verification & formal properties | 9 ✅ |
| 7 | GPower | Energy budgets & green profiles | 10 ✅ |
| 8 | GSec | Security policy for chips & artifacts | 11 ✅ |
| 9 | GQuery | Live telemetry queries | 17 ✅ |
| 10 | GVox | Human-language chip specification — speak a chip into existence | 18 ✅ |
| 11 | GSpec | Industry requirements-to-chip contracts | 19 ✅ |

## Operating Principles

1. **Free forever.** Client-side first; Apache-2.0 always; nobody pays a rupee,
   dollar, or euro to learn, teach, build, or run.
2. **Determinism is sacred.** Same program + same world inputs = same CYCLE, EREG,
   memory, output. Forever.
3. **The ISA freezes; chips evolve.** Growth only through XINS and chip definitions.
4. **Every iteration ships complete.** No feature flags for half-built dreams.
5. **Credit everyone.** `AUTHORS` grows with every contribution.
6. **Advanced Awareness Autonomous mode** (user directive, active from Iteration 3
   until OMKAR): each iteration self-reviews the plan, changes course when the
   vision demands it, and ships beyond the letter of the roadmap — without
   asking permission to be excellent.

## State Ledger

| Iteration | Status | Shipped In |
|---|---|---|
| 1 · GENESIS | ✅ DONE | Iteration 1 release |
| 2 · LANGUAGE | ✅ DONE | Iteration 2 release |
| 3 · FABRIC | ✅ DONE | Iteration 3 release |
| 4 · PROTOCOL | ✅ DONE | Iteration 4 release |
| 5 · TEJAS | ✅ DONE | Iteration 5 release (re-planned: post-GPU fabric + compatibility) |
| 6 · BRIDGE | ✅ DONE | Iteration 6 release (the physical bridge + proofs) |
| 7 · CLUSTER | ✅ DONE | Iteration 7 release (GICP-1 + GNet + the virtual backplane) |
| 8 · SCRIPT | ✅ DONE | Iteration 8 release (GScript 1.0 + the GS stdlib + VS Code grammar) |
| 9 · VERIFY | ✅ DONE | Iteration 10 release (GTest 1.0 — shipped with ENERGY, closing the gap left by the lost session) |
| 10 · ENERGY | ✅ DONE | Iteration 10 release (GPower 1.0 + the green certificate) |
| 11 · SHIELD | ✅ DONE | Iteration 11 release (GSec 1.0 + Ed25519 signing + the SHIELD tab) |
| 12 · REGISTRY | ✅ DONE | Iteration 12 release (GSR-1 + the seed genome + the REGISTRY tab) |
| 13 · SYNTH | ✅ DONE | Iteration 13 release (GSY-1: GSL → synthesizable Verilog, twin-proven by z3 BMC + iverilog co-sim, 83/83; the SYNTH tab; docs/SYNTH-GSY1.md) |
| 14 · FAB-REAL | ✅ DONE | Iteration 14 release (RTL→GDSII: yosys gates + SRAM macros, the pure-TS fab engine, byte-deterministic GDS, KLayout-validated 0-DRC; 28/28; the FAB tab; docs/FAB-GDS.md) |
| 15 · TENSOR | ✅ DONE | Iteration 15 release (MANAS-1: Q16.16 AI on pure integers, MANAS-T1 silicon, GTDX-1 model artifacts, the LEARNING CHIP, 66/66; the TENSOR tab; docs/TENSOR-MANAS.md) |
| 16 · NET | ✅ DONE | Iteration 16 release (GDN-1: distributed nets with latency/bandwidth/store-and-forward/TTL/fault injection, edge agents, the topology designer, the NET twin proof, GSN-1 sessions, 126/126; the NET tab; docs/NET-GDN1.md) |
| 17 · OBSERVE | ✅ DONE | Iteration 17 release (GQuery: the GTR-1 flight recorder, time travel + temporal diff, 11 query statements, live probes with LIVE == PAST proven, GTR-1 self-verifying trace artifacts, 145/145 — 1596 total; the OBSERVE tab; docs/GQUERY-LANGUAGE.md; the EDA toolchain hardened project-local in .eda) |
| 18 · ACADEMY | ✅ DONE | Iteration 18 release (GVox Language #10 + the full Academy: 3 course packs / 18 labs graded on real silicon with labHash + transcripts + GAC-1 self-certifying course packs + the educator console, 156/156 — 1746 total; the ACADEMY tab; docs/GVOX-LANGUAGE.md + docs/ACADEMY.md) |
| 19 · INDUSTRY | ✅ DONE | Iteration 19 release (GSpec Language #11: requirements contracts measured on real silicon + contractHash/gateHash + GSC-1 packs; Python/C/Rust SDKs with the CROSS-LANGUAGE TWIN PROOF (TS == Python == C bit-exact); GAF-1 verify + GSP-1 client in Python; CI integrations for GitHub/GitLab/Azure with the negative control; the on-prem gateway spec, 234/234 — 1980 total; the SPEC tab; docs/GSPEC-LANGUAGE.md + docs/SDK-GUIDE.md + docs/ONPREM-GATEWAY.md) |
| 20 · STANDARD | ✅ DONE | Iteration 20 release (GSB-1: the spec registry with specCorpusHash + REG-01 drift gate, the GCONF-1 conformance suite — 46 L1-CORE + 6 L2-ARTIFACTS checks through the frozen adapter protocol, TS reference + Python SDK certified live, ten mutants caught; the governance engine — Ed25519 board, signed ballots, unanimity, hash-chained ledger, GSB-E01..E16; the eternal constitution + the charter, 80/80 — 2060 total; the STANDARD tab; docs/STANDARDS-BODY.md) |
| 21 · OMKAR | ✅ DONE | Iteration 21 release (OMKAR-1 / GUBR-1: the Universal Block Runtime — ANY CHIP IS A GRAPH, ANY GRAPH IS A FILE, ANY FILE RUNS; eight public archetypes incl. the 32-lane SIMT class; one uniform engine door for TEJAS/MANAS/custom blocks; mailboxes with latency/bandwidth law + DMA + honest idle energy; THE UNIVERSAL TWIN PROOF — one program, every chip class, one resultHash; the legacy twin bit-for-bit on all four SYSTEM-1 profiles; GUBR-1 ratified as the 15th spec through the body's own process, 115/115 + standards 82/82; the OMKAR tab; docs/OMKAR-GUBR1.md + the paper + the launch kit; GSIC-21 v1.0) |

*This document is the canonical roadmap. The in-app roadmap renders from
`src/lib/gsic/roadmap.ts` — keep both in sync.*
