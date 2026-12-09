# GSP-1 — The GSIC Socket Protocol

**Specification v1.0** · Iteration 4 "PROTOCOL"

*Same chip, same determinism, browser or datacenter.*

- **Project**: GSIC-21 — Global System of Integrated Circuits, 21st Century
- **Authors**: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
- **License**: Apache-2.0
- **Status**: Implemented (reference runtime + browser bridge + verification suite)

---

## 1. Purpose

GSP-1 is the contract by which the world talks to a GSIC chip that runs
somewhere else. Before GSP-1, a chip lived in one of two places: your browser
tab (the Foundry), or a file on disk (a `.gsa` artifact). After GSP-1, a chip
lives **anywhere** — and can be driven from anywhere:

```
   browser ──POST /sessions (artifact + program)──▶ server
          ◀──session id + hashes─────────────────────
          ──POST /run, /pins, /rx ──────────────────▶  [the chip runs HERE]
          ◀──GET  /tx, /journal, /replay ───────────
          ◀──GET  /events (SSE: live cycle/energy/UART)──
```

Three properties are non-negotiable and enforced by the protocol itself:

1. **Admission by proof.** An artifact that arrives over the wire is re-hashed
   and its embedded self-certification vectors are re-run *before any session
   runs*. You never trust the sender; the artifact proves itself.
2. **The journal is the truth.** Every world input (pin change, RX byte, run,
   reset) is journaled with a sequence number and folded into a rolling
   `worldHash`. Results are derived, never stored as truth.
3. **Replay is the proof.** Re-executing an origin + journal on any conforming
   runtime reproduces the identical `stateHash`. The protocol does not merely
   promise determinism — it carries the proof on every reply.

## 2. Transport bindings

GSP-1 is transport-neutral. The wire contract is JSON envelopes.

| Binding | Status | Notes |
|---|---|---|
| **REST + SSE** | reference (implemented) | Works on any free host; zero dependencies; SSE for live streams |
| WebSocket | specified | For self-hosted runtimes wanting duplex; frame payloads identical to the SSE event payloads (§5); request envelopes identical to REST bodies |

The reference binding uses plain HTTP/1.1:

- Requests: `POST`/`GET`/`DELETE` with JSON bodies.
- Live stream: `GET …/events` → `text/event-stream` (SSE), keepalive comments every 15 s.

## 3. Endpoints (reference binding, base `/api/gsp/v1`)

| # | Method & path | Purpose |
|---|---|---|
| 1 | `GET /` | Machine-readable protocol descriptor (version, endpoints, limits, contracts) |
| 2 | `POST /fabricate` | The Virtual Fab over the wire: GSL source → certified `.gsa` artifact |
| 3 | `GET /sessions` | List live sessions |
| 4 | `POST /sessions` | Create a session — `{artifact \| builtinId, gasm, clockHz?}` |
| 5 | `GET /sessions/{id}` | Full snapshot + rest-point hashes |
| 6 | `DELETE /sessions/{id}` | Destroy a session |
| 7 | `POST /sessions/{id}/run` | `{mode: "halt" \| "cycles" \| "step", n?}` |
| 8 | `POST /sessions/{id}/reset` | Reload the program (journaled) |
| 9 | `POST /sessions/{id}/clock` | Arm/pause the live clock `{running: bool}` (host action, **not** journaled) |
| 10 | `POST /sessions/{id}/pins` | `{pin, value}` or `{pins: [{pin, value}, …]}` (journaled) |
| 11 | `POST /sessions/{id}/rx` | `{text}` or `{bytes: […]}` (journaled) |
| 12 | `GET /sessions/{id}/tx` | Drain new TX bytes since last drain (cursor) |
| 13 | `GET /sessions/{id}/journal` | The journal + `worldHash` + `stateHash` |
| 14 | `POST /sessions/{id}/replay` | The deterministic replay proof |
| 15 | `GET /sessions/{id}/events` | SSE live stream |
| 16 | `GET /sessions/{id}/export` | `.gsj` session journal export (file download) |
| 17 | `GET /registry` | The chip registry over the wire (read-only): `?q=` search, `?kind=` / `?tag=` / `?namespace=` filters, `?id=` full listing — proof still runs client-side at install (Iteration 12) |

