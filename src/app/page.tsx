"use client";

/**
 * ============================================================================
 *  GSIC-21 — Direct 4-Workspace Cloud-Chip Studio (Root `/`)
 * ============================================================================
 *  Created by Ginnela Someswara Sai Ram Prasad (Sairam Ginnela).
 *  Root `/` opens directly into the live 4-Workspace Cloud-Chip Studio;
 *  architecture overview, intro film, ISA reference, and vision live at `/about`.
 * ============================================================================
 */

import { useState } from "react";
import Link from "next/link";
import { BookOpen, Check, Copy, Info, Smartphone, Terminal } from "lucide-react";
import { toast } from "sonner";
import {
  Foundry,
  STUDIO_WORKSPACES,
  type StudioWorkspaceId,
} from "@/components/gsic/Foundry";
import { PWAInstallButton } from "@/components/gsic/PWAInstallButton";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ISA_VERSION } from "@/lib/gsic/isa-spec";
import { cn } from "@/lib/utils";

export default function Home() {
  const [workspace, setWorkspace] = useState<StudioWorkspaceId>("core-os");
  const [cliCopied, setCliCopied] = useState(false);

  const copyCli = () => {
    const cmd = "npx gsic21 init";
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(cmd).then(
        () => {
          setCliCopied(true);
          toast.success("Copied `npx gsic21 init` to clipboard");
          window.setTimeout(() => setCliCopied(false), 1800);
        },
        () => toast.info("Run `npx gsic21 init` in your terminal")
      );
    } else {
      toast.info("Run `npx gsic21 init` in your terminal");
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-zinc-950 text-zinc-100">
      {/* ---- Clean 3-Zone Studio Top Header ---- */}
      <header className="sticky top-0 z-50 border-b border-border/70 bg-zinc-950/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1600px] items-center justify-between gap-3 px-3 py-2 sm:px-6">
          {/* Zone 1: Brand + Architecture Badge */}
          <div className="flex shrink-0 items-center gap-2.5">
            <Link
              href="/"
              className="flex shrink-0 items-center gap-2"
              aria-label="GSIC-21 Cloud-Chip Studio"
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-emerald-500/40 bg-emerald-500/10">
                <img src="/logo.svg" alt="" className="h-7 w-7" aria-hidden />
              </span>
              <span className="text-left whitespace-nowrap">
                <span className="block font-mono text-sm font-black leading-none tracking-tight">
                  GSIC<span className="text-emerald-400">-21</span>
                </span>
                <span className="block font-mono text-[9px] uppercase tracking-[0.18em] text-zinc-500">
                  cloud-chip studio
                </span>
              </span>
            </Link>
            <Badge
              variant="outline"
              className="hidden whitespace-nowrap border-emerald-500/30 bg-emerald-500/5 font-mono text-[10px] text-emerald-300 2xl:inline-flex"
            >
              RV64GC-X + AISC-1 · {ISA_VERSION}
            </Badge>
          </div>

          {/* Zone 2: Center 4-Workspace Quick Switcher (Desktop) */}
          <nav
            aria-label="Primary Studio Workspaces"
            className="hidden shrink-0 items-center gap-1 rounded-lg border border-border/70 bg-zinc-900/70 p-1 xl:flex"
          >
            {STUDIO_WORKSPACES.map((ws) => {
              const Icon = ws.icon;
              const active = workspace === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => setWorkspace(ws.id)}
                  className={cn(
                    "flex items-center gap-1.5 whitespace-nowrap rounded-md px-2.5 py-1.5 font-mono text-[11px] font-semibold transition-colors",
                    active
                      ? "bg-emerald-500 text-zinc-950"
                      : "text-zinc-400 hover:bg-zinc-800 hover:text-zinc-200"
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                  {ws.shortLabel}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Quick CLI hint + Device Shell + About/Docs */}
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={copyCli}
              title="Copy CLI quickstart command"
              className="hidden items-center gap-1.5 whitespace-nowrap rounded-md border border-zinc-800 bg-zinc-900/80 px-2.5 py-1.5 font-mono text-[11px] text-zinc-300 transition-colors hover:border-emerald-500/50 hover:text-emerald-200 lg:inline-flex xl:hidden 2xl:inline-flex"
            >
              <Terminal className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden />
              npx gsic21 init
              {cliCopied ? (
                <Check className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden />
              ) : (
                <Copy className="h-3 w-3 shrink-0 text-zinc-500" aria-hidden />
              )}
            </button>
            <PWAInstallButton />
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 whitespace-nowrap border-cyan-500/40 px-2.5 font-mono text-[11px] text-cyan-300 hover:bg-cyan-500/10"
            >
              <Link href="/device">
                <Smartphone className="mr-1 h-3.5 w-3.5 shrink-0" aria-hidden />
                <span className="hidden sm:inline">Phone Shell</span>
                <span className="sm:hidden">Device</span>
              </Link>
            </Button>
            <Button
              asChild
              variant="outline"
              size="sm"
              className="h-8 whitespace-nowrap border-border px-2.5 font-mono text-[11px] text-zinc-300 hover:bg-zinc-900"
            >
              <Link href="/about">
                <Info className="mr-1 h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden />
                <span className="hidden sm:inline">About &amp; ISA</span>
                <span className="sm:hidden">Docs</span>
              </Link>
            </Button>
          </div>
        </div>
      </header>

      {/* ---- Direct Live 4-Workspace Studio ---- */}
      <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 py-4 sm:px-6">
        <Foundry workspace={workspace} onWorkspaceChange={setWorkspace} />
      </main>

      {/* ---- Compact Studio Footer ---- */}
      <footer className="mt-auto border-t border-border/60 bg-zinc-950">
        <div className="mx-auto flex max-w-[1600px] flex-col items-center justify-between gap-2 px-4 py-3 text-center sm:flex-row sm:px-6 sm:text-left">
          <p className="font-mono text-[11px] text-zinc-500">
            <span className="text-zinc-300">GSIC-21</span> by{" "}
            <span className="text-emerald-400">Sairam Ginnela</span> · Cloud-Native Primary &amp;
            Secondary Super-SoC Studio · Apache-2.0
          </p>
          <div className="flex flex-wrap items-center justify-center gap-4 font-mono text-[11px] text-zinc-500">
            <Link href="/about" className="inline-flex items-center gap-1 text-emerald-400 hover:underline">
              <BookOpen className="h-3 w-3" aria-hidden />
              Architecture, Intro Film &amp; ISA (/about)
            </Link>
            <Link href="/device" className="inline-flex items-center gap-1 text-cyan-400 hover:underline">
              <Smartphone className="h-3 w-3" aria-hidden />
              Phone Shell (/device)
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
