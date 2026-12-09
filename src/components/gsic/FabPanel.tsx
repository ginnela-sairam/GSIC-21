"use client";

/**
 * ============================================================================
 *  GSIC-21 · FAB & SKY130 OPENROAD PANEL — Iteration 27
 * ============================================================================
 *  1. Educational Floorplan Preview: stylized CMOS cell skeletons & 2-metal
 *     channel router rendered live in the browser (`fab.ts`).
 *  2. Real Sky130 ASIC Tapeout Bundle (`emit-openroad`): generates a complete
 *     OpenROAD / LibreLane / Tiny Tapeout (`tt_um_gsic21`) bundle targeting
 *     `sky130_fd_sc_hd` with `config.mk`, `constraint.sdc`, Magic DRC,
 *     Netgen LVS, and OpenSTA VCD-annotated timing/power signoff scripts.
 * ============================================================================
 */

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Copy, Download, FileCode2, Layers, Ruler, ScanLine } from "lucide-react";
import { toast } from "sonner";
import {
  fabNetlist,
  drcLite,
  cellDrc,
  renderSvg,
  EDUCATIONAL_FLOORPLAN_LABEL,
  emitOpenRoadBundle,
  type YosysJson,
} from "@/lib/gsic/fab";
import { writeGds, parseGds, gdsStats } from "@/lib/gsic/gds";

const DEMO_NETLIST: YosysJson = {
  modules: {
    demo: {
      ports: { clk: { direction: "input", bits: [1] }, q: { direction: "output", bits: [6] } },
      cells: {
        a1: { type: "$_AND_", port_directions: { A: "input", B: "input", Y: "output" }, connections: { A: [2], B: [3], Y: [4] } },
        n1: { type: "$_NOT_", port_directions: { A: "input", Y: "output" }, connections: { A: [4], Y: [5] } },
        d1: { type: "$_DFF_P_", port_directions: { C: "input", D: "input", Q: "output" }, connections: { C: [1], D: [5], Q: [6] } },
        o1: { type: "$_OR_", port_directions: { A: "input", B: "input", Y: "output" }, connections: { A: [6], B: ["1"], Y: [7] } },
        m1: {
          type: "$mem_v2",
          port_directions: {},
          connections: { RD0_DATA: [8, 9, 10, 11], RD0_ADDR: [2, "0", "0", "0"], WR0_DATA: [8, 9, 10, 11], WR0_ADDR: [2, "0", "0", "0"], WR0_EN: ["1"], WR0_CLK: [1] },
          parameters: { SIZE: "10", WIDTH: "100", ABITS: "1000", RD_PORTS: "1", WR_PORTS: "1", OFFSET: "0" },
        },
      },
      netnames: { clk: { bits: [1] }, a: { bits: [2] }, b: { bits: [3] }, q: { bits: [6] } },
    },
  },
};

