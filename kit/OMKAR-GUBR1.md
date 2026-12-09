# GUBR-1 — The Universal Block Runtime

**GSIC-21 Iteration 21 "OMKAR" · Specification GUBR-1 v1.0 · ratified in Iteration 21**

> ANY CHIP IS A GRAPH. ANY GRAPH IS A FILE. ANY FILE RUNS.

TEJAS (Iteration 5) gave the GPU its end card: a fabric whose shape is the
kernel. OMKAR gives the chip its end card. A chip class — an M3-class hybrid,
an M5-class projection, a 32-lane SIMT part, a neural engine, a DSP, a
dual-core in-order part, a microcontroller, or a chip nobody has built yet —
is described as a **GSIC-UBR-1 block graph**: CORE blocks (real AISC-1
machines with a clock ratio and an energy class), ENGINE blocks (the TEJAS
fabric, the MANAS tensor engine, or a user-defined custom block), banked
shared memory, and an interconnect with a declared latency and bandwidth.

Every class is a small JSON document. Anyone can write one. It validates, it
runs, and it earns a `chipHash` — the SHA-256 of its canonical form — like
any built-in. **Any chip is a file, not a permission.**

```
{
  "format": "GSIC-UBR-1",
  "id": "my-chip", "name": "My First Chip",
  "blocks": [
    {"id": "p0", "kind": "core", "clock": 2, "energyScale": 1.0, "role": "P"},
    {"id": "tejas", "kind": "fabric", "rows": 6, "cols": 8,
     "kernels": ["matmul8", "dot8", "vecadd8", "relu8", "fir4"]}
  ],
  "shared": {"words": 2048, "banks": 4},
  "interconnect": {"latency": 1, "bandwidth": 8}
}
```

## 1 · The block model

| Block | Fields | Meaning |
| --- | --- | --- |
| `core` | `clock` (1..8), `energyScale`, `role` (P/E/I/L) | A real AISC-1 machine retiring `clock` instructions per system tick, energy scaled by class |
| `fabric` | `rows`, `cols`, `kernels[]` (open GFlow library ids) | A TEJAS-1 PE grid; each kernel compiles for the block's own geometry and seats one engine-table entry |
| `tensor` | `layers[]`, `seed` | A MANAS Q16.16 engine (dense + softmax); weights derive deterministically from the seed — a model is content, not a download |
| `custom` | `op` (`conv1d`/`map`/`reduce`), `taps`/`a`/`b` | A user-defined block described in the graph itself — three JSON fields |

Limits (OMKAR-1 v1.0): 32 cores, 8 engines, 40 blocks, 16 banks, 12 272
shared words inside the 16 384-word core space.

## 2 · The UBR-1 system map

The top of every core's address space carries a 32-word MMIO window, then
the shared memory:

```
sharedBase + 0  COREID  RO   this core's index in the graph
             1  NCORES  RO   number of cores on the chip
             2  MBSTAT  RO   delivered messages waiting in my mailbox
             3  MBRX    RO   pop the oldest delivered message
             4  MBDST   WO   destination core index for the next MBTX
             5  MBTX    WO   write → enqueue one word to that core
             6  MBSENT  RO   messages I have sent
             7  DMASRC  WO   shared-memory source address (absolute)
             8  DMADST  WO   shared-memory destination address
             9  DMALEN  WO   write n → fire an n-word DMA copy
            10  DMACYC  RO   ticks of the last DMA
            11  DMAERG  RO   total DMA energy, nJ × 100
            12  NSTAT   RO   0 idle · 2 done · 3 fault
            13  NCFG    WO   engine-table index to configure
            14  NIN     WO   input address (shared memory, absolute)
            15  NOUT    WO   output address
            16  NLEN    WO   input length in words (custom ops)
            17  NFIRE   WO   write 1 → fire the configured engine
            18  NCYC    RO   engine cycles of the last run
            19  NERG    RO   engine energy of the last run, nJ × 100
            20  NFIR    RO   work units of the last run
            21  NRUNS   RO   total engine runs
            22  NTOTCYC RO   total engine cycles
            23  CLK     RO   the system tick counter — deterministic time
sharedBase + 32 …       the shared memory (dataBase .. dataEnd)
```

**One uniform engine door.** The TEJAS fabric, the MANAS tensor engine and a
user-defined FIR block are fired through the same four registers
(`NCFG/NIN/NOUT/NFIRE`). A program that drives one engine drives them all.

## 3 · The deterministic clock

One system tick, in order:

1. `tick++`; then every core whose machine is `running` and not stalled
   executes `clock` instructions (core index order);
2. mailbox writes schedule delivery at `sendTick + latency`, one link slot
   per `bandwidth` words per tick — the schedule is law, never a hint;
3. `DMALEN` copies at the declared bandwidth and stalls the issuing core for
   `latency + ceil(len / bandwidth)` ticks;
4. `NFIRE` runs the configured engine and stalls the firing core for
   `ceil(engineCycles / engineClock)` ticks.

**Energy honesty.** The chip is ON for every tick it runs: each core charges
`0.05 nJ × energyScale`, each engine block `0.3 nJ`, each bank `0.01 nJ` per
tick; DMA charges `0.15 nJ/word`, messages `0.4 nJ/word`. A 10-core part on
a one-core job is honestly wasteful — the table says so.

