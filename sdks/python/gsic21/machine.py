"""
The AISC-1 golden Machine — the Python mirror of
src/lib/gsic/simulator.ts, bit-exact by the CROSS-LANGUAGE TWIN PROOF.

Determinism contract: same program + same world inputs = same cycles,
EREG, memory, TX bytes, exit code, register file. Forever. The battery
proves TS == Python == C word for word.

Implements the frozen base ISA + the PRAGATI-G1 built-in extension pack
(CRC8 / SENS / PACK) — the reference chip of Iteration 1. GSL-defined
chips run server-side over GSP-1 or in the Foundry.
"""

import math
from typing import Dict, List, Optional

from .isa import (MACHINE, BY_OPCODE, u32, s32, trunc_div, trunc_mod)

_LCG_SEED = 0x2EC911A7


def crc8_update(crc: int, byte: int) -> int:
    """Reflected CRC-8, poly 0x8C — the PRAGATI-G1 X0 extension."""
    crc &= 0xFF
    byte &= 0xFF
    for _ in range(8):
        mix = (crc ^ byte) & 0x01
        crc >>= 1
        if mix:
            crc ^= 0x8C
        byte >>= 1
    return crc & 0xFF


class Extension:
    """A chip-defined XINS extension (behavioral model)."""

    __slots__ = ("xcode", "name", "cycles", "nano_joules", "behavior")

    def __init__(self, xcode, name, cycles, nano_joules, behavior):
        self.xcode = xcode
        self.name = name
        self.cycles = cycles
        self.nano_joules = nano_joules
        self.behavior = behavior  # fn(rs, rt, rd) -> new rd or None


def _sens_behavior(lcg):
    """SENS reads the machine's LCG holder — reset on every load()."""
    def behavior(rs, rt, rd):
        lcg["v"] = u32(lcg["v"] * 1664525 + 1013904223)
        raw = lcg["v"] >> 16
        span = 1024 if rt == 0 else rt
        return raw % span
    return behavior


def pragati_g1_extensions(lcg=None):
    """The frozen PRAGATI-G1 demo extension pack (Iteration 1).

    When `lcg` (a mutable {"v": seed} holder) is supplied, SENS draws
    from it — the machine resets the holder on every load(), exactly
    like the TypeScript golden model.
    """
    if lcg is None:
        lcg = {"v": _LCG_SEED}
    return {
        0: Extension(0, "CRC8", 1, 2, lambda rs, rt, rd: crc8_update(rs, rt)),
        1: Extension(1, "SENS", 2, 3, _sens_behavior(lcg)),
        2: Extension(2, "PACK", 1, 1, lambda rs, rt, rd: u32((rs & 0xFFFF) << 16 | (rt & 0xFFFF))),
    }


def _js_round(x: float) -> int:
    """JS Math.round: .5 always rounds toward +infinity."""
    return math.floor(x + 0.5)


