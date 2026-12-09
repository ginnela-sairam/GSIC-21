"""
GASM assembler — the Python mirror of src/lib/gsic/assembler.ts.

Two passes: layout + symbols, then encode. Encoding is BIT-IDENTICAL to
the TypeScript assembler for every legal program (proven by the battery);
diagnostics are Python-flavored but the accepted language is the same.
"""

import re
from typing import Dict, List, Optional, Tuple

from .isa import MACHINE, BY_MNEMONIC, InstructionDef

_REGISTER_RE = re.compile(r"^[Rr]([0-9]|1[0-5])$")
_NUM_RE = re.compile(r"^-?(0[xX][0-9a-fA-F]+|0[bB][01]+|\d+)$")
_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]*$")

_CHAR_ESCAPES = {"n": 10, "t": 9, "r": 13, "\\": 92, "0": 0}


class AsmError(Exception):
    def __init__(self, line, message, excerpt=None):
        super().__init__(f"line {line}: {message}" + (f" — '{excerpt}'" if excerpt else ""))
        self.line = line
        self.message = message
        self.excerpt = excerpt


class AsmResult:
    def __init__(self, ok, image, entry_addr, symbols, errors):
        self.ok = ok
        self.image = image
        self.entry_addr = entry_addr
        self.symbols = symbols
        self.errors = errors

    def image_hex(self):
        return [f"{w & 0xFFFFFFFF:08x}" for w in self.image]


def _strip_comment(src: str) -> str:
    out = []
    in_char = False
    i = 0
    while i < len(src):
        c = src[i]
        if c == "'":
            in_char = not in_char
            out.append(c)
            i += 1
            continue
        if not in_char and c == ";":
            break
        if not in_char and c == "/" and i + 1 < len(src) and src[i + 1] == "/":
            break
        out.append(c)
        i += 1
    return "".join(out)


def _parse_number(tok: str) -> Optional[int]:
    if not tok:
        return None
    if len(tok) >= 3 and tok[0] == "'" and tok[-1] == "'":
        inner = tok[1:-1]
        if inner.startswith("\\") and len(inner) == 2 and inner[1] in _CHAR_ESCAPES:
            return _CHAR_ESCAPES[inner[1]]
        if len(inner) == 1:
            return ord(inner)
        return None
    if _NUM_RE.match(tok):
        neg = tok.startswith("-")
        body = tok[1:] if neg else tok
        if body[1:2] in ("x", "X"):
            v = int(body, 16)
        elif body[1:2] in ("b", "B"):
            v = int(body[2:], 2)
        else:
            v = int(body, 10)
        return -v if neg else v
    return None


def _split_operands(s: str) -> List[str]:
    parts = []
    cur = []
    in_char = False
    for c in s:
        if c == "'":
            in_char = not in_char
            cur.append(c)
            continue
        if c == "," and not in_char:
            parts.append("".join(cur).strip())
            cur = []
            continue
        cur.append(c)
    tail = "".join(cur).strip()
    if tail:
        parts.append(tail)
    return parts


class _ParsedOperand:
    __slots__ = ("kind", "reg", "value", "label", "text")

    def __init__(self, kind, reg=None, value=None, label=None, text=""):
        self.kind = kind
        self.reg = reg
        self.value = value
        self.label = label
        self.text = text


class _ParsedLine:
    __slots__ = ("line", "label", "mnemonic", "operands", "raw")

    def __init__(self, line, label, mnemonic, operands, raw):
        self.line = line
        self.label = label
        self.mnemonic = mnemonic
        self.operands = operands
        self.raw = raw


def _parse_line(raw: str, line_no: int) -> Optional[_ParsedLine]:
    no_comment = _strip_comment(raw).strip()
    if not no_comment:
        return None

    # normalize memory-operand syntaxes to comma form
    m = re.match(r"^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s*\[([^\]]+)\]\s*,\s*(.+)$", no_comment)
    if m:
        no_comment = f"{m.group(1)} {m.group(2)}, {m.group(3)}"
    else:
        m = re.match(r"^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s+(\S+)\s*,\s*\[([^\]]+)\]$", no_comment)
        if m:
            no_comment = f"{m.group(1)} {m.group(2)}, {m.group(3)}"

    label = None
    rest = no_comment
    m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$", rest)
    if m:
        label = m.group(1)
        rest = m.group(2)

    rest = rest.strip()
    if not rest:
        return _ParsedLine(line_no, label, None, [], raw)

    m = re.match(r"^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s*(.*)$", rest)
    if not m:
        return _ParsedLine(line_no, label, None, [], raw)

    mnemonic = m.group(1)
    operand_text = m.group(2).strip()
    operands = []
    for tok in _split_operands(operand_text):
        if not tok:
            continue
        rm = _REGISTER_RE.match(tok)
        if rm:
            operands.append(_ParsedOperand("rd", reg=int(rm.group(1)), text=tok))
            continue
        num = _parse_number(tok)
        if num is not None:
            operands.append(_ParsedOperand("imm", value=num, text=tok))
            continue
        if _IDENT_RE.match(tok):
            operands.append(_ParsedOperand("imm", label=tok, text=tok))
            continue
        if len(tok) >= 2 and tok[0] == '"' and tok[-1] == '"':
            operands.append(_ParsedOperand("imm", label=f"__str:{tok}", text=tok))
            continue
        operands.append(_ParsedOperand("none", text=tok))

    return _ParsedLine(line_no, label, mnemonic.upper(), operands, raw)


