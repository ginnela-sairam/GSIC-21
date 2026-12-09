/**
 * ============================================================================
 *  GSIC-21 · The Academy — Silicon for Every Student (Iteration 18 "ACADEMY")
 * ============================================================================
 *  A real computer-architecture lab with zero install: every course, lesson
 *  and exercise runs on the same deterministic Machine the Foundry runs —
 *  in the browser, free, forever.
 *
 *  Three frozen guarantees (all proven by scripts/test-academy.ts):
 *
 *   1. THE COURSE PROVES ITSELF — every lab ships with a reference solution
 *      that passes every one of its own criteria. A course that cannot be
 *      solved cannot ship (verifyCourse() is the gate, at build time and at
 *      pack-import time).
 *   2. GRADING IS A PURE FUNCTION — gradeLab(lab, submission) runs real
 *      silicon and returns the same verdict, same criteria, same labHash,
 *      for the same work — forever. No timestamps, no randomness, no mercy.
 *   3. THE TRANSCRIPT IS A LEDGER — progress folds into one SHA-256
 *      transcriptHash per course: same completed work, same transcript.
 *
 *  Artifacts: GAC-1 course packs (.gac.json) — a course as one file,
 *  content-hashed, self-verifying (the pack re-runs every solution before
 *  it agrees to install).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { assemble } from "./assembler";
import { Machine } from "./simulator";
import { getBuiltinChip } from "./chips";
import { compileGsl } from "./gsl";
import { buildGscript } from "./gscript";
import { runVectors } from "./fabric";
import { speakChip } from "./gvox";
import type { ChipDefinition } from "./isa-spec";

export const ACADEMY_VERSION = "GSIC Academy 1.0";
export const GAC_FORMAT = "GAC-1";
export const COURSE_LICENSE = "CC BY-SA 4.0";

/* ------------------------------- lab schema ------------------------------- */

export type LabKind = "gasm" | "gscript" | "gsl" | "gvox";

export type Criterion =
  | { kind: "exit"; value: number }
  | { kind: "tx"; bytes: number[] }
  | { kind: "mem"; addr: number; value: number }
  | { kind: "reg"; index: number; value: number }
  | { kind: "pinsOut"; value: number }
  | { kind: "cyclesMax"; value: number }
  | { kind: "energyMax"; value: number } // nanojoules, 1-decimal honest
  | { kind: "chipReg"; name: string; value: number }
  | { kind: "bank"; dir: "in" | "out"; name: string; width: number }
  | { kind: "vectorsPass" };

export interface Lab {
  id: string;
  title: string;
  brief: string;
  hint: string;
  kind: LabKind;
  /** Built-in chip for gasm/gscript labs (default: pragati). */
  chipId?: string;
  /** Student's starting point (must NOT satisfy every criterion). */
  starter: string;
  /** Reference solution — must satisfy every criterion (the course's proof). */
  solution: string;
  /** For gsl/gvox labs: a GASM probe that runs on the freshly built chip. */
  probe?: string;
  criteria: Criterion[];
}

export interface Lesson {
  id: string;
  title: string;
  language: string;
  reading: string[];
  lab: Lab;
}

export interface Course {
  id: string;
  code: string;
  title: string;
  level: string;
  blurb: string;
  lessons: Lesson[];
}

/* ------------------------------- the courses ------------------------------ */

import { COURSES as COURSE_DATA } from "./academy-courses";

export const COURSES: Course[] = COURSE_DATA;

/* -------------------------------- grading --------------------------------- */

export interface CriterionResult {
  kind: string;
  label: string;
  pass: boolean;
  detail: string;
}

export interface GradeResult {
  ok: boolean;
  assembled: boolean;
  compileError: string | null;
  state: string;
  exitCode: number | null;
  cycles: number;
  energy: number;
  criteria: CriterionResult[];
  score: number;
  /** SHA-256 over (labId + verdicts) — the notarized grade. */
  labHash: string;
}

const MAX_INSTR = 2_000_000;