class Machine:
    """The deterministic AISC-1 core (Python golden model)."""

    def __init__(self, mem_words: int = 16384, pins_in: int = 32,
                 pins_out: int = 32, extensions: Optional[Dict[int, Extension]] = None):
        self.mem_words = mem_words
        self.mem_addr_max = mem_words - 1
        self.pins_in_count = pins_in
        self.pins_out_count = pins_out
        self.pins_out_mask = 0xFFFFFFFF if pins_out >= 32 else (1 << pins_out) - 1
        self.regs = [0] * 16
        self.mem = [0] * mem_words
        # the LCG holder is shared with the SENS extension — load() resets it
        self._lcg = {"v": _LCG_SEED}
        self.extensions = extensions if extensions is not None else pragati_g1_extensions(self._lcg)
        self.ext_names = {e.name: e.xcode for e in self.extensions.values()} if self.extensions else {}

        self.pc = 0
        self.z = self.n = self.c = self.v = False
        self.cycle = 0
        self.ereg = 0.0
        self.pins_in = 0
        self.pins_out = 0
        self.state = "idle"
        self.exit_code: Optional[int] = None
        self.fault: Optional[str] = None
        self.instr_retired = 0
        self._tx: List[int] = []
        self._rx: List[int] = []
        self._lcg = {"v": _LCG_SEED}

    # ------------------------------ world ------------------------------

    def set_pin(self, pin: int, value: bool):
        if 0 <= pin < self.pins_in_count:
            if value:
                self.pins_in |= 1 << pin
            else:
                self.pins_in &= ~(1 << pin) & 0xFFFFFFFF

    def get_pin(self, pin: int) -> bool:
        return 0 <= pin < self.pins_out_count and ((self.pins_out >> pin) & 1) == 1

    def feed_rx(self, data):
        if isinstance(data, str):
            data = [ord(ch) & 0xFF for ch in data]
        self._rx.extend(b & 0xFF for b in data)
        if len(self._rx) > MACHINE["uart_fifo_depth"]:
            self._rx = self._rx[-MACHINE["uart_fifo_depth"]:]

    def drain_tx(self) -> List[int]:
        out = self._tx
        self._tx = []
        return out

    def tx_text(self) -> str:
        return "".join(chr(b) for b in self.drain_tx())

    # ------------------------------ load -------------------------------

    def load(self, image: List[int], entry_addr: int = 0):
        self.regs = [0] * 16
        self.mem = [0] * self.mem_words
        self.pc = entry_addr & self.mem_addr_max
        self.z = self.n = self.c = self.v = False
        self.cycle = 0
        self.ereg = 0.0
        self.pins_in = 0
        self.pins_out = 0
        self._tx = []
        self._rx = []
        self.state = "running" if image else "idle"
        self.exit_code = None
        self.fault = None
        self.instr_retired = 0
        self._lcg["v"] = _LCG_SEED
        self.regs[15] = self.mem_addr_max  # SP convention — top of the die
        for i, w in enumerate(image):
            if i >= self.mem_words:
                break
            self.mem[(entry_addr + i) & self.mem_addr_max] = s32(w)

    # ------------------------------ flags ------------------------------

    def _set_zn(self, x: int):
        self.z = x == 0
        self.n = x < 0

    def _clear_cv(self):
        self.c = False
        self.v = False

    def _add_flags(self, a: int, b: int) -> int:
        r = s32(a + b)
        self.c = (u32(a) + u32(b)) > 0xFFFFFFFF
        self.v = ((~(a ^ b)) & (a ^ r) & 0x80000000) != 0
        self._set_zn(r)
        return r

    def _sub_flags(self, a: int, b: int) -> int:
        r = s32(a - b)
        self.c = u32(a) < u32(b)  # borrow
        self.v = ((a ^ b) & (a ^ r) & 0x80000000) != 0
        self._set_zn(r)
        return r

    def _fault_at(self, pc: int, message: str):
        self.state = "fault"
        self.fault = message
        self.pc = pc

    # ------------------------------ step -------------------------------

    def step(self) -> dict:
        info = {"pc": self.pc, "opcode": 0, "cycles": 0, "retired": False}
        if self.state != "running":
            return info

        word = u32(self.mem[self.pc & self.mem_addr_max])
        opcode = (word >> 24) & 0xFF
        info["opcode"] = opcode
        pc0 = self.pc
        self.pc = (self.pc + 1) & self.mem_addr_max

        d = BY_OPCODE.get(opcode)
        if d is None:
            self._fault_at(pc0, f"Illegal opcode 0x{opcode:02x} at word address {pc0}.")
            return info

        f_rd = (word >> 20) & 0xF
        f_rs = (word >> 16) & 0xF
        f_rt = (word >> 12) & 0xF
        imm_raw = word & 0xFFFF
        simm = imm_raw - 0x10000 if imm_raw >= 0x8000 else imm_raw
        xcode = (word >> 20) & 0xF
        x_rd = (word >> 16) & 0xF
        x_rs = (word >> 12) & 0xF
        x_rt = (word >> 8) & 0xF

        cycles = d.cycles
        energy = d.nano_joules
        R = self.regs

        def mem_addr(base: int, off: int) -> int:
            a = s32(base + off)
            if a < 0 or a > self.mem_addr_max:
                self._fault_at(pc0, f"Memory address {a} out of range 0..{self.mem_addr_max} (base R{f_rs} + offset {off}).")
                return -1
            return a

        mn = d.mnemonic

        # ---- data movement ----
        if mn == "LDI":
            R[f_rd] = s32(simm)
        elif mn == "LDIH":
            R[f_rd] = s32(((simm & 0xFFFF) << 16) | (R[f_rd] & 0xFFFF))
        elif mn == "MOV":
            R[f_rd] = R[f_rs]
        elif mn == "LD":
            a = mem_addr(R[f_rs], simm)
            if a < 0:
                return info
            R[f_rd] = self.mem[a]
        elif mn == "ST":
            a = mem_addr(R[f_rs], simm)
            if a < 0:
                return info
            self.mem[a] = R[f_rd]
        elif mn == "PSH":
            sp = s32(R[15] - 1)
            if sp < 0:
                self._fault_at(pc0, "Stack overflow (SP below word 0).")
                return info
            R[15] = sp
            self.mem[sp] = R[f_rs]
        elif mn == "POP":
            sp = R[15]
            if sp > self.mem_addr_max:
                self._fault_at(pc0, "Stack underflow (POP with empty stack).")
                return info
            R[f_rd] = self.mem[sp]
            R[15] = (sp + 1) & self.mem_addr_max

        # ---- arithmetic ----
        elif mn == "ADD":
            R[f_rd] = self._add_flags(R[f_rs], R[f_rt])
        elif mn == "ADDI":
            R[f_rd] = self._add_flags(R[f_rs], simm)
        elif mn == "SUB":
            R[f_rd] = self._sub_flags(R[f_rs], R[f_rt])
        elif mn == "SUBI":
            R[f_rd] = self._sub_flags(R[f_rs], simm)
        elif mn == "MUL":
            r = s32(R[f_rs] * R[f_rt])
            self._set_zn(r)
            self._clear_cv()
            R[f_rd] = r
        elif mn == "DIV":
            dv = R[f_rt]
            if dv == 0:
                self._fault_at(pc0, "Division by zero (FAULT).")
                return info
            r = s32(trunc_div(R[f_rs], dv))
            self._set_zn(r)
            self._clear_cv()
            R[f_rd] = r
        elif mn == "MOD":
            dv = R[f_rt]
            if dv == 0:
                self._fault_at(pc0, "Modulo by zero (FAULT).")
                return info
            r = s32(trunc_mod(R[f_rs], dv))
            self._set_zn(r)
            self._clear_cv()
            R[f_rd] = r
        elif mn == "INC":
            R[f_rd] = self._add_flags(R[f_rd], 1)
        elif mn == "DEC":
            R[f_rd] = self._sub_flags(R[f_rd], 1)
        elif mn == "NEG":
            R[f_rd] = self._sub_flags(0, R[f_rs])
        elif mn == "ABS":
            x = R[f_rs]
            R[f_rd] = x if x >= 0 else x
            if x < 0:
                R[f_rd] = x if x == -2147483648 else -x
            self._set_zn(R[f_rd])

        # ---- logic & shift ----
        elif mn in ("AND", "ANDI", "OR", "ORI", "XOR", "XORI", "NOT"):
            if mn == "AND":
                R[f_rd] = s32(R[f_rs] & R[f_rt])
            elif mn == "ANDI":
                R[f_rd] = s32(R[f_rs] & (simm & 0xFFFF))
            elif mn == "OR":
                R[f_rd] = s32(R[f_rs] | R[f_rt])
            elif mn == "ORI":
                R[f_rd] = s32(R[f_rs] | (simm & 0xFFFF))
            elif mn == "XOR":
                R[f_rd] = s32(R[f_rs] ^ R[f_rt])
            elif mn == "XORI":
                R[f_rd] = s32(R[f_rs] ^ (simm & 0xFFFF))
            else:
                R[f_rd] = s32(~R[f_rs])
            self._set_zn(R[f_rd])
            self._clear_cv()
        elif mn in ("SHL", "SHLI"):
            s = (R[f_rt] & 31) if mn == "SHL" else (imm_raw & 31)
            self.c = ((u32(R[f_rs]) >> (32 - s)) & 1) == 1 if s > 0 else False
            R[f_rd] = s32(R[f_rs] << s)
            self._set_zn(R[f_rd])
            self.v = False
        elif mn in ("SHR", "SHRI"):
            s = (R[f_rt] & 31) if mn == "SHR" else (imm_raw & 31)
            self.c = ((u32(R[f_rs]) >> (s - 1)) & 1) == 1 if s > 0 else False
            R[f_rd] = s32(u32(R[f_rs]) >> s)
            self._set_zn(R[f_rd])
            self.v = False
        elif mn in ("SAR", "SARI"):
            s = (R[f_rt] & 31) if mn == "SAR" else (imm_raw & 31)
            self.c = ((R[f_rs] >> (s - 1)) & 1) == 1 if s > 0 else False
            R[f_rd] = s32(R[f_rs] >> s)
            self._set_zn(R[f_rd])
            self.v = False
        elif mn == "ROL":
            s = R[f_rt] & 31
            x = u32(R[f_rs])
            R[f_rd] = s32(x) if s == 0 else s32((x << s) | (x >> (32 - s)))
            self._set_zn(R[f_rd])
            self._clear_cv()
        elif mn == "ROR":
            s = R[f_rt] & 31
            x = u32(R[f_rs])
            R[f_rd] = s32(x) if s == 0 else s32((x >> s) | (x << (32 - s)))
            self._set_zn(R[f_rd])
            self._clear_cv()

        # ---- compare ----
        elif mn == "CMP":
            self._sub_flags(R[f_rs], R[f_rt])
        elif mn == "CMPI":
            self._sub_flags(R[f_rs], simm)
        elif mn == "TST":
            r = R[f_rs] & R[f_rt]
            self.z = r == 0
            self._clear_cv()

        # ---- branches ----
        elif mn == "JMP":
            self.pc = imm_raw & self.mem_addr_max
        elif mn == "JZ":
            if self.z:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JNZ":
            if not self.z:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JGT":
            if (self.n == self.v) and not self.z:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JLT":
            if self.n != self.v:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JGE":
            if self.n == self.v:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JLE":
            if (self.n != self.v) or self.z:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JCN":
            if self.c:
                self.pc = imm_raw & self.mem_addr_max
        elif mn == "JNC":
            if not self.c:
                self.pc = imm_raw & self.mem_addr_max

        # ---- control ----
        elif mn == "CALL":
            R[14] = self.pc
            self.pc = imm_raw & self.mem_addr_max
        elif mn == "RET":
            self.pc = R[14] & self.mem_addr_max
        elif mn == "NOP":
            pass
        elif mn == "HALT":
            self.state = "halted"
            self.exit_code = imm_raw & 0xFFFF
            self.cycle += d.cycles
            self.ereg += d.nano_joules
            self.instr_retired += 1
            return {"pc": info["pc"], "opcode": opcode, "cycles": d.cycles, "retired": True}
        elif mn == "BRK":
            self.state = "breakpoint"
            self.cycle += d.cycles
            self.ereg += d.nano_joules
            self.instr_retired += 1
            return {"pc": info["pc"], "opcode": opcode, "cycles": d.cycles, "retired": True}
        elif mn == "SLEEP":
            n = imm_raw & 0xFFFF
            self.cycle += n
            self.ereg += n * MACHINE["sleep_nano_joules"]
            self.instr_retired += 1
            return {"pc": info["pc"], "opcode": opcode, "cycles": n, "retired": True}

        # ---- virtual pins ----
        elif mn == "PINR":
            p = imm_raw & 31
            if p >= self.pins_in_count:
                self._fault_at(pc0, f"Input pin {p} does not exist on this chip (valid: 0..{self.pins_in_count - 1}).")
                return info
            R[f_rd] = (self.pins_in >> p) & 1
        elif mn == "PINW":
            p = imm_raw & 31
            if p >= self.pins_out_count:
                self._fault_at(pc0, f"Output pin {p} does not exist on this chip (valid: 0..{self.pins_out_count - 1}).")
                return info
            if (R[f_rs] & 1) == 1:
                self.pins_out |= 1 << p
            else:
                self.pins_out &= ~(1 << p) & 0xFFFFFFFF
            self.pins_out = u32(self.pins_out)
        elif mn == "PINRB":
            R[f_rd] = s32(self.pins_in)
        elif mn == "PINWB":
            self.pins_out = u32(R[f_rs] & self.pins_out_mask)

        # ---- serial ----
        elif mn == "TXP":
            if len(self._tx) < MACHINE["uart_fifo_depth"]:
                self._tx.append(R[f_rs] & 0xFF)
        elif mn == "RXP":
            if self._rx:
                R[f_rd] = self._rx.pop(0)
                self.z = False
            else:
                R[f_rd] = 0
                self.z = True

        # ---- introspection ----
        elif mn == "RDCY":
            R[f_rd] = s32(self.cycle)
        elif mn == "RDER":
            R[f_rd] = s32(_js_round(self.ereg))

        # ---- the living instruction set ----
        elif mn == "XINS":
            ext = self.extensions.get(xcode) if self.extensions else None
            if ext is None:
                self._fault_at(pc0, f"XINS {xcode}: this chip does not bind extension opcode {xcode}.")
                return info
            result = ext.behavior(R[x_rs], R[x_rt], R[x_rd])
            if result is not None:
                R[x_rd] = s32(result)
            cycles = ext.cycles
            energy = ext.nano_joules

        else:
            self._fault_at(pc0, f"Opcode 0x{opcode:02x} ({mn}) not yet implemented in this core.")
            return info

        self.cycle += cycles
        self.ereg += energy
        self.instr_retired += 1
        info["cycles"] = cycles
        info["retired"] = True
        return info

    # ------------------------------ run --------------------------------

    def run(self, max_instr: int = 2_000_000) -> dict:
        """Run up to max_instr instructions or until the core stops."""
        retired = 0
        while retired < max_instr and self.state == "running":
            info = self.step()
            if not info["retired"]:
                break
            retired += 1
        return {
            "retired": retired,
            "state": self.state,
            "exit": self.exit_code,
            "fault": self.fault,
        }

    def resume_from_breakpoint(self):
        if self.state == "breakpoint":
            self.state = "running"

    # ------------------------------ snapshot ---------------------------

    def snapshot(self) -> dict:
        return {
            "regs": list(self.regs),
            "pc": self.pc,
            "flags": {"z": self.z, "n": self.n, "c": self.c, "v": self.v},
            "cycle": self.cycle,
            "ereg": _js_round(self.ereg * 100) / 100,
            "pins_in": u32(self.pins_in),
            "pins_out": u32(self.pins_out),
            "state": self.state,
            "exit": self.exit_code,
            "fault": self.fault,
            "instr_retired": self.instr_retired,
        }
