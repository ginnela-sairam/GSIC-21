# GSL 1.0 — The GSIC Specification Language

**Language #2 of the 11-language GSIC-21 family** · Shipped in Iteration 2 "LANGUAGE"

Authors: **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** & **gsic.tsc**
License: Apache-2.0 — free forever, for all humanity

---

## 1. Why GSL Exists

Verilog and VHDL were designed to describe chips that get *etched* — frozen
into silicon at a foundry, forever. GSIC-21 chips are different: they are
**cloud artifacts** — described in text, compiled in a browser, executed as
deterministic virtual dies, and grown by their communities through the AISC
extension mechanism (Iteration 1).

GSL is the language for that world:

- **Readable** — a student should parse a GSL file top-to-bottom in one sitting.
- **Deterministic** — same source, same chip, same behavior, every time, forever.
- **Safe** — a semantic gatekeeper validates everything before the chip exists,
  and a runtime execution budget guarantees every extension terminates.
- **Complete for Iteration 2** — pins, memory, chip registers, custom
  instructions: everything needed to define a chip's shape and its living
  instruction set.

```
chip ARYABHATA-G1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Mathematics accelerator"

    core AISC1                     // every GSIC chip stands on the frozen base

    pins {
        in  operands[4]            // IN0..IN3
        out flags[4]               // OUT0..OUT3
    }

    mem { ram 8192 words }

    regs {
        ops : u32 = 0;             // chip-defined architectural register
    }

    xins {
        MULH rd, rs, rt cycles 4 energy 4
            "High 32 bits of the 64-bit product rs x rt."
        {
            let a0 = rs & 0xFFFF;
            let a1 = (rs >>> 16) & 0xFFFF;
            let b0 = rt & 0xFFFF;
            let b1 = (rt >>> 16) & 0xFFFF;
            let p00 = a0 * b0;
            let p01 = a0 * b1;
            let p10 = a1 * b0;
            let p11 = a1 * b1;
            let mid = (p00 >>> 16) + (p01 & 0xFFFF) + (p10 & 0xFFFF);
            rd = p11 + (mid >>> 16) + (p01 >>> 16) + (p10 >>> 16);
            ops = ops + 1;
        }
    }
}
```

That is a complete chip. Compile it in the Foundry's **GSL tab**, and it drops
into the socket, ready to run GASM programs with `XINS MULH, …`.

---

## 2. Grammar (EBNF)

```ebnf
source   = chipdecl ;
chipdecl = "chip" DASHEDNAME "{" { item } "}" ;

item     = "version" STRING | "vendor" STRING | "desc" STRING
         | "core" IDENT
         | pinsblock | memblock | regsblock | xinsblock | vectorsblock ;

pinsblock = "pins" "{" { ("in"|"out") IDENT "[" expr "]" } "}" ;
memblock  = "mem" "{" [ "ram" expr "words" ] "}" ;
regsblock = "regs" "{" { IDENT ":" ("u8"|"u16"|"u32") "=" expr ";" } "}" ;

xinsblock = "xins" "{" { xinsdecl } "}" ;
xinsdecl  = IDENT [ identlist ] "cycles" expr "energy" expr
            [ STRING ] "{" { stmt } "}" ;
identlist = IDENT { "," IDENT } ;

(* Iteration 3 "FABRIC" — self-certification vectors *)
vectorsblock = "vectors" "{" { vecdecl } "}" ;
vecdecl      = IDENT "(" expr "," expr ")" "=>" ( expr | "FAULT" ) ";" ;

stmt     = lvalue "=" expr ";"
         | "let" IDENT "=" expr ";"
         | "if" "(" expr ")" block [ "else" ( ifstmt | block ) ]
         | "while" "(" expr ")" block
         | "repeat" "(" expr ")" block
         | "emit" "(" expr ")" ";"
         | "fault" "(" STRING ")" ";" ;

block    = "{" { stmt } "}" ;
lvalue   = IDENT | "mem" "[" expr "]" | "pin_out" "[" expr "]" ;

expr     = ternary ;
ternary  = or [ "?" expr ":" expr ] ;          (* right associative *)
```

Binary operator precedence, **loosest to tightest** (C-style):

```
||   &&   |   ^   &   == !=   < <= > >=   << >> >>>   + -   * / %   unary(- ~ !)   slice
```

Postfix **bit slice**: `x[hi:lo]` with constant bounds `0..31`, `hi >= lo` —
e.g. `frame[31:28]`, `status[7:0]`.

Built-in pure functions: `abs(x)`, `min(a,b)`, `max(a,b)`,
`sext(x, bits 1..31)`, `zext(x, bits 1..32)`.

Comments: `// line` and `/* block */`. Numbers: decimal, `0x` hex, `0b` binary,
32-bit two's complement (`0xFFFFFFFF` is `-1`).

---

## 3. Semantic Model — the Contract

### 3.1 All arithmetic is int32

Every value is a signed 32-bit two's-complement integer — **identical to the
AISC-1 base core**. There is one truth:

