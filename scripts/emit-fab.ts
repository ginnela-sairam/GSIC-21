/**
 * ============================================================================
 *  GSIC-21 · emit-fab — the RTL → GDSII artifact emitter (CLI, Iteration 14)
 * ============================================================================
 *  Submit GSL, receive GDSII:
 *
 *    1. GSY-1 emits the synthesizable core (Iteration 13)
 *    2. yosys maps it to gates + SRAM macros (memory_share + abc)
 *    3. the GSIC fab engine places rows, routes 2 metals (short-free by
 *       construction), and writes GDSII in pure TypeScript
 *    4. KLayout (if present) validates the geometry as an independent oracle
 *
 *  Run: bun scripts/emit-fab.ts [--chip SYNTH-PROOF-1|ARYABHATA-G1|GAGAN-C1|<file.gsl>]
 *                             [--die WORDS] [--out DIR] [--keep]
 *  Default: SYNTH-PROOF-1 on a 64-word die, into download/gsic-fab/<CHIP>/.
 *  Needs yosys on PATH (micromamba create -c conda-forge yosys); klayout optional.
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync, readFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { compileGsl } from "../src/lib/gsic/gsl";
import { buildSynthChipFromGsl, withProofDie } from "../src/lib/gsic/synth";
import { emitCore } from "../src/lib/gsic/synth-emit";
import { fabNetlist, drcLite, cellDrc, renderSvg, type YosysJson } from "../src/lib/gsic/fab";
import { writeGds, parseGds, gdsStats } from "../src/lib/gsic/gds";
import { GSL_SOURCE_SYNTH_PROOF_1 } from "../src/lib/gsic/synth";
import { GSL_SOURCE_ARYABHATA, GSL_SOURCE_GAGAN } from "../src/lib/gsic/chips";

const args = process.argv.slice(2);
const argOf = (f: string): string | undefined => (args.indexOf(f) >= 0 ? args[args.indexOf(f) + 1] : undefined);

const CHIP_SOURCES: Record<string, string> = {
  "SYNTH-PROOF-1": GSL_SOURCE_SYNTH_PROOF_1,
  "ARYABHATA-G1": GSL_SOURCE_ARYABHATA,
  "GAGAN-C1": GSL_SOURCE_GAGAN,
};

const chipArg = argOf("--chip") ?? "SYNTH-PROOF-1";
const die = Number(argOf("--die") ?? 64);
const outArg = argOf("--out") ?? join("download", "gsic-fab", chipArg.replace(/[^A-Za-z0-9_-]/g, "_"));
const keep = args.includes("--keep");

const source = CHIP_SOURCES[chipArg] ?? (/\.gsl$/.test(chipArg) ? readFileSync(resolve(chipArg), "utf8") : null);
if (!source) { console.error(`emit-fab: unknown chip '${chipArg}'`); process.exit(1); }
if (!/^(16|32|64|128|256|512|1024|2048|4096|8192|16384)$/.test(String(die))) { console.error(`emit-fab: --die must be a power of two 16..16384`); process.exit(1); }

// 1 · GSY-1: the core
const built = buildSynthChipFromGsl(source);
if (!built.chip) {
  console.error(`emit-fab: GSY refuses to lower '${chipArg}':`, built.diagnostics.map((d) => d.code).join(", "));
  process.exit(1);
}
const core = emitCore(built.chip, { memWords: die, provenance: [`FAB die: ${die} words (production variant, debug ports pruned by the wrapper)`] });

// 2 · yosys: gates + SRAM macros
const yosys = spawnSync("yosys", ["-V"], { encoding: "utf8" });
if (yosys.status !== 0) {
  console.error("emit-fab: yosys is not on PATH (micromamba create -p ~/mamba-env -c conda-forge yosys)");
  process.exit(1);
}
const wrapper = `// GSIC fab die: the production core — debug observation ports are
// verification features, not silicon; leaving them unconnected lets synthesis
// prune them (exactly what real tapeouts do).
module fab_top (
    input  wire        clk,
    input  wire        rst,
    input  wire [31:0] pins_in,
    output wire [31:0] pins_out,
    output wire        halted, faulted,
    output wire [7:0]  fault_code,
    output wire [15:0] exit_code
);
    wire rx_ready, tx_valid; wire [7:0] tx_data;
    gsic_core_${built.chip.ident} #(.MEM_WORDS(${die}), .PCW(${Math.ceil(Math.log2(die))}), .PROG_FILE(" ")) core (
        .clk(clk), .rst(rst), .pins_in(pins_in), .pins_out(pins_out),
        .rx_valid(1'b0), .rx_data(8'd0), .rx_ready(rx_ready),
        .tx_valid(tx_valid), .tx_data(tx_data),
        .halted(halted), .brk(), .faulted(faulted),
        .fault_code(fault_code), .exit_code(exit_code),
        .dbg_regs(), .dbg_pc(), .dbg_flags(), .dbg_cycle(), .dbg_retired(), .dbg_ereg_deci()
    );
endmodule
`;
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, `gsic_core_${built.chip.ident}.v`), core.verilog);
writeFileSync(join(outDir, "fab_top.v"), wrapper);

const pcw = Math.ceil(Math.log2(die));
const yosysScript = `read_verilog ${join(outDir, `gsic_core_${built.chip.ident}.v`)} ${join(outDir, "fab_top.v")}; hierarchy -top fab_top; flatten; proc; opt; memory_collect; memory_share; opt_mem; opt; techmap; opt; dfflegalize -cell $_DFF_P_ 01; abc -g AND,OR,XOR,NAND,NOR,MUX; opt_clean; write_json ${join(outDir, "netlist.json")}`;
const yrun = spawnSync("yosys", ["-q", "-p", yosysScript], { encoding: "utf8", timeout: 480000 });
if (yrun.status !== 0) {
  console.error("emit-fab: yosys failed:", (yrun.stderr || yrun.stdout).split("\n").slice(-4).join("\n"));
  process.exit(1);
}
const netlist: YosysJson = JSON.parse(readFileSync(join(outDir, "netlist.json"), "utf8"));

// 3 · the fab engine
const res = fabNetlist(netlist, { topName: `GSIC_FAB_${built.chip.ident}` });
if (res.diagnostics.length > 0) {
  console.error("emit-fab: fab engine refused:", JSON.stringify(res.diagnostics));
  process.exit(1);
}
const drcTop = drcLite(res.netRects);
const drcCells = cellDrc(res.layout.cells.filter((c) => c.name.includes("GSIC_SRAM")).map((c) => ({ name: c.name, rects: c.rects })));
const gds = writeGds(res.layout);
writeFileSync(join(outDir, `${res.layout.cells[res.layout.cells.length - 1].name}.gds`), gds);
writeFileSync(join(outDir, "die.svg"), renderSvg(res));
writeFileSync(join(outDir, "fab-report.json"), JSON.stringify({ chip: built.chip.name, die, stats: { ...res.stats, gdsBytes: gds.length }, drc: { top: drcTop.length, cellsAndMacros: drcCells.length } }, null, 2));
if (!keep) {
  try { rmSync(join(outDir, "netlist.json")); } catch { /* keep on failure */ }
}

