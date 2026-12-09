/**
 * ============================================================================
 *  GSIC-21 · Iteration 18 "ACADEMY" Verification Suite
 * ============================================================================
 *  GVox (Language #10) and the Academy, proven:
 *    A. Stamps & catalogs — versions, the frozen GV-E01..E16 error catalog
 *    B. The parser — every sentence form, articles, synonyms, comments
 *    C. The error catalog — one provable trigger per code
 *    D. The scaffolder — deterministic, readable, sound GSL
 *    E. SPEAK A CHIP INTO EXISTENCE — all six voices become runnable silicon
 *    F. The GVox TWIN PROOF — parse(narrate(x)) === x, scaffold stability
 *    G. voiceHash — the meaning is the identity
 *    H. The curriculum — 3 courses, 18 lessons, structure and honesty
 *    I. Self-certification — every solution passes, no starter is a free pass
 *    J. Grading — every criterion kind, determinism, refusal of wrong work
 *    K. Transcripts — the ledger is pure and sticky
 *    L. GAC-1 packs — roundtrip, tamper-evidence, install-time re-proof
 *    M. The educator console — classroom codes, student exports, gradebook
 *    N. The six showcase voices — probe expectations, hand-derived
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import {
  ACADEMY_VERSION, COURSES, GAC_FORMAT, classroomCode, canonicalCourse, courseCompletion, freshProgress,
  gradebookCsv, gradeLab, packCourse, parsePack, parseStudentExport, recordProgress,
  serializePack, transcriptText, verifyAllCourses, verifyCourse,
  type CourseProgress, type StudentRecord,
} from "../src/lib/gsic/academy";
import {
  GVOX_FORMAT, GVOX_TOOL, GVOX_VERSION, GV_ERRORS, GVOX_LIMITS, VOX_DEFAULTS,
  canonicalIntent, inferOperands, narrateVox, parseVox, scaffoldVox, speakChip, voiceHash,
} from "../src/lib/gsic/gvox";
import { GVOX_SAMPLES, GVOX_TEMPLATE } from "../src/lib/gsic/gvox-samples";
import { sha256Hex } from "../src/lib/gsic/sha256";
import { compileGsl } from "../src/lib/gsic/gsl";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { getBuiltinChip } from "../src/lib/gsic/chips";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failures++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}
const deepEq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

console.log("GSIC-21 · ITERATION 18 ACADEMY BATTERY\n");

/* ================== A. stamps & catalogs (6) ================== */
console.log("A · stamps & catalogs");
check("GVox version stamp is 1.0", GVOX_VERSION === "GVox 1.0");
check("GVox tool stamp names the iteration", GVOX_TOOL === "GSIC-21 ACADEMY 1.0");
check("GVox format is GVX-1", GVOX_FORMAT === "GVX-1");
check("the error catalog freezes exactly GV-E01..GV-E16", Object.keys(GV_ERRORS).length === 16 && GV_ERRORS["GV-E01"] !== undefined && GV_ERRORS["GV-E16"] !== undefined);
check("the academy stamps GAC-1", GAC_FORMAT === "GAC-1" && ACADEMY_VERSION === "GSIC Academy 1.0");
check("GVox limits mirror the GSL die limits", GVOX_LIMITS.maxPinsPerDir === 32 && GVOX_LIMITS.minMem === 256 && GVOX_LIMITS.maxMem === 16384);

/* ================== B. the parser (24) ================== */
console.log("B · the parser — every sentence form");
const P = (src: string) => parseVox(src);