### 3.1 Creating a session

```json
POST /api/gsp/v1/sessions
{
  "artifact": "<serialized .gsa text>",   // OR:
  "builtinId": "pragati",                 // pragati | pragati-gsl | aryabhata | gagan
  "gasm": "<assembly source>",
  "clockHz": 10000                        // optional live clock, 0 = manual
}
→ 201 { "ok": true, "data": { "id": "gsp-…", "chip": "…", "worldHash": "…", "stateHash": "…", … } }
```

### 3.2 Artifact admission (the gate every artifact passes)

`parseArtifact` → integrity re-hash (`REJECT` on mismatch) → recompile embedded
GSL source → re-run embedded vectors (`REJECT` on any failure). Only then is a
`Machine` built. Rejection code: `GSP-E04` with a `stage` detail.

### 3.3 Running

- `mode: "halt"` — run until the chip halts/faults or the protocol cycle
  budget is exhausted (`maxCyclesPerRun`).
- `mode: "cycles", n` — run until `CYCLE` advances by `n`.
- `mode: "step"` — exactly one instruction.
- **Live clock** — when a session is created with `clockHz > 0` and an SSE
  subscriber attaches, the runtime ticks at 10 Hz, executing
  `clockHz / 10` instructions per tick. Each tick is journaled as a `run`
  event with the exact instruction budget, so replay stays bit-exact even
  though wall-clock timing decides only *when* events are appended, never
  *what* they are. `POST /clock {running:false}` pauses the clock — a host
  action, deliberately not a journal event (the journal records what ran,
  never when); this is the deterministic freeze the Twin Proof uses.

## 4. Envelope

Every REST reply is exactly one of:

```json
{ "ok": true,  "data": … }
{ "ok": false, "error": { "code": "GSP-E01", "message": "…", "detail": … } }
```

## 5. SSE events (`/events`)

`data:` frames, one JSON payload each:

| `type` | Payload | When |
|---|---|---|
| `session` | `{id, chip, cycle, ereg, state}` | on attach (hello) |
| `run` | `{mode, retired, cycle, ereg, state, exitCode, fault, pinsOut, tx[]}` | every run/tick |
| `world` | `{op: "pin"\|"rx", …, worldHash}` | every journaled world input |
| `reset` | `{cycle, state}` | on reset |
| `destroy` | `{}` | on destroy |
| `notice` | `{message}` | runtime notices (e.g. replay mismatch alarms) |

## 6. The hash layer (the proof)

- **`worldHash`** — rolling SHA-256 fold over canonical journal events:
  `h₀ = sha256("GSIC-GSP1-WORLD")`, `hₙ = sha256(hₙ₋₁ ∥ canonicalJson(eventₙ))`.
  Canonical JSON = recursively key-sorted, no whitespace (same canonicalizer
  as GAF-1 artifacts).
- **`stateHash`** — SHA-256 over the canonical rest-point state:
  `{v, pc, regs, flags, cycle, ereg, pinsIn, pinsOut, machineState, exitCode,
  fault, instrRetired, chipRegs, mem (FULL memory image), tx (every TX byte
  ever drained by the session)}`. Computed at **rest points** (after runs, on
  snapshot/journal/replay/export requests) — never per tick.
- **Replay** — `POST /replay` re-executes origin + journal on a fresh private
  machine and compares `{worldHash, stateHash, cycle, ereg}`. The browser's
  **Twin Proof** does the same *locally in the tab* and compares against the
  server: `LOCAL == REMOTE == REPLAY`.

## 7. `.gsj` — GSIC Session Journal export (GSJ-1)

