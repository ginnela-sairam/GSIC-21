//! GASM assembler — the Rust mirror of src/lib/gsic/assembler.ts.
//! Two passes: layout + symbols, then encode. Encoding is bit-identical
//! to the TypeScript assembler for every legal program.

use std::collections::HashMap;
use crate::isa::{self, Format, InstructionDef, MACHINE, Role};

#[derive(Debug, Clone)]
pub struct AsmError {
    pub line: usize,
    pub message: String,
}

pub struct AsmResult {
    pub image: Vec<u32>,
    pub entry_addr: usize,
    pub symbols: HashMap<String, usize>,
}

fn strip_comment(src: &str) -> &str {
    let bytes = src.as_bytes();
    let mut in_char = false;
    for (i, &b) in bytes.iter().enumerate() {
        let c = b as char;
        if c == '\'' {
            in_char = !in_char;
            continue;
        }
        if !in_char && c == ';' {
            return &src[..i];
        }
        if !in_char && c == '/' && i + 1 < bytes.len() && bytes[i + 1] == b'/' {
            return &src[..i];
        }
    }
    src
}

fn parse_number(tok: &str) -> Option<i64> {
    if tok.is_empty() {
        return None;
    }
    let b = tok.as_bytes();
    if b.len() >= 3 && b[0] == b'\'' && b[b.len() - 1] == b'\'' {
        let inner = &tok[1..tok.len() - 1];
        let mut chars = inner.chars();
        let first = chars.next()?;
        if first == '\\' {
            return match chars.next()? {
                'n' => Some(10),
                't' => Some(9),
                'r' => Some(13),
                '\\' => Some(92),
                '0' => Some(0),
                _ => None,
            };
        }
        if inner.chars().count() == 1 {
            return Some(first as i64);
        }
        return None;
    }
    let (neg, body) = if let Some(rest) = tok.strip_prefix('-') {
        (true, rest)
    } else {
        (false, tok)
    };
    if body.is_empty() {
        return None;
    }
    let v = if let Some(hex) = body.strip_prefix("0x").or_else(|| body.strip_prefix("0X")) {
        if hex.is_empty() || !hex.chars().all(|c| c.is_ascii_hexdigit()) {
            return None;
        }
        u64::from_str_radix(hex, 16).ok()?
    } else if let Some(bin) = body.strip_prefix("0b").or_else(|| body.strip_prefix("0B")) {
        if bin.is_empty() || !bin.chars().all(|c| c == '0' || c == '1') {
            return None;
        }
        u64::from_str_radix(bin, 2).ok()?
    } else {
        if !body.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        body.parse::<u64>().ok()?
    };
    if v > 0xFFFF_FFFF {
        return None;
    }
    Some(if neg { -(v as i64) } else { v as i64 })
}

fn split_operands(s: &str) -> Vec<String> {
    let mut parts = Vec::new();
    let mut cur = String::new();
    let mut in_char = false;
    for c in s.chars() {
        if c == '\'' {
            in_char = !in_char;
            cur.push(c);
            continue;
        }
        if c == ',' && !in_char {
            let t = cur.trim().to_string();
            if !t.is_empty() {
                parts.push(t);
            }
            cur.clear();
            continue;
        }
        cur.push(c);
    }
    let t = cur.trim().to_string();
    if !t.is_empty() {
        parts.push(t);
    }
    parts
}

#[derive(Clone, Debug)]
enum OpTok {
    Reg(usize),
    Num(i64),
    Ident(String),
    Str(String),
    Bad(String),
}

fn parse_operand(tok: &str) -> OpTok {
    let up = tok.to_ascii_uppercase();
    if let Some(r) = up.strip_prefix('R') {
        if !r.is_empty() && r.chars().all(|c| c.is_ascii_digit()) {
            if let Ok(v) = r.parse::<usize>() {
                if v <= 15 {
                    return OpTok::Reg(v);
                }
            }
        }
    }
    if let Some(n) = parse_number(tok) {
        return OpTok::Num(n);
    }
    let is_ident = tok.chars().next().map(|c| c.is_ascii_alphabetic() || c == '_').unwrap_or(false)
        && tok.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
    if is_ident {
        return OpTok::Ident(tok.to_string());
    }
    if tok.len() >= 2 && tok.starts_with('"') && tok.ends_with('"') {
        return OpTok::Str(tok.to_string());
    }
    OpTok::Bad(tok.to_string())
}

