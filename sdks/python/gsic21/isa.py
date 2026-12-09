"""
AISC-1 "PRAGATI" instruction set tables — the frozen single source of
truth for the SDK, mirroring src/lib/gsic/isa-spec.ts exactly.
"""

ISA_VERSION = "AISC-1 v1.0 PRAGATI"

MACHINE = {
    "word_bits": 32,
    "mem_words": 16384,
    "mem_addr_max": 16383,
    "num_regs": 16,
    "pins_in": 32,
    "pins_out": 32,
    "uart_fifo_depth": 1024,
    "stack_top": 16383,
    "cycle_nano_joules": 1.0,
    "sleep_nano_joules": 0.1,
}


class InstructionDef:
    __slots__ = ("mnemonic", "opcode", "fmt", "operands", "cycles",
                 "nano_joules", "category", "summary")

    def __init__(self, mnemonic, opcode, fmt, operands, cycles, nano_joules,
                 category, summary):
        self.mnemonic = mnemonic
        self.opcode = opcode
        self.fmt = fmt
        self.operands = operands
        self.cycles = cycles
        self.nano_joules = nano_joules
        self.category = category
        self.summary = summary

    def __repr__(self):
        return f"<{self.mnemonic} op=0x{self.opcode:02x} {self.fmt}>"


