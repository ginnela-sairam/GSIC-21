/**
 * ============================================================================
 *  @gsic21/core — Standalone Zero-UI GSIC-21 Core Library
 * ============================================================================
 *  Exports the complete deterministic silicon engine, 32/64-bit ISA, GSL v2,
 *  GFlow v2, OMKAR-X fabric, MANAS-X NPU, GSP-2 protocol, SystemVerilog RTL,
 *  TEJAS-2 systolic array, and OpenROAD Sky130 tapeout bundle without UI deps.
 * ============================================================================
 */

export * from "../../../src/lib/gsic/isa-spec";
export * from "../../../src/lib/gsic/assembler";
export * from "../../../src/lib/gsic/simulator";
export * from "../../../src/lib/gsic/chips";
export * from "../../../src/lib/gsic/gsl";
export * from "../../../src/lib/gsic/surfaces-v2";
export * from "../../../src/lib/gsic/gflow";
export * from "../../../src/lib/gsic/aisc64";
export * from "../../../src/lib/gsic/elf64";
export * from "../../../src/lib/gsic/omkar";
export * from "../../../src/lib/gsic/tensor";
export * from "../../../src/lib/gsic/hyper-fabric";
export * from "../../../src/lib/gsic/gsp";
export * from "../../../src/lib/gsic/gsp-server";
export * from "../../../src/lib/gsic/cloud-chip-os";
export * from "../../../src/lib/gsic/synth-emit";
export * from "../../../src/lib/gsic/openroad";
export * from "../../../src/lib/gsic/device-bridge";
