/**
 * ============================================================================
 *  GSIC-21 · Client-Safe Deterministic Replay Engine (`gsp-replay.ts`)
 * ============================================================================
 *  Pure deterministic attestation & journal replay without server-side
 *  SessionManager state or timers, safe for zero-bloat browser bundles.
 * ============================================================================
 */

import { Machine } from "./simulator";
import { assemble, type AsmResult } from "./assembler";
import { getBuiltinChip } from "./chips";
import { certifyArtifact, parseArtifact } from "./fabric";
import { compileGsl } from "./gsl";
import {
  foldWorldHash,
  GSP_LIMITS,
  stateHashOf,
  WORLD_HASH_SEED,
  type JournalEvent,
  type SessionOrigin,
} from "./gsp";

export class GspSessionError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly detail?: unknown
  ) {
    super(message);
    this.name = "GspSessionError";
  }
}

function err(code: string, message: string, detail?: unknown): never {
  throw new GspSessionError(code, message, detail);
}

export interface AdmissionResult {
  chipName: string;
  artifactId?: string;
  artifactText?: string;
  makeChip: () => Machine;
}

export function admitArtifact(text: string): AdmissionResult {
  if (text.length > GSP_LIMITS.maxArtifactBytes) {
    err("GSP-E04", "Artifact exceeds the size limit", {
      bytes: text.length,
      limit: GSP_LIMITS.maxArtifactBytes,
    });
  }
  const parsed = parseArtifact(text);
  if (!parsed.ok || !parsed.artifact) {
    err("GSP-E04", parsed.error ?? "Not a GSIC artifact", { stage: "parse" });
  }
  const art = parsed.artifact;
  const cert = certifyArtifact(art);
  if (!cert.integrityOk) {
    err("GSP-E04", "INTEGRITY FAILED — embedded hash does not match content", {
      stage: "integrity",
      embedded: art.integrity.payloadHash.slice(0, 16),
      recomputed: cert.recomputedHash.slice(0, 16),
    });
  }
  const rc = compileGsl(art.source);
  if (!rc.ok || !rc.chip) {
    err("GSP-E04", "Embedded source no longer compiles on this runtime", {
      stage: "compile",
      errors: rc.errors.slice(0, 5),
    });
  }
  if (!cert.certified) {
    const fails = cert.results.filter((v) => !v.pass).length;
    err("GSP-E04", `Self-certification failed on this runtime (${fails} vector(s))`, {
      stage: "vectors",
      results: cert.results.filter((v) => !v.pass).slice(0, 5).map((v) => ({
        ext: v.vector.ext,
        expected: v.expected,
        got: v.got,
      })),
    });
  }
  return {
    chipName: art.chip.name,
    artifactId: art.integrity.artifactId,
    artifactText: text,
    makeChip: () => new Machine(rc.chip!),
  };
}

export function admitBuiltin(builtinId: string): AdmissionResult {
  const KNOWN = ["pragati", "pragati-gsl", "aryabhata", "gagan"];
  if (!KNOWN.includes(builtinId)) {
    err("GSP-E10", `Unknown builtin chip "${builtinId}"`, { known: KNOWN });
  }
  const chip = getBuiltinChip(builtinId);
  return {
    chipName: chip.name,
    makeChip: () => new Machine(chip),
  };
}

export interface BuiltCore {
  machine: Machine;
  asmImage: number[];
  asmEntry: number;
}

export function buildCore(origin: SessionOrigin, admission: AdmissionResult): BuiltCore {
  if (origin.gasm.length > GSP_LIMITS.maxGasmBytes) {
    err("GSP-E03", "GASM source exceeds the size limit", {
      bytes: origin.gasm.length,
      limit: GSP_LIMITS.maxGasmBytes,
    });
  }
  const machine = admission.makeChip();
  const asm: AsmResult = assemble(origin.gasm, machine.chip.extNames);
  if (!asm.ok) {
    err("GSP-E02", "Assembly failed on this runtime", {
      errors: asm.errors.slice(0, 8).map((e) => `line ${e.line}: ${e.message}`),
    });
  }
  machine.load(asm.image, asm.entryAddr);
  return { machine, asmImage: asm.image, asmEntry: asm.entryAddr };
}

export interface Attestation {
  worldHash: string;
  stateHash: string;
  cycle: number;
  ereg: number;
  state: string;
  exitCode: number | null;
  fault: string | null;
  txTotal: number;
  eventsApplied: number;
}

export function replayAttestation(
  origin: SessionOrigin,
  journal: JournalEvent[]
): Attestation {
  const admission =
    origin.kind === "artifact" && origin.artifactText
      ? admitArtifact(origin.artifactText)
      : admitBuiltin(origin.builtinId ?? "pragati");
  const core = buildCore(origin, admission);
  const machine = core.machine;
  const txAccum: number[] = [];
  let worldHash = WORLD_HASH_SEED;

  for (const ev of journal) {
    switch (ev.op) {
      case "pin":
        machine.setPin(ev.pin, ev.value === 1);
        break;
      case "rx":
        machine.feedRx(ev.bytes);
        break;
      case "reset":
        machine.load(core.asmImage, core.asmEntry);
        break;
      case "run": {
        const startCycle = machine.cycle;
        if (machine.state === "running" || machine.state === "breakpoint") {
          if (machine.state === "breakpoint") machine.resumeFromBreakpoint();
          if (ev.mode === "step") {
            machine.step();
          } else if (ev.mode === "tick") {
            machine.runBatch(ev.n ?? 0);
          } else if (ev.mode === "cycles") {
            const target = startCycle + (ev.n ?? 0);
            while (machine.state === "running" && machine.cycle < target) {
              machine.runBatch(4096);
            }
          } else {
            while (machine.state === "running") {
              if (machine.cycle - startCycle >= GSP_LIMITS.maxCyclesPerRun) break;
              machine.runBatch(4096);
            }
          }
        }
        txAccum.push(...machine.drainTx());
        break;
      }
    }
    worldHash = foldWorldHash(worldHash, ev);
  }

  const snap = machine.snapshot();
  return {
    worldHash,
    stateHash: stateHashOf({
      regs: snap.regs,
      pc: snap.pc,
      flags: snap.flags,
      cycle: snap.cycle,
      ereg: snap.ereg,
      pinsIn: snap.pinsIn,
      pinsOut: snap.pinsOut,
      machineState: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      instrRetired: snap.instrRetired,
      chipRegs: snap.chipRegs,
      mem: Array.from(machine.mem),
      txAccum,
    }),
    cycle: snap.cycle,
    ereg: snap.ereg,
    state: snap.state,
    exitCode: snap.exitCode,
    fault: snap.fault,
    txTotal: txAccum.length,
    eventsApplied: journal.length,
  };
}
