# GFlow 1.0 — The Language of the Fabric

**GSIC-21 · Language #3 · Iteration 5 "TEJAS"**

Authors: **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** & **gsic.tsc**
License: Apache-2.0 — free for all humanity.

GFlow describes **what flows**; the compiler decides **where on the PE grid it lives**.
It is the dataflow kernel language of the TEJAS-1 fabric (see `docs/TEJAS-POST-GPU.md`).

---

## 1. A kernel, whole

```text
kernel matmul8 {
    desc "C = A*B, 8x8 — 64 MACC chains, systolic reuse"

    in  A[64]          // stream 0 — row-major 8x8
    in  B[64]          // stream 1 — row-major 8x8
    out C[64]          // the drain stream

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

## 2. Grammar (informal)

```text
kernel      := "kernel" NAME "{" header "flow" "{" stmt* "}" "}"
header      := (desc | in | out)*
in          := "in" NAME "[" NUM "]"          ; up to 2 (S0, S1)
out         := "out" NAME "[" NUM "]" | "out" NAME
stmt        := for | sink | assign
for         := "for" NAME "in" NUM ".." NUM "{" stmt* "}"   ; INCLUSIVE bounds
sink        := NAME "[" expr "]" "=" expr      ; array element or output slot
assign      := NAME "=" expr                   ; define, or write a scalar output
expr        := | ^ & << >> + - * over atoms, unary -, parens
call        := sum(arr [, lo, hi]) | min(a,b) | max(a,b) | delay(x, depth)
atom        := NUM (dec or 0x hex) | NAME | NAME "[" expr "]"
comment     := "// ..." or "/* ... */"         ; ";" separates statements
```

**Everything is compile-time.** Loop bounds must be constants; the compiler unrolls
every loop. The fabric never sees a loop counter.

## 3. Semantics

- **Streams** — `in` declares input stream buffers (max 2: S0, S1); `out` declares the
  single drain stream. Reading `A[e]` with constant `e` is a stream word.
- **Definitions** — `x = expr` defines a wire. Re-definition is allowed (last wins).
- **Arrays** — `p[i] = expr` inside a `for` builds the array `p` in index order.
- **Outputs** — `OUT[i] = expr` writes drain slot `i` exactly once; `OUT = expr` on a
  scalar output takes the next slot in order. Every slot must be written.
- **`sum(p, lo, hi)`** — a balanced reduction tree over `p[lo..hi]`.
- **`min/max/delay`** — MIN/MAX PEs; `delay(x, d)` inserts a pipeline register (depth 1..8).
- **Integer semantics** — 32-bit wrapping, like the AISC-1 core (`Math.imul` arithmetic).

## 4. The compilation pipeline

```text
source ──► LEX ──► PARSE ──► UNROLL + FUSE ──► SCHEDULE ──► TEJAS-CFG-1
                    (AST)     (DFG + MACC)     (waves+PEs)   (bitstream)
```

1. **Static unrolling** — loops execute at compile time with constant bounds.
2. **MACC fusion** — the systolic pattern

   ```text
   acc = 0
   for k in 0..N-1 { acc = acc + E1(k) * E2(k) }
   ```

   where `E1`/`E2` reduce to stream reads or constants, collapses into **one PE** that
   fires N times, accumulating in place. matmul8: 512 multiplies → 64 PEs.
   Anything un-fusable falls back to ordinary MUL/ADD nodes — still correct, just bigger.
3. **Sink fusion** — a value consumed only by its drain slot exits the PE directly.
4. **Wave scheduling** — nodes beyond the PE budget are packed into deterministic waves;
   cross-wave values spill to wave-buffer slots; PEs are placed row-major and dataflow
   arrival times (end + Manhattan hops) set the cycle count.

The result is a `TEJAS-CFG-1` configuration — deterministic, attestable, shareable:
same source ⇒ same config ⇒ same cycles, same energy, same outputs. Forever.

## 5. Examples shipped

| id | shape | notes |
|---|---|---|
| `matmul8` | 64 chains × 8 steps | the GPU-killer; 2 waves of 32 MACC PEs |
| `dot8` | 8 MUL lanes + 7-ADD tree | one wave |
| `vecadd8` | 8 ADD lanes | zero divergence, zero fetch |
| `relu8` | 8 MAX(x,0) lanes | neural activation as pure flow |
| `fir4` | 4 MUL lanes + tree | the streaming-filter shape |

Try them in the Foundry → **TEJAS** tab; run the End-Card Benchmarks beneath.

## 6. Errors the compiler will refuse to guess about

unknown names · stream index out of range · non-constant bounds · empty ranges ·
unwritten or doubly-written output slots · more than two input streams · more than
one drain · delay depth outside 1..8 · bad `sum()` ranges · syntax faults — each with
a line number, each deterministic.

— Language #3 of 11. The silicon speaks. 🔥
