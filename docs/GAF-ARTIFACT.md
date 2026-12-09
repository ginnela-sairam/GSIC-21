# GAF-1 — The GSIC Artifact Format

**The cloud GDS-II. How a chip becomes a file, a file becomes a repo, and a
repo becomes silicon anyone can trust — without trusting anyone.**

Iteration 3 "FABRIC" · Authors: Ginnela Someswara Sai Ram Prasad (Sairam
Ginnela) & Z.AI · Apache-2.0

---

## 1. Why an artifact format?

Iterations 1–2 built the silicon: a frozen ISA (AISC-1 PRAGATI), a language to
describe chips (GSL), and a deterministic machine to run them. Iteration 3
answers the next question: **how does a chip travel?**

Physical chips travel as GDS-II files — opaque, tool-bound, and meaningful
only at a fab. GSIC chips travel as **`.gsa` artifacts**: human-readable JSON
that carries the chip's complete definition, its source, its proof, and its
identity. You can email one, commit one to a repo, fork one in a browser.

## 2. The three contracts

### 2.1 Content-addressed identity

The artifact's ID is the first 8 hex chars of the SHA-256 of its canonical
content:

```
ARYABHATA-G1@f1cda8e8
```

The **hashed payload** is: the chip manifest, the GSL source, the vectors,
the resource report and the lint findings — canonicalized as JSON with
recursively sorted keys and no whitespace.

Deliberately **outside** the hash:

| Field | Why outside |
|---|---|
| `gsa.created` (timestamp) | Identity must not depend on fabrication time |
| `lineage.parent` | The hash answers *what* the chip is, not where it came from |

Consequences (all enforced by tests):

- Same source fabricated twice, a year apart → **same artifact ID**.
- Forking with a recorded parent → **same artifact ID** as your twin; only the
  lineage differs.
- Any edit to source, vectors or manifest → **different ID**, and a mismatch
  against the embedded hash.

This is the git-blob model applied to silicon: identity **is** content.

### 2.2 Self-certification (VECTORS-1)

Artifacts embed their own test vectors, written by the chip author in GSL:

```
vectors {
    MULH (123, 456)              => 0;
    MULH (2147483647, 2147483647) => 1073741823;
    SQRT (-1, 0)                 => FAULT;
}
```

Semantics (VECTORS-1): on a fresh machine, set `R1 = rs`, `R2 = rt`, execute
one `XINS slot, R3, R1, R2` instruction, then require `R3 === expect` — or,
for `FAULT` vectors, require the machine to fault. Extensions that do not
write `rd` are certified by their side effects only to the extent the vectors
express; richer contracts (pins, memory, chip registers, energy bounds) are
reserved for **VECTORS-2** in Iteration 9 (GTest).

On **import**, the Fab re-runs every embedded vector on the importer's own
machine. You never trust the author; the artifact proves itself. A chip whose
vectors fail at fabrication **cannot ship** — the pipeline blocks it.

### 2.3 Fork lineage

An artifact may record `lineage.parent` — the payload hash of the artifact it
was edited from. The Foundry sets this automatically: import someone's chip,
edit the source, fabricate, and your artifact records its ancestor. Chip
family trees become first-class data (the Iteration-12 Registry grows from
this).

## 3. File structure

```json
{
  "gsa": {
    "format": "GAF-1",
    "tool": "GSIC-21 FABRIC 1.0",
    "authors": ["Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)", "Z.AI"],
    "license": "Apache-2.0",
    "created": "2026-11-01T00:00:00.000Z"
  },
  "chip": {
    "name": "ARYABHATA-G1", "version": "1.0.0", "vendor": "GSIC Community",
    "desc": "…",
    "pinsInCount": 4, "pinsOutCount": 4,
    "banksIn":  [{ "name": "operands", "count": 4 }],
    "banksOut": [{ "name": "flags", "count": 4 }],
    "memWords": 8192,
    "regs":     [{ "name": "ops", "width": 32, "init": 0 }],
    "xins": [
      { "name": "MULH", "slot": 0, "operands": ["rd", "rs", "rt"],
        "cycles": 4, "energy": 4, "doc": "…" }
    ]
  },
  "source":  "chip ARYABHATA-G1 { … }",
  "vectors": [{ "ext": "MULH", "slot": 0, "rs": 123, "rt": 456,
               "expect": 0, "expectFault": false, "line": 207 }],
  "resources": { "process": "CLOUD-180", "areaMM2": 3.879, "…": "…" },
  "lint":    [{ "severity": "info", "code": "F009", "message": "…" }],
  "lineage": { "parent": null, "note": "…" },
  "integrity": {
    "algorithm": "gsic-sha256-v1",
    "payloadHash": "f1cda8e8…64 hex chars…",
    "artifactId": "ARYABHATA-G1@f1cda8e8"
  }
}
```