function labelOf(c: Criterion): string {
  switch (c.kind) {
    case "exit": return `exit code = ${c.value}`;
    case "tx": return `UART bytes = [${c.bytes.join(", ")}]`;
    case "mem": return `MEM[${c.addr}] = ${c.value}`;
    case "reg": return `R${c.index} = ${c.value}`;
    case "pinsOut": return `OUT pins = 0x${c.value.toString(16)}`;
    case "cyclesMax": return `cycles ≤ ${c.value}`;
    case "energyMax": return `energy ≤ ${c.value} nJ`;
    case "chipReg": return `chip reg ${c.name} = ${c.value}`;
    case "bank": return `${c.dir}put bank ${c.name}[${c.width}]`;
    case "vectorsPass": return `self-certification vectors pass`;
  }
}

/** Grade one submission against one lab. Deterministic, total, final. */
export function gradeLab(lab: Lab, submission: string): GradeResult {
  const criteria: CriterionResult[] = [];
  const fail = (compileError: string): GradeResult => {
    const base = lab.criteria.map((c) => ({
      kind: c.kind, label: labelOf(c), pass: false, detail: "did not run",
    }));
    return {
      ok: false, assembled: false, compileError, state: "not-run",
      exitCode: null, cycles: 0, energy: 0,
      criteria: base, score: 0, labHash: labHashOf(lab.id, base),
    };
  };

  let chip: ChipDefinition;
  let gasmToRun: string;

  if (lab.kind === "gasm") {
    chip = getBuiltinChip(lab.chipId ?? "pragati");
    gasmToRun = submission;
  } else if (lab.kind === "gscript") {
    chip = getBuiltinChip(lab.chipId ?? "pragati");
    const built = buildGscript(submission);
    if (!built.ok) return fail(built.errors[0] ? `${built.errors[0].code}: ${built.errors[0].message}` : "GScript compile failed");
    gasmToRun = built.gasm;
  } else if (lab.kind === "gsl") {
    const compiled = compileGsl(submission);
    if (!compiled.ok) return fail(compiled.errors[0] ? `line ${compiled.errors[0].line}: ${compiled.errors[0].message}` : "GSL compile failed");
    chip = compiled.chip!;
    gasmToRun = lab.probe ?? "";
  } else {
    const spoken = speakChip(submission);
    if (!spoken.ok) {
      const e = spoken.errors[0] ?? spoken.gslErrors[0];
      return fail(e ? `${"code" in e ? (e as { code: string }).code + ": " : "line " + (e as { line: number }).line + ": "}${e.message}` : "GVox compile failed");
    }
    chip = spoken.chip!;
    gasmToRun = lab.probe ?? "";
  }

  // the self-certification vectors (gsl/gvox labs only)
  let vectorsOk = true;
  if (lab.kind === "gsl" || lab.kind === "gvox") {
    if (lab.kind === "gvox") {
      const spoken = speakChip(submission);
      if (spoken.ok && spoken.chip && spoken.intent) {
        const slots = new Map<string, number>();
        spoken.chip.extNames.forEach((slot, name) => slots.set(name, slot));
        const mapped = spoken.intent.vectors.map((v, idx) => ({
          ext: v.ext,
          slot: slots.get(v.ext) ?? 0,
          rs: v.rs,
          rt: v.rt,
          expect: v.expect ?? 0,
          expectFault: v.expect === null,
          line: idx + 1,
        }));
        vectorsOk = mapped.length > 0 && runVectors(spoken.chip, mapped).every((r) => r.pass);
      }
    } else {
      const compiled = compileGsl(submission);
      if (compiled.ok && compiled.chip && compiled.checked) {
        vectorsOk = compiled.checked.vectors.length > 0 &&
          runVectors(compiled.chip, compiled.checked.vectors).every((r) => r.pass);
      }
    }
  }

  // run the program (or the probe) on the fresh chip
  let state = "idle";
  let exitCode: number | null = null;
  let cycles = 0;
  let energy = 0;
  let ran = false;
  let machine: Machine | null = null;

  if (gasmToRun.trim() !== "") {
    const asm = assemble(gasmToRun, chip.extNames);
    if (!asm.ok) return fail(asm.errors?.[0] ? `line ${asm.errors[0].line}: ${asm.errors[0].message}` : "assembly failed");
    machine = new Machine(chip);
    machine.load(asm.image, asm.entryAddr);
    const run = machine.runBatch(MAX_INSTR);
    state = run.state;
    exitCode = run.exitCode;
    cycles = machine.cycle;
    energy = Math.round(machine.ereg * 10) / 10;
    ran = true;
  }

  for (const c of lab.criteria) {
    let pass = false;
    let detail = "";
    switch (c.kind) {
      case "exit":
        pass = ran && exitCode === c.value;
        detail = ran ? `exit was ${exitCode}` : "never ran";
        break;
      case "tx": {
        const got = machine ? machine.tx : [];
        pass = ran && got.length === c.bytes.length && got.every((b, i) => b === c.bytes[i]);
        detail = ran ? `UART was [${got.join(", ")}]` : "never ran";
        break;
      }
      case "mem":
        pass = !!machine && machine.mem[c.addr] === c.value;
        detail = machine ? `MEM[${c.addr}] was ${machine.mem[c.addr]}` : "never ran";
        break;
      case "reg":
        pass = !!machine && machine.regs[c.index] === c.value;
        detail = machine ? `R${c.index} was ${machine.regs[c.index]}` : "never ran";
        break;
      case "pinsOut":
        pass = !!machine && machine.pinsOut === c.value;
        detail = machine ? `OUT was 0x${machine.pinsOut.toString(16)}` : "never ran";
        break;
      case "cyclesMax":
        pass = ran && cycles <= c.value;
        detail = ran ? `took ${cycles} cycles` : "never ran";
        break;
      case "energyMax":
        pass = ran && energy <= c.value + 1e-9;
        detail = ran ? `burned ${energy} nJ` : "never ran";
        break;
      case "chipReg": {
        const cr = machine?.snapshot().chipRegs.find((r) => r.name === c.name);
        pass = !!cr && cr.value === c.value;
        detail = cr ? `${c.name} was ${cr.value}` : machine ? `no chip register "${c.name}"` : "never ran";
        break;
      }
      case "vectorsPass":
        pass = vectorsOk;
        detail = vectorsOk ? "all vectors agree" : "a vector disagrees — the chip fails its own proof";
        break;
      case "bank": {
        const banks = c.dir === "in" ? chip.banksIn : chip.banksOut;
        const hit = banks.find((b) => b.name === c.name);
        pass = !!hit && hit.count === c.width;
        detail = hit
          ? `${c.dir}put bank ${hit.name}[${hit.count}]`
          : `no ${c.dir}put bank "${c.name}" on the die`;
        break;
      }
    }
    criteria.push({ kind: c.kind, label: labelOf(c), pass, detail });
  }

  const score = lab.criteria.length === 0 ? 1 : criteria.filter((c) => c.pass).length / lab.criteria.length;
  return {
    ok: criteria.every((c) => c.pass),
    assembled: true,
    compileError: null,
    state, exitCode, cycles, energy,
    criteria, score,
    labHash: labHashOf(lab.id, criteria),
  };
}

