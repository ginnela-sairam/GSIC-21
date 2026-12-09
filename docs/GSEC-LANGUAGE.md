# GSec — Language #8: Security Policy for Chips & Artifacts

**GSIC-21 · Iteration 11 "SHIELD"**

> Trust is proof. Policy is law. The audit never lies.

A GSec file is a *policy* — law written in text, bound to a subject (a built-in
program, inline GASM, or inline GScript, on any chip), enforced by the machine
before, during and after execution. It answers three questions no other
GSIC-21 language could:

1. **Is this chip what it claims to be?** — Ed25519 signatures over the
   canonical chip manifest.
2. **What is this program allowed to touch?** — capability-scoped pins, UART
   and memory. The die starts dark.
3. **What may the living instruction set do?** — sandboxed XINS with static
   reachability analysis and declared budgets.

```
Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
License : Apache-2.0 (open source, free for all humanity)
Status  : GSec 1.0 — shipped in Iteration 11
```

---

## 1 · The Three Pillars

### Pillar 1 — Signed artifacts (identity layer)

A **GSec identity** is a real Ed25519 keypair (RFC 8032), implemented
dependency-free in `src/lib/gsic/ed25519.ts` (SHA-512 + the full
edwards25519 curve — verified against the RFC 8032 §7.1 test vectors and
cross-checked against `node:crypto` in `scripts/test-gsec.ts` §B).

**GSec identity derivation v1 (FROZEN):**

```
seedBytes = SHA-256("GSIC-GSEC-IDENTITY-V1\n" + name + "\n" + seedMaterial)
(sk, pk)  = ed25519_keygen(seedBytes)
```

The identity *name* participates in the derivation: two identities sharing
seed material are still different keys. Derivation is deterministic on every
machine — document your seeds; production custody belongs in hardware. The
FORMAT is identical to what a hardware-backed signer emits; only custody
changes.

**What is signed** — the canonical chip manifest (`GSIC-CHIP-1`): name,
version, vendor, pin counts, memory size, registers and the full extension
pack with declared cycles/energy, canonicalized through the same
`canonicalJson` the Virtual Fab uses, then domain-separated:

```
message = "GSIC-GSEC-SIGN-V1\n" + canonicalJson(manifest)
```

`sign chip` produces the 128-hex-character Ed25519 signature.
`verify "<sig>"` checks a signature against the *current* subject chip — a
signature for a different chip, or for a tampered manifest, does not verify.
`require signature` is the **gate**: when in force and no valid signature
exists, the run is REFUSED at **zero cycles**.

The signing layers ON TOP of GAF-1's SHA-256 integrity (which answers *"has
this byte changed?"*), not beside it: Ed25519 answers *"who vouches that this
byte is right?"*

### Pillar 2 — Capability-scoped pins (the least-privilege die)

**The die starts dark.** Under a GSec policy a program is granted:

- **no input pins, no output pins** — until `pin in/out … allow`,
- **no UART** — until `uart allow`,
- **all memory** — memory is granted by default; policies carve out
  denials (`mem 90..110 deny`), because programs legitimately roam code,
  data and stack.

Rules apply **in source order, last match wins** — law applied like law, not
like a set.

Enforcement is a **pre-decode guard**: before each instruction executes, GSec
decodes it and checks the capability it is about to exercise:

| Instruction | Rule | Violation when |
|---|---|---|
| `PINW R, p` | pin-out | pin p not granted |
| `PINWB R` | pin-out | ANY output pin not granted (it drives the whole bank) |
| `PINR R, p` | pin-in | pin p not granted |
| `PINRB R` | pin-in | ANY input pin not granted |
| `TXP` / `RXP` | uart | serial port not granted |
| `LD`/`ST` | mem | target word inside a denied region |
| `PSH`/`POP` | mem | stack word inside a denied region |

Violations trigger the configured action:

- **`on violation fault`** (default) — the machine faults exactly like an ISA
  fault: `GSEC: <reason>`, PC pointing at the offending instruction.
- **`on violation halt`** — the machine **stops safely**: state `halted`,
  exit code **253**, outputs frozen at their last legal state (the Silicon
  Firewall philosophy, applied to the core).

### Pillar 3 — Sandboxed XINS (the living ISA behind bars)

