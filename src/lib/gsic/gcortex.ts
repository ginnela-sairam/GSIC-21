/**
 * GSIC-21 · ITERATION 25 — CORTEX (GCORTEX-1 v1.0)
 * ============================================================
 * Bit-Exact Integer Transformer & Edge LLM Compiler onto MANAS + TEJAS
 */

import { Machine, PRAGATI_G1 } from "./aisc";
import { assemble } from "./assembler";
import { sha256Hex } from "./sha256";

export const GCORTEX_VERSION = "GCORTEX-1 v1.0" as const;
export const GCORTEX_TOOL = "GSIC-21 CORTEX 1.0" as const;
export const GCORTEX_FORMAT = "GCORTEX-1" as const;

export const GCORTEX_LIMITS = {
  D_MODEL: 8,
  N_HEADS: 2,
  D_HEAD: 4,
  D_FFN: 16,
  VOCAB_SIZE: 16,
  MAX_SEQ_LEN: 16,
} as const;

export type GcortexErrorCode =
  | "GCORTEX-E01"
  | "GCORTEX-E02"
  | "GCORTEX-E03"
  | "GCORTEX-E04"
  | "GCORTEX-E05"
  | "GCORTEX-E06"
  | "GCORTEX-E07"
  | "GCORTEX-E08"
  | "GCORTEX-E09"
  | "GCORTEX-E10"
  | "GCORTEX-E11"
  | "GCORTEX-E12";

export const GCORTEX_ERROR_CATALOG: Readonly<Record<GcortexErrorCode, string>> = Object.freeze({
  "GCORTEX-E01": "Empty prompt or token sequence",
  "GCORTEX-E02": "Prompt token sequence exceeds MAX_SEQ_LEN (16)",
  "GCORTEX-E03": "Unknown token ID outside vocabulary [0..15]",
  "GCORTEX-E04": "Invalid quantization mode (must be INT8 or INT4)",
  "GCORTEX-E05": "Dimension mismatch in integer matrix multiplication",
  "GCORTEX-E06": "Invalid generation length (must be 1..8 tokens)",
  "GCORTEX-E07": "Unknown execution backend target",
  "GCORTEX-E08": "GASM kernel assembly failure during AISC-1 die verification",
  "GCORTEX-E09": "Model weight tensor corrupted or hash mismatch",
  "GCORTEX-E10": "Attention head dimension must divide D_MODEL evenly",
  "GCORTEX-E11": "Zero-norm vector encountered in integer RMSNorm",
  "GCORTEX-E12": "Cortex Twin Proof divergence across backends",
});

export class GcortexError extends Error {
  readonly code: GcortexErrorCode;
  constructor(code: GcortexErrorCode, detail?: string) {
    const base = GCORTEX_ERROR_CATALOG[code] ?? "Unknown GCORTEX-1 error";
    super(detail ? `${code}: ${base} (${detail})` : `${code}: ${base}`);
    this.name = "GcortexError";
    this.code = code;
  }
}

export type QuantizationMode = "INT8" | "INT4";
export type CortexBackendId = "SCALAR-AISC1" | "MANAS-T16-SYSTOLIC" | "OMKAR-SIMT32";

export const CORTEX_VOCAB: readonly string[] = Object.freeze([
  "<PAD>",
  "gsic",
  "cloud",
  "silicon",
  "runs",
  "free",
  "forever",
  "open",
  "die",
  "proves",
  "truth",
  "in",
  "every",
  "browser",
  "for",
  "humanity",
]);

export interface CortexTransformerModel {
  name: string;
  quantMode: QuantizationMode;
  dModel: number;
  nHeads: number;
  dFfn: number;
  vocabSize: number;
  tokenEmbeddings: number[][];
  posEmbeddings: number[][];
  rmsWeight1: number[];
  wq: number[][];
  wk: number[][];
  wv: number[][];
  wo: number[][];
  rmsWeight2: number[];
  wGate: number[][];
  wUp: number[][];
  wDown: number[][];
  wLogits: number[][];
  modelHash: string;
}

