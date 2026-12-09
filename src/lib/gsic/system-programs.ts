/**
 * ============================================================================
 *  GSIC-21 · System Demo Programs (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  Real SoC discipline, in miniature:
 *    · the E-CORE STREAMER generates data into unified memory, programs the
 *      fabric's MMIO window and fires the kernel — the little core does the
 *      chores, exactly as an efficiency core should;
 *    · the P-CORE DRIVER polls TSTAT, drains the fabric's answer, checks it,
 *      publishes the checksum to shared memory and speaks on the UART.
 *
 *  The addresses adapt to each profile's address map — the same source runs
 *  on M3-class, M5-class and GSIC-ONE unchanged.
 * ============================================================================
 */

/** Shared-memory layout (offsets from the data base = sharedBase + 16). */
export const DEMO_LAYOUT = {
  A: 0,        // 64 words — matrix A
  B: 64,       // 64 words — matrix B
  C: 128,      // 64 words — matrix C (fabric drain)
  CHK: 192,    // 1 word  — checksum published by the driver
  FLAG: 193,   // 1 word  — driver's done flag (0xA5A5)
} as const;

/** Shared subroutine: print R1 as unsigned decimal on the UART. */
const PRINT_DEC = `
; ---- print_dec : writes R1 (unsigned) to the UART ----
; clobbers R2, R3, R5
print_dec:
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

export interface HeteroDemo {
  /** Program for the first efficiency core. */
  streamer: string;
  /** Program for the first performance core. */
  driver: string;
  /** Deterministic expected checksum (sum of C). */
  expectedChecksum: number;
  /** Shared addresses used (for the UI). */
  addresses: Record<string, number>;
}

/**
 * The heterogeneous matmul demo. Data matches benchDataMatmul() exactly —
 * so the SYSTEM answer is cross-checkable against the End-Card Benchmarks.
 */
export function heteroMatmulDemo(sharedBase: number, dataWords: number): HeteroDemo {
  const TSTAT = sharedBase + 0;
  const TCFG = sharedBase + 1;
  const TA = sharedBase + 2;
  const TB = sharedBase + 3;
  const TOUT = sharedBase + 4;
  const TFIRE = sharedBase + 5;
  const data = sharedBase + 16;
  const ABUF = data + DEMO_LAYOUT.A;
  const BBUF = data + DEMO_LAYOUT.B;
  const CBUF = data + DEMO_LAYOUT.C;
  const CHK = data + DEMO_LAYOUT.CHK;

  if (dataWords < 196) {
    throw new Error(`profile shared memory too small for the demo (needs 196 words, has ${dataWords})`);
  }

  // Deterministic expected answer (must equal benchDataMatmul()).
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

  const streamer = `; ============================================================
;  E-CORE STREAMER — heterogeneous matmul demo (GSIC-21)
;  Fills unified memory with A and B, programs the TEJAS
;  fabric's MMIO window, and fires the kernel.
; ============================================================
        .org 0
main:   LDI  R1, 0            ; i
        LDI  R2, 7
fill:   MOD  R3, R1, R2        ; A[i] = (i % 7) - 3
        SUBI R3, R3, 3
        LDI  R4, ${ABUF}
        ADD  R4, R4, R1
        ST   R4, 0, R3
        LDI  R5, 3
        MUL  R5, R1, R5        ; i * 3
        LDI  R6, 11
        MOD  R5, R5, R6        ; % 11
        SUBI R5, R5, 5         ; B[i] = ((i*3) % 11) - 5
        ST   R4, 64, R5
        INC  R1
        CMPI R1, 64
        JNZ  fill

        ; ---- program the fabric ----
        LDI  R1, 0
        ST   R0, ${TCFG}, R1   ; kernel 0 = matmul8
        LDI  R1, ${ABUF}
        ST   R0, ${TA}, R1     ; stream A source
        LDI  R1, ${BBUF}
        ST   R0, ${TB}, R1     ; stream B source
        LDI  R1, ${CBUF}
        ST   R0, ${TOUT}, R1   ; drain destination

        ; ---- FIRE ----
        LDI  R1, 1
        ST   R0, ${TFIRE}, R1
        HALT 0
`;

  const driver = `; ============================================================
;  P-CORE DRIVER — heterogeneous matmul demo (GSIC-21)
;  Polls TSTAT, drains C, verifies, publishes + prints the
;  checksum. The big core does what big cores do: decides.
; ============================================================
        .org 0
main:   LDI  R2, ${TSTAT}
poll:   LD   R1, R2, 0
        CMPI R1, 3
        JZ   fabfault
        CMPI R1, 2
        JNZ  poll

        ; ---- sum the fabric's answer ----
        LDI  R4, ${CBUF}
        LDI  R1, 0
        LDI  R3, 64
