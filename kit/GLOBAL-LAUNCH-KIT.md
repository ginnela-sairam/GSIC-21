# The GSIC-21 Global Launch Kit

**GSIC-21 v1.0 "OMKAR" — free forever, for all humanity.**

You are holding the complete platform: 21 iterations, 11 languages, 15
ratified specifications, 4 SDKs, a standards body, a physical bridge — and
the Universal Block Runtime, where any chip is a graph, any graph is a
file, and any file runs. This kit tells three audiences how to begin.

---

## 1 · For Students & Self-Learners (start in 10 minutes)

1. **Open the Foundry** (the browser IDE). No install, no account.
2. Take the **ACADEMY** tour: three course packs, 18 labs — each lab is
   graded by *running real silicon*, not by a quiz. Your transcript folds
   into one `transcriptHash` you own.
3. Write your first program in **GScript** (the Python of silicon) and
   watch it compile through readable assembly you can inspect and tweak.
4. When you're ready: define a **chip** in GSL, fabricate it in the FAB
   tab, and speak to it through the pin board and serial console.

**What to show your teacher:** the DETERMINISM PROOF button — the same
program runs twice, every state hash matches. That is what "deterministic
silicon" means, and you can prove it on your phone.

## 2 · For Engineers & Professionals

- **Run it anywhere:** the whole platform is client-side TypeScript plus
  four SDKs (TypeScript, pure-stdlib Python, C99, Rust 2021) — zero
  dependencies, proven bit-exact against each other by live twin tests.
- **Write contracts, not tickets:** GSpec compiles industry requirements
  into self-verifying contract packs; every claim is *measured* on real
  silicon (deterministic budgets are judged honestly as lower bounds), and
  the gate never lies — same contract + evidence = same `gateHash`.
- **Integrate the gate into CI:** the `gsic-verify` composite action plus
  GitHub/GitLab/Azure templates; a deliberate violation contract proves
  your pipeline can say NO.
- **Run your own chip class (new in v1.0):** write a GSIC-UBR-1 block
  graph — cores, engines, memory, interconnect — and the Universal Block
  Runtime executes it. Your program's answers match every built-in class;
  only ticks and nanojoules differ, honestly.
- **Go on-prem:** the honest appliance is a folder — Desk Fab, Team
  Gateway, or the air-gapped fab (see docs/ONPREM-GATEWAY.md).

## 3 · For Industry & Institutions

- **Adopt the standard, not a vendor:** 15 ratified specifications with 55
  normative clauses, one `specCorpusHash`; the registry and the code cannot
  drift silently (the release refuses to ship if they disagree).
- **Certify your implementation:** the GCONF-1 conformance suite certifies
  any implementation through a frozen adapter protocol — 52 checks, no
  favorite child, and `conformanceHash` is forever: no dates, no
  signatories, no trust.
- **Verify the whole genome:** every artifact — chips, boards, systems,
  kernels, programs, models, courses — re-proves itself on install:
  re-hash, re-compile, re-run its vectors. One `stateHash` over it all.
- **Physical deployments:** GBP-1 bridges to the real world through a
  Silicon Firewall (boot-safe outputs, direction locks, current budgets,
  watchdogs); flashable ESP32 firmware and a zero-dependency Raspberry Pi
  gateway that doubles as a cloud agent.

---

## 4 · The Five Claims (and where each is proven)

| Claim | Proof | Run it |
| --- | --- | --- |
| Same program = same answer, on every implementation | Cross-language twin proof: TS == Python == C == Rust, every field | `bun scripts/test-sdk-python.ts` |
| Same program = same answer, on every chip class | **The Universal Twin Proof** — one `resultHash` across 8 archetypes | `bun scripts/test-omkar.ts` |
| The artifact proves itself | Install-time re-hash + re-compile + re-run; ten liars caught | `bun scripts/test-registry.ts` |
| The suite can say NO | Ten mutant implementations, ten red certificates, ten distinct hashes | `bun scripts/test-standards.ts` |
| Nothing drifted at release | Registry ≡ code gate + both implementations certified before the zip is built | `scripts/package-release-v2100.sh` |

## 5 · Run the Whole Battery Yourself

```bash
bun install
bash scripts/baseline-battery.sh        # all 23 suites, every claim measured
```

Everything is reproducible. Everything is measured. If we ever ship a lie,
a check goes red — that is the contract between us and you.

## 6 · The Story in One Paragraph

A chip is a file. A file proves itself. The same program answers the same
on every conformant implementation and every chip class, forever — and not
because we say so: because 2 175+ live checks say so, on every release, and
you can run them yourself. The GPU received its end card in Iteration 5
(TEJAS: the kernel becomes the hardware). The fixed chip received its end
card in Iteration 21 (OMKAR: any chip is a graph you can write in a text
editor). What comes next is not more platform — it is you: teach with it,
build on it, certify against it, fork it. Forks are legal; betrayal is not.

## 7 · Where Everything Lives

| Want | Go |
| --- | --- |
| The browser IDE (all 24 tabs) | the Foundry |
| The law of the stack | `docs/MASTER-PLAN-21.md`, `docs/STANDARDS-BODY.md` |
| The universal runtime | `docs/OMKAR-GUBR1.md`, the OMKAR tab |
| Language references | `docs/*-LANGUAGE.md` (11 of them) |
| The paper | `docs/PAPER-GSIC21.md` |
| The SDKs | `sdks/python`, `sdks/c`, `sdks/rust` + `docs/SDK-GUIDE.md` |
| The governance charter | the STANDARD tab → THE CHARTER |

---

*Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI.
Apache-2.0, forever. If the body ever fails, the artifacts remain: they
prove themselves without us.*
