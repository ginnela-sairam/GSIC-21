# `gconf` — Standalone Language-Independent GSIC-21 Conformance Suite

**Spec Version:** `GCONF-3.0`  
**License:** `Apache-2.0` (Software/Vectors) · `CERN-OHL-S-2.0 OR Apache-2.0` (Hardware RTL Vectors)

`gconf` is the standalone, vendor-neutral conformance harness for the GSIC-21 ecosystem. Any implementation in any language or hardware target earns a cryptographically verifiable **`GSIC-21 Conformant`** badge by passing the golden vectors in [`gconf/vectors/golden-vectors.json`](vectors/golden-vectors.json).

---

## 1. Six Certified Execution Targets

`gconf` validates all six first-class targets out of the box:

1. **Rust JIT & Core (`rust-jit`):** `crates/gsic-engine` & `sdks/rust` (`cargo test`).
2. **WebAssembly / TypeScript Reference (`wasm-core`):** Deterministic `AISC-1` + 64-bit `RV64GC-X` (`Sv39` MMU & ELF64 Linux boot).
3. **WebGPU / `wgpu` Compute (`webgpu-npu`):** `TEJAS-X` & `MANAS-X` WGSL shaders and ONNX/GGUF INT8/Q16.16 tensor vectors.
4. **Python SDK (`python-sdk`):** Pure standard-library Python (`python3 -m gsic21`).
5. **C99 SDK (`c99-sdk`):** Zero-dependency ISO C99 (`libgsic21.a` / `gsic21` CLI).
6. **IEEE 1800 SystemVerilog RTL & VCD (`systemverilog-rtl`):** Synthesizable core, sequential radix-2/4 divider, synchronous 1RW SRAM wrapper, `TEJAS-2` systolic array, IEEE 1364 VCD waveform trace, and OpenROAD Sky130 (`tt_um_gsic21`) bundle.

---

## 2. Running `gconf`

```bash
# Run the full 6-target standalone conformance suite
bun scripts/gconf.ts

# Emit machine-readable JSON certificate
bun scripts/gconf.ts --json
```

---

## 3. Third-Party Adapter Contract

To certify an external implementation against `gconf/vectors/golden-vectors.json`, provide a CLI or HTTP adapter implementing:
- `asm <file.gasm> --json` $\rightarrow$ `{ "ok": true, "image": ["011007b7", ...], "entry": 0 }`
- `run <file.gasm> --json [--pin N:on|off] [--feed TEXT]` $\rightarrow$ `{ "ok": true, "state": "halted", "exit": 0, "cycles": 4, "ereg": 3, "tx": "", "regs": [...], "pinsOut": 0 }`
- `verify <chip.gsa>` $\rightarrow$ `{ "ok": true, "artifact_id": "PRAGATI-GSL@b2fcc9c5" }`
