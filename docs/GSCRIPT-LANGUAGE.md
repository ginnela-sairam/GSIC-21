# GScript 1.0 — The Python of Silicon

**GSIC-21 · Language #5 · Iteration 8 "SCRIPT"**

> If GASM is the assembly of the cloud die, GScript is its Python: a
> high-level, indentation-based language that compiles **through GASM** into
> AISC-1 machine words and runs on the same deterministic core, with the same
> CYCLE/EREG accountability, as hand-written assembly.
>
> *Same source → same GASM → same cycles and energy. Forever.*

```
GScript source  →  readable GASM text  →  AISC-1 machine words
        compileGscript()        assemble()
```

Every statement the compiler emits is preceded by a marker comment —
`; [line 7] x = add(1975, 2021)` — so the generated assembly is a learning
artifact, not a black box. In the Foundry, **VIEW AS GASM** sends the compiled
assembly straight into the GASM editor: read it, tweak it, run it.

---

## 1 · Philosophy

1. **The machine is the truth.** GScript has no semantics the AISC-1 core does
   not have. Integers are 32-bit and wrap. Division truncates toward zero.
   There are no floats, no hidden allocation, no garbage collector. Where
   GScript and Python disagree, GScript follows the silicon — and says so.
2. **The pipeline is transparent.** High-level code compiles through GASM you
   can read. Every generated line maps back to its source line.
3. **Determinism is sacred.** Compilation is a pure function: compile the same
   source twice, get byte-identical GASM. Run it twice, get identical CYCLE,
   EREG, memory and output.
4. **Portability by restraint.** GScript 1.0 targets only the frozen base ISA
   (60 instructions, no XINS) — so one program runs unchanged on every GSIC
   chip: PRAGATI-G1, ARYABHATA-G1, GAGAN-C1, GSL-fabricated chips, boards.
5. **Honest limits.** Pin indices and halt codes are immediates in the ISA, so
   GScript requires literals there — the checker says so at compile time, not
   at run time. Bounds-checked arrays trap deterministically instead of
   corrupting memory.

---

## 2 · The language

### 2.1 Lexical structure

- Comments start with `#` and run to end of line.
- Indentation is significant: **spaces only** (tabs are `GS-E02`), one true
  indent character, like Python 3. Blocks open with `:` + NEWLINE + INDENT.
- One-liner blocks are allowed: `if x > 2: print(x)`.
- Numbers: decimal `42`, hex `0x1F`, binary `0b101`. Range: `-2147483648` to
  `4294967295` (int32 / uint32 bit patterns).
- Strings: single-line, double or single quoted, escapes `\n \t \r \\ \" \' \0`.
  Strings live **only** as direct arguments of `print()` and `put()` — GScript
  1.0 has no string values (`GS-E27`).
- Identifiers: `[A-Za-z][A-Za-z0-9_]*`. Leading underscores are reserved for
  the compiler's `__gs_` label namespace (`GS-E29`).
- Keywords: `def if elif else while for in return break continue pass and or
  not True False array` (`range` is contextual, inside `for` headers only).

### 2.2 Statements

```python
x = 5                    # assignment (top level → global; in a function → local)
x += 1                   # aug-assign: += -= *= //= %= **= &= |= ^= <<= >>=
t[2] = 9                 # array element store (bounds-checked)
if a > b:                # conditional
    ...
elif a == b:
    ...
else:
    ...
while cond:              # loop (break / continue work)
    ...
for i in range(10):      # for-in-range: range(stop) | range(start, stop[, step])
    ...                  # negative steps count down; literal step 0 is rejected
def fib(n):              # function (top level only; no nested defs in 1.0)
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)
array sieve[61]          # global array, zero-filled (top level only)
array init[4] = 1, 2, 3, 4
return expr              # functions only
break / continue / pass
expr                     # expression statement (usually a call)
```

### 2.3 Expressions (precedence, low → high)

| Level | Operators | Notes |
|---|---|---|
| 1 | `or` | short-circuit, result 0/1 |
| 2 | `and` | short-circuit, result 0/1 |
| 3 | `not` | result 0/1 |
| 4 | `== != < <= > >=` | single comparison; chaining is `GS-E09` |
| 5 | `\|` | |
| 6 | `^` | |
| 7 | `&` | |
| 8 | `<< >>` | `>>` is arithmetic (sign-fill) |
| 9 | `+ -` | |
| 10 | `* // %` | `//` truncates toward zero; `%` takes the dividend's sign |
| 11 | unary `- + ~` | |
| 12 | `**` | right-associative; `2 ** -1` parses; int32 wrap |
| 13 | atoms | number, string (print only), `True`/`False`, name, call, index, `(expr)` |

`-2 ** 2` is `-(2 ** 2)` = `-4`, as in Python.

### 2.4 Semantics — where GScript is not Python

