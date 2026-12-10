"use client";

import { useState } from "react";
import { Download, X } from "lucide-react";
import { usePWAInstall } from "@/hooks/usePWAInstall";

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-500/50 bg-emerald-500/15 px-2.5 font-mono text-[11px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/25"
      >
        <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
        <span>Install App</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-md border border-emerald-500/40 bg-emerald-500/10 px-2.5 font-mono text-[11px] font-semibold text-emerald-300 transition-colors hover:bg-emerald-500/20"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden />
          <span>Install on iOS</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
            <div className="w-full max-w-sm rounded-xl border border-zinc-800 bg-zinc-950 p-5 text-zinc-100 shadow-2xl">
              <div className="flex items-center justify-between">
                <h3 className="font-mono text-sm font-bold text-emerald-400">
                  Install GSIC-21 on iPhone / iPad
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close install instructions"
                  className="rounded p-1 text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <p className="mt-3 text-xs leading-relaxed text-zinc-300">
                1. Tap the <strong className="text-white">Share</strong> button in
                Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap{" "}
                <strong className="text-white">Add to Home Screen</strong>.
                <br />
                3. Launch GSIC-21 standalone to pair your phone as a Cloud-OS
                screen or MANAS-X AI coprocessor.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="mt-4 w-full rounded-lg border border-zinc-700 bg-zinc-900 py-2 font-mono text-xs font-semibold text-zinc-200 hover:bg-zinc-800"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
}
