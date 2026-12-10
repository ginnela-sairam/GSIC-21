# GSIC-21 · The Registry (Iteration 12 "REGISTRY")

**GSR-1 — the registry is a file. The registry is a repo. The registry trusts nothing.**

The Docker-Hub-for-chips: publish, version, fork, star, search and install GSIC
artifacts — chips (`.gsa`), boards (`.gsb`), system profiles (`GSIC-SYSTEM-1`),
TEJAS kernels (GFlow) and programs (GASM) — where **every listing carries its own
proof**.

---

## 1 · The trust model: admission by proof

The registry never trusts the publisher, and it never trusts itself. The proof
gate runs **twice**: at publish time and again at install time. A listing that
stops proving itself cannot install.

| Kind | Payload | The proof (publish AND install) |
|------|---------|--------------------------------|
| `chip` | GAF-1 `.gsa` artifact | re-hash the content (tamper detection) → recompile the embedded GSL → re-run every self-certification vector on a fresh machine |
| `board` | GSB-1 `.gsb` artifact | re-hash → recompile the embedded GNet → re-admit every embedded chip artifact by proof |
| `system` | `GSIC-SYSTEM-1` profile | full `validateProfile` contract → construct a live `CompositeMachine` → 4-tick smoke run |
| `kernel` | `GFLOW-1` GFlow source | full GFlow compile (lexer → parser → unroller+fuser → wave scheduler) |
| `program` | `GASM-1` source + chip ref | resolve the target chip (if declared) → assemble with its extension names, zero errors |

Same payload → same verdict, everywhere, forever (determinism is sacred).

## 2 · The GSR-1 bundle format

```jsonc
{
  "gsr": {
    "format": "GSR-1",
    "tool": "GSIC-21 REGISTRY 1.0",
    "name": "The GSIC Genome",
    "license": "Apache-2.0",
    "revision": 27            // number of published entries
  },
  "entries": [
    {
      "id": "ARYABHATA-G1@f1cda8e8",   // content-addressed, forever
      "kind": "chip",
      "name": "ARYABHATA-G1",
      "namespace": "gsic",             // the author's namespace
      "version": 1,                    // per-(namespace,name) ordinal
      "desc": "Mathematics accelerator …",
      "tags": ["math", "accelerator"],
      "forkOf": null,                  // registry lineage (entry id)
      "forkDepth": 0,
      "stars": ["sairam", "gsic.tsc"],     // sorted unique identities
      "signature": {                   // real Ed25519 (or null)
        "identity": "foundry-alpha",
        "pubkey": "…", "sig": "…",
        "domain": "GSIC-GSEC-SIGN-V1"
      },
      "payload": { /* the artifact itself */ },
      "seq": 2                         // global publish ordinal
    }
  ]
}
```

**Identity.** Entry ids are content-addressed per kind convention:
`NAME@hhhhhhhh` — chips use the GAF-1 artifact id, boards the GSB-1 id, and
systems/kernels/programs use `NAME@` + the first 8 hex of
`sha256(canonicalJson({format: kind, payload}))`. Same artifact → same id,
everywhere, forever (like a git blob hash, for silicon listings).

**Version ladder.** The version is an ordinal within a `(namespace, name)`
package: the first publish is 1, the next content change under the same package
is 2, and so on. Republishing **identical content is an idempotent no-op** —
content rules.

## 3 · Operations (pure, deterministic, append-only)

| Operation | Contract |
|---|---|
| `publish(reg, kind, payload, meta)` | admit by proof → content-addressed id → append. Idempotent by content. Validates name (1..32 chars), namespace, tags; enforces limits. |
| `star(reg, id, identity)` | idempotent per identity; stars stay sorted unique; bounded. |
| `fork(reg, id, {namespace, newName})` | a **real re-fabrication**: chips are re-fabricated from renamed GSL with `lineage.parent` = the original payload hash; boards rebuilt from renamed GNet; kernels/programs re-declare; systems get new ids. The registry records `forkOf` + `forkDepth` on top — **double lineage**. |
| `search(reg, {q, kind, tag, namespace})` | tokens AND across name/desc/tags/namespace/kind; deterministic score: stars×100 + exact name 50 + prefix 20 + contains 10 + tag 15 + namespace 8 + desc 2 (+5 signed); ties break by id ascending. |
| `install(reg, id)` | **re-proves NOW** (fresh admission) + verifies any signature. A tampered listing throws `GR-E03`; a tampered signature throws `GR-E11`. |
| `verifyRegistry(reg)` | every entry re-proves itself; signatures verified; returns per-entry verdicts + the `stateHash`. |
| `mergeRegistries(base, incoming)` | the PR flow: replay incoming publishes (idempotent) + stars. Deterministic: same inputs → same merged stateHash. |
| `registryStateHash(reg)` | `sha256` over the canonical listing state (ids, kinds, packages, versions, tags, stars, fork chains, signature digests — content excluded: content is already proven). Same registry → same hash, forever. |

## 4 · Signatures (GSec interop)

A listing may carry a **real Ed25519 signature** (RFC 8032, the same
dependency-free implementation GSec shipped in Iteration 11):

- **chips** sign the *exact* GSec chip manifest — message
  `GSIC-GSEC-SIGN-V1\n + canonicalJson(GSIC-CHIP-1 manifest)`. A GSec
  `verify "hex"` on the installed chip confirms the registry's signature and
  vice versa. (The seed genome's GAGAN-C1 listing carries the **bit-identical
  signature of GSec sample 02** — proof of interop.)
- **other kinds** sign `GSIC-GSR-SIGN-V1\n + payloadDigestOf(kind, payload)`.

Identities derive exactly as GSec defines: `ed25519(SHA-256(GSIC-GSEC-IDENTITY-V1
\n name \n seedMaterial))`. Signatures are deterministic (RFC 8032); the same
identity + payload always produces the same bytes.

