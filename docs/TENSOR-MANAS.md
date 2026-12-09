# MANAS-1 — AI on Pure Integers (Iteration 15 "TENSOR")

*"Manas" (Sanskrit: the mind) — the tensor mind.*

**Project**: GSIC-21 — Global System of Integrated Circuits, 21st Century
**Authors**: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
**License**: Apache-2.0 (open source, free for all humanity)
**Verification**: `bun scripts/test-tensor.ts` → 66/66 (1319 total across the stack)

---

## The thesis

Modern AI runs on floating point — and floating point is where reproducibility
goes to die. Cross-platform `exp` differs in the last bit; GPU reductions
reorder freely; a model's "output" is a cloud-side accident. MANAS-1 runs
neural networks on **pure integers**: Q16.16 fixed point, one exact multiply,
one frozen activation function, one canonical training rule. The same network,
run anywhere — a browser, a datacenter, the MANAS-T1 chip, a future GSY-1
Verilog core — produces **the same bits, forever**.

Every MAC is counted. Every cycle is priced. Every weight is a signed
artifact. **AI you can notarize.**

## The three frozen contracts

### 1 · QMUL — the exact Q16.16 multiply

`qmul(a, b) = floor((a·b) / 2^16)` over the full **signed 64-bit** product,
wrapped to int32 — computed with **int32 limbs only** (no 64-bit type, no
float), so TypeScript, GSL silicon and Verilog all agree bit-for-bit:

```
split a, b into unsigned 16-bit halves  →  four imul limb products
middle sum p01+p10 split into low word + carry (all int32-safe)
t = (p11 << 16) + (sHi << 16) + sLo + (p00 >>> 16)      // mod 2^32
sign correction: corr = (na·bLo + nb·aLo) & 0xFFFF      // only low bits matter
qmul = t - (corr << 16)
```

Proven against a **BigInt ground truth over 400,000+ vectors** including every
adversarial corner (`±2^31`, `±1`, `0x7FFFFFFF`, …). The same statement
sequence runs inside the MANAS-T1 GSL extensions — the twin is structural,
not aspirational.

QMAC is the saturating accumulate `qsat(rd + qmul(rs, rt))` — overflow clamps,
never wraps (the MAC unit policy of every MANAS network).

### 2 · The frozen activations — a polynomial transcendental unit

No lookup tables in memory: the chip is self-contained, exactly like the
transcendental units of real FPUs.

- **tanh(x) = x · g(x²)**, with g a **7-segment piecewise-quadratic** in
  t = x² (odd by construction), clamped to ±1 at |x| ≥ 3.75.
  Coefficients frozen at build time (`scripts/fit-activations.ts`); the
  verification suite pins their exact values.
- **sigmoid(x) = 0.5 + 0.5·tanh(x/2)** (x/2 by arithmetic shift — frozen).
- **relu** — exact, one comparison.
- **exp(x)** on [−8, 0] (5-segment quadratic, host-side softmax support).

Measured accuracy through the exact integer pipeline: **tanh ≤ 0.0028,
sigmoid ≤ 0.0014, exp ≤ 0.012 absolute / argmax-stable** (20,000-random
softmax test: zero argmax flips). Softmax normalizes with the exact integer
`qdiv`.

### 3 · The canonical training rule

Per-sample SGD in pure integers, with a **frozen update order**:

```
forward          h = tanh(W1·x + b1),  y = tanh(W2·h + b2)
sensitivities    s_j = (y_j − t_j) · (1 − y_j²)
hidden deltas    d_i = (1 − h_i²) · Σ_j QMAC(s_j, W2_ji)   ← PRE-update W2
output update    b2_j −= lr·s_j ;  W2_ji −= lr·qmul(s_j, h_i)
hidden update    b1_i −= lr·d_i ;  W1_ik −= lr·qmul(d_i, x_k)
loss             integer MSE = Σ qmul(e_j, e_j) / (samples·outputs)   (DIV)
```

Weights initialise from the frozen QRAND LCG (seed `0x6D2B79F5` — the chip
register reset value), so `initSeeded()` in TypeScript and the on-chip
`XINS QRAND` stream are the **same sequence**.

## MANAS-T1 — the extension pack as silicon

A GSL chip (compiled by the same compiler every user gets — we eat our own
silicon), four tensor micro-instructions:

| X | Instruction | Semantics | Cost |
|---|-------------|-----------|------|
| 0 | `QMUL rd, rs, rt` | `rd ← qmul16(rs, rt)` — exact | 2 cyc / 2 nJ |
| 1 | `QMAC rd, rs, rt` | `rd ← sat(rd + qmul16(rs, rt))` | 2 cyc / 2 nJ |
| 2 | `TACT rd, rs, rt` | `rd ← act[rt&3](rs)` — RELU 0 / TANH 1 / SIGMOID 2 | 3 cyc / 3 nJ |
| 3 | `QRAND rd` | `rd ← uniform[−0.5, 0.5)` — frozen LCG | 2 cyc / 2 nJ |

Self-certified by 18 vectors, fabricated through GAF-1 (die area, energy
class, SHA-256 signature). Every extension is **bit-exact with the
TypeScript golden model** — proven by 2,000-vector QMUL/QMAC cross-checks, a
full TACT sweep (−300k..300k, all three functions), and the 64-draw QRAND
sequence.

