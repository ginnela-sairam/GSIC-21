/**
 * ============================================================================
 *  GSIC-21 · OMKAR PROGRAMS — one source, every chip class
 *  Iteration 21 "OMKAR"
 * ============================================================================
 *  Every program here is written ONCE against the UBR-1 address map and runs
 *  on every chip class that seats the blocks it needs — the same source on
 *  an M3-class hybrid, an M5-class projection, a 32-lane SIMT part, a
 *  two-core in-order part or a microcontroller. The answers are identical;
 *  the ticks and the nanojoules are not — and that is the whole point.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import {
  UBR_MMIO, IDLE_GASM, describeGraph, firTaps, tensorModelOf,
  type ChipGraph, type GraphInfo, type OmkProgram, type ProgramBuild, type OmkResult,
} from "./omkar";
import { forward } from "./tensor";

/* ========================================================================== *
 *  Shared subroutine: print R1 as signed decimal on the UART
 * ========================================================================== */

const PRINT_DEC = `
; ---- print_dec : writes R1 (signed) to the UART ----
; clobbers R1, R2, R3, R5
print_dec:
  CMPI R1, 0
  JGE  pd_pos
  LDI  R2, 45               ; '-'
  TXP  R2
  NEG  R1, R1
pd_pos:
  LDI  R5, 10
  LDI  R2, 0
pd_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`;

/** The observable answer: the integer after '=' in the first core's TX line. */
export function txNumber(r: OmkResult): number | null {
  const tx = r.cores[0]?.tx ?? [];
  const s = String.fromCharCode(...tx.filter((b) => b >= 32 && b < 127));
  const m = /=(-?\d+)/.exec(s);
  return m ? Number(m[1]) : null;
}

function answerOf(r: OmkResult, expected: number, label: string): { value?: number; ok: boolean; note: string } {
  const clean = r.completed && r.cores.every((c) => c.exitCode === 0 && c.fault === null);
  const v = txNumber(r);
  const ok = clean && v === expected;
  return { value: v ?? undefined, ok, note: ok ? `${label}=${expected} on ${r.cores.length} core(s)` : `expected ${label}=${expected}, got ${v}${clean ? "" : " (unclean exit)"}` };
}

/* ========================================================================== *
 *  1 · PAR-SUM — the parallel twin: every core computes a band, core 0
 *      reduces in core order. Scales with the chip; the answer never moves.
 * ========================================================================== */

export const PAR_SUM_N = 1200;

export function parSumExpected(n = PAR_SUM_N): number {
  let acc = 0;
  for (let i = 0; i < n; i++) {
    const f = ((i * 7) % 13) - 6;
    acc = (acc + f * f + (i % 5)) | 0;
  }
  return acc;
}

export function parSumSource(info: GraphInfo): string {
  const W = info.sharedBase;
  const CHK = info.dataBase;
  return `; ============================================================
;  PAR-SUM — the Universal Twin (GSIC-21 · OMKAR)
;  Every core computes its band of ${PAR_SUM_N} terms and mails the
;  partial to core 0, which reduces in core order. Same source on
;  every chip class; same answer; different ticks and nanojoules.
; ============================================================
        .org 0
        LDI  R11, ${W}          ; the system window
        LD   R1, R11, ${UBR_MMIO.COREID}
        LD   R2, R11, ${UBR_MMIO.NCORES}
        ; ---- my band: [id*N/n .. (id+1)*N/n) ----
        LDI  R3, ${PAR_SUM_N}
        MUL  R4, R1, R3
        DIV  R4, R4, R2          ; lo
        ADDI R5, R1, 1
        MUL  R5, R5, R3
        DIV  R5, R5, R2          ; hi
        LDI  R6, 0               ; acc
loop:   CMP  R4, R5
        JGE  done
        LDI  R7, 7
        MUL  R8, R4, R7
        LDI  R7, 13
        MOD  R8, R8, R7
        SUBI R8, R8, 6           ; f(i) = (7i mod 13) - 6
        MUL  R8, R8, R8          ; f(i)^2
        ADD  R6, R6, R8
        LDI  R7, 5
        MOD  R8, R4, R7
        ADD  R6, R6, R8          ; + i mod 5
        INC  R4
        JMP  loop
done:   CMPI R1, 0
        JZ   collect
        ; ---- worker: mail my partial to core 0 ----
        LDI  R9, 0
        ST   R11, ${UBR_MMIO.MBDST}, R9
        ST   R11, ${UBR_MMIO.MBTX}, R6
        HALT 0
collect:
        LDI  R10, 1              ; k = 1 .. n-1, in core order
nextk:  CMP  R10, R2
        JGE  publish
waitk:  LD   R9, R11, ${UBR_MMIO.MBSTAT}
        CMPI R9, 0
        JZ   waitk
        LD   R9, R11, ${UBR_MMIO.MBRX}
        ADD  R6, R6, R9
        INC  R10
        JMP  nextk
publish:
        LDI  R12, ${CHK}
        ST   R12, 0, R6
        LDI  R2, 80              ; 'P'
        TXP  R2
        LDI  R2, 61              ; '='
        TXP  R2
        MOV  R1, R6
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
${PRINT_DEC}`;
}