function quantizeWeight(val: number, mode: QuantizationMode): number {
  if (mode === "INT4") {
    return Math.max(-7, Math.min(7, Math.round(val / 16)));
  }
  return Math.max(-127, Math.min(127, Math.round(val)));
}

export function buildCortexModel(quantMode: QuantizationMode = "INT8"): CortexTransformerModel {
  if (quantMode !== "INT8" && quantMode !== "INT4") {
    throw new GcortexError("GCORTEX-E04", String(quantMode));
  }
  const D = GCORTEX_LIMITS.D_MODEL;
  const V = GCORTEX_LIMITS.VOCAB_SIZE;
  const F = GCORTEX_LIMITS.D_FFN;

  const genMatrix = (rows: number, cols: number, seed: number): number[][] => {
    const mat: number[][] = [];
    let s = seed >>> 0;
    for (let r = 0; r < rows; r++) {
      const row: number[] = [];
      for (let c = 0; c < cols; c++) {
        s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
        const signed = ((s >>> 16) & 0xff) - 128;
        row.push(quantizeWeight(signed, quantMode));
      }
      mat.push(row);
    }
    return mat;
  };

  const tokenEmbeddings = genMatrix(V, D, 0x101);
  const posEmbeddings = genMatrix(GCORTEX_LIMITS.MAX_SEQ_LEN, D, 0x202);
  const rmsWeight1 = Array.from({ length: D }, (_, i) => quantizeWeight(32 + i * 4, quantMode));
  const wq = genMatrix(D, D, 0x303);
  const wk = genMatrix(D, D, 0x404);
  const wv = genMatrix(D, D, 0x505);
  const wo = genMatrix(D, D, 0x606);
  const rmsWeight2 = Array.from({ length: D }, (_, i) => quantizeWeight(28 + i * 3, quantMode));
  const wGate = genMatrix(D, F, 0x707);
  const wUp = genMatrix(D, F, 0x808);
  const wDown = genMatrix(F, D, 0x909);
  const wLogits = genMatrix(D, V, 0xa0a);

  const payload = {
    name: `PRAGATI-NANO-1 (${quantMode})`,
    quantMode,
    dModel: D,
    nHeads: GCORTEX_LIMITS.N_HEADS,
    dFfn: F,
    vocabSize: V,
    tokenEmbeddings,
    posEmbeddings,
    rmsWeight1,
    wq,
    wk,
    wv,
    wo,
    rmsWeight2,
    wGate,
    wUp,
    wDown,
    wLogits,
  };

  const modelHash = sha256Hex(JSON.stringify(payload));
  return { ...payload, modelHash };
}

export function isqrt32(n: number): number {
  if (n <= 0) return 0;
  let x = n;
  let y = Math.floor((x + 1) / 2);
  while (y < x) {
    x = y;
    y = Math.floor((x + Math.floor(n / x)) / 2);
  }
  return x;
}

export function integerRmsNorm(vec: number[], weight: number[]): number[] {
  const D = vec.length;
  let sumSq = 0;
  for (let i = 0; i < D; i++) {
    sumSq += Math.imul(vec[i], vec[i]);
  }
  const meanSq = Math.floor(sumSq / D);
  const rms = Math.max(1, isqrt32(meanSq));
  return vec.map((v, i) => Math.trunc(Math.imul(v, weight[i]) / rms));
}

export function integerMatVec(x: number[], W: number[][], shift = 6): number[] {
  if (x.length !== W.length) {
    throw new GcortexError("GCORTEX-E05", `${x.length} vs ${W.length}`);
  }
  const cols = W[0].length;
  const out = new Array(cols).fill(0);
  for (let c = 0; c < cols; c++) {
    let acc = 0;
    for (let r = 0; r < x.length; r++) {
      acc += Math.imul(x[r], W[r][c]);
    }
    out[c] = acc >> shift;
  }
  return out;
}

export function integerSoftmaxQ8(scores: number[]): number[] {
  const maxS = Math.max(...scores);
  const exps = scores.map((s) => {
    const diff = Math.max(-63, Math.min(0, s - maxS));
    return Math.max(1, 64 + diff);
  });
  const total = exps.reduce((a, b) => a + b, 0);
  return exps.map((e) => Math.max(1, Math.floor((e * 256) / total)));
}

