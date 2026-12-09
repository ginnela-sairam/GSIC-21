# `gsic21` — Official GSIC-21 Rust SDK

Zero-dependency, `#![forbid(unsafe_code)]` Rust crate and CLI for the **GSIC-21** deterministic silicon platform.

## Install

```bash
cargo install gsic21
# or from source:
cargo install --path sdks/rust
```

## Library Usage

```rust
use gsic21::{assemble, Machine};

fn main() {
    let asm = assemble("LDI R1, 1975\nLDI R2, 2021\nADD R3, R1, R2\nHALT 0");
    assert!(asm.ok);
    let mut m = Machine::new();
    m.load(&asm.image, asm.entry_addr);
    m.run(10_000);
    assert_eq!(m.regs[3], 3996);
}
```

## CLI Usage

```bash
gsic21 version
gsic21 asm program.gasm --dis
gsic21 run program.gasm --pin 0:on --json
```

## License

Apache-2.0