| Operation | Meaning |
|---|---|
| `+ -` | add/subtract, wrap mod 2³² |
| `*` | multiply, low 32 bits (`imul`) |
| `/` `%` | truncated division/remainder; **zero divisor = FAULT** |
| `& \| ^ ~` | bitwise |
| `<< >>` | shift left / arithmetic right (count masked to 0..31) |
| `>>>` | **logical** right shift (unsigned fill) |
| comparisons | signed, result `0` or `1` |
| `&& \|\|` | short-circuit, result `0` or `1` |

### 3.2 Names inside an extension body

| Name | Kind |Writable| Meaning |
|---|---|---|---|
| `rd` | operand | **yes** | destination register — the extension's result channel |
| `rs`, `rt` | operands | no | source operands |
| *chip register names* | state | yes | from the `regs` block; writes masked to `u8/u16/u32` |
| `let` locals | local | yes | function-scoped; re-declaring in a loop re-assigns |
| `mem[e]` | memory | yes | unified memory, bounds-checked (FAULT on violation) |
| `pin_in[e]` | pin | no | read one input pin (0/1) |
| `pin_out[e]` | write | yes | drive one output pin (bit 0) |
| `cycle`, `ereg` | counter | no | machine counters, captured at dispatch |

### 3.3 Statements

- `let x = e;` — introduce a local (names are checked at compile time).
- `target = e;` — assign to `rd`, a chip register, a local, `mem[e]` or `pin_out[e]`.
- `if (c) { … } else { … }` — usual.
- `while (c) { … }` — bounded by the execution budget.
- `repeat (n) { … }` — counted loop; negative counts are treated as zero.
- `emit(e);` — append `e & 0xFF` to the UART TX stream (FIFO-capped).
- `fault("message");` — raise a machine FAULT carrying the message.

### 3.4 The Execution Budget — determinism's bodyguard

Every single XINS execution runs under a fixed budget of **20,000 steps**
(statements executed + loop tests evaluated). Exceeding it raises:

> `GSL extension exceeded its execution budget (20000 steps) — possible
> infinite loop. Determinism is protected; the chip stopped.`

Consequences: a GSL extension can **never** hang the machine, and because the
budget is fixed, even budget-exhaustion is bit-reproducible. Same source, same
inputs, same fault, same cycle count — forever.

### 3.5 Cycles & energy are declared, then charged

Each extension declares `cycles` (1..256) and `energy` (0..65535 nJ) in its
header. The core charges exactly those values per execution — CYCLE and EREG
stay honest, deterministic, architectural. Chip registers reset to their
declared initial values on every `load` (every run).

### 3.6 Chip registers are extension state — expose them deliberately

GSL chip registers are the Iteration-2 analogue of CSRs: state that belongs to
the extension pack. GASM cannot read them directly (the base ISA is frozen);
instead, an extension *returns* what matters through `rd` — like GAGAN-C1's
`SYNC` returns the phase delta. The Foundry shows all chip registers live in
the REGISTER FILE panel, and the verification suite can assert them.

---

## 4. Resource Limits (the Iteration-2 rulebook)

| Rule | Limit |
|---|---|
| Chip name | `^[A-Z][A-Z0-9-]{1,23}$` (e.g. `ARYABHATA-G1`) |
| Pin banks | ≤ 32 pins per direction, any number of named banks |
| Omitted `pins` block | inherits the friendly legacy geometry 32 in / 32 out |
| Memory | 256..16384 words (default 16384 = 64 KiB) |
| Chip registers | ≤ 32, widths u8 / u16 / u32, init must fit width |
| Extensions | ≤ 16 per chip (the XINS opcode slots X0..X15) |
| Extension name | `^[A-Z][A-Z0-9_]{0,15}$`, unique |
| Operand roles | subset of `rd, rs, rt`, no duplicates |
| cycles / energy | 1..256 / 0..65535 (constant expressions) |
| Execution budget | 20,000 steps per XINS execution |
| Nesting depth | 100 (expressions + statements) |

The semantic checker enforces all of this **before** the chip exists, with
line-and-column diagnostics. This is Iteration 2's DRC-lite; Iteration 3
(FABRIC) grows it into the signed cloud-GDS artifact pipeline.

---

## 5. Symbolic Assembly — the assembler knows the chip

With a GSL chip in the socket, GASM accepts extension **names**:

```asm
XINS MULH, R1, R2, R3      ; symbolic — resolved to slot 0 on ARYABHATA-G1
XINS 0, R1, R2, R3         ; numeric — always works, chip-independent
```

Asking a chip for an extension it does not bind is a precise compile-time
error, not a mystery fault:

```
line 18: Unknown extension 'MULH'. This chip binds: CRC8, SENS, PACK.
```

The disassembler shows names too: `XINS MULH, R1, R2, R3`.

---

## 6. The Built-in Chip Gallery

