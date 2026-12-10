# GSIC-21 v3.0 — The Open 64-Bit & 32-Bit Cloud-Chip Architecture (`RV64GC-X` · `AISC-1` · `OMKAR-X`)

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fginnela-sairam%2FGSIC-21)
![License: Apache-2.0 + CERN-OHL-S-2.0](https://img.shields.io/badge/License-Apache--2.0%20%2F%20CERN--OHL--S--2.0-10b981)
![Conformance: GCONF-3.0 20/20](https://img.shields.io/badge/GCONF--3.0-20%2F20%20CONFORMANT-059669)
![Specs: 22 Ratified](https://img.shields.io/badge/Specs-22%20Ratified-3b82f6)

**GSIC-21 v3.0** is an open-source, deterministically verified computer architecture, compiler, cloud-chip runtime, and SystemVerilog RTL synthesis platform created by **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** and governed under [`GOVERNANCE.md`](./GOVERNANCE.md).

Define a custom 64-bit (`RV64GC-X` / `AISC-64`) or 32-bit (`AISC-1`) processor with custom hardware instructions (`XINS`) and neural/systolic offload (`MANAS-X` / `TEJAS-2`) in one declarative `GSL v2` file, run it in the browser or on a cloud runtime node, pair it to any smartphone or microcontroller as a **Primary Cloud-OS Brain** or **Secondary AI/Hardware Coprocessor** (`GSIC-SPLIT` / `GBP-2`), and export lint-free **IEEE 1800 SystemVerilog RTL** for Lattice iCE40/ECP5 FPGAs and OpenROAD **Sky130A (`tt_um_gsic21`)** silicon.

---

## ⚡ 60-Second Hero Quickstart

### 1. Deploy Studio to Vercel or Run Locally
Click the **[Deploy with Vercel](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2Fginnela-sairam%2FGSIC-21)** button above, or launch the 4-workspace Web Studio locally:

```bash
git clone https://github.com/ginnela-sairam/GSIC-21.git
cd GSIC-21 && bun install
bun run dev
```

### 2. Launch a Production Cloud-Chip Runtime Node (`docker run`)
```bash
docker run -d --name gsic-cloud-node -p 4000:4000 -v gsic-data:/data ghcr.io/ginnela-sairam/gsic-cloud-node:3.0
```

### 3. Scaffold, Test & Publish a Cloud Chip with the `npx gsic21` CLI
```bash
npx gsic21 init my-superchip
npx gsic21 test
npx gsic21 publish . --namespace community --chip-id my-superchip --signer community-root
```

### 4. 5-Second QR Phone Primary/Secondary Cloud-Chip Demo
Open **`http://localhost:3000/device`** (or click **Phone Shell** in the Studio header), scan the pairing QR code on any smartphone, and toggle between:
- **Primary Cloud-OS Mode (`virtio-gpu` + `virtio-input` + `virtio-audio`):** Streams a 60 fps remote Linux/app framebuffer with low-latency touch/gamepad input and `< 50 ms` local WASM failover on link drop.
- **Secondary AI & Sensor Coprocessor Mode (`MANAS-X`):** Pipes live phone camera/mic/IMU telemetry to the cloud chip's memory-mapped `MANAS-X` INT8/Q16.16 neural coprocessor (`0x5000_0000`).

---

## 📊 Reproducible Benchmarks & Verified Engineering Metrics

Every claim in GSIC-21 v3.0 is verified by `bun scripts/gconf.ts`, `bun scripts/check-docs-sync.ts`, and the full strict CI gate (`bash scripts/baseline-battery.sh --strict`).

| Subsystem | Verified Metric / Artifact | Reproduction Command |
| :--- | :--- | :--- |
| **64-Bit Primary SoC (`RV64GC-X`)** | Boots 64-bit ELF64 Linux 6.12 BusyBox primary payload (`M/S/U` rings, **Sv39 3-level MMU + TLB**, `CLINT`, `PLIC`, `16550A UART`, `VirtIO`, `custom-0` `CRC8_64 = 0x74`, `TENSOR_DOT64 = 204`) | `bun scripts/test-aisc64.ts` |
| **Tier 1 Rust Core & JIT (`GJIT-1`)** | Zero-`unsafe` Rust crate (`crates/gsic-engine`) + basic-block superinstruction JIT (`2,502` basic blocks fused on `TURBO-BENCH-2500`, 100% bit-exact Twin Proof `Interpreted ≡ Turbo`) | `bun scripts/test-turbo.ts` & `bun scripts/test-hyper-fabric.ts` |
| **Tier 2 WebGPU & ONNX (`MANAS-X`)** | Compiles `GFlow v2` / `MANAS-X` and standard **ONNX (`ir_version >= 7`)** INT8/Q16.16 models to WGSL (`@compute @workgroup_size(16, 16, 1)`) with **0-ULP divergence** (`[57, 64, 89, 100]`) | `bun scripts/test-hyper-fabric.ts` |
| **Tier 3 SystemVerilog & Sky130 ASIC** | IEEE 1800 SystemVerilog with sequential radix-2/4 divider, synchronous 1RW/1R1W SRAM, Wishbone B4 + AXI4-Lite, 4×4 (16 PE) & 8×8 (64 PE) `TEJAS-2` systolic arrays, and OpenROAD **Sky130A `tt_um_gsic21`** (`320×220 µm`, 50 MHz) | `bun scripts/test-iter27-silicon-dx.ts` |
| **Phone & Hardware Bridge (`GBP-2`)** | 20-byte binary frames with 64-bit `HMAC-SHA256` tag, monotonic replay guard, sub-20 ms cloud-node tick streaming, `< 50 ms` offline WASM failover, and hardware watchdog driving fail-safe `SafeState` pins | `bun scripts/test-device-bridge.ts` |
| **Industrial Cloud-Chip Runtime** | Native WASM/Cloud JIT (`/api/gsp/v2/jit`), Multi-Node AI Shard Planner, 60fps Cloud-OS display stream, durable WAL stars/forks, federated network (`/api/gsp/v2/network`), and live SVG badges | `bun scripts/test-industrial-scale.ts` |
| **OCI Federated Registry (`GSR-2-OCI`)** | **10 seeded verified cloud chips** + **27 built-in genome entries**, full 256-bit `sha256:<64-hex>` digests, pinned Ed25519 namespace keys, and Sigstore/Rekor (`hashedrekord v0.0.1`) RFC 6962 Merkle transparency log | `bun scripts/test-iter28-global-launch.ts` |
| **Standalone Conformance (`GCONF-3.0`)** | **20/20 cross-target checks** across 6 independent targets (`wasm-core`, `rust-jit`, `webgpu-npu`, `python-sdk`, `c99-sdk`, `systemverilog-rtl`) + **52/52 L1/L2 internal checks** | `bun scripts/gconf.ts` |
| **University Lab Pack (`/academy-pack`)** | **3 semester courses · 18 self-certifying labs** (`SILICON-101`, `CHIPMAKER-201`, `CLOUDSILICON-301`) with GitHub Classroom Actions autograding | `bun academy-pack/grade.ts` |

---

## 🏛️ Architecture & Monorepo Map

| Path | Description |
| :--- | :--- |
| `apps/studio/` & `src/` | **4-Workspace Web Studio** (**1. Core & OS Lab**, **2. Hyper-Fabric & AI**, **3. Cloud & Devices**, **4. Academy & Registry**), interactive VCD waveform viewer, shareable permalink compiler, and `/api/gsp/v2/*` routes. |
| `apps/device-shell/` & `src/app/device/` | **GSIC Device Shell PWA (`/device`)** — QR-paired Primary Cloud-OS (`virtio-gpu`) & Secondary AI Coprocessor (`MANAS-X`) client with offline edge WASM fallback. |
| `crates/gsic-engine/` | **Zero-Unsafe Rust Execution Core & Cranelift JIT** (`RV64GC-X` + `AISC-1`, Sv39 MMU, OMKAR-X fabric, WASM worker target). |
| `services/cloud-node/` | **Multi-Tenant Cloud-Chip Runtime Daemon** with `Dockerfile`, `Dockerfile.gpu`, `fly.toml`, `docker-compose.yml`, and Kubernetes Helm chart (`deploy/helm/gsic-cloud-chip/`). |
| `packages/core/` & `packages/cli/` | Standalone zero-UI TypeScript library (`@gsic21/core`) and `npx gsic21` CLI (`init`, `test`, `prove`, `publish`, `flash`, `pair`, `deploy`). |
| `sdks/python/`, `sdks/c/`, `sdks/rust/`, `sdks/toolchain/` | Polyglot SDKs (plus TypeScript core in `packages/core/`) verified bit-for-bit against the canonical golden vectors (`gconf/vectors/golden-vectors.json`). |
| `firmware/` | Ready-to-flash hardware bridge drivers: `firmware/esp32-gsic-gateway/` (Arduino ESP32 sketch) and `firmware/raspberry-pi/` (Python 3 GPIO/SPI gateway). |
| `gconf/` | Language-independent **GCONF-3.0 Conformance Suite** (`golden-vectors.json` + runner `scripts/gconf.ts`). |
| `academy-pack/` | **GitHub Classroom / University Lab Pack** (18 labs across 3 courses + automated GitHub Actions grading). |
| `rfcs/` & `GOVERNANCE.md` | Open Technical Steering Committee charter and ratified RFCs (`0000`..`0003`) covering all **22 ratified GSIC specifications**. |

---

## 🔬 Running the Full Verification & Conformance Gates

```bash
# 1. Language-independent 6-target conformance suite (WASM, Rust, WebGPU, Python, C99, SystemVerilog RTL)
bun scripts/gconf.ts

# 2. Documentation-to-Code Synchronization Gate (0 drift tolerated)
bun scripts/check-docs-sync.ts

# 3. University 18-Lab Classroom Autograder
bun academy-pack/grade.ts

# 4. Complete 30-Suite Strict CI Verification Battery (0 skips)
bash scripts/baseline-battery.sh --strict
```

---

## ⚖️ Dual Open-Source Licensing & Governance

- **Software, Compilers, Runtimes, Simulators, Studio & SDKs:** Licensed under the **[Apache License 2.0](./LICENSE)**.
- **Synthesizable SystemVerilog RTL, FPGA Wrappers, `TEJAS-2` Systolic Arrays & OpenROAD Sky130 Layouts:** Dual-licensed under **[CERN-OHL-S v2.0](./GOVERNANCE.md)** or **Apache-2.0**.
- **Governance:** Open Technical Steering Committee (TSC) chartered in **[`GOVERNANCE.md`](./GOVERNANCE.md)**. All normative specification changes require a public RFC in **[`rfcs/`](./rfcs)** and a passing `bun scripts/gconf.ts` gate.
