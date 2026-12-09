/**
 * ============================================================================
 *  GSIC-21 · THE END-CARD BENCHMARKS (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  The GPU retirement ceremony, measured honestly:
 *
 *      SAME data · SAME math · TWO machines
 *        (1) the scalar AISC-1 core — a real 3-cycle MUL, a real load/store
 *            machine, exactly what a CPU is;
 *        (2) the TEJAS-1 fabric — the kernel compiled to hardware.
 *
 *  We count EVERYTHING on both sides: instruction cycles, fabric waves, and
 *  DMA word movement. No hidden caches, no "effective" bandwidth stories.
 *  And the outputs must MATCH — every benchmark is also a known-answer test.
 * ============================================================================
 */

import { assemble } from "./assembler";
import { Machine, type MachineSnapshot } from "./simulator";
import { pragatiG1 } from "./isa-spec";
import { compileGFlow, type GFlowCompileResult } from "./gflow";
import { TejasFabric, tejasAttestation, type TejasReport } from "./tejas";

/* ========================================================================== *
 *  Scalar GASM reference programs (PRAGATI-G1, AISC-1 ISA)
 *  Memory contract: A @ 512, B @ 576, OUT @ 640
 * ========================================================================== */

const SCALAR_MATMUL8 = `; ---- matmul8 · scalar AISC-1 ----
; C = A x B ; A @ 512, B @ 576, C @ 640
        .org 0
main:   LDI  R8, 0            ; r = 0
row:    LDI  R9, 0            ; c = 0
col:    LDI  R10, 0           ; acc = 0
        LDI  R11, 0           ; k = 0
kloop:  LDI  R4, 8
        MUL  R4, R8, R4       ; r*8
        ADD  R4, R4, R11      ; + k
        ADDI R4, R4, 512      ; &A[r*8+k]
        LD   R5, R4, 0        ; a
        LDI  R4, 8
        MUL  R4, R11, R4      ; k*8
        ADD  R4, R4, R9       ; + c
        ADDI R4, R4, 576      ; &B[k*8+c]
        LD   R6, R4, 0        ; b
        MUL  R5, R5, R6       ; a*b
        ADD  R10, R10, R5     ; acc += a*b
        INC  R11
        CMPI R11, 8
        JNZ  kloop
        LDI  R4, 8
        MUL  R4, R8, R4       ; r*8
        ADD  R4, R4, R9       ; + c
        ADDI R4, R4, 640      ; &C[r*8+c]
        ST   R4, 0, R10       ; store acc
        INC  R9
        CMPI R9, 8
        JNZ  col
        INC  R8
        CMPI R8, 8
        JNZ  row
        HALT 0
`;

const SCALAR_DOT8 = `; ---- dot8 · scalar AISC-1 ----
; y = sum(x[i]*w[i]) ; x @ 512, w @ 576, y @ 640
        .org 0
main:   LDI  R1, 0            ; acc
        LDI  R2, 0            ; i
loop:   LD   R3, R2, 512      ; x[i]
        LD   R4, R2, 576      ; w[i]
        MUL  R3, R3, R4
        ADD  R1, R1, R3
        INC  R2
        CMPI R2, 8
        JNZ  loop
        ST   R0, 640, R1      ; y @ 640
        HALT 0
`;

const SCALAR_VECADD8 = `; ---- vecadd8 · scalar AISC-1 ----
; z[i] = x[i] + y[i] ; x @ 512, y @ 576, z @ 640
        .org 0
main:   LDI  R2, 0
loop:   LD   R3, R2, 512
        LD   R4, R2, 576
        ADD  R3, R3, R4
        ST   R2, 640, R3      ; z[i]
        INC  R2
        CMPI R2, 8
        JNZ  loop
        HALT 0
`;

const SCALAR_RELU8 = `; ---- relu8 · scalar AISC-1 ----
; z[i] = max(x[i], 0) ; x @ 512, z @ 640
        .org 0
main:   LDI  R2, 0
loop:   LD   R3, R2, 512
        CMPI R3, 0
        JLT  neg
        ST   R2, 640, R3
        JMP  next
neg:    ST   R2, 640, R0      ; z[i] = 0 (R0 is always 0 here)
next:   INC  R2
        CMPI R2, 8
        JNZ  loop
        HALT 0
`;

/* ========================================================================== *
 *  Benchmark cases
 * ========================================================================== */

export interface BenchCase {
  id: string;
  name: string;
  /** GFlow kernel source (the fabric side). */
  gflow: string;
  /** Scalar GASM program (the CPU side). */
  gasm: string;
  dataA: number[];
  dataB: number[];
  outLen: number;
  /** JavaScript known-answer reference. */
  expected: number[];
}