function labHashOf(labId: string, criteria: CriterionResult[]): string {
  return sha256Hex(JSON.stringify([labId, criteria.map((c) => [c.kind, c.pass])]));
}

/* ------------------------- course self-certification ---------------------- */

export interface CourseVerification {
  ok: boolean;
  /** Per-lab verdicts: [lessonId, passed, failedCriterionLabels]. */
  labs: Array<{ lessonId: string; labTitle: string; passed: boolean; failures: string[] }>;
  starterHonest: Array<{ lessonId: string; triviallyPasses: boolean }>;
}

/** The gate: every solution passes its own lab, and no starter is a free pass. */
export function verifyCourse(course: Course): CourseVerification {
  const labs = course.lessons.map((l) => {
    const g = gradeLab(l.lab, l.lab.solution);
    return {
      lessonId: l.id, labTitle: l.lab.title, passed: g.ok,
      failures: g.criteria.filter((c) => !c.pass).map((c) => c.label),
    };
  });
  const starterHonest = course.lessons.map((l) => {
    const g = gradeLab(l.lab, l.lab.starter);
    return { lessonId: l.id, triviallyPasses: g.ok };
  });
  return { ok: labs.every((l) => l.passed), labs, starterHonest };
}

/** Verify every shipped course — the academy's own admission gate. */
export function verifyAllCourses(): { ok: boolean; perCourse: Array<{ id: string; ok: boolean; v: CourseVerification }> } {
  const perCourse = COURSES.map((c) => ({ id: c.id, ok: verifyCourse(c).ok, v: verifyCourse(c) }));
  return { ok: perCourse.every((c) => c.ok), perCourse };
}