#[derive(Clone)]
enum Slot {
    Instr { addr: usize, line: usize, def: &'static InstructionDef, ops: Vec<OpTok> },
    Word { addr: usize, value: u32 },
    Str { addr: usize, bytes: Vec<u8> },
    Space { addr: usize, count: usize },
}

/// Assemble GASM source into an image (base ISA + numeric XINS slots).
pub fn assemble(source: &str) -> Result<AsmResult, Vec<AsmError>> {
    assemble_with_exts(source, &[])
}

/// Assemble with a symbolic extension table (XINS MULH, …).
pub fn assemble_with_exts(source: &str, exts: &[(&str, u8)]) -> Result<AsmResult, Vec<AsmError>> {
    let mut errors: Vec<AsmError> = Vec::new();
    let mut symbols: HashMap<String, usize> = HashMap::new();
    let mut constants: HashMap<String, i64> = HashMap::new();
    let mut strings: HashMap<String, usize> = HashMap::new();
    let mut slots: Vec<Slot> = Vec::new();
    let mut addr: usize = 0;
    let mut min_addr: i64 = -1;
    let ext_map: HashMap<&str, u8> = exts.iter().copied().collect();

    let mut parsed_lines: Vec<(usize, Option<String>, Option<String>, Vec<OpTok>)> = Vec::new();

    for (idx, raw) in source.split('\n').enumerate() {
        let line_no = idx + 1;
        let mut text = strip_comment(raw).trim().to_string();
        if text.is_empty() {
            continue;
        }

        // normalize memory-operand forms
        if let Some(lb) = text.find('[') {
            if !text[..lb].starts_with('[') {
                if let Some(rb) = text.find(']') {
                    let head = &text[..lb];
                    let inner = text[lb + 1..rb].trim().to_string();
                    let tail = &text[rb + 1..];
                    if let Some(comma) = tail.find(',') {
                        let mn = head.trim().to_string();
                        let rest = tail[comma + 1..].trim().to_string();
                        text = format!("{} {}, {}", mn, inner, rest);
                    } else if tail.trim().is_empty() {
                        // Form B: MNEM op, [inner] — head still holds "MNEM op"
                        if let Some(c) = head.find(',') {
                            let mn = head[..c].trim().to_string();
                            let op0 = head[c + 1..].trim().to_string();
                            text = format!("{} {}, {}", mn, op0, inner);
                        }
                    }
                }
            }
        }

        // label
        let mut label: Option<String> = None;
        let mut rest = text.as_str();
        if let Some(colon) = rest.find(':') {
            let candidate = &rest[..colon];
            let is_ident = candidate.chars().next().map(|c| c.is_ascii_alphabetic() || c == '_').unwrap_or(false)
                && candidate.chars().all(|c| c.is_ascii_alphanumeric() || c == '_');
            if is_ident {
                label = Some(candidate.to_string());
                rest = rest[colon + 1..].trim();
            }
        }
        if rest.is_empty() {
            if let Some(l) = label {
                symbols.insert(l, addr);
            }
            continue;
        }

        // mnemonic + operands
        let mut parts = rest.splitn(2, char::is_whitespace);
        let mnemonic_raw = parts.next().unwrap_or("").to_string();
        let operand_text = parts.next().unwrap_or("").trim();
        let mnemonic = mnemonic_raw.to_ascii_uppercase();

        let ops: Vec<OpTok> = split_operands(operand_text).iter().map(|t| parse_operand(t)).collect();

        if let Some(l) = &label {
            symbols.insert(l.clone(), addr);
        }

        match mnemonic.as_str() {
            ".ORG" => {
                let v = match ops.first() {
                    Some(OpTok::Num(n)) => Some(*n),
                    Some(OpTok::Ident(id)) => constants.get(id).copied(),
                    _ => None,
                };
                match v {
                    Some(v) if (0..=MACHINE.mem_addr_max as i64).contains(&v) => {
                        if min_addr >= 0 && (v as usize) < addr {
                            errors.push(AsmError { line: line_no, message: format!(".org {v} overlaps previous section (next free is {addr}).") });
                        } else {
                            addr = v as usize;
                        }
                    }
                    _ => errors.push(AsmError { line: line_no, message: ".org needs a word address between 0 and 16383.".into() }),
                }
                continue;
            }
            ".EQU" => {
                let name = match ops.first() {
                    Some(OpTok::Ident(id)) => Some(id.clone()),
                    _ => None,
                };
                let value = match ops.get(1) {
                    Some(OpTok::Num(n)) => Some(*n),
                    Some(OpTok::Ident(id)) => constants.get(id).copied(),
                    _ => None,
                };
                match (name, value) {
                    (Some(n), Some(v)) => { constants.insert(n, v); }
                    _ => errors.push(AsmError { line: line_no, message: ".equ needs a name and a numeric value:  .equ NAME, 42".into() }),
                }
                continue;
            }
            _ => {}
        }

        if min_addr < 0 {
            min_addr = addr as i64;
        }

        match mnemonic.as_str() {
            ".WORD" => {
                if ops.is_empty() {
                    errors.push(AsmError { line: line_no, message: ".word needs at least one value.".into() });
                    continue;
                }
                for op in &ops {
                    let v = match op {
                        OpTok::Num(n) => Some(*n),
                        OpTok::Ident(id) => constants.get(id).copied(),
                        _ => None,
                    };
                    let Some(v) = v else {
                        errors.push(AsmError { line: line_no, message: "Unknown symbol in .word.".into() });
                        continue;
                    };
                    if !(-2147483648..=4294967295).contains(&v) {
                        errors.push(AsmError { line: line_no, message: ".word value out of 32-bit range.".into() });
                        continue;
                    }
                    slots.push(Slot::Word { addr, value: v as u32 });
                    addr += 1;
                }
                continue;
            }
            ".STRING" => {
                let quoted = ops.iter().find_map(|o| match o {
                    OpTok::Str(s) => Some(s.clone()),
                    _ => None,
                });
                match quoted {
                    Some(q) => {
                        let text_inner = unescape(&q[1..q.len() - 1]);
                        let mut bytes: Vec<u8> = text_inner.bytes().collect();
                        bytes.push(0);
                        while bytes.len() % 4 != 0 {
                            bytes.push(0);
                        }
                        let words = bytes.len() / 4;
                        strings.insert(format!("__str:{}", q), addr);
                        slots.push(Slot::Str { addr, bytes });
                        addr += words;
                    }
                    None => errors.push(AsmError { line: line_no, message: ".string needs a double-quoted string.".into() }),
                }
                continue;
            }
            ".SPACE" => {
                let v = match ops.first() {
                    Some(OpTok::Num(n)) => Some(*n),
                    Some(OpTok::Ident(id)) => constants.get(id).copied(),
                    _ => None,
                };
                match v {
                    Some(v) if v >= 0 => {
                        slots.push(Slot::Space { addr, count: v as usize });
                        addr += v as usize;
                    }
                    _ => errors.push(AsmError { line: line_no, message: ".space needs a non-negative word count.".into() }),
                }
                continue;
            }
            _ => {}
        }

        let Some(def) = isa::by_mnemonic(&mnemonic) else {
            errors.push(AsmError { line: line_no, message: format!("Unknown instruction or directive '{mnemonic}'.") });
            continue;
        };
        if ops.len() != def.roles.len() {
            errors.push(AsmError { line: line_no, message: format!("{} expects {} operand(s), got {}.", def.mnemonic, def.roles.len(), ops.len()) });
            continue;
        }
        parsed_lines.push((line_no, label.clone(), Some(mnemonic.clone()), ops.clone()));
        slots.push(Slot::Instr { addr, line: line_no, def, ops });
        addr += 1;

        if addr > MACHINE.mem_addr_max + 1 {
            errors.push(AsmError { line: line_no, message: format!("Program exceeds cloud-die memory ({} words).", MACHINE.mem_words) });
            break;
        }
    }
    let _ = parsed_lines; // (diagnostics reserved)

    if !errors.is_empty() {
        return Err(errors);
    }

    let entry_addr = if min_addr < 0 { 0 } else { min_addr as usize };

    // pass 2: encode
    let mut image: Vec<u32> = Vec::new();
    let mut touched: usize = 0;
    let emit = |image: &mut Vec<u32>, a: usize, w: u32, touched: &mut usize| {
        let idx = a - entry_addr;
        while image.len() <= idx {
            image.push(0);
        }
        image[idx] = w;
        if idx + 1 > *touched {
            *touched = idx + 1;
        }
    };

    let mut resolve = |op: &OpTok, line: usize, addr_ptr: &mut usize, slots: &mut Vec<Slot>, strings: &mut HashMap<String, usize>, errors: &mut Vec<AsmError>| -> Option<i64> {
        match op {
            OpTok::Num(n) => Some(*n),
            OpTok::Str(q) => {
                let key = format!("__str:{}", q);
                if let Some(a) = strings.get(&key) {
                    return Some(*a as i64);
                }
                let text_inner = unescape(&q[1..q.len() - 1]);
                let mut bytes: Vec<u8> = text_inner.bytes().collect();
                bytes.push(0);
                while bytes.len() % 4 != 0 {
                    bytes.push(0);
                }
                let words = bytes.len() / 4;
                let a = *addr_ptr;
                strings.insert(key, a);
                slots.push(Slot::Str { addr: a, bytes });
                *addr_ptr += words;
                Some(a as i64)
            }
            OpTok::Ident(id) => {
                if let Some(a) = symbols.get(id) {
                    return Some(*a as i64);
                }
                if let Some(v) = constants.get(id) {
                    return Some(*v);
                }
                errors.push(AsmError { line, message: format!("Undefined symbol '{id}'.") });
                None
            }
            OpTok::Reg(r) => Some(*r as i64),
            OpTok::Bad(t) => {
                errors.push(AsmError { line, message: format!("Unreadable operand '{t}'.") });
                None
            }
        }
    };

    let mut i = 0;
    while i < slots.len() {
        let slot = slots[i].clone();
        match slot {
            Slot::Instr { addr: a, line, def, ops } => {
                if let Some(word) = encode(def, &ops, line, &mut resolve, &mut addr, &mut slots, &mut strings, &mut errors, &ext_map) {
                    emit(&mut image, a, word, &mut touched);
                }
            }
            Slot::Word { addr: a, value } => emit(&mut image, a, value, &mut touched),
            Slot::Str { addr: a, bytes } => {
                for (w, chunk) in bytes.chunks(4).enumerate() {
                    let word = chunk[0] as u32
                        | (chunk[1] as u32) << 8
                        | (chunk[2] as u32) << 16
                        | (chunk[3] as u32) << 24;
                    emit(&mut image, a + w, word, &mut touched);
                }
            }
            Slot::Space { addr: a, count } => {
                for w in 0..count {
                    emit(&mut image, a + w, 0, &mut touched);
                }
            }
        }
        i += 1;
    }

    if !errors.is_empty() {
        return Err(errors);
    }
    if image.is_empty() {
        return Err(vec![AsmError { line: 1, message: "Program is empty.".into() }]);
    }

    Ok(AsmResult { image, entry_addr, symbols })
}

fn unescape(s: &str) -> String {
    let mut out = String::new();
    let mut chars = s.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '\\' {
            match chars.next() {
                Some('n') => out.push('\n'),
                Some('t') => out.push('\t'),
                Some('"') => out.push('"'),
                Some('\\') => out.push('\\'),
                Some(other) => out.push(other),
                None => {}
            }
        } else {
            out.push(c);
        }
    }
    out
}