export function FabPanel({ chipName }: { chipName: string }) {
  const [view, setView] = useState<"svg" | "openroad" | "gds">("svg");
  const [activeFile, setActiveFile] = useState<keyof ReturnType<typeof emitOpenRoadBundle>["files"]>("tt_um_gsic21.sv");

  const fab = useMemo(() => {
    const res = fabNetlist(DEMO_NETLIST, { topName: "GSIC_FAB_DEMO" });
    const macros = res.layout.cells.filter((c) => c.name.includes("GSIC_SRAM")).map((c) => ({ name: c.name, rects: c.rects }));
    const openroad = emitOpenRoadBundle();
    return {
      res,
      drc: drcLite(res.netRects).length + cellDrc(macros).length,
      gds: writeGds(res.layout),
      svg: renderSvg(res),
      round: gdsStats(parseGds(writeGds(res.layout))),
      openroad,
    };
  }, []);
  const s = fab.res.stats;

  const download = (name: string, body: string | Uint8Array) => {
    const blob = typeof body === "string" ? new Blob([body], { type: "text/plain" }) : new Blob([new Uint8Array(body)], { type: "application/octet-stream" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Layers className="h-4 w-4 text-fuchsia-300" />
        <span className="font-mono text-xs font-semibold text-zinc-200">{EDUCATIONAL_FLOORPLAN_LABEL}</span>
        <Badge variant="outline" className="border-amber-500/40 bg-amber-500/10 font-mono text-[10px] text-amber-300">
          Browser Stylized CMOS Preview
        </Badge>
        <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-300">
          Sky130 OpenROAD Bundle Ready (tt_um_gsic21)
        </Badge>
        <Button variant="outline" size="sm" className="ml-auto h-7 gap-1 border-border bg-zinc-900 font-mono text-[11px]" onClick={() => download("GSIC_FAB_DEMO.gds", fab.gds)}>
          <Download className="h-3 w-3" /> Preview GDSII ({(fab.gds.length / 1024).toFixed(1)} KB)
        </Button>
        <Button variant="outline" size="sm" className="h-7 gap-1 border-border bg-zinc-900 font-mono text-[11px]" onClick={() => download(activeFile, fab.openroad.files[activeFile])}>
          <FileCode2 className="h-3 w-3" /> {activeFile}
        </Button>
      </div>

      <div className="rounded-md border border-border bg-zinc-950 p-2">
        <div className="mb-2 flex flex-wrap items-center gap-2">
          {(["svg", "openroad", "gds"] as const).map((v) => (
            <Button key={v} variant={view === v ? "secondary" : "outline"} size="sm" className="h-6 px-2 font-mono text-[10px]" onClick={() => setView(v)}>
              {v === "svg" ? EDUCATIONAL_FLOORPLAN_LABEL : v === "openroad" ? "OpenROAD Sky130 Tapeout Bundle" : "GDSII Stream Head"}
            </Button>
          ))}
          <span className="ml-auto font-mono text-[10px] text-zinc-500 tabular-nums">
            {view === "svg"
              ? `${(s.dieW / 1000).toFixed(1)} × ${(s.dieH / 1000).toFixed(1)} µm · ${(s.utilization * 100).toFixed(0)}% util`
              : view === "openroad"
                ? `${fab.openroad.pdk} · ${fab.openroad.stdCellLibrary} · ${fab.openroad.clockPeriodNs} ns clk`
                : `${fab.round.cells} cells · ${fab.round.boundaries} boundaries`}
          </span>
        </div>

        {view === "svg" ? (
          <div className="max-h-64 overflow-auto" dangerouslySetInnerHTML={{ __html: fab.svg.replace("<svg ", '<svg style="width:100%;height:auto" ') }} />
        ) : view === "openroad" ? (
          <div className="space-y-2">
            <div className="flex flex-wrap gap-1">
              {(Object.keys(fab.openroad.files) as Array<keyof typeof fab.openroad.files>).map((fname) => (
                <Button
                  key={fname}
                  variant={activeFile === fname ? "secondary" : "outline"}
                  size="sm"
                  className="h-6 px-2 font-mono text-[10px]"
                  onClick={() => setActiveFile(fname)}
                >
                  {fname}
                </Button>
              ))}
              <Button
                variant="outline"
                size="sm"
                className="ml-auto h-6 gap-1 px-2 font-mono text-[10px]"
                onClick={() => {
                  void navigator.clipboard.writeText(fab.openroad.files[activeFile]).then(() => toast.success(`Copied ${activeFile}`));
                }}
              >
                <Copy className="h-3 w-3" /> Copy
              </Button>
            </div>
            <pre className="max-h-64 overflow-auto rounded bg-zinc-900/70 p-2 font-mono text-[10px] leading-relaxed text-zinc-200">
              {fab.openroad.files[activeFile]}
            </pre>
          </div>
        ) : (
          <pre className="max-h-64 overflow-auto font-mono text-[10px] leading-relaxed text-zinc-400">
            {Array.from(fab.gds.subarray(0, 256)).map((b) => b.toString(16).padStart(2, "0")).join(" ").replace(/(.{72})/g, "$1\n")}
            {"\n… (GDSII stream, big-endian records — Educational Floorplan Preview)"}
          </pre>
        )}
      </div>

      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[
          { k: "Browser Floorplan", v: "Educational Preview" },
          { k: "ASIC Target PDK", v: "Sky130 (sky130_fd_sc_hd)" },
          { k: "Top Wrapper", v: "tt_um_gsic21 (Tiny Tapeout)" },
          { k: "Physical Signoff", v: "Magic DRC · Netgen LVS · OpenSTA" },
        ].map((x) => (
          <div key={x.k} className="rounded-md border border-border bg-zinc-950 p-2">
            <div className="font-mono text-[9px] uppercase tracking-wider text-zinc-500">{x.k}</div>
            <div className="font-mono text-[11px] text-zinc-200">{x.v}</div>
          </div>
        ))}
      </div>

      <div className="rounded-md border border-emerald-500/30 bg-emerald-500/5 p-3">
        <div className="flex items-center gap-2 font-mono text-[11px] text-emerald-300">
          <ScanLine className="h-3.5 w-3.5" /> Real Sky130 Tapeout Flow (OpenROAD / LibreLane / Tiny Tapeout) for {chipName}
        </div>
        <pre className="mt-2 overflow-x-auto rounded-md bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-300">{`# 1 · Emit the complete Sky130 OpenROAD / LibreLane / Tiny Tapeout bundle
bun scripts/emit-openroad.ts --out download/openroad/tt_um_gsic21

#    → download/openroad/tt_um_gsic21/
#        tt_um_gsic21.sv            Tiny Tapeout Sky130 wrapper (2-stage reset sync)
#        gsic_core.sv               GSY-1 SystemVerilog core + synchronous 1RW SRAM
#        config.mk / config.json    OpenROAD-flow-scripts & LibreLane (sky130_fd_sc_hd)
#        constraint.sdc             50 MHz timing constraints
#        magic_drc.tcl              Magic VLSI DRC check
#        netgen_lvs.tcl             Netgen LVS layout-vs-schematic check
#        opensta_timing_power.tcl   OpenSTA timing + VCD switching power report`}</pre>
      </div>

      <div className="rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-500">
        <Ruler className="mr-1 inline h-3 w-3" />
        <strong>Honest Silicon Disclosure:</strong> The in-browser SVG/GDSII view above is an{" "}
        <strong>{EDUCATIONAL_FLOORPLAN_LABEL}</strong> using stylized CMOS cell skeletons on a 2-layer educational grid.
        For real foundry fabrication on SkyWater 130nm (<code>sky130_fd_sc_hd</code>), use the OpenROAD / LibreLane /
        Tiny Tapeout (<code>tt_um_gsic21</code>) bundle above.
      </div>
    </div>
  );
}
