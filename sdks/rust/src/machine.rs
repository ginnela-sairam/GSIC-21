//! The AISC-1 golden Machine — the Rust mirror of
//! src/lib/gsic/simulator.ts, bit-exact by the CROSS-LANGUAGE TWIN PROOF.

use crate::isa::{self, MACHINE};

/// The deterministic LCG seed shared by the SENS extension (frozen).
pub const LCG_SEED: u32 = 0x2EC9_11A7;

/// Reflected CRC-8 (poly 0x8C) — the PRAGATI-G1 X0 extension.
pub fn crc8_update(crc: u8, byte: u8) -> u8 {
    let mut crc = crc;
    let mut b = byte;
    for _ in 0..8 {
        let mix = (crc ^ b) & 1;
        crc >>= 1;
        if mix == 1 {
            crc ^= 0x8C;
        }
        b >>= 1;
    }
    crc
}

/// A chip-defined XINS extension (behavioral model).
pub struct Extension {
    pub xcode: u8,
    pub name: &'static str,
    pub cycles: u32,
    pub nano_joules: f64,
    pub behavior: fn(rs: i32, rt: i32, rd: i32, lcg: &mut u32) -> Option<i32>,
}

/// The frozen PRAGATI-G1 demo extension pack (Iteration 1).
pub fn pragati_g1_extensions() -> Vec<Extension> {
    fn sens(rs: i32, rt: i32, _rd: i32, lcg: &mut u32) -> Option<i32> {
        let _ = rs;
        *lcg = lcg.wrapping_mul(1664525).wrapping_add(1013904223);
        let raw = *lcg >> 16;
        let span: i64 = if rt == 0 { 1024 } else { rt as i64 };
        Some((raw as i64 % span) as i32)
    }
    vec![
        Extension { xcode: 0, name: "CRC8", cycles: 1, nano_joules: 2.0, behavior: |rs, rt, _rd, _lcg| Some(crc8_update(rs as u8, rt as u8) as i32) },
        Extension { xcode: 1, name: "SENS", cycles: 2, nano_joules: 3.0, behavior: sens },
        Extension { xcode: 2, name: "PACK", cycles: 1, nano_joules: 1.0, behavior: |rs, rt, _rd, _lcg| Some((((rs as u32 as u64) << 16) | (rt as u32 as u64 & 0xFFFF)) as u32 as i32) },
    ]
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum State {
    Idle,
    Running,
    Halted,
    Fault,
    Breakpoint,
}

/// The deterministic AISC-1 core (Rust golden model).
pub struct Machine {
    pub regs: [i32; 16],
    pub mem: Vec<i32>,
    pub pc: usize,
    pub flags_z: bool,
    pub flags_n: bool,
    pub flags_c: bool,
    pub flags_v: bool,
    pub cycle: i64,
    pub ereg: f64,
    pub pins_in: u32,
    pub pins_out: u32,
    pub state: State,
    pub exit_code: Option<i32>,
    pub fault: Option<String>,
    pub instr_retired: i64,
    tx: Vec<u8>,
    rx: std::collections::VecDeque<u8>,
    lcg: u32,
    extensions: Vec<Extension>,
    pub pins_in_count: usize,
    pub pins_out_count: usize,
    pins_out_mask: u32,
}

impl Default for Machine {
    fn default() -> Self {
        Self::new()
    }
}

impl Machine {
    /// A PRAGATI-G1 geometry machine (32/32 pins, 64 KiB die).
    pub fn new() -> Self {
        Self::with_geometry(16384, 32, 32)
    }

    pub fn with_geometry(mem_words: usize, pins_in: usize, pins_out: usize) -> Self {
        Machine {
            regs: [0; 16],
            mem: vec![0; mem_words],
            pc: 0,
            flags_z: false,
            flags_n: false,
            flags_c: false,
            flags_v: false,
            cycle: 0,
            ereg: 0.0,
            pins_in: 0,
            pins_out: 0,
            state: State::Idle,
            exit_code: None,
            fault: None,
            instr_retired: 0,
            tx: Vec::new(),
            rx: std::collections::VecDeque::new(),
            lcg: LCG_SEED,
            extensions: pragati_g1_extensions(),
            pins_in_count: pins_in,
            pins_out_count: pins_out,
            pins_out_mask: if pins_out >= 32 { u32::MAX } else { (1u32 << pins_out) - 1 },
        }
    }

    pub fn state_name(&self) -> &'static str {
        match self.state {
            State::Idle => "idle",
            State::Running => "running",
            State::Halted => "halted",
            State::Fault => "fault",
            State::Breakpoint => "breakpoint",
        }
    }

    /// Load a program image and reset all architectural state.
    pub fn load(&mut self, image: &[u32], entry_addr: usize) {
        let mem_addr_max = self.mem.len() - 1;
        self.regs = [0; 16];
        self.mem.iter_mut().for_each(|w| *w = 0);
        self.pc = entry_addr & mem_addr_max;
        self.flags_z = false;
        self.flags_n = false;
        self.flags_c = false;
        self.flags_v = false;
        self.cycle = 0;
        self.ereg = 0.0;
        self.pins_in = 0;
        self.pins_out = 0;
        self.tx.clear();
        self.rx.clear();
        self.state = if image.is_empty() { State::Idle } else { State::Running };
        self.exit_code = None;
        self.fault = None;
        self.instr_retired = 0;
        self.lcg = LCG_SEED;
        self.regs[15] = mem_addr_max as i32; // SP convention — top of the die
        for (i, &w) in image.iter().enumerate() {
            if i >= self.mem.len() {
                break;
            }
            self.mem[(entry_addr + i) & mem_addr_max] = w as i32;
        }
    }

    pub fn set_pin(&mut self, pin: usize, on: bool) {
        if pin < self.pins_in_count {
            if on {
                self.pins_in |= 1 << pin;
            } else {
                self.pins_in &= !(1 << pin);
            }
        }
    }

    pub fn feed_rx(&mut self, text: &str) {
        for b in text.bytes() {
            if self.rx.len() >= MACHINE.uart_fifo_depth {
                self.rx.pop_front();
            }
            self.rx.push_back(b);
        }
    }

    pub fn drain_tx_text(&mut self) -> String {
        let out: String = self.tx.iter().map(|&b| b as char).collect();
        self.tx.clear();
        out
    }

    pub fn tx_text(&self) -> String {
        self.tx.iter().map(|&b| b as char).collect()
    }

    fn set_zn(&mut self, v: i32) {
        self.flags_z = v == 0;
        self.flags_n = v < 0;
    }

    fn add_flags(&mut self, a: i32, b: i32) -> i32 {
        let (r, c1) = (a as u32).overflowing_add(b as u32);
        self.flags_c = c1;
        let r = r as i32;
        self.flags_v = (!(a ^ b) & (a ^ r)) & i32::MIN != 0;
        self.set_zn(r);
        r
    }

    fn sub_flags(&mut self, a: i32, b: i32) -> i32 {
        let r = a.wrapping_sub(b);
        self.flags_c = (a as u32) < (b as u32); // borrow
        self.flags_v = ((a ^ b) & (a ^ r)) & i32::MIN != 0;
        self.set_zn(r);
        r
    }

    fn fault_at(&mut self, pc: usize, msg: impl Into<String>) {
        self.state = State::Fault;
        self.fault = Some(msg.into());
        self.pc = pc;
    }

    /// Execute exactly one instruction. Returns true when one retired.
    pub fn step(&mut self) -> bool {
        if self.state != State::Running {
            return false;
        }
        let mem_addr_max = self.mem.len() - 1;
        let word = self.mem[self.pc & mem_addr_max] as u32;
        let opcode = (word >> 24) as u8;
        let pc0 = self.pc;
        self.pc = (self.pc + 1) & mem_addr_max;

        let Some(def) = isa::by_opcode(opcode) else {
            self.fault_at(pc0, format!("Illegal opcode 0x{opcode:02x} at word address {pc0}."));
            return false;
        };

        let f_rd = ((word >> 20) & 0xF) as usize;
        let f_rs = ((word >> 16) & 0xF) as usize;
        let f_rt = ((word >> 12) & 0xF) as usize;
        let imm_raw = word & 0xFFFF;
        let simm = imm_raw as i16 as i32;
        let xcode = ((word >> 20) & 0xF) as u8;
        let x_rd = ((word >> 16) & 0xF) as usize;
        let x_rs = ((word >> 12) & 0xF) as usize;
        let x_rt = ((word >> 8) & 0xF) as usize;

        let mut cycles = def.cycles as i64;
        let mut energy = def.nano_joules as f64;

        macro_rules! reg { ($i:expr) => { self.regs[$i] } }

        let mn = def.mnemonic;
        match mn {
            "LDI" => self.regs[f_rd] = simm,
            "LDIH" => self.regs[f_rd] = (((simm as u32 & 0xFFFF) << 16) | (self.regs[f_rd] as u32 & 0xFFFF)) as i32,
            "MOV" => self.regs[f_rd] = self.regs[f_rs],
            "LD" => {
                let a = reg!(f_rs).wrapping_add(simm);
                if a < 0 || a as usize > mem_addr_max {
                    self.fault_at(pc0, format!("Memory address {a} out of range 0..{mem_addr_max}."));
                    return false;
                }
                self.regs[f_rd] = self.mem[a as usize];
            }
            "ST" => {
                let a = reg!(f_rs).wrapping_add(simm);
                if a < 0 || a as usize > mem_addr_max {
                    self.fault_at(pc0, format!("Memory address {a} out of range 0..{mem_addr_max}."));
                    return false;
                }
                self.mem[a as usize] = self.regs[f_rd];
            }
            "PSH" => {
                let sp = self.regs[15].wrapping_sub(1);
                if sp < 0 {
                    self.fault_at(pc0, "Stack overflow (SP below word 0).");
                    return false;
                }
                self.regs[15] = sp;
                self.mem[sp as usize] = self.regs[f_rs];
            }
            "POP" => {
                let sp = self.regs[15];
                if sp as usize > mem_addr_max {
                    self.fault_at(pc0, "Stack underflow (POP with empty stack).");
                    return false;
                }
                self.regs[f_rd] = self.mem[sp as usize];
                self.regs[15] = sp.wrapping_add(1) & mem_addr_max as i32;
            }
            "ADD" => { let r = self.add_flags(self.regs[f_rs], self.regs[f_rt]); self.regs[f_rd] = r; }
            "ADDI" => { let r = self.add_flags(self.regs[f_rs], simm); self.regs[f_rd] = r; }
            "SUB" => { let r = self.sub_flags(self.regs[f_rs], self.regs[f_rt]); self.regs[f_rd] = r; }
            "SUBI" => { let r = self.sub_flags(self.regs[f_rs], simm); self.regs[f_rd] = r; }
            "MUL" => {
                let r = self.regs[f_rs].wrapping_mul(self.regs[f_rt]);
                self.set_zn(r);
                self.flags_c = false;
                self.flags_v = false;
                self.regs[f_rd] = r;
            }
            "DIV" | "MOD" => {
                let d = self.regs[f_rt];
                if d == 0 {
                    self.fault_at(pc0, if mn == "DIV" { "Division by zero (FAULT)." } else { "Modulo by zero (FAULT)." });
                    return false;
                }
                let r = if mn == "DIV" {
                    let a = self.regs[f_rs] as i64;
                    let b = d as i64;
                    (a / b) as i32
                } else {
                    let a = self.regs[f_rs] as i64;
                    let b = d as i64;
                    (a % b) as i32
                };
                self.set_zn(r);
                self.flags_c = false;
                self.flags_v = false;
                self.regs[f_rd] = r;
            }
            "INC" => { let r = self.add_flags(self.regs[f_rd], 1); self.regs[f_rd] = r; }
            "DEC" => { let r = self.sub_flags(self.regs[f_rd], 1); self.regs[f_rd] = r; }
            "NEG" => { let r = self.sub_flags(0, self.regs[f_rs]); self.regs[f_rd] = r; }
            "ABS" => {
                let v = self.regs[f_rs];
                self.regs[f_rd] = if v < 0 { v.wrapping_neg() } else { v };
                self.set_zn(self.regs[f_rd]);
            }
            "AND" | "ANDI" | "OR" | "ORI" | "XOR" | "XORI" | "NOT" => {
                let a = self.regs[f_rs] as u32;
                let b = match mn {
                    "ANDI" | "ORI" | "XORI" => simm as u32 & 0xFFFF,
                    "NOT" => !a,
                    _ => self.regs[f_rt] as u32,
                };
                let r = match mn {
                    "AND" | "ANDI" => a & b,
                    "OR" | "ORI" => a | b,
                    "XOR" | "XORI" => a ^ b,
                    _ => b, // NOT
                };
                self.regs[f_rd] = r as i32;
                self.set_zn(self.regs[f_rd]);
                self.flags_c = false;
                self.flags_v = false;
            }
            "SHL" | "SHLI" => {
                let s = if mn == "SHL" { (self.regs[f_rt] & 31) as u32 } else { imm_raw & 31 };
                let u = self.regs[f_rs] as u32;
                self.flags_c = if s > 0 { (u >> (32 - s)) & 1 == 1 } else { false };
                self.regs[f_rd] = (u << s) as i32;
                self.set_zn(self.regs[f_rd]);
                self.flags_v = false;
            }
            "SHR" | "SHRI" => {
                let s = if mn == "SHR" { (self.regs[f_rt] & 31) as u32 } else { imm_raw & 31 };
                let u = self.regs[f_rs] as u32;
                self.flags_c = if s > 0 { (u >> (s - 1)) & 1 == 1 } else { false };
                self.regs[f_rd] = (u >> s) as i32;
                self.set_zn(self.regs[f_rd]);
                self.flags_v = false;
            }
            "SAR" | "SARI" => {
                let s = if mn == "SAR" { (self.regs[f_rt] & 31) as u32 } else { imm_raw & 31 };
                let v = self.regs[f_rs];
                self.flags_c = if s > 0 { ((v as u64 >> (s - 1)) & 1) == 1 } else { false };
                self.regs[f_rd] = v >> s;
                self.set_zn(self.regs[f_rd]);
                self.flags_v = false;
            }
            "ROL" => {
                let s = (self.regs[f_rt] & 31) as u32;
                let u = self.regs[f_rs] as u32;
                self.regs[f_rd] = if s == 0 { u as i32 } else { u.rotate_left(s) as i32 };
                self.set_zn(self.regs[f_rd]);
                self.flags_c = false;
                self.flags_v = false;
            }
            "ROR" => {
                let s = (self.regs[f_rt] & 31) as u32;
                let u = self.regs[f_rs] as u32;
                self.regs[f_rd] = if s == 0 { u as i32 } else { u.rotate_right(s) as i32 };
                self.set_zn(self.regs[f_rd]);
                self.flags_c = false;
                self.flags_v = false;
            }
            "CMP" => { self.sub_flags(self.regs[f_rs], self.regs[f_rt]); }
            "CMPI" => { self.sub_flags(self.regs[f_rs], simm); }
            "TST" => {
                self.flags_z = self.regs[f_rs] & self.regs[f_rt] == 0;
                self.flags_c = false;
                self.flags_v = false;
            }
            "JMP" => self.pc = (imm_raw & mem_addr_max as u32) as usize,
            "JZ" => if self.flags_z { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JNZ" => if !self.flags_z { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JGT" => if (self.flags_n == self.flags_v) && !self.flags_z { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JLT" => if self.flags_n != self.flags_v { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JGE" => if self.flags_n == self.flags_v { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JLE" => if (self.flags_n != self.flags_v) || self.flags_z { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JCN" => if self.flags_c { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "JNC" => if !self.flags_c { self.pc = (imm_raw & mem_addr_max as u32) as usize; },
            "CALL" => {
                self.regs[14] = self.pc as i32;
                self.pc = (imm_raw & mem_addr_max as u32) as usize;
            }
            "RET" => self.pc = (self.regs[14] as u32 & mem_addr_max as u32) as usize,
            "NOP" => {}
            "HALT" => {
                self.state = State::Halted;
                self.exit_code = Some((imm_raw & 0xFFFF) as i32);
                self.cycle += def.cycles as i64;
                self.ereg += def.nano_joules as f64;
                self.instr_retired += 1;
                return true;
            }
            "BRK" => {
                self.state = State::Breakpoint;
                self.cycle += def.cycles as i64;
                self.ereg += def.nano_joules as f64;
                self.instr_retired += 1;
                return true;
            }
            "SLEEP" => {
                let n = (imm_raw & 0xFFFF) as i64;
                self.cycle += n;
                self.ereg += n as f64 * MACHINE.sleep_nano_joules;
                self.instr_retired += 1;
                return true;
            }
            "PINR" => {
                let p = (imm_raw & 31) as usize;
                if p >= self.pins_in_count {
                    self.fault_at(pc0, format!("Input pin {p} does not exist on this chip (valid: 0..{}).", self.pins_in_count - 1));
                    return false;
                }
                self.regs[f_rd] = ((self.pins_in >> p) & 1) as i32;
            }
            "PINW" => {
                let p = (imm_raw & 31) as usize;
                if p >= self.pins_out_count {
                    self.fault_at(pc0, format!("Output pin {p} does not exist on this chip (valid: 0..{}).", self.pins_out_count - 1));
                    return false;
                }
                if self.regs[f_rs] & 1 == 1 {
                    self.pins_out |= 1 << p;
                } else {
                    self.pins_out &= !(1 << p);
                }
            }
            "PINRB" => self.regs[f_rd] = self.pins_in as i32,
            "PINWB" => self.pins_out = (self.regs[f_rs] as u32) & self.pins_out_mask,
            "TXP" => {
                if self.tx.len() < MACHINE.uart_fifo_depth {
                    self.tx.push((self.regs[f_rs] & 0xFF) as u8);
                }
            }
            "RXP" => {
                if let Some(b) = self.rx.pop_front() {
                    self.regs[f_rd] = b as i32;
                    self.flags_z = false;
                } else {
                    self.regs[f_rd] = 0;
                    self.flags_z = true;
                }
            }
            "RDCY" => self.regs[f_rd] = self.cycle as i32,
            "RDER" => self.regs[f_rd] = (self.ereg + 0.5).floor() as i32,
            "XINS" => {
                let Some(ext) = self.extensions.iter().find(|e| e.xcode == xcode) else {
                    self.fault_at(pc0, format!("XINS {xcode}: this chip does not bind extension opcode {xcode}."));
                    return false;
                };
                let rs = self.regs[x_rs];
                let rt = self.regs[x_rt];
                let rd = self.regs[x_rd];
                let mut lcg = self.lcg;
                if let Some(v) = (ext.behavior)(rs, rt, rd, &mut lcg) {
                    self.regs[x_rd] = v;
                }
                self.lcg = lcg;
                cycles = ext.cycles as i64;
                energy = ext.nano_joules;
            }
            _ => {
                self.fault_at(pc0, "Instruction not implemented in this core.");
                return false;
            }
        }

        self.cycle += cycles;
        self.ereg += energy;
        self.instr_retired += 1;
        true
    }

    /// Run up to max_instr instructions or until the core stops.
    pub fn run(&mut self, max_instr: i64) -> i64 {
        let mut retired = 0;
        while retired < max_instr && self.state == State::Running {
            if !self.step() {
                break;
            }
            retired += 1;
        }
        retired
    }
}