| Expression | GScript | Python | Why |
|---|---|---|---|
| `-7 // 2` | `-3` (truncation) | `-4` (floor) | AISC-1 `DIV` truncates toward zero |
| `-7 % 2` | `-1` | `1` | C-style remainder — sign of the dividend |
| `1 and 2` | `1` (0/1 booleans) | `2` (operand value) | GScript booleans are 0/1 words |
| `2 ** -3` | `0` | `0.125` | integer-only; negative exponents yield 0 (documented) |
| `2147483647 + 1` | `-2147483648` | `2147483648` (bigint) | int32 wraparound, exactly the machine |
| division by zero | machine FAULT | `ZeroDivisionError` | silicon faults; GScript does not hide it |

Shifts: `<<` is `SHL`, `>>` is `SAR` (arithmetic) — matching Python's `<<`/`>>`
for negatives. Logical shift-right is available as `pins_read() >> n` is still
arithmetic; use `& 0xFFFFFFFF` masking to force unsigned interpretations.

### 2.5 Scoping

- Top-level assignments, `array` declarations and `def`s are **globals**.
- Inside a function, parameters and assigned names are **locals** (Python's
  rule, applied statically). Locals **may not shadow globals** — GScript 1.0
  has no `global` keyword, so shadowing is a compile error (`GS-E20`) instead
  of a surprise.
- Locals are zero-initialized on every call. Recursion gets fresh frames.

---

## 3 · The GS standard library

| Builtin | Signature | Lowers to | Notes |
|---|---|---|---|
| `print(args...)` | 0..8 args → UART | `__gs_lib_print_num/str` + `TXP` | strings raw, integers signed decimal, args joined by one space, newline at end |
| `put(args...)` | 1..8 args → UART | same | no trailing newline |
| `pin_read(p)` | literal p → 0/1 | `PINR R, p` | samples an **input** pin |
| `pin_write(p, v)` | literal p, any v | `PINW R, p` | drives an **output** pin (bit 0 of v) |
| `pins_read()` | → 32-bit word | `PINRB` | full input bank |
| `pins_write(v)` | 32-bit word | `PINWB` | full output bank |
| `uart_send(b)` | byte | `TXP` | low 8 bits |
| `uart_recv()` | → byte or -1 | `RXP` | non-blocking; -1 when empty |
| `cycle()` | → CYCLE | `RDCY` | deterministic retired-cycle counter |
| `energy()` | → EREG | `RDER` | nano-joules consumed so far |
| `sleep(n)` | n cycles | `SLEEP n` | literal n emits ONE `SLEEP`; computed n loops `SLEEP 1` |
| `halt(code)` | literal 0..255 | `HALT code` | stops the core with an exit code |
| `abs(x)` | | `ABS` | inline |
| `min(a,b)`, `max(a,b)` | | `CMP` + conditional move | inline |
| `range(...)` | `for` headers only | loop codegen | 1..3 args |

**Literal rules.** `pin_read`/`pin_write` pin indices and `halt` codes are
16-bit immediates in the ISA encoding — so GScript requires literals there
(`GS-E25`/`GS-E26`). Runtime-indexed pin access is exactly what
`pins_read()`/`pins_write()` plus shifts are for.

