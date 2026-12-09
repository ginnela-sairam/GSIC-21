# GSY-1 — The Silicon Emitter (Iteration 13 · SYNTH)

> **GSL in, silicon out — proven.** Every GSIC chip is one deterministic
> function call away from synthesizable Verilog-2001 that is *twin-proven*
> bit-exact against the TypeScript golden model: formally (z3 bounded model
> checking) and dynamically (Icarus co-simulation), with tamper
> negative-controls proving the proofs are not vacuous.

```
   GSL source ──► buildSynthChipFromGsl ──► SynthChip ──► emitCore ──► gsic_core_<NAME>.v
        │                                       │                          │
        │                                  (refusals:                (one Verilog-2001 module,
        │                                   GSY-E01..E12)             synthesizable, deterministic)
        ▼                                                                  ▼
   golden model (Machine) ◄──── goldenOf ──────────────────── the twin-proof:
   the architectural truth          │                        1. Yosys:  the netlist is synthesizable
                                    │                        2. z3 BMC: the final state EQUALS golden
   image (GASM) ──► assemble ───────┘                        3. iverilog: 14 signals bit-exact, live
```

## The contract (frozen)

1. **One chip → one module.** `gsic_core_<NAME>` implements the AISC-1
   "PRAGATI" ISA bit-exactly against `src/lib/gsic/simulator.ts` — the
   TypeScript Machine is the golden model, forever.
2. **Deterministic emission.** Same chip → byte-identical Verilog. The
   artifact *is* the chip; it content-addresses like everything else in GSIC.
3. **Honest refusals.** What cannot be lowered is refused with a frozen
   diagnostic (GSY-E01..E12) — no silent approximations. Loops, `ereg` reads,
   double memory writes, double emits, unbounded pin indices and non-literal
   divisors are all refused (until curated/FSM lowering ships).
4. **The image is the load() state.** The core takes a `PROG_FILE` string
   parameter; `$readmemh` fires at elaboration *inside* the core, exactly like
   `Machine.load()` (memory zeroed, then the image). Blank parameter = bare
   core for synthesis.
5. **Wall-clock == architectural cycle.** Every non-SLEEP instruction occupies
   exactly `cycles` clock edges; SLEEP n occupies n edges. Energy is integer
   0.1 nJ units. CYCLE/EREG/RETIRED charge at retirement, never on fault.

## The two lowering paths

| Path | Who | How |
|---|---|---|
| **curated** | The frozen seed packs (PRAGATI-G1, ARYABHATA-G1, GAGAN-C1) | Hand-frozen silicon arms (CRC8 LCG, SQRT FSM, MULH, …) keyed `CHIP\|XIN`; declared cycles/energy must match the model (GSY-E12) |
| **auto** | Everything else (any GSL you write) | The general expression lowering: SSA temporaries, single memory write, chip-register writes (incl. conditional), ternaries, bit ops, pin drives, one emit |

`SYNTH-PROOF-1` (in `src/lib/gsic/synth.ts`) is the auto-path reference chip:
one loop-free `MIX` extension exercising *every* construct the lowering
supports, with a GSL vector checked at compile time.

## The twin-proof

The proof compares the **real netlist** (Yosys-processed) against the
**golden trace** (TypeScript) on the same program, same pins, same horizon —
on a 64-word *proof die* (`withProofDie`) that keeps bounded model checking
tractable while exercising the full architecture.

**The observation contract — 14 signals:**
`halted, brk, faulted, fault_code, exit_code, dbg_flags, dbg_pc, dbg_cycle,
dbg_retired, dbg_ereg_deci, pins_out, tx_count, tx_hash, dbg_regs`
(the full 16-register file as one 512-bit vector, plus the FNV-1a-32
fingerprint of every byte the core speaks — computed *in the harness silicon*).