`sandbox xins` activates the sandbox:

- **No extension runs unless allowed** (`xins allow SYNC, PKTIN, ACTOUT`).
  Executing an unlisted extension is a live violation (`rule: xins-allow`).
- **Declared budgets** are checked statically: `xins budget cycles <= 4`
  rejects an allowed extension that *declares* more cycles than the budget
  (GS-E21) — honest, deterministic, caught before a single cycle runs. Same
  for `xins budget energy <= N`.
- **Surface denials are proven statically**: `xins mem deny`, `xins pins
  deny`, `xins uart deny` switch off a surface for ALL allowed extensions —
  and GSec proves compliance by **walking the extension's GSL AST** (every
  branch, every path): if an allowed extension touches a denied surface, the
  policy is a compile error (GS-E15), not a runtime surprise.

**Reachability is a semantic claim, frozen:** the analyzer
(`xinsReachOf`) knows all the ways a GSL extension can observe or mutate the
world — `mem[…]` reads/writes, `pin_in[…]`, `pin_out[…]` reads/writes,
`emit` (UART), `fault`. TypeScript-behavior extensions (built-in chips) only
ever see scalars (rs/rt/rd) — no world surfaces, by construction. Adding a
world-touching capability to the XinsContext requires extending the analyzer
in the same commit (the SIDE_EFFECTS lesson from GPower, applied to
security).

**Scope note (documented design decision):** the sandbox's `xins pins`
governs whether extensions may touch pins *at all* (statically). Program-level
`pin out` capabilities govern the program's own PINW/PINR instructions. An
allowed extension writing its own pads through `pin_out[i]` inside its body is
hardware behavior — the sandbox surface switch is its policy boundary.

---

## 2 · Grammar

Line-oriented; `#` comments; one statement per line. Subject blocks use the
shared GTest/GPower convention (raw `gasm`/`gscript` until `end`).

```
policy "name"                          # required, once
subject program "id" | gasm | gscript  # required, once
chip "NAME"                            # optional, once

identity "name" seed "material"        # optional, once
sign chip                              # optional, once
verify "<128 hex>"                     # optional, once
require signature                      # optional, once

pin in  N allow|deny                   # 0..n — capabilities
pin out N..M allow|deny                # ranges compose in order
pin bank "name" allow|deny             # by chip bank name
uart allow|deny                        # serial port
mem A..B allow|deny                    # memory regions (default allow)

sandbox xins                           # optional, once
xins allow NAME, NAME, …               # 0..n — the allow-list
xins budget cycles <= N                # optional, once
xins budget energy <= N                # optional, once
xins mem|pins|uart allow|deny          # surfaces (default allow)

on violation fault|halt                # optional, once (default fault)
window N                               # optional, once (default 100000)
```

A complete example:

```
policy "sensor node · locked down"
subject gasm
  XINS SYNC, R1, R0, R0
  HALT 0
end
chip "GAGAN-C1"

identity "foundry-alpha" seed "GAGAN-C1 release — GSIC-21 Iteration 11"
sign chip
verify "78312e66bac610f995c1b2855ef919a4…"
require signature

pin bank "actuators" allow
pin in 0..3 allow
uart deny

sandbox xins
xins allow SYNC, PKTIN, ACTOUT
xins budget cycles <= 4
xins mem deny

on violation halt
window 50000
```

---

## 3 · Verdicts & the audit

Every run ends with exactly one verdict:

| Verdict | Meaning |
|---|---|
| `SECURE` | compiled, static checks passed, gate open, zero violations |
| `VIOLATIONS` | the program broke the law (faulted or safe-halted) |
| `REFUSED` | `require signature` in force, no valid signature — zero cycles spent |
| `POLICY-ERROR` | the law itself is unsatisfiable (static diagnostics) |

The **audit log** is an ordered, deterministic event stream:
`policy → identity → signed/verified/rejected → grant → sandbox →
violation* → safe-halt* → verdict`. Same policy + same subject = the same
audit, forever (pinned by test §F). Violations carry `seq`, `cycle`, `pc`,
`mnemonic`, `rule`, `detail` and `action`.

---

## 4 · Frozen diagnostics (GS-E01..GS-E21)

