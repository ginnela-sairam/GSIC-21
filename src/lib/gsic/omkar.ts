/**
 * ============================================================================
 *  GSIC-21 · OMKAR-1 — THE UNIVERSAL BLOCK RUNTIME (GUBR-1)
 *  Iteration 21 "OMKAR" — the Ultimate Release
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  THE LAST END CARD
 *  ------------------
 *  TEJAS (Iteration 5) gave the GPU its end card: a fabric whose shape is
 *  the kernel. OMKAR gives the CHIP its end card:
 *
 *      ANY CHIP IS A GRAPH.  ANY GRAPH IS A FILE.  ANY FILE RUNS.
 *
 *  A chip class — an M3-class hybrid, an M5-class projection, a many-lane
 *  SIMT archetype, a neural engine, a DSP, a two-core in-order part, a
 *  microcontroller, or a chip nobody has built yet — is described as a
 *  GSIC-UBR-1 block graph: CORE blocks (real AISC-1 machines with a clock
 *  ratio and an energy class), ENGINE blocks (the TEJAS fabric, the MANAS
 *  tensor engine, or a user-defined custom block), a banked shared memory,
 *  and an interconnect with a declared latency and bandwidth.
 *
 *  The runtime is one deterministic clock:
 *    · every tick, every core executes `clock` instructions, in index order;
 *    · cores talk through MAILBOXES whose delivery obeys the declared link
 *      latency and bandwidth — the schedule is fixed, so the answer is fixed;
 *    · engines are fired through one uniform MMIO door (NCFG/NIN/NOUT/NFIRE)
 *      and the firing core is stalled for the engine's honest tick cost;
 *    · DMA moves words at the declared bandwidth, with the declared latency;
 *    · the chip is ON for every tick it runs: idle energy is charged per
 *      block, so a 10-core M5-class part is honestly wasteful on a job an
 *      MCU could do — and honestly faster on a job with real parallelism.
 *
 *  THE UNIVERSAL TWIN PROOF (the headline): one program, every chip class,
 *  SAME ANSWER. The observable result — exit codes, spoken bytes, published
 *  shared words — is hashed into one resultHash; across topologies the hash
 *  is identical while ticks and energy differ. Topology-independent
 *  determinism is what a GPU cannot promise; here it is a test.
 *
 *  BACKWARD COMPATIBILITY, PROVEN: a shipped GSIC-SYSTEM-1 profile compiles
 *  to a graph with the legacy SYSTEM-1 map, and the OMKAR runtime reproduces
 *  the CompositeMachine run — per core (cycles, energy, exit, TX, registers)
 *  AND the system cycle count, bit for bit. The chip classes you already ran
 *  run unchanged.
 *
 *  HONESTY NOTE: every class is a clean-room educational model of a public
 *  design archetype executing the open AISC-1 ISA — no proprietary RTL,
 *  microcode or ISA encodings. "M3-class" names a public topology the way
 *  "IBM-PC-compatible" once did.
 * ============================================================================
 */

import { Machine } from "./simulator";
import { pragatiG1 } from "./isa-spec";
import { assemble } from "./assembler";
import { TejasFabric, type TejasConfig } from "./tejas";
import { compileGFlow, GFLOW_KERNELS } from "./gflow";
import { buildModel, forward, engineReport, initSeeded, type LayerSpec, type TensorModel } from "./tensor";
import { sha256Hex } from "./sha256";
import { CompositeMachine, FAB_MMIO, FAB_WINDOW, type SystemProfileDef } from "./composite";
import { SYSTEM_PROFILES } from "./profiles";
import { heteroMatmulDemo, uniprocMatmulDemo, mcuCounterDemo } from "./system-programs";

/* ========================================================================== *
 *  Stamps, limits, the frozen cost table and the frozen error catalog
 * ========================================================================== */

export const OMKAR_VERSION = "OMKAR-1 v1.0";
export const UBR_FORMAT = "GSIC-UBR-1";
export const UBR_TOOL = "GSIC-21 OMKAR 1.0";
export const UBR_PROCESS = "CLOUD-180-UBR";

/** The width of the system MMIO window (UBR-1 map). Legacy SYSTEM-1 = 16. */
export const UBR_WINDOW = 32;
export const CORE_SPACE = 16384;

export const UBR_LIMITS = {
  maxCores: 32,
  maxEngines: 8,
  maxBlocks: 40,
  maxTicks: 2_000_000,
  mailboxDepth: Infinity, // OMKAR-1 v1.0: unbounded — stated, not hidden
} as const;

/**
 * The declared cost table of the OMKAR-1 runtime (CLOUD-180-UBR).
 * Every number here is law: the same graph + the same programs produce the
 * same ticks and the same nanojoules on every conformant runtime.
 */
export const UBR_COST = {
  /** A powered core idles at this rate per system tick (× energyScale). */
  coreIdleNj: 0.05,
  /** A powered engine block idles at this rate per system tick. */
  engineIdleNj: 0.3,
  /** A shared-memory bank idles at this rate per system tick. */
  bankIdleNj: 0.01,
  /** Moving one word through the DMA engine. */
  dmaWordNj: 0.15,
  /** Sending one mailbox word across the interconnect. */
  messageNj: 0.4,
  /** Default cycles-per-tick of each engine class. */
  fabricClock: 4,
  tensorClock: 2,
  customClock: 2,
} as const;

export const UBR_ERRORS: Record<string, string> = {
  "OMK-E01": "The document format must be \"GSIC-UBR-1\".",
  "OMK-E02": "The graph id must be kebab-case, 2..32 characters.",
  "OMK-E03": "The graph needs a name (2..64 characters).",
  "OMK-E04": "A chip needs at least one CORE block.",
  "OMK-E05": "Block ids must be unique.",
  "OMK-E06": "Unknown block kind — OMKAR-1 knows core, fabric, tensor, custom.",
  "OMK-E07": "A core's clock (instructions per tick) must be an integer 1..8.",
  "OMK-E08": "A core's energyScale must be a number in (0, 10].",
  "OMK-E09": "shared.words must be an integer 64..12272 and the system window must fit the 16384-word core space.",
  "OMK-E10": "Invalid engine geometry (fabric rows/cols 2..16 and known kernels; tensor layers valid; custom op known with valid parameters).",
  "OMK-E11": "Invalid link: both ends must name cores, no self-loop, latency 0..64.",
  "OMK-E12": "OMKAR-1 limits exceeded (32 cores, 8 engines, 40 blocks).",
  "OMK-E13": "shared.banks must be an integer 1..16; interconnect latency 0..64, bandwidth 1..64.",
  "OMK-E14": "The system map must be \"UBR-1\" or \"SYSTEM-1\".",
};

export class OmkError extends Error {
  constructor(public readonly code: string, message?: string) {
    super(`${code}: ${message ?? UBR_ERRORS[code] ?? "unknown error"}`);
    this.name = "OmkError";
  }
}

/* ========================================================================== *
 *  The graph format — "any chip is a file"
 * ========================================================================== */

export type BlockKind = "core" | "fabric" | "tensor" | "custom";
export type CoreRole = "P" | "E" | "I" | "L"; // performance · efficiency · in-order · lane
export type SystemMapKind = "UBR-1" | "SYSTEM-1";

export interface CoreBlock {
  id: string;
  kind: "core";
  label?: string;
  /** Instructions retired per system tick (1..8). */
  clock: number;
  /** Energy class multiplier applied to the core's EREG. */
  energyScale: number;
  /** Design role — cosmetic, declared honestly. */
  role?: CoreRole;
}

export interface FabricBlock {
  id: string;
  kind: "fabric";
  label?: string;
  rows: number;
  cols: number;
  /** GFlow kernels from the open library, in engine-table order. */
  kernels: string[];
  /** Fabric cycles per system tick. */
  clock?: number;
}

export interface TensorLayer {
  kind: "dense" | "softmax";
  in?: number;
  out?: number;
  act?: "relu" | "tanh" | "sigmoid" | "none";
}

export interface TensorBlock {
  id: string;
  kind: "tensor";
  label?: string;
  layers: TensorLayer[];
  /** Deterministic weight seed — the model is content, not a download. */
  seed: number;
  clock?: number;
}

export type CustomOp = "conv1d" | "map" | "reduce";

export interface CustomBlock {
  id: string;
  kind: "custom";
  label?: string;
  op: CustomOp;
  /** conv1d: tap count (1..32). */
  taps?: number;
  /** map: y = a*x + b. */
  a?: number;
  b?: number;
  clock?: number;
}

export type BlockDef = CoreBlock | FabricBlock | TensorBlock | CustomBlock;

export interface LinkDef {
  from: string;
  to: string;
  /** Delivery latency in system ticks (0..64). */
  latency: number;
}

export interface ChipGraph {
  format: typeof UBR_FORMAT;
  id: string;
  name: string;
  /** Compatibility class label — the public archetype this graph models. */
  compatibility: string;
  desc: string;
  process: string;
  /** Which MMIO map the cores see. */
  map: SystemMapKind;
  blocks: BlockDef[];
  /** Per-pair mailbox latency overrides (default: interconnect.latency). */
  links: LinkDef[];
  shared: { words: number; banks: number };
  interconnect: { latency: number; bandwidth: number };
  notes: string[];
}

/* ========================================================================== *
 *  The UBR-1 MMIO map (offsets from sharedBase; data follows the window)
 * ========================================================================== */

