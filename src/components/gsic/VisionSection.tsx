"use client";

/**
 * GSIC-21 · Vision & Contributors
 * The manifesto: why silicon should live in the cloud, free for all humanity.
 */

import { ArrowRight, Cpu, Github, Globe, Heart, Scale, Cloud, Radio } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { CONTRIBUTORS } from "@/lib/gsic/roadmap";

const PILLARS = [
  {
    icon: Cloud,
    title: "The chip is a cloud artifact",
    body: "Integrated circuits no longer need to be etched in fab to exist. A GSIC chip is code — versioned on GitHub, executed as a deterministic virtual die in any browser or server, forkable like software, immortal like an idea.",
  },
  {
    icon: Radio,
    title: "Physical world in, physical world out",
    body: "64 virtual pins and byte streams are architectural first-classs — not afterthoughts. Real sensors feed cloud silicon through bridges; cloud silicon answers to real actuators. The digital twin closes the loop.",
  },
  {
    icon: Scale,
    title: "Accountability by design",
    body: "CYCLE and EREG are architectural registers: every program always knows exactly how many cycles and how much energy it consumed. Determinism makes silicon honest — the foundation for green computing and formal verification.",
  },
  {
    icon: Globe,
    title: "Free forever, for every human",
    body: "The entire platform runs client-side and is licensed Apache-2.0. A student with a $30 phone and a factory with a datacenter run the same ISA at the same price: zero. Open source is not our model; it is our mission.",
  },
];

export function VisionSection() {
  return (
    <section id="vision" aria-label="GSIC-21 vision and contributors" className="space-y-6">
      <div>
        <h2 className="font-mono text-2xl font-bold tracking-tight text-emerald-400">
          THE VISION
        </h2>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-zinc-400">
          Every chip humanity has ever built lived soldered to a board — expensive to make,
          slow to change, locked behind fabs and licenses. <strong className="text-zinc-200">GSIC-21</strong>{" "}
          (the <strong className="text-zinc-200">Global System of Integrated Circuits</strong>, born for the 21st century)
          asks a simpler question: <em className="text-emerald-300">what if the chip itself lived in the cloud?</em>
          Described in open languages, fabricated by open tools, executed anywhere, connected to the real world
          through open protocols — and owned by no one, which means owned by everyone.
        </p>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {PILLARS.map((p) => (
          <Card key={p.title} className="border-border/70">
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-2 font-mono text-sm">
                <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10">
                  <p.icon className="h-4 w-4 text-emerald-400" aria-hidden />
                </span>
                {p.title}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-[13px] leading-relaxed text-zinc-400">{p.body}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* how it works */}
      <Card className="border-emerald-500/20 bg-gradient-to-br from-emerald-500/5 to-transparent">
        <CardHeader className="pb-3">
          <CardTitle className="font-mono text-sm text-emerald-300">
            HOW A GSIC CHIP LIVES
          </CardTitle>
        </CardHeader>
        <CardContent>
          <ol className="grid gap-3 md:grid-cols-4">
            {[
              { step: "1 · DESCRIBE", text: "Define the chip in GSL — its cores, pins, memory and custom instructions." },
              { step: "2 · FABRICATE", text: "The Virtual Fab compiles it into a signed cloud-GDS artifact (and later, real GDSII via open EDA)." },
              { step: "3 · RUN", text: "Execute the die deterministically in any browser or server — the Foundry, or GSP-1 endpoints." },
              { step: "4 · CONNECT", text: "Bridge virtual pins to real GPIO. Sensors in, decisions out. The loop is closed." },
            ].map((s) => (
              <li key={s.step} className="rounded-md border border-border bg-zinc-900/50 p-3">
                <p className="font-mono text-[11px] font-bold tracking-wider text-emerald-400">{s.step}</p>
                <p className="mt-1.5 text-[12px] leading-snug text-zinc-400">{s.text}</p>
              </li>
            ))}
          </ol>
        </CardContent>
      </Card>

      {/* standing on shoulders */}
      <div className="rounded-lg border border-border/70 bg-zinc-900/30 p-4">
        <p className="font-mono text-[11px] font-bold uppercase tracking-widest text-zinc-500">
          Standing on the shoulders of giants
        </p>
        <p className="mt-2 text-[12px] leading-relaxed text-zinc-500">
          GSIC-21 is built in the spirit of the open-hardware pioneers: the{" "}
          <span className="text-zinc-300">RISC-V</span> ISA (proof that open standards win),{" "}
          <span className="text-zinc-300">Yosys · OpenROAD · OpenLane</span> (proof that open EDA
          can reach RTL→GDSII), and the generations of simulators that taught the world how silicon
          thinks. GSIC-21 adds what none of them is: a cloud-native, community-extensible,
          physically-bridged <em>virtual</em> integrated circuit — free to run for every human,
          from a phone in a village classroom to an industrial cluster.
        </p>
      </div>

      {/* contributors */}
      <Card className="border-amber-500/25">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 font-mono text-sm text-amber-300">
            <Heart className="h-4 w-4" aria-hidden />
            CONTRIBUTORS — THE TWO WHO STARTED THIS
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-3 md:grid-cols-2">
            {CONTRIBUTORS.map((c) => (
              <div key={c.name} className="rounded-lg border border-border bg-zinc-900/50 p-4">
                <p className="font-mono text-sm font-bold text-zinc-100">{c.name}</p>
                <p className="mt-0.5 text-[11px] text-emerald-400">{c.role}</p>
                <p className="mt-2 text-[12px] leading-relaxed text-zinc-500">{c.note}</p>
              </div>
            ))}
          </div>
          <Separator />
          <p className="text-[12px] leading-relaxed text-zinc-500">
            Every future contributor — engineer, student, teacher, dreamer — is welcome with the
            same respect. <span className="text-zinc-300">Apache-2.0 licensed, forever free.</span>{" "}
            When GSIC-21 is published, the world will know who lit the first lamp.
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline" className="gap-1.5 border-border font-mono text-[11px] text-zinc-400">
              <Github className="h-3 w-3" aria-hidden /> GitHub-native
            </Badge>
            <Badge variant="outline" className="gap-1.5 border-border font-mono text-[11px] text-zinc-400">
              <Scale className="h-3 w-3" aria-hidden /> Apache-2.0
            </Badge>
            <Badge variant="outline" className="gap-1.5 border-border font-mono text-[11px] text-zinc-400">
              <Cpu className="h-3 w-3" aria-hidden /> AISC-1 PRAGATI
            </Badge>
            <Badge variant="outline" className="gap-1.5 border-emerald-500/40 font-mono text-[11px] text-emerald-300">
              <ArrowRight className="h-3 w-3" aria-hidden /> Iteration 21 of 21 · OMKAR v1.0
            </Badge>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