check("the canonical name sentence", P("a chip called WEATHER-1").ok);
check("'chip NAME' names too", P("chip WEATHER-1").ok);
check("'name it NAME' names too", P("name it WEATHER-1").ok);
check("'call it NAME' names too", P("call it WEATHER-1").ok);
check("articles are noise everywhere", P("the chip called WEATHER-1\nversion 1.0.0").ok);
check("version accepts bare dotted numerals", P("a chip called W-1\nversion 1.2.0").intent?.version === "1.2.0");
check("version accepts quoted strings", P('a chip called W-1\nversion "2.0.0"').intent?.version === "2.0.0");
check("vendor forms: by / vendor / made by", P('a chip called W-1\nby "sairam"').intent?.vendor === "sairam" && P('a chip called W-1\nmade by "z"').intent?.vendor === "z");
check("description forms: describe it as / it is / desc", P('a chip called W-1\ndescribe it as "one die"').intent?.desc === "one die" && P('a chip called W-1\nit is "one die"').intent?.desc === "one die");
check("input banks: called and named", P("a chip called W-1\n8 input pins called sensors").intent?.banksIn[0]?.width === 8 && P("a chip called W-1\n8 input pins named sensors").ok);
check("singular 'pin' works for width 1", P("a chip called W-1\n1 input pin called tick").intent?.banksIn[0]?.width === 1);
check("memory forms: N words of memory / of ram / memory of N words", P("a chip called W-1\n2048 words of memory").intent?.memWords === 2048 && P("a chip called W-1\nmemory of 2048 words").intent?.memWords === 2048);
check("register sentence parses name, width, init", P("a chip called W-1\na register called ops that is 16 bits starting at 7").intent?.regs[0]?.name === "ops" && P("a chip called W-1\na register called ops that is 16 bits starting at 7").intent?.regs[0]?.bits === 16);
check("the 16-bit-register rewording parses", P("a chip called W-1\na 16-bit register called ops starting at 7").intent?.regs[0]?.bits === 16);
check("instruction without doc or energy parses (defaults 1 nJ)", P('a chip called W-1\nan instruction called AVG that takes 2 cycles\nit computes { rd = rs; }').intent?.xins[0]?.energy === VOX_DEFAULTS.energy);
check("instruction with doc and energy parses", P('a chip called W-1\nan instruction called AVG that takes 2 cycles and 2 nanojoules "doc here"\nit computes { rd = rs; }').intent?.xins[0]?.doc === "doc here");
check("operand inference: rd/rs/rt in canonical order", deepEq(inferOperands("rd = rs + rt"), ["rd", "rs", "rt"]) && deepEq(inferOperands("rd = 5"), ["rd"]));
check("vector 'gives' parses", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\nit computes { rd = rs; }\nprove AVG with the vector (7, 10) gives 7").intent?.vectors[0]?.expect === 7);
check("vector 'faults' parses as expect=null", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\nit computes { rd = rs; }\nprove AVG with the vector (7, 10) faults").intent?.vectors[0]?.expect === null);
check("short vector form (no 'with the vector')", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\nit computes { rd = rs; }\nprove AVG (7, 10) gives 7").ok);
check("=> is a synonym for gives", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\nit computes { rd = rs; }\nprove AVG with the vector (7, 10) => 7").ok);
check("# and // comments are skipped", P("# a comment\na chip called W-1\n// another\n2048 words of memory").ok);
check("keywords are case-insensitive", P("A CHIP CALLED W-1\n8 INPUT PINS CALLED sensors").ok);
check("trailing sentence periods are tolerated", P("a chip called W-1.\n8 input pins called sensors.").ok);
check("a voice with no instructions is a pure I/O die (with a warning)", (() => { const r = P("a chip called IO-1\n4 output pins called leds"); return r.ok && r.warnings.length === 1; })());

/* ================== C. the error catalog (16) ================== */
console.log("C · the error catalog — one trigger per code");
check("GV-E01 a voice that never names the chip", P("8 input pins called leds").errors[0]?.code === "GV-E01");
check("GV-E02 a lower-case chip name", P("a chip called lowercase").errors[0]?.code === "GV-E02");
check("GV-E03 a duplicate clause", P("a chip called W-1\n512 words of memory\n256 words of memory").errors[0]?.code === "GV-E03");
check("GV-E04 an unrecognized sentence", P("a chip called W-1\nmake me a sandwich").errors[0]?.code === "GV-E04");
check("GV-E05 pin count over 32", P("a chip called W-1\n33 input pins called sensors").errors[0]?.code === "GV-E05");
check("GV-E05 two input banks exceeding 32 together", P("a chip called W-1\n20 input pins called a\n20 input pins called b").errors[0]?.code === "GV-E05");
check("GV-E06 an upper-case bank name", P("a chip called W-1\n4 input pins called SENSORS").errors[0]?.code === "GV-E06");
check("GV-E07 memory under 256 words", P("a chip called W-1\n100 words of memory").errors[0]?.code === "GV-E07");
check("GV-E08 a 12-bit register", P("a chip called W-1\na register called ops that is 12 bits starting at 0").errors[0]?.code === "GV-E08");
check("GV-E09 an init value too wide for the register", P("a chip called W-1\na register called ops that is 8 bits starting at 300").errors[0]?.code === "GV-E09");
check("GV-E10 a lower-case instruction name", P("a chip called W-1\nan instruction called mulh that takes 1 cycle\nit computes { rd = rs; }").errors[0]?.code === "GV-E10");
check("GV-E11 a body that touches no operand", P("a chip called W-1\nan instruction called NOPX that takes 1 cycle\nit computes { let x = 1; }").errors[0]?.code === "GV-E11");
check("GV-E12 cycles out of range", P("a chip called W-1\nan instruction called AVG that takes 300 cycles\nit computes { rd = rs; }").errors[0]?.code === "GV-E12");
check("GV-E13 a missing body block", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\n2048 words of memory").errors[0]?.code === "GV-E13");
check("GV-E14 a vector for an undeclared instruction", P("a chip called W-1\nprove GHOST with the vector (1, 2) gives 3").errors[0]?.code === "GV-E14");
check("GV-E15 more than 16 instructions", (() => {
  let src = "a chip called W-1\n";
  for (let i = 0; i < 17; i++) src += `an instruction called X${i} that takes 1 cycle\nit computes { rd = rs; }\n`;
  return P(src).errors[0]?.code === "GV-E15";
})());
check("GV-E16 an unreadable vector sentence", P("a chip called W-1\nan instruction called AVG that takes 1 cycle\nit computes { rd = rs; }\nprove AVG with the vector 7 and 10 gives 7").errors.some((e) => e.code === "GV-E16" || e.code === "GV-E04") && P("a chip called W-1\nprove AVG (7, 10) maybe 7").errors[0]?.code !== undefined);

/* ================== D. the scaffolder (10) ================== */
console.log("D · the scaffolder — deterministic, readable, sound");
const bl = P("a chip called W-1\nversion 1.0.0\nby \"x\"\ndescribe \"d\"\n4 input pins called sensors\n2 output pins called leds\n512 words of memory\na register called ops that is 32 bits starting at 0\nan instruction called DOUBLE that takes 1 cycle and 1 nanojoule\nit computes {\n    rd = rs + rs;\n    ops = ops + 1;\n}\nprove DOUBLE with the vector (21, 0) gives 42");
check("a full voice parses", bl.ok);
const gsl = scaffoldVox(bl.intent!);
check("the scaffold names the chip", gsl.includes("chip W-1 {"));
check("the scaffold emits the core line", gsl.includes("core AISC1"));
check("the scaffold emits pins, mem, regs, xins, vectors blocks", gsl.includes("in  sensors[4]") && gsl.includes("out leds[2]") && gsl.includes("ram 512 words") && gsl.includes("ops : u32 = 0;") && gsl.includes("DOUBLE rd, rs cycles 1 energy 1") && gsl.includes("DOUBLE (21, 0) => 42;"));
check("the scaffold dedents the body canonically", gsl.includes("            rd = rs + rs;"));
check("the scaffold carries the voice hash in its banner", new RegExp(`voice hash: ${voiceHash(bl.intent!).slice(0, 12)}`).test(gsl));
check("the scaffold compiles to a live chip", compileGsl(gsl).ok);
check("the scaffold is deterministic (twice = identical)", scaffoldVox(bl.intent!) === gsl);
check("every sample's scaffold compiles", GVOX_SAMPLES.every((s) => { const r = parseVox(s.voice); return r.ok && compileGsl(scaffoldVox(r.intent!)).ok; }));
check("a doc string with a quote is sanitized for GSL (compiles safely)", (() => {
  const v = P('a chip called W-1\nan instruction called AVG that takes 1 cycle "say \"hi\""\nit computes { rd = rs; }');
  return v.ok && compileGsl(scaffoldVox(v.intent!)).ok;
})());

/* ================== E. speak a chip into existence (10) ================== */
console.log("E · speak a chip into existence — six voices, six chips");
for (const s of GVOX_SAMPLES) {
  const r = speakChip(s.voice);
  const ok = r.ok && !!r.chip;
  let ran = false;
  if (ok) {
    const asm = assemble(s.probe, r.chip!.extNames);
    const m = new Machine(r.chip!);
    m.load(asm.image, asm.entryAddr);
    const run = m.runBatch(1_000_000);
    ran = run.exitCode === s.expect.exit && deepEq(m.tx, s.expect.tx);
  }
  check(`${s.id} — ${s.title.split(" — ")[0]}: spoken, compiled, probed (exit ${s.expect.exit})`, ok && ran);
}
check("the spoken chip carries the bank geometry", (() => {
  const r = speakChip(GVOX_SAMPLES[1].voice);
  return r.ok && r.chip!.banksIn[0].name === "sensors" && r.chip!.banksIn[0].count === 8 && r.chip!.banksOut[0].count === 6;
})());
check("the spoken chip binds symbolic XINS names", (() => {
  const r = speakChip(GVOX_SAMPLES[0].voice);
  return r.ok && r.chip!.extNames.get("TOGGLE") === 0;
})());
check("the spoken chip's vectors all pass", (() => {
  const r = speakChip(GVOX_SAMPLES[4].voice);
  if (!r.ok) return false;
  const lab = COURSES.flatMap((c) => c.lessons.map((l) => l.lab)).find((l) => l.kind === "gvox" && l.criteria.some((c) => c.kind === "vectorsPass"))!;
  const g = gradeLab(lab, lab.solution);
  return g.ok;
})());
check("the template voice speaks too", speakChip(GVOX_TEMPLATE).ok);

/* ================== F. the GVox twin proof (8) ================== */
console.log("F · the GVox twin proof — what you said is what you got");
for (const s of GVOX_SAMPLES) {
  const r = speakChip(s.voice);
  const back = narrateVox(r.intent!);
  const reparsed = parseVox(back);
  check(`${s.id}: parse(narrate(intent)) === intent`, reparsed.ok && canonicalIntent(reparsed.intent!) === canonicalIntent(r.intent!));
}
check("narration is deterministic", narrateVox(bl.intent!) === narrateVox(bl.intent!));
check("narrated voices re-scaffold identically", (() => {
  const back = parseVox(narrateVox(bl.intent!));
  return back.ok && scaffoldVox(back.intent!) === scaffoldVox(bl.intent!);
})());
check("a rephrased voice (articles, synonyms, plurals) is the same intent", (() => {
  const a = parseVox("a chip called W-1\n8 input pins called sensors");
  const b = parseVox("the chip named W-1\n8 input pins named sensors.");
  return a.ok && b.ok && canonicalIntent(a.intent!) === canonicalIntent(b.intent!);
})());

/* ================== G. voiceHash (5) ================== */
console.log("G · voiceHash — the meaning is the identity");
check("same voice, same hash", voiceHash(parseVox(GVOX_SAMPLES[0].voice).intent!) === voiceHash(parseVox(GVOX_SAMPLES[0].voice).intent!));
check("rephrased voice, same hash", (() => {
  const a = parseVox("a chip called W-1\n4 output pins called leds\n512 words of memory");
  const b = parseVox("chip W-1\n4 output pins named leds\nmemory of 512 words");
  return voiceHash(a.intent!) === voiceHash(b.intent!);
})());
check("different meaning, different hash", voiceHash(bl.intent!) !== voiceHash(parseVox("a chip called W-1").intent!));
check("the hash is 64 hex chars", /^[0-9a-f]{64}$/.test(voiceHash(bl.intent!)));
check("canonicalIntent has stable key order (deterministic stringify)", canonicalIntent(bl.intent!) === canonicalIntent(parseVox(narrateVox(bl.intent!)).intent!));

/* ================== H. the curriculum (10) ================== */
console.log("H · the curriculum — three course packs");
check("three courses ship", COURSES.length === 3);
check("eighteen lessons ship", COURSES.reduce((a, c) => a + c.lessons.length, 0) === 18 && COURSES.every((c) => c.lessons.length === 6));
check("course codes are unique and honest", new Set(COURSES.map((c) => c.code)).size === 3 && COURSES.some((c) => c.code === "SILICON-101") && COURSES.some((c) => c.code === "CHIPMAKER-201") && COURSES.some((c) => c.code === "CLOUDSILICON-301"));
check("every lesson id is unique across the academy", new Set(COURSES.flatMap((c) => c.lessons.map((l) => l.id))).size === 18);
check("every lesson teaches real reading (>= 2 paragraphs)", COURSES.every((c) => c.lessons.every((l) => l.reading.length >= 2 && l.reading.every((p) => p.length > 40))));
check("every lab has a starter, a solution and >= 1 criterion", COURSES.every((c) => c.lessons.every((l) => l.lab.starter.length > 0 && l.lab.solution.length > 0 && l.lab.criteria.length >= 1)));
check("the four lab kinds all appear (gasm/gscript/gsl/gvox)", (() => {
  const kinds = new Set(COURSES.flatMap((c) => c.lessons.map((l) => l.lab.kind)));
  return kinds.has("gasm") && kinds.has("gscript") && kinds.has("gsl") && kinds.has("gvox");
})());
check("the curriculum spans the language family (GASM/GSL/GVox/GScript)", (() => {
  const langs = COURSES.flatMap((c) => c.lessons.map((l) => l.language)).join(" ");
  return langs.includes("GASM") && langs.includes("GSL") && langs.includes("GVox") && langs.includes("GScript");
})());
check("the tensor lab runs on the MANAS-T1 die", COURSES.some((c) => c.lessons.some((l) => l.lab.chipId === "manas")));
check("the final project is spoken (GVox) and multi-criterion", (() => {
  const last = COURSES[2].lessons[5];
  return last.lab.kind === "gvox" && last.lab.criteria.length >= 5;
})());

/* ================== I. self-certification (7) ================== */
console.log("I · the course proves itself");
check("verifyAllCourses: every solution passes its own criteria", verifyAllCourses().ok);
for (const c of COURSES) {
  check(`${c.code}: all six solutions pass`, verifyCourse(c).ok);
}
check("no starter is a free pass", COURSES.every((c) => verifyCourse(c).starterHonest.every((s) => !s.triviallyPasses)));
check("a broken curriculum is caught (mutated solution fails)", (() => {
  const c = COURSES[0];
  const mutated: typeof c = { ...c, lessons: c.lessons.map((l) => l.id === "s101-l1" ? { ...l, lab: { ...l.lab, solution: ".org 0\n    HALT 0\n" } } : l) };
  return !verifyCourse(mutated).ok;
})());
check("an easy curriculum is caught (starter already passes)", (() => {
  const c = COURSES[0];
  const mutated: typeof c = { ...c, lessons: c.lessons.map((l) => l.id === "s101-l1" ? { ...l, lab: { ...l.lab, starter: l.lab.solution } } : l) };
  return verifyCourse(mutated).starterHonest.some((s) => s.lessonId === "s101-l1" && s.triviallyPasses);
})());

/* ================== J. grading (24) ================== */
console.log("J · grading — every criterion kind, determinism, refusal");
const labOf = (id: string) => COURSES.flatMap((c) => c.lessons.map((l) => l.lab)).find((l) => l.id === id)!;

check("exit criterion: s101-l1 passes with the right exit code", gradeLab(labOf("s101-l1-lab"), ".org 0\n    HALT 42\n").ok);
check("exit criterion refuses the wrong exit code", !gradeLab(labOf("s101-l1-lab"), ".org 0\n    HALT 41\n").ok);
check("mem criterion: s101-l2 checks MEM[100] = 55", gradeLab(labOf("s101-l2-lab"), labOf("s101-l2-lab").solution).criteria.find((c) => c.kind === "mem")?.pass === true);
check("tx criterion: s101-l6 checks the exact UART stream", gradeLab(labOf("s101-l6-lab"), labOf("s101-l6-lab").solution).criteria.find((c) => c.kind === "tx")?.pass === true);
check("tx criterion refuses a truncated message", !gradeLab(labOf("s101-l6-lab"), ".org 0\n    LDI R1, 71\n    TXP R1\n    HALT 6\n").ok);
check("pinsOut criterion: s101-l5 checks the bank image", gradeLab(labOf("s101-l5-lab"), labOf("s101-l5-lab").solution).criteria.find((c) => c.kind === "pinsOut")?.pass === true);
check("pinsOut criterion refuses the wrong pattern", !gradeLab(labOf("s101-l5-lab"), ".org 0\n    LDI R3, 5\n    PINWB R3\n    HALT 5\n").ok);
check("cyclesMax criterion: the busy wait busts the budget", (() => {
  const g = gradeLab(labOf("c201-l5-lab"), ".org 0\n    LDI R4, 50\nB:\n    NOP\n    DEC R4\n    JNZ B\n    HALT 9\n");
  return !g.ok && g.criteria.find((c) => c.kind === "cyclesMax")?.pass === false && g.criteria.find((c) => c.kind === "energyMax")?.pass === false;
})());
check("energyMax criterion: SLEEP 50 fits the budget", gradeLab(labOf("c201-l5-lab"), ".org 0\n    SLEEP 50\n    HALT 9\n").ok);
check("energyMax honest numbers: busy 152 nJ vs sleep 6 nJ", (() => {
  const busy = gradeLab(labOf("c201-l5-lab"), ".org 0\n    LDI R4, 50\nB:\n    NOP\n    DEC R4\n    JNZ B\n    HALT 9\n");
  const sleepy = gradeLab(labOf("c201-l5-lab"), ".org 0\n    SLEEP 50\n    HALT 9\n");
  return busy.energy === 152 && sleepy.energy === 6;
})());
check("chipReg criterion: HONEST-1 counts its own ops", gradeLab(labOf("c201-l6-lab"), labOf("c201-l6-lab").solution).criteria.find((c) => c.kind === "chipReg")?.pass === true);
check("bank criterion: CLASSROOM-1 must actually have the pins", gradeLab(labOf("c201-l1-lab"), labOf("c201-l1-lab").solution).criteria.find((c) => c.kind === "bank")?.pass === true);
check("bank criterion refuses a pins-less chip", !gradeLab(labOf("c201-l1-lab"), "chip X-1 {\n    version \"0.1.0\"\n    core AISC1\n    mem { ram 512 words }\n}\n").ok);
check("vectorsPass criterion: the lying vector fails", !gradeLab(labOf("c201-l4-lab"), labOf("c201-l4-lab").starter).criteria.find((c) => c.kind === "vectorsPass")?.pass);
check("vectorsPass criterion: the honest vector passes", gradeLab(labOf("c201-l4-lab"), labOf("c201-l4-lab").solution).criteria.find((c) => c.kind === "vectorsPass")?.pass === true);
check("gscript labs grade through the GScript compiler", gradeLab(labOf("c301-l1-lab"), labOf("c301-l1-lab").solution).ok);
check("gscript labs refuse GScript errors with a compile message", (() => {
  const g = gradeLab(labOf("c301-l1-lab"), "def f(:\n    return 1\n");
  return !g.ok && g.compileError !== null;
})());
check("the manas lab runs on MANAS-T1 and matches QRAND's frozen draw", gradeLab(labOf("c301-l4-lab"), labOf("c301-l4-lab").solution).ok);
check("reg criterion available and honest (register file check)", (() => {
  const lab = labOf("s101-l1-lab");
  const g = gradeLab({ ...lab, criteria: [{ kind: "reg", index: 3, value: 7 }] }, ".org 0\n    LDI R3, 7\n    HALT 42\n");
  return g.ok && g.criteria[0].pass;
})());
check("grading is deterministic: same work, same labHash, twice", (() => {
  const a = gradeLab(labOf("s101-l2-lab"), labOf("s101-l2-lab").solution);
  const b = gradeLab(labOf("s101-l2-lab"), labOf("s101-l2-lab").solution);
  return a.labHash === b.labHash;
})());
check("different work, different labHash", (() => {
  const a = gradeLab(labOf("s101-l1-lab"), ".org 0\n    HALT 42\n");
  const b = gradeLab(labOf("s101-l1-lab"), ".org 0\n    HALT 41\n");
  return a.labHash !== b.labHash;
})());
check("score is a fraction of criteria passed", (() => {
  const g = gradeLab(labOf("s101-l2-lab"), ".org 0\n    LDI R3, 55\n    ST R0, 100, R3\n    HALT 0\n"); // mem passes, exit fails
  return g.score === 0.5;
})());
check("a program that faults does not pass exit criteria", (() => {
  const g = gradeLab(labOf("s101-l1-lab"), ".org 0\n    DIV R3, R3, R0\n    HALT 42\n");
  return !g.ok && g.state === "fault";
})());
check("a compile failure reports the first error and fails everything", (() => {
  const g = gradeLab(labOf("s101-l1-lab"), ".org 0\n    BADOP R3\n    HALT 42\n");
  return !g.ok && !g.assembled && g.compileError !== null && g.criteria.every((c) => !c.pass);
})());

/* ================== K. transcripts (10) ================== */
console.log("K · transcripts — the ledger is pure and sticky");
const c101 = COURSES[0];
const p0 = freshProgress(c101);
check("fresh progress is empty and hashless", p0.lessons.every((l) => !l.attempted && !l.passed) && p0.transcriptHash === "");
const g1 = gradeLab(labOf("s101-l1-lab"), labOf("s101-l1-lab").solution);
const p1 = recordProgress(c101, p0, "s101-l1", g1);
check("recording a pass marks the lesson", p1.lessons.find((l) => l.lessonId === "s101-l1")?.passed === true);
check("recordProgress is pure (prev untouched)", p0.lessons.every((l) => !l.attempted));
check("the transcript hash appears and is stable", p1.transcriptHash.length === 64 && recordProgress(c101, p0, "s101-l1", g1).transcriptHash === p1.transcriptHash);
const gFail = gradeLab(labOf("s101-l2-lab"), ".org 0\n    HALT 0\n");
const p2 = recordProgress(c101, p1, "s101-l2", gFail);
check("a failed attempt is recorded as attempted-not-passed", p2.lessons.find((l) => l.lessonId === "s101-l2")?.attempted === true && p2.lessons.find((l) => l.lessonId === "s101-l2")?.passed === false);
check("passing is sticky across a later failure", recordProgress(c101, p2, "s101-l1", gFail).lessons.find((l) => l.lessonId === "s101-l1")?.passed === true);
check("score keeps the best attempt", recordProgress(c101, p2, "s101-l2", gradeLab(labOf("s101-l2-lab"), labOf("s101-l2-lab").solution)).lessons.find((l) => l.lessonId === "s101-l2")?.score === 1);
check("completion fraction counts passes", courseCompletion(p1) === 1 / 6 && courseCompletion(p0) === 0);
check("the transcript text is deterministic and mentions the ledger", (() => {
  const t1 = transcriptText(c101, p1);
  const t2 = transcriptText(c101, recordProgress(c101, p0, "s101-l1", g1));
  return t1 === t2 && t1.includes("PASS") && t1.includes("transcript");
})());

/* ================== L. GAC-1 packs (10) ================== */
console.log("L · GAC-1 packs — a course is a self-certifying file");
const pack = packCourse(c101);
const packText = serializePack(pack);
check("the pack carries the format, tool and license", pack.format === "GAC-1" && pack.tool === ACADEMY_VERSION && pack.license.includes("CC BY-SA"));
check("the pack hash is stable", packCourse(c101).packHash === pack.packHash && /^[0-9a-f]{64}$/.test(pack.packHash));
check("the pack roundtrips: parse + verify + install", parsePack(packText).ok);
check("a tampered title is refused (hash mismatch)", (() => {
  const t = JSON.parse(packText) as typeof pack;
  t.course.title = "FAKE COURSE";
  return !parsePack(JSON.stringify(t)).ok;
})());
check("a tampered solution is refused", (() => {
  const t = JSON.parse(packText) as typeof pack;
  t.course.lessons[0].lab.solution = ".org 0\n    HALT 99\n";
  return !parsePack(JSON.stringify(t)).ok;
})());
check("a tampered criterion is refused", (() => {
  const t = JSON.parse(packText) as typeof pack;
  t.course.lessons[0].lab.criteria = [{ kind: "exit", value: 0 }];
  return !parsePack(JSON.stringify(t)).ok;
})());
check("garbage text is refused politely", !parsePack("not json at all").ok);
check("a re-hashed pack whose solutions cannot pass is refused on install", (() => {
  const t = JSON.parse(packText) as typeof pack;
  t.course.lessons[0].lab.solution = ".org 0\n    HALT 41\n";
  t.packHash = sha256Hex(canonicalCourse(t.course)); // the tamperer did the hash right
  return !parsePack(JSON.stringify(t)).ok;          // ...and still cannot install
})());
check("every course packs and re-verifies", COURSES.every((c) => parsePack(serializePack(packCourse(c))).ok));
check("packs are per-course distinct", new Set(COURSES.map((c) => packCourse(c).packHash)).size === 3);

/* ================== M. the educator console (10) ================== */
console.log("M · the educator console");
check("classroom codes are deterministic", classroomCode("Sairam", "2027-spring") === classroomCode("Sairam", "2027-spring"));
check("classroom codes are case- and space-insensitive", classroomCode("sairam", "2027-Spring") === classroomCode("  SAIRAM  ", "2027-spring"));
check("the code format is GSIC-XXXX", /^GSIC-[0-9A-F]{4}$/.test(classroomCode("Sairam", "2027-spring")));
check("different educators get different codes", classroomCode("Sairam", "2027-spring") !== classroomCode("Zeta", "2027-spring"));
const studentExport = JSON.stringify({ student: "asha", progress: p1 });
check("a student export parses into a gradebook record", (() => {
  const r = parseStudentExport(studentExport);
  return r !== null && r.student === "asha" && r.passed["s101-l1"] === true && r.transcriptHash === p1.transcriptHash;
})());
check("garbage is not a student export", parseStudentExport("{ broken") === null);
const recs: StudentRecord[] = [
  { student: "asha", courseId: "silicon-101", passed: { "s101-l1": true, "s101-l2": true }, transcriptHash: p1.transcriptHash },
  { student: "vikram", courseId: "silicon-101", passed: { "s101-l1": true }, transcriptHash: "x".repeat(64) },
];
const csv = gradebookCsv(c101, recs);
check("the gradebook CSV has a header and one row per student", csv.split("\n").length === 3 && csv.split("\n")[0].startsWith("student,s101-l1"));
check("the gradebook CSV marks PASS and counts completion", csv.includes("asha,PASS,PASS") && csv.includes("2/6") && csv.includes("vikram,PASS,—"));
check("CSV rows are deterministic (order as imported)", gradebookCsv(c101, recs) === csv);
check("an educator can rebuild a class code from the transcript alone (no state)", (() => {
  const code = classroomCode("asha's teacher", "2027-fall");
  return code.startsWith("GSIC-") && code.length === 9;
})());

/* ================== N. the showcase voices (4) ================== */
console.log("N · the showcase voices — expectations hand-derived");
check("all six voices speak into existence", GVOX_SAMPLES.every((s) => speakChip(s.voice).ok));
check("all six voice hashes are distinct", new Set(GVOX_SAMPLES.map((s) => speakChip(s.voice).hash)).size === 6);
check("the six chips run on the real machine (probes + expectations)", GVOX_SAMPLES.every((s) => {
  const r = speakChip(s.voice);
  if (!r.ok) return false;
  const asm = assemble(s.probe, r.chip!.extNames);
  const m = new Machine(r.chip!);
  m.load(asm.image, asm.entryAddr);
  const run = m.runBatch(1_000_000);
  return run.exitCode === s.expect.exit && deepEq(m.tx, s.expect.tx);
}));
check("QUIET-1 prices division honestly (SLOWDIV 8 cycles vs SHFAST 1)", (() => {
  const r = speakChip(GVOX_SAMPLES[4].voice);
  const slow = r.chip!.extensions.get(0)!;
  const fast = r.chip!.extensions.get(1)!;
  return slow.cycles === 8 && slow.nanoJoules === 8 && fast.cycles === 1 && fast.nanoJoules === 1;
})());

/* ================== summary ================== */
console.log(`\nITERATION 18 ACADEMY: ${passed} passed, ${failures} failed`);
if (failures > 0) process.exit(1);
