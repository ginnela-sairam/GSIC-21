//! # gsic21 — the official GSIC-21 Rust SDK (Iteration 19 · INDUSTRY)
//!
//! Same chip, same determinism, Rust or datacenter.
//!
//! The Rust golden Machine is bit-exact with the TypeScript Machine
//! (`src/lib/gsic/simulator.ts`) and the Python / C Machines in `sdks/` —
//! the CROSS-LANGUAGE TWIN PROOF: same program, same image, same CYCLE,
//! same EREG, same TX bytes, same exit code, forever.
//!
//! Scope, honestly: the frozen AISC-1 base ISA plus the PRAGATI-G1
//! built-in extension pack (CRC8 / SENS / PACK). GSL-defined chips run
//! server-side over GSP-1 or in the Foundry.
//!
//! ```no_run
//! use gsic21::{assemble, Machine};
//!
//! let asm = assemble("LDI R1, 41\nADDI R1, R1, 1\nTXP R1\nHALT 0\n").unwrap();
//! let mut m = Machine::new();
//! m.load(&asm.image, asm.entry_addr);
//! m.run(1_000_000);
//! assert_eq!(m.drain_tx_text(), "*");
//! assert_eq!(m.exit_code, Some(0));
//! ```
//!
//! Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
//! License : Apache-2.0 (Open source, free for all humanity)

pub mod isa;
pub mod assembler;
pub mod machine;

pub use isa::{MACHINE, ISA_VERSION, INSTRUCTIONS};
pub use assembler::{assemble, assemble_with_exts, AsmResult};
pub use machine::{Machine, Extension, crc8_update};

/// The SDK tool stamp carried in the frozen JSON twin contract.
pub const SDK_TOOL: &str = "gsic21-rust/1.10.0";

/// Run a GASM program through assemble + machine and return the FROZEN
/// JSON twin contract (identical shape to the Python and C SDKs):
/// tool/ok/image/entry/state/exit/cycles/ereg/retired/tx/regs/pinsOut/fault.
pub fn run_json(source: &str, feed: Option<&str>) -> String {
    let asm = match assemble(source) {
        Ok(a) => a,
        Err(errors) => {
            let msgs: Vec<String> = errors.iter().map(|e| format!("\"line {}: {}\"", e.line, e.message)).collect();
            return format!("{{\"tool\":\"{}\",\"ok\":false,\"errors\":[{}]}}", SDK_TOOL, msgs.join(","));
        }
    };
    let mut m = Machine::new();
    m.load(&asm.image, asm.entry_addr);
    if let Some(f) = feed {
        m.feed_rx(f);
    }
    m.run(2_000_000);

    let image: Vec<String> = asm.image.iter().map(|w| format!("\"{:08x}\"", w)).collect();
    let regs: Vec<String> = m.regs.iter().map(|r| r.to_string()).collect();
    let exit = match m.exit_code {
        Some(e) => e.to_string(),
        None => "null".to_string(),
    };
    let fault = match &m.fault {
        Some(f) => format!("\"{}\"", json_escape(f)),
        None => "null".to_string(),
    };
    let ereg2 = (m.ereg * 100.0 + 0.5).floor() / 100.0; // JS Math.round(x*100)/100
    format!(
        "{{\"tool\":\"{}\",\"ok\":true,\"image\":[{}],\"entry\":{},\"state\":\"{}\",\"exit\":{},\
         \"cycles\":{},\"ereg\":{:.2},\"retired\":{},\"tx\":\"{}\",\"regs\":[{}],\"pinsOut\":{},\"fault\":{}}}",
        SDK_TOOL,
        image.join(","),
        asm.entry_addr,
        m.state_name(),
        exit,
        m.cycle,
        ereg2,
        m.instr_retired,
        json_escape(&m.tx_text()),
        regs.join(","),
        m.pins_out,
        fault,
    )
}

fn json_escape(s: &str) -> String {
    let mut out = String::with_capacity(s.len() + 8);
    for c in s.chars() {
        match c {
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            '\r' => out.push_str("\\r"),
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out
}