**Portability.** No XINS in GScript 1.0 — the frozen base ISA runs on every
chip. Chip-specific intrinsics (`xins("CRC8", a, b)`-style binding to the
socket's extension table) arrive with the SDK iterations.

---

## 4 · Memory model & ABI (locked)

```
      ┌────────────────────────────── high memory
      │  machine stack (grows down from memAddrMax)
      │     … caller frames …
      │  frame:  [FP+3] arg1 … [FP+n+1] argn   (args, pushed left→right)
      │          [FP+1] saved LR  ·  [FP] saved FP
      │          [FP-1] local 1 … [FP-k] local k (zeroed per call)
      ├──────────────────────────────
      │  __data: globals & arrays (R12 points here, always)
      ├──────────────────────────────
      │  runtime helpers (__gs_lib_*), user functions
      │  __gs_start: init R12/R13, top-level code, HALT 0
      └────────────────────────────── address 0
```

**Register contract of generated code:**

| Register | Role |
|---|---|
| R0..R10 | expression pool (11 registers; spilled to stack across calls) |
| R11 | helper marshalling scratch (never allocated) |
| R12 | globals base — points at `__data` for the whole run |
| R13 | FP — frame pointer |
| R14 | LR — link register |
| R15 | SP — stack pointer, grows down |

**Calling convention.** Caller evaluates arguments left→right, pushes each,
`CALL`s, then pops `ADDI R15, R15, n`. The pool must be spilled first. Callee:
`PSH R14 / PSH R13 / MOV R13, R15 / SUBI R15, R15, nlocals`, zeroes its
locals, returns its value in **R0** via the shared epilogue. Runtime helpers
(`__gs_lib_print_num`, `__gs_lib_print_str`, `__gs_lib_pow`) take R1 (and R2),
return R1, and preserve R2..R11 — including a documented `PSH R14` discipline
where one helper calls another (the INT32_MIN print path).

**Data section.** Globals are laid out in first-assignment order; initial
`.word` values come from the first assignment when it is a literal (else 0 —
top-level code re-executes it before any use). Uninitialized arrays emit
`.space`; initialized ones emit `.word` lists.

**Runtime helpers are emitted on demand.** A program that never prints pulls
no print code; a program without `**` pulls no power routine; a program
without indexing pulls no bounds trap. The only transitive rule: printing
numbers needs the INT32_MIN fast path, which needs the string printer.

---

## 5 · Error catalog (frozen)

| Code | Stage | Meaning |
|---|---|---|
| GS-E01 | lex | unexpected character / malformed number |
| GS-E02 | lex | tab in indentation — spaces only |
| GS-E03 | lex/parse | inconsistent dedent / unexpected indent |
| GS-E04 | lex | unterminated or bad escape in string |
| GS-E05 | lex | string longer than 256 bytes |
| GS-E06 | lex | literal outside 32-bit range |
| GS-E07 | parse | expected … found … |
| GS-E08 | parse | expected an indented block |
| GS-E09 | parse | chained comparison / bad assignment target |
| GS-E10 | parse | range() misuse (arity, non-range iterator, literal 0 step) |
| GS-E11 | check | name is not defined |
| GS-E12 | check | duplicate name |
| GS-E13 | check | calling a non-function |
| GS-E14 | check | user function arity mismatch |
| GS-E15 | check | builtin arity mismatch |
| GS-E16 | check | `return` outside a function |
| GS-E17 | check | `break`/`continue` outside a loop |
| GS-E18 | check | `def`/`array` outside the top level |
| GS-E19 | check | array size / initializer problems |
| GS-E20 | check | local would shadow a global |
| GS-E21 | check | indexing a non-array / using an array unindexed |
| GS-E22 | check | assigning to a builtin / function / whole array |
| GS-E23 | check | more than 8 parameters |
| GS-E24 | check | limits: locals, globals, arrays, functions |
| GS-E25 | check | pin/sleep argument must be a literal (ISA immediate) |
| GS-E26 | check | halt code must be a literal 0..255 |
| GS-E27 | check | string outside print()/put() |
| GS-E28 | check | more than 8 call arguments |
| GS-E29 | lex | identifier starts with `_` (reserved namespace) |
| GS-E30 | lex | program exceeds 2000 lines |

Runtime: array indexing outside `0 .. size-1` jumps to the deterministic
`__gs_oob` trap — the UART prints `GSCRIPT: index out of bounds` and the core
`HALT`s with **exit code 2**. Division or modulo by zero faults on the machine
itself, exactly like hand-written GASM.

---

## 6 · Limits

| Limit | Value |
|---|---|
| Parameters per function | 8 |
| Locals per function | 16 |
| Call arguments | 8 |
| Global scalars | 128 |
| Arrays per program | 32 |
| Words per array | 1024 |
| Functions per program | 64 |
| String literal | 256 bytes |
| Source lines | 2000 |
| Expression depth | register pool (11) — deeper nesting is a codegen error, not a crash |

---

## 7 · Examples

Each ships in the Foundry's GSCRIPT tab:

| Sample | Shows |
|---|---|
| 01 · Hello, Silicon | strings, numbers, a function, int32 wraparound |
| 02 · Recursive Fibonacci | real stack frames, `CALL`/`RET` recursion |
| 03 · Prime Sieve | arrays with bounds checks, nested loops |
| 04 · Sensor Gate | the Iteration-1 physical-world story in 15 lines |
| 05 · Blinky | `pin_write` + `sleep`, the datacenter LED |
| 06 · UART Echo | `uart_recv` / `uart_send`, non-blocking by design |
| 07 · Determinism Proof | `cycle()` / `energy()` as architectural facts |

```python
# 04 · Sensor Gate — the whole Iteration-1 story, retold
last = -1
while True:
    v = pins_read() & 15
    if v != last:
        last = v
        print("reading:", v)
    if v > 8:
        pin_write(7, 1)
    else:
        pin_write(7, 0)
    sleep(5)
```

---

## 8 · Toolchain & verification

```
src/lib/gsic/gscript-ast.ts      tokens, AST, error catalog, limits, stdlib table
src/lib/gsic/gscript-lexer.ts    indentation lexer (INDENT/DEDENT)
src/lib/gsic/gscript-parser.ts   recursive-descent parser
src/lib/gsic/gscript-check.ts    semantic checker (scopes, arity, arrays)
src/lib/gsic/gscript.ts          codegen, runtime library, compileGscript/buildGscript, samples

scripts/test-gscript.ts          131 checks: lexer, parser, checker, KATs,
                                 semantics, frames, arrays, the world,
                                 determinism, pipeline, limits
editors/vscode/gscript/          TextMate grammar + language configuration
```

- `compileGscript(source)` → `{ ok, errors, gasm, stats, gsLineByAsmLine }`
- `buildGscript(source)` → compile + `assemble()` → the runnable image.
- Verify with `bun scripts/test-gscript.ts` (131 checks), plus the full
  regression suite (`test-gsic`, `test-tejas`, `test-bridge`, `test-cluster`,
  `test-rpi-gateway`, smokes, lint, build).

---

*GScript is free forever, like everything in GSIC-21. Teach it, fork it,
print its assembly and pin it to a wall.*
