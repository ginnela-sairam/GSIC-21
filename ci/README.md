# GSIC-21 CI Integration — Iteration 19 · INDUSTRY

**The requirements are the law — in your build pipeline.**

A GSpec contract is a plain text file. The gate runs it against the
deterministic golden Machine and fails the build when any requirement is
violated. Same contract, same verdict, every runner on Earth.

```
ci/
├── action.yml            # reusable GitHub Action (gsic-verify)
├── gitlab-template.yml   # .gitlab-ci.yml template
├── azure-template.yml    # azure-pipelines.yml template
└── samples/              # shipped contracts (positive + one negative control)
    ├── add2-acceptance.gspec    # geometry + correctness + budget → PASS
    ├── sensor-hub.gspec         # XINS interface + behavior → PASS
    ├── echo-service.gspec       # world-fed daemon contract → PASS
    ├── math-kit.gspec           # ARYABHATA dependency contract → PASS
    ├── clock-discipline.gspec   # determinism contract → PASS
    └── violation.gspec          # every bound broken → MUST FAIL (the control)
```

Plus, at the repo root: `.github/workflows/gsic.yml` (this repo's own CI)
and `scripts/ci-gate.ts` (the runner every template calls).

## The one command

```bash
bun scripts/ci-gate.ts --contract ci/samples/add2-acceptance.gspec
```

```
GSpec gate · ADD2-ACCEPTANCE/1.0
  contract ADD2-ACCEPTANCE/1.0@e6b62268
  evidence: program "add2" on chip PRAGATI-G1
  measured: 130 cycles · 162 nJ · state halted · exit 0 · 63 instr · uart "3996\n"

✓ require GEOMETRY — "the die must face the world"
    ✓ pins in >= 32   (measured: 32)
    ✓ pins out == 32   (measured: 32)
    ✓ mem == 16384 words   (measured: 16384 words)
...
RESULT: PASS · gateHash 4c8e0e9f…
```

Exit codes: **0** all requirements pass · **1** a requirement failed ·
**2** the gate could not run (bad contract / missing evidence).

## Use it in your repo

**GitHub Actions** (recommended):
```yaml
- name: Gate my chip contracts
  uses: ./ci            # after vendoring this ci/ directory
  with:
    contracts: |
      contracts/sensor-hub.gspec
      contracts/math-kit.gspec
```

**GitLab / Azure**: copy `ci/gitlab-template.yml` / `ci/azure-template.yml`.

**Anything else** (Jenkins, Buildkite, a cron job, a git hook): it is
just a command with an exit code:

```bash
bun scripts/ci-gate.ts --contract contracts/*.gspec || exit 1
```

## The negative control

`ci/samples/violation.gspec` demands the impossible (add2 in 50 cycles,
printing "9999", under 100 nJ). CI asserts the gate REJECTS it — a gate
that cannot say NO is not a gate.

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0