/* ========================================================================== *
 *  2 · SIEVE — the single-core twin: a prime sieve below 200 on core 0.
 *      Every other core idles honestly — and pays idle energy for it.
 * ========================================================================== */

export const SIEVE_N = 200;

export function sieveExpected(n = SIEVE_N): number {
  const s = new Array<boolean>(n).fill(true);
  s[0] = s[1] = false;
  for (let i = 2; i * i < n; i++) if (s[i]) for (let j = i * i; j < n; j += i) s[j] = false;
  return s.filter(Boolean).length;
}

export function sieveSource(info: GraphInfo): string {
  const DATA = info.dataBase;
  const CHK = info.dataBase + SIEVE_N;
  return `; ============================================================
;  SIEVE — primes below ${SIEVE_N}, one core (GSIC-21 · OMKAR)
;  Core 0 sieves in shared memory and publishes the count; the
;  other cores idle. A big chip is honestly wasteful here.
; ============================================================
        .org 0
        LD   R1, R0, ${info.sharedBase + UBR_MMIO.COREID}
        CMPI R1, 0
        JNZ  idle
        LDI  R11, ${DATA}
        LDI  R1, 0
        LDI  R5, 1
zloop:  ADD  R8, R11, R1
        ST   R8, 0, R5
        INC  R1
        CMPI R1, ${SIEVE_N}
        JLT  zloop
        ST   R11, 0, R0
        ST   R11, 1, R0
        LDI  R1, 2
outer:  MUL  R9, R1, R1
        CMPI R9, ${SIEVE_N}
        JGE  count
        ADD  R8, R11, R1
        LD   R9, R8, 0
        CMPI R9, 0
        JZ   nexti
        MUL  R2, R1, R1          ; j = i*i
inner:  CMPI R2, ${SIEVE_N}
        JGE  nexti
        ADD  R8, R11, R2
        ST   R8, 0, R0
        ADD  R2, R2, R1
        JMP  inner
nexti:  INC  R1
        JMP  outer
count:  LDI  R1, 0
        LDI  R4, 0
cloop:  CMPI R1, ${SIEVE_N}
        JGE  out
        ADD  R8, R11, R1
        LD   R9, R8, 0
        ADD  R4, R4, R9
        INC  R1
        JMP  cloop
out:    LDI  R12, ${CHK}
        ST   R12, 0, R4
        LDI  R2, 78              ; 'N'
        TXP  R2
        LDI  R2, 61              ; '='
        TXP  R2
        MOV  R1, R4
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
idle:   HALT 0
${PRINT_DEC}`;
}

/* ========================================================================== *
 *  3 · FABRIC MATMUL — the TEJAS end card through the uniform engine door.
 *      C = A×B, both 8×8; the checksum equals the Iteration-5 benchmarks.
 * ========================================================================== */

export function matmulChecksum(): number {
  let expected = 0;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      let acc = 0;
      for (let k = 0; k < 8; k++) {
        const a = ((r * 8 + k) % 7) - 3;
        const b = (((k * 8 + c) * 3) % 11) - 5;
        acc += a * b;
      }
      expected += acc;
    }
  }
  return expected | 0;
}