## The programs (all pure GASM, all bit-exact)

- **NEURAL INFERENCE** (`manasInferenceAsm`) — the frozen MANAS-MLP-1
  (16 → 24 tanh → 3 tanh → argmax) executing on MANAS-T1: every MAC one QMAC,
  every activation one TACT. Answer on OUT0..2 one-hot + UART
  (`CLASS:d Y:y0,y1,y2`). **The TENSOR TWIN PROOF**: on-chip output ===
  TypeScript golden output, bit-for-bit.
- **SCALAR fallback** (`scalarInferenceAsm`) — the SAME network on the
  **base ISA only** (PRAGATI-G1): qmul spelled out limb-by-limb (~90
  instructions per multiply), tanh as a subroutine. The honest CPU side of
  the benchmark — and a teaching artifact: *this is what a CPU must do for
  ONE fixed-point multiply; the tensor pack does it in one instruction.*
- **THE LEARNING CHIP** (`manasTrainAsm`) — the chip initialises its own 483
  weights via QRAND, then trains the network from scratch with the canonical
  rule, emitting `"E <epoch> <loss>"` per epoch. **Retraining on-chip
  reproduces the shipped frozen weights BIT-EXACTLY** (483/483). The chip
  rebuilds its own mind — and proves it.

## The end-card benchmark (measured, honest)

Same network, same bits, three machines:

| Machine | Cycles | Instructions | Energy |
|---|---:|---:|---:|
| AISC-1 scalar core (base ISA) | 118,432 | 75,043 | 126,436 nJ |
| **MANAS-T1 tensor pack** | **7,870** | **5,313** | **8,902 nJ** |
| MANAS block engine (16 lanes) | 1,058 | — | 588 nJ |

**×15.05 cycles, ×14.2 energy** — tensor pack vs scalar core, with the
outputs proven identical. The block engine (`engineReport`) prices the same
network as a PE-lane accelerator with TEJAS-style DMA accounting (every word
in and out counted).

## GTDX-1 — a model is a file, and it proves itself

```json
{
  "format": "GTDX-1",
  "id": "<sha256 of the canonical form — any edit breaks it>",
  "name": "MANAS-MLP-1",
  "q": 16,
  "arch": [{ "kind": "dense", "in": 16, "out": 24, "act": 1 }, ...],
  "weights": [ /* 483 int32, Q16.16 */ ],
  "meta": { "trained": true, "epochs": 16, "lrQ": 3277, ... },
  "vectors": [ { "input": [...], "argmax": 0, "outHash": "cfd1d230" } ]
}
```

Admission by proof (`admitGtdx`): recompute the content hash (**tamper
evidence — even 1 LSB of 1 weight is rejected**), rebuild the model, re-run
every embedded vector on a fresh forward pass (**functional proof**). A
tampered GTDX document cannot install.

## The frozen demo model — MANAS-MLP-1

16 inputs, 24 tanh hidden units, 3 tanh outputs; 483 parameters; dataset =
3 seeded prototype classes (16 dims, ±0.25 noise, 48 samples, seed 20261127);
trained 16 epochs at lr = 0.05 → **integer loss 21487 → 129, accuracy
100.00%**. Reproduce it anywhere:

```ts
import { manasMlp1, demoDataset, buildModel, initSeeded,
         trainSGD, DEMO_ARCH, DEMO_EPOCHS, DEMO_LR_Q } from "@/lib/gsic/tensor";
const model = manasMlp1();                        // frozen weights
const again = buildModel("again", "", DEMO_ARCH, initSeeded(483));
trainSGD(again, demoDataset(), DEMO_EPOCHS, DEMO_LR_Q);
// again.weights === model.weights, bit for bit — and the CHIP does the same.
```

## The Foundry

The **TENSOR tab**: run inference on-chip (live Y bars, UART, cycles/joules),
execute the TWIN PROOF, fire the benchmark, verify the GTDX artifact, watch
THE LEARNING CHIP retrain the network in the browser — and inspect the model
artifact itself. The chip picker also offers MANAS-T1 for your own programs.

## API quick reference

`src/lib/gsic/tensor.ts` — `qmul`, `qmac`, `qsat`, `qdiv`, `manasTanh`,
`manasSigmoid`, `manasExp`, `reluQ`, `softmaxQ`, `actQ`, `initSeeded`,
`buildModel`, `forward`, `makeDataset`, `trainSGD`, `evalAccuracy`,
`mseLossQ`, `engineReport`, `serializeGtdx`, `admitGtdx`, `gtdxHash`,
`outHash`, `manasMlp1`, `demoDataset`.

`src/lib/gsic/tensor-programs.ts` — `manasInferenceAsm`,
`scalarInferenceAsm`, `manasTrainAsm`, `tensorBench`.

## What this iteration believes

Determinism is not a constraint on AI — it is a **feature**. A model whose
every inference can be notarized, whose training can be replayed bit-exactly
on a $0 cloud chip, whose artifacts prove themselves before they run: that is
infrastructure the black-box era never had. The GPU got its end card in
Iteration 5; the age of notarizable intelligence starts here.
