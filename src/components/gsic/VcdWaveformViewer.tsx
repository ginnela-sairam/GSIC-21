"use client";

/**
 * ============================================================================
 *  GSIC-21 · VCD WAVEFORM VIEWER (IEEE 1364 / IEEE 1800 Value Change Dump)
 * ============================================================================
 *  Renders cycle-accurate digital logic and bus timing tracks directly from
 *  `emitVcdWaveform(chip, program)` alongside a one-click `.vcd` download
 *  for GTKWave / Surfer / Verilator inspection.
 * ============================================================================
 */

import { useMemo, useState } from "react";
import { Activity, Download, ZoomIn, ZoomOut } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { ChipDefinition } from "@/lib/gsic/isa-spec";
import { emitVcdWaveformTrace } from "@/lib/gsic/synth-emit";

export interface VcdWaveformViewerProps {
  chip: ChipDefinition;
  image: number[];
  entryAddr: number;
  programName?: string;
}

export function VcdWaveformViewer({
  chip,
  image,
  entryAddr,
  programName = "program",
}: VcdWaveformViewerProps) {
  const [zoom, setZoom] = useState(44); // pixels per cycle

  const trace = useMemo(() => {
    return emitVcdWaveformTrace(
      chip,
      { image: image.length > 0 ? image : [0xf0000000], entryAddr },
      32
    );
  }, [chip, image, entryAddr]);

  const samples = trace.samples;
  const maxCols = Math.max(4, samples.length);
  const svgWidth = Math.max(540, maxCols * zoom + 120);

  const downloadVcd = () => {
    const blob = new Blob([trace.vcd], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${chip.name.toLowerCase()}_${programName.toLowerCase().replace(/[^a-z0-9]+/g, "_")}.vcd`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Activity className="h-4 w-4 text-emerald-400" aria-hidden />
          <span className="font-mono text-xs font-bold text-zinc-200">
            CYCLE-ACCURATE VCD WAVEFORM
          </span>
          <Badge
            variant="outline"
            className="border-emerald-500/40 font-mono text-[10px] text-emerald-300"
          >
            {trace.cycles} cycles · IEEE 1364 VCD
          </Badge>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 font-mono text-[11px]"
            onClick={() => setZoom((z) => Math.max(28, z - 8))}
            aria-label="Zoom out waveform"
          >
            <ZoomOut className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-7 px-2 font-mono text-[11px]"
            onClick={() => setZoom((z) => Math.min(84, z + 8))}
            aria-label="Zoom in waveform"
          >
            <ZoomIn className="h-3.5 w-3.5" aria-hidden />
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={downloadVcd}
            className="h-7 gap-1.5 border-emerald-500/40 font-mono text-[11px] text-emerald-300 hover:bg-emerald-500/10"
          >
            <Download className="h-3.5 w-3.5" aria-hidden />
            Export .VCD
          </Button>
        </div>
      </div>

      <div className="overflow-x-auto rounded-md border border-border bg-zinc-950 p-2">
        <svg
          width={svgWidth}
          height={230}
          viewBox={`0 0 ${svgWidth} 230`}
          className="block select-none font-mono text-[10px]"
          role="img"
          aria-label="VCD digital waveform timing diagram"
        >
          {/* Vertical cycle grid lines */}
          {samples.map((s, idx) => {
            const x = 96 + idx * zoom;
            return (
              <g key={`grid-${idx}`}>
                <line
                  x1={x}
                  y1={14}
                  x2={x}
                  y2={220}
                  stroke="#27272a"
                  strokeDasharray="2,2"
                />
                <text x={x + 4} y={11} fill="#71717a" fontSize="9">
                  c{s.cycle}
                </text>
              </g>
            );
          })}

          {/* Track labels */}
          <text x={8} y={34} fill="#a1a1aa" fontWeight="bold">
            clk (100MHz)
          </text>
          <text x={8} y={62} fill="#34d399" fontWeight="bold">
            pc [15:0]
          </text>
          <text x={8} y={94} fill="#38bdf8" fontWeight="bold">
            r0 [31:0]
          </text>
          <text x={8} y={126} fill="#a78bfa" fontWeight="bold">
            r1 [31:0]
          </text>
          <text x={8} y={158} fill="#fbbf24" fontWeight="bold">
            pins_out
          </text>
          <text x={8} y={190} fill="#f472b6" fontWeight="bold">
            halted
          </text>

          {/* CLK square wave */}
          <polyline
            fill="none"
            stroke="#10b981"
            strokeWidth="1.5"
            points={samples
              .map((_, idx) => {
                const x0 = 96 + idx * zoom;
                const xMid = x0 + zoom / 2;
                const x1 = x0 + zoom;
                return `${x0},38 ${x0},22 ${xMid},22 ${xMid},38 ${x1},38`;
              })
              .join(" ")}
          />

          {/* Bus tracks: PC, R0, R1, PINS_OUT */}
          {(
            [
              {
                key: "pc",
                yTop: 48,
                yBot: 68,
                stroke: "#10b981",
                fill: "#064e3b",
                fmt: (s: (typeof samples)[number]) =>
                  `0x${(s.pc & 0xffff).toString(16).padStart(4, "0")}`,
              },
              {
                key: "r0",
                yTop: 80,
                yBot: 100,
                stroke: "#0ea5e9",
                fill: "#0c4a6e",
                fmt: (s: (typeof samples)[number]) =>
                  `0x${(s.r0 >>> 0).toString(16)}`,
              },
              {
                key: "r1",
                yTop: 112,
                yBot: 132,
                stroke: "#8b5cf6",
                fill: "#4c1d95",
                fmt: (s: (typeof samples)[number]) =>
                  `0x${(s.r1 >>> 0).toString(16)}`,
              },
              {
                key: "pinsOut",
                yTop: 144,
                yBot: 164,
                stroke: "#f59e0b",
                fill: "#78350f",
                fmt: (s: (typeof samples)[number]) =>
                  `0x${(s.pinsOut >>> 0).toString(16).padStart(2, "0")}`,
              },
            ] as const
          ).map((bus) => (
            <g key={bus.key}>
              {samples.map((s, idx) => {
                const x0 = 96 + idx * zoom;
                const w = zoom;
                const label = bus.fmt(s);
                return (
                  <g key={`${bus.key}-${idx}`}>
                    <polygon
                      points={`${x0 + 2},${(bus.yTop + bus.yBot) / 2} ${x0 + 5},${bus.yTop} ${x0 + w - 3},${bus.yTop} ${x0 + w},${(bus.yTop + bus.yBot) / 2} ${x0 + w - 3},${bus.yBot} ${x0 + 5},${bus.yBot}`}
                      fill={bus.fill}
                      fillOpacity={0.35}
                      stroke={bus.stroke}
                      strokeWidth="1.2"
                    />
                    <text
                      x={x0 + 7}
                      y={bus.yTop + 13}
                      fill="#e4e4e7"
                      fontSize="9"
                    >
                      {label.slice(0, Math.max(4, Math.floor((zoom - 10) / 5.5)))}
                    </text>
                  </g>
                );
              })}
            </g>
          ))}

          {/* HALTED single-bit track */}
          <polyline
            fill="none"
            stroke="#f472b6"
            strokeWidth="1.6"
            points={samples
              .map((s, idx) => {
                const x0 = 96 + idx * zoom;
                const x1 = x0 + zoom;
                const y = s.halted ? 176 : 194;
                return `${x0},${y} ${x1},${y}`;
              })
              .join(" ")}
          />
        </svg>
      </div>

      <details className="rounded-md border border-border bg-zinc-950">
        <summary className="cursor-pointer px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500 hover:text-zinc-300">
          Raw IEEE 1364 VCD Stream ({trace.vcd.split("\n").length} lines)
        </summary>
        <pre className="max-h-44 overflow-auto px-3 pb-3 font-mono text-[10px] leading-relaxed text-zinc-400">
          {trace.vcd}
        </pre>
      </details>
    </div>
  );
}