/** Deterministic demo data — same everywhere, forever. */
export function benchDataMatmul(): { a: number[]; b: number[]; expected: number[] } {
  const a: number[] = [];
  const b: number[] = [];
  for (let i = 0; i < 64; i++) {
    a.push((i % 7) - 3);          // -3..3, sign-rich
    b.push(((i * 3) % 11) - 5);   // -5..5
  }
  const c: number[] = [];
  for (let r = 0; r < 8; r++) {
    for (let col = 0; col < 8; col++) {
      let acc = 0;
      for (let k = 0; k < 8; k++) acc += a[r * 8 + k] * b[k * 8 + col];
      c.push(acc | 0);
    }
  }
  return { a, b, expected: c };
}

export function benchDataDot(): { a: number[]; b: number[]; expected: number[] } {
  const a = [3, -1, 4, -1, 5, -9, 2, 6];
  const b = [2, 7, 1, -8, 2, 8, -4, 5];
  let y = 0;
  for (let i = 0; i < 8; i++) y += a[i] * b[i];
  return { a, b, expected: [y | 0] };
}

export function benchDataVecadd(): { a: number[]; b: number[]; expected: number[] } {
  const a = [10, -20, 30, -40, 50, -60, 70, -80];
  const b = [1, 2, 3, 4, 5, 6, 7, 8];
  return { a, b, expected: a.map((v, i) => v + b[i]) };
}

export function benchDataRelu(): { a: number[]; b: number[]; expected: number[] } {
  const a = [-5, 3, -2, 8, -1, 0, 7, -9];
  return { a, b: [], expected: a.map((v) => Math.max(v, 0)) };
}

export function buildBenchCases(): BenchCase[] {
  const mm = benchDataMatmul();
  const dot = benchDataDot();
  const va = benchDataVecadd();
  const rl = benchDataRelu();
  return [
    {
      id: "matmul8",
      name: "Matrix Multiply 8×8",
      gflow: mmGflow(),
      gasm: SCALAR_MATMUL8,
      dataA: mm.a,
      dataB: mm.b,
      outLen: 64,
      expected: mm.expected,
    },
    {
      id: "dot8",
      name: "Dot Product 8",
      gflow: dotGflow(),
      gasm: SCALAR_DOT8,
      dataA: dot.a,
      dataB: dot.b,
      outLen: 1,
      expected: dot.expected,
    },
    {
      id: "vecadd8",
      name: "Vector Add 8",
      gflow: vaGflow(),
      gasm: SCALAR_VECADD8,
      dataA: va.a,
      dataB: va.b,
      outLen: 8,
      expected: va.expected,
    },
    {
      id: "relu8",
      name: "ReLU 8",
      gflow: reluGflow(),
      gasm: SCALAR_RELU8,
      dataA: rl.a,
      dataB: rl.b,
      outLen: 8,
      expected: rl.expected,
    },
  ];
}

function mmGflow(): string {
  return `kernel matmul8 {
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
}`;
}

function dotGflow(): string {
  return `kernel dot8 {
    desc "y = sum(x[i] * w[i])"
    in  x[8]
    in  w[8]
    out y
    flow {
        for i in 0..7 { p[i] = x[i] * w[i] }
        y = sum(p, 0, 7)
    }
}`;
}

function vaGflow(): string {
  return `kernel vecadd8 {
    desc "z[i] = x[i] + y[i]"
    in  x[8]
    in  y[8]
    out z[8]
    flow {
        for i in 0..7 { z[i] = x[i] + y[i] }
    }
}`;
}

function reluGflow(): string {
  return `kernel relu8 {
    desc "z[i] = max(x[i], 0)"
    in  x[8]
    out z[8]
    flow {
        for i in 0..7 { z[i] = max(x[i], 0) }
    }
}`;
}

/* ========================================================================== *
 *  The harness
 * ========================================================================== */

export interface BenchResult {
  id: string;
  name: string;
  /** Fabric side. */
  fabricCycles: number;
  fabricComputeCycles: number;
  fabricDmaCycles: number;
  fabricEnergy: number;
  fabricWaves: number;
  fabricFirings: number;
  /** Scalar side. */
  scalarCycles: number;
  scalarEnergy: number;
  scalarInstrs: number;
  /** The verdict. */
  speedup: number;         // scalarCycles / fabricCycles (total, DMA included)
  computeSpeedup: number;  // scalarCycles / fabricComputeCycles
  energyRatio: number;     // scalarEnergy / fabricEnergy
  /** Same answer from JS reference, fabric, and scalar core? */
  katPass: boolean;
  /** Two fabric runs → identical attestation? */
  determinismPass: boolean;
  error?: string;
}