console.log(`GSIC-21 · FAB — ${built.chip.name} on a ${die}-word die`);
console.log(`  gates     : ${res.stats.gates} (+${res.stats.dffs} DFFs, ${res.stats.tieCells} ties)`);
console.log(`  macros    : ${res.stats.macros.map((m) => `${m.name} ${m.size}x${m.width}b rd${m.rd}/wr${m.wr} (${m.pins} pins)`).join("; ") || "none"}`);
console.log(`  nets      : ${res.stats.nets} routed · ${res.stats.channelTracks} tracks · ${res.stats.columns} columns · ${res.stats.vias} vias`);
console.log(`  die       : ${(res.stats.dieW / 1000).toFixed(0)} x ${(res.stats.dieH / 1000).toFixed(0)} µm · utilization ${(res.stats.utilization * 100).toFixed(1)}% · ${res.stats.rows} rows`);
console.log(`  geometry  : ${res.stats.rects} rects · GDS ${gds.length} bytes (deterministic)`);
console.log(`  DRC-lite  : top=${drcTop.length} cells/macros=${drcCells.length} violations`);
const round = gdsStats(parseGds(gds));
console.log(`  round-trip: ${round.cells} cells, ${round.srefs} placements, ${round.boundaries} boundaries, layers [${round.layers.join(",")}]`);
console.log(`  wrote     : ${outDir}/`);

// 4 · KLayout as the independent oracle (optional)
const kl = spawnSync("klayout", ["-v"], { encoding: "utf8" });
if (kl.status === 0) {
  const script = join(outDir, "_klayout_check.py");
  const gdsPath = join(outDir, `${res.layout.cells[res.layout.cells.length - 1].name}.gds`);
  writeFileSync(script, `import pya
ly = pya.Layout()
ly.read(${JSON.stringify(gdsPath)})
top = None
for c in ly.each_cell():
    if c.name.startswith("GSIC_FAB"): top = c
top.flatten(-1, True)
def check(layer, name, wmin, smin):
    r = pya.Region(top.shapes(ly.layer(layer, 0)))
    r.merge()
    wv = r.width_check(wmin); sv = r.space_check(smin)
    print(f"KLCHECK {name} {r.size()} {wv.size()} {sv.size()}")
check(1, "nwell", 200, 200)
check(2, "od", 100, 100)
check(3, "poly", 100, 100)
check(5, "met1", 80, 100)
check(6, "via1", 80, 80)
check(7, "met2", 80, 100)
`);
  const krun = spawnSync("klayout", ["-b", "-r", script], { encoding: "utf8", timeout: 480000 });
  const lines = (krun.stdout || "").split("\n").filter((l) => l.startsWith("KLCHECK"));
  let bad = 0;
  for (const l of lines) {
    const [, name, shapes, wv, sv] = l.split(/\s+/);
    const ok = wv === "0" && sv === "0";
    if (!ok) bad++;
    console.log(`  KLayout   : ${name} shapes=${shapes} width=${wv} space=${sv} ${ok ? "CLEAN" : "VIOLATIONS"}`);
  }
  if (krun.status !== 0 || lines.length === 0) console.log("  KLayout   : check failed to run:", (krun.stderr || "").slice(0, 120));
  else console.log(bad === 0 ? "  KLayout   : ALL LAYERS CLEAN — the independent oracle confirms the die" : `  KLayout   : ${bad} layers with violations`);
} else {
  console.log("  KLayout   : not on PATH — skipped (micromamba install klayout to unlock the oracle)");
}