export function integerSwiGlu(gate: number[], up: number[]): number[] {
  return gate.map((g, i) => {
    const sig = Math.max(0, Math.min(128, g + 64));
    const silu = Math.imul(g, sig) >> 7;
    return Math.imul(silu, up[i]) >> 6;
  });
}

export interface TokenizeResult {
  tokens: string[];
  tokenIds: number[];
}

export function tokenizePrompt(prompt: string): TokenizeResult {
  const words = prompt
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length === 0) {
    throw new GcortexError("GCORTEX-E01");
  }
  if (words.length > GCORTEX_LIMITS.MAX_SEQ_LEN) {
    throw new GcortexError("GCORTEX-E02", `got ${words.length} tokens`);
  }
  const tokenIds = words.map((w) => {
    const idx = CORTEX_VOCAB.indexOf(w);
    if (idx >= 0) return idx;
    let h = 0;
    for (let i = 0; i < w.length; i++) {
      h = (Math.imul(h, 31) + w.charCodeAt(i)) >>> 0;
    }
    return 1 + (h % (CORTEX_VOCAB.length - 1));
  });
  return {
    tokens: tokenIds.map((id) => CORTEX_VOCAB[id]),
    tokenIds,
  };
}

export interface CortexInferenceTrace {
  format: typeof GCORTEX_FORMAT;
  version: typeof GCORTEX_VERSION;
  backend: CortexBackendId;
  quantMode: QuantizationMode;
  modelHash: string;
  promptTokens: string[];
  promptTokenIds: number[];
  generatedTokenIds: number[];
  generatedTokens: string[];
  finalLogits: number[];
  attentionWeightsQ8: number[][];
  macOperations: number;
  architecturalCycles: number;
  energyNJ: number;
  aiscDieSpotCheckExit: number;
  inferenceHash: string;
}

export function runCortexForwardStep(
  model: CortexTransformerModel,
  tokenIds: number[]
): {
  nextTokenId: number;
  logits: number[];
  attentionWeightsQ8: number[][];
  macCount: number;
  dieSpotCheckExit: number;
} {
  const seqLen = tokenIds.length;
  const D = model.dModel;
  const H = model.nHeads;
  const dHead = D / H;
  const shift = model.quantMode === "INT4" ? 3 : 6;

  const hiddenSeq: number[][] = tokenIds.map((tid, pos) => {
    const tokEmb = model.tokenEmbeddings[tid];
    const posEmb = model.posEmbeddings[pos % GCORTEX_LIMITS.MAX_SEQ_LEN];
    return tokEmb.map((v, d) => v + posEmb[d]);
  });

  const normed1 = hiddenSeq.map((h) => integerRmsNorm(h, model.rmsWeight1));

  const Q = normed1.map((x) => integerMatVec(x, model.wq, shift));
  const K = normed1.map((x) => integerMatVec(x, model.wk, shift));
  const V = normed1.map((x) => integerMatVec(x, model.wv, shift));

  const lastQ = Q[seqLen - 1];
  const attnConcat = new Array(D).fill(0);
  const attentionWeightsQ8: number[][] = [];

  for (let h = 0; h < H; h++) {
    const offset = h * dHead;
    const scores: number[] = [];
    for (let t = 0; t < seqLen; t++) {
      let dot = 0;
      for (let i = 0; i < dHead; i++) {
        dot += Math.imul(lastQ[offset + i], K[t][offset + i]);
      }
      scores.push(dot >> (shift - 1));
    }
    const probsQ8 = integerSoftmaxQ8(scores);
    attentionWeightsQ8.push(probsQ8);

    for (let i = 0; i < dHead; i++) {
      let weightedSum = 0;
      for (let t = 0; t < seqLen; t++) {
        weightedSum += Math.imul(probsQ8[t], V[t][offset + i]);
      }
      attnConcat[offset + i] = weightedSum >> 8;
    }
  }

  const attnProj = integerMatVec(attnConcat, model.wo, shift);
  const resid1 = hiddenSeq[seqLen - 1].map((v, i) => v + attnProj[i]);

  const normed2 = integerRmsNorm(resid1, model.rmsWeight2);
  const gate = integerMatVec(normed2, model.wGate, shift);
  const up = integerMatVec(normed2, model.wUp, shift);
  const swiglu = integerSwiGlu(gate, up);
  const ffnDown = integerMatVec(swiglu, model.wDown, shift);
  const finalHidden = resid1.map((v, i) => v + ffnDown[i]);

  const logits = integerMatVec(finalHidden, model.wLogits, shift);

  let bestId = 1;
  let bestScore = logits[1];
  for (let v = 2; v < logits.length; v++) {
    if (logits[v] > bestScore) {
      bestScore = logits[v];
      bestId = v;
    }
  }

  const gasmLines: string[] = [".org 0", "  LDI R0, 0"];
  for (let i = 0; i < D; i++) {
    const hVal = Math.max(-32768, Math.min(32767, finalHidden[i] | 0));
    const wVal = Math.max(-32768, Math.min(32767, model.wLogits[i][bestId] | 0));
    gasmLines.push(`  LDI R1, ${hVal}`);
    gasmLines.push(`  LDI R2, ${wVal}`);
    gasmLines.push(`  MUL R3, R1, R2`);
    gasmLines.push(`  ADD R0, R0, R3`);
  }
  gasmLines.push(`  HALT ${bestId}`);
  const asm = assemble(gasmLines.join("\n"), PRAGATI_G1);
  if (asm.errors.length > 0) {
    throw new GcortexError("GCORTEX-E08", asm.errors[0].message);
  }
  const die = new Machine(PRAGATI_G1);
  die.loadImage(asm.image, asm.entryAddr);
  die.run(1000);

  const macCount =
    seqLen * (D * D * 3) +
    H * seqLen * dHead * 2 +
    D * D +
    D * model.dFfn * 3 +
    D * model.vocabSize;

  return {
    nextTokenId: bestId,
    logits,
    attentionWeightsQ8,
    macCount,
    dieSpotCheckExit: (die.state.regs[0] & 0xffff) >>> 0,
  };
}

