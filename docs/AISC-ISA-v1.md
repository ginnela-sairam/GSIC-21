# AISC-1 v1.0 "PRAGATI" — Instruction Set Architecture Specification

**Project:** GSIC-21 — Global System of Integrated Circuits, 21st Century
**Status:** Frozen base (Iteration 1 · GENESIS)
**Authors:** Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
**License:** Apache-2.0

> **Canonical implementation:** `src/lib/gsic/isa-spec.ts` is the single source of
> truth. The assembler, simulator, disassembler and in-app documentation all derive
> from it. If this document and the code disagree, the code wins — and a PR must fix
> one of them.

---

## 1. Philosophy: Beyond CISC and RISC

CISC (1970s) gave the world rich instructions at the cost of complex decode. RISC
(1980s) gave the world discipline at the cost of expressiveness. Both share one
assumption: **the instruction set is fixed by its vendor.**

AISC — **Adaptive Instruction Set Computing** — removes that assumption:

- A **compact, frozen, deterministic base ISA** (this document) that anyone may
  implement, forever, royalty-free.
- An **architectural extension opcode, `XINS`**, that dispatches to instructions
  defined by the *chip itself* — declared in the chip's definition with their own
  latency and energy cost.
- The base ISA never forks. The chips never stop evolving.

## 2. Machine Model

| Property | Value |
|---|---|
| Data word | 32-bit, two's complement |
| Memory | 16,384 words (64 KiB), unified von Neumann, word-addressed 0..16383 |
| Registers | 16 general purpose, R0..R15 |
| Conventions | R13 = frame base (convention), R14 = LR (link), R15 = SP (stack, grows down from 16383) |
| Input pins | 32 virtual pins IN0..IN31 (bit i of PINSI) |
| Output pins | 32 virtual pins OUT0..OUT31 (bit i of PINSO) |
| Serial | Byte streams: TX (chip → world), RX (world → chip), FIFO 1024 each |
| Time | `CYCLE` — deterministic retired-cycle counter |
| Energy | `EREG` — nano-joule accumulator (1 nJ per ordinary cycle; 0.1 nJ per SLEEP cycle) |

**Special registers** (readable via instructions, not part of R0..R15): PC, FLAGS
(Z, N, C, V), CYCLE, EREG, PINSI, PINSO.

## 3. Instruction Encoding

All instructions are one 32-bit word. Fields by format:

```
R : [ opcode:8 ][ rd:4 ][ rs:4 ][ rt:4 ][ 0:12 ]
I : [ opcode:8 ][ rd:4 ][ rs:4 ][ imm:16 ]        (imm sign-extended for arithmetic)
B : [ opcode:8 ][ target:16 ]                     (word address 0..16383)
X : [ opcode:8 ][ xcode:4 ][ rd:4 ][ rs:4 ][ rt:4 ][ 0:4 ]
S : [ opcode:8 ]
```

Notes:
- `ST` uses the I-format with the **source register in the rd field**:
  `ST [rs, imm], rt` encodes rd=rt, rs=base, imm=offset.
- `PINR` (I): rd field = destination; imm = pin index.
- `PINW` (I): rs field = source; imm = pin index.
- `CMPI` (I): rs field = operand; imm = comparand.
- `HALT` / `SLEEP` (I): imm only (exit code / sleep cycles).

## 4. Flags

ADD/SUB/ADDI/SUBI/INC/DEC/CMP/CMPI set **Z, N, C, V** (C = unsigned carry-out;
on subtraction C = borrow, x86-style). Logic and shift ops set **Z, N** and clear
C, V (shifts set C from the last bit shifted out). MUL/DIV/MOD set Z, N, clear C, V.
`RXP` sets Z=1 when the RX stream is empty.

Signed branches assume a preceding CMP-family instruction:
`JGT` = !N && !Z, `JLT` = N, `JGE` = !N, `JLE` = N || Z.

## 5. Instruction Table

### 5.1 Data Movement
| Mnemonic | Encoding | Cycles | nJ | Semantics |
|---|---|---|---|---|
| LDI rd, imm | I | 1 | 1 | rd ← sign-extended imm16 |
| LDIH rd, imm | I | 1 | 1 | rd ← (imm16 << 16) \| (rd & 0xFFFF) |
| MOV rd, rs | R | 1 | 1 | rd ← rs |
| LD rd, [rs, imm] | I | 2 | 2 | rd ← MEM[rs+imm] |
| ST [rs, imm], rt | I | 2 | 2 | MEM[rs+imm] ← rt |
| PSH rs | R | 2 | 2 | SP←SP−1; MEM[SP] ← rs |
| POP rd | R | 2 | 2 | rd ← MEM[SP]; SP←SP+1 |