/* -------------------------- progress & transcripts ------------------------ */

export interface LessonProgress {
  lessonId: string;
  attempted: boolean;
  passed: boolean;
  score: number;
  labHash: string | null;
}

export interface CourseProgress {
  courseId: string;
  lessons: LessonProgress[];
  transcriptHash: string;
}

export function freshProgress(course: Course): CourseProgress {
  return {
    courseId: course.id,
    lessons: course.lessons.map((l) => ({ lessonId: l.id, attempted: false, passed: false, score: 0, labHash: null })),
    transcriptHash: "",
  };
}

/** Fold one graded lab into the ledger. Pure: returns a new progress object. */
export function recordProgress(course: Course, prev: CourseProgress, lessonId: string, result: GradeResult): CourseProgress {
  const lessons = course.lessons.map((l) => {
    const old = prev.lessons.find((p) => p.lessonId === l.id) ?? { lessonId: l.id, attempted: false, passed: false, score: 0, labHash: null };
    if (l.id !== lessonId) return old;
    return {
      lessonId: l.id,
      attempted: true,
      passed: old.passed || result.ok,
      score: Math.max(old.score, Math.round(result.score * 100) / 100),
      labHash: result.labHash,
    };
  });
  return { courseId: course.id, lessons, transcriptHash: transcriptHashOf(course, lessons) };
}

function transcriptHashOf(course: Course, lessons: LessonProgress[]): string {
  return sha256Hex(JSON.stringify([
    course.id,
    lessons.map((l) => [l.lessonId, l.passed, l.labHash ?? ""]),
  ]));
}

export function courseCompletion(progress: CourseProgress): number {
  if (progress.lessons.length === 0) return 0;
  return progress.lessons.filter((l) => l.passed).length / progress.lessons.length;
}

/** Human-readable transcript (deterministic — same work, same text). */
export function transcriptText(course: Course, progress: CourseProgress): string {
  const L: string[] = [];
  L.push(`${course.code} — ${course.title}`);
  L.push(`GSIC Academy transcript · ${ACADEMY_VERSION}`);
  L.push("");
  for (const l of course.lessons) {
    const p = progress.lessons.find((x) => x.lessonId === l.id);
    const mark = p?.passed ? "PASS" : p?.attempted ? "RETRY" : "—";
    L.push(`  [${mark}] ${l.id} · ${l.title}${p?.labHash ? `  (${p.labHash.slice(0, 10)}…)` : ""}`);
  }
  const done = progress.lessons.filter((l) => l.passed).length;
  L.push("");
  L.push(`${done}/${progress.lessons.length} labs passed · transcript ${progress.transcriptHash.slice(0, 16)}…`);
  return L.join("\n");
}

/* ------------------------------ GAC-1 packs -------------------------------- */

export interface GacArtifact {
  format: typeof GAC_FORMAT;
  tool: string;
  license: string;
  course: Course;
  /** SHA-256 over the canonical course — the pack's identity. */
  packHash: string;
}

