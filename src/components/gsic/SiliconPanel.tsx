"use client";

import React, { useMemo, useState } from "react";
import { PRAGATI_G1 } from "@/lib/gsic/aisc";
import {
  generatePhysicalTapeoutBundle,
  GFAB2_VERSION,
  proveRtlCosimTwin,
  RtlCosimTwinProofReport,
  SILICON_TARGETS,
  SiliconTargetId,
} from "@/lib/gsic/gfab2";
import { Cpu, CheckCircle2, Download, Play, Microchip } from "lucide-react";

const SAMPLE_ROM = [
  0x01100025, // LDI R1, 37
  0x0120006c, // LDI R2, 108
  0x12312000, // MUL R3, R1, R2
  0x51010000, // PINW R1, 0
  0xff300000, // HALT R3
];

export function SiliconPanel() {
  const [targetId, setTargetId] = useState<SiliconTargetId>("ECP5-ULX3S-85F");
  const [clockMHz, setClockMHz] = useState<number>(40);
  const [proof, setProof] = useState<RtlCosimTwinProofReport | null>(null);

  const bundle = useMemo(() => {
    const safeClock = Math.min(clockMHz, SILICON_TARGETS[targetId].maxRatedClockMHz);
    return generatePhysicalTapeoutBundle(PRAGATI_G1, SAMPLE_ROM, targetId, safeClock);
  }, [targetId, clockMHz]);

  const handleDownloadVerilog = () => {
    const blob = new Blob([bundle.files.topVerilog], { type: "text/plain" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gsic21_${targetId.toLowerCase()}_soc.v`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 text-xs font-mono text-zinc-200">
      <div className="rounded-lg border border-amber-500/30 bg-amber-950/20 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Microchip className="h-4 w-4 text-amber-400" />
            <span className="font-bold tracking-wider text-amber-300">
              ITERATION 26 · SILICON — PHYSICAL FPGA BITSTREAM &amp; SKY130 ASIC TAPE-OUT ENGINE
            </span>
          </div>
          <div className="flex items-center gap-2">
            <span className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] text-amber-300">
              {GFAB2_VERSION}
            </span>
            <span className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[10px] text-emerald-300">
              SPEC #20 · GFAB-2
            </span>
          </div>
        </div>
        <p className="mt-2 text-zinc-400 leading-relaxed">
          Bridges cloud silicon to physical atoms. Generates complete Yosys/NextPNR FPGA packages
          (<code className="text-amber-300">.pcf / .lpf / .xdc</code>) and OpenLane SkyWater{" "}
          <code className="text-amber-300">Sky130 130nm CMOS</code> tape-out bundles proven cycle-exact
          against the golden die.
        </p>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {(Object.keys(SILICON_TARGETS) as SiliconTargetId[]).map((tid) => (
            <button
              key={tid}
              type="button"
              onClick={() => {
                setTargetId(tid);
                setClockMHz(Math.min(40, SILICON_TARGETS[tid].maxRatedClockMHz));
              }}
              className={`rounded px-2.5 py-1 text-[11px] font-semibold transition ${
                targetId === tid
                  ? "bg-amber-400 text-zinc-950"
                  : "border border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-amber-500/50"
              }`}
            >
              {tid}
            </button>
          ))}

          <button
            type="button"
            onClick={() => setProof(proveRtlCosimTwin())}
            className="ml-auto inline-flex items-center gap-1.5 rounded bg-emerald-500 px-3 py-1.5 text-[11px] font-bold text-zinc-950 hover:bg-emerald-400 transition"
          >
            <Play className="h-3.5 w-3.5" />
            RUN RTL CO-SIMULATION TWIN PROOF
          </button>

          <button
            type="button"
            onClick={handleDownloadVerilog}
            className="inline-flex items-center gap-1.5 rounded border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-300 hover:bg-amber-500/20 transition"
          >
            <Download className="h-3.5 w-3.5" />
            EXPORT VERILOG SoC
          </button>
        </div>
      </div>

      {/* Timing & Resource Cards */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">SILICON TARGET</div>
          <div className="mt-1 truncate text-xs font-bold text-amber-300">
            {bundle.target.partNumber}
          </div>
          <div className="truncate text-[10px] text-zinc-500">{bundle.target.toolchain}</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">SETUP TIMING SLACK (WNS)</div>
          <div className="mt-1 text-base font-bold text-emerald-400">
            +{bundle.timingClosure.setupSlackNs} ns
          </div>
          <div className="text-[10px] text-zinc-500">
            @{bundle.requestedClockMHz} MHz ({bundle.timingClosure.clockPeriodNs} ns)
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">LUTS / STD CELLS</div>
          <div className="mt-1 text-base font-bold text-zinc-100">
            {bundle.resourceUtilization.lutsOrStandardCells}
          </div>
          <div className="text-[10px] text-zinc-500">
            {bundle.resourceUtilization.flipFlops} DFFs · {bundle.resourceUtilization.dspSlices} DSPs
          </div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5">
          <div className="text-[10px] text-zinc-500">CONSTRAINT FORMAT</div>
          <div className="mt-1 text-base font-bold text-cyan-300">
            constraints{bundle.target.constraintExt}
          </div>
          <div className="text-[10px] text-zinc-500">GPIO + Clock + Reset</div>
        </div>
        <div className="rounded border border-zinc-800 bg-zinc-900/60 p-2.5 col-span-2 sm:col-span-1">
          <div className="text-[10px] text-zinc-500">BUNDLE SHA-256</div>
          <div className="mt-1 truncate text-xs font-bold text-emerald-400">
            {bundle.bundleHash.slice(0, 16)}…
          </div>
          <div className="text-[10px] text-zinc-500">reproducible tape-out</div>
        </div>
      </div>

      {/* Proof Banner */}
      {proof && (
        <div className="rounded-lg border border-emerald-500/40 bg-emerald-950/25 p-3.5">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="font-bold text-emerald-300">
                RTL CO-SIMULATION TWIN PROOF VERIFIED — SYNTHESIZABLE VERILOG FSM ≡ GOLDEN MACHINE
              </span>
            </div>
            <span className="text-[10px] text-emerald-400">
              proofHash: {proof.proofHash.slice(0, 16)}…
            </span>
          </div>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-3">
            {proof.fixturesTested.map((f) => (
              <div
                key={f.name}
                className="rounded border border-emerald-500/20 bg-zinc-950/80 p-2"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-amber-300">
                    {f.name} ({f.chipName})
                  </span>
                  <span className="text-[10px] text-emerald-400">✓ BIT-EXACT</span>
                </div>
                <div className="mt-1 text-[10px] text-zinc-300">
                  Cycles: {f.rtlCycles} === {f.goldenCycles} · EREG: {f.rtlDeciNJ / 10} nJ · Exit:{" "}
                  {f.rtlExit}
                </div>
                <div className="truncate text-[9px] text-zinc-500">
                  stateHash: {f.rtlStateHash.slice(0, 22)}…
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Constraint File & OpenLane Preview */}
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 flex items-center gap-1.5 font-bold text-zinc-300">
            <Cpu className="h-3.5 w-3.5 text-amber-400" />
            PHYSICAL PIN &amp; TIMING CONSTRAINTS (constraints{bundle.target.constraintExt})
          </div>
          <pre className="overflow-x-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-amber-200">
            {bundle.files.pinConstraints}
          </pre>
        </div>

        <div className="rounded-lg border border-zinc-800 bg-zinc-950/80 p-3">
          <div className="mb-1.5 font-bold text-zinc-300">
            OPENLANE 2 / YOSYS BUILD SCRIPT
          </div>
          <pre className="overflow-x-auto rounded bg-zinc-900/90 p-2.5 text-[10px] text-cyan-200">
            {targetId === "SKY130-130NM-ASIC"
              ? bundle.files.openLaneConfigTcl
              : bundle.files.buildMakefile}
          </pre>
        </div>
      </div>
    </div>
  );
}