| Code | Meaning |
|---|---|
| GS-E01 | unrecognized token |
| GS-E02 | unterminated string literal |
| GS-E03 | malformed number |
| GS-E04 | a string literal is required here |
| GS-E05 | unknown statement |
| GS-E06 | duplicate statement |
| GS-E07 | missing `end` for this block |
| GS-E08 | `allow` or `deny` expected |
| GS-E09 | index out of range for this chip |
| GS-E10 | unknown extension name |
| GS-E11 | no subject defined |
| GS-E12 | the subject failed to assemble or compile |
| GS-E13 | the policy name is required |
| GS-E14 | inverted range (from > to) |
| GS-E15 | sandbox conflict: the extension touches a denied surface |
| GS-E16 | unknown pin bank |
| GS-E17 | malformed signature (128 hex characters expected) |
| GS-E18 | `in`, `out` or `bank` expected |
| GS-E19 | the identity seed material is required |
| GS-E20 | the violation action must be `fault` or `halt` |
| GS-E21 | value out of range |

Syntax diagnostics (GS-E01..E08, E11, E13, E14, E17..E21) fire at compile
time with line numbers. Semantic diagnostics (GS-E09, E10, E12, E15, E16)
fire at the run stage and surface as `POLICY-ERROR` verdicts with line
numbers. New diagnostics get new codes; these are frozen.

---

## 5 · The auto-policy generator

`generatePolicyFor(gasm)` scans an assembled program image and writes the
**minimal** policy that lets it run — exactly the pins it drives/samples
(compressed to ranges), the UART if it speaks, a sandbox allow-list if it
executes extensions. Everything else stays dark. This is the Foundry's
**POLICY FOR EDITOR PROGRAM** button: capability analysis as a service, and a
teaching tool — the generated policy IS the program's threat surface, in
text.

---

## 6 · API (src/lib/gsic/gsec.ts)

```typescript
compileGsec(source): GsecCompileResult       // syntax; GS-E diagnostics
runGsec(source): GsecRunResult               // full pipeline + verdict + audit
checkGsecPolicy(file, chip): GsError[]       // the static pass, exported for tests
generatePolicyFor(gasm, name?): string       // least-privilege auto-policy
xinsReachOf(chip, ext): XinsReach            // the frozen reachability analyzer
gsecIdentityKeyPair(name, seed): Ed25519KeyPair
gsecChipManifest(chip): unknown              // GSIC-CHIP-1
gsecChipFingerprint(chip): string            // SHA-256 of the canonical manifest
GSEC_SAMPLES: GsSample[]                     // the 4 showcase policies
GS_ERRORS: Record<string, string>            // the frozen catalog
```

Supporting cryptography: `src/lib/gsic/ed25519.ts` exports `sha512Hex`,
`ed25519Keygen`, `ed25519Sign`, `ed25519Verify`, `bytesToHex`, `hexToBytes`.

## 7 · Samples

| # | Sample | Shows |
|---|---|---|
| 01 | The Least-Privilege Blinky | the dark die; exactly one pin granted |
| 02 | The Tamper-Proof Chip | Ed25519 sign + verify + the gate; TAMPER button flips one hex char → REFUSED |
| 03 | The Sandboxed Sensor Node | allow-list, budgets, static surface proof, reach flags |
| 04 | The Violation, Caught Live | pre-decode guard; fault vs safe-halt; the audit |

## 8 · Contract notes (frozen)

1. The identity derivation v1 and the sign domain `GSIC-GSEC-SIGN-V1` are
   frozen — signatures must verify forever.
2. The reachability analyzer's surface set is a semantic claim about the
   XinsContext; extend both in the same commit.
3. Safe-halt is exit code 253 and never counts as a machine fault.
4. `PINWB`/`PINRB` require the WHOLE bank granted — they touch every pin.
5. Determinism: identical policy + subject → identical audit, violations and
   signatures. Pinned by test §F, like every GSIC language.

## 9 · Verification

`bun scripts/test-gsec.ts` — 133 checks in 9 sections:
A diagnostics · B Ed25519 (RFC vectors + node cross-check + the +19 curse
regression) · C identity & signing · D capabilities · E sandbox (incl. the
synthetic TESTSEC-1 chip) · F verdicts & audit · G the signature gate ·
H auto-policy · I samples.
