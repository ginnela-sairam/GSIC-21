"use client";

/**
 * ============================================================================
 *  GSIC-21 · SYNTH PANEL — Iteration 13 "SYNTH"
 * ============================================================================
 *  The silicon emitter, in the Foundry. Whatever chip you are editing in GSL
 *  becomes REAL RTL: one synthesizable Verilog-2001 module (gsic_core_<NAME>),
 *  bit-exact against the TypeScript golden model — and the twin-proof kit
 *  that PROVES it:
 *
 *    · the formal half   — an assert top for yosys write_smt2 + z3 BMC
 *    · the dynamic half  — a self-checking iverilog testbench (14 signals)
 *    · the flash half    — an FPGA bring-up kit (top, .pcf, Makefile, yosys)
 *
 *  The proofs run OUTSIDE the browser (yosys + z3 + iverilog); the panel
 *  generates every artifact and the exact commands. Deterministic emission:
 *  same chip in, same bytes out — the artifact IS the chip.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Copy, Cpu, Download, FileCode2, FlaskConical, Play, TriangleAlert, Zap } from "lucide-react";
import { toast } from "sonner";
import {
  buildSynthChipFromGsl,
  goldenOf,
  proofHorizon,
  withProofDie,
  GSL_SOURCE_SYNTH_PROOF_1,
} from "@/lib/gsic/synth";
import { assemble } from "@/lib/gsic/assembler";
import { compileGsl } from "@/lib/gsic/gsl";
import {
  emitCore,
  emitProofTop,
  emitAssertTop,
  emitCosimTestbench,
  emitFpgaTop,
  type ProofProgram,
} from "@/lib/gsic/synth-emit";

/** The reference twin-proof program (the same one the test battery proves). */
const PROOF_PROGRAM_SYNTH_PROOF_1 = `.org 0
    LDI R4, 20
    LDI R5, 100
    XINS MIX, R3, R4, R5
    LDI R7, 20
    XINS MIX, R6, R7, R5
    HALT 42
`;

/** For arbitrary chips: a minimal (but real) proof program — reset, load, halt. */
const PROOF_PROGRAM_TRIVIAL = `.org 0
    HALT 0
`;

const PROOF_DIE = 64;

interface Artifact {
  name: string;
  lang: string;
  body: string;
}

