/**
 * ============================================================================
 *  GSIC-21 · UNIVERSAL CHIP COMPATIBILITY LAYER — System Profiles
 *  (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  "If a user wants to run an Apple M3, an M5, or any other chip or block —
 *   it must run, fully functional."
 *
 *  THE CLEAN-ROOM ANSWER
 *  ---------------------
 *  GSIC-21 cannot ship anyone's proprietary silicon — and never will. What
 *  it CAN ship — completely, freely, legally — is the ARCHITECTURE CLASS:
 *
 *    · the hybrid performance/efficiency core topology (P-cores + E-cores),
 *      a publicly documented microarchitecture concept;
 *    · unified shared memory at word granularity;
 *    · an accelerator complex — where the proprietary GPU would sit, we
 *      place the OPEN TEJAS fabric. The GPU end card applies inside
 *      compatibility systems too: M3-class with the GPU deleted and TEJAS
 *      in its seat.
 *
 *  Every profile is a small JSON document (format GSIC-SYSTEM-1). Anyone
 *  can write one — "any other chips or blocks" is a file, not a permission.
 *  See systems/ in the repository for the living gallery.
 *
 *  HONESTY NOTE: these are educational architectural models executing the
 *  open AISC-1 ISA. They are NOT cycle-models of any commercial part, and
 *  no proprietary RTL, microcode, or ISA encoding is used or reverse-
 *  engineered. "M3-class" names a public design archetype, the way
 *  "IBM-PC-compatible" once did.
 * ============================================================================
 */

import type { CoreSpec, SystemProfileDef } from "./composite";
import { FAB_WINDOW } from "./composite";

/* ========================================================================== *
 *  Built-in profiles — the compatibility catalog
 * ========================================================================== */

/** Place the system window at the top of the core address space. */
function topWindow(sharedWords: number, coreWords = 16384): number {
  return coreWords - FAB_WINDOW - sharedWords;
}

const CLEAN_ROOM_NOTE =
  "Clean-room educational model: public microarchitecture concepts only — no proprietary RTL, microcode, or ISA encodings.";