## 4. The fabrication pipeline

```
source ──► PARSE ──► LINT ──► RESOURCES ──► VECTORS ──► SIGN ──► .gsa
           (GSL)    (DRC-lite) (CLOUD-180)  (self-test)  (SHA-256)
```

| Stage | What it does | Failure means |
|---|---|---|
| PARSE | Full GSL toolchain: lexer → parser → semantic checker | no artifact, editor diagnostics |
| LINT | DRC-lite design rules (below); **errors** block, warnings advise | no artifact, findings shown |
| RESOURCES | Die area, energy class, complexity on CLOUD-180 | informational |
| VECTORS | Run every embedded vector on a fresh machine | no artifact — a chip that cannot prove itself cannot ship |
| SIGN | Canonical-JSON → SHA-256 → identity | — |

## 5. Lint catalog (DRC-lite)

| Code | Severity | Rule |
|---|---|---|
| F001 | warn | No self-test vectors — the chip is uncertified |
| F002 | warn | Extension slower than 32 cycles |
| F003 | warn | Extension thirstier than 16 nJ/op |
| F004 | info | Largest cloud die (16384 words) selected |
| F005 | warn | No input pins — cannot hear the world |
| F006 | warn | No output pins — cannot answer the world |
| F007 | info | Pre-release version (0.x) |
| F008 | warn | Description shorter than 20 chars |
| F009 | info | Statistics (lines, extensions, registers, vectors) |

## 6. The CLOUD-180 resource model

Area estimates model a virtual 180 nm-class cloud process. Deterministic,
documented, and identical everywhere:

```
area    = 1.20 mm²            (AISC-1 core)
        + memWords × 4.0/16384 (SRAM: 64 KiB → 4.00 mm²)
        + (pinsIn + pinsOut) × 0.008   (pad ring)
        + extensions × 0.12     (XINS blocks)
        + chipRegs × 0.015      (register file)
```

Energy classes (EU-label style) from mean declared energy per extension op:
≤1 nJ `A+++` · ≤2 `A++` · ≤4 `A+` · ≤8 `A` · ≤16 `B` · ≤32 `C` · ≤64 `D` ·
else `E`. Extension-less chips are class `A` (base core only).

Complexity index (0–100): `ext×6 + regs×2.5 + pins×0.4 + memWords/2048 +
lines×0.05`, clamped.

## 7. Import & certification contract

When any GSIC runtime accepts a `.gsa`:

1. **Structural parse** — must be GAF-1 JSON with manifest, source, integrity.
2. **Integrity** — recompute the payload hash; mismatch ⇒ reject as corrupted
   or forged (the Foundry refuses to socket it).
3. **Recompile** — the embedded source must compile to the same manifest.
4. **Re-certify** — re-run all vectors on the local machine. Failures ⇒ the
   artifact may run but is flagged UNCERTIFIED (Iteration 11 "GSec" tightens
   this into policy).

## 8. Chips as repos

The repository's `chips/` directory is a living gallery: every artifact there
was fabricated by the same pipeline any user gets, and re-certifies on import.
The convention for the community:

- A chip is a `.gsa` file — commit it anywhere (repo, gist, release).
- Its `NAME@hash` identity is permanent and tamper-evident.
- Fork = import, edit, fabricate. Lineage is recorded automatically.

## 9. Reference implementation

`src/lib/gsic/fabric.ts` (pipeline, lint, resources, certification, die
layout) and `src/lib/gsic/sha256.ts` (pure, synchronous, zero-dependency
SHA-256 — FIPS 180-4 test vectors + node:crypto cross-checks in
`scripts/test-gsic.ts` §19–27).

**Verification: 168/168 architectural checks green.**