export const UBR_MMIO = {
  COREID: 0,   // RO  this core's index in the graph
  NCORES: 1,   // RO  number of cores on the chip
  MBSTAT: 2,   // RO  delivered messages waiting in my mailbox
  MBRX: 3,     // RO  pop the oldest delivered message (0 if empty)
  MBDST: 4,    // WO  destination core index for the next MBTX
  MBTX: 5,     // WO  write → enqueue one word to the destination's mailbox
  MBSENT: 6,   // RO  messages I have sent
  DMASRC: 7,   // WO  shared-memory source address (absolute)
  DMADST: 8,   // WO  shared-memory destination address (absolute)
  DMALEN: 9,   // WO  write n → fire an n-word DMA copy (stalls this core)
  DMACYC: 10,  // RO  ticks of the last DMA
  DMAERG: 11,  // RO  total DMA energy, nJ × 100
  NSTAT: 12,   // RO  0 idle · 2 done · 3 fault
  NCFG: 13,    // WO  engine-table index to configure
  NIN: 14,     // WO  input address (shared memory, absolute)
  NOUT: 15,    // WO  output address (shared memory, absolute)
  NLEN: 16,    // WO  input length in words (custom ops)
  NFIRE: 17,   // WO  write 1 → fire the configured engine (stalls this core)
  NCYC: 18,    // RO  engine cycles of the last run
  NERG: 19,    // RO  engine energy of the last run, nJ × 100
  NFIR: 20,    // RO  work units of the last run (PE firings / MACs / taps)
  NRUNS: 21,   // RO  total engine runs
  NTOTCYC: 22, // RO  total engine cycles
  CLK: 23,     // RO  the system tick counter — deterministic time
} as const;

/* ========================================================================== *
 *  Canonical form and identity — IDENTITY IS CONTENT
 * ========================================================================== */

function canonical(v: unknown): string {
  if (Array.isArray(v)) return "[" + v.map(canonical).join(",") + "]";
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    const keys = Object.keys(o)
      .filter((k) => o[k] !== undefined && o[k] !== null)
      .sort();
    return "{" + keys.map((k) => JSON.stringify(k) + ":" + canonical(o[k])).join(",") + "}";
  }
  return JSON.stringify(v);
}

/** Normalize a graph: drop absent optional fields so canonical form is stable. */
export function normalizeGraph(g: ChipGraph): ChipGraph {
  const clean = <T extends Record<string, unknown>>(o: T): T => {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o)) if (v !== undefined) out[k] = v;
    return out as T;
  };
  return {
    format: UBR_FORMAT,
    id: g.id,
    name: g.name,
    compatibility: g.compatibility,
    desc: g.desc,
    process: g.process,
    map: g.map ?? "UBR-1",
    blocks: g.blocks.map((b) => {
      const base = { id: b.id, kind: b.kind, label: b.label };
      if (b.kind === "core") return clean({ ...base, kind: "core", clock: b.clock, energyScale: b.energyScale, role: b.role });
      if (b.kind === "fabric") return clean({ ...base, kind: "fabric", rows: b.rows, cols: b.cols, kernels: [...b.kernels], clock: b.clock });
      if (b.kind === "tensor") return clean({ ...base, kind: "tensor", layers: b.layers, seed: b.seed, clock: b.clock });
      return clean({ ...base, kind: "custom", op: b.op, taps: b.taps, a: b.a, b: b.b, clock: b.clock });
    }) as BlockDef[],
    links: g.links.map((l) => ({ from: l.from, to: l.to, latency: l.latency })),
    shared: { words: g.shared.words, banks: g.shared.banks },
    interconnect: { latency: g.interconnect.latency, bandwidth: g.interconnect.bandwidth },
    notes: [...g.notes],
  };
}

/** The identity of a chip class: SHA-256 over the canonical graph. */
export function chipHashOf(g: ChipGraph): string {
  return sha256Hex(`${UBR_FORMAT}\n${canonical(normalizeGraph(g))}`);
}

export function canonicalGraph(g: ChipGraph): string {
  return canonical(normalizeGraph(g));
}

export function serializeGraph(g: ChipGraph): string {
  const n = normalizeGraph(g);
  const ordered = {
    format: n.format,
    id: n.id,
    name: n.name,
    compatibility: n.compatibility,
    desc: n.desc,
    process: n.process,
    map: n.map,
    blocks: n.blocks,
    links: n.links,
    shared: n.shared,
    interconnect: n.interconnect,
    notes: n.notes,
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}

/* ========================================================================== *
 *  Validation — the graph must be a chip before it can run
 * ========================================================================== */

export interface GraphIssue {
  code: string;
  message: string;
}

export interface GraphParseResult {
  ok: boolean;
  errors: GraphIssue[];
  graph?: ChipGraph;
  hash?: string;
}

const KERNEL_IDS = new Set(GFLOW_KERNELS.map((k) => k.id));

function isInt(v: unknown): v is number {
  return typeof v === "number" && Number.isInteger(v);
}

export function validateGraph(raw: unknown): GraphIssue[] {
  const issues: GraphIssue[] = [];
  const push = (code: string, detail?: string) =>
    issues.push({ code, message: detail ? `${UBR_ERRORS[code]} (${detail})` : UBR_ERRORS[code] });
  if (!raw || typeof raw !== "object") {
    push("OMK-E01");
    return issues;
  }
  const g = raw as Partial<ChipGraph>;
  if (g.format !== UBR_FORMAT) push("OMK-E01", `got ${JSON.stringify(g.format)}`);
  if (typeof g.id !== "string" || !/^[a-z0-9-]{2,32}$/.test(g.id)) push("OMK-E02");
  if (typeof g.name !== "string" || g.name.length < 2 || g.name.length > 64) push("OMK-E03");
  if (g.map !== undefined && g.map !== "UBR-1" && g.map !== "SYSTEM-1") push("OMK-E14");
  const blocks = Array.isArray(g.blocks) ? g.blocks : [];
  if (!Array.isArray(g.blocks) || blocks.length === 0) push("OMK-E04");
  if (blocks.length > UBR_LIMITS.maxBlocks) push("OMK-E12", `${blocks.length} blocks`);
  const ids = new Set<string>();
  const coreIds = new Set<string>();
  let cores = 0;
  let engines = 0;
  for (const b of blocks as Partial<BlockDef>[]) {
    const id = typeof b.id === "string" ? b.id : "";
    if (!id || !/^[a-z0-9-]{2,32}$/.test(id)) push("OMK-E02", `block id ${JSON.stringify(b.id)}`);
    if (ids.has(id)) push("OMK-E05", id);
    ids.add(id);
    if (b.kind === "core") {
      cores++;
      coreIds.add(id);
      if (!isInt(b.clock) || b.clock < 1 || b.clock > 8) push("OMK-E07", `${id}: clock=${b.clock}`);
      if (typeof b.energyScale !== "number" || b.energyScale <= 0 || b.energyScale > 10) push("OMK-E08", `${id}`);
    } else if (b.kind === "fabric") {
      engines++;
      if (!isInt(b.rows) || b.rows < 2 || b.rows > 16 || !isInt(b.cols) || b.cols < 2 || b.cols > 16) push("OMK-E10", `${id}: geometry ${b.rows}×${b.cols}`);
      if (!Array.isArray(b.kernels) || b.kernels.length === 0 || !b.kernels.every((k) => KERNEL_IDS.has(k))) {
        push("OMK-E10", `${id}: kernels must be open GFlow library ids`);
      }
    } else if (b.kind === "tensor") {
      engines++;
      const layers = Array.isArray(b.layers) ? b.layers : [];
      if (layers.length === 0 || layers.length > 8) push("OMK-E10", `${id}: 1..8 layers`);
      let prev: number | null = null;
      layers.forEach((l, i) => {
        if (!l || (l.kind !== "dense" && l.kind !== "softmax")) return push("OMK-E10", `${id}: layer ${i}`);
        if (l.kind === "softmax") {
          if (i !== layers.length - 1) push("OMK-E10", `${id}: softmax must be final`);
          return;
        }
        const act = l.act ?? "none";
        if (!isInt(l.in) || !isInt(l.out) || l.in < 1 || l.in > 1024 || l.out < 1 || l.out > 1024) push("OMK-E10", `${id}: layer ${i} dims`);
        if (prev !== null && l.in !== prev) push("OMK-E10", `${id}: layer ${i} in ${l.in} ≠ previous out ${prev}`);
        if (!["relu", "tanh", "sigmoid", "none"].includes(act)) push("OMK-E10", `${id}: activation ${act}`);
        prev = l.out ?? null;
      });
      if (!isInt(b.seed)) push("OMK-E10", `${id}: seed must be an integer`);
    } else if (b.kind === "custom") {
      engines++;
      if (b.op !== "conv1d" && b.op !== "map" && b.op !== "reduce") push("OMK-E10", `${id}: op ${b.op}`);
      if (b.op === "conv1d" && (!isInt(b.taps) || b.taps < 1 || b.taps > 32)) push("OMK-E10", `${id}: taps 1..32`);
      if (b.op === "map" && (typeof b.a !== "number" || typeof b.b !== "number")) push("OMK-E10", `${id}: map needs a and b`);
    } else {
      push("OMK-E06", `${id}: ${String(b.kind)}`);
    }
  }
  if (cores === 0) push("OMK-E04");
  if (cores > UBR_LIMITS.maxCores) push("OMK-E12", `${cores} cores`);
  if (engines > UBR_LIMITS.maxEngines) push("OMK-E12", `${engines} engines`);
  const words = g.shared?.words;
  if (!isInt(words) || words < 64 || words > 12272) push("OMK-E09");
  if (!isInt(g.shared?.banks) || (g.shared?.banks ?? 0) < 1 || (g.shared?.banks ?? 0) > 16) push("OMK-E13", `banks=${g.shared?.banks}`);
  if (g.map !== "SYSTEM-1" && isInt(words)) {
    const base = CORE_SPACE - UBR_WINDOW - words;
    if (base < 256) push("OMK-E09", `window would leave only ${base} words of private space`);
  }
  const ic = g.interconnect;
  if (!ic || !isInt(ic.latency) || ic.latency < 0 || ic.latency > 64 || !isInt(ic.bandwidth) || ic.bandwidth < 1 || ic.bandwidth > 64) {
    push("OMK-E13", `interconnect ${JSON.stringify(ic)}`);
  }
  if (g.links !== undefined && !Array.isArray(g.links)) push("OMK-E11", "links must be an array");
  for (const l of (g.links ?? []) as Partial<LinkDef>[]) {
    if (!l || typeof l.from !== "string" || typeof l.to !== "string" || !coreIds.has(l.from) || !coreIds.has(l.to)) {
      push("OMK-E11", `${l?.from}→${l?.to}`);
      continue;
    }
    if (l.from === l.to) push("OMK-E11", `${l.from}→${l.to} self-loop`);
    if (!isInt(l.latency) || l.latency < 0 || l.latency > 64) push("OMK-E11", `${l.from}→${l.to} latency ${l.latency}`);
  }
  if (g.map === "SYSTEM-1") {
    const fabrics = blocks.filter((b) => b.kind === "fabric").length;
    const others = blocks.filter((b) => b.kind === "tensor" || b.kind === "custom").length;
    if (fabrics > 1 || others > 0) push("OMK-E14", "the legacy SYSTEM-1 map seats at most one TEJAS fabric and no other engine");
    if (g.links && g.links.length > 0) push("OMK-E14", "the legacy SYSTEM-1 map has no mailboxes");
  }
  return issues;
}

/** Parse a user-supplied chip graph — how the world adds chip classes. */
export function parseGraphJson(text: string): GraphParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e: unknown) {
    return { ok: false, errors: [{ code: "OMK-E01", message: `invalid JSON: ${(e as Error).message}` }] };
  }
  const g = raw as Partial<ChipGraph>;
  const errors = validateGraph(raw);
  if (errors.length > 0 || !Array.isArray(g.blocks)) return { ok: false, errors };
  const graph: ChipGraph = {
    format: UBR_FORMAT,
    id: g.id!,
    name: g.name!,
    compatibility: g.compatibility ?? "user-defined chip class",
    desc: g.desc ?? "",
    process: g.process ?? UBR_PROCESS,
    map: g.map ?? "UBR-1",
    blocks: (g.blocks as BlockDef[]).map((b) => ({ ...b })) as BlockDef[],
    links: (g.links ?? []).map((l) => ({ from: l.from, to: l.to, latency: l.latency })),
    shared: { words: g.shared!.words, banks: g.shared!.banks },
    interconnect: { latency: g.interconnect!.latency, bandwidth: g.interconnect!.bandwidth },
    notes: g.notes ?? ["User-defined chip class (GSIC-UBR-1). Any chip is a file."],
  };
  // The engine library must be able to build every declared engine.
  try {
    buildEngineTable(graph);
  } catch (e: unknown) {
    return { ok: false, errors: [...errors, { code: "OMK-E10", message: (e as Error).message }] };
  }
  return { ok: true, errors: [], graph, hash: chipHashOf(graph) };
}

