/**
 * ============================================================================
 *  GSIC-21 · Academy Curriculum Data (Iteration 18 "ACADEMY")
 * ============================================================================
 *  Three course packs, eighteen lessons, eighteen graded labs — every one
 *  running on the real deterministic Machine, in the browser, free forever.
 *
 *  House rules (proven by scripts/test-academy.ts):
 *    · every lab's reference solution passes ALL of its own criteria
 *    · no lab's starter passes all criteria (every lab asks for real work)
 *    · readings teach the concept; the lab makes the student prove it
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 + CC BY-SA 4.0 (course text)
 * ============================================================================
 */

import type { Course } from "./academy";

/* ============================== COURSE 1 ================================= */

const SILICON_101: Course = {
  id: "silicon-101",
  code: "SILICON-101",
  title: "Your First Cloud Chip",
  level: "Beginner · no prerequisites",
  blurb:
    "Computer architecture with a real die in your browser: registers, memory, branches, pins and a serial port — every concept felt by running real instructions on the deterministic AISC-1 core.",
  lessons: [
    {
      id: "s101-l1",
      title: "The Machine Awakens",
      language: "GASM",
      reading: [
        "Every GSIC chip is built around the AISC-1 core: sixteen 32-bit registers (R0..R15), one program counter, four flags (Z, N, C, V), a cycle counter and an energy register. Nothing is hidden — the machine you are about to program is the same machine the Foundry IDE, the cloud protocol and the silicon firewall all run.",
        "GASM is the assembly language of that core. Each instruction is honest about its price: LDI costs 1 cycle and 1 nanojoule, a multiply costs 3 cycles and 5 nJ, a divide costs 8 and 12. When your program runs, the machine counts every cycle and every nanojoule for you — deterministically, forever.",
        "A program ends with HALT, which carries a small number called the exit code — the program's last word to the world. Exit code 0 traditionally means 'all good'; anything else is a message. The grader reads it like a grade.",
      ],
      lab: {
        id: "s101-l1-lab",
        title: "Speak your first exit code",
        brief: "The starter program halts with exit code 41. Change exactly one thing so the chip halts with exit code 42 — the answer to everything.",
        hint: "HALT takes its exit code as an immediate written right in the instruction: HALT 42.",
        kind: "gasm",
        starter: `.org 0
    LDI R3, 1        ; put 1 in register 3 — one instruction, 1 cycle, 1 nJ
    HALT 41          ; stop the core, exit code 41
`,
        solution: `.org 0
    LDI R3, 1
    HALT 42
`,
        criteria: [{ kind: "exit", value: 42 }],
      },
    },
    {
      id: "s101-l2",
      title: "Loops and the Sum of Numbers",
      language: "GASM · loops & flags",
      reading: [
        "The core has no 'for' statement — it has compare-and-branch. CMP R3, R4 subtracts R4 from R3 and sets the flags without saving the result; JLT then jumps if the result was negative. A loop is just a label, a body, a compare and a branch back.",
        "DEC R4 decrements R4 and sets Z when it reaches zero — so 'DEC R4 / JNZ LOOP' is the classic countdown: jump back while the result was Not Zero. Gauss figured out the sum 1..10 as a child; your chip will do it the honest way, one addition per iteration.",
        "ST R0, 100, R3 writes R3 into memory word 100 (base register R0 plus offset 100). Memory is your only long-term storage — registers are temporary, memory is the die.",
      ],
      lab: {
        id: "s101-l2-lab",
        title: "Sum 1..10 into memory",
        brief: "Compute the sum 1 + 2 + ... + 10 and store it at MEM[100], then exit with code 7. The starter only sums 1..2 — make it sum the whole range.",
        hint: "Count a register down from 10 to 0 with DEC + JNZ, adding it into an accumulator each pass.",
        kind: "gasm",
        starter: `.org 0
    LDI R3, 0        ; the running sum
    LDI R4, 2        ; count down from... only 2?
LOOP:
    ADD R3, R3, R4   ; sum += R4
    DEC R4           ; R4 -= 1, sets Z at zero
    JNZ LOOP         ; repeat while not zero
    ST R0, 100, R3   ; MEM[100] = sum
    HALT 7
`,
        solution: `.org 0
    LDI R3, 0
    LDI R4, 10
LOOP:
    ADD R3, R3, R4
    DEC R4
    JNZ LOOP
    ST R0, 100, R3
    HALT 7
`,
        criteria: [
          { kind: "exit", value: 7 },
          { kind: "mem", addr: 100, value: 55 },
        ],
      },
    },
    {
      id: "s101-l3",
      title: "Memory Is a Big Array",
      language: "GASM · addressing",
      reading: [
        "A word of memory is 32 bits; the PRAGATI die carries 16,384 of them. LD and ST address memory as base-register-plus-offset: LD R7, R2, 0 loads the word at R2+0, and ST R3, 199, R6 stores R6 at R3+199. Change the base register and the same instruction addresses a different word — that is how arrays work on real silicon.",
        "MUL multiplies two registers in 3 cycles. To fill an array you keep a pointer in a register and walk it forward — exactly what C compilers do behind your back.",
      ],
      lab: {
        id: "s101-l3-lab",
        title: "Squares into an array",
        brief: "Store the squares of 1..8 into MEM[200..207] (so MEM[200]=1, MEM[201]=4, …, MEM[207]=64), then exit with code 3. The starter only computes the first square.",
        hint: "Keep i in R3; compute i*i with MUL; store with ST R3, 199, R6 — the base-plus-offset form puts i² exactly at 199+i.",
        kind: "gasm",
        starter: `.org 0
    LDI R3, 1        ; i = 1
    MUL R6, R3, R3   ; R6 = i * i
    ST R3, 199, R6   ; MEM[199 + i] = i squared
    HALT 3           ; ...but only one square was stored
`,
        solution: `.org 0
    LDI R3, 1
LOOP:
    MUL R6, R3, R3
    ST R3, 199, R6
    CMPI R3, 8
    JGE DONE
    INC R3
    JMP LOOP
DONE:
    HALT 3
`,
        criteria: [
          { kind: "exit", value: 3 },
          { kind: "mem", addr: 205, value: 36 },
          { kind: "mem", addr: 207, value: 64 },
        ],
      },
    },
    {
      id: "s101-l4",
      title: "The Machine Decides",
      language: "GASM · compare & branch",
      reading: [
        "Comparison sets four flags at once: Z (equal), N (negative), C (unsigned carry), V (overflow). Signed branches read N and Z: JGT jumps when greater, JLT when less, JGE when greater-or-equal. Choosing the right branch is choosing the right question.",
        "The classic scan: keep the biggest value seen so far in a register, walk the table, and replace it whenever a bigger word appears. Every 'max', 'min', 'find' and 'sort' in computing is this shape wearing different clothes.",
      ],
      lab: {
        id: "s101-l4-lab",
        title: "Find the maximum",
        brief: "The starter builds an 8-word table at MEM[300..307]. Scan it, find the maximum, store it at MEM[100], and exit with code 23 (the maximum itself).",
        hint: "Load table[0] into your max register first, then compare every following word with CMP and take it with JGE/SKIP logic.",
        kind: "gasm",
        starter: `.org 0
    ; build the table at 300: 5, 11, 3, 23, 8, 16, 2, 19
    LDI R1, 5
    ST R0, 300, R1
    LDI R1, 11
    ST R0, 301, R1
    LDI R1, 3
    ST R0, 302, R1
    LDI R1, 23
    ST R0, 303, R1
    LDI R1, 8
    ST R0, 304, R1
    LDI R1, 16
    ST R0, 305, R1
    LDI R1, 2
    ST R0, 306, R1
    LDI R1, 19
    ST R0, 307, R1

    ; TODO: scan MEM[300..307], find the max, store it at MEM[100]
    HALT 23
`,
        solution: `.org 0
    LDI R1, 5
    ST R0, 300, R1
    LDI R1, 11
    ST R0, 301, R1
    LDI R1, 3
    ST R0, 302, R1
    LDI R1, 23
    ST R0, 303, R1
    LDI R1, 8
    ST R0, 304, R1
    LDI R1, 16
    ST R0, 305, R1
    LDI R1, 2
    ST R0, 306, R1
    LDI R1, 19
    ST R0, 307, R1

    LDI R2, 300      ; pointer
    LDI R9, 8        ; words remaining
    LD R8, R2, 0     ; max = table[0]
SCAN:
    INC R2
    DEC R9
    JZ DONE
    LD R7, R2, 0
    CMP R8, R7
    JGE SCAN         ; max still bigger -> next word
    MOV R8, R7       ; new max
    JMP SCAN
DONE:
    ST R0, 100, R8
    HALT 23
`,
        criteria: [
          { kind: "exit", value: 23 },
          { kind: "mem", addr: 100, value: 23 },
        ],
      },
    },
    {
      id: "s101-l5",
      title: "Pins: The Chip Reaches Out",
      language: "GASM · virtual pins",
      reading: [
        "A die talks to the world through pins. The AISC-1 core exposes 64 virtual pins — 32 inputs, 32 outputs. PINW R1, 3 drives output pin 3 with bit 0 of R1; PINWB R1 loads the whole 32-bit output bank at once from R1. Reading works the same way: PINR samples one input pin, PINRB reads the whole input bank.",
        "On the Foundry's pin board you can watch the output bank light up word by word. In the BRIDGE tab those same pins map to real hardware — USB-serial, WebSerial, a Raspberry Pi gateway. The pattern you drive here is the pattern the world would see.",
      ],
      lab: {
        id: "s101-l5-lab",
        title: "Drive the output bank",
        brief: "Load the value 10 (binary 1010) into a register and drive the whole output pin bank with PINWB, then exit with code 5. The starter drives 0b0101 — flip the die's mind to 0b1010.",
        hint: "LDI R3, 10 then PINWB R3.",
        kind: "gasm",
        starter: `.org 0
    LDI R3, 5        ; 0b0101 — the wrong pattern
    PINWB R3         ; output bank <- R3
    HALT 5
`,
        solution: `.org 0
    LDI R3, 10       ; 0b1010
    PINWB R3
    HALT 5
`,
        criteria: [
          { kind: "exit", value: 5 },
          { kind: "pinsOut", value: 10 },
        ],
      },
    },
    {
      id: "s101-l6",
      title: "The Chip Speaks",
      language: "GASM · UART",
      reading: [
        "TXP R1 sends the low byte of R1 down the chip's serial stream — one instruction, one byte, 1 cycle. There is no printf, no string type: a message is a sequence of register loads and TXP instructions, and every character is a number you chose.",
        "'G' is 71. 'S' is 83. '!' is 33. The ASCII table is the oldest standard in computing and tonight it is your alphabet. When your bytes appear in the serial console, that is your chip speaking — the same stream the cloud protocol journals and the bridge forwards to real devices.",
      ],
      lab: {
        id: "s101-l6-lab",
        title: "Say GSIC-21!",
        brief: "Send the exact bytes of \"GSIC-21!\" (71, 83, 73, 67, 45, 50, 49, 33) over the serial stream, then exit with code 6. The starter only manages \"GSIC\".",
        hint: "One LDI + one TXP per character. The hyphen is 45, '2' is 50, '1' is 49, '!' is 33.",
        kind: "gasm",
        starter: `.org 0
    LDI R1, 71       ; G
    TXP R1
    LDI R1, 83       ; S
    TXP R1
    LDI R1, 73       ; I
    TXP R1
    LDI R1, 67       ; C
    TXP R1
    HALT 6           ; ...the message is unfinished
`,
        solution: `.org 0
    LDI R1, 71
    TXP R1
    LDI R1, 83
    TXP R1
    LDI R1, 73
    TXP R1
    LDI R1, 67
    TXP R1
    LDI R1, 45       ; -
    TXP R1
    LDI R1, 50       ; 2
    TXP R1
    LDI R1, 49       ; 1
    TXP R1
    LDI R1, 33       ; !
    TXP R1
    HALT 6
`,
        criteria: [
          { kind: "exit", value: 6 },
          { kind: "tx", bytes: [71, 83, 73, 67, 45, 50, 49, 33] },
        ],
      },
    },
  ],
};

