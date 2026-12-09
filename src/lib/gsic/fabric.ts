/**
 * ============================================================================
 *  GSIC-21 · THE VIRTUAL FAB — Iteration 3 "FABRIC"
 * ============================================================================
 *  A fabrication pipeline in the cloud. GSL source enters; a signed,
 *  versioned, self-certifying CHIP ARTIFACT leaves — the "cloud GDS-II".
 *
 *    source ──► PARSE ──► LINT ──► RESOURCES ──► VECTORS ──► SIGN ──► .gsa
 *              (GSL)    (DRC-lite) (CLOUD-180)  (self-test)  (SHA-256)
 *
 *  THE THREE BREAKTHROUGH CONTRACTS OF THE FAB:
 *
 *  1. CONTENT-ADDRESSED IDENTITY.  The artifact's identity is the SHA-256 of
 *     its canonical content (manifest + source + vectors + resources + lint).
 *     Same chip definition → same artifact ID, forever, everywhere. Like a
 *     git blob hash, but for silicon. Timestamps and lineage are deliberately
 *     OUTSIDE the hash: the hash answers WHAT the chip is, not WHEN or WHERE
 *     it came from.
 *
 *  2. SELF-CERTIFICATION.  Artifacts embed their own test vectors
 *     (VECTORS-1: rs/rt stimulus → expected rd or FAULT). Anyone, anywhere,
 *     re-runs the proof on import. You never trust the author — you verify
 *     the artifact. Trustless chip sharing, at zero cost.
 *
 *  3. FORK LINEAGE.  Every artifact may record the hash of the artifact it
 *     was forked from. Chip family trees become visible — the genome of a
 *     community silicon ecosystem (the Registry, Iteration 12, grows from
 *     this).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (free for all humanity)
 * ============================================================================
 */

import { compileGsl } from "./gsl";
import type { CheckedChip, CheckedVector, GslError } from "./gsl-ast";
import type { ChipDefinition } from "./isa-spec";
import { Machine } from "./simulator";
import { sha256Hex, shortHash } from "./sha256";

/* ========================================================================== *
 *  Constants
 * ========================================================================== */

export const GAF_FORMAT = "GAF-1";
export const FABRIC_TOOL = "GSIC-21 FABRIC 1.0";
export const HASH_ALGORITHM = "gsic-sha256-v1";
export const GAF_AUTHORS = [
  "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
  "Z.AI",
];
export const GAF_LICENSE = "Apache-2.0";

/** The virtual process node all area estimates are modelled on. */
export const VIRTUAL_PROCESS = "CLOUD-180";

/* ========================================================================== *
 *  Reports
 * ========================================================================== */

export type LintSeverity = "error" | "warn" | "info";

export interface LintFinding {
  severity: LintSeverity;
  code: string;
  message: string;
}

export interface ResourceReport {
  process: string;
  /** Total die area, mm². */
  areaMM2: number;
  coreMM2: number;
  sramMM2: number;
  padsMM2: number;
  xinsMM2: number;
  regsMM2: number;
  pinsIn: number;
  pinsOut: number;
  pinCount: number;
  memWords: number;
  memKiB: number;
  extensions: number;
  regs: number;
  /** Mean declared latency of the extension pack, cycles. */
  avgLatency: number;
  /** Mean declared energy per extension op, nJ. */
  avgOpEnergy: number;
  /** EU-style energy label: A+++ … E (or "A" for extension-less chips). */
  energyClass: string;
  /** 0..100 design-complexity index. */
  complexity: number;
  gslLines: number;
}

export type TestVector = CheckedVector;

export interface VectorResult {
  vector: TestVector;
  pass: boolean;
  expected: string;
  got: string;
}

/* ========================================================================== *
 *  The artifact (GAF-1 — GSIC Artifact Format)
 * ========================================================================== */

export interface GafChipManifest {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  pinsInCount: number;
  pinsOutCount: number;
  banksIn: { name: string; count: number }[];
  banksOut: { name: string; count: number }[];
  memWords: number;
  regs: { name: string; width: number; init: number }[];
  xins: { name: string; slot: number; operands: string[]; cycles: number; energy: number; doc: string | null }[];
}