export function fabricMatmulSource(info: GraphInfo): string | null {
  const eng = info.engines.find((e) => e.kind === "fabric" && e.name === "matmul8");
  if (!eng) return null;
  const W = info.sharedBase;
  const ABUF = info.dataBase;
  const BBUF = info.dataBase + 64;
  const CBUF = info.dataBase + 128;
  const CHK = info.dataBase + 192;
  return `; ============================================================
;  FABRIC MATMUL — C = A×B on the TEJAS engine (GSIC-21 · OMKAR)
;  One core fills A and B contiguously, opens the engine door
;  (NCFG ${eng.index} = matmul8, NIN, NOUT, NFIRE), waits for the
;  honest stall, then drains, checks and speaks.
; ============================================================
        .org 0
        LD   R1, R0, ${W + UBR_MMIO.COREID}
        CMPI R1, 0
        JNZ  idle
        LDI  R11, ${W}
        LDI  R1, 0
fill:   LDI  R7, 7
        MOD  R3, R1, R7
        SUBI R3, R3, 3           ; A[i] = (i mod 7) - 3
        LDI  R12, ${ABUF}
        ADD  R8, R12, R1
        ST   R8, 0, R3
        LDI  R5, 3
        MUL  R5, R1, R5
        LDI  R6, 11
        MOD  R5, R5, R6
        SUBI R5, R5, 5           ; B[i] = ((3i) mod 11) - 5
        ADDI R8, R8, 64
        ST   R8, 0, R5
        INC  R1
        CMPI R1, 64
        JNZ  fill
        ; ---- open the engine door ----
        LDI  R1, ${eng.index}
        ST   R11, ${UBR_MMIO.NCFG}, R1
        LDI  R1, ${ABUF}
        ST   R11, ${UBR_MMIO.NIN}, R1
        LDI  R1, ${CBUF}
        ST   R11, ${UBR_MMIO.NOUT}, R1
        LDI  R1, 1
        ST   R11, ${UBR_MMIO.NFIRE}, R1
poll:   LD   R9, R11, ${UBR_MMIO.NSTAT}
        CMPI R9, 3
        JZ   fabfault
        CMPI R9, 2
        JNZ  poll
        ; ---- drain and check ----
        LDI  R4, ${CBUF}
        LDI  R1, 0
        LDI  R3, 64
sumlp:  LD   R5, R4, 0
        ADD  R1, R1, R5
        INC  R4
        DEC  R3
        JNZ  sumlp
        LDI  R12, ${CHK}
        ST   R12, 0, R1
        LDI  R2, 67              ; 'C'
        TXP  R2
        LDI  R2, 61              ; '='
        TXP  R2
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
fabfault:
        LDI  R2, 70              ; 'F'
        TXP  R2
        LDI  R2, 10
        TXP  R2
        HALT 255
idle:   HALT 0
${PRINT_DEC}`;
}

/* ========================================================================== *
 *  4 · TENSOR FORWARD — the MANAS engine through the same door.
 *      16 seeded inputs in Q16.16 → 16·32·4 softmax → argmax published.
 * ========================================================================== */

export function tensorInput(): number[] {
  return Array.from({ length: 16 }, (_, i) => ((((i * 37) % 101) - 50) << 16) | 0);
}