/* ============================== COURSE 2 ================================= */

const CHIPMAKER_201: Course = {
  id: "chipmaker-201",
  code: "CHIPMAKER-201",
  title: "Describe Your Own Silicon",
  level: "Intermediate · SILICON-101 or equivalent",
  blurb:
    "Stop programming chips and start building them: GSL describes pin banks, memory and custom instructions; GVox speaks a chip into existence in plain English; the Virtual Fab turns both into self-certifying artifacts you can share like repos.",
  lessons: [
    {
      id: "c201-l1",
      title: "Your First Chip in GSL",
      language: "GSL",
      reading: [
        "GSL — the GSIC Specification Language — describes a chip the way a datasheet would: a name, pin banks, memory, chip registers, and custom instructions. Everything between chip NAME { … } is the die; the compiler turns it into runnable silicon in your browser.",
        "Pin banks group pins by name and direction: 'in buttons[4]' gives you four inputs named buttons; 'out lamps[4]' four outputs. Chip registers (the regs block) are persistent 8/16/32-bit counters and status words that live outside the core — your instruction designs will use them constantly.",
        "The starter below refuses to compile: it is missing its pins block entirely. Give CLASSROOM-1 four input pins called sensors and four output pins called lamps, and make it compile.",
      ],
      lab: {
        id: "c201-l1-lab",
        title: "Compile CLASSROOM-1",
        brief:
          "Fix the GSL so the chip compiles with: 4 input pins named sensors, 4 output pins named lamps, and 512 words of RAM. The grader runs a probe on your chip that drives the output bank with 15 and halts with exit code 1.",
        hint: "The pins block goes inside the chip braces: pins { in sensors[4]  out lamps[4] } — and mem { ram 512 words }.",
        kind: "gsl",
        starter: `chip CLASSROOM-1 {
    version "0.1.0"
    vendor "you"
    desc "my first described die"

    core AISC1

    // TODO: the pins block is missing

    mem { ram 512 words }
}
`,
        solution: `chip CLASSROOM-1 {
    version "0.1.0"
    vendor "you"
    desc "my first described die"

    core AISC1

    pins {
        in  sensors[4]
        out lamps[4]
    }

    mem { ram 512 words }
}
`,
        probe: `.org 0
    LDI R3, 15
    PINWB R3
    HALT 1
`,
        criteria: [
          { kind: "bank", dir: "in", name: "sensors", width: 4 },
          { kind: "bank", dir: "out", name: "lamps", width: 4 },
          { kind: "exit", value: 1 },
          { kind: "pinsOut", value: 15 },
        ],
      },
    },
    {
      id: "c201-l2",
      title: "Teach It a New Instruction",
      language: "GSL · XINS",
      reading: [
        "The AISC-1 ISA is frozen — sixty instructions, forever. Growth happens through XINS: chip-defined extensions declared in GSL with their own operands, latency, energy and body. 'DOUBLE rd, rs cycles 1 energy 1 { rd = rs + rs; }' is a real instruction your chip now owns; programs call it with XINS DOUBLE, Rd, Rs, Rt.",
        "An extension body is written in GSL's expression language: int32 arithmetic, shifts, bitwise ops, if/while, and your chip registers. Only rd is writable — rs and rt are sources. The declared cycles and energy are not decoration: the machine charges exactly those, every call.",
        "The vectors block is the chip's conscience: 'DOUBLE (21, 0) => 42;' is a promise that travels with the chip forever. Anyone who imports your chip re-runs your vectors before trusting it — admission by proof.",
      ],
      lab: {
        id: "c201-l2-lab",
        title: "DOUBLE, proven",
        brief:
          "The starter's xins block is empty. Teach CLASSROOM-2 an instruction DOUBLE (rd <- rs + rs, 1 cycle, 1 nJ) and prove it with the vector (21, 0) => 42. The probe doubles 21 on your fresh chip and stores the result at MEM[100].",
        hint: "xins { DOUBLE rd, rs cycles 1 energy 1 \"rd <- rs * 2\" { rd = rs + rs; } } then vectors { DOUBLE (21, 0) => 42; }.",
        kind: "gsl",
        starter: `chip CLASSROOM-2 {
    version "0.1.0"
    vendor "you"
    desc "learning to teach"

    core AISC1

    pins {
        in  sensors[4]
        out lamps[4]
    }

    mem { ram 512 words }

    xins {
        // TODO: DOUBLE is not taught yet
    }

    // TODO: and no vector proves it
}
`,
        solution: `chip CLASSROOM-2 {
    version "0.1.0"
    vendor "you"
    desc "learning to teach"

    core AISC1

    pins {
        in  sensors[4]
        out lamps[4]
    }

    mem { ram 512 words }

    xins {
        DOUBLE rd, rs cycles 1 energy 1 "rd <- rs * 2" {
            rd = rs + rs;
        }
    }

    vectors {
        DOUBLE (21, 0) => 42;
    }
}
`,
        probe: `.org 0
    LDI R3, 21
    XINS DOUBLE, R3, R3, R0
    ST R0, 100, R3
    HALT 2
`,
        criteria: [
          { kind: "vectorsPass" },
          { kind: "exit", value: 2 },
          { kind: "mem", addr: 100, value: 42 },
        ],
      },
    },
    {
      id: "c201-l3",
      title: "Speak a Chip into Existence",
      language: "GVox",
      reading: [
        "GVox is Language #10 — the spoken chip language. You describe a die in plain English sentences and the compiler scaffolds real GSL from your voice: '4 input pins called sensors' becomes a pins block; 'an instruction called DOUBLE that takes 1 cycle and 1 nanojoule' plus 'it computes { rd = rs + rs; }' becomes an XINS declaration. Say it, and it is silicon.",
        "GVox is deterministic poetry: the same voice always yields the same chip, and the voiceHash proves it — same meaning, same hash, forever. The narrator can also speak a chip back in canonical English, and what you said is provably what you got (the GVox Twin Proof).",
        "Proving works in English too: 'prove DOUBLE with the vector (21, 0) gives 42'.",
      ],
      lab: {
        id: "c201-l3-lab",
        title: "Voice SPOKEN-1",
        brief:
          "Speak a chip called SPOKEN-1 with 4 input pins named sensors, 4 output pins named lamps, 512 words of memory, and an instruction DOUBLE (1 cycle, 1 nanojoule) computing rd <- rs + rs — proven by the vector (21, 0) gives 42. The probe doubles 21 on your fresh chip.",
        hint: "One sentence per line: 'an instruction called DOUBLE that takes 1 cycle and 1 nanojoule' then 'it computes { rd = rs + rs; }' then 'prove DOUBLE with the vector (21, 0) gives 42'.",
        kind: "gvox",
        starter: `# GVox — speak SPOKEN-1 into existence
a chip called SPOKEN-1
describe "my first spoken die"
4 input pins called sensors
4 output pins called lamps
512 words of memory

# TODO: teach DOUBLE (1 cycle, 1 nanojoule, rd <- rs + rs)
# TODO: and prove it doubles 21 into 42
`,
        solution: `# GVox — speak SPOKEN-1 into existence
a chip called SPOKEN-1
describe "my first spoken die"
4 input pins called sensors
4 output pins called lamps
512 words of memory
an instruction called DOUBLE that takes 1 cycle and 1 nanojoule "rd <- rs * 2"
it computes {
    rd = rs + rs;
}
prove DOUBLE with the vector (21, 0) gives 42
`,
        probe: `.org 0
    LDI R3, 21
    XINS DOUBLE, R3, R3, R0
    ST R0, 100, R3
    HALT 2
`,
        criteria: [
          { kind: "bank", dir: "in", name: "sensors", width: 4 },
          { kind: "bank", dir: "out", name: "lamps", width: 4 },
          { kind: "vectorsPass" },
          { kind: "exit", value: 2 },
          { kind: "mem", addr: 100, value: 42 },
        ],
      },
    },
    {
      id: "c201-l4",
      title: "The Self-Certifying Chip",
      language: "GSL · vectors",
      reading: [
        "A GAF-1 artifact is a chip as a file: source, resources, lineage and — the heart — its self-certification vectors. On every import, anywhere, the vectors re-run on a fresh machine. A chip that cannot prove itself does not get in. Tamper with one byte and the hash breaks; tamper with the logic and the vectors fail.",
        "This is why vectors must be TRUE. A vector 'DOUBLE (21, 0) => 43' is not a stricter test — it is a false promise, and the artifact refuses to certify. When a vector fails you have two choices: the instruction is wrong, or the promise is wrong. Reading a die well enough to know which is engineering.",
        "The starter below has a working ADDX instruction and one lying vector. Make the chip honest again.",
      ],
      lab: {
        id: "c201-l4-lab",
        title: "Fix the lying vector",
        brief:
          "TRUTH-1's instruction ADDX is correct (rd <- rs + rt) but its vector lies. Fix the vector so the chip certifies — the probe adds 21+21 on the fresh chip and stores the result at MEM[100].",
        hint: "What is 21 + 21, really? Make the vector say it.",
        kind: "gsl",
        starter: `chip TRUTH-1 {
    version "0.1.0"
    vendor "you"
    desc "one true promise"

    core AISC1

    pins {
        in  sensors[4]
        out lamps[4]
    }

    mem { ram 512 words }

    xins {
        ADDX rd, rs, rt cycles 1 energy 1 "rd <- rs + rt" {
            rd = rs + rt;
        }
    }

    vectors {
        ADDX (21, 21) => 43;      // is it?
    }
}
`,
        solution: `chip TRUTH-1 {
    version "0.1.0"
    vendor "you"
    desc "one true promise"

    core AISC1

    pins {
        in  sensors[4]
        out lamps[4]
    }

    mem { ram 512 words }

    xins {
        ADDX rd, rs, rt cycles 1 energy 1 "rd <- rs + rt" {
            rd = rs + rt;
        }
    }

    vectors {
        ADDX (21, 21) => 42;
    }
}
`,
        probe: `.org 0
    LDI R3, 21
    LDI R4, 21
    XINS ADDX, R3, R3, R4
    ST R0, 100, R3
    HALT 2
`,
        criteria: [
          { kind: "vectorsPass" },
          { kind: "exit", value: 2 },
          { kind: "mem", addr: 100, value: 42 },
        ],
      },
    },
    {
      id: "c201-l5",
      title: "Energy Is Architecture",
      language: "GASM · SLEEP",
      reading: [
        "The energy register EREG counts nanojoules as they burn: every instruction adds its declared price, and RDER reads the ledger. Waiting is the biggest scam in embedded software — a busy-loop of NOPs burns full price for doing nothing.",
        "SLEEP n idles the core for n cycles at 10% energy: 50 idle cycles cost 5 nJ instead of 50. Measured on this very machine: the busy wait below burns 152 nJ; the sleeping one, 6 nJ. Twenty-five times cheaper for the same silence.",
        "GPower (Language #7) builds on exactly this: green classes from nJ-per-cycle, idle-loop detectors, budget contracts. It all starts with refusing to burn cycles you do not need.",
      ],
      lab: {
        id: "c201-l5-lab",
        title: "Wait fifty cycles, honestly",
        brief:
          "Wait 50 cycles and exit with code 9 — but the grader refuses any run over 60 cycles or 8 nanojoules. The starter's busy-loop of NOPs burns 152 nJ. Sleep instead.",
        hint: "One instruction replaces the whole loop: SLEEP 50.",
        kind: "gasm",
        starter: `.org 0
    LDI R4, 50       ; fifty cycles of...
BUSY:
    NOP              ; ...expensive nothing (152 nJ!)
    DEC R4
    JNZ BUSY
    HALT 9
`,
        solution: `.org 0
    SLEEP 50         ; fifty honest cycles at 10% energy
    HALT 9
`,
        criteria: [
          { kind: "exit", value: 9 },
          { kind: "cyclesMax", value: 60 },
          { kind: "energyMax", value: 8 },
        ],
      },
    },
    {
      id: "c201-l6",
      title: "The Honest Counter",
      language: "GVox · chip registers",
      reading: [
        "Chip registers are the die's own bookkeeping: u8/u16/u32 words that persist across instructions and programs, outside the core's sixteen. A chip that counts its own work is an honest chip — 'a register called ops that is 32 bits starting at 0' gives you the ledger.",
        "In GVox the register and the instruction meet naturally: the body 'rd = rd + 1; ops = ops + 1;' bumps both the answer and the accounting. After three calls, ops reads 3 — the chip remembers what was done to it. The probe checks the register through the machine itself.",
      ],
      lab: {
        id: "c201-l6-lab",
        title: "Count what you do",
        brief:
          "Speak HONEST-1: 1 input pin called tick, 2 output pins called stat, 512 words of memory, a 32-bit register ops starting at 0, and an instruction BUMP (1 cycle, 1 nanojoule) that computes rd <- rs + 1 and adds 1 to ops. Prove BUMP (5, 0) gives 6. The probe calls BUMP three times starting from zero.",
        hint: "Body: 'rd = rs + 1; ops = ops + 1;'. After three calls from 0, ops must read 3.",
        kind: "gvox",
        starter: `a chip called HONEST-1
describe "the die that counts its own work"
1 input pin called tick
2 output pins called stat
512 words of memory
a register called ops that is 32 bits starting at 0

# TODO: BUMP — 1 cycle, 1 nanojoule, rd and ops both gain one
# TODO: prove BUMP (5, 0) gives 6
`,
        solution: `a chip called HONEST-1
describe "the die that counts its own work"
1 input pin called tick
2 output pins called stat
512 words of memory
a register called ops that is 32 bits starting at 0
an instruction called BUMP that takes 1 cycle and 1 nanojoule "rd <- rs + 1, ops <- ops + 1"
it computes {
    rd = rs + 1;
    ops = ops + 1;
}
prove BUMP with the vector (5, 0) gives 6
`,
        probe: `.org 0
    LDI R3, 0
    XINS BUMP, R3, R3, R0
    XINS BUMP, R3, R3, R0
    XINS BUMP, R3, R3, R0
    ST R0, 100, R3
    HALT 4
`,
        criteria: [
          { kind: "vectorsPass" },
          { kind: "exit", value: 4 },
          { kind: "mem", addr: 100, value: 3 },
          { kind: "chipReg", name: "ops", value: 3 },
        ],
      },
    },
  ],
};

