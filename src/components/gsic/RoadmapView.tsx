"use client";

/**
 * GSIC-21 · The 21-Iteration Master Roadmap
 * From GENESIS (this release) to OMKAR — the ultimate version.
 */

import { CheckCircle2, Circle, CircleDot, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LANGUAGE_FAMILY, PHASES, ROADMAP, type IterationStatus } from "@/lib/gsic/roadmap";
import { cn } from "@/lib/utils";

const STATUS_META: Record<IterationStatus, { label: string; className: string }> = {
  done: { label: "SHIPPED", className: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" },
  next: { label: "NEXT", className: "border-amber-500/50 bg-amber-500/10 text-amber-300" },
  active: { label: "ACTIVE", className: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300" },
  planned: { label: "PLANNED", className: "border-zinc-700 bg-zinc-900 text-zinc-500" },
};

function StatusIcon({ status }: { status: IterationStatus }) {
  if (status === "done") return <CheckCircle2 className="h-4 w-4 text-emerald-400" aria-hidden />;
  if (status === "next") return <CircleDot className="h-4 w-4 text-amber-400" aria-hidden />;
  return <Circle className="h-4 w-4 text-zinc-600" aria-hidden />;
}

export function RoadmapView() {
  return (
    <section id="roadmap" aria-label="GSIC-21 roadmap" className="space-y-6">
      <div>
        <h2 className="font-mono text-2xl font-bold tracking-tight text-emerald-400">
          THE 21-ITERATION ROADMAP
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-zinc-400">
          GSIC-21 is built the way silicon should be: in complete, shippable generations.
          Every iteration is a working milestone — never a half-step. We have reached{" "}
          <strong className="text-emerald-300">Iteration 21 of 21 · OMKAR v1.0</strong>, and the
          complete journey to the ultimate release is mapped and proven below.
        </p>
      </div>

      {/* language family */}
      <Card className="border-amber-500/20 bg-gradient-to-br from-amber-500/5 to-transparent">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm text-amber-300">
            <Sparkles className="h-4 w-4" aria-hidden />
            THE 11-LANGUAGE FAMILY
          </CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {LANGUAGE_FAMILY.map((l) => (
              <div
                key={l.name}
                className={cn(
                  "rounded-md border p-2.5",
                  l.shipped
                    ? "border-emerald-500/40 bg-emerald-500/5"
                    : "border-border bg-zinc-900/40"
                )}
              >
                <p className="flex items-baseline justify-between font-mono">
                  <span className={l.shipped ? "text-sm font-bold text-emerald-300" : "text-sm font-semibold text-zinc-200"}>
                    {l.name}
                  </span>
                  <span className="text-[10px] text-zinc-600">
                    {l.shipped ? "shipped · " : ""}iter. {l.iteration}
                  </span>
                </p>
                <p className="mt-1 text-[11px] leading-snug text-zinc-500">{l.purpose}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* iterations grouped by phase */}
      {PHASES.map((phase) => (
        <div key={phase.name} className="space-y-3">
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h3 className="font-mono text-sm font-bold text-zinc-200">{phase.name}</h3>
            <span className="font-mono text-[11px] text-zinc-500">{phase.range}</span>
            <span className="text-[11px] text-zinc-600">— {phase.theme}</span>
          </div>
          <div className="grid gap-3 lg:grid-cols-2">
            {ROADMAP.filter((it) => it.phase === phase.name).map((it) => (
              <Card
                key={it.n}
                className={cn(
                  "transition-colors",
                  it.status === "done" && "border-emerald-500/30",
                  it.status === "next" && "border-amber-500/30"
                )}
              >
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 font-mono text-sm">
                      <StatusIcon status={it.status} />
                      <span className="text-zinc-500">#{String(it.n).padStart(2, "0")}</span>
                      <span className={it.status === "done" ? "text-emerald-300" : "text-zinc-100"}>
                        {it.codename}
                      </span>
                    </CardTitle>
                    <Badge variant="outline" className={cn("font-mono text-[10px]", STATUS_META[it.status].className)}>
                      {STATUS_META[it.status].label}
                    </Badge>
                  </div>
                  <p className="pt-1 text-[13px] font-medium text-zinc-300">{it.title}</p>
                </CardHeader>
                <CardContent>
                  <p className="break-words text-[12px] leading-relaxed text-zinc-500">{it.summary}</p>
                  {it.status === "done" && (
                    <ul className="mt-2.5 space-y-1">
                      {it.delivers.map((d) => (
                        <li key={d} className="flex items-start gap-1.5 font-mono text-[11px] text-emerald-400/80">
                          <span aria-hidden>▸</span>
                          <span className="min-w-0 break-words">{d}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
