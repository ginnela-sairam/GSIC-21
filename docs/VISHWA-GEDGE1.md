# GEDGE-1 · Zero-Install Edge Micro-VM, Deterministic Cloud-Device Pin Bridge & `<gsic-chip>` Universal Cartridge

**Specification ID:** `GEDGE-1`  
**Version:** `1.0`  
**Iteration:** `28` (`VISHWA`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

Iteration 28 (`VISHWA` — Sanskrit for *"The Universe / All-Pervading"*) completes Phase II (Iterations 22–28) of the GSIC-21 stack. It packages any GSIC-21 virtual die into a universal, zero-install edge micro-VM (`GEDGE-1`) that can:
1. Suspend mid-execution on a cloud server, serialize its sparse 64 KiB die state into a content-addressed `.gedge.json` capsule (`capsuleHash`), migrate over the wire to a browser or IoT gateway, and resume without losing a single clock cycle or nanojoule.
2. Bridge virtual GPIO pins and UART streams to physical microcontrollers over `WEBSERIAL-UART`, `WEBBLUETOOTH-GATT`, and `MQTT-WS-BRIDGE` frames (`GEDGE-1/IO`).
3. Embed directly into any webpage or documentation site via the `<gsic-chip>` Web Component cartridge or run at the serverless network edge (Cloudflare Workers / Vercel Edge / Deno).

---

## 2 · Normative Clauses

### `GEDGE-1/C1` — Content-Addressed Live Migration Capsule (`capsuleHash`)
`exportEdgeCapsule` serializes the full architectural state (`pc`, `regs[0..15]`, `flags`, `status`, `exitCode`, `cycles`, `deciNJ`, `pinsIn`, `pinsOut`, `uartTx`, `uartRx`, and non-zero `sparseMem` tuples) and stamps a SHA-256 `capsuleHash`. Tampered capsules fail verification in `restoreEdgeCapsule` with `GEDGE-E02`.

### `GEDGE-1/C2` — Cryptographically Notarized Hardware Bridge Frames (`GEDGE-1/IO`)
Physical pin and UART transactions across `WEBSERIAL-UART`, `WEBBLUETOOTH-GATT`, and `MQTT-WS-BRIDGE` are wrapped in `GEDGE-1/IO` frames stamped with `cycleStamp` and verified via `frameHash`.

### `GEDGE-1/C3` — Universal `<gsic-chip>` Web Cartridge & Edge Worker Emitter
`generateEmbeddableCartridge` emits a self-contained HTML `<gsic-chip>` Custom Element snippet, a serverless Edge Worker handler, and a one-line CLI invocation bound to `capsuleHash`.

### `GEDGE-1/C4` — The Vishwa Edge Migration Twin Proof
Suspending a running die at any instruction boundary `K >= 1`, exporting its `GEDGE-1` capsule, restoring it on a separate machine instance, and running to completion must produce the exact same final `stateHash`, `CYCLE`, `EREG`, register file, output pins, UART bytes, and `exitCode` as an uninterrupted run.