export function SynthPanel({ gslSource, onLoadSample }: { gslSource: string; onLoadSample: (src: string) => void }) {
  const [artifactTab, setArtifactTab] = useState("0");

  const built = useMemo(() => buildSynthChipFromGsl(gslSource), [gslSource]);
  const chip = built.chip ?? null;

  const kit = useMemo(() => {
    if (!chip) return null;
    const core = emitCore(chip);
    // Proof program: the reference MIX program for SYNTH-PROOF-1, minimal HALT otherwise.
    const isRef = chip.name === "SYNTH-PROOF-1";
    const compiled = compileGsl(gslSource);
    if (!compiled.chip) return null;
    const die = withProofDie(compiled.chip, PROOF_DIE);
    const progSrc = isRef ? PROOF_PROGRAM_SYNTH_PROOF_1 : PROOF_PROGRAM_TRIVIAL;
    const asm = assemble(progSrc, die.extNames);
    if (!asm.ok) return null;
    const { trace } = goldenOf(die, asm.image, { pinsIn: isRef ? 0xc3 : 0 });
    const prog: ProofProgram = {
      name: isRef ? "PROOF_MIX" : "PROOF_HALT",
      image: asm.image,
      golden: trace,
      pinsIn: isRef ? 0xc3 : 0,
      horizon: proofHorizon(trace),
    };
    const proof = emitProofTop(chip, prog, PROOF_DIE);
    const asrt = emitAssertTop(chip, prog, PROOF_DIE);
    const tb = emitCosimTestbench(chip, prog, PROOF_DIE);
    const fpga = emitFpgaTop(chip);
    const artifacts: Artifact[] = [
      { name: `gsic_core_${chip.ident}.v`, lang: "Verilog-2001 · synthesizable", body: core.verilog },
      { name: `gsic_proof_${chip.ident}_${prog.name}.v`, lang: "Verilog · SAT/SMT harness", body: proof.verilog },
      { name: `gsic_assert_${chip.ident}_${prog.name}.v`, lang: "Verilog-formal · z3 BMC asserts", body: asrt },
      { name: `tb_cosim_${chip.ident}_${prog.name}.v`, lang: "Verilog · self-checking testbench", body: tb },
      { name: `${prog.name}_${chip.ident}.hex`, lang: "hex image (whole die, load() state)", body: proof.hex },
      { name: `${chip.ident}_fpga_top.v`, lang: "Verilog · iCE40/ECP5 bring-up top", body: fpga.top },
      { name: `${chip.ident}.pcf`, lang: "iCE40 pin constraints", body: fpga.pcf },
      { name: "Makefile", lang: "yosys → nextpnr → icepack → flash", body: fpga.makefile },
      { name: "validate.yosys", lang: "yosys validation script", body: fpga.yosysScript },
    ];
    return { core, prog, trace, artifacts, isRef };
  }, [chip, gslSource]);

  const copy = (body: string) => {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(body).then(
        () => toast.success("Copied to clipboard"),
        () => toast.error("Clipboard unavailable in this context")
      );
    } else {
      toast.error("Clipboard API unavailable");
    }
  };
  const download = (name: string, body: string) => {
    const url = URL.createObjectURL(new Blob([body], { type: "text/plain" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(`Saved ${name}`);
  };

  const g = kit?.trace;

  return (
    <div className="space-y-3">
      {/* ---------- header ---------- */}
      <div className="flex flex-wrap items-center gap-2">
        <Cpu className="h-4 w-4 text-orange-300" />
        <span className="font-mono text-xs text-zinc-400">GSY-1 · GSL → silicon</span>
        {chip ? (
          <Badge variant="outline" className="border-emerald-500/40 bg-emerald-500/10 font-mono text-[10px] text-emerald-300">
            {chip.ident}
          </Badge>
        ) : (
          <Badge variant="outline" className="border-rose-500/40 bg-rose-500/10 font-mono text-[10px] text-rose-300">
            NOT LOWERABLE
          </Badge>
        )}
        <Button
          variant="outline"
          size="sm"
          className="ml-auto h-7 gap-1 border-border bg-zinc-900 font-mono text-[11px]"
          onClick={() => {
            onLoadSample(GSL_SOURCE_SYNTH_PROOF_1);
            setArtifactTab("0");
            toast.success("Loaded SYNTH-PROOF-1 reference chip into GSL emitter");
          }}
        >
          <Play className="h-3 w-3" /> load SYNTH-PROOF-1
        </Button>
      </div>

      {!chip || !kit ? (
        <div className="rounded-md border border-rose-500/30 bg-rose-500/5 p-3">
          <div className="flex items-center gap-2 font-mono text-[11px] text-rose-300">
            <TriangleAlert className="h-3.5 w-3.5" /> GSY refuses to lower this chip — honest diagnostics:
          </div>
          <ul className="mt-2 space-y-1">
            {built.diagnostics.map((d, i) => (
              <li key={i} className="font-mono text-[11px] text-zinc-400">
                <span className="text-rose-300">{d.code}</span> {d.subject ? `[${d.subject}] ` : ""}{d.message}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <>
          {/* ---------- stats ---------- */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[
              { k: "module", v: kit.core.report.module },
              { k: "lines / bytes", v: `${kit.core.report.lines} / ${kit.core.report.bytes}` },
              { k: "die", v: `${kit.core.report.memWords} words` },
              { k: "pins", v: `${kit.core.report.pinsInCount} in / ${kit.core.report.pinsOutCount} out` },
              { k: "xins", v: `${kit.core.report.extensions.length} (${kit.core.report.extensions.filter((e) => e.path === "curated").length} curated, ${kit.core.report.extensions.filter((e) => e.path === "auto").length} auto-lowered)` },
              { k: "chip regs", v: kit.core.report.regs.length === 0 ? "none" : kit.core.report.regs.map((r) => `${r.name}:${r.width}b`).join(" ") },
              { k: "proof horizon", v: `${kit.prog.horizon} edges` },
              { k: "golden tx", v: g ? `${g.txCount}B · 0x${g.txHash.toString(16)}` : "-" },
            ].map((s) => (
              <div key={s.k} className="rounded-md border border-border bg-zinc-950 p-2">
                <div className="font-mono text-[9px] uppercase tracking-wider text-zinc-500">{s.k}</div>
                <div className="truncate font-mono text-[11px] text-zinc-200" title={s.v}>{s.v}</div>
              </div>
            ))}
          </div>

          {/* ---------- extensions ---------- */}
          <div className="flex flex-wrap gap-1.5">
            {kit.core.report.extensions.map((e) => (
              <Badge key={e.slot} variant="outline" className={`font-mono text-[10px] ${e.path === "curated" ? "border-violet-500/40 bg-violet-500/10 text-violet-300" : "border-orange-500/40 bg-orange-500/10 text-orange-300"}`}>
                {e.name} · {e.path} · {e.cycles}c/{e.energy}nJ
              </Badge>
            ))}
          </div>

          {/* ---------- artifacts ---------- */}
          <Tabs value={artifactTab} onValueChange={setArtifactTab}>
            <TabsList className="h-8 flex-wrap">
              {kit.artifacts.map((a, i) => (
                <TabsTrigger key={a.name} value={String(i)} className="font-mono text-[10px]">
                  {a.name.length > 26 ? a.name.slice(0, 24) + "…" : a.name}
                </TabsTrigger>
              ))}
            </TabsList>
            {kit.artifacts.map((a, i) => (
              <TabsContent key={a.name} value={String(i)}>
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <FileCode2 className="h-3.5 w-3.5 text-zinc-500" />
                    <span className="font-mono text-[11px] text-zinc-300">{a.name}</span>
                    <span className="font-mono text-[10px] text-zinc-600">{a.lang}</span>
                    <span className="ml-auto flex gap-1">
                      <Button variant="outline" size="sm" className="h-6 gap-1 px-2 font-mono text-[10px]" onClick={() => copy(a.body)}>
                        <Copy className="h-3 w-3" /> copy
                      </Button>
                      <Button variant="outline" size="sm" className="h-6 gap-1 px-2 font-mono text-[10px]" onClick={() => download(a.name, a.body)}>
                        <Download className="h-3 w-3" /> save
                      </Button>
                    </span>
                  </div>
                  <pre className="max-h-64 overflow-auto rounded-md border border-border bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-300">
                    {a.body.length > 120_000 ? a.body.slice(0, 120_000) + "\n… (truncated in the viewer — the file downloads complete)" : a.body}
                  </pre>
                </div>
              </TabsContent>
            ))}
          </Tabs>

          {/* ---------- how to run the twin-proof ---------- */}
          <div className="rounded-md border border-sky-500/30 bg-sky-500/5 p-3">
            <div className="flex items-center gap-2 font-mono text-[11px] text-sky-300">
              <FlaskConical className="h-3.5 w-3.5" /> run the twin-proof anywhere (yosys + z3 + iverilog)
            </div>
            <pre className="mt-2 overflow-x-auto rounded-md bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-300">{`# 1 · synthesizability (pure netlist check)
${`yosys -p "read_verilog gsic_core_${chip.ident}.v; hierarchy -top gsic_core_${chip.ident}; proc; opt; check -assert; memory_collect; stat"`}

# 2 · the formal half — SMT bounded model checking against the golden trace
${`yosys -qp "read_verilog -formal gsic_core_${chip.ident}.v gsic_proof_${chip.ident}_${kit.prog.name}.v gsic_assert_${chip.ident}_${kit.prog.name}.v; prep -top gsic_assert_${chip.ident}_${kit.prog.name}; flatten; memory_map; async2sync; write_smt2 design.smt2"`}
${`yosys-smtbmc -s z3 -t ${kit.prog.horizon} design.smt2   # → Status: PASSED`}

# 3 · the dynamic half — bit-exact co-simulation (14 observation signals)
${`iverilog -g2005 -o tb.vvp gsic_core_${chip.ident}.v gsic_proof_${chip.ident}_${kit.prog.name}.v tb_cosim_${chip.ident}_${kit.prog.name}.v`}
${`vvp tb.vvp   # → COSIM-ALL-PASS 14/14`}`}</pre>
            {!kit.isRef && (
              <div className="mt-2 font-mono text-[10px] text-zinc-500">
                note: this chip&apos;s proof program is the minimal HALT (reset → load → halt); load SYNTH-PROOF-1 for the
                full MIX reference proof (memory round-trip, chip regs, pins, tx).
              </div>
            )}
          </div>

          {/* ---------- golden trace ---------- */}
          {g && (
            <div className="rounded-md border border-border bg-zinc-950 p-2">
              <div className="flex items-center gap-2 font-mono text-[11px] text-zinc-400">
                <Zap className="h-3.5 w-3.5 text-yellow-400" /> golden trace (the TypeScript reference the silicon must equal)
              </div>
              <pre className="mt-1 overflow-x-auto font-mono text-[10px] leading-relaxed text-zinc-300">{`halted=${g.halted} exit=${g.exitCode} pc=${g.pc} cycle=${g.cycle} retired=${g.retired} ereg=${g.eregDeci / 10}nJ
flags={z:${g.flags.z ? 1 : 0} n:${g.flags.n ? 1 : 0} c:${g.flags.c ? 1 : 0} v:${g.flags.v ? 1 : 0}} pins_out=0x${g.pinsOut.toString(16)} tx=[${g.txBytes.join(",")}] hash=0x${g.txHash.toString(16)}
R=[${g.regs.map((r) => r >>> 0).join(", ")}]`}</pre>
            </div>
          )}
        </>
      )}
    </div>
  );
}