#[allow(clippy::too_many_arguments)]
fn parse_imm<F>(
    op: &OpTok,
    line: usize,
    resolve: &mut F,
    addr: &mut usize,
    slots: &mut Vec<Slot>,
    strings: &mut HashMap<String, usize>,
    errors: &mut Vec<AsmError>,
) -> Option<u32>
where
    F: FnMut(&OpTok, usize, &mut usize, &mut Vec<Slot>, &mut HashMap<String, usize>, &mut Vec<AsmError>) -> Option<i64>,
{
    let v = resolve(op, line, addr, slots, strings, errors)?;
    if !(-32768..=65535).contains(&v) {
        errors.push(AsmError { line, message: "Immediate out of 16-bit range (-32768..65535). Use LDI + LDIH.".into() });
        return None;
    }
    Some((v as u16) as u32)
}

#[allow(clippy::too_many_arguments)]
fn encode<F>(
    def: &'static InstructionDef,
    ops: &[OpTok],
    line: usize,
    resolve: &mut F,
    addr: &mut usize,
    slots: &mut Vec<Slot>,
    strings: &mut HashMap<String, usize>,
    errors: &mut Vec<AsmError>,
    ext_map: &HashMap<&str, u8>,
) -> Option<u32>
where
    F: FnMut(&OpTok, usize, &mut usize, &mut Vec<Slot>, &mut HashMap<String, usize>, &mut Vec<AsmError>) -> Option<i64>,
{
    let base = (def.opcode as u32) << 24;
    let mut rd = 0usize;
    let mut rs = 0usize;
    let mut rt = 0usize;
    let imm: u32;

    let reg_of = |op: &OpTok, errors: &mut Vec<AsmError>| -> usize {
        match op {
            OpTok::Reg(r) => *r,
            other => {
                errors.push(AsmError { line, message: format!("Expected a register (R0..R15), got '{other:?}'.") });
                0
            }
        }
    };

    match def.format {
        Format::R => {
            for (i, role) in def.roles.iter().enumerate() {
                let r = reg_of(&ops[i], errors);
                match role {
                    Role::Rd => rd = r,
                    Role::Rs => rs = r,
                    Role::Rt => rt = r,
                    _ => {}
                }
            }
            Some(base | ((rd as u32) << 20) | ((rs as u32) << 16) | ((rt as u32) << 12))
        }
        Format::I => {
            if def.mnemonic == "ST" {
                rs = reg_of(&ops[0], errors);
                imm = parse_imm(&ops[1], line, resolve, addr, slots, strings, errors)?;
                rd = reg_of(&ops[2], errors); // source register lives in the rd field
            } else if def.mnemonic == "CMPI" {
                rs = reg_of(&ops[0], errors);
                imm = parse_imm(&ops[1], line, resolve, addr, slots, strings, errors)?;
            } else if def.roles.len() == 2 && def.roles[1] == Role::Pin {
                if def.roles[0] == Role::Rd {
                    rd = reg_of(&ops[0], errors);
                } else {
                    rs = reg_of(&ops[0], errors);
                }
                let v = resolve(&ops[1], line, addr, slots, strings, errors)?;
                if !(0..=31).contains(&v) {
                    errors.push(AsmError { line, message: "Pin index must be 0..31.".into() });
                    return None;
                }
                imm = v as u32;
            } else if def.roles.len() == 2 && def.roles[1] == Role::Imm {
                rd = reg_of(&ops[0], errors);
                imm = parse_imm(&ops[1], line, resolve, addr, slots, strings, errors)?;
            } else if def.roles.len() == 1 {
                imm = parse_imm(&ops[0], line, resolve, addr, slots, strings, errors)?;
            } else {
                rd = reg_of(&ops[0], errors);
                rs = reg_of(&ops[1], errors);
                imm = parse_imm(&ops[2], line, resolve, addr, slots, strings, errors)?;
            }
            Some(base | ((rd as u32) << 20) | ((rs as u32) << 16) | imm)
        }
        Format::B => {
            let v = resolve(&ops[0], line, addr, slots, strings, errors)?;
            if !(0..=MACHINE.mem_addr_max as i64).contains(&v) {
                errors.push(AsmError { line, message: "Address outside 0..16383.".into() });
                return None;
            }
            Some(base | v as u32)
        }
        Format::X => {
            let x = match &ops[0] {
                OpTok::Ident(id) => match ext_map.get(id.as_str()) {
                    Some(slot) => *slot as u32,
                    None => {
                        errors.push(AsmError { line, message: format!("Unknown extension '{id}'.") });
                        return None;
                    }
                },
                other => {
                    let v = resolve(other, line, addr, slots, strings, errors)?;
                    if !(0..=15).contains(&v) {
                        errors.push(AsmError { line, message: "Extension opcode must be 0..15.".into() });
                        return None;
                    }
                    v as u32
                }
            };
            rd = reg_of(&ops[1], errors);
            rs = reg_of(&ops[2], errors);
            rt = reg_of(&ops[3], errors);
            Some(base | (x << 20) | ((rd as u32) << 16) | ((rs as u32) << 12) | ((rt as u32) << 8))
        }
        Format::S => Some(base),
    }
}