/* ============================== COURSE 3 ================================= */

const CLOUDSILICON_301: Course = {
  id: "cloudsilicon-301",
  code: "CLOUDSILICON-301",
  title: "Systems, Proofs and the Final Project",
  level: "Advanced · CHIPMAKER-201 or equivalent",
  blurb:
    "The whole stack as one discipline: high-level GScript compiled through GASM, cycle-counted reality, the tensor mind on MANAS-T1, checksums for distributed trust — capped by a final project spoken into existence and proven by machine.",
  lessons: [
    {
      id: "c301-l1",
      title: "GScript: the Python of Silicon",
      language: "GScript",
      reading: [
        "GScript is Language #5: significant whitespace, functions with real stack frames, recursion, bounds-checked arrays. It compiles through GASM — every line of Python-flavored source becomes readable assembly you can inspect, tweak and price. Nothing is interpreted; everything is compiled.",
        "fib() calling itself is the classic proof that the stack is real: frames push and pop, results return in R0, and the recursion that terrifies students is just CALL/PSH/RET doing their job. fib(10) = 55 — your program will say so on the serial stream, and the grader will read every byte.",
        "halt(42) ends the program with your exit code — the same code GASM's HALT carries.",
      ],
      lab: {
        id: "c301-l1-lab",
        title: "Recursive fib(10), on real silicon",
        brief:
          "The starter computes fib(5) — a mere 5. Raise it to fib(10), keep printing exactly 'fib10 <result>', and halt with exit code 42. The grader reads the UART stream byte for byte.",
        hint: "One character changes... and the print string must say fib10. fib(10) = 55.",
        kind: "gscript",
        starter: `def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)

print("fib5", fib(5))
halt(42)
`,
        solution: `def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)

print("fib10", fib(10))
halt(42)
`,
        criteria: [
          { kind: "exit", value: 42 },
          { kind: "tx", bytes: [102, 105, 98, 49, 48, 32, 53, 53, 10] },
        ],
      },
    },
    {
      id: "c301-l2",
      title: "Prove It Before You Ship It",
      language: "GScript · verification",
      reading: [
        "GTest (Language #6) runs properties over random worlds and proves every suite twice — determinism is the contract. GPower prices every line. GSec gates every pin. This course's grader is built on the same idea: your grade is a hash of your work's verdicts, and the same work always earns the same hash.",
        "The sieve of Eratosthenes is verification in miniature: you are not told the primes, you derive them, and the count is checkable by anyone. Under 30 there are exactly ten primes (2, 3, 5, 7, 11, 13, 17, 19, 23, 29).",
        "Note how the array is bounds-checked — sieve[j] with a bad j faults the machine rather than corrupting memory. Real silicon should be so lucky; your cloud silicon is.",
      ],
      lab: {
        id: "c301-l2-lab",
        title: "Primes under thirty",
        brief:
          "The starter sieve stops at 20 and finds 8 primes. Raise the limit to 30 — the print must read 'primes: 10' — and halt with exit code 3.",
        hint: "Two places mention the limit: the variable and the array size. Both must fit 30.",
        kind: "gscript",
        starter: `limit = 20
array sieve[21]
for i in range(2, limit + 1):
    sieve[i] = 1
i = 2
while i * i <= limit:
    if sieve[i]:
        j = i * i
        while j <= limit:
            sieve[j] = 0
            j = j + i
    i = i + 1
count = 0
for i in range(2, limit + 1):
    if sieve[i]:
        count = count + 1
print("primes:", count)
halt(3)
`,
        solution: `limit = 30
array sieve[31]
for i in range(2, limit + 1):
    sieve[i] = 1
i = 2
while i * i <= limit:
    if sieve[i]:
        j = i * i
        while j <= limit:
            sieve[j] = 0
            j = j + i
    i = i + 1
count = 0
for i in range(2, limit + 1):
    if sieve[i]:
        count = count + 1
print("primes:", count)
halt(3)
`,
        criteria: [
          { kind: "exit", value: 3 },
          { kind: "tx", bytes: [112, 114, 105, 109, 101, 115, 58, 32, 49, 48, 10] },
        ],
      },
    },
    {
      id: "c301-l3",
      title: "Ask the Machine: Cycles Are Real",
      language: "GASM · RDCY/RDER",
      reading: [
        "RDCY reads the cycle counter; RDER reads the energy ledger. GQuery (Language #9) turns whole runs into queryable histories — timelines, heatmaps, temporal diffs — but the habit starts here: measure, do not guess.",
        "A loop of ten INC/CMP/JLT triples costs exactly 30 cycles: every instruction is 1 cycle, and the machine counts them all. The starter stores the cycle counter at the start and end of the loop — your lab is to read what the machine already knows: the delta, stored at MEM[102].",
        "Measure twice, optimize once: the same reading over EREG is how green classes are earned in GPower.",
      ],
      lab: {
        id: "c301-l3-lab",
        title: "The thirty-cycle loop",
        brief:
          "The starter stores the cycle at loop start (MEM[100]) and loop end (MEM[101]). Compute the difference into MEM[102] and exit with code 0. The grader checks the delta is exactly the honest cost of the loop.",
        hint: "SUB R7, R6, R3 gives end − start. MEM[100] = 0 and MEM[101] = 35 on this machine — but compute it, do not hardcode.",
        kind: "gasm",
        starter: `.org 0
    RDCY R3          ; cycle at start
    ST R0, 100, R3
    LDI R4, 0
    LDI R5, 10
LOOP:
    INC R4
    CMP R4, R5
    JLT LOOP
    RDCY R6          ; cycle at end
    ST R0, 101, R6
    ; TODO: MEM[102] <- the difference
    HALT 0
`,
        solution: `.org 0
    RDCY R3
    ST R0, 100, R3
    LDI R4, 0
    LDI R5, 10
LOOP:
    INC R4
    CMP R4, R5
    JLT LOOP
    RDCY R6
    ST R0, 101, R6
    SUB R7, R6, R3
    ST R0, 102, R7
    HALT 0
`,
        criteria: [
          { kind: "exit", value: 0 },
          { kind: "mem", addr: 102, value: 35 },
        ],
      },
    },
    {
      id: "c301-l4",
      title: "The Tensor Mind",
      language: "GASM · MANAS-T1",
      reading: [
        "MANAS-T1 is the AI die: QMUL, QMAC, TACT and QRAND — neural inference on pure integers, Q16.16 fixed point, bit-exact with the TypeScript golden model. No floating point anywhere: the weights are integers wearing a binary point, and the arithmetic is exact.",
        "QRAND draws the deterministic uniform on [-0.5, 0.5): the first draw from a fresh boot is always the same word — the die is seeded, not spontaneous. That determinism is what makes THE LEARNING CHIP possible: retraining on-chip reproduces the shipped weights bit-for-bit.",
        "You will draw the first QRAND sample and store the raw Q16.16 word. -31960 is ≈ -0.4877 — and it will be -31960 on every run, on every machine, forever.",
      ],
      lab: {
        id: "c301-l4-lab",
        title: "The first random number",
        brief:
          "On the MANAS-T1 chip, draw one QRAND sample into R3 (the die is deterministic: the first draw is always the same word), store it at MEM[100], and exit with code 1.",
        hint: "The chip runs on the machine you already know: XINS QRAND, R3, R3, R3 — then ST and HALT.",
        kind: "gasm",
        chipId: "manas",
        starter: `.org 0
    ; on MANAS-T1 — the tensor die
    ; TODO: draw one QRAND sample into R3
    ST R0, 100, R3
    HALT 1
`,
        solution: `.org 0
    XINS QRAND, R3, R3, R3
    ST R0, 100, R3
    HALT 1
`,
        criteria: [
          { kind: "exit", value: 1 },
          { kind: "mem", addr: 100, value: -31960 },
        ],
      },
    },
    {
      id: "c301-l5",
      title: "Checksums: Trust on a Wire",
      language: "GASM · XOR folding",
      reading: [
        "When chips talk — GDN-1 nets, GSP-1 sessions, bridge frames — every packet carries a checksum, because the world is noisy and trust must be cheap to verify. The XOR fold is the oldest checksum in computing: fold every word of the message with XOR and one number summarizes the whole.",
        "The fold has beautiful properties: order-independent, one instruction per word (XOR is 1 cycle, 1 nJ), and any single flipped bit anywhere changes the result. GSP-1's worldHash and GDN-1's network hash are SHA-256 versions of the same idea — determinism as a wire format.",
        "Your message is eight words at MEM[300..307]; the fold lands at MEM[120]. Compute it honestly: one XOR per word.",
      ],
      lab: {
        id: "c301-l5-lab",
        title: "Fold the message",
        brief:
          "Build the message 0x11, 0x22, 0x33, 0x44, 0x55, 0x66, 0x77, 0x88 at MEM[300..307], XOR-fold all eight words into MEM[120], and exit with the fold as your exit code (the answer is 136 = 0x88 — but fold it, do not guess it).",
        hint: "LD the word, XOR into the accumulator, walk the pointer. The exit code equals the fold.",
        kind: "gasm",
        starter: `.org 0
    ; build the message at 300
    LDI R1, 17
    ST R0, 300, R1
    LDI R1, 34
    ST R0, 301, R1
    LDI R1, 51
    ST R0, 302, R1
    LDI R1, 68
    ST R0, 303, R1
    LDI R1, 85
    ST R0, 304, R1
    LDI R1, 102
    ST R0, 305, R1
    LDI R1, 119
    ST R0, 306, R1
    LDI R1, 136
    ST R0, 307, R1

    ; TODO: XOR-fold MEM[300..307] into MEM[120] and exit with the fold
    HALT 136
`,
        solution: `.org 0
    LDI R1, 17
    ST R0, 300, R1
    LDI R1, 34
    ST R0, 301, R1
    LDI R1, 51
    ST R0, 302, R1
    LDI R1, 68
    ST R0, 303, R1
    LDI R1, 85
    ST R0, 304, R1
    LDI R1, 102
    ST R0, 305, R1
    LDI R1, 119
    ST R0, 306, R1
    LDI R1, 136
    ST R0, 307, R1

    LDI R2, 300      ; pointer
    LDI R9, 8        ; words left
    LDI R8, 0        ; the fold
FOLD:
    LD R7, R2, 0
    XOR R8, R8, R7
    INC R2
    DEC R9
    JNZ FOLD
    ST R0, 120, R8
    HALT 136
`,
        criteria: [
          { kind: "exit", value: 136 },
          { kind: "mem", addr: 120, value: 136 },
        ],
      },
    },
    {
      id: "c301-l6",
      title: "The Final Project: GRADUATE-1",
      language: "GVox · everything",
      reading: [
        "One voice, one die, everything you learned: pins for the world, memory for the data, a register for the accounting, an instruction with real semantics — and vectors that make the whole thing prove itself. CLAMP is saturating arithmetic, the workhorse of signal processing and neural engines alike: clamp rs into [0, rt].",
        "The probe clamps 15 against a ceiling of 10 (result 10) and -3 against 10 (result 0), stores both, and checks the ops register. The grader verifies your vectors pass, your chip runs, your memory is right and your counter is honest — four criteria, one transcript entry.",
        "When it passes, you have spoken a complete, certified, energy-accounted, self-proving die into existence from plain English. That is the whole stack — and it is yours, free, forever.",
      ],
      lab: {
        id: "c301-l6-lab",
        title: "Speak GRADUATE-1",
        brief:
          "Voice GRADUATE-1: 4 input pins named sensors, 4 output pins named leds, 1024 words of memory, a 32-bit register ops starting at 0, and an instruction CLAMP (2 cycles, 2 nanojoules) computing rd <- rs clamped into [0, rt], incrementing ops. Prove CLAMP (15, 10) gives 10 and CLAMP (-3, 10) gives 0.",
        hint: "House style — compute in a local, write rd once: 'let v = rs; if (v < 0) { v = 0; } if (v > rt) { v = rt; } rd = v; ops = ops + 1;'",
        kind: "gvox",
        starter: `a chip called GRADUATE-1
describe "the final project — spoken, proven, graduated"
4 input pins called sensors
4 output pins called leds
1024 words of memory
a register called ops that is 32 bits starting at 0

# TODO: CLAMP — 2 cycles, 2 nanojoules, rd <- rs clamped into [0, rt], ops + 1
# TODO: prove CLAMP (15, 10) gives 10
# TODO: prove CLAMP (-3, 10) gives 0
`,
        solution: `a chip called GRADUATE-1
describe "the final project — spoken, proven, graduated"
4 input pins called sensors
4 output pins called leds
1024 words of memory
a register called ops that is 32 bits starting at 0
an instruction called CLAMP that takes 2 cycles and 2 nanojoules "rd <- rs clamped into [0, rt]"
it computes {
    let v = rs;
    if (v < 0) { v = 0; }
    if (v > rt) { v = rt; }
    rd = v;
    ops = ops + 1;
}
prove CLAMP with the vector (15, 10) gives 10
prove CLAMP with the vector (-3, 10) gives 0
`,
        probe: `.org 0
    LDI R3, 15
    LDI R4, 10
    XINS CLAMP, R3, R3, R4
    ST R0, 100, R3
    LDI R3, -3
    XINS CLAMP, R3, R3, R4
    ST R0, 101, R3
    HALT 6
`,
        criteria: [
          { kind: "bank", dir: "in", name: "sensors", width: 4 },
          { kind: "bank", dir: "out", name: "leds", width: 4 },
          { kind: "vectorsPass" },
          { kind: "exit", value: 6 },
          { kind: "mem", addr: 100, value: 10 },
          { kind: "mem", addr: 101, value: 0 },
          { kind: "chipReg", name: "ops", value: 2 },
        ],
      },
    },
  ],
};

export const COURSES: Course[] = [SILICON_101, CHIPMAKER_201, CLOUDSILICON_301];