/** Run one GASM program on a fresh PRAGATI-G1 with data poked at 512/576. */
export function runScalar(
  gasm: string,
  dataA: number[],
  dataB: number[],
  outLen: number,
): { ok: boolean; out: number[]; snap?: MachineSnapshot; error?: string } {
  const asm = assemble(gasm);
  if (!asm.ok || asm.image.length === 0) {
    return { ok: false, out: [], error: `assembler: ${asm.errors[0]?.message ?? "empty image"}` };
  }
  const m = new Machine(pragatiG1());
  m.load(asm.image);
  for (let i = 0; i < dataA.length; i++) m.mem[512 + i] = dataA[i] | 0;
  for (let i = 0; i < dataB.length; i++) m.mem[576 + i] = dataB[i] | 0;

  const bound = 500_000;
  let steps = 0;
  while (m.state === "running" && steps < bound) {
    m.step();
    steps++;
  }
  if (m.state !== "halted") {
    return { ok: false, out: [], error: `scalar run ended in state '${m.state}'` };
  }
  const out: number[] = [];
  for (let i = 0; i < outLen; i++) out.push(m.mem[640 + i] | 0);
  return { ok: true, out, snap: m.snapshot() };
}

/** Run one benchmark end-to-end: compile, run twice on fabric, run scalar. */
export function runBench(caseArg: BenchCase): BenchResult {
  const compiled: GFlowCompileResult = compileGFlow(caseArg.gflow);
  if (!compiled.ok || !compiled.config) {
    return {
      id: caseArg.id, name: caseArg.name,
      fabricCycles: 0, fabricComputeCycles: 0, fabricDmaCycles: 0, fabricEnergy: 0,
      fabricWaves: 0, fabricFirings: 0,
      scalarCycles: 0, scalarEnergy: 0, scalarInstrs: 0,
      speedup: 0, computeSpeedup: 0, energyRatio: 0,
      katPass: false, determinismPass: false,
      error: `GFlow: line ${compiled.errors[0]?.line}: ${compiled.errors[0]?.message}`,
    };
  }

  const fab = new TejasFabric(compiled.config);
  fab.loadStreams(caseArg.dataA, caseArg.dataB);
  const rep1: TejasReport = fab.run();

  // Determinism: a second identical fire must attest identically.
  const fab2 = new TejasFabric(compiled.config);
  fab2.loadStreams(caseArg.dataA, caseArg.dataB);
  const rep2 = fab2.run();
  const determinismPass = tejasAttestation(rep1) === tejasAttestation(rep2);

  // Scalar side.
  const scalar = runScalar(caseArg.gasm, caseArg.dataA, caseArg.dataB, caseArg.outLen);
  if (!scalar.ok || !scalar.snap) {
    return {
      id: caseArg.id, name: caseArg.name,
      fabricCycles: rep1.cycles, fabricComputeCycles: rep1.computeCycles,
      fabricDmaCycles: rep1.dmaCycles, fabricEnergy: rep1.energy,
      fabricWaves: rep1.waveStats.length, fabricFirings: rep1.firings,
      scalarCycles: 0, scalarEnergy: 0, scalarInstrs: 0,
      speedup: 0, computeSpeedup: 0, energyRatio: 0,
      katPass: false, determinismPass,
      error: scalar.error,
    };
  }

  const katPass =
    rep1.out.length === caseArg.expected.length &&
    rep1.out.every((v, i) => v === caseArg.expected[i]) &&
    scalar.out.length === caseArg.expected.length &&
    scalar.out.every((v, i) => v === caseArg.expected[i]);

  return {
    id: caseArg.id,
    name: caseArg.name,
    fabricCycles: rep1.cycles,
    fabricComputeCycles: rep1.computeCycles,
    fabricDmaCycles: rep1.dmaCycles,
    fabricEnergy: rep1.energy,
    fabricWaves: rep1.waveStats.length,
    fabricFirings: rep1.firings,
    scalarCycles: scalar.snap.cycle,
    scalarEnergy: scalar.snap.ereg,
    scalarInstrs: scalar.snap.instrRetired,
    speedup: rep1.cycles > 0 ? scalar.snap.cycle / rep1.cycles : 0,
    computeSpeedup: rep1.computeCycles > 0 ? scalar.snap.cycle / rep1.computeCycles : 0,
    energyRatio: rep1.energy > 0 ? scalar.snap.ereg / rep1.energy : 0,
    katPass,
    determinismPass,
  };
}

/** Run the whole suite — the GPU end-card table. */
export function runAllBenchmarks(): BenchResult[] {
  return buildBenchCases().map((c) => runBench(c));
}