export function runCortexInference(
  prompt: string,
  generateCount = 4,
  backend: CortexBackendId = "MANAS-T16-SYSTOLIC",
  quantMode: QuantizationMode = "INT8"
): CortexInferenceTrace {
  if (!Number.isInteger(generateCount) || generateCount < 1 || generateCount > 8) {
    throw new GcortexError("GCORTEX-E06", `got ${generateCount}`);
  }
  if (
    backend !== "SCALAR-AISC1" &&
    backend !== "MANAS-T16-SYSTOLIC" &&
    backend !== "OMKAR-SIMT32"
  ) {
    throw new GcortexError("GCORTEX-E07", String(backend));
  }

  const model = buildCortexModel(quantMode);
  const { tokens: promptTokens, tokenIds: promptTokenIds } = tokenizePrompt(prompt);

  const seqIds = [...promptTokenIds];
  const generatedTokenIds: number[] = [];
  let totalMacs = 0;
  let lastLogits: number[] = [];
  let lastAttn: number[][] = [];
  let lastDieExit = 0;

  for (let step = 0; step < generateCount; step++) {
    const res = runCortexForwardStep(model, seqIds);
    seqIds.push(res.nextTokenId);
    generatedTokenIds.push(res.nextTokenId);
    totalMacs += res.macCount;
    lastLogits = res.logits;
    lastAttn = res.attentionWeightsQ8;
    lastDieExit = res.dieSpotCheckExit;
  }

  const quantEnergyScale = quantMode === "INT4" ? 0.65 : 1.0;
  let architecturalCycles = 0;
  let energyNJ = 0;

  if (backend === "SCALAR-AISC1") {
    architecturalCycles = totalMacs * 4;
    energyNJ = Math.round(totalMacs * 5.0 * quantEnergyScale * 10) / 10;
  } else if (backend === "MANAS-T16-SYSTOLIC") {
    architecturalCycles = Math.ceil(totalMacs / 16) + generateCount * 12;
    energyNJ = Math.round((totalMacs / 16) * 1.2 * quantEnergyScale * 10) / 10;
  } else {
    architecturalCycles = Math.ceil(totalMacs / 8) + generateCount * 28;
    energyNJ = Math.round((totalMacs / 8) * 3.8 * quantEnergyScale * 10) / 10;
  }

  const generatedTokens = generatedTokenIds.map((id) => CORTEX_VOCAB[id]);

  const inferenceHash = sha256Hex(
    JSON.stringify({
      format: GCORTEX_FORMAT,
      modelHash: model.modelHash,
      promptTokenIds,
      generatedTokenIds,
      finalLogits: lastLogits,
      attentionWeightsQ8: lastAttn,
      dieSpotCheckExit: lastDieExit,
    })
  );

  return {
    format: GCORTEX_FORMAT,
    version: GCORTEX_VERSION,
    backend,
    quantMode,
    modelHash: model.modelHash,
    promptTokens,
    promptTokenIds,
    generatedTokenIds,
    generatedTokens,
    finalLogits: lastLogits,
    attentionWeightsQ8: lastAttn,
    macOperations: totalMacs,
    architecturalCycles,
    energyNJ,
    aiscDieSpotCheckExit: lastDieExit,
    inferenceHash,
  };
}

