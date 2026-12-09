# GMESH-1 · Zero-Backend Global Browser-to-Browser Cluster Fabric & Byzantine Verifiable Compute

**Specification ID:** `GMESH-1`  
**Version:** `1.0`  
**Iteration:** `24` (`MESH`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

A cloud chip that belongs to humanity cannot rely on proprietary central servers to scale across devices. `GMESH-1` turns any collection of browsers, phones, and edge nodes into a peer-to-peer supercomputer mesh with cryptographic Byzantine fault tolerance (`2f + 1` quorum over Ed25519 shard receipts).

---

## 2 · Normative Clauses

### `GMESH-1/C1` — Serverless WebRTC / BroadcastChannel SDP Pairing
Peers exchange content-hashed `GMESH-1/SDP` signaling tokens (`protocol`, `peerId`, `fingerprint`, `iceUfrag`, `dataChannelLabel`, `sdpHash`) to establish direct browser-to-browser or cross-tab data channels without central coordinator lock-in.

### `GMESH-1/C2` — Ed25519 Signed Shard Receipts
Every replica executing a shard signs the canonical digest `GMESH-1|epoch=<E>|shard=<S>|exit=<X>|cycles=<C>|deciNJ=<J>|state=<H>` with its Ed25519 private key. Forged or corrupted signatures are rejected immediately with `GMESH-E05`.

### `GMESH-1/C3` — `2f + 1` Byzantine Quorum & Automatic Slashing
Each shard is replicated across 3 peers (`2f + 1` for `f = 1`). A shard commits only when at least 2 valid-signature receipts match bit-for-bit on `payloadDigest`. Any replica submitting a forged signature or a divergent state/cycle/energy claim is slashed (`reputationScore = 0`, `slashed = true`).

### `GMESH-1/C4` — The Mesh Byzantine Twin Proof & Epoch Merkle Root
Committed shard digests fold into a deterministic binary SHA-256 `merkleRoot`. A mesh containing a Byzantine fault node must produce the exact same `merkleRoot`, `totalCanonicalCycles`, and `totalCanonicalEnergyNJ` as an all-honest mesh and a single standalone die executing the shards sequentially.
