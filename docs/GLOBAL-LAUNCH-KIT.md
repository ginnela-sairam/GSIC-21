# GSIC-21 v3.0 — Engineering-Honest Global Launch Kit

This document provides the complete, reproducible verification checklist, factual inventory, and deployment runbook for the **GSIC-21 v3.0 Global Launch (Iteration 28)**.

Every number in this kit is enforced in CI by **`bun scripts/check-docs-sync.ts`**—if any count in documentation drifts from the live codebase, the build fails immediately.

---

## 1. Verified Codebase Inventory (Enforced by `scripts/check-docs-sync.ts`)

| Artifact / Subsystem | Exact Count | Source of Truth in Repository | Verification Command |
| :--- | :---: | :--- | :--- |
| **Ratified Specifications (`SPECS`)** | **22** | `src/lib/gsic/standards.ts` (`SPECS.length`) | `bun scripts/test-standards.ts` |
| **Studio Workspaces** | **4** | `src/app/page.tsx` (**1. Build**, **2. Simulate**, **3. Verify & Silicon**, **4. Cloud & Hardware**) | `bun scripts/test-iter27-silicon-dx.ts` |
| **OCI Federated Registry Seed Chips** | **10** | `src/lib/gsic/federated-registry.ts` (`SEEDED_FEDERATED_CHIPS.length`) | `bun scripts/test-iter28-global-launch.ts` |
| **Built-In Genome Catalog Entries** | **27** | `src/lib/gsic/registry.ts` (`GENOME_ENTRIES.length`: 3 builtin + 10 presets + 11 showcases + 3 boards) | `bun scripts/test-registry.ts` |
| **`AISC-1` Base Instructions** | **60** | `src/lib/gsic/isa-spec.ts` (`BASE_ISA.length`) | `bun scripts/test-p0-fixes.ts` |
| **Academy Courses & Self-Certifying Labs** | **3 courses / 18 labs** | `src/lib/gsic/academy.ts` (`COURSES`) & `academy-pack/classroom-manifest.json` | `bun academy-pack/grade.ts` |
| **Standalone `GCONF-3.0` Target Checks** | **6 targets / 20 checks** | `gconf/vectors/golden-vectors.json` & `src/lib/gsic/gconf.ts` | `bun scripts/gconf.ts` |
| **Internal `GCONF-1` L1+L2 Checks** | **52 checks** | `src/lib/gsic/standards.ts` (`runConformanceSuite()`) | `bun scripts/test-standards.ts` |
| **Public Ratified RFC Documents** | **4 files (`0000`..`0003`)** | `rfcs/0000-template.md` .. `rfcs/0003-gsp2-gbp2-split.md` | `bun scripts/check-docs-sync.ts` |
| **Voting Board Human-Only Seat Rule** | **2 seats (`SAIRAM`, `TSC`)** | `GOVERNANCE.md` & `src/lib/gsic/standards.ts` (`FOUNDING_BOARD`, zero AI assistants) | `bun scripts/check-docs-sync.ts` |

---

## 2. The 10 Seeded OCI Federated Cloud Chips (`GSR-2-OCI`)

Every chip in `/api/gsp/v2/registry` carries a full 256-bit `sha256:<64-hex>` digest, a pinned Ed25519 namespace signature, and an RFC 6962 Merkle inclusion proof in the Sigstore/Rekor-compatible transparency log:

1. **`official/linux-primary-soc-64`** (`RV64GC-X`) — 64-bit Linux 6.12 BusyBox Primary Cloud SoC with Sv39 MMU, `CLINT`/`PLIC`, VirtIO, and `custom-0` `CRC8_64` + `TENSOR_DOT64`.
2. **`official/phone-ai-superchip`** (`RV64GC-X`) — QR-paired Primary/Secondary smartphone Cloud Super-SoC with 60 fps `virtio-gpu` streaming and `MANAS-X` INT8/Q16.16 vision + LLM coprocessor.
3. **`industrial/esp32-industrial-plc`** (`AISC-1`) — Watchdog-safe `GBP-2` I2C/SPI/CAN hardware bridge chip with deterministic fail-safe `SafeState` output masks.
4. **`silicon/tejas-systolic-fpga`** (`AISC-1`) — Synthesizable 4×4 INT8 `TEJAS-2` systolic array + OpenROAD Sky130A (`tt_um_gsic21`) reference chip.
5. **`official/arya-math-dsp`** (`AISC-1`) — 64-bit widening multiply (`MULH`), integer square root (`SQRT`), and bit-manipulation DSP coprocessor.
6. **`security/crypton-crc-vault`** (`AISC-1`) — Hardware CRC-8/MAXIM packet verifier and deterministic telemetry sealer.
7. **`iot/weather-edge-sensor`** (`AISC-1`) — Low-power environmental sensor fusion and rolling-window anomaly detector.
8. **`academy/blinky-academy-101`** (`AISC-1`) — Canonical `SILICON-101` teaching microcontroller for GPIO and cycle budgeting.
9. **`community/echo-uart-stream`** (`AISC-1`) — Full-duplex UART line processor and deterministic frame router.
10. **`iot/quiet-low-power-iot`** (`AISC-1`) — Sub-nanojoule `WAIT`-disciplined sleep/wake duty-cycle controller.

---

## 3. 60-Second Global Deployment Runbook

### A. Web Studio (`apps/studio`)
- **One-Click Vercel:** Uses [`vercel.json`](../vercel.json) and the **Deploy with Vercel** button in [`README.md`](../README.md).
- **Local / Self-Hosted:** `bun install && bun run build && bun run start`

### B. Cloud-Chip Runtime Cluster (`services/cloud-node`)
- **Docker:** `docker compose up -d --build`
- **Fly.io:** `fly launch --config fly.toml && fly deploy`
- **Kubernetes / Helm:** `helm install gsic-cloud-node ./deploy/helm/gsic-cloud-node`

### C. University & GitHub Classroom Adoption (`academy-pack/`)
- Use [`academy-pack/`](../academy-pack) with `.github/workflows/autograde.yml` to automatically grade all 18 labs on every student `git push` via `bun academy-pack/grade.ts`.

### D. Launch Announcements (`docs/LAUNCH-POSTS.md`)
- Ready-to-post copy for **Show HN**, **Reddit (`r/RISCV`, `r/LocalLLaMA`, `r/hardware`)**, **LinkedIn / Universities**, and the **90-Second Live Demo Video Script** are in [`docs/LAUNCH-POSTS.md`](./LAUNCH-POSTS.md).
