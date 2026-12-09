"use client";

/**
 * ============================================================================
 *  GSIC-21 · DieMap — the artifact as a floorplan
 * ============================================================================
 *  Renders the deterministic die layout produced by layoutDie() in the
 *  Virtual Fab: pad ring colored by bank, AISC-1 core, SRAM block, chip
 *  register file and the XINS extension blocks — a datasheet-style picture
 *  of cloud silicon. Same artifact → same picture, forever.
 *
 *  Iteration 3 "FABRIC". Authors: Ginnela Someswara Sai Ram Prasad
 *  (Sairam Ginnela) & Z.AI. License: Apache-2.0.
 * ============================================================================
 */

import type { DieLayout } from "@/lib/gsic/fabric";

/** Bank pad colors — deterministic palette cycling. */
const BANK_COLORS = [
  "#34d399", // emerald-400
  "#fbbf24", // amber-400
  "#38bdf8", // sky-400
  "#f472b6", // pink-400
  "#a78bfa", // violet-400
  "#4ade80", // green-400
  "#fb923c", // orange-400
  "#22d3ee", // cyan-400
];

const ENERGY_CLASS_STYLES: Record<string, string> = {
  "A+++": "#10b981",
  "A++": "#34d399",
  "A+": "#6ee7b7",
  A: "#a7f3d0",
  B: "#fbbf24",
  C: "#f59e0b",
  D: "#fb923c",
  E: "#f87171",
};

function padColor(bankIndex: number): string {
  return BANK_COLORS[bankIndex % BANK_COLORS.length];
}

export function DieMap({ layout }: { layout: DieLayout }) {
  const clsColor = ENERGY_CLASS_STYLES[layout.energyClass] ?? "#a7f3d0";

  return (
    <svg
      viewBox={`0 0 ${layout.width} ${layout.height}`}
      role="img"
      aria-label={`Die floorplan of ${layout.title} — ${layout.blocks.length} blocks, ${layout.padsIn.length} input pads, ${layout.padsOut.length} output pads`}
      className="h-auto w-full select-none"
      style={{ maxHeight: 380 }}
    >
      <title>{`Die map — ${layout.title}`}</title>

      {/* background */}
      <rect x={0} y={0} width={layout.width} height={layout.height} rx={10} fill="#09090b" />
      {/* subtle grid */}
      <defs>
        <pattern id="diegrid" width={16} height={16} patternUnits="userSpaceOnUse">
          <path d="M 16 0 L 0 0 0 16" fill="none" stroke="#18181b" strokeWidth={1} />
        </pattern>
      </defs>
      <rect
        x={44}
        y={56}
        width={layout.width - 88}
        height={layout.height - 96}
        rx={6}
        fill="url(#diegrid)"
        stroke="#27272a"
      />

      {/* title */}
      <text x={layout.width / 2} y={24} textAnchor="middle" fill="#d4d4d8" fontSize={13} fontFamily="ui-monospace, monospace" fontWeight={700}>
        {layout.title}
      </text>
      <text x={layout.width / 2} y={40} textAnchor="middle" fill="#52525b" fontSize={10} fontFamily="ui-monospace, monospace">
        CLOUD-180 VIRTUAL PROCESS · CLOUD-GDS ARTIFACT
      </text>

      {/* blocks */}
      {layout.blocks.map((b, i) => {
        const stroke =
          b.kind === "core" ? "#34d399" :
          b.kind === "sram" ? "#fbbf24" :
          b.kind === "regs" ? "#f472b6" : "#38bdf8";
        const fill =
          b.kind === "core" ? "rgba(52,211,153,0.10)" :
          b.kind === "sram" ? "rgba(251,191,36,0.08)" :
          b.kind === "regs" ? "rgba(244,114,182,0.08)" : "rgba(56,189,248,0.07)";
        const showText = b.h >= 22;
        return (
          <g key={i}>
            <rect x={b.x} y={b.y} width={b.w} height={b.h} rx={3} fill={fill} stroke={stroke} strokeWidth={1} />
            {showText && (
              <>
                <text x={b.x + 8} y={b.y + 15} fill={stroke} fontSize={10} fontFamily="ui-monospace, monospace" fontWeight={700}>
                  {b.label}
                </text>
                {b.h >= 34 && (
                  <text x={b.x + 8} y={b.y + 28} fill="#71717a" fontSize={9} fontFamily="ui-monospace, monospace">
                    {b.sub}
                  </text>
                )}
              </>
            )}
          </g>
        );
      })}

      {/* pad ring */}
      {layout.padsIn.map((p, i) => (
        <rect
          key={`in-${i}`}
          x={p.x}
          y={p.y - p.size / 2}
          width={p.size}
          height={p.size}
          rx={1.5}
          fill={padColor(p.bankIndex)}
          opacity={0.85}
        >
          <title>{`${p.label} — bank ${p.bankIndex + 1} (in)`}</title>
        </rect>
      ))}
      {layout.padsOut.map((p, i) => (
        <rect
          key={`out-${i}`}
          x={p.x}
          y={p.y - p.size / 2}
          width={p.size}
          height={p.size}
          rx={1.5}
          fill={padColor(p.bankIndex)}
          opacity={0.85}
        >
          <title>{`${p.label} — bank ${p.bankIndex + 1} (out)`}</title>
        </rect>
      ))}

      {/* side rails */}
      <text x={10} y={60} fill="#52525b" fontSize={9} fontFamily="ui-monospace, monospace" transform={`rotate(90 10 60)`}>
        IN ▸ {layout.padsIn.length} PADS
      </text>
      <text x={layout.width - 8} y={60} fill="#52525b" fontSize={9} fontFamily="ui-monospace, monospace" transform={`rotate(-90 ${layout.width - 8} 60)`}>
        ◂ OUT {layout.padsOut.length} PADS
      </text>

      {/* footer: artifact id + energy class */}
      <text x={44} y={layout.height - 14} fill="#a1a1aa" fontSize={10} fontFamily="ui-monospace, monospace">
        {layout.artifactId}
      </text>
      <g>
        <rect x={layout.width - 92} y={layout.height - 28} width={48} height={18} rx={9} fill={clsColor} opacity={0.18} stroke={clsColor} strokeOpacity={0.6} />
        <text x={layout.width - 68} y={layout.height - 15} textAnchor="middle" fill={clsColor} fontSize={10} fontFamily="ui-monospace, monospace" fontWeight={700}>
          {layout.energyClass}
        </text>
      </g>
    </svg>
  );
}
