//! The CROSS-LANGUAGE TWIN PROOF for the Rust SDK.
//!
//! These values are FROZEN from the TypeScript golden model and are
//! proven identical in TypeScript, Python and C (scripts/test-sdk-*.ts).
//! `cargo test` re-proves them here — same program, same image, same
//! CYCLE, same EREG, same TX bytes, same exit code, forever.

use gsic21::{assemble, Machine};

fn run(src: &str) -> (i64, f64, String, Option<i32>, Vec<i32>) {
    let asm = assemble(src).expect("assembly must succeed");
    let mut m = Machine::new();
    m.load(&asm.image, asm.entry_addr);
    m.run(2_000_000);
    let tx = m.drain_tx_text();
    (m.cycle, m.ereg, tx, m.exit_code, m.regs.to_vec())
}

#[test]
fn frozen_twin_add2() {
    // The shipped "add2" program (base ISA, prints 3996): 130 cycles / 162 nJ.
    let src = include_str!("fixtures/add2.gasm");
    let (cycle, ereg, tx, exit, regs) = run(src);
    assert_eq!(cycle, 130);
    assert_eq!(ereg, 162.0);
    assert_eq!(tx, "3996\n");
    assert_eq!(exit, Some(0));
    assert_eq!(regs[3], 54);
    assert_eq!(regs[4], 512);
    assert_eq!(regs[15], 16383);
}

#[test]
fn frozen_twin_determinism_loop() {
    // The "cycles" accounting loop: prints 202 elapsed cycles.
    let src = include_str!("fixtures/cycles.gasm");
    let (cycle, ereg, tx, exit, _) = run(src);
    assert_eq!(cycle, 396);
    assert_eq!(ereg, 444.0);
    assert_eq!(tx, "202\n323\n");
    assert_eq!(exit, Some(0));
}

#[test]
fn frozen_twin_xins_aisc() {
    // The "aisc" extension demo: SENS draw = 36, CRC8("GSIC") = 116.
    let src = include_str!("fixtures/aisc.gasm");
    let (cycle, ereg, tx, exit, regs) = run(src);
    assert_eq!(cycle, 180);
    assert_eq!(ereg, 225.0);
    assert_eq!(tx, "36 116 ");
    assert_eq!(exit, Some(0));
    assert_eq!(regs[8], 116); // the CRC accumulator
}

#[test]
fn frozen_twin_echo_world_fed() {
    // The "echo" daemon with "GSIC" fed on RX (capped run: still running).
    let src = include_str!("fixtures/echo.gasm");
    let asm = assemble(src).expect("assembly must succeed");
    let mut m = Machine::new();
    m.load(&asm.image, asm.entry_addr);
    m.feed_rx("GSIC");
    m.run(2_000_000);
    assert_eq!(m.tx_text(), "GSIC");
    assert_eq!(m.state, gsic21::machine::State::Running); // a daemon never halts
}

#[test]
fn determinism_same_run_twice() {
    let src = include_str!("fixtures/aisc.gasm");
    assert_eq!(run(src), run(src));
}

#[test]
fn encoding_parity_hand_derived() {
    let asm = assemble("LDI R1, -1\nADD R3, R1, R2\nST [R4, 8], R3\nHALT 0\n").unwrap();
    assert_eq!(asm.image[0], 0x0110_FFFF);
    assert_eq!(asm.image[1], 0x1031_2000);
    assert_eq!(asm.image[2], 0x0534_0008); // ST: source register lives in the rd field
    assert_eq!(asm.image[3], 0x4B00_0000);
}
