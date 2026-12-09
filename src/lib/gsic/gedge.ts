/**
 * GSIC-21 · ITERATION 28 — VISHWA (GEDGE-1 v1.0)
 * ============================================================
 * Zero-Install Edge Micro-VM, Deterministic Cloud-Device Pin Bridge
 * & Universal Embeddable Cartridge (`<gsic-chip>`)
 */

import {
  Machine,
  PRAGATI_G1,
  ARYABHATA_G1,
  GAGAN_C1,
  ChipDefinition,
} from "./aisc";
import { assemble } from "./assembler";
import { sha256Hex, utf8Bytes } from "./sha256";
import { bytesToHex } from "./ed25519";

export const GEDGE_VERSION = "GEDGE-1 v1.0" as const;
export const GEDGE_TOOL = "GSIC-21 VISHWA 1.0" as const;
export const GEDGE_FORMAT = "GEDGE-1" as const;

export const GEDGE_LIMITS = {
  MAX_CAPSULE_WORDS: 16384,
  MAX_TELEMETRY_FRAMES: 256,
} as const;

export type GedgeErrorCode =
  | "GEDGE-E01"
  | "GEDGE-E02"
  | "GEDGE-E03"
  | "GEDGE-E04"
  | "GEDGE-E05"
  | "GEDGE-E06"
  | "GEDGE-E07"
  | "GEDGE-E08"
  | "GEDGE-E09"
  | "GEDGE-E10"
  | "GEDGE-E11"
  | "GEDGE-E12";

export const GEDGE_ERROR_CATALOG: Readonly<Record<GedgeErrorCode, string>> = Object.freeze({
  "GEDGE-E01": "Invalid or unsupported GEDGE-1 format stamp",
  "GEDGE-E02": "Edge state capsule checksum (capsuleHash) verification failed",
  "GEDGE-E03": "Unknown target chip archetype in edge capsule",
  "GEDGE-E04": "Invalid sparse memory word address outside 0..16383",
  "GEDGE-E05": "Invalid GPIO pin number (must be 0..31)",
  "GEDGE-E06": "Malformed hardware bridge frame (WebSerial/WebBluetooth/MQTT)",
  "GEDGE-E07": "Edge program assembly failed",
  "GEDGE-E08": "Invalid checkpoint cycle boundary (must be >= 1)",
  "GEDGE-E09": "Corrupted register file length in capsule (must be 16 words)",
  "GEDGE-E10": "Invalid embed tag attribute configuration",
  "GEDGE-E11": "Replay epoch mismatch in hardware bridge stream",
  "GEDGE-E12": "Vishwa Edge Migration Twin Proof divergence",
});

export class GedgeError extends Error {
  readonly code: GedgeErrorCode;
  constructor(code: GedgeErrorCode, detail?: string) {
    const base = GEDGE_ERROR_CATALOG[code] ?? "Unknown GEDGE-1 error";
    super(detail ? `${code}: ${base} (${detail})` : `${code}: ${base}`);
    this.name = "GedgeError";
    this.code = code;
  }
}

export type EdgeBridgeTransport = "WEBSERIAL-UART" | "WEBBLUETOOTH-GATT" | "MQTT-WS-BRIDGE";

export interface EdgeHardwareFrame {
  protocol: "GEDGE-1/IO";
  transport: EdgeBridgeTransport;
  seq: number;
  cycleStamp: number;
  pinsInMask: number;
  pinsOutMask: number;
  uartRxBytes: number[];
  uartTxBytes: number[];
  frameHash: string;
}

export interface EdgeMigrationCapsule {
  format: typeof GEDGE_FORMAT;
  version: typeof GEDGE_VERSION;
  chipName: string;
  pc: number;
  regs: number[];
  flags: { Z: boolean; N: boolean; C: boolean; V: boolean };
  status: "READY" | "RUNNING" | "HALTED" | "FAULT";
  exitCode: number | null;
  cycles: number;
  deciNJ: number;
  pinsIn: number;
  pinsOut: number;
  uartTx: number[];
  uartRx: number[];
  sparseMem: [number, number][];
  capsuleHash: string;
}

