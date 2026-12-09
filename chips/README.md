# chips/ — The GSIC-21 Chip Gallery

**A chip is a repo. A repo is a chip.**

Every `.gsa` file in this directory is a **GAF-1 GSIC Artifact** — a signed,
versioned, self-certifying piece of cloud silicon, fabricated by the Virtual
Fab (Iteration 3 "FABRIC"). These files are the proof that the pipeline works:
fork them, import them, remix them.

## How to use a chip

1. Open the [GSIC-21 Foundry](../README.md) — any browser, zero install.
2. Go to the **FABRIC** tab → **IMPORT .GSA** → pick a file below.
3. The Fab re-verifies the content hash and re-runs every embedded vector.
   If both pass, the chip is socketed and ready — you never trusted the
   author; the artifact proved itself.
4. Edit its source in the GSL tab, hit **FABRICATE**, and you have a fork:
   your artifact records its parent lineage automatically.

## Published artifacts

| Artifact | ID | Die | Energy | Vectors | What it is |
|---|---|---|---|---|---|
| [`PRAGATI-GSL_b2fcc9c5.gsa`](PRAGATI-GSL_b2fcc9c5.gsa) | `PRAGATI-GSL@b2fcc9c5` | 6.087 mm² | A++ | 5 | The Iteration-1 reference chip, re-expressed in GSL — bit-exact twin (CRC8 · SENS · PACK). |
| [`ARYABHATA-G1_f1cda8e8.gsa`](ARYABHATA-G1_f1cda8e8.gsa) | `ARYABHATA-G1@f1cda8e8` | 3.879 mm² | A+ | 8 | Mathematics accelerator — MULH · SQRT · POPC · CLZ · BSWAP. Includes the FAULT-vector proof. |
| [`GAGAN-C1_33e8d994.gsa`](GAGAN-C1_33e8d994.gsa) | `GAGAN-C1@33e8d994` | 2.882 mm² | A++ | 5 | Cloud-mapped I/O training chip — the founder's GISC-21 CMIO concepts (SYNC · PKTIN · ACTOUT · TELEM). |

## Publish your own

Commit your `.gsa` to a GitHub repo (this directory, or your own), and the
artifact's content-addressed ID — `NAME@hhhhhhhh` — is its permanent,
tamper-evident identity. The community Registry (Iteration 12) grows directly
from this convention.

Fabricated by **GSIC-21 FABRIC 1.0** · GAF-1 · gsic-sha256-v1
· Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
