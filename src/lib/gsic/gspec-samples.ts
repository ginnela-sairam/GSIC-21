/**
 * ============================================================================
 *  GSIC-21 · GSpec Samples — five industry contracts + the template
 * ============================================================================
 *  Every sample is honest: the measured bounds below were frozen from REAL
 *  gate runs on the real Machine (scripts/test-gspec.ts re-proves them).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import type { GsEvidence } from "./gspec";
import { PROGRAMS } from "./programs";
import { getBuiltinChip } from "./chips";

export interface GsSample {
  id: string;
  name: string;
  blurb: string;
  /** The contract source, exactly as the editor shows it. */
  contract: string;
  /** The evidence program: a shipped sample id. */
  programId: string;
  /** The evidence chip: a built-in chip id (see chips.ts). */
  chipId: string;
}

export const GSPEC_TEMPLATE = `# ============================================================
#  GSpec — a requirements contract. The requirements are law:
#  the gate measures them on REAL silicon, deterministically.
# ============================================================
gspec MY-CONTRACT/1.0
by "your team"
program "add2"
chip pragati

# optional world inputs fed to the evidence run
world {
    feed "hello"
    pin 3 on
}

require CORRECTNESS "the work is done and spoken"
    exit == 0
    state == halted
    uart emits "3996"
end

require BUDGET "the work is fast and cool"
    cycles <= 500
    energy <= 500 nJ
end
`;

export const GSPEC_SAMPLES: GsSample[] = [
  {
    id: "add2-acceptance",
    name: "01 · Add2 Acceptance",
    blurb: "The classic acceptance contract: geometry, correctness and budget for the ADD TWO NUMBERS program on the reference chip. Every bound frozen from a real run (130 cycles, 162 nJ).",
    contract: `# ============================================================
#  ADD2 ACCEPTANCE — the first contract every team writes.
#  Evidence: the shipped "add2" program on PRAGATI-G1.
#  Bounds frozen from a real gate run: 130 cycles, 162 nJ.
# ============================================================
gspec ADD2-ACCEPTANCE/1.0
by "GSIC Community"
program "add2"
chip pragati

require GEOMETRY "the die must face the world"
    pins in >= 32
    pins out == 32
    mem == 16384 words
end

require CORRECTNESS "the sum is computed, stored and spoken"
    exit == 0
    state == halted
    uart emits "3996"
    reg R1 == 0
end

require BUDGET "the work is fast and cool"
    cycles <= 200
    energy <= 200 nJ
end
`,
    programId: "add2",
    chipId: "pragati",
  },
  {
    id: "sensor-hub",
    name: "02 · Sensor Hub Interface",
    blurb: "An interface contract over the living instruction set: the hub chip must bind SENS, CRC8 and PACK with declared costs, and the checksum of 'GSIC' must be exactly 116 — forever.",
    contract: `# ============================================================
#  SENSOR HUB — an interface contract over XINS itself.
#  The chip must bind its three extensions with declared
#  latency/energy, and behave. CRC8("GSIC") = 116, frozen.
# ============================================================
gspec SENSOR-HUB/1.0
by "ACME Robotics"
program "aisc"
chip pragati

require INTERFACE "the chip binds its sensor, checksum and pack units"
    xins SENS exists
    xins SENS cycles <= 2
    xins CRC8 exists
    xins CRC8 energy <= 4 nJ
    xins PACK exists
end

require BEHAVIOR "a sample is taken, checksummed, spoken"
    exit == 0
    state == halted
    uart emits "116"
    reg R8 == 116
end
`,
    programId: "aisc",
    chipId: "pragati",
  },
  {
    id: "echo-service",
    name: "03 · Echo Service (world-fed)",
    blurb: "A daemon contract with WORLD INPUTS: the gate feeds 'GSIC' into the RX stream before the run. The echo service must echo it — and must never fault, even though it never halts (an honest gateway is a daemon).",
    contract: `# ============================================================
#  ECHO SERVICE — the contract feeds the world in.
#  The gate injects "GSIC" on RX before running; the chip
#  must echo it. It never halts — a gateway is a daemon —
#  so the contract demands echo + no-fault, not exit.
# ============================================================
gspec ECHO-SERVICE/1.0
by "Edge Corp"
program "echo"
chip pragati

world {
    feed "GSIC"
}

require RESPONSIVE "every world byte comes back"
    uart emits "GSIC"
end

require HONEST "a daemon never faults"
    state != fault
end
`,
    programId: "echo",
    chipId: "pragati",
  },
  {
    id: "math-kit",
    name: "04 · Math Kit (ARYABHATA)",
    blurb: "A silicon dependency contract: the math kit requires ARYABHATA-G1's five custom instructions, the right answers (isqrt(2,000,000,000) = 44721), and a budget. Measured: 873 cycles, 1090 nJ.",
    contract: `# ============================================================
#  MATH KIT — a silicon dependency contract.
#  This program cannot even ASSEMBLE without ARYABHATA-G1;
#  the contract makes that dependency explicit law.
#  Measured: 873 cycles, 1090 nJ, isqrt(2e9) = 44721.
# ============================================================
gspec MATH-KIT/1.0
by "Numerics Inc."
program "mathpack"
chip aryabhata

require EXTENSIONS "the five math units must be bound"
    xins MULH exists
    xins SQRT exists
    xins POPC exists
    xins CLZ exists
    xins BSWAP exists
end

require CORRECTNESS "the answers are the right answers"
    exit == 0
    state == halted
    uart emits "44721"
end

require BUDGET "and they arrive on time"
    cycles <= 1200
    energy <= 1500 nJ
end
`,
    programId: "mathpack",
    chipId: "aryabhata",
  },
  {
    id: "clock-discipline",
    name: "05 · Clock Discipline",
    blurb: "The determinism contract: the accounting loop must measure exactly 202 elapsed cycles for 100 iterations — the same number on every machine on Earth, forever.",
    contract: `# ============================================================
#  CLOCK DISCIPLINE — the determinism contract.
#  CYCLE and EREG are architectural registers; the program
#  proves its own timing. 202 elapsed cycles, frozen.
# ============================================================
gspec CLOCK-DISCIPLINE/1.0
by "Timing Authority"
program "cycles"
chip pragati

require DETERMINISM "the loop always costs 202 cycles"
    uart emits "202"
    exit == 0
    state == halted
end

require ACCOUNTING "and the ledger is honest"
    cycles <= 500
    energy <= 600 nJ
    reg R4 == 202
    reg R2 == 0
end
`,
    programId: "cycles",
    chipId: "pragati",
  },
];

/** Resolve a sample's evidence: shipped program + built-in chip. */
export function evidenceOfSample(s: GsSample): GsEvidence {
  const prog = PROGRAMS.find((p) => p.id === s.programId);
  if (!prog) throw new Error(`sample ${s.id}: program "${s.programId}" not found`);
  return { chip: getBuiltinChip(s.chipId), asmSource: prog.code };
}

/** Find a shipped program's GASM source by id (the ci-gate resolver). */
export function programSourceById(id: string): string | null {
  const p = PROGRAMS.find((x) => x.id === id);
  return p ? p.code : null;
}
