# The GSIC Fab Engine — RTL → GDSII (Iteration 14 · FAB-REAL)

> **Submit GSL, receive GDSII.** The emitted core (Iteration 13) is mapped by
> Yosys to a real gate netlist; the GSIC fab engine places it on rows, routes
> it on two metals with a router that is *correct by construction*, and writes
> the GDSII in pure TypeScript. KLayout — an independent geometry engine —
> then validates the die: **every layer, zero DRC violations.**

```
GSL ─GSY-1─► Verilog core ─yosys─► gates + SRAM macros ─fab engine─► GDSII
                                                                    │
 golden model (Iteration 13 twin-proof)                    DRC-lite ─┤ (ours)
                                                           KLayout ──┘ (theirs)
```

## The flow

```bash
bun scripts/emit-fab.ts --chip SYNTH-PROOF-1 --die 64
```

1. **GSY-1** emits `gsic_core_SYNTH_PROOF_1.v` (the twin-proven RTL).
2. **The production wrapper** (`fab_top.v`) leaves the debug observation
   ports unconnected — exactly what real tapeouts do — so synthesis prunes
   them and the register file drops to sane port counts.
3. **Yosys** (`proc; memory_collect; memory_share; opt_mem; techmap;
   dfflegalize; abc -g AND,OR,XOR,NAND,NOR,MUX`) maps the core to ~17k
   generic gates + **compiled-SRAM-style macros** (the register file and the
   program memory — real flows map RAM to macros, not to flop farms).
4. **The fab engine** (pure TypeScript, ~600 lines):
   - **Placement** — row-based, deterministic netlist order, alternating
     rail sharing (each row channel: VDD rail → track space → VSS rail).
   - **SRAM macros** — drawn bitcell arrays (OD/poly per cell, met1 word
     lines) with port collars; each macro gets its own **private channel**.
   - **Routing** — two metals: MET1 horizontal tracks, MET2 verticals
     (pin stubs, columns, macro lanes), VIA1 at same-net junctions.
   - **GDSII writer** — pure TS, big-endian records, GDSII-real UNITS
     (base-16 excess-64 reals — not IEEE754!), fixed epoch dates →
     **byte-deterministic files**: same netlist → same GDS, forever.
5. **Two DRC oracles**: our own `drcLite` (net-tagged, min width + same-layer
   spacing with Euclidean corners) and **KLayout's geometry engine**
   (`Region.width_check/space_check` after merge) — the die ships only if
   BOTH report zero.

## Why the router is correct by construction

Every MET1 family lives in a **disjoint y-band**:

| MET1 family | Where |
|---|---|
| power rails | row-channel edges |
| gate tracks | inside their channel's track space |
| macro pin tracks | the macro's private channel |
| pad squares | the top pad band |
| cell internals | inside the cell footprint |

Within a band, tracks are assigned by the **left-edge algorithm** (x-disjoint
by construction). MET2 verticals are unique-per-purpose in x: pin stubs at
unique pin x, one **column per multi-channel net**, macro lanes at unique x.
MET1 never crosses MET1; MET2 crosses MET1 freely (different layers); MET2
never overlaps MET2. **Shorts are geometrically impossible** — and DRC-lite +
KLayout re-verify it on every run.

## The honest numbers (SYNTH-PROOF-1, 64-word die)

| | |
|---|---|
| gates / DFFs | 17,134 / 301 (+2 tie cells) |
| SRAM macros | 16×32b (rd10/wr17) + 64×32b (rd4/wr1) |
| nets routed | 17,921 (28,119 tracks, 5,954 columns, 125,120 vias) |
| die | 2,115 × 3,992 µm · 68 rows |
| GDSII | 14.8 MB, byte-deterministic, 221,954 boundaries |
| DRC | **0 violations** — ours *and* KLayout's, all six layers |

**Utilization is honestly low (~3.5%).** The die pays area for provable
correctness: one column per multi-channel net, generous channel bands,
stylized (not transistor-exact) cell internals. A commercial router achieves
70–90% with months of engineering; ours is an educational engine whose every
property you can verify in an afternoon. No pretense.

## The educational PDK (frozen)

| layer | name | min width | min space |
|---|---|---|---|
| 1/0 | NWELL | 200 nm | 200 nm |
| 2/0 | OD | 100 nm | 100 nm |
| 3/0 | POLY | 100 nm | 100 nm |
| 4/0 | CONT | 80 nm | 80 nm |
| 5/0 | MET1 | 80 nm | 100 nm |
| 6/0 | VIA1 | 80 nm | 80 nm |
| 7/0 | MET2 | 80 nm | 100 nm |
| 8/0 | LABEL (text) | — | — |
| 200/0 | OUTLINE | — | — |

1 DBU = 1 nm; user unit = 1 µm. Standard cells: INV/AND/NAND/OR/NOR/XOR/MUX/
DFF/TIEHI/TIELO mapping Yosys `$_XXX_` gates, 1.4 µm tall, pins on the top
edge, VDD/VSS bars abutting the rails.

## GDSII notes (what we learned writing the writer)

- A record is `[u16 length][u8 record type][u8 data type][data]` — the
  two-byte "type" you see in hex dumps is record+datatype.
- `STRNAME` is record **6** (0x0606); `SNAME` is record 0x12 (0x1206).
- Empty records (BOUNDARY, SREF, TEXT, ENDEL, ENDSTR, ENDLIB) are length 4.
- `UNITS` uses **GDSII 8-byte reals** (sign + 7-bit base-16 excess-64
  exponent + 56-bit mantissa) — writing IEEE754 doubles makes every reader
  reject the stream with "unknown format".
- Fixed dates → byte-deterministic output. Determinism is sacred.

## File map

| File | Role |
|---|---|
| `src/lib/gsic/fab.ts` | Netlist parser, std-cell lib, SRAM macros, placer, router, DRC-lite, SVG |
| `src/lib/gsic/gds.ts` | Pure-TS GDSII writer (GDS reals!) + reader + stats |
| `scripts/emit-fab.ts` | The one-command flow (yosys → fab → GDS + KLayout oracle) |
| `scripts/test-fab.ts` | The battery: 28 checks incl. the real 17k-gate die + oracle |
| `src/components/gsic/FabPanel.tsx` | The Foundry FAB tab (live in-browser fab) |

*Free for all humanity, forever. Apache-2.0.*
