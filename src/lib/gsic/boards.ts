/**
 * ============================================================================
 *  GSIC-21 · Board Templates (Iteration 7 "CLUSTER")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  Three boards, three stories — every pillar of GICP-1 is demonstrated:
 *
 *    RING-3       → WIRES. A pulse travels three chips, forever.
 *    DISCOVERY-1  → GICP. Chips find each other by name hash, then talk.
 *    PIPELINE-1   → BUSES + GICP. Sense → compute → answer, across three
 *                   different chips, on one shared backplane.
 *
 *  Every socket program is plain GASM — the same language, the same frozen
 *  ISA. The mailbox is reached through ordinary LD/ST at the board window:
 *  no new opcodes, ever.
 * ============================================================================
 */

import { peerNameHash } from "./cluster";

/** The shareable print_dec subroutine (kept identical across programs). */
const PRINT_DEC = `
; ---- print_dec : writes R1 (unsigned) to the UART stream ----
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

/** 32-bit constant helper for GASM: LDI+LDIH pair building `reg`. */
function const32(reg: number, value: number): string {
  const v = value >>> 0;
  const lo = v & 0xffff;
  const hi = (v >>> 16) & 0xffff;
  return `LDI  R${reg}, 0x${lo.toString(16).toUpperCase()}\n  LDIH R${reg}, 0x${hi.toString(16).toUpperCase()}`;
}

export interface BoardTemplate {
  id: string;
  name: string;
  title: string;
  blurb: string;
  tryIt: string;
  source: string;
}

/* ========================================================================== *
 *  RING-3 — wires: the signal that never dies
 * ========================================================================== */

const RING_INJECTOR = `; A — the pulse injector: every 6th loop, force OUT0 high
start:
  LDI  R4, 0
loop:
  INC  R4
  CMPI R4, 6
  JZ   pulse
  PINR R1, 0
  PINW R1, 0
  JMP  loop
pulse:
  LDI  R1, 1
  PINW R1, 0
  LDI  R4, 0
  JMP  loop`;

const RING_REPEATER = `; B/C — one-tick repeaters: OUT0 mirrors IN0
loop:
  PINR R1, 0
  PINW R1, 0
  JMP  loop`;

export const BOARD_RING3 = `/*
 * RING-3 — three chips in a signal ring.
 * A injects a pulse; B and C repeat it; the pulse circles forever,
 * one hop per board tick. Watch it travel on the board diagram.
 */
board RING-3 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Three PRAGATIs in a signal ring — a pulse travels the board forever, one hop per tick."

    socket A {
        chip PRAGATI-G1
        rate 8
        program {
${RING_INJECTOR}
        }
    }
    socket B {
        chip PRAGATI-G1
        rate 8
        program {
${RING_REPEATER}
        }
    }
    socket C {
        chip PRAGATI-G1
        rate 8
        program {
${RING_REPEATER}
        }
    }

    wire { A.OUT0 -> B.IN0 }
    wire { B.OUT0 -> C.IN0 }
    wire { C.OUT0 -> A.IN0 }
}`;

/* ========================================================================== *
 *  DISCOVERY-1 — GICP: chips find each other, then talk
 * ========================================================================== */

const HASH_GAGAN = const32(5, peerNameHash("GAGAN-C1")); // R5
const HASH_ARYABHATA = const32(5, peerNameHash("ARYABHATA-G1")); // R5 (reused)

const DISCOVERY_CPU = `; CPU — discovers the GAGAN and the ARYABHATA by NAME HASH,
; then asks both a question and prints the answers.
;
;  R9 = mailbox base   R3 = scan index   R2 = peer count
;  R5 = the name hash being searched for
start:
  LDI  R9, 4000
  LD   R2, R9, 2         ; ICNPE — who is on this board?

  ; --- find the GAGAN ---
  LDI  R3, 0
  ${HASH_GAGAN}
scan_io:
  ST   R9, 3, R3         ; ICSEL = i
  LD   R4, R9, 5         ; ICNMH — who are you?
  CMP  R4, R5
  JZ   found_io
  INC  R3
  CMP  R2, R3
  JNZ  scan_io
  HALT 1                 ; the GAGAN is not on this board

found_io:
  LDI  R6, 144
  ST   R9, 6, R6         ; ICTX — 144, please

  ; --- find the ARYABHATA ---
  LDI  R3, 0
  ${HASH_ARYABHATA}
scan_math:
  ST   R9, 3, R3
  LD   R4, R9, 5
  CMP  R4, R5
  JZ   found_math
  INC  R3
  CMP  R2, R3
  JNZ  scan_math
  HALT 2

found_math:
  ST   R9, 6, R6         ; ICTX — and 144 for you, professor

  ; --- collect and print both answers ---
  CALL wait_rx
  MOV  R1, R8
  CALL print_dec
  LDI  R7, 32            ; ' '
  TXP  R7
  CALL wait_rx
  MOV  R1, R8
  CALL print_dec
  LDI  R7, 10            ; newline
  TXP  R7
  HALT 0