export const PROFILE_M3_CLASS: SystemProfileDef = {
  format: "GSIC-SYSTEM-1",
  id: "m3-class",
  name: "M3-Class Hybrid SoC",
  compatibility: "M3-class topology (clean-room)",
  desc:
    "The performance-hybrid archetype of the M3 generation: four performance cores, four efficiency cores, " +
    "unified shared memory, and an accelerator complex — with the proprietary GPU deleted and the open " +
    "TEJAS fabric in its seat. The GPU end card, applied to compatibility itself.",
  process: "CLOUD-180",
  cores: [
    { name: "P0", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P1", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P2", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P3", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "E0", kind: "E", ipc: 1, energyScale: 0.6 },
    { name: "E1", kind: "E", ipc: 1, energyScale: 0.6 },
    { name: "E2", kind: "E", ipc: 1, energyScale: 0.6 },
    { name: "E3", kind: "E", ipc: 1, energyScale: 0.6 },
  ],
  memory: { words: 2048 },
  fabric: { rows: 6, cols: 8 },
  sharedBase: topWindow(2048),
  notes: [
    CLEAN_ROOM_NOTE,
    "P/E hybrid clusters + unified memory: the public M3-class design archetype.",
    "GPU/NE complex replaced by TEJAS-1 (8×6 = 48 PEs) — open silicon in the accelerator seat.",
  ],
};

export const PROFILE_M5_CLASS: SystemProfileDef = {
  format: "GSIC-SYSTEM-1",
  id: "m5-class",
  name: "M5-Class Hybrid SoC (projected)",
  compatibility: "M5-class topology (clean-room, projected)",
  desc:
    "The next generation of the hybrid archetype, projected forward the way the community expects it: " +
    "more efficiency cores, a wider accelerator fabric, a denser unified-memory map, and a next-node " +
    "process label. A demonstration that GSIC profiles describe FUTURE chips as fluently as present ones — " +
    "when the real one lands, the profile is already running.",
  process: "CLOUD-120",
  cores: [
    { name: "P0", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P1", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P2", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "P3", kind: "P", ipc: 2, energyScale: 1.0 },
    { name: "E0", kind: "E", ipc: 1, energyScale: 0.55 },
    { name: "E1", kind: "E", ipc: 1, energyScale: 0.55 },
    { name: "E2", kind: "E", ipc: 1, energyScale: 0.55 },
    { name: "E3", kind: "E", ipc: 1, energyScale: 0.55 },
    { name: "E4", kind: "E", ipc: 1, energyScale: 0.55 },
    { name: "E5", kind: "E", ipc: 1, energyScale: 0.55 },
  ],
  memory: { words: 4096 },
  fabric: { rows: 8, cols: 8 },
  sharedBase: topWindow(4096),
  notes: [
    CLEAN_ROOM_NOTE,
    "A projection, freely stated as one: 4P + 6E, 64-PE fabric, 4096-word unified map.",
    "GSIC profiles are forward-compatible by design — describe tomorrow's chip today.",
  ],
};

export const PROFILE_GSIC_ONE: SystemProfileDef = {
  format: "GSIC-SYSTEM-1",
  id: "gsic-one",
  name: "GSIC-ONE — The Native System",
  compatibility: "GSIC-native",
  desc:
    "Our own reference system: one performance AISC-1 core and the TEJAS-1 fabric, unified memory between. " +
    "The minimal honest post-GPU machine — every GSIC concept visible on one die.",
  process: "CLOUD-180",
  cores: [{ name: "P0", kind: "P", ipc: 2, energyScale: 1.0 }],
  memory: { words: 1024 },
  fabric: { rows: 4, cols: 8 },
  sharedBase: topWindow(1024),
  notes: [
    "The GSIC-native reference: no compatibility pretense, pure AISC + TEJAS.",
    "The machine the End-Card Benchmarks run on, in system form.",
  ],
};

export const PROFILE_MCU_CLASS: SystemProfileDef = {
  format: "GSIC-SYSTEM-1",
  id: "mcu-class",
  name: "MCU-Class Microcontroller",
  compatibility: "Embedded MCU class",
  desc:
    "The embedded archetype: one efficiency core, a small unified SRAM, no accelerator. The class that runs " +
    "the physical world — and the class the Physical Bridge (Iteration 6) will speak to first.",
  process: "CLOUD-180",
  cores: [{ name: "E0", kind: "E", ipc: 1, energyScale: 0.6 }],
  memory: { words: 256 },
  fabric: null,
  sharedBase: topWindow(256),
  notes: [
    CLEAN_ROOM_NOTE,
    "The teaching machine: interrupts, GPIO, UART — one core, full determinism.",
    "No fabric: an honest MCU. The physical world does not need a GPU.",
  ],
};

export const SYSTEM_PROFILES: SystemProfileDef[] = [
  PROFILE_M3_CLASS,
  PROFILE_M5_CLASS,
  PROFILE_GSIC_ONE,
  PROFILE_MCU_CLASS,
];

export function getProfile(id: string): SystemProfileDef | undefined {
  return SYSTEM_PROFILES.find((p) => p.id === id);
}

/* ========================================================================== *
 *  The open profile format — "any other chips or blocks" is a file
 * ========================================================================== */

export interface ProfileParseResult {
  ok: boolean;
  errors: string[];
  profile?: SystemProfileDef;
}

/** Validate a profile definition (used for built-ins, imports, and gallery). */
export function validateProfile(p: Partial<SystemProfileDef>): string[] {
  const errors: string[] = [];
  if (p.format !== "GSIC-SYSTEM-1") errors.push("format must be \"GSIC-SYSTEM-1\"");
  if (!p.id || !/^[a-z0-9-]{2,32}$/.test(p.id)) errors.push("id must be kebab-case, 2..32 chars");
  if (!p.name || p.name.length < 2) errors.push("name is required");
  if (!p.cores || p.cores.length === 0) errors.push("at least one core is required");
  if (p.cores) {
    if (p.cores.length > 16) errors.push("at most 16 cores (TEJAS-1 era limit)");
    const names = new Set<string>();
    for (const c of p.cores as CoreSpec[]) {
      if (!c.name || names.has(c.name)) errors.push(`core name '${c.name}' missing or duplicated`);
      names.add(c.name);
      if (c.kind !== "P" && c.kind !== "E") errors.push(`core '${c.name}': kind must be 'P' or 'E'`);
      if (!Number.isInteger(c.ipc) || c.ipc < 1 || c.ipc > 8) errors.push(`core '${c.name}': ipc must be 1..8`);
      if (typeof c.energyScale !== "number" || c.energyScale <= 0 || c.energyScale > 10) {
        errors.push(`core '${c.name}': energyScale must be in (0, 10]`);
      }
    }
  }
  const words = p.memory?.words ?? 0;
  if (!Number.isInteger(words) || words < 64 || words > 12272) {
    errors.push("memory.words must be an integer in 64..12272");
  }
  if (p.fabric) {
    if (!Number.isInteger(p.fabric.rows) || p.fabric.rows < 2 || p.fabric.rows > 16) errors.push("fabric.rows must be 2..16");
    if (!Number.isInteger(p.fabric.cols) || p.fabric.cols < 2 || p.fabric.cols > 16) errors.push("fabric.cols must be 2..16");
  }
  if (!Number.isInteger(p.sharedBase) || (p.sharedBase ?? 0) < 256) {
    errors.push("sharedBase must be an integer ≥ 256");
  }
  if (Number.isInteger(p.sharedBase) && Number.isInteger(words)) {
    if (p.sharedBase! + FAB_WINDOW + words > 16384) {
      errors.push(`system window [${p.sharedBase}..${p.sharedBase! + FAB_WINDOW + words}) exceeds the 16384-word core space`);
    }
  }
  return errors;
}

/** Parse a user-supplied profile JSON — how the community adds chip classes. */
export function parseProfileJson(text: string): ProfileParseResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch (e: unknown) {
    return { ok: false, errors: [`invalid JSON: ${(e as Error).message}`] };
  }
  const p = raw as Partial<SystemProfileDef>;
  const errors = validateProfile(p);
  if (errors.length > 0) return { ok: false, errors };
  return {
    ok: true,
    errors: [],
    profile: {
      format: "GSIC-SYSTEM-1",
      id: p.id!,
      name: p.name!,
      compatibility: p.compatibility ?? "user-defined",
      desc: p.desc ?? "",
      process: p.process ?? "CLOUD-180",
      cores: p.cores!,
      memory: p.memory!,
      fabric: p.fabric ?? null,
      sharedBase: p.sharedBase!,
      notes: p.notes ?? ["User-defined profile (GSIC-SYSTEM-1)."],
    },
  };
}