```json
{
  "gsj": { "format": "GSJ-1", "tool": "GSIC-21 SOCKET 1.0", "protocol": "GSP-1 v1.0",
           "exported": "…", "authors": ["…", "…"], "license": "Apache-2.0" },
  "origin": { "kind": "artifact" | "builtin", "chipName": "…", "artifactId": "…",
              "artifactText": "…", "builtinId": "…", "gasm": "…", "clockHz": 0 },
  "journal": [ { "seq": 1, "op": "pin", "pin": 3, "value": 1 }, … ],
  "result": { "worldHash": "…", "stateHash": "…", "cycle": …, "ereg": …,
              "state": "…", "exitCode": …, "fault": null, "txTotal": … }
}
```

A `.gsj` is the durable, shareable form of a run: feed it to any conforming
runtime to re-live the execution bit-exactly. (Registry import of `.gsj`
arrives with Iteration 12; time-travel UI with Iteration 17.)

## 8. Error catalog

| Code | HTTP | Meaning |
|---|---|---|
| `GSP-E01` | 404 | Unknown session |
| `GSP-E02` | 400 | Assembly failed on this runtime |
| `GSP-E03` | 400 | Invalid request body |
| `GSP-E04` | 400 | Artifact rejected (parse / integrity / compile / vectors) |
| `GSP-E05` | 429 | Session limit reached |
| `GSP-E06` | 429 | Journal full — session can no longer prove itself |
| `GSP-E07` | 429 | Run budget exceeded |
| `GSP-E08` | 400 | Invalid pin index |
| `GSP-E09` | 400 | RX batch too large |
| `GSP-E10` | 400 | Unknown builtin chip |
| `GSP-E11` | 500 | Replay mismatch — a determinism *violation alarm* |
| `GSP-E12` | 409 | Chip has faulted — reset first |
| `GSP-E13` | 400 | Route/method misuse |
| `GSP-E14` | 500 | Internal error (detail attached) |

## 9. Limits (part of the contract)

| Limit | Value |
|---|---|
| Concurrent sessions per runtime | 24 |
| Cycles per `run` call | 5,000,000 |
| Journal events per session | 4,096 |
| Idle reaping (no touch, no subscribers) | 30 min |
| GASM source size | 256 KiB |
| Artifact size | 512 KiB |
| Live clock | 1 .. 2,000,000 instructions/s (default 10,000) |
| SSE keepalive | 15 s |

## 10. Deployment notes

The reference runtime is **in-process and in-memory by design**: sessions are
ephemeral compute, anchored on `globalThis` (HMR-safe), reaped when idle.
This keeps GSP-1 deployable on any free host with zero infrastructure. The
protocol itself is deployment-neutral: because every reply is derived from
(origin, journal), a serverless or multi-node runtime can rebuild any session
from its `.gsj`. Durable storage of journals belongs to the Registry
(Iteration 12), not to the socket.

## 11. Client SDK

`src/lib/gsic/gsp-client.ts` — one class, every endpoint, zero dependencies,
browser + Node/Bun:

```ts
const gsp = new GspClient();                      // same-origin default
const s = await gsp.createSession({ builtinId: "pragati", gasm, clockHz: 10000 });
const stop = gsp.events(s.id, (ev) => console.log(ev));   // SSE
await gsp.run(s.id, { mode: "halt" });
const proof = await gsp.replay(s.id);             // proof.match === true
stop();
```

## 12. Conformance (what a runtime must guarantee)

1. Same origin + same journal → same `worldHash`, `stateHash`, `CYCLE`,
   `EREG`, TX bytes — on every conforming runtime, forever.
2. Artifacts are admitted only through the four-stage gate of §3.2.
3. Journals are append-only, sequence-numbered 1..N, and never rewritten.
4. `stateHash` covers at minimum: registers, full memory, pins, cycle, energy,
   chip registers, state, and all TX bytes drained by the session.
5. A replay mismatch MUST be reported (`GSP-E11` / `notice` event), never
   hidden.

---

*GSP-1 seeds: Iteration 5 BRIDGE (physical pins travel the same journal),
Iteration 9 VERIFY (journals as test evidence), Iteration 12 REGISTRY
(`.gsj` + artifact publishing), Iteration 17 OBSERVE (time-travel replay),
Iteration 19 SDKs, Iteration 20 STANDARD (this document is the embryo).*
