//! GSIC-21 Standard Rust `#![no_std]` ELF64 Example (`hello_xins.rs`)
//!
//! Compiles with standard `rustc`:
//!   rustc --target=riscv64gc-unknown-none-elf -C opt-level=2 \
//!     -C link-arg=-T../gsic64.ld hello_xins.rs -o hello_xins_rs.elf

#![no_std]
#![no_main]

#[path = "../rust/gsic_xins.rs"]
mod gsic_xins;

use core::panic::PanicInfo;
use gsic_xins::{virtio_console_putc, xins_crc8_64, xins_pack_64, xins_tensor_dot64};

#[no_mangle]
#[link_section = ".text.boot"]
pub extern "C" fn _start() -> ! {
    let crc = xins_crc8_64(0, 0x31);
    let packed = xins_pack_64(0xCAFE_BABE, 0xDEAD_BEEF);
    let dot = xins_tensor_dot64(0x0002_0003_0004_0005, 0x0001_0001_0001_0001);

    for &b in b"GSIC-64 ELF64 C/Rust XINS OK\n" {
        virtio_console_putc(b);
    }

    let _ = (crc, packed, dot);
    loop {}
}

#[panic_handler]
fn panic(_info: &PanicInfo) -> ! {
    loop {}
}