/* ========================================================================== *
 *  The engine library — one door for every accelerator
 * ========================================================================== */

export type EngineKind = "fabric" | "tensor" | "custom";

export interface EngineRun {
  out: number[];
  cycles: number;
  energy: number;
  work: number;
  detail: string;
}

export interface EngineEntry {
  index: number;
  blockId: string;
  kind: EngineKind;
  name: string;
  /** Engine cycles per system tick. */
  clock: number;
  /** Words consumed from NIN (fabric: aLen + bLen). */
  inLen: number;
  /** Words produced to NOUT. */
  outLen: number;
  /** Fabric only: the length of stream A (stream B follows contiguously). */
  aLen?: number;
  run: (input: number[]) => EngineRun;
}

export function tensorModelOf(b: TensorBlock): TensorModel {
  const layers: LayerSpec[] = b.layers.map((l) =>
    l.kind === "softmax"
      ? ({ kind: "softmax" } as LayerSpec)
      : ({ kind: "dense", in: l.in ?? 1, out: l.out ?? 1, act: l.act === "relu" ? 0 : l.act === "tanh" ? 1 : l.act === "sigmoid" ? 2 : "none" } as LayerSpec),
  );
  let params = 0;
  for (const l of layers) if (l.kind === "dense") params += l.in * l.out + l.out;
  return buildModel(`${b.id}-model`, `OMKAR tensor block ${b.id}`, layers, initSeeded(params, b.seed));
}

/** Deterministic FIR taps of a custom conv1d block: h[k] = ((7k + 3) mod 11) − 5. */
export function firTaps(taps: number): number[] {
  return Array.from({ length: taps }, (_, k) => ((7 * k + 3) % 11) - 5);
}

/**
 * Build the uniform engine table of a graph in block order. Fabric kernels
 * are compiled from the open GFlow library for the block's own geometry.
 */
export function buildEngineTable(g: ChipGraph): EngineEntry[] {
  const table: EngineEntry[] = [];
  const push = (e: Omit<EngineEntry, "index">) => table.push({ ...e, index: table.length });
  for (const b of g.blocks) {
    if (b.kind === "fabric") {
      for (const kid of b.kernels) {
        const k = GFLOW_KERNELS.find((x) => x.id === kid);
        if (!k) throw new OmkError("OMK-E10", `fabric ${b.id}: unknown kernel ${kid}`);
        const r = compileGFlow(k.code, b.rows, b.cols);
        if (!r.ok || !r.config) throw new OmkError("OMK-E10", `fabric ${b.id}: kernel ${kid} does not compile on ${b.rows}×${b.cols}`);
        const cfg: TejasConfig = r.config;
        const fab = new TejasFabric(cfg);
        push({
          blockId: b.id,
          kind: "fabric",
          name: kid,
          clock: b.clock ?? UBR_COST.fabricClock,
          inLen: cfg.aLen + cfg.bLen,
          outLen: cfg.outLen,
          aLen: cfg.aLen,
          run: (input) => {
            fab.loadStreams(input.slice(0, cfg.aLen), input.slice(cfg.aLen, cfg.aLen + cfg.bLen));
            const rep = fab.run();
            return { out: [...rep.out], cycles: rep.cycles, energy: rep.energy, work: rep.firings, detail: `${b.rows}×${b.cols} PE fabric` };
          },
        });
      }
    } else if (b.kind === "tensor") {
      const model = tensorModelOf(b);
      const rep = engineReport(model);
      const inDim = (model.layers[0] as { in?: number }).in ?? 1;
      const dense = [...model.layers].reverse().find((l) => l.kind === "dense") as { out?: number } | undefined;
      const outDim = dense?.out ?? inDim;
      push({
        blockId: b.id,
        kind: "tensor",
        name: "forward",
        clock: b.clock ?? UBR_COST.tensorClock,
        inLen: inDim,
        outLen: outDim,
        run: (input) => {
          const fr = forward(model, input.slice(0, inDim));
          return { out: Array.from(fr.output), cycles: rep.engineCycles, energy: rep.engineEnergy, work: rep.macs, detail: `${model.layers.length}-layer MANAS engine` };
        },
      });
    } else if (b.kind === "custom") {
      const clock = b.clock ?? UBR_COST.customClock;
      if (b.op === "conv1d") {
        const taps = firTaps(b.taps ?? 8);
        push({
          blockId: b.id,
          kind: "custom",
          name: `conv1d×${taps.length}`,
          clock,
          inLen: -1, // set by NLEN at fire time
          outLen: -1,
          run: (input) => {
            const n = input.length;
            const out = new Array<number>(n).fill(0);
            for (let i = 0; i < n; i++) {
              let acc = 0;
              for (let k = 0; k < taps.length; k++) {
                const j = i + k - (taps.length >> 1);
                if (j >= 0 && j < n) acc = (acc + taps[k] * input[j]) | 0;
              }
              out[i] = acc;
            }
            const macs = n * taps.length;
            return { out, cycles: Math.ceil(macs / 8) + n, energy: Math.round((macs * 1.3 + n * 0.15) * 100) / 100, work: macs, detail: `${taps.length}-tap FIR` };
          },
        });
      } else if (b.op === "map") {
        const a = Math.trunc(b.a ?? 1);
        const bb = Math.trunc(b.b ?? 0);
        push({
          blockId: b.id,
          kind: "custom",
          name: `map ${a}·x+${bb}`,
          clock,
          inLen: -1,
          outLen: -1,
          run: (input) => {
            const out = input.map((x) => (a * x + bb) | 0);
            return { out, cycles: Math.ceil(out.length / 8) + 1, energy: Math.round((out.length * 0.4) * 100) / 100, work: out.length, detail: `y = ${a}·x + ${bb}` };
          },
        });
      } else {
        push({
          blockId: b.id,
          kind: "custom",
          name: "reduce Σ",
          clock,
          inLen: -1,
          outLen: 1,
          run: (input) => {
            // Balanced binary tree — the reduction order is fixed by construction.
            let level = input.slice();
            while (level.length > 1) {
              const next: number[] = [];
              for (let i = 0; i < level.length; i += 2) next.push((level[i] + (level[i + 1] ?? 0)) | 0);
              level = next;
            }
            const out = [level[0] ?? 0];
            const work = input.length;
            return { out, cycles: Math.ceil(work / 8) + 1, energy: Math.round((work * 0.4) * 100) / 100, work, detail: "balanced-tree sum" };
          },
        });
      }
    }
  }
  if (table.length > UBR_LIMITS.maxEngines) throw new OmkError("OMK-E12", `${table.length} engines`);
  return table;
}

/* ========================================================================== *
 *  Graph description — the address map every program is written against
 * ========================================================================== */

export interface EngineDesc {
  index: number;
  blockId: string;
  kind: EngineKind;
  name: string;
  inLen: number;
  outLen: number;
  clock: number;
}