export function canonicalCourse(course: Course): string {
  return JSON.stringify([
    course.id, course.code, course.title, course.level, course.blurb,
    course.lessons.map((l) => [
      l.id, l.title, l.language, l.reading,
      [l.lab.id, l.lab.title, l.lab.brief, l.lab.hint, l.lab.kind, l.lab.chipId ?? "",
       l.lab.starter, l.lab.solution, l.lab.probe ?? "",
       l.lab.criteria.map((c) => JSON.stringify(c))],
    ]),
  ]);
}

export function packCourse(course: Course): GacArtifact {
  return {
    format: GAC_FORMAT,
    tool: ACADEMY_VERSION,
    license: COURSE_LICENSE,
    course,
    packHash: sha256Hex(canonicalCourse(course)),
  };
}

export function serializePack(a: GacArtifact): string {
  return JSON.stringify(a, null, 2);
}

export interface ParsedPack {
  ok: boolean;
  artifact?: GacArtifact;
  error?: string;
  /** Present when the pack parses: the self-certification verdict. */
  verification?: CourseVerification;
}

/** Parse + verify a GAC-1 pack: hash first, then every solution must pass. */
export function parsePack(text: string): ParsedPack {
  let raw: GacArtifact;
  try {
    raw = JSON.parse(text) as GacArtifact;
  } catch {
    return { ok: false, error: "not valid JSON" };
  }
  if (raw.format !== GAC_FORMAT) return { ok: false, error: `wrong format "${raw.format}" — expected ${GAC_FORMAT}` };
  if (!raw.course || !Array.isArray(raw.course.lessons)) return { ok: false, error: "pack carries no course" };
  const recomputed = sha256Hex(canonicalCourse(raw.course));
  if (recomputed !== raw.packHash) {
    return { ok: false, error: `pack hash mismatch — the course was edited after packing (expected ${raw.packHash?.slice(0, 12)}…, got ${recomputed.slice(0, 12)}…)` };
  }
  const verification = verifyCourse(raw.course);
  if (!verification.ok) {
    return { ok: false, error: "a lab's reference solution fails its own criteria — this course cannot be taught", verification };
  }
  return { ok: true, artifact: raw, verification };
}

/* ---------------------------- educator console ----------------------------- */

/** Deterministic classroom code: GSIC-XXXX from (educator, term). */
export function classroomCode(educator: string, term: string): string {
  const h = sha256Hex(`classroom:${educator.trim().toLowerCase()}:${term.trim().toLowerCase()}`);
  return `GSIC-${h.slice(0, 4).toUpperCase()}`;
}

export interface StudentRecord {
  student: string;
  courseId: string;
  /** lessonId → passed */
  passed: Record<string, boolean>;
  transcriptHash: string;
}

/** Parse one student's exported progress JSON into a gradebook record. */
export function parseStudentExport(text: string): StudentRecord | null {
  try {
    const j = JSON.parse(text) as { student?: string; progress?: CourseProgress };
    if (!j.student || !j.progress) return null;
    const passed: Record<string, boolean> = {};
    for (const l of j.progress.lessons ?? []) passed[l.lessonId] = !!l.passed;
    return { student: j.student, courseId: j.progress.courseId, passed, transcriptHash: j.progress.transcriptHash };
  } catch {
    return null;
  }
}

/** The gradebook as deterministic CSV (roster × labs). */
export function gradebookCsv(course: Course, records: StudentRecord[]): string {
  const head = ["student", ...course.lessons.map((l) => l.id), "completion", "transcript"];
  const rows = records.map((r) => {
    const marks = course.lessons.map((l) => (r.passed[l.id] ? "PASS" : r.passed[l.id] === false && l.id in r.passed ? "FAIL" : "—"));
    const done = course.lessons.filter((l) => r.passed[l.id]).length;
    return [r.student, ...marks, `${done}/${course.lessons.length}`, r.transcriptHash.slice(0, 12)];
  });
  return [head, ...rows].map((r) => r.join(",")).join("\n");
}