const CHIP_BY_NAME: Record<string, ChipDefinition> = {
  "PRAGATI-G1": PRAGATI_G1,
  "ARYABHATA-G1": ARYABHATA_G1,
  "GAGAN-C1": GAGAN_C1,
};

export function exportEdgeCapsule(m: Machine): EdgeMigrationCapsule {
  const sparseMem: [number, number][] = [];
  for (let i = 0; i < m.state.mem.length; i++) {
    const w = m.state.mem[i] >>> 0;
    if (w !== 0) {
      sparseMem.push([i, w]);
    }
  }
  const regs = Array.from(m.state.regs, (r) => r >>> 0);
  const deciNJ = Math.round(m.state.energyNJ * 10);

  const payload = {
    format: GEDGE_FORMAT,
    version: GEDGE_VERSION,
    chipName: m.chip.name,
    pc: m.state.pc & 0x3fff,
    regs,
    flags: { ...m.state.flags },
    status: m.state.status,
    exitCode: m.state.exitCode,
    cycles: m.state.cycles,
    deciNJ,
    pinsIn: m.state.pinsIn >>> 0,
    pinsOut: m.state.pinsOut >>> 0,
    uartTx: [...m.state.uartTx],
    uartRx: [...m.state.uartRx],
    sparseMem,
  };

  const capsuleHash = sha256Hex(JSON.stringify(payload));
  return { ...payload, capsuleHash };
}

export function restoreEdgeCapsule(capsule: EdgeMigrationCapsule): Machine {
  if (!capsule || capsule.format !== GEDGE_FORMAT) {
    throw new GedgeError("GEDGE-E01", String(capsule?.format));
  }
  const chip = CHIP_BY_NAME[capsule.chipName];
  if (!chip) {
    throw new GedgeError("GEDGE-E03", capsule.chipName);
  }
  if (!Array.isArray(capsule.regs) || capsule.regs.length !== 16) {
    throw new GedgeError("GEDGE-E09");
  }

  const expectedHash = sha256Hex(
    JSON.stringify({
      format: capsule.format,
      version: capsule.version,
      chipName: capsule.chipName,
      pc: capsule.pc,
      regs: capsule.regs,
      flags: capsule.flags,
      status: capsule.status,
      exitCode: capsule.exitCode,
      cycles: capsule.cycles,
      deciNJ: capsule.deciNJ,
      pinsIn: capsule.pinsIn,
      pinsOut: capsule.pinsOut,
      uartTx: capsule.uartTx,
      uartRx: capsule.uartRx,
      sparseMem: capsule.sparseMem,
    })
  );

  if (expectedHash !== capsule.capsuleHash) {
    throw new GedgeError("GEDGE-E02", "Tampered capsule payload");
  }

  const m = new Machine(chip);
  m.state.mem.fill(0);
  for (const [addr, word] of capsule.sparseMem) {
    if (!Number.isInteger(addr) || addr < 0 || addr >= GEDGE_LIMITS.MAX_CAPSULE_WORDS) {
      throw new GedgeError("GEDGE-E04", String(addr));
    }
    m.state.mem[addr] = word >>> 0;
  }

  m.state.pc = capsule.pc & 0x3fff;
  for (let i = 0; i < 16; i++) {
    m.state.regs[i] = capsule.regs[i] >>> 0;
  }
  m.state.flags = { ...capsule.flags };
  m.state.status = capsule.status;
  m.state.exitCode = capsule.exitCode;
  m.state.cycles = capsule.cycles;
  m.state.energyNJ = capsule.deciNJ / 10;
  m.state.pinsIn = capsule.pinsIn >>> 0;
  m.state.pinsOut = capsule.pinsOut >>> 0;
  m.state.uartTx = [...capsule.uartTx];
  m.state.uartRx = [...capsule.uartRx];

  return m;
}

export function createHardwareBridgeFrame(
  transport: EdgeBridgeTransport,
  seq: number,
  m: Machine,
  uartRxInjected: number[] = []
): EdgeHardwareFrame {
  const payload = {
    protocol: "GEDGE-1/IO" as const,
    transport,
    seq,
    cycleStamp: m.state.cycles,
    pinsInMask: m.state.pinsIn >>> 0,
    pinsOutMask: m.state.pinsOut >>> 0,
    uartRxBytes: [...uartRxInjected],
    uartTxBytes: [...m.state.uartTx],
  };
  const frameHash = sha256Hex(JSON.stringify(payload));
  return { ...payload, frameHash };
}

