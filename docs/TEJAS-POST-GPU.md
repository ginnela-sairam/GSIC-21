# TEJAS-1 — The Post-GPU Compute Fabric

**GSIC-21 · Iteration 5 "TEJAS" · The GPU End Card**

Authors: **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** & **gsic.tsc**
License: Apache-2.0 — free for all humanity, forever.

> *"We officially give the end card to the GPU."* — the founder's directive, Iteration 5.

---

## 1. Why the GPU ends

The GPU was the greatest parallel machine of its century — and it is a **fixed** machine:

| GPU assumption | Consequence |
|---|---|
| One instruction stream drives thousands of lanes (SIMT) | every element pays fetch + decode; divergence is punished |
| The machine is designed once, sold forever | kernels must be *translated* to the machine's shape, never the reverse |
| Memory is far away, tamed by caches you cannot program | the memory wall is a business model |
| Closed stacks (CUDA, Metal, ROCm) | permission required to compute |

TEJAS inverts every row. It is a **software-defined spatial fabric**: an
R×C grid of Processing Elements (PEs) that is *configured per kernel*. The
kernel becomes the hardware. There is no instruction stream inside the
compute loop — nothing to fetch, nothing to decode, nowhere to diverge.
Data flows; a PE fires the moment its tokens arrive. This is **dataflow
activation**, the architecture the research community has chased since the
1970s, delivered as a cloud artifact anyone can fire for free.

```
        GPU (fixed)                    TEJAS (software-defined)
 ┌───────────────────────┐      ┌──────────────────────────────┐
 │ while (work) {        │      │   the kernel IS the circuit: │
 │   fetch → decode →    │      │   PEs wired by the compiler, │
 │   broadcast → lanes   │      │   tokens flow, PEs fire on   │
 │   → writeback         │      │   arrival. No fetch. No      │
 │ }                     │      │   decode. No divergence.     │
 └───────────────────────┘      └──────────────────────────────┘
```

## 2. The machine

- **Grid** — default 8 columns × 4 rows = **32 PEs** (profiles may size it up to 16×16).
- **PE** — one op field (ADD SUB MUL MAC AND OR XOR SHL SHR MIN MAX DELAY CONST SRC SNK),
  two operand ports (stream / wave-buffer / same-wave producer / constant),
  a local accumulator for MACC chains, multicast destinations.
- **Streams** — two input DMA channels (S0, S1) and one drain channel (D0);
  every word moved is **counted in cycles and nano-joules**.
- **Waves** — when nodes outnumber PEs, the compiler time-multiplexes the grid into
  deterministic waves; cross-wave values live in the **wave buffer** at deterministic slots.
- **MACC chains** — the systolic pattern `acc = acc + A[i]·B[i]` collapses into ONE PE that
  fires `steps` times, accumulating in place. 512 multiplies become 64 PEs.

### The three contracts (inherited from GSIC-21)

1. **Determinism is sacred.** Same config + same streams ⇒ same CYCLE, same EREG, same
   outputs. The fabric carries an `attestation` hash; re-running is a proof, not a hope.
2. **Honest data movement.** DMA cycles and energy are counted, never hidden. We do not
   market like GPU vendors; we measure like scientists.
3. **A block, not a prison.** TEJAS is an MMIO-mapped block inside composite systems
   (see `docs/COMPATIBILITY.md`) — P-cores, E-cores and fabric in one deterministic machine.

## 3. The End-Card Benchmarks (measured, not marketed)

Same data, same math, two machines: the scalar AISC-1 core (a real 3-cycle-MUL,
2-cycle-load/store machine) versus the kernel compiled to hardware. Every benchmark is
also a known-answer test — **the outputs must match on both machines**.

| Kernel | Scalar AISC-1 | TEJAS-1 (compute + DMA) | Speedup (total) | Speedup (compute) | Energy |
|---|---|---|---|---|---|
| matmul8 (8×8) | 12,642 cyc · 15,842 nJ | 208 cyc (16 + 192) · 694 nJ | **×60.8** | **×790** | **×22.8** |
| dot8 | 93 cyc · 109 nJ | 33 cyc (16 + 17) · 15 nJ | ×2.8 | ×5.8 | ×7.3 |
| vecadd8 | 82 cyc · 82 nJ | 25 cyc (1 + 24) · 6.8 nJ | ×3.3 | ×82 | ×12.1 |
| relu8 | 78 cyc · 78 nJ | 17 cyc (1 + 16) · 5.6 nJ | ×4.6 | ×78 | ×13.9 |

Read the honesty column: for matmul8, **192 of 208 cycles are DMA** — the data movement
the GPU marketing never mentions — and the fabric *still* wins by an order of magnitude.
Compute-only, it wins by two. Reproduce any number:

```bash
bun scripts/test-tejas.ts     # 107 architectural checks, all green
```

## 4. Programming it — GFlow (Language #3)

```text
kernel matmul8 {
    desc "C = A*B, 8x8 — 64 MACC chains, systolic reuse"
    in  A[64]
    in  B[64]
    out C[64]
    flow {
        for r in 0..7 {
            for c in 0..7 {
                acc = 0
                for k in 0..7 {
                    acc = acc + A[r*8 + k] * B[k*8 + c]
                }
                C[r*8 + c] = acc
            }
        }
    }
}
```

The compiler: **lex → parse → static unroll → MACC fusion → sink fusion → wave
schedule → TEJAS-CFG-1** (the fabric "bitstream"). See `docs/GFLOW-LANGUAGE.md`.

## 5. Where it lives

- `src/lib/gsic/tejas.ts` — the fabric (execution, accounting, attestation)
- `src/lib/gsic/gflow.ts` — Language #3 and its compiler
- `src/lib/gsic/bench.ts` — the End-Card Benchmarks
- `src/lib/gsic/composite.ts` — TEJAS as an MMIO block in composite systems
- Foundry → **TEJAS tab** — write GFlow, watch the PE grid glow, run the end card

## 6. What comes next

Iteration 15 "TENSOR" grows the tensor extensions; Iteration 16 "NET" clusters fabrics.
The direction is fixed: **the machine becomes the program, the silicon becomes a file,
and nobody asks permission to compute.**

— GSIC-21, Iteration 5. Fire always. 🔥