/** Serialize a profile for the systems/ gallery (stable key order). */
export function serializeProfile(p: SystemProfileDef): string {
  const ordered = {
    format: p.format,
    id: p.id,
    name: p.name,
    compatibility: p.compatibility,
    desc: p.desc,
    process: p.process,
    cores: p.cores.map((c) => ({ name: c.name, kind: c.kind, ipc: c.ipc, energyScale: c.energyScale })),
    memory: p.memory,
    fabric: p.fabric,
    sharedBase: p.sharedBase,
    notes: p.notes,
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}

/* ========================================================================== *
 *  Address-map helper — for programs & docs
 * ========================================================================== */

export interface SystemMap {
  sharedBase: number;
  fabRegs: { name: string; addr: number; dir: "RO" | "WO"; desc: string }[];
  dataBase: number;
  dataEnd: number;
}

export function systemMapOf(p: SystemProfileDef): SystemMap {
  const dir = (n: string): "RO" | "WO" => ["TSTAT", "TCYC", "TERG", "TFIR", "TRUNS", "TTOTCYC"].includes(n) ? "RO" : "WO";
  const descs: Record<string, string> = {
    TSTAT: "fabric status: 0 idle · 1 busy · 2 done · 3 fault",
    TCFG: "select kernel index",
    TA: "stream A source address (shared memory)",
    TB: "stream B source address (shared memory)",
    TOUT: "drain destination address (shared memory)",
    TFIRE: "write 1 → fire the fabric",
    TCYC: "cycles of the last run (DMA included)",
    TERG: "energy of the last run, nJ × 100",
    TFIR: "PE firings of the last run",
    TRUNS: "total fabric runs",
    TTOTCYC: "total fabric cycles",
  };
  return {
    sharedBase: p.sharedBase,
    fabRegs: Object.entries(descs).map(([name, desc]) => ({
      name,
      addr: p.sharedBase + fabRegOffset(name),
      dir: dir(name),
      desc,
    })),
    dataBase: p.sharedBase + FAB_WINDOW,
    dataEnd: p.sharedBase + FAB_WINDOW + p.memory.words - 1,
  };
}

function fabRegOffset(name: string): number {
  const map: Record<string, number> = {
    TSTAT: 0, TCFG: 1, TA: 2, TB: 3, TOUT: 4, TFIRE: 5,
    TCYC: 6, TERG: 7, TFIR: 8, TRUNS: 9, TTOTCYC: 10,
  };
  return map[name] ?? 0;
}
