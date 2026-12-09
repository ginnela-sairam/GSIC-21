# GFAB-2 · Physical FPGA Bitstream & Sky130 ASIC Tape-Out Engine

**Specification ID:** `GFAB-2`  
**Version:** `1.0`  
**Iteration:** `26` (`SILICON`)  
**Status:** `RATIFIED`  
**License:** `Apache-2.0`

---

## 1 · Purpose & Constitutional Alignment

A cloud chip becomes unstoppable when any engineer or student can take the exact same content-addressed die running in their browser and flash it directly onto a **$15 Lattice iCE40/ECP5 FPGA**, a **Xilinx Artix-7**, or submit it to an open **SkyWater Sky130 130nm CMOS** multi-project wafer shuttle.

`GFAB-2` defines the physical synthesis bundle generator, static timing closure verifier, pin constraint compiler (`.pcf`, `.lpf`, `.xdc`, `.sdc`), and the behavioral Verilog RTL Co-Simulation Twin Gate.

---

## 2 · Normative Clauses

### `GFAB-2/C1` — Four Physical Silicon Targets & Constraint Formats
`GFAB-2` targets `ICE40-UP5K` (`.pcf`), `ECP5-ULX3S-85F` (`.lpf`), `XILINX-ARTIX7-35T` (`.xdc`), and `SKY130-130NM-ASIC` (`.sdc` + OpenLane 2 `.tcl`). Unknown targets are rejected with `GFAB2-E01`.

### `GFAB-2/C2` — Deterministic Static Timing Closure Gate
Every physical bundle computes `clockPeriodNs = 1000 / requestedClockMHz` and verifies non-negative worst negative slack (`setupSlackNs = clockPeriodNs - criticalPathNs >= 0`). Negative slack fails loud with `GFAB2-E04`.

### `GFAB-2/C3` — Self-Contained Firmware ROM & Synthesizable Wrapper
Every tape-out bundle emits a synthesizable Verilog-2005 top module (`gsic21_physical_soc.v`), a `$readmemh`-compatible 32-bit hex firmware image (`firmware_rom.hex`), physical pin constraints, and an open-EDA `Makefile`.

### `GFAB-2/C4` — The RTL Co-Simulation Twin Proof
The synchronous `posedge clk_in` RTL state machine (`RtlCycleSimulator`) and the golden software `Machine` must produce the exact same `rtlStateHash`, `cycleCounter`, `eregDeciNJ`, `regfile[0..15]`, `gpioOut`, `uartTxBytes`, and `exitCode` across `PRAGATI-G1`, `ARYABHATA-G1`, and `GAGAN-C1`.