## 5 · The seed genome

`registry/gsic-genome.gsr` (generated by `scripts/build-registry.ts`, embedded
in the browser as `src/lib/gsic/seed-registry.ts`) — 27 entries, every one
admitted by proof at build time:

- **4 chips**: PRAGATI-GSL, ARYABHATA-G1, GAGAN-C1 (signed, sample-02 interop)
  and **ARYABHATA-X1** — a *real* fork, re-fabricated from ARYABHATA-G1's GSL
  with double lineage, published under the founder's `sairam` namespace and
  signed by his registry identity
- **3 boards**: RING-3, DISCOVERY-1, PIPELINE-1
- **4 systems**: m3-class, m5-class, gsic-one, mcu-class — the Universal Chip
  Compatibility line (the GPU end card, TEJAS in its seat), all searchable by
  `m3` / `m5` / `post-gpu`
- **5 TEJAS kernels**: matmul8, dot8, vecadd8, relu8, fir4
- **11 showcase programs**: P01-BLINKY … P11-PHYSICAL-BRIDGE-MONITOR

Search poetry, pinned by test: the only thing `?q=gpu` finds is the
`post-gpu` line — the end card itself.

## 6 · Over the wire (GSP-1)

```
GET /api/gsp/v1/registry                     → genome summary + top listings
GET /api/gsp/v1/registry?q=m3&kind=system    → filtered, ranked search
GET /api/gsp/v1/registry?id=ARYABHATA-G1@…   → one full entry + payload
```

Read-only by design: the wire serves *listings*; **proof still runs client-side
at install time** — the registry trusts nothing, not even its own server.
Errors use the GSP-1 envelope (`GSP-E02` unknown id, `GSP-E03` unknown kind).

## 7 · The Foundry REGISTRY tab

- **Genome header**: counts by kind, revision, `stateHash`, VERIFY REGISTRY
  (every entry re-proves in your browser), RESET TO SEED
- **Search + kind filters**, ranked cards with badges (SIGNED identity, FORK·n,
  ★ stars, tags) and score reasons
- **INSTALL (RE-PROVE)** — and installs are *functional*: chips socket into the
  live machine (re-certified, source loaded into the GSL editor), programs load
  the GASM editor and select their chip, boards mount in CLUSTER, systems become
  the SYSTEM tab's custom profile, kernels land in the TEJAS workbench
- **STAR** (as any identity) and **FORK → your namespace** (chips open in the
  GSL editor — edit and make it yours)
- **PUBLISH CURRENT CHIP / EDITOR PROGRAM** under your namespace — full
  admission gate, idempotent by content
- **EXPORT .GSR / IMPORT .GSR** — the registry as a file; import merges by
  proof. The working genome persists in `localStorage`
  (`gsic21-registry-v1`); RESET SEED restores the shipped 27.

## 8 · Frozen diagnostics (GR-E01..GR-E16)

| Code | Meaning |
|---|---|
| GR-E01 | registry malformed — not a GSR-1 bundle |
| GR-E02 | unknown artifact kind |
| GR-E03 | payload failed admission by proof |
| GR-E04 | entry not found |
| GR-E05 | invalid name (1..32 chars: letters, digits, hyphen; alphanumeric first) |
| GR-E06 | invalid namespace (same shape as names) |
| GR-E07 | invalid tag (1..16 chars: lowercase) |
| GR-E08 | invalid star identity (1..32 chars) |
| GR-E09 | fork must preserve the artifact kind |
| GR-E10 | fork rename failed — no declaration line found |
| GR-E11 | entry signature failed verification |
| GR-E12 | search query too long (> 64 chars) |
| GR-E13 | registry limit exceeded (1024 entries / 256 stars per entry) |
| GR-E14 | payload too large (> 512 KiB serialized) |
| GR-E15 | registry verification failed — a listed entry no longer proves itself |
| GR-E16 | merge conflict — same content id with conflicting metadata |

Diagnostics are part of the spec: codes are frozen, messages may clarify.

## 9 · API (src/lib/gsic/registry.ts)

`admitPayload` · `publish` · `star` · `fork` · `search` · `install` ·
`verifyRegistry` · `mergeRegistries` · `registryStateHash` · `serializeRegistry`
· `parseRegistry` · `signPayload` · `verifyEntrySignature` · `payloadDigestOf` ·
`renameDecl` — plus the `GsrBundle` / `RegistryEntry` / `KernelPayload` /
`ProgramPayload` types and `REGISTRY_LIMITS` / `GR_ERRORS` constants.

## 10 · Contract notes (frozen decisions)

- The content-addressed id conventions per kind are frozen — a published id
  must resolve forever.
- `registryStateHash` covers the **listing** (metadata); content integrity is
  admission's job. Changing the digest payload is a spec change, not a refactor.
- Chip signatures are GSec's exact manifest bytes (`GSIC-GSEC-SIGN-V1`); other
  kinds use `GSIC-GSR-SIGN-V1` over `payloadDigestOf`. Both domains are frozen.
- Merge renumbers version ordinals by merge order; content ids never change.
- The seed genome is generated (`scripts/build-registry.ts`) — never edited by
  hand. Regenerating produces the identical file (fixed `created` dates, no
  wall-clock inputs).
- Limits (1024 entries, 512 KiB payloads, 8 tags, 256 stars) are part of the
  format; raising them is a version bump.

**Verification:** `bun scripts/test-registry.ts` — 119 checks across 11
sections (diagnostics, publish, admission, fork, star, search, install,
signatures, integrity, seed genome, HTTP e2e). All green.

---

*The registry trusts nothing. Every listing carries its own proof — and the
genome is a file.* 🔥