export interface GraphInfo {
  sharedBase: number;
  dataBase: number;
  dataEnd: number;
  window: number;
  cores: CoreBlock[];
  engines: EngineDesc[];
  hasFabric: boolean;
  hasTensor: boolean;
  hasCustom: boolean;
  latencyOf: (from: number, to: number) => number;
}

export function describeGraph(g: ChipGraph): GraphInfo {
  const legacy = g.map === "SYSTEM-1";
  const window = legacy ? FAB_WINDOW : UBR_WINDOW;
  const sharedBase = legacy ? CORE_SPACE - FAB_WINDOW - g.shared.words : CORE_SPACE - UBR_WINDOW - g.shared.words;
  const cores = g.blocks.filter((b): b is CoreBlock => b.kind === "core");
  const table = buildEngineTable(g);
  const latencyOf = (from: number, to: number): number => {
    const a = cores[from];
    const b = cores[to];
    if (!a || !b) return g.interconnect.latency;
    const l = g.links.find((x) => x.from === a.id && x.to === b.id);
    return l ? l.latency : g.interconnect.latency;
  };
  return {
    sharedBase,
    dataBase: sharedBase + window,
    dataEnd: sharedBase + window + g.shared.words - 1,
    window,
    cores,
    engines: table.map((e) => ({ index: e.index, blockId: e.blockId, kind: e.kind, name: e.name, inLen: e.inLen, outLen: e.outLen, clock: e.clock })),
    hasFabric: table.some((e) => e.kind === "fabric"),
    hasTensor: table.some((e) => e.kind === "tensor"),
    hasCustom: table.some((e) => e.kind === "custom"),
    latencyOf,
  };
}

/** Does this graph seat the engine a program requires? */
export function graphSupports(g: ChipGraph, requires: "core" | "fabric" | "tensor" | "custom"): boolean {
  const info = describeGraph(g);
  if (requires === "core") return true;
  if (requires === "fabric") return info.hasFabric;
  if (requires === "tensor") return info.hasTensor;
  return info.hasCustom;
}

/* ========================================================================== *
 *  The runtime — one deterministic clock for every chip
 * ========================================================================== */

interface InFlight {
  value: number;
  deliverAt: number;
}

interface CoreState {
  def: CoreBlock;
  index: number;
  machine: Machine;
  stallUntil: number;
  activeTicks: number;
  stallTicks: number;
  mailbox: InFlight[];
  sent: number;
  mbDst: number;
  dmaSrc: number;
  dmaDst: number;
  nCfg: number;
  nIn: number;
  nOut: number;
  nLen: number;
}

interface PendingCommit {
  deliverAt: number;
  apply: () => void;
}

export interface CoreRunSnapshot {
  id: string;
  index: number;
  role: CoreRole;
  clock: number;
  state: string;
  pc: number;
  cycle: number;
  ereg: number;
  instrRetired: number;
  exitCode: number | null;
  fault: string | null;
  tx: number[];
  activeTicks: number;
  stallTicks: number;
  sent: number;
}

export interface BlockRunStat {
  id: string;
  kind: BlockKind;
  label: string;
  /** Dynamic energy attributed to this block (nJ). */
  energy: number;
  /** Idle energy charged to this block over the run (nJ). */
  idleEnergy: number;
  runs: number;
  cycles: number;
  work: number;
  activeTicks?: number;
  stallTicks?: number;
}

export interface EnergyBreakdown {
  cores: number;
  engines: number;
  dma: number;
  messages: number;
  idle: number;
  total: number;
}

export interface OmkResult {
  graph: ChipGraph;
  chipHash: string;
  completed: boolean;
  ticks: number;
  energy: EnergyBreakdown;
  cores: CoreRunSnapshot[];
  blocks: BlockRunStat[];
  shared: number[];
  messages: number;
  dmaWords: number;
  engineRuns: number;
  /** Topology-INDEPENDENT identity of the observable answer. */
  resultHash: string;
  /** Topology-specific identity of the whole run. */
  attestation: string;
}

export class OmkMachine {
  readonly graph: ChipGraph;
  readonly info: GraphInfo;
  readonly chipHash: string;
  readonly engines: EngineEntry[];
  readonly cores: CoreState[] = [];
  readonly shared: Int32Array;
  readonly legacy: boolean;

  tick = 0;

  /* engine MMIO state */
  private nStat = 0;
  private nLastCycles = 0;
  private nLastEnergy = 0;
  private nLastWork = 0;
  private nError: string | null = null;
  private nRuns = 0;
  private nTotalCycles = 0;
  private engineEnergy = 0;
  private engineWork = 0;
  private readonly engineRunsByBlock = new Map<string, number>();

  /* DMA */
  private dmaLastTicks = 0;
  private dmaWords = 0;
  private dmaEnergy = 0;

  /* completion-tick commit queue for asynchronous DMA & engine outputs */
  private readonly pendingCommits: PendingCommit[] = [];
  /* per-tick shared SRAM bank owner (bankIdx -> coreIndex) */
  private readonly bankOwnerInTick = new Map<number, number>();
  public bankConflictStalls = 0;

  /* interconnect bookkeeping: directed link → next free tick & words used in it */
  private readonly linkNextFree = new Map<string, number>();
  private readonly linkUsed = new Map<string, number>();

  constructor(graph: ChipGraph) {
    const issues = validateGraph(graph);
    if (issues.length > 0) throw new OmkError(issues[0].code, issues[0].message);
    this.graph = normalizeGraph(graph);
    this.legacy = this.graph.map === "SYSTEM-1";
    this.chipHash = chipHashOf(this.graph);
    this.info = describeGraph(this.graph);
    this.engines = buildEngineTable(this.graph);
    this.shared = new Int32Array(this.graph.shared.words);

    this.info.cores.forEach((def, index) => {
      const m = new Machine(pragatiG1());
      m.overlay = {
        base: this.info.sharedBase,
        read: (addr) => this.systemRead(index, addr),
        write: (addr, v) => this.systemWrite(index, addr, v),
      };
      this.cores.push({
        def, index, machine: m, stallUntil: 0, activeTicks: 0, stallTicks: 0, mailbox: [], sent: 0,
        mbDst: 0, dmaSrc: 0, dmaDst: 0, nCfg: -1, nIn: 0, nOut: 0, nLen: 0,
      });
    });
  }

  /* ------------------------------ loading ------------------------------ */

  /** Load a program image into core i. SP grows down below the system window. */
  loadCore(i: number, image: number[], entryAddr = 0): void {
    const c = this.cores[i];
    if (!c) throw new Error(`loadCore: no core ${i}`);
    c.machine.load(image, entryAddr);
    c.machine.regs[15] = this.info.sharedBase - 1;
  }

  /** Assemble and load a GASM source into core i. Throws on assembly errors. */
  loadSource(i: number, source: string): void {
    const r = assembleFor(source);
    this.loadCore(i, r.image, r.entryAddr);
  }

  pokeShared(addr: number, value: number): void {
    const off = addr - this.info.dataBase;
    if (off < 0 || off >= this.shared.length) throw new Error(`pokeShared: ${addr} outside the shared window`);
    this.shared[off] = value | 0;
  }

  peekShared(addr: number): number {
    this.flushCommitsUpTo(this.tick);
    const off = addr - this.info.dataBase;
    return off < 0 || off >= this.shared.length ? 0 : this.shared[off];
  }

  /* --------------------------- the interconnect --------------------------- */

  private sysOff(addr: number): number {
    return addr - this.info.sharedBase;
  }

  private recordBankAccess(coreIndex: number, wordOff: number): void {
    if (this.legacy) return;
    const banks = Math.max(1, this.graph.shared.banks);
    const bank = ((wordOff % banks) + banks) % banks;
    const owner = this.bankOwnerInTick.get(bank);
    if (owner === undefined) {
      this.bankOwnerInTick.set(bank, coreIndex);
    } else if (owner !== coreIndex) {
      const c = this.cores[coreIndex];
      if (c && c.stallUntil < this.tick + 2) {
        c.stallUntil = this.tick + 2;
        this.bankConflictStalls++;
      }
    }
  }

  private flushCommitsUpTo(t: number): void {
    for (let i = 0; i < this.pendingCommits.length; ) {
      if (this.pendingCommits[i].deliverAt <= t) {
        const [job] = this.pendingCommits.splice(i, 1);
        job.apply();
      } else {
        i++;
      }
    }
  }

  private systemRead(coreIndex: number, addr: number): number {
    const off = this.sysOff(addr);
    if (off < 0) return 0;
    if (off >= this.info.window) {
      const wordOff = off - this.info.window;
      this.recordBankAccess(coreIndex, wordOff);
      return this.shared[wordOff];
    }
    return this.legacy ? this.readLegacyReg(off) : this.readUbrReg(coreIndex, off);
  }

  private systemWrite(coreIndex: number, addr: number, value: number): void {
    const off = this.sysOff(addr);
    if (off < 0) return;
    if (off >= this.info.window) {
      const wordOff = off - this.info.window;
      this.recordBankAccess(coreIndex, wordOff);
      this.shared[wordOff] = value | 0;
      return;
    }
    if (this.legacy) this.writeLegacyReg(off, value);
    else this.writeUbrReg(coreIndex, off, value);
  }

  private sharedAt(addr: number, len: number): { off: number; ok: boolean } {
    const off = addr - this.info.dataBase;
    const ok = off >= 0 && len >= 0 && off + len <= this.shared.length;
    return { off, ok };
  }

  /* ----- the legacy SYSTEM-1 map: bit-compatible with the CompositeMachine ----- */

  private fStat = 0;
  private fCfg = -1;
  private fTa = 0;
  private fTb = 0;
  private fTout = 0;
  private fLastCycles = 0;
  private fLastEnergy = 0;
  private fLastFirings = 0;
  private fError: string | null = null;
  private fabricRuns = 0;
  private fabricTotalCycles = 0;
  private fabricTotalEnergy = 0;

