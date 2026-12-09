# GSIC-21 Open-Source Governance Charter (`GOVERNANCE.md`)

**Status:** Ratified (v3.0 Global Launch)  
**Software / Runtime / SDK License:** `Apache-2.0`  
**Hardware RTL / OpenROAD Silicon License:** `CERN-OHL-S-2.0 OR Apache-2.0` (Dual-Licensed)

---

## 1. Mission & Constitutional Invariants

GSIC-21 (**Global System of Integrated Circuits for the 21st Century**) is an open, vendor-neutral cloud-chip and real-silicon architecture. Governance is modeled on the battle-tested structures of the **Linux Kernel**, **RISC-V International**, and the **Rust Project**: human maintainers, transparent public RFCs via GitHub Pull Requests, and mechanical conformance (`gconf`).

> **Non-Negotiable Rule on Legal & Voting Membership:**  
> Only natural human contributors and elected human working-group representatives may hold voting seats on the Technical Steering Committee (TSC) or sign governance ballots. AI coding assistants and automated tools are engineering instruments—never legal authors, copyright holders, or voting board members.

Every governance decision is bound by the **Five Constitutional Invariants**:

1. **`INV-1` · Free Forever:** All specifications, compilers, simulators, SDKs, and reference RTL designs remain open-source forever under **Apache-2.0** (software/SDKs/runtime) and **CERN-OHL-S v2 or Apache-2.0** (SystemVerilog RTL & OpenROAD physical design). No proprietary field-of-use restrictions or royalty gates may ever be added.
2. **`INV-2` · Architectural Determinism:** Given identical program images and world inputs, all conformant deterministic cores (`AISC-1` and deterministic `RV64GC-X` profiles) must produce identical architectural state, `CYCLE` counts, `EREG` nanojoule accounting, and I/O streams across every language and host architecture.
3. **`INV-3` · Frozen Base ISA Contract:** Ratified ISA baselines (`AISC-1 v1.0` and `AISC-64 / RV64GC-X v2.0`) never break backward compatibility. Domain-specific instructions extend via `XINS` (`custom-0..3` in RV64GC-X).
4. **`INV-4` · Content-Addressed Identity:** Every chip artifact (`.gsa`), board (`.gsb`), and OCI registry manifest is identified by its full 256-bit SHA-256 content digest (`sha256:<64-hex>`) and recorded in an append-only Sigstore/Rekor-compatible transparency log.
5. **`INV-5` · Mechanical Conformance (`gconf`):** No implementation is conformant by decree; every implementation—including the official Rust JIT, WASM, WebGPU, Python, C99, and SystemVerilog RTL targets—earns its `GSIC-21 Conformant` badge by passing the standalone `gconf` test vector suite in CI.

---

## 2. Governance Structure: Founder $\rightarrow$ Technical Steering Committee (TSC)

### 2.1 Founder & TSC Chair
- **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** serves as the Founder and inaugural Chair of the Technical Steering Committee (TSC).
- The Chair stewards the constitutional invariants, coordinates release milestones, and holds the ratification gavel once an RFC achieves TSC consensus and passes all `gconf` CI gates.

### 2.2 Technical Steering Committee (TSC)
The TSC consists of human leads representing the five core working groups:
1. **ISA & OS Kernel WG (`wg-isa-os`):** `AISC-1`, `AISC-64 / RV64GC-X`, Sv39/Sv48 MMU, Linux/BusyBox & POSIX layers.
2. **Compiler, JIT & Hyper-Fabric WG (`wg-hyper-fabric`):** `GSL v2`, Cranelift JIT, WASM Web Worker, `wgpu`/CUDA `MANAS-X` & `TEJAS-X` offload, and `OMKAR-X` distributed scheduling.
3. **Silicon RTL & OpenROAD Tapeout WG (`wg-silicon`):** IEEE 1800 SystemVerilog synthesis, `TEJAS-2` systolic arrays, iCE40/ECP5/Xilinx FPGAs, and OpenROAD Sky130 (`tt_um_gsic21`) ASIC flows.
4. **Cloud-Chip OS & Device Bridge WG (`wg-cloud-device`):** `GSP-2` binary streaming, multi-tenant runtime daemon, `GBP-2` HMAC hardware bridge, and `/device` QR phone shell.
5. **SDKs, Conformance (`gconf`) & University Academy WG (`wg-ecosystem`):** TypeScript/CLI, Python, Rust, and C99 SDKs, OCI Federated Registry, `gconf` test vectors, and the 18-lab University Pack.

### 2.3 Becoming a Maintainer & TSC Member
- Any human contributor who lands 3+ non-trivial pull requests or maintains an ecosystem package/RFC may be nominated for Working Group Maintainership.
- TSC seats are ratified annually by active maintainers or upon nomination by a Working Group and unanimous confirmation by seated TSC members.

---

## 3. The GitHub PR-Based RFC Process (`rfcs/`)

All normative changes to an ISA, language grammar (`GSL v2`, `GFlow`, `GScript`, `GSpec`), wire protocol (`GSP-2`, `GBP-2`), or RTL ABI must follow the public RFC workflow:

1. **Draft (`rfcs/0000-template.md`):** Fork the repository, copy `rfcs/0000-template.md` to `rfcs/NNNN-short-title.md`, and open a Pull Request against the `main` branch.
2. **Reference Implementation & `gconf` Vectors:** Every normative RFC PR must link or include a reference implementation and golden test vectors in `gconf/vectors/golden-vectors.json`.
3. **Public Review Period (Minimum 7 Days):** Community engineers and WG maintainers review the PR using standard GitHub code review.
4. **Consensus & Ratification:** Once all blocking technical concerns are resolved, `scripts/check-docs-sync.ts` and `gconf` pass green in CI, and the relevant WG leads approve, the TSC Chair merges the RFC PR and assigns it `Status: RATIFIED`.

### Active Ratified RFCs
| RFC | Title | Spec IDs | Status |
| :--- | :--- | :--- | :--- |
| [`rfcs/0000-template.md`](rfcs/0000-template.md) | Standard GSIC-21 RFC Template | `GSB-1` | Template |
| [`rfcs/0001-aisc64-rv64x.md`](rfcs/0001-aisc64-rv64x.md) | 64-Bit `RV64GC-X` Primary OS-Capable Architecture & Sv39/Sv48 MMU | `AISC-64`, `GARCH-2` | RATIFIED |
| [`rfcs/0002-gsl-v2.md`](rfcs/0002-gsl-v2.md) | `GSL v2` Dual-Lowering to IEEE 1800 SystemVerilog RTL & Cranelift JIT | `GSL-2`, `GSY-1` | RATIFIED |
| [`rfcs/0003-gsp2-gbp2-split.md`](rfcs/0003-gsp2-gbp2-split.md) | `GSP-2` Binary Cloud Protocol, `GBP-2` HMAC Hardware Bridge & `GSIC-SPLIT` | `GSP-2`, `GBP-2` | RATIFIED |

---

## 4. Dual Licensing Policy

To ensure maximum adoption across both cloud software and physical semiconductor fabrication:
- **Software, Compilers, Simulators, Cloud Daemon, Studio UI & SDKs:** Licensed under the **Apache License, Version 2.0 (`Apache-2.0`)**.
- **SystemVerilog RTL, TEJAS-2 Systolic Arrays, FPGA Wrappers & OpenROAD Sky130 Physical Designs:** Dual-licensed under the **CERN Open Hardware Licence Version 2 — Strongly Reciprocal (`CERN-OHL-S-2.0`) OR `Apache-2.0`**, at the recipient's option.
