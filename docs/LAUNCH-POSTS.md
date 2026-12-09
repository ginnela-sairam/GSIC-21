# GSIC-21 v3.0 — Global Launch Posts & 90-Second Demo Script

All four launch announcements below follow the **GSIC-21 Engineering Honesty Policy**: every performance number, latency trace, synthesis metric, and test count is directly reproducible from a clean `git clone` via `bun scripts/gconf.ts` and `bash scripts/baseline-battery.sh --strict`.

---

## 1. Show HN: GSIC-21 v3.0 – Open 64-Bit Cloud-Chip Architecture (`RV64GC-X`), WebGPU NPU Offload, and Sky130 RTL

**Title:** `Show HN: GSIC-21 v3.0 – Open 64-bit RV64GC-X Cloud Chips with Cranelift JIT, WebGPU NPU, and Sky130 RTL`

**Body:**

Hi HN,

I'm Sairam Ginnela. Over 28 engineering iterations we built **GSIC-21 v3.0** (`AISC-64` / `RV64GC-X` + `AISC-1`), an open-source architecture and toolchain that lets you define a custom 32-bit or 64-bit SoC with custom instructions (`XINS`) in one declarative file (`GSL v2`), execute it deterministically in a browser or cloud runtime, pair it over QR/WebRTC to a phone or ESP32/STM32 microcontroller as a Primary or Secondary Cloud Chip, and emit lint-free IEEE 1800 SystemVerilog RTL for iCE40/ECP5 FPGAs and OpenROAD Sky130 (`tt_um_gsic21`).

### Reproduce everything in 60 seconds

```bash
git clone https://github.com/sairam-ginnela/gsic-21.git
cd gsic-21 && bun install
bun scripts/gconf.ts                      # Standalone 6-target conformance suite (WASM, Rust JIT, WebGPU, Python, C99, SystemVerilog RTL)
npx gsic21 init my-chip && npx gsic21 test
```

### What is actually inside (and what we deliberately fixed along the way)

1. **Dual 64-Bit + 32-Bit ISA (`AISC-64` / `RV64GC-X` + `AISC-1`):**
   - Full 64-bit `RV64I/M/A/F/D/C` with `M/S/U` privilege rings, **Sv39 3-level page-table MMU + TLB**, `CLINT` timer, `PLIC`, `16550A UART`, `VirtIO-Block/Net/Console/NPU`, and `custom-0..3` opcodes (`0x0B`, `0x2B`, `0x5B`, `0x7B`) mapped directly to user-defined `XINS` blocks (`CRC8_64`, `TENSOR_DOT64`).
   - Preserves bit-exact compatibility with legacy 32-bit `AISC-1` (60 base instructions, 11 registers, exact nanojoule `EREG` and cycle `CYCLE` accounting).

2. **3-Tier Execution Engine (`crates/gsic-engine` + WebGPU + SystemVerilog RTL):**
   - **Tier 1 (CPU / JIT):** Zero-`unsafe` Rust core (`#forbid(unsafe_code)`) with basic-block superinstruction fusion (`GJIT-1` / Cranelift JIT) and bit-exact Twin Proof verification against the reference interpreter (`InterpretedMachine ≡ TurboMachine`).
   - **Tier 2 (WebGPU / ONNX NPU):** `GFlow v2` (`TEJAS-X`) and `MANAS-X` compile to real WGSL compute shaders (`@compute @workgroup_size(16, 16, 1)`) and ingest standard **ONNX (`ir_version >= 7`)** INT8/Q16.16 models with verified 0-ULP divergence against the deterministic reference.
   - **Tier 3 (Real Silicon):** Emits IEEE 1800 SystemVerilog with a sequential radix-2/4 divider, synchronous 1RW/1R1W SRAM wrappers on Wishbone B4 / AXI4-Lite, parameterized 4×4 and 8×8 `TEJAS-2` systolic arrays, and an OpenROAD Sky130 Tiny Tapeout macro (`tt_um_gsic21`, 2×2 tiles, 50 MHz target clock).

3. **Phone & Microcontroller Primary/Secondary Bridge (`GSIC-SPLIT` & `GBP-2`):**
   - Scan a QR code in `/device` on any smartphone to stream a 60 fps Primary Cloud-OS framebuffer (`virtio-gpu` + `virtio-input`) or run live camera/audio inference on `MANAS-X` with automatic offline edge fallback (< 50 ms cutover).
   - Hardware `GBP-2` bridge (`HMAC-SHA256` authenticated 20-byte binary frames, monotonic replay guard, hardware watchdog timer driving fail-safe `SafeState` pin levels on link drop) with ready-to-flash Arduino/ESP32, STM32 HAL, and Linux `ioctl` drivers.