; ---- wait_rx : block until a word arrives, pop it into R8 ----
wait_rx:
  LD   R8, R9, 8         ; ICSTAT
  ANDI R8, R8, 1         ; bit 0 = inbox empty
  JNZ  wait_rx
  LD   R8, R9, 7         ; ICRX
  RET
${PRINT_DEC}`;

const DISCOVERY_IO = `; IO — the GAGAN answers whoever calls.
; Reply-to-sender: ICSRC says who asked, ICSEL aims the answer.
start:
  LDI  R9, 4000
loop:
  LD   R7, R9, 8         ; ICSTAT
  ANDI R7, R7, 1
  JNZ  loop              ; inbox empty — wait
  LD   R1, R9, 7         ; ICRX — the request word
  LD   R2, R9, 9         ; ICSRC — who asked?
  ST   R9, 3, R2         ; ICSEL = the asker
  XINS PKTIN, R3, R1, R0 ; snapshot word from the request slot
  ST   R9, 6, R3         ; ICTX — the answer
  LDI  R7, 105           ; 'i'
  TXP  R7
  JMP  loop`;

const DISCOVERY_MATH = `; MATH — the square-root oracle. Same reply-to-sender discipline.
start:
  LDI  R9, 4000
loop:
  LD   R7, R9, 8
  ANDI R7, R7, 1
  JNZ  loop
  LD   R1, R9, 7         ; n
  LD   R2, R9, 9         ; who asked
  ST   R9, 3, R2
  XINS SQRT, R3, R1, R0  ; R3 = isqrt(n)
  ST   R9, 6, R3         ; the answer
  LDI  R7, 109           ; 'm'
  TXP  R7
  JMP  loop`;

export const BOARD_DISCOVERY1 = `/*
 * DISCOVERY-1 — chips find each other.
 * The CPU searches the backplane for a GAGAN and an ARYABHATA by
 * name hash — it never assumes which socket they sit in. Then it
 * asks both a question over the GICP mailbox; each answers its
 * sender (ICSRC). Try rearranging the sockets: discovery still works.
 */
board DISCOVERY-1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "The CPU discovers a GAGAN and an ARYABHATA by name hash, asks both a question, prints the answers."

    socket CPU {
        chip PRAGATI-G1
        rate 32
        program {
${DISCOVERY_CPU}
        }
    }
    socket IO {
        chip GAGAN-C1
        rate 24
        program {
${DISCOVERY_IO}
        }
    }
    socket MATH {
        chip ARYABHATA-G1
        rate 32
        program {
${DISCOVERY_MATH}
        }
    }

    mailbox { base 4000  sockets CPU, IO, MATH }
}`;

/* ========================================================================== *
 *  PIPELINE-1 — bus + mailbox: sense, compute, answer
 * ========================================================================== */

const PIPELINE_G = `; G — the GAGAN publishes sensor readings on the SENSE bus
; whenever the CPU raises the request line (IN4), and only when
; the reading CHANGES (a real sensor does not repeat itself).
start:
  LDI  R9, 4000
  LDI  R8, 0             ; slot for PKTIN
  LDI  R7, 0             ; output shadow word
  LDI  R11, -1           ; last published reading (none yet)
loop:
  PINR R1, 4             ; the request line
  CMPI R1, 1
  JNZ  loop
  XINS PKTIN, R2, R8, R0 ; word = (mark<<8) | (live<<4) | noise
  SHRI R2, R2, 4         ; the live sensor nibble (IN0..3), sampled
  ANDI R2, R2, 15        ;   by the chip's OWN custom instruction
  CMP  R2, R11
  JZ   loop              ; same reading — hold the bus
  MOV  R11, R2
  ANDI R7, R7, -16       ; clear bits 0..3 of the shadow
  OR   R7, R7, R2        ; place the reading on the bus bits
  PINWB R7               ; drive the bank (bus = OUT0..3)
  LDI  R6, 103           ; 'g'
  TXP  R6
  JMP  loop`;

const PIPELINE_CPU = `; CPU — reads the SENSE bus, ships every reading to the MATH
; oracle, prints the square root it gets back.
start:
  LDI  R9, 4000
  LDI  R10, 1
  PINW R10, 0            ; raise the request line to G

  ; --- find the ARYABHATA (the math oracle) ---
  LD   R2, R9, 2
  LDI  R3, 0
  ${HASH_ARYABHATA}
scan:
  ST   R9, 3, R3
  LD   R4, R9, 5
  CMP  R4, R5
  JZ   found
  INC  R3
  CMP  R2, R3
  JNZ  scan
  HALT 2

