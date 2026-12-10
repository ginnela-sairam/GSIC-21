"use client";

/**
 * ============================================================================
 *  GSIC-21 — Architecture Overview, Intro Film, ISA Reference & Vision (/about)
 * ============================================================================
 *  Created by Ginnela Someswara Sai Ram Prasad (Sairam Ginnela).
 * ============================================================================
 */

import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, BookOpen, Cpu, Film, Heart, Smartphone } from "lucide-react";
import { HeroSection } from "@/components/gsic/HeroSection";
import { PrimarySoCPanel } from "@/components/gsic/PrimarySoCPanel";
import { IsaReference } from "@/components/gsic/IsaReference";
import { VisionSection } from "@/components/gsic/VisionSection";
import { PWAInstallButton } from "@/components/gsic/PWAInstallButton";
import { Button } from "@/components/ui/button";
import { ISA_VERSION } from "@/lib/gsic/isa-spec";

const NAV = [
  { id: "intro-film", label: "INTRO FILM", icon: Film },
  { id: "soc64", label: "64-BIT SOC", icon: Cpu },
  { id: "isa", label: "ISA", icon: BookOpen },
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
            className="flex shrink-0 items-center gap-2.5"
            aria-label="Back to GSIC-21 Studio"
          >
            <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-emerald-500/40 bg-emerald-500/10">
              <img src="/logo.svg" alt="" className="h-7 w-7" aria-hidden />
            </span>
            <span className="text-left whitespace-nowrap">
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
                className="flex items-center gap-1.5 whitespace-nowrap rounded-md px-3 py-1.5 font-mono text-[11px] font-semibold tracking-wider text-zinc-400 transition-colors hover:bg-zinc-900 hover:text-emerald-300"
              >
                <n.icon className="h-3.5 w-3.5" aria-hidden />
                {n.label}
              </button>
            ))}
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <span className="hidden font-mono text-[10px] text-zinc-600 xl:block">{ISA_VERSION}</span>
            <PWAInstallButton />
            <Button
              asChild
              variant="outline"
              size="sm"
              className="whitespace-nowrap border-cyan-500/40 font-mono text-[11px] text-cyan-300 hover:bg-cyan-500/10"
            >
              <Link href="/device">
                <Smartphone className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                DEVICE SHELL
              </Link>
            </Button>
            <Button
              asChild
              size="sm"
              className="whitespace-nowrap bg-emerald-500 font-mono text-[11px] font-bold text-zinc-950 hover:bg-emerald-400"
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

        {/* Single Flagship Intro Film */}
        <section
          id="intro-film"
          aria-label="GSIC-21 Overview Film"
          className="rounded-xl border border-emerald-500/25 bg-gradient-to-br from-zinc-900/90 via-zinc-950 to-emerald-950/20 p-5 sm:p-7"
        >
          <div className="grid items-center gap-6 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-5">
              <div className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-emerald-400">
                <Film className="h-3.5 w-3.5" aria-hidden />
                GSIC-21 IN 27 SECONDS
              </div>
              <h2 className="font-mono text-2xl font-black tracking-tight text-white">
                Any Chip Is A File. Any File Runs Anywhere.
              </h2>
              <p className="text-sm leading-relaxed text-zinc-400">
                Design 64-bit <strong className="text-zinc-200">RV64GC-X</strong> and 32-bit{" "}
                <strong className="text-zinc-200">AISC-1</strong> processors, run native JIT &amp;
                WebGPU AI fabrics, stream a Cloud-OS to any phone via QR, and synthesize real
                Sky130 silicon RTL — all in one open platform.
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <Button
                  asChild
                  size="sm"
                  className="bg-emerald-500 font-mono text-xs font-bold text-zinc-950 hover:bg-emerald-400"
                >
                  <Link href="/">
                    <Cpu className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    Launch Live Studio
                  </Link>
                </Button>
                <Button
                  asChild
                  variant="outline"
                  size="sm"
                  className="border-cyan-500/40 font-mono text-xs text-cyan-300 hover:bg-cyan-500/10"
                >
                  <Link href="/device">
                    <Smartphone className="mr-1.5 h-3.5 w-3.5" aria-hidden />
                    Pair Phone Shell
                  </Link>
                </Button>
              </div>
            </div>

            <div className="overflow-hidden rounded-xl border border-zinc-800 bg-black shadow-2xl lg:col-span-7">
              <video
                data-testid="about-intro-video"
                controls
                playsInline
                preload="metadata"
                poster="/launch/poster-16x9.png"
                className="aspect-video w-full"
              >
                <source src="/launch/gsic21-launch-16x9.mp4" type="video/mp4" />
                Your browser does not support HTML5 video playback.
              </video>
            </div>
          </div>
        </section>

        <PrimarySoCPanel />
        <IsaReference />
        <VisionSection />
      </main>

      <footer className="mt-auto border-t border-border/70 bg-zinc-950">
        <div className="mx-auto flex max-w-7xl flex-col items-center justify-between gap-2 px-4 py-5 text-center sm:flex-row sm:px-6 sm:text-left">
          <p className="font-mono text-[11px] text-zinc-600">
            <span className="text-zinc-400">GSIC-21</span> · Global System of Integrated Circuits,
            21st century · Apache-2.0 / CERN-OHL-S · free forever
          </p>
          <p className="font-mono text-[11px] text-zinc-500">
            Created by{" "}
            <span className="text-emerald-400">
              Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)
            </span>
          </p>
        </div>
      </footer>
    </div>
  );
}