4. **Open Governance & Language-Independent Conformance (`gconf`):**
   - Governed under [`GOVERNANCE.md`](../GOVERNANCE.md) with a GitHub PR-based RFC process ([`rfcs/`](../rfcs)) and dual licensing: **Apache-2.0** for all software/compilers/SDKs and **CERN-OHL-S v2** (or Apache-2.0) for SystemVerilog RTL & hardware designs.

We welcome hard technical scrutiny—run `bash scripts/baseline-battery.sh --strict` (30 test suites, 0 skips) and tell us what breaks.

---

## 2. Reddit Technical Launch (`r/RISCV`, `r/LocalLLaMA`, `r/hardware`)

**Title:** `[Open Source] GSIC-21 v3.0: RV64GC + custom-0..3 XINS Cloud-Chip SoC with Sv39 MMU, ONNX INT8/Q16.16 MANAS-X NPU, and Synthesizable 4x4/8x8 Systolic Array RTL (Apache-2.0 / CERN-OHL-S v2)`

**Body:**

We just released **GSIC-21 v3.0**, an open-source full-stack computer architecture platform bridging **64-bit RISC-V (`RV64GC-X`)**, **quantized INT8/Q16.16 neural/systolic offload (`MANAS-X` + `TEJAS-2`)**, and **synthesizable SystemVerilog RTL for iCE40/ECP5 FPGAs and Sky130 ASIC (`tt_um_gsic21`)**.

### Key Technical Highlights for Hardware, RISC-V & Local-AI Engineers

- **`RV64GC-X` + Sv39 MMU (`src/lib/gsic/aisc64.ts`, `src/lib/gsic/elf64.ts`):**
  - Clean-room 64-bit RISC-V core supporting `RV64I/M/A/F/D/C`, `M/S/U` privilege modes, CSRs (`mstatus`, `mtvec`, `mepc`, `mcause`, `satp`), Sv39 3-level page-table walks with 4 KiB / 2 MiB / 1 GiB pages, and an ELF64 + Flattened Device Tree (`FDT`) loader booting a 64-bit Linux 6.12 BusyBox primary SoC payload.
  - RISC-V `custom-0..3` opcodes (`0x0B`, `0x2B`, `0x5B`, `0x7B`) dispatch directly to user-defined `GSL v2` hardware instructions (`XINS`) with cycle and nanojoule accounting.
- **Deterministic Quantized INT8 / Q16.16 Neural Engine (`MANAS-X` & WGSL Compute):**
  - Directly loads standard **ONNX** graphs (`Conv`, `MatMul`, `Gemm`, `Relu`, `Add`, `MaxPool`, ` QuantizeLinear`) and lowers them to **WebGPU WGSL compute shaders** (`@compute @workgroup_size(16, 16, 1)`) and fixed-point Q16.16 / INT8 execution.
  - Every offloaded kernel produces a cryptographic **Twin Proof (`GPROOF-1`)** verifying 0-ULP divergence between GPU/NPU execution and the deterministic reference machine.
- **Synthesizable IEEE 1800 SystemVerilog & OpenROAD Sky130 (`src/lib/gsic/synth-emit.ts`, `src/lib/gsic/openroad.ts`):**
  - Multi-cycle radix-2/4 sequential divider (no single-cycle combinational `/` or `%`), synchronous 1RW/1R1W BRAM/OpenRAM wrappers, Wishbone B4 + AXI4-Lite bus interfaces, and SPI flash bare-metal bootloader (`gsic_spi_boot_wb`).
  - Parameterized **4×4 INT8 (16 PEs)** and **8×8 Q16.16 (64 PEs)** `TEJAS-2` 2D weight/output-stationary systolic arrays with AXI4-Stream DMA (`s_axis_tdata` / `m_axis_tdata`).
  - Complete OpenROAD Sky130A configuration (`config.json`, `pin_order.cfg`, `constraints.sdc`) targeting Tiny Tapeout (`tt_um_gsic21`, 320×220 µm die, 50 MHz clock).

### Verify It Yourself

```bash
bun scripts/gconf.ts
```

Dual-licensed under **Apache-2.0** (software/SDKs) and **CERN-OHL-S v2** (SystemVerilog RTL).

---

## 3. LinkedIn / Industry & University Announcement

**Headline:** Introducing GSIC-21 v3.0: An Open Standard for Cloud-Native & Physical Silicon, Backed by Language-Independent Conformance (`gconf`) and a Day-1 University Curriculum

Today we are open-sourcing **GSIC-21 v3.0** — a complete, self-verifying ecosystem for designing, simulating, streaming, and synthesizing custom 32-bit (`AISC-1`) and 64-bit (`RV64GC-X`) processors.