export interface GafArtifact {
  gsa: {
    format: string;
    tool: string;
    authors: string[];
    license: string;
    created: string;
  };
  chip: GafChipManifest;
  source: string;
  vectors: TestVector[];
  resources: ResourceReport;
  lint: LintFinding[];
  lineage: { parent: string | null; note: string };
  integrity: {
    algorithm: string;
    payloadHash: string;
    artifactId: string;
  };
}

/* ========================================================================== *
 *  Canonical JSON + hashing
 * ========================================================================== */

/** Deterministic JSON: keys sorted recursively, no whitespace. */
export function canonicalJson(v: unknown): string {
  if (v === null || v === undefined) return "null";
  if (typeof v !== "object") return JSON.stringify(v);
  if (Array.isArray(v)) return "[" + v.map(canonicalJson).join(",") + "]";
  const obj = v as Record<string, unknown>;
  const keys = Object.keys(obj).filter((k) => obj[k] !== undefined).sort();
  return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonicalJson(obj[k])).join(",") + "}";
}

/** The hashed content of an artifact — everything that IS the chip. */
function payloadOf(a: Pick<GafArtifact, "chip" | "source" | "vectors" | "resources" | "lint">): unknown {
  return {
    format: GAF_FORMAT,
    chip: a.chip,
    source: a.source,
    vectors: a.vectors,
    resources: a.resources,
    lint: a.lint,
  };
}

/** Artifact ID: NAME@hhhhhhhh — human-readable, content-addressed. */
export function artifactIdOf(name: string, payloadHash: string): string {
  return `${name}@${shortHash(payloadHash)}`;
}

/* ========================================================================== *
 *  Stage 2 — LINT (design-rule checks; "DRC-lite")
 * ========================================================================== */

export function lintChip(c: CheckedChip, source: string): LintFinding[] {
  const out: LintFinding[] = [];
  const lines = source.split("\n").length;

  if (c.vectors.length === 0) {
    out.push({
      severity: "warn",
      code: "F001",
      message: `Uncertified chip — no self-test vectors. Add a 'vectors { … }' block so the artifact can prove itself anywhere.`,
    });
  }

  for (const x of c.xins) {
    if (x.cycles > 32) {
      out.push({
        severity: "warn",
        code: "F002",
        message: `Slow extension ${x.name} (${x.cycles} cycles). Consider splitting the work or raising the declared budget consciously.`,
      });
    }
    if (x.energy > 16) {
      out.push({
        severity: "warn",
        code: "F003",
        message: `Thirsty extension ${x.name} (${x.energy} nJ per op). The EREG ledger records every nano-joule — spend them wisely.`,
      });
    }
  }

  if (c.memWords >= 16384) {
    out.push({
      severity: "info",
      code: "F004",
      message: `Largest cloud die (16384 words / 64 KiB) selected.`,
    });
  }

  if (c.pinsInCount === 0) {
    out.push({ severity: "warn", code: "F005", message: `No input pins — this chip cannot hear the physical world.` });
  }
  if (c.pinsOutCount === 0) {
    out.push({ severity: "warn", code: "F006", message: `No output pins — this chip cannot answer the physical world.` });
  }

  if (c.version.startsWith("0.")) {
    out.push({ severity: "info", code: "F007", message: `Pre-release silicon (v${c.version}).` });
  }

  if (c.desc.trim().length < 20) {
    out.push({
      severity: "warn",
      code: "F008",
      message: `Thin description (${c.desc.trim().length} chars). A datasheet-quality description helps your chip travel.`,
    });
  }

  out.push({
    severity: "info",
    code: "F009",
    message: `${lines} lines of GSL · ${c.xins.length} extensions · ${c.regs.length} chip registers · ${c.vectors.length} vectors.`,
  });

  return out;
}

/* ========================================================================== *
 *  Stage 3 — RESOURCES (the CLOUD-180 virtual process)
 * ========================================================================== */