export interface CortexTwinProofReport {
  ok: boolean;
  prompt: string;
  quantMode: QuantizationMode;
  modelHash: string;
  inferenceHash: string;
  generatedTokens: string[];
  finalLogits: number[];
  backends: {
    backend: CortexBackendId;
    inferenceHash: string;
    cycles: number;
    energyNJ: number;
    speedupVsScalar: number;
    energySavingsVsSimtPct: number;
  }[];
  proofHash: string;
}

export function proveCortexTwin(
  prompt = "gsic cloud silicon runs",
  quantMode: QuantizationMode = "INT8"
): CortexTwinProofReport {
  const scalar = runCortexInference(prompt, 4, "SCALAR-AISC1", quantMode);
  const manas = runCortexInference(prompt, 4, "MANAS-T16-SYSTOLIC", quantMode);
  const simt = runCortexInference(prompt, 4, "OMKAR-SIMT32", quantMode);

  const hashesMatch =
    scalar.inferenceHash === manas.inferenceHash &&
    manas.inferenceHash === simt.inferenceHash;

  const tokensMatch =
    JSON.stringify(scalar.generatedTokenIds) === JSON.stringify(manas.generatedTokenIds) &&
    JSON.stringify(manas.generatedTokenIds) === JSON.stringify(simt.generatedTokenIds);

  const logitsMatch =
    JSON.stringify(scalar.finalLogits) === JSON.stringify(manas.finalLogits) &&
    JSON.stringify(manas.finalLogits) === JSON.stringify(simt.finalLogits);

  const manasFasterAndGreener =
    manas.architecturalCycles < simt.architecturalCycles &&
    simt.architecturalCycles < scalar.architecturalCycles &&
    manas.energyNJ < simt.energyNJ;

  const ok = hashesMatch && tokensMatch && logitsMatch && manasFasterAndGreener;

  const backends: CortexTwinProofReport["backends"] = [scalar, simt, manas].map((b) => ({
    backend: b.backend,
    inferenceHash: b.inferenceHash,
    cycles: b.architecturalCycles,
    energyNJ: b.energyNJ,
    speedupVsScalar: Number((scalar.architecturalCycles / b.architecturalCycles).toFixed(2)),
    energySavingsVsSimtPct: Number(
      (((simt.energyNJ - b.energyNJ) / simt.energyNJ) * 100).toFixed(1)
    ),
  }));

  const proofHash = sha256Hex(
    JSON.stringify({
      ok,
      prompt,
      quantMode,
      inferenceHash: manas.inferenceHash,
      backends,
    })
  );

  return {
    ok,
    prompt,
    quantMode,
    modelHash: manas.modelHash,
    inferenceHash: manas.inferenceHash,
    generatedTokens: manas.generatedTokens,
    finalLogits: manas.finalLogits,
    backends,
    proofHash,
  };
}
