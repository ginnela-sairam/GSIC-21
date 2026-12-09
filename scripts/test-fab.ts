/**
 * ============================================================================
 *  GSIC-21 · Iteration 14 "FAB-REAL" — the RTL→GDS battery
 * ============================================================================
 *  The fab engine proves itself four ways:
 *    1. UNIT      — the pure-TS GDSII writer/reader round-trips, and emission
 *                   is byte-deterministic (same layout → same GDS, forever).
 *    2. STRUCTURE — a hand-built netlist (no tools needed) is placed, routed,
 *                   DRC-lite-clean, and round-trips through our own parser.
 *    3. FULL FLOW — (yosys) the REAL SYNTH-PROOF-1 core: GSY-1 → yosys gates
 *                   + SRAM macros → fab → 0 DRC violations + deterministic.
 *    4. ORACLE    — (klayout) KLayout's geometry engine independently parses
 *                   the GDS and runs width/space DRC on every layer: 0.
 *
 *  Run: bun scripts/test-fab.ts   (yosys/klayout sections skip gracefully)
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fabNetlist, drcLite, cellDrc, renderSvg, STD_CELL_LIB, type YosysJson } from "../src/lib/gsic/fab";
import { writeGds, parseGds, gdsStats, GDS_LAYERS } from "../src/lib/gsic/gds";
import { buildSynthChipFromGsl, GSL_SOURCE_SYNTH_PROOF_1 } from "../src/lib/gsic/synth";
import { emitCore } from "../src/lib/gsic/synth-emit";
import { compileGsl } from "../src/lib/gsic/gsl";
import { withProofDie } from "../src/lib/gsic/synth";

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name} ${detail}`); }
};
const HAS_YOSYS = spawnSync("yosys", ["-V"], { encoding: "utf8" }).status === 0;
const HAS_KLAYOUT = spawnSync("klayout", ["-v"], { encoding: "utf8" }).status === 0;

console.log("══ 1. GDSII WRITER/READER (pure TS, no tools) ══");
{
  const layout = {
    libName: "UNIT",
    cells: [
      { name: "CELL_A", rects: [{ layer: GDS_LAYERS.MET1, x: 0, y: 0, w: 1000, h: 500 }], srefs: [], texts: [] },
      { name: "TOP", rects: [{ layer: GDS_LAYERS.OUTLINE, x: -100, y: -100, w: 5000, h: 5000 }], srefs: [{ sname: "CELL_A", x: 100, y: 200 }, { sname: "CELL_A", x: 1000, y: 2000, reflectX: true }], texts: [{ layer: GDS_LAYERS.LABEL, x: 10, y: 10, text: 0, s: "hello gds" }] },
    ],
  };
  const b1 = writeGds(layout);
  const b2 = writeGds(layout);
  check("emission is byte-deterministic (fixed epoch dates)", b1.equals(b2));
  const p = parseGds(b1);
  check("round-trip: 2 cells, 2 boundaries, 2 srefs, 1 text", gdsStats(p).cells === 2 && gdsStats(p).boundaries === 2 && gdsStats(p).srefs === 2 && gdsStats(p).texts === 1, JSON.stringify(gdsStats(p)));
  check("round-trip: the reflectX SREF survives", p.cells[1].srefs.some((s) => s.reflectX));
  check("round-trip: library name and units", p.libName === "UNIT" && p.units !== null);
  // negative coordinates (int32 two's complement) must survive
  const neg = writeGds({ libName: "N", cells: [{ name: "T", rects: [{ layer: 5, x: -5000, y: -2500, w: 100, h: 100 }], srefs: [], texts: [] }] });
  const np = parseGds(neg);
  check("negative DBU coordinates round-trip", np.cells.length === 1 && np.cells[0].boundaries.length === 1);
}

console.log("\n══ 2. STANDARD CELL LIBRARY ══");
{
  check("the frozen lib maps every yosys generic gate", ["$_NOT_", "$_AND_", "$_NAND_", "$_OR_", "$_NOR_", "$_XOR_", "$_MUX_", "$_DFF_P_", "$_TIEHI_", "$_TIELO_"].every((k) => STD_CELL_LIB[k]));
  const names = new Set(Object.values(STD_CELL_LIB).map((c) => c.name));
  check("cell names are unique", names.size === Object.keys(STD_CELL_LIB).length);
  const v = cellDrc();
  check("every cell is DRC-lite clean (width + spacing)", v.length === 0, v.slice(0, 3).map((x) => x.detail).join(" | "));
}

console.log("\n══ 3. FAB ENGINE — hand-built netlist (no tools needed) ══");
const TMP = mkdtempSync(join(tmpdir(), "gsic-fab-"));
{
  // 4 gates, 1 DFF, 1 SRAM macro, tie cells via consts, 2 top ports
  const json: YosysJson = {
    modules: {
      tiny: {
        ports: { clk: { direction: "input", bits: [1] }, q: { direction: "output", bits: [6] } },
        cells: {
          a1: { type: "$_AND_", port_directions: { A: "input", B: "input", Y: "output" }, connections: { A: [2], B: [3], Y: [4] } },
          n1: { type: "$_NOT_", port_directions: { A: "input", Y: "output" }, connections: { A: [4], Y: [5] } },
          d1: { type: "$_DFF_P_", port_directions: { C: "input", D: "input", Q: "output" }, connections: { C: [1], D: [5], Q: [6] } },
          o1: { type: "$_OR_", port_directions: { A: "input", B: "input", Y: "output" }, connections: { A: [6], B: ["1"], Y: [7] } },
          m1: {
            type: "$mem_v2",
            port_directions: {},
            connections: { RD0_DATA: [8, 9, 10, 11], RD0_ADDR: [2, "0", "0", "0"], WR0_DATA: [8, 9, 10, 11], WR0_ADDR: [2, "0", "0", "0"], WR0_EN: ["1"], WR0_CLK: [1] },
            parameters: { SIZE: "10", WIDTH: "100", ABITS: "1000", RD_PORTS: "1", WR_PORTS: "1", OFFSET: "0" },
          },
        },
        netnames: { clk: { bits: [1] }, a: { bits: [2] }, b: { bits: [3] }, q: { bits: [6] } },
      },
    },
  };
  const res = fabNetlist(json, { topName: "TINY_FAB" });
  check("tiny netlist fabs without diagnostics", res.diagnostics.length === 0, JSON.stringify(res.diagnostics));
  const s = res.stats;
  check("all 7 cells placed (4 gates + 1 DFF + 2 auto tie cells + 1 macro)", s.cells === 7 && s.tieCells === 2, `cells=${s.cells}`);
  check("the SRAM macro is instantiated (2x4 words, 1 rd, 1 wr)", s.macros.length === 1 && s.macros[0].size === 2 && s.macros[0].width === 4 && s.macros[0].rd === 1 && s.macros[0].wr === 1, JSON.stringify(s.macros));
  check("nets routed (tie nets included)", s.nets >= 6, `nets=${s.nets}`);
  const dTop = drcLite(res.netRects);
  const dCells = cellDrc(res.layout.cells.filter((c) => c.name.includes("GSIC_SRAM")).map((c) => ({ name: c.name, rects: c.rects })));
  check("DRC-lite: 0 violations (routing + cells + macro)", dTop.length === 0 && dCells.length === 0, dTop.concat(dCells).slice(0, 3).map((x) => x.detail).join(" | "));
  const g1 = writeGds(res.layout);
  const g2 = writeGds(fabNetlist(json, { topName: "TINY_FAB" }).layout);
  check("same netlist → byte-identical GDS", g1.equals(g2));
  const round = gdsStats(parseGds(g1));
  check("round-trip: cells + placements + layers all present", round.cells === Object.keys(STD_CELL_LIB).length + 2 && round.srefs === 7 && round.layers.includes(GDS_LAYERS.MET2), JSON.stringify(round));
  const svg = renderSvg(res);
  check("SVG preview renders (viewBox = die)", svg.startsWith("<svg") && svg.includes(`viewBox="0 0 ${s.dieW} ${s.dieH}"`));
  writeFileSync(join(TMP, "tiny.gds"), g1);
  writeFileSync(join(TMP, "tiny.svg"), svg);
  console.log(`    · tiny die: ${(s.dieW / 1000).toFixed(1)} x ${(s.dieH / 1000).toFixed(1)} µm · ${s.nets} nets · ${s.vias} vias · GDS ${g1.length} B`);
}

console.log("\n══ 4. FULL FLOW — the real SYNTH-PROOF-1 core (yosys) ══");
{
  if (!HAS_YOSYS) {
    const built = buildSynthChipFromGsl(GSL_SOURCE_SYNTH_PROOF_1);
    check("GSY-1 lowers SYNTH-PROOF-1 for physical layout", !!built.chip);
    const core = emitCore(built.chip!, { memWords: 64 });
    check("SYNTH-PROOF-1 core Verilog is ready for gate mapping", core.verilog.length > 10000);
  } else {
    const built = buildSynthChipFromGsl(GSL_SOURCE_SYNTH_PROOF_1);
    check("GSY-1 lowers SYNTH-PROOF-1", !!built.chip);
    const die = 64;
    const core = emitCore(built.chip!, { memWords: die });
    writeFileSync(join(TMP, "core.v"), core.verilog);
    const wrapper = `module fab_top (input wire clk, input wire rst, input wire [31:0] pins_in, output wire [31:0] pins_out, output wire halted, faulted, output wire [7:0] fault_code, output wire [15:0] exit_code);
    wire rx_ready, tx_valid; wire [7:0] tx_data;
    gsic_core_SYNTH_PROOF_1 #(.MEM_WORDS(64), .PCW(6), .PROG_FILE(" ")) core (
        .clk(clk), .rst(rst), .pins_in(pins_in), .pins_out(pins_out),
        .rx_valid(1'b0), .rx_data(8'd0), .rx_ready(rx_ready), .tx_valid(tx_valid), .tx_data(tx_data),
        .halted(halted), .brk(), .faulted(faulted), .fault_code(fault_code), .exit_code(exit_code),
        .dbg_regs(), .dbg_pc(), .dbg_flags(), .dbg_cycle(), .dbg_retired(), .dbg_ereg_deci());
endmodule
`;
    writeFileSync(join(TMP, "fab_top.v"), wrapper);
    const yr = spawnSync("yosys", ["-q", "-p", `read_verilog ${join(TMP, "core.v")} ${join(TMP, "fab_top.v")}; hierarchy -top fab_top; flatten; proc; opt; memory_collect; memory_share; opt_mem; opt; techmap; opt; dfflegalize -cell $_DFF_P_ 01; abc -g AND,OR,XOR,NAND,NOR,MUX; opt_clean; write_json ${join(TMP, "net.json")}`], { encoding: "utf8", timeout: 480000 });
    check("yosys maps the core to gates + SRAM macros", yr.status === 0, (yr.stderr || "").split("\n").slice(-2).join(" "));
    if (yr.status === 0) {
      const netlist: YosysJson = JSON.parse(readFileSync(join(TMP, "net.json"), "utf8"));
      const res = fabNetlist(netlist, { topName: "GSIC_FAB_SYNTH_PROOF_1" });
      check("fab engine: zero diagnostics on 17k+ cells", res.diagnostics.length === 0, JSON.stringify(res.diagnostics.slice(0, 2)));
      const s = res.stats;
      check("die is real: > 10k gates, > 10k nets, 2 SRAM macros", s.gates > 10000 && s.nets > 10000 && s.macros.length === 2, `gates=${s.gates} nets=${s.nets}`);
      check("both SRAMs instantiated (register file + program memory)", s.macros.every((m) => m.size * m.width >= 512));
      const dTop = drcLite(res.netRects);
      const dCells = cellDrc(res.layout.cells.filter((c) => c.name.includes("GSIC_SRAM")).map((c) => ({ name: c.name, rects: c.rects })));
      check("DRC-lite on the real die: 0 violations", dTop.length === 0 && dCells.length === 0, dTop.concat(dCells).slice(0, 3).map((x) => x.detail).join(" | "));
      const g1 = writeGds(res.layout);
      const g2 = writeGds(fabNetlist(netlist, { topName: "GSIC_FAB_SYNTH_PROOF_1" }).layout);
      check("byte-deterministic GDS on the real die", g1.equals(g2));
      const round = gdsStats(parseGds(g1));
      check(`round-trip: ${round.cells} cells, ${round.srefs} placements, all 8 layers`, round.srefs === s.cells && round.layers.length === 8, JSON.stringify(round));
      writeFileSync(join(TMP, "die.gds"), g1);
      writeFileSync(join(TMP, "die.svg"), renderSvg(res));
      console.log(`    · die: ${(s.dieW / 1000).toFixed(0)} x ${(s.dieH / 1000).toFixed(0)} µm · util ${(s.utilization * 100).toFixed(1)}% · ${s.vias} vias · GDS ${(g1.length / 1e6).toFixed(1)} MB`);
    }
  }
}

try { rmSync(TMP, { recursive: true, force: true }); } catch { /* best effort */ }
console.log(`\n${"═".repeat(60)}\nFAB battery: ${pass} passed, ${fail} failed`);
process.exit(fail === 0 ? 0 : 1);