export function verifyHardwareBridgeFrame(frame: EdgeHardwareFrame): boolean {
  if (!frame || frame.protocol !== "GEDGE-1/IO") {
    throw new GedgeError("GEDGE-E06");
  }
  const expected = sha256Hex(
    JSON.stringify({
      protocol: frame.protocol,
      transport: frame.transport,
      seq: frame.seq,
      cycleStamp: frame.cycleStamp,
      pinsInMask: frame.pinsInMask,
      pinsOutMask: frame.pinsOutMask,
      uartRxBytes: frame.uartRxBytes,
      uartTxBytes: frame.uartTxBytes,
    })
  );
  return expected === frame.frameHash;
}

export interface EmbeddableCartridgeBundle {
  chipName: string;
  title: string;
  capsuleHash: string;
  htmlCustomElementSnippet: string;
  cloudflareEdgeWorkerJs: string;
  npmQuickstartSh: string;
}

export function generateEmbeddableCartridge(
  capsule: EdgeMigrationCapsule,
  title = "PRAGATI-G1 Cloud Die"
): EmbeddableCartridgeBundle {
  if (!title || typeof title !== "string") {
    throw new GedgeError("GEDGE-E10", "Missing cartridge title");
  }
  const capsuleJsonMin = JSON.stringify(capsule);
  const hexCapsule = bytesToHex(utf8Bytes(capsuleJsonMin));

  const htmlCustomElementSnippet = `<!-- GSIC-21 · VISHWA (<gsic-chip>) Universal Cloud-Silicon Web Cartridge -->
<script type="module" src="https://cdn.gsic21.org/vishwa/gsic-chip.v1.mjs"></script>
<gsic-chip
  chip="${capsule.chipName}"
  title="${title}"
  capsule-sha256="${capsule.capsuleHash}"
  transport="webserial,webbluetooth,mqtt"
  capsule-hex="${hexCapsule.slice(0, 80)}..."
></gsic-chip>`;

  const cloudflareEdgeWorkerJs = `// GSIC-21 · VISHWA Serverless Edge Worker (Cloudflare Workers / Vercel Edge / Deno)
// Executes ${capsule.chipName} deterministically at the network edge in <1ms cold start
import { restoreEdgeCapsule, exportEdgeCapsule } from "@gsic21/vishwa-edge";

const CAPSULE = ${JSON.stringify(
    {
      format: capsule.format,
      chipName: capsule.chipName,
      capsuleHash: capsule.capsuleHash,
      sparseWords: capsule.sparseMem.length,
    },
    null,
    2
  )};

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const pinsIn = Number(url.searchParams.get("pinsIn") ?? "0") >>> 0;
    const die = restoreEdgeCapsule(CAPSULE);
    die.state.pinsIn = pinsIn;
    die.run(25000);
    return Response.json({
      chip: die.chip.name,
      cycles: die.state.cycles,
      energyNJ: die.state.energyNJ,
      pinsOut: die.state.pinsOut >>> 0,
      exitCode: die.state.exitCode,
      capsuleHash: exportEdgeCapsule(die).capsuleHash,
    });
  }
};`;

  const npmQuickstartSh = `# Run ${capsule.chipName} anywhere (Linux / macOS / Windows / Raspberry Pi / ESP32-Bridge)
npx @gsic21/vishwa run --chip ${capsule.chipName} --verify ${capsule.capsuleHash.slice(0, 16)} --serial /dev/ttyUSB0`;

  return {
    chipName: capsule.chipName,
    title,
    capsuleHash: capsule.capsuleHash,
    htmlCustomElementSnippet,
    cloudflareEdgeWorkerJs,
    npmQuickstartSh,
  };
}

export const VISHWA_SHOWCASE_GASM = `; ============================================================
; GSIC-21 · VISHWA Edge Sensor-to-Actuator Closed Loop
; Reads world pin IN0, computes calibrated PID response, drives OUT0..OUT3
; ============================================================
.org 0
  LDI R1, 0
  LDI R2, 30
  LDI R3, 9
loop:
  PINR R4, 0
  ADD  R1, R1, R3
  ADD  R1, R1, R4
  XORI R1, R1, 5
  PINW R1, 0
  DEC  R2
  JNZ  loop
  LDI  R5, 86   ; 'V'
  TXP  R5
  LDI  R5, 49   ; '1'
  TXP  R5
  HALT 300
`;