  private readLegacyReg(off: number): number {
    switch (off) {
      case FAB_MMIO.TSTAT: return this.fStat;
      case FAB_MMIO.TCYC: return this.fLastCycles;
      case FAB_MMIO.TERG: return Math.round(this.fLastEnergy * 100);
      case FAB_MMIO.TFIR: return this.fLastFirings;
      case FAB_MMIO.TRUNS: return this.fabricRuns;
      case FAB_MMIO.TTOTCYC: return this.fabricTotalCycles;
      default: return 0;
    }
  }

  private writeLegacyReg(off: number, value: number): void {
    switch (off) {
      case FAB_MMIO.TCFG: {
        const fab = this.engines.find((e) => e.kind === "fabric");
        const n = this.engines.filter((e) => e.kind === "fabric").length;
        if (fab && value >= 0 && value < n) {
          this.fCfg = value;
          if (this.fStat === 3) this.fStat = 0;
        } else {
          this.fStat = 3;
          this.fError = `TCFG: no kernel at index ${value} (${n} registered)`;
        }
        return;
      }
      case FAB_MMIO.TA: this.fTa = value; return;
      case FAB_MMIO.TB: this.fTb = value; return;
      case FAB_MMIO.TOUT: this.fTout = value; return;
      case FAB_MMIO.TFIRE: if (value === 1) this.fireLegacy(); return;
      default: return;
    }
  }

  private fireLegacy(): void {
    const entry = this.engines.find((e) => e.kind === "fabric" && e.index === this.fCfg);
    if (!entry) {
      this.fStat = 3;
      this.fError = "TFIRE: this chip has no TEJAS fabric";
      return;
    }
    if (this.fCfg < 0) {
      this.fStat = 3;
      this.fError = "TFIRE: no kernel configured (write TCFG first)";
      return;
    }
    // The legacy fabric takes two separate streams (TA, TB) — the composite
    // machine's own layout — then runs through the same engine entry.
    const aLen = entry.aLen ?? Math.floor(entry.inLen / 2);
    const data = this.info.dataBase;
    const aOff = this.fTa - data;
    const bOff = this.fTb - data;
    const oOff = this.fTout - data;
    const inLen = entry.inLen;
    if (aOff < 0 || aOff + aLen > this.shared.length || bOff < 0 || bOff + (inLen - aLen) > this.shared.length || oOff < 0 || oOff + entry.outLen > this.shared.length) {
      this.fStat = 3;
      this.fError = "TFIRE: stream or drain window outside shared memory";
      return;
    }
    const input = [...this.shared.slice(aOff, aOff + aLen), ...this.shared.slice(bOff, bOff + (inLen - aLen))];
    const run = entry.run(input);
    for (let i = 0; i < entry.outLen; i++) this.shared[oOff + i] = run.out[i] | 0;
    this.fLastCycles = run.cycles;
    this.fLastEnergy = run.energy;
    this.energyOfLastRun = run.energy;
    this.fLastFirings = run.work;
    this.fabricRuns++;
    this.fabricTotalCycles += run.cycles;
    this.fabricTotalEnergy += run.energy;
    this.engineEnergy += run.energy;
    this.engineWork += run.work;
    this.addEngineEnergy(entry.blockId, run.cycles, run.work);
    this.nRuns++;
    this.bumpEngineRun(entry.blockId);
    this.fStat = 2;
    this.fError = null;
  }

  /* ----- the UBR-1 map: mailboxes, DMA and one uniform engine door ----- */

  private readUbrReg(coreIndex: number, off: number): number {
    const c = this.cores[coreIndex];
    switch (off) {
      case UBR_MMIO.COREID: return coreIndex;
      case UBR_MMIO.NCORES: return this.cores.length;
      case UBR_MMIO.MBSTAT: return c.mailbox.filter((m) => m.deliverAt <= this.tick).length;
      case UBR_MMIO.MBRX: {
        const i = c.mailbox.findIndex((m) => m.deliverAt <= this.tick);
        return i < 0 ? 0 : c.mailbox.splice(i, 1)[0].value;
      }
      case UBR_MMIO.MBSENT: return c.sent;
      case UBR_MMIO.DMACYC: return this.dmaLastTicks;
      case UBR_MMIO.DMAERG: return Math.round(this.dmaEnergy * 100);
      case UBR_MMIO.NSTAT: return this.nStat;
      case UBR_MMIO.NCYC: return this.nLastCycles;
      case UBR_MMIO.NERG: return Math.round(this.nLastEnergy * 100);
      case UBR_MMIO.NFIR: return this.nLastWork;
      case UBR_MMIO.NRUNS: return this.nRuns;
      case UBR_MMIO.NTOTCYC: return this.nTotalCycles;
      case UBR_MMIO.CLK: return this.tick;
      default: return 0;
    }
  }

  private writeUbrReg(coreIndex: number, off: number, value: number): void {
    const c = this.cores[coreIndex];
    switch (off) {
      case UBR_MMIO.MBDST: c.mbDst = value; return;
      case UBR_MMIO.MBTX: this.sendMessage(c, value | 0); return;
      case UBR_MMIO.DMASRC: c.dmaSrc = value; return;
      case UBR_MMIO.DMADST: c.dmaDst = value; return;
      case UBR_MMIO.DMALEN: if (value > 0) this.runDma(c, value); return;
      case UBR_MMIO.NCFG: {
        if (Number.isInteger(value) && value >= 0 && value < this.engines.length) {
          c.nCfg = value;
          if (this.nStat === 3) this.nStat = 0;
        } else {
          this.nStat = 3;
          this.nError = `NCFG: no engine at index ${value} (${this.engines.length} seated)`;
        }
        return;
      }
      case UBR_MMIO.NIN: c.nIn = value; return;
      case UBR_MMIO.NOUT: c.nOut = value; return;
      case UBR_MMIO.NLEN: c.nLen = value; return;
      case UBR_MMIO.NFIRE: if (value === 1) this.fireEngine(c); return;
      default: return;
    }
  }

  private sendMessage(c: CoreState, value: number): void {
    const dst = c.mbDst;
    if (dst < 0 || dst >= this.cores.length) {
      this.nStat = 3;
      this.nError = `MBTX: no core ${dst}`;
      return;
    }
    const latency = this.info.latencyOf(c.index, dst);
    const bandwidth = this.graph.interconnect.bandwidth;
    // The link carries `bandwidth` words per tick: a slot is the first tick
    // with free capacity at or after the latency horizon.
    const key = `${c.index}>${dst}`;
    let slot = this.linkNextFree.get(key) ?? 0;
    let used = this.linkUsed.get(key) ?? 0;
    if (slot < this.tick + latency) {
      slot = this.tick + latency;
      used = 0;
    }
    this.linkNextFree.set(key, used + 1 >= bandwidth ? slot + 1 : slot);
    this.linkUsed.set(key, used + 1 >= bandwidth ? 0 : used + 1);
    this.cores[dst].mailbox.push({ value: value | 0, deliverAt: slot });
    c.sent++;
    this.messageCount++;
  }

  /** Delivery schedule of a core's mailbox (in-flight and delivered) — for the die view and the tests. */
  mailboxSchedule(i: number): { value: number; deliverAt: number }[] {
    return this.cores[i].mailbox.map((m) => ({ ...m }));
  }

  private messageCount = 0;

  private runDma(c: CoreState, len: number): void {
    const s = this.sharedAt(c.dmaSrc, len);
    const d = this.sharedAt(c.dmaDst, len);
    if (!s.ok || !d.ok) {
      this.nStat = 3;
      this.nError = `DMALEN: window outside shared memory (src ${c.dmaSrc} → dst ${c.dmaDst}, ${len} words)`;
      return;
    }
    const snapshot = this.shared.slice(s.off, s.off + len);
    const bw = this.graph.interconnect.bandwidth;
    const ticks = this.graph.interconnect.latency + Math.ceil(len / bw);
    this.dmaLastTicks = ticks;
    this.dmaWords += len;
    this.dmaEnergy += len * UBR_COST.dmaWordNj;
    const completionTick = this.tick + ticks;
    this.pendingCommits.push({
      deliverAt: completionTick,
      apply: () => {
        for (let i = 0; i < snapshot.length; i++) this.shared[d.off + i] = snapshot[i] | 0;
      },
    });
    this.flushCommitsUpTo(this.tick);
    c.stallUntil = this.tick + ticks + 1;
  }

  private bumpEngineRun(blockId: string): void {
    this.engineRunsByBlock.set(blockId, (this.engineRunsByBlock.get(blockId) ?? 0) + 1);
  }

  private readonly engineEnergyByBlock = new Map<string, number>();
  private readonly engineCyclesByBlock = new Map<string, number>();
  private readonly engineWorkByBlock = new Map<string, number>();

  private addEngineEnergy(blockId: string, cycles: number, work: number): void {
    this.engineEnergyByBlock.set(blockId, (this.engineEnergyByBlock.get(blockId) ?? 0) + this.energyOfLastRun);
    this.engineCyclesByBlock.set(blockId, (this.engineCyclesByBlock.get(blockId) ?? 0) + cycles);
    this.engineWorkByBlock.set(blockId, (this.engineWorkByBlock.get(blockId) ?? 0) + work);
  }

  private energyOfLastRun = 0;