/** Area model (mm²), deterministic and documented in docs/GAF-ARTIFACT.md. */
export function areaOf(c: CheckedChip): {
  core: number; sram: number; pads: number; xins: number; regs: number; total: number;
} {
  const core = 1.2;                                   // AISC-1 core
  const sram = c.memWords * (4.0 / 16384);            // 64 KiB → 4.00 mm²
  const pads = (c.pinsInCount + c.pinsOutCount) * 0.008;
  const xins = c.xins.length * 0.12;                  // each extension block
  const regs = c.regs.length * 0.015;
  const total = core + sram + pads + xins + regs;
  const r3 = (v: number) => Math.round(v * 1000) / 1000;
  return {
    core: r3(core), sram: r3(sram), pads: r3(pads), xins: r3(xins), regs: r3(regs), total: r3(total),
  };
}

/** EU-style energy label from mean extension energy per op. */
export function energyClassOf(c: CheckedChip): { avgOpEnergy: number; avgLatency: number; cls: string } {
  if (c.xins.length === 0) return { avgOpEnergy: 0, avgLatency: 1, cls: "A" };
  const e = c.xins.reduce((s, x) => s + x.energy, 0) / c.xins.length;
  const l = c.xins.reduce((s, x) => s + x.cycles, 0) / c.xins.length;
  const avg = Math.round(e * 100) / 100;
  const lat = Math.round(l * 100) / 100;
  const cls =
    e <= 1 ? "A+++" :
    e <= 2 ? "A++" :
    e <= 4 ? "A+" :
    e <= 8 ? "A" :
    e <= 16 ? "B" :
    e <= 32 ? "C" :
    e <= 64 ? "D" : "E";
  return { avgOpEnergy: avg, avgLatency: lat, cls };
}

export function resourcesOf(c: CheckedChip, source: string): ResourceReport {
  const area = areaOf(c);
  const energy = energyClassOf(c);
  const lines = source.split("\n").length;
  const complexity = Math.max(0, Math.min(100, Math.round(
    c.xins.length * 6 +
    c.regs.length * 2.5 +
    (c.pinsInCount + c.pinsOutCount) * 0.4 +
    c.memWords / 2048 +
    lines * 0.05
  )));
  return {
    process: VIRTUAL_PROCESS,
    areaMM2: area.total,
    coreMM2: area.core,
    sramMM2: area.sram,
    padsMM2: area.pads,
    xinsMM2: area.xins,
    regsMM2: area.regs,
    pinsIn: c.pinsInCount,
    pinsOut: c.pinsOutCount,
    pinCount: c.pinsInCount + c.pinsOutCount,
    memWords: c.memWords,
    memKiB: c.memWords * 4 / 1024,
    extensions: c.xins.length,
    regs: c.regs.length,
    avgLatency: energy.avgLatency,
    avgOpEnergy: energy.avgOpEnergy,
    energyClass: energy.cls,
    complexity,
    gslLines: lines,
  };
}

/* ========================================================================== *
 *  Stage 4 — VECTORS (self-certification)
 * ========================================================================== */

/**
 * Run one vector: execute a single XINS instruction with (rd=R3, rs=R1, rt=R2)
 * on a fresh machine, then compare rd (or the fault).
 *
 * Encoding follows the assembler's X format:
 *   (0x70 << 24) | (slot << 20) | (rd << 16) | (rs << 12) | (rt << 8)
 */
function xinsWord(slot: number, rd: number, rs: number, rt: number): number {
  return ((0x70 << 24) | (slot << 20) | (rd << 16) | (rs << 12) | (rt << 8)) | 0;
}