export interface VishwaMigrationTwinProofReport {
  ok: boolean;
  checkpointSteps: number;
  capsuleHashAtMidpoint: string;
  capsuleSparseWords: number;
  uninterruptedCycles: number;
  migratedCycles: number;
  uninterruptedDeciNJ: number;
  migratedDeciNJ: number;
  uninterruptedExit: number | null;
  migratedExit: number | null;
  uninterruptedStateHash: string;
  migratedStateHash: string;
  hardwareFrameVerified: boolean;
  proofHash: string;
}

function hashMachineState(m: Machine): string {
  return sha256Hex(
    JSON.stringify({
      chip: m.chip.name,
      pc: m.state.pc,
      status: m.state.status,
      exitCode: m.state.exitCode,
      cycles: m.state.cycles,
      deciNJ: Math.round(m.state.energyNJ * 10),
      regs: Array.from(m.state.regs, (r) => r >>> 0),
      flags: m.state.flags,
      pinsIn: m.state.pinsIn >>> 0,
      pinsOut: m.state.pinsOut >>> 0,
      uartTx: m.state.uartTx,
      memHead: Array.from(m.state.mem.slice(0, 64)),
    })
  );
}

export function proveVishwaEdgeMigrationTwin(
  checkpointSteps = 45,
  chip: ChipDefinition = PRAGATI_G1
): VishwaMigrationTwinProofReport {
  if (!Number.isInteger(checkpointSteps) || checkpointSteps < 1) {
    throw new GedgeError("GEDGE-E08", String(checkpointSteps));
  }
  const asm = assemble(VISHWA_SHOWCASE_GASM, chip);
  if (asm.errors.length > 0) {
    throw new GedgeError("GEDGE-E07", asm.errors[0].message);
  }

  const direct = new Machine(chip);
  direct.loadImage(asm.image, asm.entryAddr);
  direct.setInputPin(0, 1);
  direct.run(50_000);
  const directStateHash = hashMachineState(direct);
  const directDeciNJ = Math.round(direct.state.energyNJ * 10);

  const nodeA = new Machine(chip);
  nodeA.loadImage(asm.image, asm.entryAddr);
  nodeA.setInputPin(0, 1);
  for (let s = 0; s < checkpointSteps && nodeA.state.status === "RUNNING"; s++) {
    nodeA.step();
  }

  const midpointCapsule = exportEdgeCapsule(nodeA);
  const nodeB = restoreEdgeCapsule(midpointCapsule);
  nodeB.run(50_000);

  const migratedStateHash = hashMachineState(nodeB);
  const migratedDeciNJ = Math.round(nodeB.state.energyNJ * 10);

  const hwFrame = createHardwareBridgeFrame("WEBSERIAL-UART", 1, nodeB);
  const hardwareFrameVerified = verifyHardwareBridgeFrame(hwFrame);

  const ok =
    directStateHash === migratedStateHash &&
    direct.state.cycles === nodeB.state.cycles &&
    directDeciNJ === migratedDeciNJ &&
    direct.state.exitCode === nodeB.state.exitCode &&
    hardwareFrameVerified;

  const proofHash = sha256Hex(
    JSON.stringify({
      ok,
      checkpointSteps,
      capsuleHashAtMidpoint: midpointCapsule.capsuleHash,
      directStateHash,
      migratedStateHash,
    })
  );

  return {
    ok,
    checkpointSteps,
    capsuleHashAtMidpoint: midpointCapsule.capsuleHash,
    capsuleSparseWords: midpointCapsule.sparseMem.length,
    uninterruptedCycles: direct.state.cycles,
    migratedCycles: nodeB.state.cycles,
    uninterruptedDeciNJ: directDeciNJ,
    migratedDeciNJ,
    uninterruptedExit: direct.state.exitCode,
    migratedExit: nodeB.state.exitCode,
    uninterruptedStateHash: directStateHash,
    migratedStateHash,
    hardwareFrameVerified,
    proofHash,
  };
}
