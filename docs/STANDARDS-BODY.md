# GSB-1 — The GSIC Standards Body

**Iteration 20 "STANDARD" · the open standards body of GSIC-21**

> *GSIC stops being a project and becomes infrastructure nobody owns and
> everybody trusts.*

Twenty iterations shipped a cloud-silicon stack: an ISA, eleven languages,
artifact formats, protocols, an Academy, an SDK fleet. This body exists so
that nobody — not the founders, not the board, not a committee, not a
company — can un-ship what humanity was given. The charter is the deed of
that gift.

The body has three organs, and one principle that governs them all:
**THE PROOF IS THE PRODUCT.**

---

## The specification registry — the law of the stack, as data

Every ratified specification lives in one registry
(`src/lib/gsic/standards.ts`, `SPECS`) with its normative clauses, frozen
forever, folded into a single SHA-256 `specCorpusHash`. Change one letter of
one clause and the hash of the law changes.

| Spec | Kind | Ratified | Title |
|---|---|---|---|
| AISC-1 | ISA | Iter 1 | PRAGATI — the instruction set architecture (10 clauses) |
| GSL-1 | Language | Iter 2 | The GSIC Specification Language |
| GAF-1 | Artifact | Iter 3 | The cloud-GDS artifact format |
| GSP-1 | Protocol | Iter 4 | The GSIC Socket Protocol |
| GSIC-SYSTEM-1 | Engine | Iter 5 | Composite system profiles |
| GBP-1 | Protocol | Iter 6 | The GSIC Bridge Protocol (the physical world) |
| GICP-1 | Protocol | Iter 7 | The inter-chip cluster protocol |
| GSY-1 | Engine | Iter 13 | Synthesizable Verilog emission |
| GTDX-1 | Artifact | Iter 15 | Tensor model artifacts |
| GDN-1 | Engine | Iter 16 | Distributed nets |
| GTR-1 | Artifact | Iter 17 | Flight-recorder traces |
| GAC-1 | Artifact | Iter 18 | Course packs |
| GSC-1 | Artifact | Iter 19 | Requirements contract packs |
| GSB-1 | Governance | Iter 20 | The standards body itself |

A **RATIFIED** specification never changes in place — revision means a NEW
spec id, and the old truth remains true forever (INV-4). The registry
cross-checks itself against the live modules it describes
(`registryAgreesWithCode`): if the code and the law ever drift apart, the
battery goes red. They cannot drift silently.

## The conformance suite (GCONF-1) — the suite has no favorite child

The suite is **implementation-agnostic**. Any implementation of AISC-1 that
can (1) assemble GASM text, (2) run it with world inputs and (3) optionally
verify GAF-1 artifacts can be certified through the frozen adapter
protocol — three calls, nothing else:

```ts
interface ConformanceTarget {
  assemble(src: string): { ok: boolean; image?: string[]; entry?: number };
  run(src: string, world?: { feed?: string; pins?: [number, boolean][] }): TargetRun;
  verifyArtifact?(text: string): { ok: boolean; id?: string };   // optional → L2
}
```

The ladder:

| Level | Law | Checks | What it proves |
|---|---|---|---|
| **L1-CORE** | AISC-1 | 46 | The ISA is honored: every instruction family, int32 semantics, faults, pins, UART, declared cycle/energy costs, determinism, the four frozen twin-contract programs |
| **L2-ARTIFACTS** | GAF-1 | 6 | The artifact proves itself: format, content addressing, tamper detection |

The suite's test vectors are part of the standard — including the four
**frozen twin-contract programs** (add2 130c/162nJ, aisc 180/225, cycles
396/444, echo world-fed) that Iteration 19 proved bit-exact across
TypeScript, Python, C and Rust. The same suite certifies the TypeScript
reference **and** the Python SDK (live, through its CLI, in the battery) —
and it can say NO: ten mutant implementations that lie about cycles, bytes,
registers, exits, pins, energy, images, faults or artifacts all fail,
loudly.

**THE CERTIFICATE NEVER LIES**: same implementation + same suite = same
`conformanceHash`, forever. No dates, no signatories, no trust — the
verdicts are their own proof. Run it yourself:

```bash
bun scripts/test-standards.ts     # the battery (reference + Python + mutants)
```

In the Foundry, the **STANDARD** tab runs the suite against the TypeScript
reference live in your browser and renders the certificate.

## The governance process — the body as a deterministic machine

Specifications move by proposal:

```
PROPOSE → REVIEW → VOTE → RATIFY        (one ledger entry per action)
```

- **Proposals** carry an id (UPPER-CASE, 2-24 chars, forever), a type
  (`SPEC-NEW`, `SPEC-REVISE`, `SPEC-FREEZE`, `BOARD-SEAT`,
  `PROCESS-CHANGE`) and the invariants they declare to affect — a
  non-empty `affects` list is **UNCONSTITUTIONAL** and rejected on the spot
  (GSB-E06).
- **Reviews**: any member; the first review moves the proposal to
  IN-REVIEW.
- **Votes** are Ed25519-signed over the canonical ballot message
  (`GSIC-GSB1-VOTE|proposal|member|APPROVE`) and verify against the
  member's published key. One member, one vote (GSB-E11). A forged ballot
  does not enter (GSB-E10).
- **Ratification** requires **UNANIMITY** of the seated board and the
  CHAIR's gavel (GSB-E13/E14). A single rejection blocks; the author may
  withdraw and propose better.
- **The ledger** is append-only; every entry commits to the hash of the
  one before it. History cannot be rewritten, only extended
  (`verifyLedger` recomputes the chain, re-verifies every signature and
  every quorum — GSB-E16). Same actions from genesis = same `ledgerHash`,
  forever. Determinism applies to governance too.

The frozen diagnostic catalog **GSB-E01..GSB-E16** is the body's own law;
every code has a provable trigger in the battery.

## The eternal constitution

Five invariants, no amendment path. You cannot vote away determinism or
freedom; you can only fork and stop being GSIC. Forks are legal; betrayal
is not.

| ID | Invariant |
|---|---|
| INV-1 | **FREE FOREVER** — Apache-2.0, no fee, no field-of-use fence, forever |
| INV-2 | **DETERMINISM IS SACRED** — same program + same world = same state, forever |
| INV-3 | **THE ISA FREEZES** — AISC-1 v1.0 never changes; growth only through XINS |
| INV-4 | **IDENTITY IS CONTENT** — same bytes = same id; ratified specs freeze |
| INV-5 | **THE PROOF IS THE PRODUCT** — every claim measured, notarized, reproducible |

## The board

| Member | Role | Key |
|---|---|---|
| SAIRAM — Ginnela Someswara Sai Ram Prasad | CHAIR (the gavel) | `256502ee…` |
| gsic — gsic.tsc | BOARD | `b94d7dfa…` |

In the **reference world** the founding keys derive from canonical seeds so
the founding ledger is reproducible. A production deployment MUST hold its
keys outside the repo; its ledger will then honestly diverge from the
reference. Different world, same law.

## The gift

The specifications, the conformance suite, the tools and the silicon they
describe are free for all humanity — Apache-2.0, forever (INV-1). Anybody
may implement, certify, teach with, sell around, or fork GSIC. Nobody may
tax it, close it, or make it lie. If the body ever fails, the artifacts
remain: they prove themselves without us.

The constitution is not law because we voted on it. It is law because
without it, GSIC is not GSIC.

---

*Deterministic charter: `renderCharter()` — one text, one hash, forever.*
