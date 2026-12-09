# boards/ — The GSIC-21 Board Gallery

**A board is a repo. A repo is a board.**

Every `.gsb` file in this directory is a **GSB-1 GSIC Board Artifact** — a
signed, content-addressed description of a complete virtual backplane: the
chips, their socket programs, the wires, the buses and the GICP mailbox
(Iteration 7 "CLUSTER"). Fork them, import them, remix them.

## How to use a board

1. Open the [GSIC-21 Foundry](../README.md) — any browser, zero install.
2. Go to the **CLUSTER** tab → **IMPORT .GSB** → pick a file below.
3. The composer re-verifies the content hash, re-compiles the GNet source,
   re-assembles every socket program and admits every embedded chip artifact
   **by proof**. Only then does the board mount — you never trusted the
   author; the board proved itself.
4. Edit the GNet source, hit **COMPILE BOARD**, and you have a fork: your
   artifact records its parent lineage automatically.

## Published boards

| Board | ID | Sockets | Nets | Mailbox | What it is |
|---|---|---|---|---|---|
| [`RING-3_5546eb6f.gsb`](RING-3_5546eb6f.gsb) | `RING-3@5546eb6f` | 3 × PRAGATI-G1 | 3 wires | — | The signal ring: a pulse travels A → B → C → A forever, one hop per tick. |
| [`DISCOVERY-1_231eaf7d.gsb`](DISCOVERY-1_231eaf7d.gsb) | `DISCOVERY-1@231eaf7d` | PRAGATI + GAGAN + ARYABHATA | — | 3 sockets | **Chips find each other**: the CPU discovers its neighbors by name hash and asks both a question over the mailbox. |
| [`PIPELINE-1_9e5dab97.gsb`](PIPELINE-1_9e5dab97.gsb) | `PIPELINE-1@9e5dab97` | GAGAN + PRAGATI + ARYABHATA | 1 wire + SENSE[4] bus | 3 sockets | The world-driven pipeline: sense over the bus, compute on the oracle, answer over the mailbox. |

## Publish your own

Commit your `.gsb` to a GitHub repo (this directory, or your own), and the
artifact's content hash *is* its identity — same board, same ID, forever.
Boards exported after a run carry their **session record**: the journal and
the attestation, so anyone can re-live the run via the Cluster Twin Proof.

---

*GSIC-21 · Iteration 7 "CLUSTER" · Apache-2.0 · free forever, for all humanity.*