  private fireEngine(c: CoreState): void {
    const entry = this.engines[c.nCfg];
    if (!entry) {
      this.nStat = 3;
      this.nError = "NFIRE: no engine configured (write NCFG first)";
      return;
    }
    const inLen = entry.inLen >= 0 ? entry.inLen : Math.max(0, Math.trunc(c.nLen));
    const outLen = entry.outLen >= 0 ? entry.outLen : (entry.kind === "custom" && entry.name.startsWith("reduce") ? 1 : Math.max(0, Math.trunc(c.nLen)));
    const i = this.sharedAt(c.nIn, inLen);
    const o = this.sharedAt(c.nOut, outLen);
    if (!i.ok || !o.ok) {
      this.nStat = 3;
      this.nError = `NFIRE: engine window outside shared memory (in ${c.nIn}+${inLen}, out ${c.nOut}+${outLen})`;
      return;
    }
    const input = Array.from(this.shared.slice(i.off, i.off + inLen));
    const run = entry.run(input);
    const stall = Math.max(1, Math.ceil(run.cycles / entry.clock));
    const completionTick = this.tick + stall;
    this.pendingCommits.push({
      deliverAt: completionTick,
      apply: () => {
        for (let k = 0; k < run.out.length && k < outLen; k++) this.shared[o.off + k] = run.out[k] | 0;
        this.nStat = 2;
      },
    });
    this.nLastCycles = run.cycles;
    this.nLastEnergy = run.energy;
    this.energyOfLastRun = run.energy;
    this.nLastWork = run.work;
    this.nTotalCycles += run.cycles;
    this.engineEnergy += run.energy;
    this.engineWork += run.work;
    this.addEngineEnergy(entry.blockId, run.cycles, run.work);
    this.nRuns++;
    this.bumpEngineRun(entry.blockId);
    this.nStat = 1;
    this.nError = null;
    this.flushCommitsUpTo(this.tick);
    // The firing core waits for the engine — honest blocking, in ticks.
    // The fire happens DURING tick T; the core resumes in tick T + stall,
    // so it misses exactly `stall` subsequent ticks (T+1 .. T+stall).
    c.stallUntil = this.tick + stall + 1;
  }

  /* ------------------------------ the clock ------------------------------ */

  get alive(): boolean {
    return this.cores.some((c) => c.machine.state === "running") || this.pendingCommits.length > 0;
  }

  /** One system tick: every running, un-stalled core retires `clock` instructions. */
  tickOnce(): void {
    this.tick++;
    this.flushCommitsUpTo(this.tick);
    this.bankOwnerInTick.clear();
    for (const c of this.cores) {
      if (c.machine.state !== "running") continue;
      if (this.tick < c.stallUntil) {
        c.stallTicks++;
        continue;
      }
      c.activeTicks++;
      for (let i = 0; i < c.def.clock; i++) {
        if (c.machine.state !== "running") break;
        const stallBefore = c.stallUntil;
        c.machine.step();
        if (c.stallUntil > stallBefore) break;
      }
    }
  }

  /** Run until every core halts or the safety cap is hit. Returns the result. */
  run(maxTicks: number = UBR_LIMITS.maxTicks): OmkResult {
    while (this.alive && this.tick < maxTicks) this.tickOnce();
    return this.result(this.tick < maxTicks ? !this.alive : !this.alive);
  }

  /* ------------------------------ results ------------------------------ */

  energyBreakdown(): EnergyBreakdown {
    const cores = this.cores.reduce((s, c) => s + c.machine.ereg * c.def.energyScale, 0);
    const messages = this.messageCount * UBR_COST.messageNj;
    if (this.legacy) {
      const total = Math.round((cores + this.fabricTotalEnergy) * 100) / 100;
      return { cores: round2(cores), engines: round2(this.fabricTotalEnergy), dma: 0, messages: 0, idle: 0, total };
    }
    // The chip is ON for every tick: every block charges its idle rate.
    let idleTotal = 0;
    for (const c of this.cores) idleTotal += this.tick * UBR_COST.coreIdleNj * c.def.energyScale;
    const engineBlocks = new Set(this.engines.map((e) => e.blockId)).size;
    idleTotal += this.tick * engineBlocks * UBR_COST.engineIdleNj;
    idleTotal += this.tick * this.graph.shared.banks * UBR_COST.bankIdleNj;
    const total = cores + this.engineEnergy + this.dmaEnergy + messages + idleTotal;
    return { cores: round2(cores), engines: round2(this.engineEnergy), dma: round2(this.dmaEnergy), messages: round2(messages), idle: round2(idleTotal), total: round2(total) };
  }

  /** Block-level accounting for the die view. */
  blockStats(): BlockRunStat[] {
    const out: BlockRunStat[] = [];
    for (const c of this.cores) {
      out.push({
        id: c.def.id,
        kind: "core",
        label: c.def.label ?? c.def.id,
        energy: round2(c.machine.ereg * c.def.energyScale),
        idleEnergy: this.legacy ? 0 : round2(this.tick * UBR_COST.coreIdleNj * c.def.energyScale),
        runs: c.activeTicks,
        cycles: c.machine.cycle,
        work: c.machine.instrRetired,
        activeTicks: c.activeTicks,
        stallTicks: c.stallTicks,
      });
    }
    for (const b of this.graph.blocks) {
      if (b.kind === "core") continue;
      out.push({
        id: b.id,
        kind: b.kind,
        label: b.label ?? b.id,
        energy: round2(this.engineEnergyByBlock.get(b.id) ?? 0),
        idleEnergy: this.legacy ? 0 : round2(this.tick * UBR_COST.engineIdleNj),
        runs: this.engineRunsByBlock.get(b.id) ?? 0,
        cycles: this.engineCyclesByBlock.get(b.id) ?? 0,
        work: this.engineWorkByBlock.get(b.id) ?? 0,
      });
    }
    return out;
  }

  /** Observable result identity — INDEPENDENT of topology by construction:
   *  only clean-exit status, the spoken bytes and the published words count. */
  resultHash(tx: number[][] = this.cores.map((c) => [...(c.machine as unknown as { tx: number[] }).tx])): string {
    const badExits = this.cores.map((c) => c.machine.exitCode ?? -1).filter((e) => e !== 0);
    const faults = this.cores.map((c) => c.machine.fault ?? null).filter((f) => f !== null);
    const spoken = tx.flat();
    let last = -1;
    for (let i = 0; i < this.shared.length; i++) if (this.shared[i] !== 0) last = i;
    const published = Array.from(this.shared.slice(0, last + 1));
    return sha256Hex(
      canonical({ badExits, faults, spoken, published })
    ).slice(0, 16);
  }

  /** Whole-run attestation — topology-specific, bit-exact on re-run. */
  attestation(): string {
    const parts: string[] = [this.chipHash, `t${this.tick}`, `e${JSON.stringify(this.energyBreakdown())}`];
    for (const c of this.cores) {
      parts.push(`${c.def.id}:${c.machine.state}:${c.machine.pc}:${c.machine.cycle}:${Math.round(c.machine.ereg * 100)}:${c.machine.exitCode ?? -1}:${c.sent}:${c.activeTicks}:${c.stallTicks}`);
      parts.push(Array.from(c.machine.regs).join(","));
    }
    parts.push(Array.from(this.shared).join(","));
    parts.push(`${this.nStat}:${this.nRuns}:${this.nTotalCycles}:${this.dmaWords}:${this.messageCount}`);
    return sha256Hex(parts.join("\n")).slice(0, 16);
  }

  result(completed: boolean): OmkResult {
    const tx = this.cores.map((c) => c.machine.drainTx());
    const cores: CoreRunSnapshot[] = this.cores.map((c) => ({
      id: c.def.id,
      index: c.index,
      role: c.def.role ?? (c.def.clock > 1 ? "P" : "E"),
      clock: c.def.clock,
      state: c.machine.state,
      pc: c.machine.pc,
      cycle: c.machine.cycle,
      ereg: round2(c.machine.ereg),
      instrRetired: c.machine.instrRetired,
      exitCode: c.machine.exitCode,
      fault: c.machine.fault,
      tx: tx[c.index],
      activeTicks: c.activeTicks,
      stallTicks: c.stallTicks,
      sent: c.sent,
    }));
    const blocks = this.blockStats();
    return {
      graph: this.graph,
      chipHash: this.chipHash,
      completed,
      ticks: this.tick,
      energy: this.energyBreakdown(),
      cores,
      blocks,
      shared: Array.from(this.shared),
      messages: this.messageCount,
      dmaWords: this.dmaWords,
      engineRuns: this.nRuns,
      resultHash: this.resultHash(tx),
      attestation: this.attestation(),
    };
  }
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

/** Assemble with the reference chip's extension table (base ISA programs). */
export function assembleFor(source: string): { image: number[]; entryAddr: number } {
  const r = assemble(source, pragatiG1().extNames);
  if (!r.ok) throw new Error(`OMKAR program does not assemble: ${r.errors[0]?.message ?? "unknown"}`);
  return { image: r.image, entryAddr: r.entryAddr };
}

/* ========================================================================== *
 *  Backward compatibility — a shipped profile compiles to a legacy graph
 * ========================================================================== */

export function graphFromProfile(p: SystemProfileDef, map: SystemMapKind = "SYSTEM-1"): ChipGraph {
  const cores: CoreBlock[] = p.cores.map((c) => ({
    id: c.name.toLowerCase(),
    kind: "core" as const,
    label: c.name,
    clock: c.ipc,
    energyScale: c.energyScale,
    role: c.kind,
  }));
  const blocks: BlockDef[] = [...cores];
  if (p.fabric) {
    blocks.push({
      id: "tejas",
      kind: "fabric",
      label: `TEJAS ${p.fabric.rows}×${p.fabric.cols}`,
      rows: p.fabric.rows,
      cols: p.fabric.cols,
      kernels: GFLOW_KERNELS.map((k) => k.id),
    });
  }
  return {
    format: UBR_FORMAT,
    id: p.id,
    name: p.name,
    compatibility: p.compatibility,
    desc: p.desc,
    process: p.process,
    map,
    blocks,
    links: [],
    shared: { words: p.memory.words, banks: map === "SYSTEM-1" ? 1 : Math.max(1, Math.min(8, Math.round(p.memory.words / 512))) },
    interconnect: { latency: 1, bandwidth: 8 },
    notes: [
      ...p.notes,
      map === "SYSTEM-1"
        ? "Compiled from the shipped GSIC-SYSTEM-1 profile with the legacy map — runs the Iteration-5 programs unchanged."
        : "Compiled from the shipped GSIC-SYSTEM-1 profile with the UBR-1 map — mailboxes, DMA and the uniform engine door enabled.",
    ],
  };
}

/* ========================================================================== *
 *  The compatibility catalog — eight public archetypes, one runtime
 * ========================================================================== */

const CLEAN_ROOM =
  "Clean-room educational model of a public design archetype — no proprietary RTL, microcode or ISA encodings.";

function core(id: string, clock: number, energyScale: number, role: CoreRole): CoreBlock {
  return { id, kind: "core", label: id.toUpperCase(), clock, energyScale, role };
}

function pCores(n: number): CoreBlock[] {
  return Array.from({ length: n }, (_, i) => core(`p${i}`, 2, 1.0, "P"));
}
function eCores(n: number, scale = 0.6): CoreBlock[] {
  return Array.from({ length: n }, (_, i) => core(`e${i}`, 1, scale, "E"));
}

export const OMKAR_M3_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "m3-class",
  name: "M3-Class Hybrid SoC",
  compatibility: "M3-class topology (clean-room)",
  desc:
    "The performance-hybrid archetype: four performance cores, four efficiency cores, unified banked memory and the " +
    "open TEJAS fabric in the accelerator seat. Cores speak through mailboxes; the fabric fires through the uniform engine door.",
  process: "CLOUD-180",
  map: "UBR-1",
  blocks: [
    ...pCores(4),
    ...eCores(4),
    { id: "tejas", kind: "fabric", label: "TEJAS 6×8", rows: 6, cols: 8, kernels: ["matmul8", "dot8", "vecadd8", "relu8", "fir4"] },
  ],
  links: [],
  shared: { words: 2048, banks: 4 },
  interconnect: { latency: 1, bandwidth: 8 },
  notes: [CLEAN_ROOM, "P/E hybrid clusters + unified memory: the public M3-class design archetype.", "The proprietary GPU's seat holds the open TEJAS fabric — the end card, applied to compatibility itself."],
};