found:
wait_reading:
  PINRB R6
  ANDI  R6, R6, 15       ; the SENSE bus
  JNZ   got              ; wait for a non-zero reading
  JMP   wait_reading
got:
  ST   R9, 6, R6         ; ICTX — here is a number, professor
wait_answer:
  LD   R8, R9, 8
  ANDI R8, R8, 1
  JNZ  wait_answer
  LD   R1, R9, 7         ; ICRX — isqrt(reading)
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  HALT 0
${PRINT_DEC}`;

const PIPELINE_M = `; M — the ARYABHATA: answer the sender, toggle the lamp.
start:
  LDI  R9, 4000
  LDI  R10, 0
loop:
  LD   R7, R9, 8
  ANDI R7, R7, 1
  JNZ  loop
  LD   R1, R9, 7
  LD   R2, R9, 9
  ST   R9, 3, R2
  XINS SQRT, R3, R1, R0
  ST   R9, 6, R3
  XORI R10, R10, 1
  PINW R10, 0            ; the lamp toggles on every answer
  LDI  R7, 109           ; 'm'
  TXP  R7
  JMP  loop`;

export const BOARD_PIPELINE1 = `/*
 * PIPELINE-1 — sense, compute, answer — across three chips.
 * The GAGAN senses (XINS PKTIN) and publishes on the SENSE[4] bus;
 * BOTH the CPU and the ARYABHATA listen (bus fan-out). The CPU
 * ships the reading to the MATH oracle over the GICP mailbox and
 * prints the square root it gets back. Mixed transports, one board.
 */
board PIPELINE-1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Sense over the SENSE bus, compute on the math oracle, answer over the mailbox — three chips, one pipeline."

    socket G {
        chip GAGAN-C1
        rate 24
        program {
${PIPELINE_G}
        }
    }
    socket CPU {
        chip PRAGATI-G1
        rate 32
        program {
${PIPELINE_CPU}
        }
    }
    socket M {
        chip ARYABHATA-G1
        rate 32
        program {
${PIPELINE_M}
        }
    }

    wire { CPU.OUT0 -> G.IN4 }        ; the request line

    bus SENSE[4] {
        drive  G.OUT[0..3]            ; the reading, little-endian
        listen CPU.IN[0..3]
        listen M.IN[0..3]
    }

    mailbox { base 4000  sockets G, CPU, M }
}`;

/* ========================================================================== *
 *  The registry
 * ========================================================================== */

export const BOARD_TEMPLATES: BoardTemplate[] = [
  {
    id: "ring3",
    name: "RING-3",
    title: "01 · The Signal Ring",
    blurb: "Three chips wired in a ring. A pulse circles the board forever — one hop per tick. Pure wires, no protocol.",
    tryIt:
      "Run it and watch the pulse travel A → B → C → A on the diagram; check the NETS table — B.OUT0 is always A.OUT0 one tick ago.",
    source: BOARD_RING3,
  },
  {
    id: "discovery1",
    name: "DISCOVERY-1",
    title: "02 · Chips Find Each Other",
    blurb: "The CPU scans the backplane for a GAGAN and an ARYABHATA by NAME HASH, asks both a question over the GICP mailbox, and prints the answers.",
    tryIt:
      "Run ~40 ticks and read the console (two numbers: the GAGAN's sensor word and sqrt(144)=12). Swap the IO and MATH sockets in the source — discovery still finds them.",
    source: BOARD_DISCOVERY1,
  },
  {
    id: "pipeline1",
    name: "PIPELINE-1",
    title: "03 · Sense → Compute → Answer",
    blurb: "A world-driven pipeline: the GAGAN samples its sensor pins (IN0..3) through its own PKTIN instruction and publishes the nibble on the SENSE[4] bus; the CPU ships it to the math oracle over the mailbox and prints the square root.",
    tryIt:
      "The pipeline waits for the world — toggle G's IN0..3 edge pins (feed the sensor!), then run ~30 ticks: the console prints isqrt(reading) and M's lamp toggles.",
    source: BOARD_PIPELINE1,
  },
];

/** The blank board a new composer session starts from. */
export const BOARD_TEMPLATE_BLANK = `/*
 * MYBOARD-1 — your first GSIC board, in GNet.
 * Mount chips in sockets, wire their pins, open the GICP mailbox.
 * Press COMPILE BOARD, then TICK / RUN.
 */
board MYBOARD-1 {
    version "0.1.0"
    vendor  "you"
    desc    "My first virtual backplane."

    socket A {
        chip PRAGATI-G1
        rate 8
        program {
loop:
            PINR R1, 0
            PINW R1, 1
            JMP  loop
        }
    }

    socket B {
        chip PRAGATI-G1
        rate 8
        program {
loop:
            PINR R1, 0
            PINW R1, 1
            JMP  loop
        }
    }

    wire { A.OUT1 -> B.IN0 }
    wire { B.OUT1 -> A.IN0 }
}`;