**The formal half (z3):**
```bash
yosys -qp "read_verilog -formal core.v proof.v assert.v; \
           prep -top gsic_assert_<CHIP>_<PROG>; flatten; memory_map; \
           async2sync; write_smt2 design.smt2"
yosys-smtbmc -s z3 -t <horizon> design.smt2      # → Status: PASSED
```
The assert top is self-contained: it drives the reset pulse and pins
`pins_in` (no free inputs for the solver to cheat with), and asserts the whole
golden final state, guarded by the architectural cycle counter reaching its
final (frozen) value. The horizon is `1 + golden.cycle + 3` — one reset edge,
the architectural cycles, three edges of frozen slack.

**The dynamic half (iverilog):**
```bash
iverilog -g2005 -o tb.vvp core.v proof.v tb_cosim_<CHIP>_<PROG>.v
vvp tb.vvp                                        # → COSIM-ALL-PASS 14/14
```
The testbench is self-checking: `PASS`/`FAIL` per signal, nonzero exit on any
mismatch, `!==` comparisons (X-propagation is a failure).

**Tamper negative-controls.** Both proofs ship with inverted-assertion
controls in the battery (`scripts/test-synth.ts`): flip one golden bit → z3
must find the counterexample, the co-sim must FAIL. A proof that cannot fail
is not a proof.

**Proven so far (shipped in the battery, 83/83):**
- `SYNTH-PROOF-1` — the auto-lowered MIX datapath (memory round-trip,
  chip-register evolution, pin drive, tx) — PASSED + 14/14 + tamper controls.
- `ARYABHATA-G1` — the curated 16-clock SQRT FSM — PASSED + 14/14.
- Yosys `proc; opt; check -assert; memory_collect; stat` clean on every
  shipped chip (auto *and* curated paths).

## The artifacts

`emitCore` → the module. `emitProofTop` → the harness (image parameter, tx
fingerprint in silicon). `emitAssertTop` → the z3 BMC asserts.
`emitCosimTestbench` → the self-checking bench. `emitFpgaTop` → the bring-up
kit: iCE40 top with clock divider, `.pcf` template, Makefile
(`yosys → nextpnr-ice40 → icepack → tinyfpgprog`), and a validation script.

Emit them all:
```bash
bun scripts/emit-synth.ts                       # SYNTH-PROOF-1 + the reference proof
bun scripts/emit-synth.ts --chip ARYABHATA-G1   # the curated SQRT proof
bun scripts/emit-synth.ts --chip mychip.gsl     # YOUR chip (or minimal-HALT proof)
bun scripts/emit-synth.ts --chip mychip.gsl --proof prog.gasm --out out/
```
In the Foundry: the **SYNTH** tab does all of this live against the chip you
are editing — stats, every artifact, the run-anywhere commands, and the golden
trace the silicon must equal.

## Toolchain (all free, no root)

```bash
micromamba create -p ~/mamba-env -c conda-forge yosys iverilog klayout
pip install z3-solver
export PATH=~/mamba-env/bin:~/.local/bin:$PATH
```

## Why SAT became SMT (engineering note)

The original plan used Yosys's built-in `sat -prove` bounded model checker.
On the real ~940-cell core it unrolls the *entire* netlist per step and was
memory-killed even at a 16-word die. The shipped flow lowers the same
netlist with `write_smt2` and lets z3 do incremental BMC — 14 seconds for the
full 12-assertion proof, on a laptop-class sandbox. Same rigor, honest
engineering.

## File map

| File | Role |
|---|---|
| `src/lib/gsic/synth.ts` | Types, GSY-E catalog, builders (from GSL / from definition), `goldenOf`, `withProofDie`, `proofHorizon`, `fnv1a32`, `SYNTH-PROOF-1` |
| `src/lib/gsic/synth-emit.ts` | `emitCore`, `emitProofTop`, `emitAssertTop`, `emitCosimTestbench`, `emitFpgaTop`, `cosimChecks` |
| `scripts/test-synth.ts` | The battery: 83 checks incl. both twin-proofs + tamper controls |
| `scripts/emit-synth.ts` | The CLI artifact emitter |
| `src/components/gsic/SynthPanel.tsx` | The Foundry SYNTH tab |

*Free for all humanity, forever. Apache-2.0.*
