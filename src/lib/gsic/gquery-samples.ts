/**
 * ============================================================================
 *  GSIC-21 · GQuery — Showcase Samples (Language #9)
 * ============================================================================
 *  Every sample is a (query, program, expectation) triple: the query answers
 *  a REAL question about the program, and the expectation is derived from
 *  the program's semantics by hand — the battery proves the engine agrees.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

export interface GqSample {
  id: string;
  title: string;
  blurb: string;
  /** GASM source the trace is recorded from (pragati chip). */
  program: string;
  /** The GQuery program to run over the trace. */
  query: string;
}

export const GQ_TEMPLATE = `# GQuery — the telescope over time.
# Row N = machine state at end of cycle N (row 0 = pre-run).
select r3, pc, mem[100] over cycles 0..40 where r3 > 5
heatmap mnemonic over all
energy over all
`;

export const GQ_SAMPLES: GqSample[] = [
  {
    id: "loop-anatomy",
    title: "LOOP ANATOMY",
    blurb:
      "25 iterations of a 5-instruction loop: which instruction dominates, where the energy goes, and every value r3 ever held.",
    program: `.org 0
    LDI R3, 0
    LDI R4, 25
LOOP:
    ADDI R3, R3, 1
    ST R0, 100, R3
    CMP R3, R4
    JLT LOOP
    HALT 7
`,
    query: `heatmap mnemonic over all
energy over all
count retired over all
timeline r3 over all
first r3 == 25
argmax r3 over all`,
  },
  {
    id: "memory-evolution",
    title: "MEMORY EVOLUTION",
    blurb:
      "A bubble pass writes mem[50..59]: watch the die change word by word, then jump between two moments in time.",
    program: `.org 0
    LDI R1, 50
    LDI R2, 10
FILL:
    ST R1, 0, R2
    ADDI R1, R1, 1
    ADDI R2, R2, -1
    JGT FILL
    HALT 0
`,
    query: `heatmap memwrite over all
select mem[50], mem[51], mem[59] over cycles 0..60 every 4
diff 0 vs 20
diff 20 vs 40`,
  },
  {
    id: "flag-stories",
    title: "FLAG STORIES",
    blurb:
      "Subtractions that set the carry, comparisons that set zero — find every flag transition without reading a single trace line by hand.",
    program: `.org 0
    LDI R1, 5
    LDI R2, 9
    SUB R3, R1, R2
    SUB R4, R2, R1
    CMP R1, R1
    LDI R5, 0xffff
    LDIH R5, 0x7fff
    ADDI R5, R5, 1
    HALT 3
`,
    query: `select cycle, r3, flag.n, flag.c over cycles 0..8
first flag.c == 1
first flag.z == 1
first flag.v == 1
select r5 where flag.v == 1`,
  },
  {
    id: "pin-waveforms",
    title: "PIN WAVEFORMS",
    blurb:
      "A square wave on OUT0 and a one-shot pulse on OUT3: the pin heatmap is the logic-analyzer view of the run.",
    program: `.org 0
    LDI R1, 1
    LDI R2, 12
    LDI R5, 1
    PINW R5, 3
WAVE:
    PINWB R1
    XOR R1, R1, R5
    SUBI R2, R2, 1
    JGT WAVE
    ANDI R5, R5, 0
    PINW R5, 3
    HALT 0
`,
    query: `heatmap pin over all
timeline pin_out(0) over all
first pin_out(3) == 1
count cycles where pin_out(0) == 1`,
  },
  {
    id: "uart-forensics",
    title: "UART FORENSICS",
    blurb:
      "The chip speaks 10 bytes. When did each byte leave? Which instruction emitted it? The trace knows — down to the cycle.",
    program: `.org 0
    LDI R1, 10
    LDI R2, 65
EMIT:
    TXP R2
    ADDI R2, R2, 1
    SUBI R1, R1, 1
    JGT EMIT
    HALT 0
`,
    query: `select cycle, tx, mnemonic where retired == 1 and tx > 0
count txbytes over all
timeline tx over all
last tx
watch tx limit 10`,
  },
  {
    id: "sleep-energy",
    title: "THE SLEEP AUDIT",
    blurb:
      "A chip that naps 4 times for 10 cycles: see the idle gaps in the retirement timeline and what the sleeps cost.",
    program: `.org 0
    LDI R1, 4
NAP:
    SLEEP 10
    SUBI R1, R1, 1
    JGT NAP
    HALT 0
`,
    query: `count retired over all
count cycles over all
energy over all
timeline ereg over cycles 0..50 every 5
select cycle, retired where retired == 0 limit 8`,
  },
  {
    id: "the-hunt",
    title: "THE HUNT",
    blurb:
      "A loop that only briefly touches 0x2a: first/last/argmax find the moment — then diff zooms into exactly what changed.",
    program: `.org 0
    LDI R3, 6
    LDI R4, 0
    LDI R6, 42
    LDI R7, 0x1000
    LDI R8, 7
HUNT:
    MUL R3, R3, R8
    ANDI R5, R3, 0xff
    CMP R5, R6
    JZ FOUND
    JMP CONT
FOUND:
    ADDI R4, R4, 1
CONT:
    CMP R3, R7
    JLT HUNT
    HALT 5
`,
    query: `first r5 == 42
last r5 == 42
argmax r3 over all
count cycles where r5 == 42
diff 0 vs 12`,
  },
];
