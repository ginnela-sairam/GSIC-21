# RFC 0000: [Short Descriptive Title]

- **RFC Number:** `0000`
- **Title:** `[Short Descriptive Title]`
- **Author(s):** `[Human Name <email@domain.org> (@github-handle)]`
- **Working Group:** `[wg-isa-os | wg-hyper-fabric | wg-silicon | wg-cloud-device | wg-ecosystem]`
- **Status:** `DRAFT | IN-REVIEW | RATIFIED | WITHDRAWN`
- **Target Spec ID(s):** `[e.g., AISC-64, GSL-2, GSP-2]`
- **Constitutional Invariants Touched:** `NONE` *(Must be NONE; any RFC touching INV-1..INV-5 is unconstitutional per GOVERNANCE.md)*
- **License:** `Apache-2.0` (Software/Specs) / `CERN-OHL-S-2.0 OR Apache-2.0` (Hardware RTL)

---

## 1. Summary

One-paragraph engineering summary of the proposed architectural, compiler, protocol, or RTL change.

## 2. Motivation & Problem Statement

- Why is the existing specification insufficient?
- What concrete real-world workloads (Primary Cloud-OS, Secondary Mobile NPU, Industrial Edge PLC, or Sky130 ASIC tapeout) require this change?

## 3. Normative Specification

Specify the exact binary encodings, state transitions, cycle/energy costs (`CYCLE` / `EREG`), memory-mapped registers, or wire framing rules using RFC 2119 keywords (`MUST`, `MUST NOT`, `SHOULD`, `MAY`).

## 4. Backward Compatibility & Twin Proof Impact

- Does this preserve 100% bit-exact compatibility with frozen `AISC-1 v1.0` and `GAF-1` artifacts?
- How is the Twin Proof verified across Rust JIT, WASM, Python, C99, and SystemVerilog RTL?

## 5. Security, Watchdog & Fail-Safe Considerations

Document cryptographic verification, memory isolation (Sv39/Sv48 MMU or PMP), and hardware watchdog fail-safe behavior if the cloud link drops.

## 6. Standalone `gconf` Test Vectors

List the exact test vector IDs added to `gconf/vectors/golden-vectors.json` that mechanically verify this RFC.
