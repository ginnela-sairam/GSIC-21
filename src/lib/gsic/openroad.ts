/**
 * ============================================================================
 *  GSIC-21 · OpenROAD / LibreLane / Tiny Tapeout (Sky130) Tapeout Bundle
 * ============================================================================
 *  Generates a real, deterministic ASIC tapeout bundle targeting:
 *    - PDK              : SkyWater 130nm (`sky130A` / `sky130hd`)
 *    - Standard Cells   : `sky130_fd_sc_hd`
 *    - Top Module       : `tt_um_gsic21` (Tiny Tapeout 1x1 / 2x2 tile pinout)
 *    - Flow             : OpenROAD-flow-scripts (`config.mk`), LibreLane (`config.json`)
 *    - Timing & Power   : `constraint.sdc` + `opensta_timing_power.tcl` (VCD-annotated)
 *    - Physical Signoff : `magic_drc.tcl` (Magic DRC) + `netgen_lvs.tcl` (Netgen LVS)
 * ============================================================================
 */

import {
  buildSynthChipFromChecked,
  buildSynthChipFromDefinition,
  buildSynthChipFromGsl,
  emitCore,
  GSL_SOURCE_SYNTH_PROOF_1,
  type SynthChip,
} from "./synth-emit";
import type { ChipDefinition } from "./isa-spec";
import { compileGsl } from "./gsl";

export const EDUCATIONAL_FLOORPLAN_LABEL = "Educational Floorplan Preview" as const;

export interface OpenRoadBundleOptions {
  chipName?: string;
  designName?: string;
  clockPeriodNs?: number;
  coreUtilization?: number;
  dieAreaUm?: string;
  memWords?: number;
}

export interface OpenRoadBundle {
  label: typeof EDUCATIONAL_FLOORPLAN_LABEL;
  designName: string;
  pdk: "sky130A";
  stdCellLibrary: "sky130_fd_sc_hd";
  clockPeriodNs: number;
  coreUtilization: number;
  files: {
    "tt_um_gsic21.sv": string;
    "gsic_core.sv": string;
    "config.mk": string;
    "config.json": string;
    "constraint.sdc": string;
    "magic_drc.tcl": string;
    "netgen_lvs.tcl": string;
    "opensta_timing_power.tcl": string;
    "info.yaml": string;
  };
}

