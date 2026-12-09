"use client";

/**
 * GSIC-21 · ISA Reference — auto-generated from the AISC-1 specification
 * (isa-spec.ts is the single source of truth: assembler, simulator and
 * this documentation all derive from the same table.)
 */

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  ISA_CATEGORIES,
  ISA_VERSION,
  INSTRUCTIONS,
  INSTRUCTION_COUNT,
  PRAGATI_G1_EXTENSIONS,
  REG_CONVENTIONS,
  SPECIAL_REGISTERS,
  MACHINE,
} from "@/lib/gsic/isa-spec";

export function IsaReference() {
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return INSTRUCTIONS;
    return INSTRUCTIONS.filter(
      (i) =>
        i.mnemonic.toLowerCase().includes(q) ||
        i.summary.toLowerCase().includes(q) ||
        i.category.toLowerCase().includes(q)
    );
  }, [query]);

  return (
    <section id="isa" aria-label="AISC-1 instruction set reference" className="space-y-6">
      <div>
        <h2 className="font-mono text-2xl font-bold tracking-tight text-emerald-400">
          {ISA_VERSION}
        </h2>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-zinc-400">
          CISC gave the world complex instructions. RISC gave it discipline.{" "}
          <strong className="text-zinc-200">AISC — Adaptive Instruction Set Computing —</strong>{" "}
          gives it evolution: a compact, deterministic, frozen base of{" "}
          {INSTRUCTION_COUNT} instructions plus the{" "}
          <code className="rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[12px] text-amber-300">XINS</code>{" "}
          extension opcode, through which every GSIC chip grows its own instructions.
          The ISA never forks; the chips never stop evolving.
        </p>
      </div>

      {/* machine model */}
      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="font-mono text-sm">MACHINE MODEL</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5 font-mono text-[12px] text-zinc-400">
            <p>32-bit words, von Neumann</p>
            <p>16 × GP registers (R0…R15)</p>
            <p>{MACHINE.memWords.toLocaleString()} words = 64 KiB cloud die</p>
            <p>32 input pins + 32 output pins</p>
            <p>UART byte streams (FIFO {MACHINE.uartFifoDepth})</p>
            <p>Deterministic CYCLE + EREG (energy)</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="font-mono text-sm">SPECIAL REGISTERS</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1.5">
            {SPECIAL_REGISTERS.map((r) => (
              <p key={r.name} className="font-mono text-[12px] text-zinc-400">
                <span className="font-semibold text-emerald-300">{r.name}</span> — {r.description}
              </p>
            ))}
          </CardContent>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="font-mono text-sm">PRAGATI-G1 EXTENSIONS</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2">
            {PRAGATI_G1_EXTENSIONS.map((e) => (
              <div key={e.xcode} className="rounded-md border border-border bg-zinc-900/60 p-2">
                <p className="font-mono text-[12px]">
                  <span className="text-amber-300">X{e.xcode} {e.name}</span>{" "}
                  <span className="text-zinc-600">· {e.cycles} cyc · {e.nanoJoules} nJ</span>
                </p>
                <p className="mt-0.5 font-mono text-[11px] leading-snug text-zinc-500">{e.summary}</p>
              </div>
            ))}
            <p className="font-mono text-[10px] leading-snug text-zinc-500">
              ✦ Shipped in Iteration 2: every chip defines its own extension pack in{" "}
              <span className="text-amber-400">GSL</span> and the assembler accepts names —{" "}
              <code className="text-amber-300">XINS MULH, R1, R2, R3</code>. See the{" "}
              Foundry&apos;s EXTENSIONS tab. That is AISC.
            </p>
          </CardContent>
        </Card>
      </div>

      {/* instruction table */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <CardTitle className="font-mono text-sm">
              INSTRUCTION SET · {filtered.length}/{INSTRUCTION_COUNT}
            </CardTitle>
            <div className="relative">
              <Search
                className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                aria-hidden
              />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="search mnemonic, category, semantics…"
                aria-label="Search instructions"
                className="w-full pl-8 font-mono text-xs sm:w-72"
              />
            </div>
          </div>
        </CardHeader>
        <CardContent>
          <div className="rounded-md border">
            <Table>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead className="w-24 font-mono text-[11px]">MNEMONIC</TableHead>
                  <TableHead className="w-20 font-mono text-[11px]">OP</TableHead>
                  <TableHead className="w-24 font-mono text-[11px]">FMT</TableHead>
                  <TableHead className="w-16 font-mono text-[11px]">CYC</TableHead>
                  <TableHead className="w-16 font-mono text-[11px]">nJ</TableHead>
                  <TableHead className="font-mono text-[11px]">SEMANTICS</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ISA_CATEGORIES.flatMap((cat) =>
                  filtered
                    .filter((i) => i.category === cat)
                    .map((i) => (
                      <TableRow key={i.mnemonic} className="group">
                        <TableCell className="font-mono text-[12px] font-bold text-emerald-300">
                          {i.mnemonic}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-zinc-600">
                          0x{i.opcode.toString(16).padStart(2, "0")}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className="px-1.5 font-mono text-[10px] text-zinc-400"
                          >
                            {i.format}
                          </Badge>
                        </TableCell>
                        <TableCell className="font-mono text-[11px] tabular-nums text-zinc-400">
                          {i.cycles}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] tabular-nums text-amber-400/80">
                          {i.nanoJoules}
                        </TableCell>
                        <TableCell className="font-mono text-[11px] text-zinc-400">
                          {i.summary}
                        </TableCell>
                      </TableRow>
                    ))
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>

      {/* register conventions */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="font-mono text-sm">REGISTER CONVENTIONS</CardTitle>
        </CardHeader>
        <CardContent className="space-y-1">
          {Object.entries(REG_CONVENTIONS).map(([r, d]) => (
            <p key={r} className="font-mono text-[12px] text-zinc-400">
              <span className="font-semibold text-emerald-300">R{r}</span> — {d}
            </p>
          ))}
        </CardContent>
      </Card>
    </section>
  );
}