### 5.2 Arithmetic
| Mnemonic | Encoding | Cycles | nJ | Semantics |
|---|---|---|---|---|
| ADD rd, rs, rt | R | 1 | 1 | rd ← rs + rt (ZNCV) |
| ADDI rd, rs, imm | I | 1 | 1 | rd ← rs + imm (ZNCV) |
| SUB rd, rs, rt | R | 1 | 1 | rd ← rs − rt (ZNCV) |
| SUBI rd, rs, imm | I | 1 | 1 | rd ← rs − imm (ZNCV) |
| MUL rd, rs, rt | R | 3 | 5 | rd ← low 32 bits of rs × rt (ZN) |
| DIV rd, rs, rt | R | 8 | 12 | rd ← rs ÷ rt (ZN); FAULT if rt=0 |
| MOD rd, rs, rt | R | 8 | 12 | rd ← rs mod rt (ZN); FAULT if rt=0 |
| INC rd | R | 1 | 1 | rd ← rd + 1 (ZNCV) |
| DEC rd | R | 1 | 1 | rd ← rd − 1 (ZNCV) |
| NEG rd, rs | R | 1 | 1 | rd ← −rs |
| ABS rd, rs | R | 1 | 1 | rd ← \|rs\| |

### 5.3 Logic & Shift
AND, ANDI, OR, ORI, XOR, XORI (R/I, 1 cyc): bitwise ops, set ZN.
NOT rd, rs (R, 1 cyc). SHL/SHLI, SHR/SHRI, SAR/SARI (R/I, 1 cyc, amount &31).
ROL/ROR rd, rs, rt (R, 1 cyc).

### 5.4 Compare & Branch
CMP rs, rt (R) / CMPI rs, imm (I): set ZNCV from rs − op2.
TST rs, rt (R): set Z from rs AND rt.
JMP, JZ, JNZ, JGT, JLT, JGE, JLE, JCN, JNC (B, 1 cyc): PC ← target on condition.

### 5.5 Control Flow
CALL target (B, 2 cyc): R14 ← PC; PC ← target. RET (S, 2 cyc): PC ← R14.
NOP (S, 1 cyc).

### 5.6 System
HALT imm (I, 1 cyc): stop; exit packet carries imm as exit code.
BRK (S, 1 cyc): stop; signal breakpoint.
SLEEP imm (I): idle imm cycles at 0.1 nJ/cycle; CYCLE advances by imm.

### 5.7 Virtual Pin I/O — the physical-world window
| Mnemonic | Encoding | Semantics |
|---|---|---|
| PINR rd, pin | I | rd ← IN[pin] (0 or 1) |
| PINW rs, pin | I | OUT[pin] ← rs bit 0 |
| PINRB rd | R | rd ← full 32-bit input bank |
| PINWB rs | R | full output bank ← rs |

### 5.8 Serial I/O
TXP rs (R): enqueue rs low byte to TX stream.
RXP rd (R): dequeue one RX byte → rd; Z=1 if stream empty (non-blocking).

### 5.9 Architecture Introspection — accountability by design
RDCY rd (R): rd ← CYCLE. RDER rd (R): rd ← EREG (nJ).

### 5.10 AISC Extension — the living instruction set
`XINS xcode, rd, rs, rt` (X): dispatch to the chip's extension table entry `xcode`.
The extension declares its own cycles and energy — the core charges them faithfully.
A chip that binds no extension faults on XINS ("unbound extension") — silence is
never mistaken for execution.

## 6. Faults

The core faults (state=FAULT, PC points at the offender, message explains):
illegal opcode, memory address out of 0..16383, division/modulo by zero,
stack overflow/underflow, unbound XINS extension.

## 7. Reference Chip: PRAGATI-G1

| XINS | Name | Cycles | nJ | Semantics |
|---|---|---|---|---|
| X0 | CRC8 | 1 | 2 | rd ← crc8_update(rs, rt & 0xFF) — reflected CRC-8 |
| X1 | SENS | 2 | 3 | rd ← deterministic synthetic sensor sample in 0..rt−1 (rt=0 → 0..1023) |
| X2 | PACK | 1 | 1 | rd ← (rs << 16) \| (rt & 0xFFFF) |

*Iteration 2 note: every chip now binds its own extension pack, defined in GSL
([docs/GSL-LANGUAGE.md](GSL-LANGUAGE.md)). The XINS opcode slots X0..X15 are
the chip's to fill; the assembler accepts names (`XINS MULH, …`) when the chip
is in the socket. The table above is what PRAGATI-G1 binds — frozen forever;
your chip can bind anything.*

## 8. Determinism Contract

For a fixed program image and a fixed sequence of world inputs (pins + RX bytes),
a conforming core produces **identical** CYCLE, EREG, memory, pins and TX output on
every run, on every conforming implementation, forever. This contract is verified by
`scripts/test-gsic.ts` and is the foundation for Iteration 9 (GTest formal
verification) and Iteration 10 (GPower energy optimization).

---

*Frozen with respect, grown with love — the GSIC-21 founders.*