Why we built GSIC-21 v3.0:
1. **The OCI Federated Chip Registry (`GSR-2-OCI`):** Just as Docker standardized container distribution, GSIC-21 introduces an OCI-compatible Federated Chip Registry with full 256-bit SHA-256 content digests (`sha256:<64-hex>`), pinned Ed25519 namespace keys, and a Sigstore/Rekor-compatible (`hashedrekord v0.0.1`) RFC 6962 Merkle transparency log. It launches seeded with 10 verified chips including `linux-primary-soc-64`, `phone-ai-superchip`, `esp32-industrial-plc`, and `tejas-systolic-fpga`.
2. **Primary & Secondary Cloud-Chip Bridge (`GSIC-SPLIT` & `GBP-2`):** Low-cost phones, tablets, and embedded microcontrollers (ESP32, STM32, Raspberry Pi) can pair with a cloud-hosted Super-SoC over WebRTC/QUIC or 20-byte `HMAC-SHA256` binary frames—gaining 64-bit OS compute and `MANAS-X` neural acceleration while preserving sub-50 ms local fail-safe autonomy when offline.
3. **Day-1 University & GitHub Classroom Pack (`/academy-pack`):** We are shipping 18 self-certifying computer architecture labs across 3 semester courses (`SILICON-101`, `CHIPMAKER-201`, `CLOUDSILICON-301`) with a zero-configuration GitHub Actions autograder (`bun academy-pack/grade.ts`) and cryptographic SHA-256 student transcripts.
4. **Open Governance & Dual Licensing:** Managed under a transparent Technical Steering Committee (`GOVERNANCE.md`), public RFCs (`rfcs/0000..0003`), and dual **Apache-2.0 / CERN-OHL-S v2** licensing.

Clone the repository, deploy the Studio to Vercel in one click, or adopt `/academy-pack` in your computer architecture classroom today.

---

## 4. 90-Second Live Demo Video Script (Shot-by-Shot)

**Total Runtime:** `01:30` (90 seconds)  
**Resolution:** 1080p60 / 4K60 split-screen (Terminal + Browser Studio on left, budget Android phone + ESP32 on right)

| Timestamp | Visual On Screen | Spoken Narration / Captions | Reproducible Command / Action |
| :--- | :--- | :--- | :--- |
| **0:00 – 0:12** | Split screen: GitHub repo page with **Deploy to Vercel** button; terminal runs `npx gsic21 init demo-soc && npx gsic21 test`. | *"In 60 seconds, let's turn a declarative silicon spec into a 64-bit Cloud Super-SoC, pair it with a budget phone, and verify its mathematical Twin Proof."* | `npx gsic21 init demo-soc && npx gsic21 test` |
| **0:12 – 0:28** | GSIC-21 Studio opens in **Build** workspace (`http://localhost:3000`). Click **OCI Federated Registry**, select `phone-ai-superchip` (`sha256:64-hex` + Rekor Merkle badge). | *"From the OCI Federated Chip Registry, we pull `phone-ai-superchip`—a 64-bit RV64GC-X SoC with an Sv39 MMU and a MANAS-X INT8 neural coprocessor, verified in the RFC 6962 transparency log."* | `GET /api/gsp/v2/registry?id=phone-ai-superchip` |
| **0:28 – 0:50** | Click **Phone Bridge (`/device`)**, revealing the live QR pairing URI. The budget smartphone scans the QR code and enters **Primary Cloud-OS + Secondary AI Mode**. | *"We scan the QR code on a budget phone. Over WebRTC and GBP-2, the phone streams a 60 fps Primary Cloud-OS framebuffer and pipes live camera frames to the cloud chip's MANAS-X NPU at under 15 ms RTT."* | Open `/device` -> Scan QR -> Toggle **Primary Cloud-OS** & **Secondary AI Coprocessor** |
| **0:50 – 1:10** | Unplug Wi-Fi/network toggle to simulate link drop. Watchdog triggers `< 50 ms` cutover to local WASM edge fallback (`SafeState`), then resyncs delta journal on reconnect. | *"When we cut the connection, the hardware watchdog and edge WASM twin take over in under 50 milliseconds—zero crash, zero lost state—and deterministically resync on reconnect."* | Trigger offline link drop -> Verify `< 50 ms` failover & `SafeState` |
| **1:10 – 1:30** | Switch to **Verify & Silicon** tab: inspect the Twin Proof (`Interpreted ≡ Cranelift JIT ≡ WebGPU`), IEEE 1364 VCD waveform, and OpenROAD Sky130 `tt_um_gsic21` die layout. Run `bun scripts/gconf.ts` in terminal showing `20/20 passed · GSIC-21 CONFORMANT`. | *"One source file: bit-identical across Interpreter, Cranelift JIT, WebGPU, Python, C99, and synthesizable Sky130 SystemVerilog RTL. Fork GSIC-21 v3.0 today."* | `bun scripts/gconf.ts` -> `Badge: GSIC-21-CONFORMANT-v3.0 (20/20)` |
