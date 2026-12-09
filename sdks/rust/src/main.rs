//! gsic21 — the Rust SDK CLI.
//!
//!     gsic21 version
//!     gsic21 asm <file.gasm> [--dis]
//!     gsic21 run <file.gasm> [--feed STR] [--max-cycles N] [--json]

use std::env;
use std::fs;
use std::process::ExitCode;

use gsic21::{assemble, run_json, Machine, SDK_TOOL};
use gsic21::assembler::disassemble_word;

fn main() -> ExitCode {
    let args: Vec<String> = env::args().collect();
    if args.len() < 2 {
        eprintln!("usage: gsic21 <version | asm <file.gasm> | run <file.gasm> [--feed S] [--json]>");
        return ExitCode::from(2);
    }
    match args[1].as_str() {
        "version" | "--version" | "-v" => {
            println!("gsic21-rust 1.10.0 ({})", SDK_TOOL);
            ExitCode::SUCCESS
        }
        "asm" => {
            if args.len() < 3 {
                eprintln!("error: missing file argument for 'asm'");
                return ExitCode::from(2);
            }
            let src = match fs::read_to_string(&args[2]) {
                Ok(s) => s,
                Err(e) => { eprintln!("error: {}: {}", args[2], e); return ExitCode::from(2); }
            };
            let dis = args.iter().any(|a| a == "--dis");
            match assemble(&src) {
                Ok(r) => {
                    for (i, w) in r.image.iter().enumerate() {
                        if dis {
                            println!("{:04x}: {:08x}    {}", i, w, disassemble_word(*w));
                        } else {
                            println!("{:04x}: {:08x}", i, w);
                        }
                    }
                    ExitCode::SUCCESS
                }
                Err(errs) => {
                    for e in errs { eprintln!("line {}: {}", e.line, e.message); }
                    ExitCode::from(1)
                }
            }
        }
        "run" => {
            if args.len() < 3 {
                eprintln!("error: missing file argument for 'run'");
                return ExitCode::from(2);
            }
            let src = match fs::read_to_string(&args[2]) {
                Ok(s) => s,
                Err(e) => { eprintln!("error: {}: {}", args[2], e); return ExitCode::from(2); }
            };
            let mut feed: Option<String> = None;
            let mut max_cycles: i64 = 2_000_000;
            let mut json = false;
            let mut i = 3;
            while i < args.len() {
                match args[i].as_str() {
                    "--feed" if i + 1 < args.len() => { feed = Some(args[i + 1].clone()); i += 2; }
                    "--max-cycles" if i + 1 < args.len() => { max_cycles = args[i + 1].parse().unwrap_or(2_000_000); i += 2; }
                    "--json" => { json = true; i += 1; }
                    other => { eprintln!("unknown option: {}", other); return ExitCode::from(2); }
                }
            }
            if json {
                let out = run_json(&src, feed.as_deref());
                let ok = out.contains("\"ok\":true");
                println!("{}", out);
                return if ok { ExitCode::SUCCESS } else { ExitCode::from(1) };
            }
            let asm = match assemble(&src) {
                Ok(a) if !a.image.is_empty() => a,
                Ok(_) => { eprintln!("error: empty program"); return ExitCode::from(1); }
                Err(errs) => {
                    for e in errs { eprintln!("line {}: {}", e.line, e.message); }
                    return ExitCode::from(1);
                }
            };
            let mut m = Machine::new();
            m.load(&asm.image, asm.entry_addr);
            if let Some(f) = &feed { m.feed_rx(f); }
            m.run(max_cycles);
            println!("state  : {} (exit={:?}, fault={:?})", m.state_name(), m.exit_code, m.fault);
            println!("cycles : {}   ereg : {:.2} nJ   retired : {}", m.cycle, m.ereg, m.instr_retired);
            println!("tx     : {:?}", m.tx_text());
            if m.state == gsic21::machine::State::Fault { ExitCode::from(1) } else { ExitCode::SUCCESS }
        }
        other => {
            eprintln!("unknown command: {}", other);
            ExitCode::from(2)
        }
    }
}