export function tensorSource(graph: ChipGraph, info: GraphInfo): { src: string; expectedArgmax: number } | null {
  const eng = info.engines.find((e) => e.kind === "tensor");
  const block = graph.blocks.find((b) => b.kind === "tensor");
  if (!eng || !block || block.kind !== "tensor") return null;
  const fr = forward(tensorModelOf(block), tensorInput());
  const W = info.sharedBase;
  const X = info.dataBase;
  const Y = info.dataBase + 64;
  const CHK = info.dataBase + 128;
  const x = tensorInput();
  const lines = x.map((v, i) => {
    const raw = ((i * 37) % 101) - 50;
    return `        LDI  R3, ${raw}\n        SHLI R3, R3, 16\n        ADDI R8, R12, ${i}\n        ST   R8, 0, R3`;
  });
  return {
    expectedArgmax: fr.argmax,
    src: `; ============================================================
;  TENSOR FORWARD — the MANAS engine (GSIC-21 · OMKAR)
;  Fill 16 Q16.16 inputs, fire NCFG ${eng.index} = forward, read the
;  4 softmax outputs, publish the argmax. Weights are seeded content.
; ============================================================
        .org 0
        LDI  R11, ${W}
        LDI  R12, ${X}
${lines.join("\n")}
        LDI  R1, ${eng.index}
        ST   R11, ${UBR_MMIO.NCFG}, R1
        LDI  R1, ${X}
        ST   R11, ${UBR_MMIO.NIN}, R1
        LDI  R1, ${Y}
        ST   R11, ${UBR_MMIO.NOUT}, R1
        LDI  R1, 1
        ST   R11, ${UBR_MMIO.NFIRE}, R1
poll:   LD   R9, R11, ${UBR_MMIO.NSTAT}
        CMPI R9, 2
        JNZ  poll
        ; ---- argmax over 4 outputs ----
        LDI  R13, ${Y}
        LD   R1, R13, 0           ; best value
        LDI  R2, 0                ; best index
        LDI  R3, 1
amax:   CMPI R3, 4
        JGE  found
        ADD  R4, R13, R3
        LD   R5, R4, 0
        CMP  R5, R1
        JLE  next
        MOV  R1, R5
        MOV  R2, R3
next:   INC  R3
        JMP  amax
found:  LDI  R12, ${CHK}
        ST   R12, 0, R2
        LDI  R2, 65               ; 'A'
        TXP  R2
        LDI  R2, 61               ; '='
        TXP  R2
        LDI  R12, ${CHK}
        LD   R1, R12, 0
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
${PRINT_DEC}
`,
  };
}

/* ========================================================================== *
 *  5 · DSP FIR — a user-defined custom block through the same door.
 * ========================================================================== */

export function dspSamples(n = 64): number[] {
  return Array.from({ length: n }, (_, i) => ((i * 13) % 29) - 14);
}

export function dspExpected(taps: number, n = 64): number {
  const h = firTaps(taps);
  const x = dspSamples(n);
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let k = 0; k < taps; k++) {
      const j = i + k - (taps >> 1);
      if (j >= 0 && j < n) acc += h[k] * x[j];
    }
    out[i] = acc | 0;
  }
  return out.reduce((s, v) => (s + v) | 0, 0);
}

export function dspSource(info: GraphInfo, taps: number): string | null {
  const eng = info.engines.find((e) => e.kind === "custom" && e.name.startsWith("conv1d"));
  if (!eng) return null;
  const W = info.sharedBase;
  const X = info.dataBase;
  const Y = info.dataBase + 64;
  const CHK = info.dataBase + 128;
  return `; ============================================================
;  DSP FIR — an ${taps}-tap custom block (GSIC-21 · OMKAR)
;  Fill 64 samples, fire NCFG ${eng.index} with NLEN 64, sum the
;  filtered output and speak.
; ============================================================
        .org 0
        LDI  R11, ${W}
        LDI  R12, ${X}
        LDI  R1, 0
fill:   LDI  R5, 13
        MUL  R5, R1, R5
        LDI  R6, 29
        MOD  R5, R5, R6
        SUBI R5, R5, 14
        ADD  R8, R12, R1
        ST   R8, 0, R5
        INC  R1
        CMPI R1, 64
        JNZ  fill
        LDI  R1, ${eng.index}
        ST   R11, ${UBR_MMIO.NCFG}, R1
        LDI  R1, ${X}
        ST   R11, ${UBR_MMIO.NIN}, R1
        LDI  R1, ${Y}
        ST   R11, ${UBR_MMIO.NOUT}, R1
        LDI  R1, 64
        ST   R11, ${UBR_MMIO.NLEN}, R1
        LDI  R1, 1
        ST   R11, ${UBR_MMIO.NFIRE}, R1
poll:   LD   R9, R11, ${UBR_MMIO.NSTAT}
        CMPI R9, 2
        JNZ  poll
        LDI  R4, ${Y}
        LDI  R1, 0
        LDI  R3, 64
sumlp:  LD   R5, R4, 0
        ADD  R1, R1, R5
        INC  R4
        DEC  R3
        JNZ  sumlp
        LDI  R12, ${CHK}
        ST   R12, 0, R1
        LDI  R2, 68              ; 'D'
        TXP  R2
        LDI  R2, 61              ; '='
        TXP  R2
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
${PRINT_DEC}`;
}