/// Disassemble a single 32-bit AISC-1 machine word into canonical GASM syntax.
pub fn disassemble_word(word: u32) -> String {
    let opcode = (word >> 24) as u8;
    let Some(def) = isa::by_opcode(opcode) else {
        return format!(".word 0x{word:08x}");
    };
    let rd = (word >> 20) & 0xF;
    let rs = (word >> 16) & 0xF;
    let rt = (word >> 12) & 0xF;
    let imm_u = word & 0xFFFF;
    let imm_s = imm_u as i16 as i32;
    match def.format {
        Format::S => def.mnemonic.to_string(),
        Format::B => format!("{} 0x{:04x}", def.mnemonic, imm_u),
        Format::X => {
            let x = (word >> 20) & 0xF;
            let xrd = (word >> 16) & 0xF;
            let xrs = (word >> 12) & 0xF;
            let xrt = (word >> 8) & 0xF;
            format!("{} {}, R{}, R{}, R{}", def.mnemonic, x, xrd, xrs, xrt)
        }
        Format::R => {
            let mut parts: Vec<String> = Vec::new();
            for role in def.roles {
                match role {
                    Role::Rd => parts.push(format!("R{rd}")),
                    Role::Rs => parts.push(format!("R{rs}")),
                    Role::Rt => parts.push(format!("R{rt}")),
                    _ => {}
                }
            }
            if parts.is_empty() {
                def.mnemonic.to_string()
            } else {
                format!("{} {}", def.mnemonic, parts.join(", "))
            }
        }
        Format::I => {
            if def.mnemonic == "ST" {
                format!("ST [R{rs}, {imm_s}], R{rd}")
            } else if def.mnemonic == "LD" {
                format!("LD R{rd}, [R{rs}, {imm_s}]")
            } else if def.mnemonic == "CMPI" {
                format!("CMPI R{rs}, {imm_s}")
            } else if def.roles.len() == 2 && def.roles[1] == Role::Pin {
                let r = if def.roles[0] == Role::Rd { rd } else { rs };
                format!("{} R{}, {}", def.mnemonic, r, imm_u & 31)
            } else if def.roles.len() == 2 && def.roles[1] == Role::Imm {
                format!("{} R{}, {}", def.mnemonic, rd, imm_s)
            } else if def.roles.len() == 1 {
                format!("{} {}", def.mnemonic, imm_u)
            } else {
                format!("{} R{}, R{}, {}", def.mnemonic, rd, rs, imm_s)
            }
        }
    }
}
