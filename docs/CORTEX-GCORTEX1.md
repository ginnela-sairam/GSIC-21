# GCORTEX-1 · Bit-Exact Integer Transformer & Edge LLM Compiler onto MANAS + TEJAS

**Specification ID:** `GCORTEX-1`  
**Version:** `1.0`  
**Iteration:** `25` (`CORTEX`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

Modern AI inference on conventional GPUs suffers from IEEE-754 floating-point non-determinism: the same prompt and weights can yield slightly different logits depending on thread scheduling, warp reduction order, or vendor hardware.

`GCORTEX-1` makes AI inference **architecturally deterministic** by compiling entire Transformer blocks (`RMSNorm`, Multi-Head Causal `QKV` Attention, Q8 Integer Softmax, `SwiGLU` FFN, and Vocabulary Logits) into bit-exact `INT8` / `INT4` integer and fixed-point arithmetic over GSIC-21's `MANAS-T16` systolic tensor array and `AISC-1` die.

---

## 2 · Normative Clauses

### `GCORTEX-1/C1` — Bit-Exact Integer RMSNorm, Softmax & SwiGLU
Every layer executes strictly in signed integer arithmetic using integer square-root (`isqrt32`), Q8 integer polynomial softmax (`sum = 256`), and integer `SwiGLU` (`(g * clamp(g + 64, 0, 128)) >> 7`). Zero IEEE-754 transcendental operations are permitted.

### `GCORTEX-1/C2` — Content-Addressed Model Identity (`modelHash`)
A quantized `GCORTEX-1` Transformer model is canonically serialized over its vocabulary, embedding matrices, RMSNorm scales, `Wq/Wk/Wv/Wo` attention projections, and `wGate/wUp/wDown/wLogits` tensors to earn a 64-hex SHA-256 `modelHash`.

### `GCORTEX-1/C3` — Real AISC-1 Die Logit Verification
Every autoregressive generation step compiles its winning logit dot-product into an executable AISC-1 `MUL`/`ADD` kernel and verifies it on the golden `PRAGATI-G1` `Machine`.

### `GCORTEX-1/C4` — The Cortex Twin Proof Across Backends
Executing a `GCORTEX-1` model on `SCALAR-AISC1`, `OMKAR-SIMT32` (32-lane GPU archetype), and `MANAS-T16-SYSTOLIC` must produce the exact same `inferenceHash`, output token sequence, and final logit vector bit-for-bit, while `MANAS-T16-SYSTOLIC` demonstrates lower architectural cycle and nanojoule consumption than both scalar CPU and 32-lane SIMT GPU execution.