/* ========================================================================== *
 *  The program catalog — what the Foundry's OMKAR tab runs
 * ========================================================================== */

export const OMKAR_PROGRAMS: OmkProgram[] = [
  {
    id: "par-sum",
    title: "PAR-SUM · the parallel twin",
    blurb: "Every core computes a band of 1200 terms and mails its partial to core 0, which reduces in core order. The same source on every chip; the answer never moves, the ticks do.",
    requires: "core",
    build: (_g, info): ProgramBuild => ({ sources: [parSumSource(info)], broadcast: true, expected: parSumExpected(), expectedText: "P=<sum>" }),
    readAnswer: (r) => answerOf(r, parSumExpected(), "P"),
  },
  {
    id: "sieve",
    title: "SIEVE · the single-core twin",
    blurb: "A prime sieve below 200 on core 0; every other core idles. The honest cost of a big chip on a small job: idle energy, per block, per tick.",
    requires: "core",
    build: (_g, info): ProgramBuild => ({ sources: [sieveSource(info)], expected: sieveExpected(), expectedText: "N=<count>" }),
    readAnswer: (r) => answerOf(r, sieveExpected(), "N"),
  },
  {
    id: "fabric-matmul",
    title: "FABRIC MATMUL · the TEJAS door",
    blurb: "C = A×B through the uniform engine door (NCFG/NIN/NOUT/NFIRE). The checksum equals the Iteration-5 end-card benchmarks — now reachable from any chip that seats a fabric.",
    requires: "fabric",
    build: (_g, info): ProgramBuild => ({
      sources: [fabricMatmulSource(info) ?? IDLE_GASM],
      expected: matmulChecksum(),
      expectedText: "C=<checksum>",
    }),
    readAnswer: (r) => answerOf(r, matmulChecksum(), "C"),
  },
  {
    id: "tensor-forward",
    title: "TENSOR FORWARD · the MANAS door",
    blurb: "16 seeded Q16.16 inputs through a 16·32·4 softmax engine; the argmax is published. The neural engine fires through the same four registers as the fabric.",
    requires: "tensor",
    build: (g, info): ProgramBuild => {
      const t = tensorSource(g, info);
      return { sources: [t?.src ?? IDLE_GASM], expected: t?.expectedArgmax ?? 0, expectedText: "A=<argmax>" };
    },
    readAnswer: (r) => {
      const blk = r.graph.blocks.find((b) => b.kind === "tensor");
      const expected = blk && blk.kind === "tensor" ? forward(tensorModelOf(blk), tensorInput()).argmax : -1;
      return answerOf(r, expected, "A");
    },
  },
  {
    id: "dsp-fir",
    title: "DSP FIR · the custom door",
    blurb: "A user-defined 8-tap FIR block — three JSON fields — filtered 64 samples through the same door. Any block you can describe is a block you can run.",
    requires: "custom",
    build: (g, info): ProgramBuild => {
      const b = g.blocks.find((x) => x.kind === "custom");
      const taps = b && b.kind === "custom" ? b.taps ?? 8 : 8;
      return { sources: [dspSource(info, taps) ?? IDLE_GASM], expected: dspExpected(taps), expectedText: "D=<sum>" };
    },
    readAnswer: (r) => {
      const b = r.graph.blocks.find((x) => x.kind === "custom");
      const taps = b && b.kind === "custom" ? b.taps ?? 8 : 8;
      return answerOf(r, dspExpected(taps), "D");
    },
  },
];

export function programById(id: string): OmkProgram | undefined {
  return OMKAR_PROGRAMS.find((p) => p.id === id);
}

export { describeGraph };
