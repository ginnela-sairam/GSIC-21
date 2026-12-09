//! AISC-1 "PRAGATI" instruction set tables — the frozen single source of
//! truth for the Rust SDK, mirroring src/lib/gsic/isa-spec.ts exactly.

/// The ISA version stamp (frozen since Iteration 1).
pub const ISA_VERSION: &str = "AISC-1 v1.0 PRAGATI";

/// Machine geometry constants (frozen).
pub const MACHINE: MachineConsts = MachineConsts {
    mem_words: 16384,
    mem_addr_max: 16383,
    num_regs: 16,
    uart_fifo_depth: 1024,
    sleep_nano_joules: 0.1,
};

#[derive(Copy, Clone)]
pub struct MachineConsts {
    pub mem_words: usize,
    pub mem_addr_max: usize,
    pub num_regs: usize,
    pub uart_fifo_depth: usize,
    pub sleep_nano_joules: f64,
}

/// Operand role in canonical assembly order.
#[derive(Copy, Clone, PartialEq, Eq, Debug)]
pub enum Role {
    Rd,
    Rs,
    Rt,
    Imm,
    Addr,
    Pin,
    Xcode,
}

/// Encoding format of one instruction.
#[derive(Copy, Clone, PartialEq, Eq, Debug)]
pub enum Format {
    R,
    I,
    B,
    X,
    S,
}

/// One frozen AISC-1 instruction definition.
#[derive(Copy, Clone)]
pub struct InstructionDef {
    pub mnemonic: &'static str,
    pub opcode: u8,
    pub format: Format,
    pub roles: &'static [Role],
    pub cycles: u32,
    pub nano_joules: u32,
}

const RD: Role = Role::Rd;
const RS: Role = Role::Rs;
const RT: Role = Role::Rt;
const IMM: Role = Role::Imm;
const ADDR: Role = Role::Addr;
const PIN: Role = Role::Pin;
const X: Role = Role::Xcode;

use Format::{R as FR, I as FI, B as FB, X as FX, S as FS};

/// The 60 frozen instructions of AISC-1 v1.0 "PRAGATI".
pub static INSTRUCTIONS: &[InstructionDef] = &[
    InstructionDef { mnemonic: "LDI",   opcode: 0x01, format: FI, roles: &[RD, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "LDIH",  opcode: 0x02, format: FI, roles: &[RD, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "MOV",   opcode: 0x03, format: FR, roles: &[RD, RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "LD",    opcode: 0x04, format: FI, roles: &[RD, RS, IMM], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "ST",    opcode: 0x05, format: FI, roles: &[RS, IMM, RT], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "PSH",   opcode: 0x06, format: FR, roles: &[RS], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "POP",   opcode: 0x07, format: FR, roles: &[RD], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "ADD",   opcode: 0x10, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ADDI",  opcode: 0x11, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SUB",   opcode: 0x12, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SUBI",  opcode: 0x13, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "MUL",   opcode: 0x14, format: FR, roles: &[RD, RS, RT], cycles: 3, nano_joules: 5 },
    InstructionDef { mnemonic: "DIV",   opcode: 0x15, format: FR, roles: &[RD, RS, RT], cycles: 8, nano_joules: 12 },
    InstructionDef { mnemonic: "MOD",   opcode: 0x16, format: FR, roles: &[RD, RS, RT], cycles: 8, nano_joules: 12 },
    InstructionDef { mnemonic: "INC",   opcode: 0x17, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "DEC",   opcode: 0x18, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "NEG",   opcode: 0x19, format: FR, roles: &[RD, RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ABS",   opcode: 0x1A, format: FR, roles: &[RD, RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "AND",   opcode: 0x20, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ANDI",  opcode: 0x21, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "OR",    opcode: 0x22, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ORI",   opcode: 0x23, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "XOR",   opcode: 0x24, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "XORI",  opcode: 0x25, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "NOT",   opcode: 0x26, format: FR, roles: &[RD, RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SHL",   opcode: 0x27, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SHLI",  opcode: 0x28, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SHR",   opcode: 0x29, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SHRI",  opcode: 0x2A, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SAR",   opcode: 0x2B, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SARI",  opcode: 0x2C, format: FI, roles: &[RD, RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ROL",   opcode: 0x2D, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "ROR",   opcode: 0x2E, format: FR, roles: &[RD, RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "CMP",   opcode: 0x30, format: FR, roles: &[RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "CMPI",  opcode: 0x31, format: FI, roles: &[RS, IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "TST",   opcode: 0x32, format: FR, roles: &[RS, RT], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JMP",   opcode: 0x38, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JZ",    opcode: 0x39, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JNZ",   opcode: 0x3A, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JGT",   opcode: 0x3B, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JLT",   opcode: 0x3C, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JGE",   opcode: 0x3D, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JLE",   opcode: 0x3E, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JCN",   opcode: 0x3F, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "JNC",   opcode: 0x40, format: FB, roles: &[ADDR], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "CALL",  opcode: 0x48, format: FB, roles: &[ADDR], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "RET",   opcode: 0x49, format: FS, roles: &[], cycles: 2, nano_joules: 2 },
    InstructionDef { mnemonic: "NOP",   opcode: 0x4A, format: FS, roles: &[], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "HALT",  opcode: 0x4B, format: FI, roles: &[IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "BRK",   opcode: 0x4C, format: FS, roles: &[], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "SLEEP", opcode: 0x4D, format: FI, roles: &[IMM], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "PINR",  opcode: 0x50, format: FI, roles: &[RD, PIN], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "PINW",  opcode: 0x51, format: FI, roles: &[RS, PIN], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "PINRB", opcode: 0x52, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "PINWB", opcode: 0x53, format: FR, roles: &[RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "TXP",   opcode: 0x58, format: FR, roles: &[RS], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "RXP",   opcode: 0x59, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "RDCY",  opcode: 0x60, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "RDER",  opcode: 0x61, format: FR, roles: &[RD], cycles: 1, nano_joules: 1 },
    InstructionDef { mnemonic: "XINS",  opcode: 0x70, format: FX, roles: &[X, RD, RS, RT], cycles: 1, nano_joules: 1 },
];

pub fn by_mnemonic(mn: &str) -> Option<&'static InstructionDef> {
    INSTRUCTIONS.iter().find(|d| d.mnemonic == mn)
}

pub fn by_opcode(op: u8) -> Option<&'static InstructionDef> {
    INSTRUCTIONS.iter().find(|d| d.opcode == op)
}