export function runVectors(chip: ChipDefinition, vectors: TestVector[]): VectorResult[] {
  const out: VectorResult[] = [];
  for (const v of vectors) {
    const m = new Machine(chip);
    m.load([xinsWord(v.slot, 3, 1, 2)]);
    m.regs[1] = v.rs | 0;
    m.regs[2] = v.rt | 0;
    m.step();

    if (v.expectFault) {
      const pass = m.state === "fault";
      out.push({
        vector: v,
        pass,
        expected: "FAULT",
        got: m.state === "fault" ? `FAULT (${m.fault})` : `rd ${m.regs[3] | 0}`,
      });
    } else {
      const exp = (v.expect ?? 0) | 0;
      const gotVal = m.state === "fault" ? null : m.regs[3] | 0;
      const pass = gotVal !== null && gotVal === exp;
      out.push({
        vector: v,
        pass,
        expected: String(exp),
        got: m.state === "fault" ? `FAULT (${m.fault})` : String(gotVal),
      });
    }
  }
  return out;
}

/* ========================================================================== *
 *  Stage 5 — SIGN (the artifact is born)
 * ========================================================================== */

function manifestOf(c: CheckedChip): GafChipManifest {
  return {
    name: c.name,
    version: c.version,
    vendor: c.vendor,
    desc: c.desc,
    pinsInCount: c.pinsInCount,
    pinsOutCount: c.pinsOutCount,
    banksIn: c.banksIn,
    banksOut: c.banksOut,
    memWords: c.memWords,
    regs: c.regs,
    xins: c.xins.map((x) => ({
      name: x.name, slot: x.slot, operands: x.operands, cycles: x.cycles, energy: x.energy, doc: x.doc,
    })),
  };
}

export function buildArtifact(
  checked: CheckedChip,
  source: string,
  lint: LintFinding[],
  resources: ResourceReport,
  parent: string | null,
  created: string,
): GafArtifact {
  const payload = payloadOf({ chip: manifestOf(checked), source, vectors: checked.vectors, resources, lint });
  const payloadHash = sha256Hex(canonicalJson(payload));
  return {
    gsa: { format: GAF_FORMAT, tool: FABRIC_TOOL, authors: [...GAF_AUTHORS], license: GAF_LICENSE, created },
    chip: manifestOf(checked),
    source,
    vectors: checked.vectors,
    resources,
    lint,
    lineage: { parent, note: "Fork lineage — the artifact this chip was edited from. Recorded outside the content hash." },
    integrity: { algorithm: HASH_ALGORITHM, payloadHash, artifactId: artifactIdOf(checked.name, payloadHash) },
  };
}

/* ========================================================================== *
 *  The pipeline
 * ========================================================================== */

export interface FabricateResult {
  ok: boolean;
  stage: "parse" | "lint" | "vectors" | "done";
  errors: GslError[];
  lint: LintFinding[];
  resources: ResourceReport | null;
  vectorResults: VectorResult[];
  artifact: GafArtifact | null;
  chip: ChipDefinition | null;
}

export function fabricate(
  source: string,
  opts: { parent?: string | null; created?: string } = {},
): FabricateResult {
  /* Stage 1 — PARSE (the full GSL toolchain) */
  const r = compileGsl(source);
  if (!r.ok || !r.chip || !r.checked) {
    return {
      ok: false, stage: "parse", errors: r.errors, lint: [], resources: null,
      vectorResults: [], artifact: null, chip: r.chip ?? null,
    };
  }
  const c = r.checked;

  /* Stage 2 — LINT */
  const lint = lintChip(c, source);
  const resources = resourcesOf(c, source);
  if (lint.some((f) => f.severity === "error")) {
    return { ok: false, stage: "lint", errors: [], lint, resources, vectorResults: [], artifact: null, chip: r.chip };
  }

  /* Stage 3 — RESOURCES (computed above, carried into the artifact) */

  /* Stage 4 — VECTORS (self-certification must pass to ship) */
  const vectorResults = runVectors(r.chip, c.vectors);
  if (vectorResults.some((v) => !v.pass)) {
    return { ok: false, stage: "vectors", errors: [], lint, resources, vectorResults, artifact: null, chip: r.chip };
  }

  /* Stage 5 — SIGN */
  const created = opts.created ?? new Date().toISOString();
  const artifact = buildArtifact(c, source, lint, resources, opts.parent ?? null, created);
  return { ok: true, stage: "done", errors: [], lint, resources, vectorResults, artifact, chip: r.chip };
}