## 4 · The Universal Twin Proof

The headline. Write a program ONCE against the UBR-1 map; run it on every
chip class that seats the blocks it needs. The **observable answer** — exit
status, spoken bytes, published shared words — hashes into one `resultHash`
that is **identical across topologies**, while ticks and nanojoules differ
honestly:

| Program | Classes | Answer | Story |
| --- | --- | --- | --- |
| PAR-SUM (1200 terms, mailbox reduce) | 8/8 | P=19210 everywhere | 32-lane SIMT finishes in 893 ticks; the MCU needs 16 893 — parallelism scales, the answer never moves |
| SIEVE (primes < 200, core 0 only) | 8/8 | N=46 everywhere | the MCU is the *cheapest* chip; idle energy grows with the die |
| FABRIC MATMUL (C = A×B) | 3/3 (fabric seated) | C=2 everywhere | the Iteration-5 end-card checksum, now reachable from any chip with a fabric |
| TENSOR FORWARD (16→32→4 softmax) | 1/1 (NPU) | A=argmax | the MANAS engine through the same door |
| DSP FIR (custom block, 64 samples) | 1/1 (DSP) | D=−64 | a three-field user block through the same door |

Topology-independent determinism is what a GPU cannot promise. Here it is a
test (`scripts/test-omkar.ts`, section E).

## 5 · Backward compatibility, proven

Every shipped GSIC-SYSTEM-1 profile (M3-class, M5-class, GSIC-ONE,
MCU-class) compiles to a graph with the legacy `SYSTEM-1` map (16-word
window, `TSTAT/TCFG/TA/TB/TOUT/TFIRE`). The OMKAR runtime then reproduces
the Iteration-5 CompositeMachine run — system cycle count, system energy,
per-core cycles, EREG, exit codes, TX bytes and all 16 registers — **bit
for bit**. The chip classes you already ran run unchanged, and the battery
proves it (section I).

## 6 · The compatibility catalog (8 public archetypes)

| Class | Cores | Engines | The archetype |
| --- | --- | --- | --- |
| `m3-class` | 4P + 4E | TEJAS 6×8 | the performance-hybrid generation |
| `m5-class` | 4P + 6E | TEJAS 8×8 | the projection — a future chip, already running |
| `gsic-one` | 1P | TEJAS 4×8 | the native reference machine |
| `mcu-class` | 1E | none | the embedded world, honestly |
| `rv-class` | 2×I | none | the open in-order dual-core |
| `gpu-class` | 32×L | none | the SIMT archetype as 32 scalar lanes |
| `npu-class` | 1E | MANAS 16·32·4 | the neural engine |
| `dsp-class` | 1E | custom FIR 8-tap | the signal processor |

Clean-room note: every class is an educational model of a **public design
archetype** executing the open AISC-1 ISA — no proprietary RTL, microcode or
ISA encodings. "M3-class" names a public topology the way
"IBM-PC-compatible" once did.

## 7 · Normative clauses (GUBR-1)

1. **MUST** — A chip class is a GSIC-UBR-1 graph document; its identity is
   the SHA-256 of its canonical form (`chipHash`) — same graph, same chip,
   forever.
2. **MUST** — Every block declares its cost honestly: cores carry `clock`
   and `energyScale`, engines carry their clock, the interconnect carries
   latency and bandwidth — and the runtime charges idle energy per block
   per tick.
3. **MUST** — All accelerators fire through one uniform engine door
   (`NCFG/NIN/NOUT/NLEN/NFIRE`); the firing core is stalled for the
   engine's honest tick cost.
4. **MUST** — Mailbox delivery obeys the declared link latency and
   bandwidth, in core order; DMA moves words at the declared bandwidth —
   the schedule is law, never a hint.
5. **MUST** — **THE UNIVERSAL TWIN**: the observable answer (exit status,
   spoken bytes, published words) of a correct program is identical across
   every chip class that seats the blocks it needs, while ticks and energy
   differ honestly.
6. **MUST** — Backward compatibility is proven, not promised: every shipped
   GSIC-SYSTEM-1 profile compiles to a legacy-map graph that reproduces the
   Iteration-5 CompositeMachine run bit for bit.
7. **MAY** — Anyone may add a chip class — a user-written graph validates,
   runs and earns its `chipHash` like any built-in. Any chip is a file, not
   a permission.

The frozen error catalog is OMK-E01..OMK-E14 (format, ids, blocks, cores,
engines, links, limits, interconnect, map) — every code with a provable
trigger in the battery.

## 8 · Where it lives

- Runtime: `src/lib/gsic/omkar.ts` (graph format, validation, chipHash,
  engine table, OmkMachine, universal twin, legacy twin)
- Programs: `src/lib/gsic/omkar-programs.ts` (the five programs of the
  twin table)
- Battery: `bun scripts/test-omkar.ts` — 115 checks, ten sections
- UI: the OMKAR tab in the Foundry
- Spec seat: GUBR-1 in the Standards registry (Iteration 21)

---

*GSIC-21 — free for all humanity, Apache-2.0, forever. Any chip is a graph.
Any graph is a file. Any file runs.*
