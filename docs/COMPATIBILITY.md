# Universal Chip Compatibility — Any Chip Is a File

**GSIC-21 · Iteration 5 "TEJAS" · The Compatibility Layer**

Authors: **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** & **gsic.tsc**
License: Apache-2.0 — free for all humanity.

> *"If a user wants to make and run an Apple M3 or M5 or any other chips or blocks —
> it must run and be fully functional."* — the founder's directive, Iteration 5.

---

## 1. What "compatible" means here — the clean-room line

GSIC-21 will never ship anyone's proprietary silicon, and it does not need to.
What it ships — completely, freely, legally — is the **architecture class**:

- the **hybrid performance/efficiency core topology** (P-cores + E-cores) — a publicly
  documented microarchitecture concept, used here with our own open AISC-1 ISA;
- **unified shared memory** at word granularity, with a real MMIO window;
- an **accelerator complex** — where the proprietary GPU would sit, we place the open
  **TEJAS fabric**. The GPU end card applies inside compatibility systems too:
  M3-class *with the GPU deleted and TEJAS in its seat*.

**Honesty statement.** These are educational architectural models executing the open
AISC-1 ISA. They are NOT cycle-models of any commercial part, and no proprietary RTL,
microcode, or ISA encoding is used, reverse-engineered, or reproduced. "M3-class" names
a public design archetype — the way "IBM-PC-compatible" once did — and says exactly
as much, and exactly as little.

## 2. The mechanism — GSIC-SYSTEM-1

A system class is a small JSON document:

```json
{
  "format": "GSIC-SYSTEM-1",
  "id": "m3-class",
  "name": "M3-Class Hybrid SoC",
  "compatibility": "M3-class topology (clean-room)",
  "process": "CLOUD-180",
  "cores": [
    { "name": "P0", "kind": "P", "ipc": 2, "energyScale": 1.0 },
    { "name": "E0", "kind": "E", "ipc": 1, "energyScale": 0.6 }
  ],
  "memory": { "words": 2048 },
  "fabric": { "rows": 6, "cols": 8 },
  "sharedBase": 14320,
  "notes": [ "clean-room, public concepts only" ]
}
```

- **cores** — up to 16 AISC-1 machines; `P` retires `ipc` instructions per system tick
  (2), `E` retires 1 and burns ×0.6 energy. Deterministic round-robin in declaration order.
- **memory** — unified words after the MMIO window (64..12,272).
- **fabric** — optional TEJAS grid (2..16 rows/cols).
- **sharedBase** — where the system window begins in every core's address space.

Validation (`validateProfile` / `parseProfileJson`) rejects the impossible: windows
that overflow the 16,384-word core space, duplicate core names, absurd IPCs, malformed
JSON. **Anyone can write one; nobody can write a broken one.** Paste yours into the
Foundry → SYSTEM tab → *Import your own chip class*.

## 3. The address map (per core)

```text
0 .. sharedBase-1          core-private: program + stack (SP re-anchored here)
sharedBase+0  TSTAT   RO   0 idle · 1 busy · 2 done · 3 fault
sharedBase+1  TCFG    WO   kernel index to configure
sharedBase+2  TA      WO   stream A source (shared memory)
sharedBase+3  TB      WO   stream B source
sharedBase+4  TOUT    WO   drain destination
sharedBase+5  TFIRE   WO   write 1 → fire
sharedBase+6  TCYC    RO   cycles of the last run (DMA included)
sharedBase+7  TERG    RO   energy of the last run, nJ × 100
sharedBase+8  TFIR    RO   PE firings of the last run
sharedBase+9  TRUNS   RO   total fabric runs
sharedBase+10 TTOTCYC RO   total fabric cycles
sharedBase+16 ..        unified shared memory
```

Bad commands fault loudly: an invalid kernel index, an unconfigured fire, or a stream
window outside shared memory sets `TSTAT = 3` with a recorded reason — never silent
corruption.

## 4. The runtime contract

`CompositeMachine` (src/lib/gsic/composite.ts) executes the profile:

- every core is a **real AISC-1 Machine** (private program space, own UART);
- the **memory overlay** routes `LD/ST` above `sharedBase` to the system — the frozen
  ISA is untouched (the 237 Iteration 1–4 checks still pass);
- the fabric fires **synchronously** through MMIO with DMA counted;
- `attestation()` hashes every core's registers, PC, cycle, energy, state, the whole
  shared memory and the fabric counters — **the system-scale Twin Proof**: run twice,
  compare strings, sleep well.

## 5. Shipped profiles (systems/ gallery)

| profile | cores | fabric | unified | note |
|---|---|---|---|---|
| `m3-class` | 4P + 4E | 8×6 = 48 PE | 2,048 w | the hybrid archetype, GPU seat → TEJAS |
| `m5-class` | 4P + 6E | 8×8 = 64 PE | 4,096 w | a stated projection: describe tomorrow today |
| `gsic-one` | 1P | 8×4 = 32 PE | 1,024 w | the native reference system |
| `mcu-class` | 1E | — | 256 w | the embedded archetype; no fabric, honestly |

The demo that runs on all of them: an **E-core streams** A and B into unified memory,
programs the MMIO window and fires matmul8; the **P-core polls TSTAT, drains C,
verifies the checksum and speaks it on the UART** — and the checksum equals the
End-Card Benchmark answer for the same data. Cross-machine agreement, at system scale.

## 6. Limits, stated plainly (v1)

- one fabric per system; two input streams + one drain per kernel (TEJAS-1);
- no interrupts, no cache hierarchy model, no power gating (future iterations);
- ARM/x86/other proprietary ISA emulation is out of scope by license, not by ability —
  AISC-1 is ours, open, and enough.

The invitation stands: **anyone, anywhere, may describe a chip class and run it —
fully, freely, deterministically.** The gallery grows when you push.

— Iteration 5. Every chip is a file. 🔥
