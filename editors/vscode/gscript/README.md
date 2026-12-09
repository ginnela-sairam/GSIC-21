# GSIC-21 — VS Code Language Server (LSP) & Studio Extension

Full Language Server Protocol (LSP) support for the **GSIC-21** silicon and cloud-chip ecosystem:
- **Supported Files**: `.gsl` (GSIC Silicon Language), `.gasm` (GSIC Assembly), `.gscript` (GScript high-level language — uses `.gscript` exclusively so it never collides with `.gs` Google Apps Script / Gosu), and `gsic.manifest.yaml`.
- **LSP Features**:
  - **Diagnostics**: Real-time syntax, register, label, extension slot, and manifest validation.
  - **Hover**: Instant ISA instruction card (opcode, format, deterministic cycle latency, nano-joule energy cost) and GSL/GScript symbol info.
  - **Go-to-Definition**: Jump from GASM branch targets / `.equ` symbols to their declarations, from GSL `vectors` to `xins` blocks, and from GScript calls to `def` functions.
  - **One-Click Commands**:
    - `GSIC-21: Run Program on Deterministic Silicon Core` (`gsic21.run`)
    - `GSIC-21: Deploy Cloud-Chip & Emit Sky130 OpenROAD Bundle` (`gsic21.deploy`)
    - `GSIC-21: Verify Cross-Language & RTL Twin-Proof` (`gsic21.twinProof`)

*Apache-2.0 — Open source for all humanity.*