export function emitOpenRoadBundle(
  chipOrGsl?: SynthChip | ChipDefinition | string,
  opts?: OpenRoadBundleOptions
): OpenRoadBundle {
  let sc: SynthChip;
  if (!chipOrGsl) {
    const compiled = compileGsl(GSL_SOURCE_SYNTH_PROOF_1);
    sc = buildSynthChipFromChecked(compiled.checked!).chip!;
  } else if (typeof chipOrGsl === "string") {
    const built = buildSynthChipFromGsl(chipOrGsl);
    if (!built.chip) {
      throw new Error(
        `OpenROAD GSL build failed: ${built.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`
      );
    }
    sc = built.chip;
  } else if ("ident" in chipOrGsl) {
    sc = chipOrGsl;
  } else {
    const built = buildSynthChipFromDefinition(chipOrGsl);
    if (!built.chip) {
      throw new Error(
        `OpenROAD ChipDefinition build failed: ${built.diagnostics.map((d) => `${d.code}: ${d.message}`).join("; ")}`
      );
    }
    sc = built.chip;
  }

  const designName = opts?.designName ?? "tt_um_gsic21";
  const clockPeriodNs = opts?.clockPeriodNs ?? 20.0; // 50 MHz default on Sky130
  const coreUtilization = opts?.coreUtilization ?? 55;
  const dieAreaUm = opts?.dieAreaUm ?? "0 0 160 100";
  const memWords = opts?.memWords ?? Math.min(sc.memWords, 64);

  const coreEmission = emitCore(sc, { memWords });

  // 1. Tiny Tapeout Sky130 Top Wrapper (`tt_um_gsic21.sv`)
  const ttWrapper = [
    "// ============================================================================",
    `//  GSIC-21 · Tiny Tapeout & OpenROAD Sky130 Top Wrapper (${designName})`,
    `//  Underlying Core : gsic_core_${sc.ident} (${memWords} words SRAM)`,
    "//  Standard Cells  : sky130_fd_sc_hd (1.8V nominal)",
    "// ============================================================================",
    "`default_nettype none",
    "",
    `module ${designName} (`,
    "    input  wire [7:0] ui_in,    // Dedicated inputs (pins_in[7:0])",
    "    output wire [7:0] uo_out,   // Dedicated outputs (pins_out[7:0])",
    "    input  wire [7:0] uio_in,   // IOs: Input path (SPI / UART RX)",
    "    output wire [7:0] uio_out,  // IOs: Output path (SPI / UART TX / status)",
    "    output wire [7:0] uio_oe,   // IOs: Enable path (active high: 0=input, 1=output)",
    "    input  wire       ena,      // Always 1 when the design is powered",
    "    input  wire       clk,      // System clock (up to 50 MHz on sky130_fd_sc_hd)",
    "    input  wire       rst_n     // Active-low reset",
    ");",
    "    // 2-stage synchronous reset synchronizer (active-low rst_n -> active-high sync_rst)",
    "    reg [1:0] rst_sync_q;",
    "    always @(posedge clk or negedge rst_n) begin",
    "        if (!rst_n) rst_sync_q <= 2'b11;",
    "        else        rst_sync_q <= {rst_sync_q[0], ~ena};",
    "    end",
    "    wire sync_rst = rst_sync_q[1];",
    "",
    "    wire [31:0] core_pins_out;",
    "    wire        rx_ready;",
    "    wire        tx_valid;",
    "    wire [7:0]  tx_data;",
    "    wire        halted, brk, faulted;",
    "    wire [7:0]  fault_code;",
    "    wire [15:0] exit_code;",
    "",
    `    gsic_core_${sc.ident} #(`,
    `        .MEM_WORDS(${memWords}),`,
    `        .PCW(${Math.max(1, Math.ceil(Math.log2(memWords)))}),`,
    `        .PINS_IN(8),`,
    `        .PINS_OUT(8)`,
    "    ) u_gsic_core (",
    "        .clk(clk),",
    "        .rst(sync_rst),",
    "        .pins_in({24'd0, ui_in}),",
    "        .pins_out(core_pins_out),",
    "        .rx_valid(uio_in[0]),",
    "        .rx_data({1'b0, uio_in[7:1]}),",
    "        .rx_ready(rx_ready),",
    "        .tx_valid(tx_valid),",
    "        .tx_data(tx_data),",
    "        .halted(halted),",
    "        .brk(brk),",
    "        .faulted(faulted),",
    "        .fault_code(fault_code),",
    "        .exit_code(exit_code),",
    "        .dbg_regs(),",
    "        .dbg_pc(),",
    "        .dbg_flags(),",
    "        .dbg_cycle(),",
    "        .dbg_retired(),",
    "        .dbg_ereg_deci()",
    "    );",
    "",
    "    assign uo_out  = core_pins_out[7:0];",
    "    assign uio_out = {tx_data[3:0], faulted, brk, halted, tx_valid ^ rx_ready ^ (|fault_code) ^ (|exit_code)};",
    "    assign uio_oe  = 8'b1111_1110; // uio[0] is rx_valid input; uio[7:1] are status/tx outputs",
    "endmodule",
    "",
    "`default_nettype wire",
    "",
  ].join("\n");

  // 2. OpenROAD-flow-scripts `config.mk`
  const configMk = [
    "# ============================================================================",
    `#  GSIC-21 · OpenROAD-flow-scripts Configuration (${designName} on Sky130HD)`,
    "# ============================================================================",
    "export PLATFORM               = sky130hd",
    "export STD_CELL_LIBRARY       = sky130_fd_sc_hd",
    `export DESIGN_NAME            = ${designName}`,
    `export DESIGN_NICKNAME        = gsic21_${sc.ident.toLowerCase()}`,
    "export VERILOG_FILES          = $(DESIGN_HOME)/src/gsic_core.sv $(DESIGN_HOME)/src/tt_um_gsic21.sv",
    "export SDC_FILE               = $(DESIGN_HOME)/constraint.sdc",
    `export CORE_UTILIZATION       = ${coreUtilization}`,
    "export CORE_ASPECT_RATIO      = 1",
    "export CORE_MARGIN            = 2",
    "export PLACE_DENSITY          = 0.60",
    "export TNS_END_PERCENT        = 100",
    `export DIE_AREA               = ${dieAreaUm}`,
    "",
  ].join("\n");

  // 3. LibreLane / OpenLane2 `config.json`
  const configJson = JSON.stringify(
    {
      DESIGN_NAME: designName,
      PDK: "sky130A",
      STD_CELL_LIBRARY: "sky130_fd_sc_hd",
      VERILOG_FILES: ["dir::gsic_core.sv", "dir::tt_um_gsic21.sv"],
      CLOCK_PORT: "clk",
      CLOCK_NET: "clk",
      CLOCK_PERIOD: clockPeriodNs,
      FP_SIZING: "absolute",
      DIE_AREA: dieAreaUm,
      FP_CORE_UTIL: coreUtilization,
      PL_TARGET_DENSITY_PCT: coreUtilization + 5,
      PNR_SDC_FILE: "dir::constraint.sdc",
      SIGNOFF_SDC_FILE: "dir::constraint.sdc",
      RUN_MAGIC_DRC: true,
      RUN_KLAYOUT_DRC: true,
      RUN_NETGEN_LVS: true,
    },
    null,
    2,
  );

  // 4. Synopsys Design Constraints (`constraint.sdc`)
  const ioDelay = (clockPeriodNs * 0.2).toFixed(2);
  const constraintSdc = [
    "# ============================================================================",
    `#  GSIC-21 · OpenSTA / OpenROAD Timing Constraints (${designName} · sky130_fd_sc_hd)`,
    "# ============================================================================",
    "current_design " + designName,
    "set clk_name clk",
    "set clk_port [get_ports clk]",
    `set clk_period ${clockPeriodNs.toFixed(2)}`,
    `set clk_io_delay ${ioDelay}`,
    "",
    "create_clock -name $clk_name -period $clk_period $clk_port",
    "set_clock_uncertainty 0.25 [get_clocks $clk_name]",
    "set_clock_transition  0.15 [get_clocks $clk_name]",
    "",
    "set non_clk_inputs [all_inputs -no_clocks]",
    "set_input_delay  $clk_io_delay -clock $clk_name $non_clk_inputs",
    "set_output_delay $clk_io_delay -clock $clk_name [all_outputs]",
    "",
    "# Sky130 standard cell drive and load models (sky130_fd_sc_hd)",
    "set_driving_cell -lib_cell sky130_fd_sc_hd__inv_2 -pin Y $non_clk_inputs",
    "set_load -pin_load 0.033 [all_outputs]",
    "set_false_path -from [get_ports rst_n]",
    "",
  ].join("\n");

  // 5. Magic VLSI DRC Script (`magic_drc.tcl`)
  const magicDrcTcl = [
    "# ============================================================================",
    `#  GSIC-21 · Magic VLSI DRC Signoff Script (${designName} · sky130A)`,
    "#  Run: magic -dnull -noconsole -rcfile $PDK_ROOT/sky130A/libs.tech/magic/sky130A.magicrc magic_drc.tcl",
    "# ============================================================================",
    `gds read ${designName}.gds`,
    `load ${designName}`,
    "select top cell",
    "expand",
    "drc Euclidean on",
    "drc style drc(full)",
    "drc check",
    "drc catchup",
    "set drc_count [drc list count total]",
    `puts "GSIC-21 MAGIC DRC TOTAL VIOLATIONS: $drc_count"`,
    "if {$drc_count > 0} {",
    "    drc why",
    "    exit 1",
    "}",
    "quit -noprompt",
    "",
  ].join("\n");

  // 6. Netgen LVS Script (`netgen_lvs.tcl`)
  const netgenLvsTcl = [
    "# ============================================================================",
    `#  GSIC-21 · Netgen LVS Layout-vs-Schematic Verification (${designName} · sky130_fd_sc_hd)`,
    "#  Run: netgen -batch source netgen_lvs.tcl",
    "# ============================================================================",
    "set pdk_root $::env(PDK_ROOT)",
    "set setup_file $pdk_root/sky130A/libs.tech/netgen/sky130A_setup.tcl",
    `lvs "${designName}_layout.spice ${designName}" "${designName}_netlist.v ${designName}" $setup_file lvs_report.out -json`,
    "puts \"GSIC-21 NETGEN LVS COMPLETE -> lvs_report.out\"",
    "",
  ].join("\n");

  // 7. OpenSTA Timing & VCD Power Analysis Script (`opensta_timing_power.tcl`)
  const openStaTcl = [
    "# ============================================================================",
    `#  GSIC-21 · OpenSTA Static Timing & VCD-Annotated Power Report (${designName})`,
    "#  Run: sta -exit opensta_timing_power.tcl",
    "# ============================================================================",
    "set pdk_root $::env(PDK_ROOT)",
    "read_liberty $pdk_root/sky130A/libs.ref/sky130_fd_sc_hd/lib/sky130_fd_sc_hd__tt_025C_1v80.lib",
    `read_verilog ${designName}_netlist.v`,
    `link_design ${designName}`,
    "read_sdc constraint.sdc",
    "if {[file exists ${designName}.spef]} {",
    `    read_spef ${designName}.spef`,
    "}",
    "report_checks -path_delay min_max -format full_clock_expanded -digits 3",
    "report_tns",
    "report_wns",
    "report_check_types -max_slew -max_capacitance -max_fanout -violators",
    "if {[file exists gsic_cosim.vcd]} {",
    `    read_power_activities -vcd gsic_cosim.vcd -scope tb_cosim_${sc.ident}_PROOF/${designName}`,
    "}",
    "report_power -digits 4",
    "",
  ].join("\n");

  // 8. Tiny Tapeout `info.yaml`
  const infoYaml = [
    "project:",
    `  title: "GSIC-21 ${sc.name} Deterministic Silicon Core"`,
    '  author: "Sairam Ginnela & GSIC-21 Contributors"',
    `  description: "GSIC-21 AISC-1 + GSL custom silicon core (${sc.name}) synthesized via GSY-1 to Sky130 (sky130_fd_sc_hd)"`,
    '  language: "SystemVerilog"',
    `  clock_hz: ${Math.round(1_000_000_000 / clockPeriodNs)}`,
    '  tiles: "1x1"',
    `  top_module: "${designName}"`,
    "  source_files:",
    '    - "gsic_core.sv"',
    '    - "tt_um_gsic21.sv"',
    "pinout:",
    '  ui[0]: "pins_in[0]"',
    '  ui[1]: "pins_in[1]"',
    '  ui[2]: "pins_in[2]"',
    '  ui[3]: "pins_in[3]"',
    '  ui[4]: "pins_in[4]"',
    '  ui[5]: "pins_in[5]"',
    '  ui[6]: "pins_in[6]"',
    '  ui[7]: "pins_in[7]"',
    '  uo[0]: "pins_out[0]"',
    '  uo[1]: "pins_out[1]"',
    '  uo[2]: "pins_out[2]"',
    '  uo[3]: "pins_out[3]"',
    '  uo[4]: "pins_out[4]"',
    '  uo[5]: "pins_out[5]"',
    '  uo[6]: "pins_out[6]"',
    '  uo[7]: "pins_out[7]"',
    '  uio[0]: "rx_valid"',
    '  uio[1]: "status_mux"',
    '  uio[2]: "halted"',
    '  uio[3]: "brk"',
    '  uio[4]: "faulted"',
    '  uio[5]: "tx_data[1]"',
    '  uio[6]: "tx_data[2]"',
    '  uio[7]: "tx_data[3]"',
    "yaml_version: 6",
    "",
  ].join("\n");

  return {
    label: EDUCATIONAL_FLOORPLAN_LABEL,
    designName,
    pdk: "sky130A",
    stdCellLibrary: "sky130_fd_sc_hd",
    clockPeriodNs,
    coreUtilization,
    files: {
      "tt_um_gsic21.sv": ttWrapper,
      "gsic_core.sv": coreEmission.verilog,
      "config.mk": configMk,
      "config.json": configJson,
      "constraint.sdc": constraintSdc,
      "magic_drc.tcl": magicDrcTcl,
      "netgen_lvs.tcl": netgenLvsTcl,
      "opensta_timing_power.tcl": openStaTcl,
      "info.yaml": infoYaml,
    },
  };
}