| Chip | Slots | Story |
|---|---|---|
| **PRAGATI-G1** | X0 CRC8 · X1 SENS · X2 PACK | The frozen Iteration-1 reference (TypeScript definition). |
| **PRAGATI-GSL** | X0 CRC8 · X1 SENS · X2 PACK | The reference chip re-expressed **in GSL** — proven bit-exact against the original (same TX, registers, memory, CYCLE, EREG). |
| **ARYABHATA-G1** | X0 MULH · X1 SQRT · X2 POPC · X3 CLZ · X4 BSWAP | Mathematics accelerator. Named for Āryabhaṭa (476–550 CE). `SQRT` runs Newton's method *inside* an instruction and faults on negative input. |
| **GAGAN-C1** | X0 SYNC · X1 PKTIN · X2 ACTOUT · X3 TELEM | Cloud-mapped I/O training chip — the founder's GISC-21 CMIO concepts (`CLD.SYNC`, `CLD.PKT.LD`, `CLD.ACT.ST`, `CLD.TELEM.SNAP` from the original architecture notes) as deterministic silicon today; real network transport arrives with GSP-1 (Iteration 4) and BRIDGE (Iteration 5). |

*Every chip except the frozen PRAGATI-G1 is written in the same GSL every
user gets in the editor. We eat our own silicon.*

---

## 7. GAGAN-C1 — the CMIO mapping (vision → silicon)

The founder's original GISC-21 architecture notes described Cloud-Mapped I/O
instructions for bridging cloud silicon to physical edge devices. Iteration 2
models them deterministically inside the current virtual world:

| Vision (notes) | GAGAN-C1 (today) | Future |
|---|---|---|
| `CLD.SYNC` — synchronize cloud cycle counter with edge timestamp | `SYNC rd` — aligns `cloud_time` with CYCLE, returns phase delta | Real edge clock sync over GSP-1 |
| `CLD.PKT.LD` — burst-load sensor packets into registers | `PKTIN rd, rs` — framed packet: mark byte + live IN0..IN3 + deterministic telemetry nibble | Live UDP/QUIC packet rings |
| `CLD.ACT.ST` — dispatch actuator vector with deadline | `ACTOUT rs, rt` — drives 6 actuator pins from pattern `rt`, records deadline `cycle + rs` | Edge pods with sub-microsecond pin timing |
| `CLD.TELEM.SNAP` — activity snapshot to the silicon twin | `TELEM rd` — packs output pins + cycle counter into one word | Feeding the Iteration-13/14 GDSII twin |

Run the **09 · Cloud I/O (GAGAN)** program in the Foundry and toggle the
`sensors` bank: readings print live; above threshold 8 the whole actuator
bank fires. The physical-world loop, alive in the cloud.

---

## 8. Error Catalog (selected)

| Message | Meaning |
|---|---|
| `Chip name 'x' must be UPPER-CASE…` | naming rule, §4 |
| `Missing 'core AISC1'` | every chip stands on the frozen base |
| `Register 'rd' is reserved by the language.` | see §3.2 name table |
| `Register 'acc' initial value 300 does not fit u8.` | init range |
| `Cannot assign to 'rs' — only rd … is writable` | operand discipline |
| `Cannot assign to 'cycle' — read-only machine counter.` | counters are sacred |
| `Unknown name 'zzz' in extension 'FOO'.` | scope error, lists what *is* in scope |
| `Bit slice [40:2] is invalid` | slice bounds 0..31, hi ≥ lo |
| `GSL: memory address 9999 out of range 0..4095.` | runtime bound |
| `GSL: output pin 9 does not exist on chip 'PINCHIP' (valid: 0..3).` | runtime pin bound |
| `GSL fault: SQRT of a negative operand` | explicit `fault("…")` |
| `…exceeded its execution budget…` | §3.4 — determinism protected |

---

## 9. Iteration 3 "FABRIC" — the `vectors` block (GSL 1.1)

GSL grew one new section: **self-certification vectors**. A chip that carries
vectors can prove itself on any machine, forever — they run at fabrication
time (a chip whose vectors fail **cannot ship**) and again on every artifact
import (*you never trust the author; the artifact proves itself*).

```
vectors {
    MULH (123, 456)              => 0;
    MULH (2147483647, 2147483647) => 1073741823;
    SQRT (2000000000, 0)          => 44721;
    SQRT (-1, 0)                  => FAULT;
}
```

Grammar:

```
vectors := "vectors" "{" vec* "}"
vec     := IDENT "(" expr "," expr ")" "=>" (expr | "FAULT") ";"
```

Semantics (VECTORS-1):

- Operands map to **rs** and **rt**; execution happens on a fresh machine with
  `R1 = rs`, `R2 = rt`, executing `XINS slot, R3, R1, R2`.
- `=> value` requires `R3 === value` afterwards (int32 compare).
- `=> FAULT` requires the machine to fault (negative testing is first-class).
- Values must be constants; the referenced extension must exist; at most 64
  vectors per chip.
- Extensions that never write `rd` (like GAGAN's `ACTOUT`) are certified on
  their rd result (untouched ⇒ 0) — richer side-effect contracts arrive with
  VECTORS-2 in Iteration 9 (GTest).

Every built-in chip now ships with vectors, and the MYCHIP-1 template teaches
them to every new user. Fabricated `.gsa` artifacts embed them; see
[docs/GAF-ARTIFACT.md](GAF-ARTIFACT.md) for the full artifact contract.

The language you learned in Iteration 2 compiles forward — nothing breaks,
everything grows. That is the AISC way.