export const OMKAR_M5_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "m5-class",
  name: "M5-Class Hybrid SoC (projected)",
  compatibility: "M5-class topology (clean-room, projected)",
  desc:
    "The hybrid archetype projected forward: more efficiency cores, a wider fabric, a denser banked memory and a wider " +
    "interconnect. A chip that does not exist yet already runs — when it lands, the graph is already waiting.",
  process: "CLOUD-120",
  map: "UBR-1",
  blocks: [
    ...pCores(4),
    ...eCores(6, 0.55),
    { id: "tejas", kind: "fabric", label: "TEJAS 8×8", rows: 8, cols: 8, kernels: ["matmul8", "dot8", "vecadd8", "relu8", "fir4"] },
  ],
  links: [],
  shared: { words: 4096, banks: 8 },
  interconnect: { latency: 1, bandwidth: 16 },
  notes: [CLEAN_ROOM, "A projection, freely stated as one: 4P + 6E, 64-PE fabric, 4096-word banked map, 16-word interconnect."],
};

export const OMKAR_GSIC_ONE: ChipGraph = {
  format: UBR_FORMAT,
  id: "gsic-one",
  name: "GSIC-ONE — The Native System",
  compatibility: "GSIC-native",
  desc: "Our own reference chip: one performance core and the TEJAS fabric with unified memory between. The minimal honest post-GPU machine.",
  process: "CLOUD-180",
  map: "UBR-1",
  blocks: [
    core("p0", 2, 1.0, "P"),
    { id: "tejas", kind: "fabric", label: "TEJAS 4×8", rows: 4, cols: 8, kernels: ["matmul8", "dot8", "vecadd8", "relu8", "fir4"] },
  ],
  links: [],
  shared: { words: 1024, banks: 2 },
  interconnect: { latency: 0, bandwidth: 4 },
  notes: ["The GSIC-native reference: no compatibility pretense, pure AISC + TEJAS."],
};

export const OMKAR_MCU_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "mcu-class",
  name: "MCU-Class Microcontroller",
  compatibility: "Embedded MCU class",
  desc: "The embedded archetype: one efficiency core, a small single-bank SRAM, no accelerator. The class that runs the physical world.",
  process: "CLOUD-180",
  map: "UBR-1",
  blocks: [core("e0", 1, 0.6, "E")],
  links: [],
  shared: { words: 256, banks: 1 },
  interconnect: { latency: 0, bandwidth: 1 },
  notes: [CLEAN_ROOM, "No engine: an honest MCU. The physical world does not need a GPU."],
};

export const OMKAR_RV_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "rv-class",
  name: "RV-Class Dual In-Core",
  compatibility: "open in-order dual-core class",
  desc: "The open in-order archetype: two symmetric in-order cores, no accelerator, a small SRAM — the class every RISC-V-style open core belongs to.",
  process: "CLOUD-180",
  map: "UBR-1",
  blocks: [core("c0", 1, 0.8, "I"), core("c1", 1, 0.8, "I")],
  links: [],
  shared: { words: 512, banks: 1 },
  interconnect: { latency: 1, bandwidth: 2 },
  notes: [CLEAN_ROOM, "Two in-order cores and a mailbox between them — the smallest honest multiprocessor."],
};

export const OMKAR_GPU_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "gpu-class",
  name: "SIMT-Class Many-Lane Part",
  compatibility: "SIMT many-lane archetype (clean-room)",
  desc:
    "The many-lane archetype a GPU is built from: thirty-two thin lanes at a frugal energy class, a wide banked memory and a wide " +
    "interconnect — modelled honestly as 32 scalar AISC-1 cores, because GSIC-21 ships no proprietary ISA. Parallel work spreads; " +
    "the answer never changes.",
  process: "CLOUD-180-SIMT",
  map: "UBR-1",
  blocks: Array.from({ length: 32 }, (_, i) => core(`lane${i}`, 1, 0.25, "L")),
  links: [],
  shared: { words: 4096, banks: 16 },
  interconnect: { latency: 2, bandwidth: 32 },
  notes: [CLEAN_ROOM, "32 thin lanes, 16 banks, 32-word interconnect: the public SIMT archetype as scalar cores.", "No TEJAS fabric — this class IS the thing the fabric ended."],
};

export const OMKAR_NPU_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "npu-class",
  name: "NPU-Class Neural Engine",
  compatibility: "neural-engine archetype",
  desc: "The neural archetype: one efficiency core to do the chores and a MANAS tensor engine (16→32→4 with softmax) to do the thinking. Weights are seeded content, not a download.",
  process: "CLOUD-180-TENSOR",
  map: "UBR-1",
  blocks: [
    core("e0", 1, 0.6, "E"),
    {
      id: "manas",
      kind: "tensor",
      label: "MANAS 16·32·4",
      layers: [
        { kind: "dense", in: 16, out: 32, act: "relu" },
        { kind: "dense", in: 32, out: 4, act: "none" },
        { kind: "softmax" },
      ],
      seed: 7,
    },
  ],
  links: [],
  shared: { words: 1024, banks: 2 },
  interconnect: { latency: 0, bandwidth: 4 },
  notes: [CLEAN_ROOM, "The MANAS engine fires through the same NCFG/NIN/NOUT/NFIRE door as the TEJAS fabric."],
};

export const OMKAR_DSP_CLASS: ChipGraph = {
  format: UBR_FORMAT,
  id: "dsp-class",
  name: "DSP-Class Signal Processor",
  compatibility: "signal-processor archetype",
  desc: "The signal archetype: one efficiency core and a user-defined custom block — an 8-tap FIR conv1d engine written in the graph itself. Any block you can describe is a block you can run.",
  process: "CLOUD-180",
  map: "UBR-1",
  blocks: [
    core("e0", 1, 0.6, "E"),
    { id: "fir", kind: "custom", label: "FIR 8-tap", op: "conv1d", taps: 8 },
  ],
  links: [],
  shared: { words: 512, banks: 1 },
  interconnect: { latency: 0, bandwidth: 2 },
  notes: [CLEAN_ROOM, "A custom block is three JSON fields: op, taps, clock. It fires through the same engine door as the fabric."],
};

/** The eight public archetypes of OMKAR-1 v1.0. */
export const OMKAR_CLASSES: ChipGraph[] = [
  OMKAR_M3_CLASS,
  OMKAR_M5_CLASS,
  OMKAR_GSIC_ONE,
  OMKAR_MCU_CLASS,
  OMKAR_RV_CLASS,
  OMKAR_GPU_CLASS,
  OMKAR_NPU_CLASS,
  OMKAR_DSP_CLASS,
];

/** The four shipped GSIC-SYSTEM-1 profiles, compiled with the UBR-1 map. */
export const OMKAR_PROFILE_CLASSES: ChipGraph[] = SYSTEM_PROFILES.map((p) => graphFromProfile(p, "UBR-1"));

export function classById(id: string): ChipGraph | undefined {
  return OMKAR_CLASSES.find((c) => c.id === id);
}

/* ========================================================================== *
 *  THE LEGACY TWIN — OMKAR ≡ COMPOSITE, bit for bit, on the shipped profiles
 * ========================================================================== */

export interface LegacyTwinReport {
  profileId: string;
  program: string;
  ok: boolean;
  compositeTicks: number;
  omkarTicks: number;
  compositeEnergy: number;
  omkarEnergy: number;
  cores: { name: string; cycle: number; ereg: number; exit: number | null; tx: string }[];
  problems: string[];
  expected: number;
  checksum: number | null;
}

