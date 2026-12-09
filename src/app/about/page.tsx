"use client";

/**
 * ============================================================================
 *  GSIC-21 — Architecture Overview, ISA Reference, Roadmap & Vision (/about)
 * ============================================================================
 *  Moved out of root `/` so `/` opens directly into the live 4-Workspace
 *  Cloud-Chip Studio without a marketing scroll wall.
 * ============================================================================
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, Cpu, Heart, Map as MapIcon, Smartphone } from "lucide-react";
import { HeroSection } from "@/components/gsic/HeroSection";
import { PrimarySoCPanel } from "@/components/gsic/PrimarySoCPanel";
import { IsaReference } from "@/components/gsic/IsaReference";
import { RoadmapView } from "@/components/gsic/RoadmapView";
import { VisionSection } from "@/components/gsic/VisionSection";
import { Button } from "@/components/ui/button";
import { ISA_VERSION } from "@/lib/gsic/isa-spec";

const NAV = [
  { id: "soc64", label: "64-BIT SOC", icon: Cpu },
  { id: "isa", label: "ISA", icon: BookOpen },
  { id: "roadmap", label: "ROADMAP", icon: MapIcon },
  { id: "vision", label: "VISION", icon: Heart },
];

export default function AboutPage() {
  const router = useRouter();
  const scrollTo = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      <header className="sticky top-0 z-50 border-b border-border/70 bg-zinc-950/90 backdrop-blur">
        <div className="mx-auto flex max-w-7xl items-center justify-between gap-3 px-4 py-2.5 sm:px-6">
          <Link
            href="/"
            className="flex items-center gap-2.5"
            aria-label="Back to GSIC-21 Studio"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/10">
              <Cpu className="h-5 w-5 text-emerald-400" aria-hidden />
            </span>
            <span className="text-left">
              <span className="block font-mono text-sm font-black leading-none tracking-tight">
                GSIC<span className="text-emerald-400">-21</span>
              </span>
              <span className="block font-mono text-[9px] uppercase tracking-[0.2em] text-zinc-500">
                architecture &amp; docs
              </span>
            </span>
          </Link>

          <nav aria-label="Architecture sections" className="hidden items-center gap-1 md:flex">
            {NAV.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => scrollTo(n.id)}
                className="flex items-center gap-1.5 rounded-md px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-emerald-300"
              >
                <n.icon className="h-3.5 w-3.5" aria-hidden />
                {n.label}
              </button>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <span className="hidden font-mono text-[10px] text-zinc-600 lg:block">{ISA_VERSION}</span>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="border-cyan-500/40 font-mono text-[11px] text-cyan-300 hover:bg-cyan-500/10"
            >
              <Link href="/device">
                <Smartphone className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                DEVICE SHELL
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="bg-emerald-500 font-mono text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
            >
              <Link href="/">
                <ArrowLeft className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                OPEN STUDIO
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 space-y-12 px-4 py-8 sm:px-6 sm:py-10">
        <HeroSection onEnter={() => router.push("/")} />
        <PrimarySoCPanel />
        <IsaReference />
        <RoadmapView />
        <VisionSection />
      </main>

      <footer className="mt-auto border-t border-border/70 bg-zinc-950">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-center sm:flex-row sm:px-6 sm:text-left">
          <p className="font-mono text-[11px] text-zinc-600">
            <span className="text-zinc-400">GSIC-21</span> · Global System of Integrated Circuits,
            21st century · Apache-2.0 · free forever
          </p>
          <p className="font-mono text-[11px] text-zinc-600">
            contributors:{" "}
            <span className="text-emerald-400">Sairam Ginnela</span> &amp;{" "}
            <span className="text-emerald-400">Z.AI</span>
          </p>
        </div>
      </footer>
    </div>
  );
}