/* ========================================================================== *
 *  Serialization · parsing · certification
 * ========================================================================== */

export function serializeArtifact(a: GafArtifact): string {
  return JSON.stringify(a, null, 2) + "\n";
}

export interface ParsedArtifact {
  ok: boolean;
  artifact?: GafArtifact;
  error?: string;
}

/** Structural parse of a .gsa file. Integrity is checked separately. */
export function parseArtifact(text: string): ParsedArtifact {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON — a .gsa artifact must be a GAF-1 JSON document." };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Artifact must be a JSON object." };
  const a = raw as Partial<GafArtifact> & Record<string, unknown>;

  if (!a.gsa || typeof a.gsa !== "object" || a.gsa.format !== GAF_FORMAT) {
    return { ok: false, error: `Missing gsa.format "${GAF_FORMAT}" — this is not a GSIC artifact.` };
  }
  if (!a.chip || typeof a.chip.name !== "string") return { ok: false, error: "Missing chip manifest." };
  if (typeof a.source !== "string") return { ok: false, error: "Missing embedded GSL source." };
  if (!a.integrity || typeof a.integrity.payloadHash !== "string") return { ok: false, error: "Missing integrity block." };
  if (!Array.isArray(a.vectors)) a.vectors = [];
  if (!Array.isArray(a.lint)) a.lint = [];
  if (!a.resources) return { ok: false, error: "Missing resource report." };
  if (!a.lineage) a.lineage = { parent: null, note: "" };

  return { ok: true, artifact: a as GafArtifact };
}

export interface CertResult {
  /** True when the recomputed content hash matches the embedded one. */
  integrityOk: boolean;
  recomputedHash: string;
  embeddedHash: string;
  artifactId: string;
  /** True when every embedded vector passes on a fresh machine. */
  certified: boolean;
  results: VectorResult[];
  /** Set when the embedded source no longer compiles (implies tampering). */
  compileError?: string;
}

/**
 * Certify an artifact on import:
 *   1. recompute the content hash — tamper detection;
 *   2. recompile the embedded source — the manifest must be real;
 *   3. re-run every embedded vector — the chip must prove itself.
 */
export function certifyArtifact(a: GafArtifact): CertResult {
  const payload = payloadOf(a);
  const recomputedHash = sha256Hex(canonicalJson(payload));
  const integrityOk = recomputedHash === a.integrity.payloadHash;
  const artifactId = artifactIdOf(a.chip.name, recomputedHash);

  const r = compileGsl(a.source);
  if (!r.ok || !r.chip) {
    return {
      integrityOk,
      recomputedHash,
      embeddedHash: a.integrity.payloadHash,
      artifactId,
      certified: false,
      results: [],
      compileError: r.errors[0] ? `line ${r.errors[0].line}: ${r.errors[0].message}` : "unknown error",
    };
  }

  const results = runVectors(r.chip, a.vectors);
  return {
    integrityOk,
    recomputedHash,
    embeddedHash: a.integrity.payloadHash,
    artifactId,
    certified: results.every((v) => v.pass),
    results,
  };
}

/* ========================================================================== *
 *  Die map — the floorplan (deterministic, testable)
 * ========================================================================== */

export interface DieBlock {
  x: number; y: number; w: number; h: number;
  label: string;
  sub: string;
  kind: "core" | "sram" | "xins" | "regs";
}

export interface DiePad {
  x: number; y: number; size: number;
  label: string;
  bankIndex: number;
  dir: "in" | "out";
  index: number;
}

export interface DieLayout {
  width: number;
  height: number;
  blocks: DieBlock[];
  padsIn: DiePad[];
  padsOut: DiePad[];
  title: string;
  artifactId: string;
  energyClass: string;
}

/**
 * Deterministic floorplan of the artifact on the CLOUD-180 process.
 * Same artifact → same picture, forever. Blocks are area-annotated; pins
 * render as a pad ring colored by bank.
 */