/**
 * Run the Iteration-5 system programs on BOTH runtimes — the CompositeMachine
 * and the OMKAR graph compiled from the same profile with the legacy map —
 * and compare every core (cycles, energy, exit, TX, registers), the system
 * cycle count and the published checksum. Backward compatibility is a test,
 * not a promise.
 */
export function legacyTwinCheck(p: SystemProfileDef): LegacyTwinReport {
  const problems: string[] = [];
  const kernels = p.fabric
    ? GFLOW_KERNELS.filter((k) => k.id === "matmul8" || k.id === "dot8").map((k) => {
        const r = compileGFlow(k.code);
        if (!r.ok || !r.config) throw new Error(`kernel ${k.id}`);
        return { name: k.id, config: r.config };
      })
    : [];
  const firstE = p.cores.findIndex((c) => c.kind === "E");
  const firstP = p.cores.findIndex((c) => c.kind === "P");

  // The exact program set the SYSTEM tab runs.
  let sources: string[] = [];
  let expected = 0;
  let chkAddr = 0;
  let program = "";
  if (!p.fabric) {
    const demo = mcuCounterDemo(p.sharedBase);
    sources = [demo.program];
    expected = demo.expected;
    chkAddr = demo.chkAddr;
    program = "MCU COUNTER";
  } else if (firstE >= 0 && firstP >= 0 && firstE !== firstP) {
    const demo = heteroMatmulDemo(p.sharedBase, p.memory.words);
    sources = p.cores.map((c, i) => (i === firstE ? demo.streamer : i === firstP ? demo.driver : IDLE_GASM));
    expected = demo.expectedChecksum;
    chkAddr = demo.addresses.CHK;
    program = "HETERO MATMUL";
  } else {
    const demo = uniprocMatmulDemo(p.sharedBase, p.memory.words);
    sources = p.cores.map((c, i) => (i === Math.max(firstP, firstE, 0) ? demo.driver : IDLE_GASM));
    expected = demo.expectedChecksum;
    chkAddr = demo.addresses.CHK;
    program = "UNIPROC MATMUL";
  }
  const images = sources.map((s) => {
    const r = assemble(s, pragatiG1().extNames);
    if (!r.ok) throw new Error(`legacy twin: program does not assemble: ${r.errors[0]?.message}`);
    return r;
  });

  // CompositeMachine
  const cm = new CompositeMachine(p, kernels);
  images.forEach((img, i) => cm.loadCore(i, img.image, img.entryAddr));
  const cr = cm.run();
  const cs = cm.snapshot();

  // OMKAR, legacy map
  const om = new OmkMachine(graphFromProfile(p, "SYSTEM-1"));
  images.forEach((img, i) => om.loadCore(i, img.image, img.entryAddr));
  const or = om.run();

  const compositeEnergy = cm.systemEnergy();
  if (cr.ticks !== or.ticks) problems.push(`system cycles differ: composite ${cr.ticks} vs omkar ${or.ticks}`);
  if (compositeEnergy !== or.energy.total) problems.push(`system energy differs: ${compositeEnergy} vs ${or.energy.total}`);
  if (cm.peekShared(chkAddr) !== om.peekShared(chkAddr)) problems.push("published checksum differs");
  if (cm.peekShared(chkAddr) !== expected) problems.push(`checksum ${cm.peekShared(chkAddr)} ≠ expected ${expected}`);
  const cores = cs.cores.map((c, i) => {
    const o = or.cores[i];
    const tx = c.tx.join(",");
    if (c.cycle !== o.cycle) problems.push(`${c.name}: cycle ${c.cycle} vs ${o.cycle}`);
    if (c.ereg !== o.ereg) problems.push(`${c.name}: ereg ${c.ereg} vs ${o.ereg}`);
    if (c.exitCode !== o.exitCode) problems.push(`${c.name}: exit ${c.exitCode} vs ${o.exitCode}`);
    if (tx !== o.tx.join(",")) problems.push(`${c.name}: TX differs`);
    for (let r = 0; r < 16; r++) {
      if (cm.cores[i].machine.regs[r] !== om.cores[i].machine.regs[r]) problems.push(`${c.name}: R${r} differs`);
    }
    return { name: c.name, cycle: c.cycle, ereg: c.ereg, exit: c.exitCode, tx };
  });
  return {
    profileId: p.id,
    program,
    ok: problems.length === 0,
    compositeTicks: cr.ticks,
    omkarTicks: or.ticks,
    compositeEnergy,
    omkarEnergy: or.energy.total,
    cores,
    problems,
    expected,
    checksum: om.peekShared(chkAddr),
  };
}

export const LEGACY_TWIN_PROFILES = SYSTEM_PROFILES;

/* ========================================================================== *
 *  Running programs — the shared path of every twin
 * ========================================================================== */

export interface ProgramBuild {
  /** One GASM source per core, in core order (shorter arrays are padded with IDLE). */
  sources: string[];
  /** The first source runs on EVERY core (the program decides its role by COREID). */
  broadcast?: boolean;
  /** Expected observable answer (for verdicts). */
  expected?: number;
  expectedText?: string;
}

export const IDLE_GASM = `; idle core
        .org 0
        HALT 0
`;

/** Assemble a program build onto a fresh machine and run it to completion. */
export function runProgram(graph: ChipGraph, build: ProgramBuild, maxTicks?: number): OmkResult {
  const m = new OmkMachine(graph);
  const n = m.cores.length;
  const srcs = build.broadcast && build.sources.length > 0 ? Array(n).fill(build.sources[0]) : build.sources;
  const sources = srcs.length >= n ? srcs.slice(0, n) : [...srcs, ...Array(n - srcs.length).fill(IDLE_GASM)];
  sources.forEach((src, i) => m.loadSource(i, src));
  return m.run(maxTicks);
}

/* ========================================================================== *
 *  THE UNIVERSAL TWIN PROOF — one program, every chip, same answer
 * ========================================================================== */

export interface TwinRow {
  classId: string;
  name: string;
  compatibility: string;
  chipHash: string;
  supported: boolean;
  ticks: number;
  energy: number;
  idleEnergy: number;
  coreCount: number;
  resultHash: string;
  attestation: string;
  verdict: "SAME" | "DIFFERENT" | "N/A";
  note: string;
}

export interface UniversalTwinReport {
  programId: string;
  title: string;
  expected?: number;
  rows: TwinRow[];
  supported: number;
  same: number;
  /** The shared answer hash across every supported class (null if they disagree). */
  answerHash: string | null;
  allSame: boolean;
}

export type ProgramRequirement = "core" | "fabric" | "tensor" | "custom";

export interface OmkProgram {
  id: string;
  title: string;
  blurb: string;
  requires: ProgramRequirement;
  build: (graph: ChipGraph, info: GraphInfo) => ProgramBuild;
  /** Parse the observable answer from a run (for the table). */
  readAnswer: (r: OmkResult) => { value?: number; ok: boolean; note: string };
}

export function universalTwin(program: OmkProgram, classes: ChipGraph[] = OMKAR_CLASSES): UniversalTwinReport {
  const built = classes.map((g) => {
    const supported = graphSupports(g, program.requires);
    if (!supported) {
      return {
        classId: g.id, name: g.name, compatibility: g.compatibility, chipHash: chipHashOf(g), supported: false,
        ticks: 0, energy: 0, idleEnergy: 0, coreCount: g.blocks.filter((b) => b.kind === "core").length,
        resultHash: "-", attestation: "-", verdict: "N/A" as const,
        note: `no ${program.requires} block on this chip`, ok: false,
      };
    }
    const r = runProgram(g, program.build(g, describeGraph(g)));
    const ans = program.readAnswer(r);
    return {
      classId: g.id, name: g.name, compatibility: g.compatibility, chipHash: r.chipHash, supported: true,
      ticks: r.ticks, energy: r.energy.total, idleEnergy: r.energy.idle,
      coreCount: r.cores.length, resultHash: r.resultHash, attestation: r.attestation,
      verdict: "DIFFERENT" as const,
      note: ans.note, ok: r.completed && ans.ok,
    };
  });
  const sup = built.filter((r) => r.supported);
  const hashes = new Set(sup.map((r) => r.resultHash));
  const answerHash = sup.length > 0 && hashes.size === 1 ? sup[0].resultHash : null;
  const allSame = sup.length > 0 && hashes.size === 1 && sup.every((r) => r.ok);
  const rows: TwinRow[] = built.map(({ ok, ...r }) => ({
    ...r,
    verdict: r.supported ? (allSame ? "SAME" : "DIFFERENT") : "N/A",
  }));
  const first = classes.find((g) => graphSupports(g, program.requires));
  const expected = first ? program.build(first, describeGraph(first)).expected : undefined;
  return {
    programId: program.id,
    title: program.title,
    expected,
    rows,
    supported: sup.length,
    same: rows.filter((r) => r.verdict === "SAME").length,
    answerHash,
    allSame,
  };
}

/* ========================================================================== *
 *  OMKAR-X (Iteration 24 "THE HYPER-FABRIC") — Elastic Multi-Node Datacenter
 *  Super-Chip over GSP-2/QUIC with Tensor/Dataflow Sharding & Per-Core MMIO
 * ========================================================================== */

export const OMKAR_X_VERSION = "OMKAR-X v2.4 (GSP-2/QUIC Multi-Node Super-Chip)";

export {
  runOmkarXMultiNodeFabric,
  buildDefaultOmkarXClusterNodes,
  encodeGsp2QuicFrame,
  decodeGsp2QuicFrame,
  type OmkarXNodeSpec,
  type Gsp2QuicFrame,
  type OmkarXShardExecutionReport,
  type OmkarXMultiNodeReport,
  type PerCoreIsolatedMmioState,
} from "./hyper-fabric";

