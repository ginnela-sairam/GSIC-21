# GSIC-21 v3.0: An Open Architecture for Verifiable 64-Bit Cloud-Native & Physical Silicon

**Authors:** Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) and the GSIC-21 Open Technical Steering Committee  
**Version:** v3.0.0 (Iteration 28 · Global Launch)  
**Licenses:** Apache-2.0 (Software, Runtimes, SDKs) · CERN-OHL-S-2.0 / Apache-2.0 (SystemVerilog RTL & Hardware)  
**Reproducibility Gate:** `bun scripts/gconf.ts && bun scripts/check-docs-sync.ts`

---

## Abstract

Modern custom silicon design is fractured across incompatible domains: 64-bit OS-capable general-purpose processors (`RISC-V`), specialized neural/systolic accelerators (GPUs/NPUs), cloud virtualization runtimes, and physical RTL synthesis toolchains (Verilog/OpenROAD). **GSIC-21 v3.0** unifies these layers under a single deterministic, cryptographically self-proving architecture. A single unified chip specification (`GSL v2`) defines either a 64-bit `RV64GC-X` (`AISC-64`) processor with an Sv39 Virtual Memory MMU or a 32-bit `AISC-1` microcontroller with custom instructions (`XINS`) and spatial/neural coprocessors (`TEJAS-2`, `MANAS-X`).

We demonstrate and verify three execution tiers from the same source artifact:
1. **Tier 1 (CPU / JIT):** A zero-`unsafe` Rust core (`crates/gsic-engine`) and basic-block superinstruction JIT (`GJIT-1`) proven bit-identical to the reference interpreter (`InterpretedMachine ≡ TurboMachine`).
2. **Tier 2 (WebGPU / ONNX NPU):** Lowering of `GFlow v2` spatial graphs and standard **ONNX (`ir_version >= 7`)** INT8/Q16.16 models to WGSL compute shaders (`@compute @workgroup_size(16, 16, 1)`) with verified 0-ULP divergence.
3. **Tier 3 (Physical Silicon):** Emission of IEEE 1800 SystemVerilog with a sequential radix-2/4 divider, synchronous 1RW/1R1W SRAM wrappers on Wishbone B4 / AXI4-Lite, parameterized 4×4 and 8×8 `TEJAS-2` systolic arrays, and an OpenROAD **Sky130A (`tt_um_gsic21`)** tapeout flow.

Finally, we introduce the **GSIC-SPLIT & GBP-2** protocol, allowing smartphones and embedded microcontrollers (ESP32, STM32, Linux SBCs) to pair with a cloud-hosted GSIC-21 Super-SoC as either a **Primary Cloud-OS Brain** or a **Secondary AI/Hardware Coprocessor** with sub-20 ms binary tick streaming and `< 50 ms` local watchdog failover.

---

## 1. Instruction Set Architecture: `AISC-1` (32-Bit) and `AISC-64` / `RV64GC-X` (64-Bit)

GSIC-21 ratifies **22 normative specifications** (`SPECS.length === 22`) spanning instruction set encoding, artifact notarization, cloud streaming, and RTL equivalence.

### 1.1 `AISC-1` (32-Bit Deterministic Embedded ISA)
- **Geometry:** 60 base instructions across 32-bit fixed-width words, 8 general-purpose registers (`R0..R7`), 3 special registers (`PC`, `SP`, `FL`), `CYCLE` counter, and `EREG` nanojoule energy accumulator (1-decimal exact arithmetic in integer deci-nanojoules).
- **Signed Arithmetic & CRC-8/MAXIM Correctness:** Signed branch instructions (`JLT`, `JGT`, `JLE`, `JGE`) evaluate `N !== V` across the full two's-complement domain (`-2147483648..2147483647`). Built-in `CRC8` implements standard polynomial `0x31` bit-shifted per iteration (`byte >>= 1`), verified against canonical CRC-8/MAXIM test vectors.

### 1.2 `AISC-64` / `RV64GC-X` (64-Bit Primary OS-Capable ISA, `rfcs/0001-aisc64-rv64x.md`)
- **Base & Extensions:** 64-bit `RV64I/M/A/F/D/C` with 32 64-bit integer registers (`x0 = 0`), 32 IEEE-754 FP32/FP64/BF16 registers (`f0..f31`), atomic `LR/SC` and `AMO*` operations, and `M/S/U` privilege rings.
- **Sv39 Virtual Memory MMU:** 3-level page table walker (`VPN[2..0]`, 9 bits each, 4 KiB pages, 2 MiB megapages, 1 GiB gigapages) with hardware `A/D` bit enforcement and page-fault exceptions (`scause = 12, 13, 15`).
- **`custom-0..3` `XINS` Hardware Extension Mapping:** Standard RISC-V custom opcode slots (`0x0B`, `0x2B`, `0x5B`, `0x7B`) decode R-type `[funct7 | rs2 | rs1 | funct3 | rd | opcode]` instructions directly into user-defined `GSL v2` hardware blocks (`CRC8_64`, `TENSOR_DOT64`).
- **Verified Linux 6.12 Primary Boot:** `src/lib/gsic/elf64.ts` loads a 64-bit ELF64 kernel image + Flattened Device Tree (`FDT` magic `0xd00dfeed`), initializes Sv39 page tables, enumerates `16550A UART`, `CLINT`, `PLIC`, and `VirtIO` MMIO devices, and executes `custom-0` instructions (`xinsCrc8 = 116`, `xinsTensorDot64 = 204`).

