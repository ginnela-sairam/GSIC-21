# Changelog

All notable releases of **GSIC-21** — the Open 64-Bit & 32-Bit Cloud-Chip Architecture created by **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** — are documented in this file.

## [3.0.0] — GSIC-21 Global Release

### Highlights
- **64-Bit Primary Cloud-Chip Architecture (`RV64GC-X` / `AISC-64`):** Full `M/S/U` privilege rings, Sv39 3-level MMU + TLB, `CLINT`, `PLIC`, `16550A UART`, `VirtIO`, interactive RV64GC-X Linux 6.12 BusyBox shell, and `custom-0` hardware instructions (`CRC8_64`, `TENSOR_DOT64`).
- **Native WASM/Cloud JIT & Hyper-Fabric (`GJIT-1` / `OMKAR-X`):** Zero-`unsafe` Rust core (`crates/gsic-engine`), basic-block superinstruction JIT (`/api/gsp/v2/jit`), WebGPU WGSL + Multi-Node AI Shard Planner (`MANAS-X` / `TEJAS-2`), and ONNX INT8/Q16.16 compilation with 0-ULP divergence.
- **QR-Paired Primary/Secondary Device Shell (`/device`):** 60fps interactive Cloud-OS display canvas (`virtio-gpu` + `virtio-input` + `virtio-audio`), `< 50 ms` offline WASM failover, and `GBP-2` HMAC-SHA256 hardware bridge for ESP32 (`firmware/esp32-gsic-gateway/`) and Raspberry Pi (`firmware/raspberry-pi/`).
- **Industrial Silicon & FPGA Tapeout (`Sky130A` / `iCE40` / `ECP5`):** IEEE 1800 SystemVerilog RTL generation, Wishbone B4 & AXI4-Lite buses, 4x4 & 8x8 `TEJAS-2` systolic arrays, and OpenROAD `tt_um_gsic21` sign-off bundle.
- **Federated Cloud-Chip Registry & University Academy:** Durable WAL-backed stars/forks, Sigstore/Rekor transparency log, dynamic SVG badges (`/api/badge/[user]/[chip]`), federated cloud-node directory (`/api/gsp/v2/network`), and 18 self-certifying labs across 3 university courses (`academy-pack/`).
- **Verified Conformance & Strict CI:** `GCONF-3.0` 20/20 cross-target conformance across 6 targets, `check-docs-sync` zero-drift gate, polyglot zero-dependency SDKs (Python, C99, Rust), and strict zero-skip GitHub Actions CI.
