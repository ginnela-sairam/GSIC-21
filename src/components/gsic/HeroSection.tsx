"use client";

/**
 * GSIC-21 · Landing Hero — "The Chip That Lives in the Cloud"
 */

import { ArrowDown, Boxes, Cpu, GitBranch, Globe2, Infinity as InfinityIcon, Layers, Radio } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";

const STATS = [
  { icon: Layers, value: "60", label: "base instructions" },
  { icon: Cpu, value: "11", label: "languages alive" },
  { icon: Boxes, value: "27", label: "genome listings, proven" },
  { icon: Radio, value: "17", label: "GSP-1 wire endpoints" },
  { icon: Globe2, value: "21/21", label: "iterations · OMKAR v1.0" },
  { icon: InfinityIcon, value: "$0", label: "forever, for everyone" },
];

export function HeroSection({ onEnter }: { onEnter: () => void }) {
  return (
    <section
      aria-label="GSIC-21 introduction"
      className="relative overflow-hidden rounded-xl border border-emerald-500/20 bg-gradient-to-b from-emerald-500/10 via-zinc-950 to-zinc-950"
    >
      {/* decorative die grid */}
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 opacity-[0.35]"
        style={{
          backgroundImage:
            "linear-gradient(rgba(16,185,129,0.10) 1px, transparent 1px), linear-gradient(90deg, rgba(16,185,129,0.10) 1px, transparent 1px)",
          backgroundSize: "44px 44px",
        }}
      />
      <div className="relative px-6 py-14 sm:px-10 sm:py-20">
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[11px] text-emerald-300">
            OPEN SOURCE · APACHE-2.0
          </Badge>
          <Badge variant="outline" className="border-orange-500/40 bg-orange-500/10 font-mono text-[11px] text-orange-300">
            ITERATION 21 · OMKAR — THE ULTIMATE RELEASE v1.0
          </Badge>
          <Badge variant="outline" className="border-border font-mono text-[11px] text-zinc-400">
            AISC-1 v1.0 “PRAGATI”
          </Badge>
        </div>

        <h1 className="mt-6 max-w-4xl font-mono text-4xl font-black leading-[1.05] tracking-tight text-zinc-50 sm:text-6xl">
          GSIC<span className="text-emerald-400">-21</span>
          <span className="mt-3 block text-xl font-bold text-zinc-300 sm:text-3xl">
            The chip that lives in the <span className="text-emerald-400">cloud</span>.
          </span>
        </h1>

        <p className="mt-6 max-w-2xl text-[15px] leading-relaxed text-zinc-400">
          For seventy years, every integrated circuit was born soldered to a board —
          expensive to fabricate, slow to change, closed by license. GSIC-21 reimagines the
          chip as a <strong className="text-zinc-200">cloud artifact</strong>: described in open
          languages, executed as a deterministic virtual die in any browser, extended by its
          own community through the world&apos;s first <strong className="text-zinc-200">Adaptive
          Instruction Set</strong> — and bridged back to the physical world through virtual pins
          and streams. Free forever. For all humanity.
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button
            size="lg"
            onClick={onEnter}
            className="gap-2 bg-emerald-500 font-mono text-sm font-bold text-zinc-950 hover:bg-emerald-400"
          >
            <Cpu className="h-4 w-4" aria-hidden />
            OPEN THE FOUNDRY
            <ArrowDown className="h-4 w-4" aria-hidden />
          </Button>
          <p className="font-mono text-[11px] leading-snug text-zinc-500">
            assemble · run · toggle pins · talk to the chip
            <br />
            no install · no account · no cost
          </p>
        </div>

        <dl className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {STATS.map((s) => (
            <div
              key={s.label}
              className="rounded-lg border border-border/70 bg-zinc-900/50 px-3 py-3 backdrop-blur"
            >
              <dt className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                <s.icon className="h-3 w-3 text-emerald-500/70" aria-hidden />
                {s.label}
              </dt>
              <dd className="mt-1 font-mono text-2xl font-bold text-emerald-300">{s.value}</dd>
            </div>
          ))}
        </dl>

        <p className="mt-8 font-mono text-[11px] text-zinc-600">
          A dream by <span className="text-zinc-400">Sairam Ginnela</span> · architected with{" "}
          <span className="text-zinc-400">Z.AI</span> · built for every human
        </p>
      </div>
    </section>
  );
}