def assemble(source: str, ext_names: Optional[Dict[str, int]] = None) -> AsmResult:
    """Assemble GASM source. ext_names enables symbolic XINS (XINS MULH, …)."""
    errors: List[AsmError] = []
    ext_names = ext_names or {}

    parsed = []
    for i, raw in enumerate(source.split("\n")):
        p = _parse_line(raw, i + 1)
        if p:
            parsed.append(p)

    symbols: Dict[str, int] = {}
    constants: Dict[str, int] = {}
    strings: Dict[str, int] = {}

    # slot: ("instr", addr, def, ops, line) | ("word", addr, value, line)
    #     | ("string", addr, text, line) | ("space", addr, count, line)
    slots = []
    addr = 0
    min_addr = -1

    def const_or_number(op, line):
        if op.label is None:
            return op.value
        if op.label.startswith("__str:"):
            return None
        if op.label in constants:
            return constants[op.label]
        errors.append(AsmError(line, f"Unknown symbol '{op.label}'.", op.text))
        return None

    for p in parsed:
        if p.label:
            symbols[p.label] = -1

        if not p.mnemonic:
            if p.label:
                symbols[p.label] = addr
            continue

        mn = p.mnemonic

        if mn == ".ORG":
            v = const_or_number(p.operands[0], p.line) if p.operands else None
            if v is None or v < 0 or v > MACHINE["mem_addr_max"]:
                errors.append(AsmError(p.line, ".org needs a word address between 0 and 16383."))
            else:
                if min_addr >= 0 and v < addr:
                    errors.append(AsmError(p.line, f".org {v} overlaps previous section (next free is {addr})."))
                else:
                    addr = v
            if p.label:
                symbols[p.label] = addr
            continue

        if mn == ".EQU":
            name = p.operands[0].text if p.operands else None
            value = const_or_number(p.operands[1], p.line) if len(p.operands) > 1 else None
            if not name or not _IDENT_RE.match(name) or value is None:
                errors.append(AsmError(p.line, ".equ needs a name and a numeric value:  .equ NAME, 42"))
            else:
                constants[name] = value
            continue

        if min_addr < 0:
            min_addr = addr

        if mn == ".WORD":
            count = 0
            for op in p.operands:
                v = const_or_number(op, p.line)
                if v is None:
                    continue
                if v < -2147483648 or v > 4294967295:
                    errors.append(AsmError(p.line, ".word value out of 32-bit range.", op.text))
                    continue
                slots.append(("word", addr, v, p.line))
                if p.label and symbols.get(p.label) == -1 and count == 0:
                    symbols[p.label] = addr
                count += 1
                addr += 1
            if not p.operands:
                errors.append(AsmError(p.line, ".word needs at least one value."))
            continue

        if mn == ".STRING":
            raw = ",".join(o.text for o in p.operands)
            m = re.match(r'^"(.*)"$', raw, re.S)
            if not m:
                errors.append(AsmError(p.line, ".string needs a double-quoted string."))
                continue
            text = (m.group(1).replace("\\n", "\n").replace("\\t", "\t")
                    .replace('\\"', '"').replace("\\\\", "\\"))
            key = f'__str:"{m.group(1)}"'
            strings[key] = addr
            data = _pack_string(text)
            slots.append(("string", addr, data, p.line))
            if p.label and symbols.get(p.label) == -1:
                symbols[p.label] = addr
            addr += len(data) // 4
            continue

        if mn == ".SPACE":
            v = const_or_number(p.operands[0], p.line) if p.operands else None
            if v is None or v < 0:
                errors.append(AsmError(p.line, ".space needs a non-negative word count."))
            else:
                slots.append(("space", addr, v, p.line))
                if p.label and symbols.get(p.label) == -1:
                    symbols[p.label] = addr
                addr += v
            continue

        d = BY_MNEMONIC.get(mn)
        if d is None:
            errors.append(AsmError(p.line, f"Unknown instruction or directive '{mn}'.", p.raw.strip()))
            continue
        if len(p.operands) != len(d.operands):
            errors.append(AsmError(
                p.line,
                f"{d.mnemonic} expects {len(d.operands)} operand(s) ({', '.join(d.operands) or 'no operands'}), got {len(p.operands)}.",
                p.raw.strip()))
            continue
        if p.label and symbols.get(p.label) == -1:
            symbols[p.label] = addr
        slots.append(("instr", addr, d, p.operands, p.line))
        addr += 1

        if addr > MACHINE["mem_addr_max"] + 1:
            errors.append(AsmError(p.line, f"Program exceeds cloud-die memory ({MACHINE['mem_words']} words)."))
            break

    # labels defined on content-less lines point at the current address
    for name, a in symbols.items():
        if a == -1:
            symbols[name] = addr

    def resolve(op, line):
        """Pass-2 operand resolution (may append auto-strings)."""
        nonlocal addr
        if op.label is None:
            return op.value
        if op.label.startswith("__str:"):
            key = op.label
            if key not in strings:
                raw = key[6:]
                m = re.match(r'^"(.*)"$', raw, re.S)
                if not m:
                    return None
                text = (m.group(1).replace("\\n", "\n").replace("\\t", "\t")
                        .replace('\\"', '"').replace("\\\\", "\\"))
                strings[key] = addr
                data = _pack_string(text)
                slots.append(("string", addr, data, line))
                addr += len(data) // 4
            return strings[key]
        if op.label in symbols:
            return symbols[op.label]
        if op.label in constants:
            return constants[op.label]
        errors.append(AsmError(line, f"Undefined symbol '{op.label}'.", op.text))
        return None

    image: List[int] = []
    entry_addr = min_addr if min_addr >= 0 else 0

    def emit(a, word):
        idx = a - entry_addr
        while len(image) <= idx:
            image.append(0)
        image[idx] = word & 0xFFFFFFFF

    for slot in slots:
        if slot[0] == "instr":
            word = _encode(slot[2], slot[3], slot[4], resolve, errors, ext_names)
            if word is not None:
                emit(slot[1], word)
        elif slot[0] == "word":
            emit(slot[1], slot[2] & 0xFFFFFFFF)
        elif slot[0] == "string":
            data = slot[2]
            for i in range(0, len(data), 4):
                w = data[i] | (data[i + 1] << 8) | (data[i + 2] << 16) | (data[i + 3] << 24)
                emit(slot[1] + i // 4, w)
        else:  # space
            for i in range(slot[2]):
                emit(slot[1] + i, 0)

    ok = not errors and len(image) > 0
    return AsmResult(ok, image, entry_addr, symbols, errors)


def _pack_string(text: str) -> List[int]:
    """4 bytes per word, always null-terminated, little-endian packing."""
    data = [ord(c) & 0xFF for c in text]
    data.append(0)
    while len(data) % 4 != 0:
        data.append(0)
    return data


def _encode(d: InstructionDef, ops, line, resolve, errors, ext_names) -> Optional[int]:
    base = (d.opcode << 24) & 0xFFFFFFFF

    def reg_of(op):
        if op.reg is None:
            errors.append(AsmError(line, f"Expected a register (R0..R15), got '{op.text}'."))
            return 0
        return op.reg

    def imm_of(op):
        v = resolve(op, line)
        if v is None:
            return 0
        if v < -32768 or v > 65535:
            errors.append(AsmError(line, f"Immediate '{op.text}' out of 16-bit range (-32768..65535). Use LDI + LDIH.", op.text))
            return 0
        return v & 0xFFFF

    def addr_of(op):
        v = resolve(op, line)
        if v is None:
            return 0
        if v < 0 or v > MACHINE["mem_addr_max"]:
            errors.append(AsmError(line, f"Address '{op.text}' outside 0..{MACHINE['mem_addr_max']}.", op.text))
            return 0
        return v

    def pin_of(op):
        v = resolve(op, line)
        if v is None or v < 0 or v > 31:
            errors.append(AsmError(line, f"Pin index must be 0..31, got '{op.text}'."))
            return 0
        return v

    def xcode_of(op):
        if op.label is not None and not op.label.startswith("__str:"):
            if op.label in ext_names:
                return ext_names[op.label]
            bound = ("This chip binds: " + ", ".join(ext_names) + ".") if ext_names else "The selected chip binds no named extensions."
            errors.append(AsmError(line, f"Unknown extension '{op.label}'. {bound}"))
            return 0
        v = resolve(op, line)
        if v is None or v < 0 or v > 15:
            errors.append(AsmError(line, f"Extension opcode must be 0..15, got '{op.text}'."))
            return 0
        return v

    if d.fmt == "R":
        rd = rs = rt = 0
        for i, kind in enumerate(d.operands):
            r = reg_of(ops[i])
            if kind == "rd":
                rd = r
            elif kind == "rs":
                rs = r
            elif kind == "rt":
                rt = r
        return base | (rd << 20) | (rs << 16) | (rt << 12)

    if d.fmt == "I":
        rd = rs = imm = 0
        if d.mnemonic == "ST":
            rs = reg_of(ops[0])
            imm = imm_of(ops[1])
            rd = reg_of(ops[2])          # source register lives in the rd field
        elif d.mnemonic == "CMPI":
            rs = reg_of(ops[0])
            imm = imm_of(ops[1])
        elif len(d.operands) == 2 and d.operands[1] == "imm":
            rd = reg_of(ops[0])
            imm = imm_of(ops[1])
        elif len(d.operands) == 2 and d.operands[1] == "pin":
            if d.operands[0] == "rd":
                rd = reg_of(ops[0])
            else:
                rs = reg_of(ops[0])
            imm = pin_of(ops[1])
        elif len(d.operands) == 1:
            imm = imm_of(ops[0])
        else:
            rd = reg_of(ops[0])
            rs = reg_of(ops[1])
            imm = imm_of(ops[2])
        return base | (rd << 20) | (rs << 16) | imm

    if d.fmt == "B":
        return base | addr_of(ops[0])

    if d.fmt == "X":
        x = xcode_of(ops[0])
        rd = reg_of(ops[1])
        rs = reg_of(ops[2])
        rt = reg_of(ops[3])
        return base | (x << 20) | (rd << 16) | (rs << 12) | (rt << 8)

    return base  # S format


def assemble_with_exts(source: str, ext_names: Dict[str, int]) -> AsmResult:
    """Assemble with a symbolic extension table (XINS MULH, …)."""
    return assemble(source, ext_names)


def disassemble_word(word: int, symbols=None, ext_names=None) -> str:
    """Best-effort decode of one machine word back to GASM text."""
    from .isa import BY_OPCODE
    op = (word >> 24) & 0xFF
    d = BY_OPCODE.get(op)
    if d is None:
        return f".word 0x{word & 0xFFFFFFFF:08x}   ; ???"
    rd = (word >> 20) & 0xF
    rs = (word >> 16) & 0xF
    rt = (word >> 12) & 0xF
    imm_raw = word & 0xFFFF
    simm = imm_raw - 0x10000 if imm_raw >= 0x8000 else imm_raw
    mn = d.mnemonic

    if mn in ("LDI", "LDIH"):
        return f"{mn} R{rd}, {simm}"
    if mn in ("SLEEP", "HALT"):
        return f"{mn} {simm}"
    if mn in ("MOV", "NEG", "ABS", "NOT"):
        return f"{mn} R{rd}, R{rs}"
    if mn == "PSH":
        return f"PSH R{rs}"
    if mn == "POP":
        return f"POP R{rd}"
    if mn == "LD":
        return f"LD R{rd}, [R{rs}, {simm}]"
    if mn == "ST":
        return f"ST [R{rs}, {simm}], R{rd}"
    if mn in ("ADD", "SUB", "MUL", "DIV", "MOD", "AND", "OR", "XOR",
              "SHL", "SHR", "SAR", "ROL", "ROR"):
        return f"{mn} R{rd}, R{rs}, R{rt}"
    if mn in ("ADDI", "SUBI", "ANDI", "ORI", "XORI", "SHLI", "SHRI", "SARI"):
        return f"{mn} R{rd}, R{rs}, {simm}"
    if mn in ("INC", "DEC", "RDCY", "RDER", "PINRB", "PINWB", "TXP", "RXP"):
        who = rs if d.operands and d.operands[0] == "rs" else rd
        return f"{mn} R{who}"
    if mn == "CMP":
        return f"CMP R{rs}, R{rt}"
    if mn == "CMPI":
        return f"CMPI R{rs}, {simm}"
    if mn == "TST":
        return f"TST R{rs}, R{rt}"
    if mn in ("JMP", "JZ", "JNZ", "JGT", "JLT", "JGE", "JLE", "JCN", "JNC", "CALL"):
        label = None
        if symbols:
            for k, v in symbols.items():
                if v == imm_raw:
                    label = k
                    break
        return f"{mn} {label if label else hex(imm_raw)}"
    if mn == "PINR":
        return f"PINR R{rd}, {imm_raw}"
    if mn == "PINW":
        return f"PINW R{rs}, {imm_raw}"
    if mn == "XINS":
        x = (word >> 20) & 0xF
        xrd = (word >> 16) & 0xF
        xrs = (word >> 12) & 0xF
        xrt = (word >> 8) & 0xF
        name = None
        if ext_names:
            for k, v in ext_names.items():
                if v == x:
                    name = k
                    break
        return f"XINS {name if name is not None else x}, R{xrd}, R{xrs}, R{xrt}"
    return mn