sumlp:  LD   R5, R4, 0
        ADD  R1, R1, R5
        INC  R4
        DEC  R3
        JNZ  sumlp
        ST   R0, ${CHK}, R1    ; publish checksum

        ; ---- speak: "C=" <checksum> ----
        LDI  R2, 67            ; 'C'
        TXP  R2
        LDI  R2, 61            ; '='
        TXP  R2
        CALL print_dec
        LDI  R2, 10            ; LF
        TXP  R2
        HALT 0

fabfault:
        LDI  R2, 70            ; 'F' — fabric fault
        TXP  R2
        LDI  R2, 10
        TXP  R2
        HALT 255
${PRINT_DEC}`;

  return {
    streamer,
    driver,
    expectedChecksum: expected | 0,
    addresses: { TSTAT, TCFG, TA, TB, TOUT, TFIRE, ABUF, BBUF, CBUF, CHK },
  };
}

/** A demo for fabric-less profiles (MCU-class): count, publish, speak. */
export function mcuCounterDemo(sharedBase: number): { program: string; expected: number; chkAddr: number } {
  const data = sharedBase + 16;
  const CHK = data + 0;
  const program = `; ============================================================
;  MCU COUNTER — the embedded archetype on GSIC-21
;  Sums 1..100 into unified memory and speaks it.
; ============================================================
        .org 0
main:   LDI  R1, 0
        LDI  R3, 1
        LDI  R4, 100
loop:   ADD  R1, R1, R3
        INC  R3
        CMP  R3, R4
        JLE  loop
        ST   R0, ${CHK}, R1
        LDI  R2, 83            ; 'S'
        TXP  R2
        LDI  R2, 61            ; '='
        TXP  R2
        CALL print_dec
        LDI  R2, 10
        TXP  R2
        HALT 0
${PRINT_DEC}`;
  return { program, expected: 5050, chkAddr: CHK };
}

/** What every other core runs: nothing, gracefully. */
export const IDLE_PROGRAM = `; idle core
        .org 0
        HALT 0
`;

/**
 * The uniprocessor matmul demo — for systems with a single core
 * (GSIC-ONE style): one program does the streaming, the firing, the
 * draining, the checking and the speaking. Same data, same checksum.
 */
export function uniprocMatmulDemo(sharedBase: number, dataWords: number): HeteroDemo {
  const TCFG = sharedBase + 1;
  const TA = sharedBase + 2;
  const TB = sharedBase + 3;
  const TOUT = sharedBase + 4;
  const TFIRE = sharedBase + 5;
  const data = sharedBase + 16;
  const ABUF = data + DEMO_LAYOUT.A;
  const BBUF = data + DEMO_LAYOUT.B;
  const CBUF = data + DEMO_LAYOUT.C;
  const CHK = data + DEMO_LAYOUT.CHK;

  if (dataWords < 196) {
    throw new Error(`profile shared memory too small for the demo (needs 196 words, has ${dataWords})`);
  }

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

  const program = `; ============================================================
;  UNIPROCESSOR MATMUL — single-core systems (GSIC-ONE style)
;  Stream, fire, drain, verify, speak — one core, full loop.
; ============================================================
        .org 0
main:   LDI  R1, 0            ; i
        LDI  R2, 7
fill:   MOD  R3, R1, R2        ; A[i] = (i % 7) - 3
        SUBI R3, R3, 3
        LDI  R4, ${ABUF}
        ADD  R4, R4, R1
        ST   R4, 0, R3
        LDI  R5, 3
        MUL  R5, R1, R5
        LDI  R6, 11
        MOD  R5, R5, R6
        SUBI R5, R5, 5         ; B[i] = ((i*3) % 11) - 5
        ST   R4, 64, R5
        INC  R1
        CMPI R1, 64
        JNZ  fill

        ; ---- program the fabric ----
        LDI  R1, 0
        ST   R0, ${TCFG}, R1   ; kernel 0 = matmul8
        LDI  R1, ${ABUF}
        ST   R0, ${TA}, R1
        LDI  R1, ${BBUF}
        ST   R0, ${TB}, R1
        LDI  R1, ${CBUF}
        ST   R0, ${TOUT}, R1
        LDI  R1, 1
        ST   R0, ${TFIRE}, R1  ; FIRE (synchronous — done on return)

        ; ---- drain + verify ----
        LDI  R4, ${CBUF}
        LDI  R1, 0
        LDI  R3, 64
sumlp:  LD   R5, R4, 0
        ADD  R1, R1, R5
        INC  R4
        DEC  R3
        JNZ  sumlp
        ST   R0, ${CHK}, R1    ; publish checksum

        ; ---- speak: "C=" <checksum> ----
        LDI  R2, 67            ; 'C'
        TXP  R2
        LDI  R2, 61            ; '='
        TXP  R2
        CALL print_dec
        LDI  R2, 10            ; LF
        TXP  R2
        HALT 0
${PRINT_DEC}`;

  return {
    streamer: program,
    driver: program,
    expectedChecksum: expected | 0,
    addresses: { TCFG, TA, TB, TOUT, TFIRE, ABUF, BBUF, CBUF, CHK },
  };
}