_I = [
    # Data Movement
    ("LDI",   0x01, "I", ("rd", "imm"),    1,  1, "Data Movement", "rd <- sign-extended 16-bit immediate."),
    ("LDIH",  0x02, "I", ("rd", "imm"),    1,  1, "Data Movement", "rd <- (imm16 << 16) | (rd & 0xFFFF)."),
    ("MOV",   0x03, "R", ("rd", "rs"),     1,  1, "Data Movement", "rd <- rs."),
    ("LD",    0x04, "I", ("rd", "rs", "imm"), 2, 2, "Data Movement", "rd <- MEM[rs + imm]."),
    ("ST",    0x05, "I", ("rs", "imm", "rt"), 2, 2, "Data Movement", "MEM[rs + imm] <- rt."),
    ("PSH",   0x06, "R", ("rs",),          2,  2, "Data Movement", "push rs."),
    ("POP",   0x07, "R", ("rd",),          2,  2, "Data Movement", "pop into rd."),
    # Arithmetic
    ("ADD",   0x10, "R", ("rd", "rs", "rt"), 1, 1, "Arithmetic", "rd <- rs + rt."),
    ("ADDI",  0x11, "I", ("rd", "rs", "imm"), 1, 1, "Arithmetic", "rd <- rs + imm."),
    ("SUB",   0x12, "R", ("rd", "rs", "rt"), 1, 1, "Arithmetic", "rd <- rs - rt."),
    ("SUBI",  0x13, "I", ("rd", "rs", "imm"), 1, 1, "Arithmetic", "rd <- rs - imm."),
    ("MUL",   0x14, "R", ("rd", "rs", "rt"), 3, 5, "Arithmetic", "rd <- low 32 bits of rs * rt."),
    ("DIV",   0x15, "R", ("rd", "rs", "rt"), 8, 12, "Arithmetic", "rd <- rs / rt signed; FAULT if rt = 0."),
    ("MOD",   0x16, "R", ("rd", "rs", "rt"), 8, 12, "Arithmetic", "rd <- rs mod rt signed; FAULT if rt = 0."),
    ("INC",   0x17, "R", ("rd",),          1,  1, "Arithmetic", "rd <- rd + 1."),
    ("DEC",   0x18, "R", ("rd",),          1,  1, "Arithmetic", "rd <- rd - 1."),
    ("NEG",   0x19, "R", ("rd", "rs"),     1,  1, "Arithmetic", "rd <- -rs."),
    ("ABS",   0x1A, "R", ("rd", "rs"),     1,  1, "Arithmetic", "rd <- |rs|."),
    # Logic & Shift
    ("AND",   0x20, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs AND rt."),
    ("ANDI",  0x21, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs AND imm."),
    ("OR",    0x22, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs OR rt."),
    ("ORI",   0x23, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs OR imm."),
    ("XOR",   0x24, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs XOR rt."),
    ("XORI",  0x25, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs XOR imm."),
    ("NOT",   0x26, "R", ("rd", "rs"),     1,  1, "Logic & Shift", "rd <- ~rs."),
    ("SHL",   0x27, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs << (rt & 31)."),
    ("SHLI",  0x28, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs << (imm & 31)."),
    ("SHR",   0x29, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs >>> (rt & 31)."),
    ("SHRI",  0x2A, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs >>> (imm & 31)."),
    ("SAR",   0x2B, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rs >> (rt & 31)."),
    ("SARI",  0x2C, "I", ("rd", "rs", "imm"), 1, 1, "Logic & Shift", "rd <- rs >> (imm & 31)."),
    ("ROL",   0x2D, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rotate left."),
    ("ROR",   0x2E, "R", ("rd", "rs", "rt"), 1, 1, "Logic & Shift", "rd <- rotate right."),
    # Compare & Branch
    ("CMP",   0x30, "R", ("rs", "rt"),     1,  1, "Compare & Branch", "flags from rs - rt."),
    ("CMPI",  0x31, "I", ("rs", "imm"),    1,  1, "Compare & Branch", "flags from rs - imm."),
    ("TST",   0x32, "R", ("rs", "rt"),     1,  1, "Compare & Branch", "Z from rs AND rt."),
    ("JMP",   0x38, "B", ("addr",),        1,  1, "Control Flow", "PC <- addr."),
    ("JZ",    0x39, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if Z."),
    ("JNZ",   0x3A, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if not Z."),
    ("JGT",   0x3B, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if > 0."),
    ("JLT",   0x3C, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if < 0."),
    ("JGE",   0x3D, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if >= 0."),
    ("JLE",   0x3E, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if <= 0."),
    ("JCN",   0x3F, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if C."),
    ("JNC",   0x40, "B", ("addr",),        1,  1, "Compare & Branch", "PC <- addr if not C."),
    # Control Flow / System
    ("CALL",  0x48, "B", ("addr",),        2,  2, "Control Flow", "R14 <- PC; PC <- addr."),
    ("RET",   0x49, "S", (),               2,  2, "Control Flow", "PC <- R14."),
    ("NOP",   0x4A, "S", (),               1,  1, "Control Flow", "no operation."),
    ("HALT",  0x4B, "I", ("imm",),         1,  1, "System", "stop; exit code imm."),
    ("BRK",   0x4C, "S", (),               1,  1, "System", "breakpoint."),
    ("SLEEP", 0x4D, "I", ("imm",),         1,  1, "System", "idle imm cycles at 10% energy."),
    # Virtual Pin I/O
    ("PINR",  0x50, "I", ("rd", "pin"),    1,  1, "Virtual Pin I/O", "rd <- IN[pin]."),
    ("PINW",  0x51, "I", ("rs", "pin"),    1,  1, "Virtual Pin I/O", "OUT[pin] <- rs bit 0."),
    ("PINRB", 0x52, "R", ("rd",),          1,  1, "Virtual Pin I/O", "rd <- input bank image."),
    ("PINWB", 0x53, "R", ("rs",),          1,  1, "Virtual Pin I/O", "output bank <- rs."),
    # Serial I/O
    ("TXP",   0x58, "R", ("rs",),          1,  1, "Serial I/O", "enqueue rs low byte."),
    ("RXP",   0x59, "R", ("rd",),          1,  1, "Serial I/O", "dequeue one RX byte; Z if empty."),
    # Introspection
    ("RDCY",  0x60, "R", ("rd",),          1,  1, "Architecture Introspection", "rd <- CYCLE."),
    ("RDER",  0x61, "R", ("rd",),          1,  1, "Architecture Introspection", "rd <- EREG (nJ)."),
    # The living instruction set
    ("XINS",  0x70, "X", ("xcode", "rd", "rs", "rt"), 1, 1, "AISC Extension", "chip-defined extension."),
]

INSTRUCTION_COUNT = len(_I)

INSTRUCTIONS = [InstructionDef(*row) for row in _I]
BY_MNEMONIC = {d.mnemonic: d for d in INSTRUCTIONS}
BY_OPCODE = {d.opcode: d for d in INSTRUCTIONS}


def u32(x: int) -> int:
    return x & 0xFFFFFFFF


def s32(x: int) -> int:
    x &= 0xFFFFFFFF
    return x - 0x100000000 if x >= 0x80000000 else x


def trunc_div(a: int, b: int) -> int:
    """JS (a / b) | 0 — truncation toward zero."""
    q = abs(a) // abs(b)
    return -q if (a < 0) != (b < 0) else q


def trunc_mod(a: int, b: int) -> int:
    """JS a % b — remainder keeps the dividend's sign."""
    return a - trunc_div(a, b) * b