export function layoutDie(a: GafArtifact): DieLayout {
  const W = 480;
  const H = 360;
  const inner = { x: 60, y: 66, w: 360, h: 246 };
  const blocks: DieBlock[] = [];
  const res = a.resources;

  /* left column — core (+ register file) */
  const leftW = 148;
  const coreH = Math.max(64, Math.min(120, Math.round(70 + res.complexity * 0.5)));
  blocks.push({
    x: inner.x, y: inner.y, w: leftW, h: coreH,
    label: "AISC-1 CORE", sub: `${res.complexity}/100 complexity`, kind: "core",
  });
  let y = inner.y + coreH + 8;
  if (res.regs > 0) {
    const regsH = Math.max(26, Math.min(inner.y + inner.h - y, 20 + res.regs * 7));
    blocks.push({
      x: inner.x, y, w: leftW, h: regsH,
      label: "REGFILE", sub: `${res.regs} chip regs · ${res.regs ? a.chip.regs.slice(0, 3).map((r) => r.name).join(" ") : ""}`, kind: "regs",
    });
    y += regsH + 8;
  }

  /* right column — SRAM (area-proportional) + XINS blocks */
  const rightX = inner.x + leftW + 10;
  const rightW = inner.w - leftW - 10;
  const nXins = res.extensions;
  const xinsMin = nXins > 0 ? Math.max(12, Math.min(30, Math.floor((inner.h - 56) / Math.max(1, nXins)))) : 0;
  const sramShare = res.sramMM2 / Math.max(0.001, res.sramMM2 + res.xinsMM2 + 0.8);
  let sramH = Math.round(inner.h * sramShare);
  sramH = Math.max(44, Math.min(inner.h - (nXins > 0 ? nXins * xinsMin + 8 : 0), sramH));
  blocks.push({
    x: rightX, y: inner.y, w: rightW, h: sramH,
    label: "SRAM", sub: `${res.memKiB.toFixed(0)} KiB · ${res.sramMM2.toFixed(2)} mm²`, kind: "sram",
  });
  y = inner.y + sramH + 8;
  if (nXins > 0) {
    const avail = inner.y + inner.h - y;
    const each = Math.max(12, Math.floor(avail / nXins));
    for (const x of a.chip.xins) {
      blocks.push({
        x: rightX, y, w: rightW, h: each - 4,
        label: `X${x.slot} ${x.name}`, sub: `${x.cycles} cy · ${x.energy} nJ`, kind: "xins",
      });
      y += each;
    }
  }

  /* pad ring — in on the left edge, out on the right edge */
  const padsIn: DiePad[] = [];
  const padsOut: DiePad[] = [];
  const padSpan = (count: number): { size: number; step: number } => {
    const size = Math.max(5, Math.min(12, Math.floor((inner.h - 8) / Math.max(1, count))));
    const step = count > 0 ? (inner.h - size) / count : 0;
    return { size, step };
  };
  const geomIn = padSpan(res.pinsIn);
  let bankIdx = 0;
  let consumed = 0;
  for (const bank of a.chip.banksIn) {
    for (let i = 0; i < bank.count; i++) {
      padsIn.push({
        x: 22, y: inner.y + consumed * geomIn.step + geomIn.size / 2,
        size: geomIn.size, label: `IN${consumed}`, bankIndex: bankIdx, dir: "in", index: consumed,
      });
      consumed++;
    }
    bankIdx++;
  }
  const geomOut = padSpan(res.pinsOut);
  bankIdx = 0;
  consumed = 0;
  for (const bank of a.chip.banksOut) {
    for (let i = 0; i < bank.count; i++) {
      padsOut.push({
        x: W - 22 - geomOut.size, y: inner.y + consumed * geomOut.step + geomOut.size / 2,
        size: geomOut.size, label: `OUT${consumed}`, bankIndex: bankIdx, dir: "out", index: consumed,
      });
      consumed++;
    }
    bankIdx++;
  }

  return {
    width: W,
    height: H,
    blocks,
    padsIn,
    padsOut,
    title: `${a.chip.name} v${a.chip.version}`,
    artifactId: a.integrity.artifactId,
    energyClass: a.resources.energyClass,
  };
}
