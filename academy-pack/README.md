# GSIC-21 University & GitHub Classroom Lab Pack (`/academy-pack`)

Welcome to the **GSIC-21 University Lab Pack** — a turnkey, zero-install, deterministically graded computer architecture and custom silicon curriculum ready for immediate adoption in university courses or GitHub Classroom.

---

## 1. Curriculum Structure (3 Courses · 18 Self-Certifying Labs)

Every lab runs on the exact same cycle-accurate, energy-metered `AISC-1` / `RV64GC-X` silicon simulator and emits a notarized SHA-256 `labHash` and per-course `transcriptHash`:

| Course | Title | Labs | Core Topics |
| :--- | :--- | :---: | :--- |
| **GSIC 101** | Foundations of Silicon | 6 | Registers (`R0..R7`), ALU flags (`Z,N,C,V`), GPIO pins (`PINR`/`PINW`), UART TX, branching loops, linear SRAM (`LD`/`ST`). |
| **GSIC 201** | Systems & Custom Extensions | 6 | High-level `GScript` compilation, custom `XINS` hardware instructions (`CRC8`, `SQRT`), and authoring custom silicon instructions & state registers in `GSL`. |
| **GSIC 301** | Spoken & Autonomous Silicon | 6 | Hardware verification vectors, strict nanojoule (`EREG`) and cycle (`CYCLE`) budgets, spoken silicon (`GVox`), and full-chip capstone synthesis. |

---

## 2. One-Command Local & CI Autograding

Run the standalone autograder locally or inside GitHub Classroom Actions:

```bash
# 1. Verify all 18 Academy labs and compute cryptographic course transcripts
bun academy-pack/grade.ts

# 2. Emit machine-readable JSON transcript for GitHub Classroom / LMS import
bun academy-pack/grade.ts --json

# 3. Run the language-independent GCONF-3.0 conformance suite across all 6 targets
bun scripts/gconf.ts
```

---

## 3. Setting Up GitHub Classroom in 60 Seconds

1. Create a new assignment in **GitHub Classroom** using this repository as the template.
2. Copy `.github/workflows/autograde.yml` from `academy-pack/.github/workflows/autograde.yml` (or keep it enabled in your template repo).
3. On every student `git push`, GitHub Actions executes `bun scripts/gconf.ts` and `bun academy-pack/grade.ts`, verifying all 18 lab criteria and uploading a tamper-evident `classroom-transcript.json` artifact.

---

## 4. Open Licensing for Academia

- **Courseware & Lab Specifications:** `CC BY-SA 4.0`
- **Simulator, Compilers, SDKs & Autograder:** `Apache-2.0`
- **Synthesizable SystemVerilog RTL & OpenROAD Sky130 Scripts:** `CERN-OHL-S-2.0` (or `Apache-2.0`)