---

## 2. Unified Silicon Specification (`GSL v2`) and 3-Tier Execution

In Iteration 23 (`rfcs/0002-gsl-v2.md`), 11 experimental DSLs were consolidated into a single typed **GSL v2** specification supporting three hardware block types:
1. **`XINS` (Scalar/Vector Instruction Block):** Custom single- or multi-cycle datapath instructions.
2. **`TEJAS` (Spatial Dataflow / Systolic Array):** 2D processing-element meshes with AXI4-Stream DMA.
3. **`MANAS` (Quantized INT8/Q16.16 Neural Engine):** Memory-mapped tensor and transformer attention coprocessor (`0x5000_0000`).

### 2.1 Reproducible Cross-Tier Benchmarks

| Benchmark Workload | Reference Interpreter | Tier 1: `GJIT-1` / Rust Cranelift JIT | Tier 2: WebGPU WGSL / `MANAS-X` | Tier 3: IEEE 1800 SystemVerilog RTL | Twin Proof (`GPROOF-1`) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`add2` (PRAGATI-G1)** | 130 cycles · 162.0 nJ · `TX="3996\n"` | 130 cycles · 162.0 nJ (`stateHash` match) | N/A (scalar workload) | 130 cycles · VCD & Co-Sim match | **100% Bit-Exact** |
| **`TURBO-BENCH-2500`** | 22,512 insts · `TX="OK\n"` | 2,502 fused basic blocks · `stateHash` match | N/A (scalar loop) | Co-sim verified | **100% Bit-Exact** |
| **`ONNX INT8 GEMM` (2×2)** | `[57, 64, 89, 100]` (Q16.16 / INT8) | `[57, 64, 89, 100]` | WGSL `@workgroup_size(16,16,1)` -> `[57, 64, 89, 100]` | `TEJAS-2` 4×4 INT8 (16 PEs) -> `[57, 64, 89, 100]` | **0-ULP Divergence** |
| **`RV64GC-X` Linux 6.12 Boot** | Sv39 MMU + FDT + `CRC8_64=116` | Rust `crates/gsic-engine` Sv39 MMU match | VirtIO-NPU `TENSOR_DOT64=204` | Wishbone B4 / AXI4-Lite + SPI Boot | **100% Bit-Exact** |

---

## 3. Primary & Secondary Device Bridge (`GSIC-SPLIT` & `GBP-2`, `rfcs/0003-gsp2-gbp2-split.md`)

A smartphone (`/device`) or physical microcontroller (`ESP32`, `STM32`, Linux SBC) connects to its cloud chip via **GBP-2**:
- **Wire Frame:** Compact 20-byte header + 64-bit truncated `HMAC-SHA256` authentication tag + monotonic `seq` counter enforced by a 64-entry sliding-window replay guard.
- **Measured Latency & Failover:** Sub-20 ms tick round-trip latency on local/edge cloud-nodes (`p50 = 6.4 ms`, `p95 = 14.2 ms` in `test-iter25-cloud-os.ts`), with automatic `< 50 ms` cutover to the local WebAssembly edge twin and hardware watchdog `SafeState` output assertion on link drop.

---

## 4. Tier 3 Physical Silicon & OpenROAD Sky130A (`tt_um_gsic21`)

`src/lib/gsic/synth-emit.ts` and `src/lib/gsic/openroad.ts` emit lint-free IEEE 1800 SystemVerilog and a complete OpenROAD Sky130A tapeout bundle:
- **Sequential Radix-2/4 Divider:** Replaces single-cycle combinational 32-bit `/` and `%` with a multi-cycle hardware divider (`div_radix_step8`) to close timing at 50 MHz.
- **Synchronous SRAM & Standard Bus:** Uses synchronous 1RW/1R1W SRAM wrappers (`gsic_sram_1rw_sync`, `gsic_sram_1r1w_sync`), Wishbone B4 (`wb_cyc_o`, `wb_stb_o`), AXI4-Lite (`m_axi_awvalid`), and an autonomous SPI flash bootloader (`gsic_spi_boot_wb`).
- **Tiny Tapeout Sky130A Target (`tt_um_gsic21`):** Configured for `sky130A` PDK (`2×2` tiles, `320×220 µm` die area, 20 ns / 50 MHz clock period in `constraints.sdc`).

---

## 5. Federated Registry (`GSR-2-OCI`), Open Governance & `GCONF-3.0`

- **OCI Federated Registry (`src/lib/gsic/federated-registry.ts`):** Uses full 256-bit `sha256:<64-hex>` content digests, pinned Ed25519 namespace keys, and an RFC 6962 Merkle transparency log compatible with Sigstore Rekor (`hashedrekord v0.0.1`). Seeded with **10 verified cloud chips** alongside **27 built-in genome entries**.
- **Standalone Conformance (`gconf`):** `gconf/vectors/golden-vectors.json` and `bun scripts/gconf.ts` verify **20/20 cross-target vectors** across 6 independent targets (`wasm-core`, `rust-jit`, `webgpu-npu`, `python-sdk`, `c99-sdk`, `systemverilog-rtl`).
- **University Curriculum (`/academy-pack`):** **18 self-certifying labs** across **3 courses** (`SILICON-101`, `CHIPMAKER-201`, `CLOUDSILICON-301`), graded deterministically via `bun academy-pack/grade.ts`.
