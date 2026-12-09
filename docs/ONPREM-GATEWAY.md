# The On-Prem Gateway Appliance — GSIC-21 Deployment Specification

**Iteration 19 "INDUSTRY" · deliverable 3: "On-prem gateway appliance spec"**

This document is an honest SPECIFICATION, not a shipped appliance: it
defines how an organization runs GSIC-21 silicon inside its own walls,
from parts that all exist and ship today. Nothing here requires a cloud
subscription, a license key, or trust in anyone else's server.

> Free forever. Your walls, your silicon, your law.

---

## 1 · Why on-prem

- **Data gravity**: world inputs (sensor streams, UART captures, pin
  traces) never leave the building. The GTR-1 flight recorder and GSN-1
  sessions are files — they stay wherever you put them.
- **Supply-chain law**: GSec policies (Iteration 11) and GSpec contracts
  (Iteration 19) run identically everywhere; an on-prem gate means the
  *evidence* is produced by machines you control.
- **Latency to the physical world**: GBP-1 (Iteration 6) bridges real
  hardware. Short wires, deterministic journal, same proofs.

## 2 · The three appliance profiles

### AP-1 · "The Desk Fab" (a laptop is enough)

The entire GSIC-21 stack is a Next.js application plus Bun; the SDKs are
zero-dependency. One developer machine runs:

| Layer | What | Needs |
|---|---|---|
| Foundry UI | the full web IDE (all 21 iterations' tabs) | any browser |
| GSP-1 server | chip sessions over REST + SSE | the Next.js app |
| Fabricator | GAF-1 artifacts, content-addressed | same app |
| Proofs | battery, GSpec gates, SDK twins | bun + python3 + gcc (+ cargo) |

**Reference BOM**: any 8 GB laptop. `bun install && bun run dev` — done.

### AP-2 · "The Team Gateway" (the departmental rack unit)

| Component | Reference implementation | Role |
|---|---|---|
| Gateway node | 1× small x86/ARM box, 4 GB RAM | runs the Next.js app (GSP-1 + registry + Foundry) |
| Edge bridges | Raspberry Pi 4/5 running `firmware/raspberry-pi/gsic_gateway.py` | GBP-1 serial ↔ GSP-1 agent; also runs headless |
| Micro bridges | ESP32 with `firmware/esp32-gsic-gateway/gsic-gateway.ino` | USB-serial GBP-1 endpoints at the bench |
| Storage | any NAS / git repo | the `.gsr` genome, `.gsa` chips, `.gsb` boards, `.gsc.json` contracts — all files |
| CI | the repo's own runner | `scripts/ci-gate.ts` + the battery (see `ci/`) |

**Sizing honesty**: the golden Machine retires ~20–50 M instructions per
second per core in TypeScript and more in C; the SDK C core runs the
2,000,000-instruction cap in well under a second. A 4 GB box serves a
department; scale horizontally — GSP-1 sessions are stateless files.

### AP-3 · "The Air-Gapped Fab" (no network, ever)

1. Sneakernet the repo (it is self-contained; `sdks/` and the battery
   need only bun + python3 + gcc, all installable from offline packages).
2. The registry is a file (`registry/gsic-genome.gsr`) — clone it, fork
   it, own it; imports merge deterministically by replay.
3. Proofs need no network: every admission-by-proof (GAF-1 vectors, GSB-1
   boards, GAC-1 courses, GSC-1 contracts) re-runs locally.
4. The Foundry runs at `localhost:3000` — a browser and a wall outlet.

## 3 · Security posture (what ships today)

- **Artifact admission by proof**: every `.gsa`/`.gsb`/`.gsr`/`.gac.json`
  /`.gsc.json` re-verifies its own hash and re-runs its embedded vectors
  on import — the registry trusts nothing.
- **GSec at the edge**: policies are law *inside* the machine (die starts
  DARK; PINW/PINR/LD/ST/TXP guarded pre-decode; sandboxed XINS under
  cycle/energy budgets). The same policy file governs local and gateway
  runs.
- **Silicon Firewall (GBP-1 firmware)**: boot-safe outputs, direction
  locks, current budgets, rate limits, watchdog — safety enforced in
  device firmware, not in a far-away server.
- **Audit**: deterministic, ordered GSec audit logs; GTR-1 traces with
  `traceHash`; GSN-1 net sessions with journal attestations.

## 4 · Operations runbook (the honest checklist)

| Concern | What to do |
|---|---|
| Backup | commit `registry/`, `chips/`, `boards/`, `systems/`, contracts — text files, git-native |
| Upgrade | pull; run the full battery (`scripts/baseline-battery.sh` lists every suite); the battery is the acceptance test |
| Rollback | artifacts are content-addressed — old ids resolve forever |
| Monitoring | GSP-1 `GET /api/gsp/v1` health; `worldHash`/`stateHash` divergence means non-determinism, which means a bug — file it |
| Access control | put the gateway behind your SSO; GSP-1 itself has no auth by design (it is a local silicon socket, like a serial port) |
| DR | the whole fab is a repo. Clone it elsewhere. Done. |

## 5 · What an appliance is NOT

- It is not a license server. There is no license.
- It is not a black box. Every artifact is a readable, hashable file.
- It is not "the cloud". It is the same law, your hardware, your walls.

---

*The appliance of GSIC-21 is a folder.* Copy it, and the fab is yours.

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
