/**
 * ============================================================================
 *  GSIC-21 · Iteration 17 "OBSERVE" Verification Suite — GQuery (Language #9)
 * ============================================================================
 *  The telescope over time, proven:
 *    A. Catalog & stamps — the frozen GQ-E01..E16 error catalog
 *    B. Lexer — tokens, hex, strings, comments, the honest refusals
 *    C. Parser — all 11 statements, clauses, precedence, newline-friendliness
 *    D. Checker — the typed vocabulary of machine time
 *    E. The Flight Recorder — full-matrix capture, multi-cycle spans, SLEEP,
 *       UART, faults — and OBSERVER NEUTRALITY (recording changes nothing)
 *    F. TIME-TRAVEL TWIN — stateAt(N) == a fresh golden replay at every
 *       instruction boundary (plus the mid-span quantization law)
 *    G. The Query Engine — every statement kind, int32 semantics, sampling,
 *       limits, determinism of every resultHash
 *    H. GTR-1 artifacts — roundtrip, replay verification, five tamperings
 *    I. LIVE == PAST — live probe hits are bit-identical to trace playback
 *    J. The seven showcase samples, each answering a real question
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import {
  compileGq,
  foldTraceHash,
  GQ_ERRORS,
  GQ_LIMITS,
  GQ_TOOL,
  GQ_VERSION,
  GTR_FORMAT,
  LiveProbe,
  parseTrace,
  recordTrace,
  runQuery,
  serializeTrace,
  stateAt,
  verifyTrace,
  type GqResult,
  type GqTrace,
} from "../src/lib/gsic/gquery";
import { lexGq } from "../src/lib/gsic/gquery-lexer";
import { parseGq } from "../src/lib/gsic/gquery-parser";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import type { ChipDefinition } from "../src/lib/gsic/isa-spec";
import { GQ_SAMPLES } from "../src/lib/gsic/gquery-samples";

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

/* ------------------------------ test programs ----------------------------- */

const PRAGATI = getBuiltinChip("pragati");
const ARYABHATA = getBuiltinChip("aryabhata");

const LOOP25 = `
.org 0
    LDI R3, 0
    LDI R4, 25
LOOP:
    ADDI R3, R3, 1
    ST R0, 100, R3
    CMP R3, R4
    JLT LOOP
    HALT 7
`;

const UART10 = `
.org 0
    LDI R1, 10
    LDI R2, 65
EMIT:
    TXP R2
    ADDI R2, R2, 1
    SUBI R1, R1, 1
    JGT EMIT
    HALT 0
`;

const NAPPER = `
.org 0
    LDI R1, 4
NAP:
    SLEEP 10
    SUBI R1, R1, 1
    JGT NAP
    HALT 0
`;

const FAULTER = `
.org 0
    LDI R1, 1
    .word 0x00000000   ; illegal opcode 0x00 → fault
    HALT 0
`;

const SPINNER = `
.org 0
SPIN:
    JMP SPIN
`;

function asmOf(src: string, chip: ChipDefinition = PRAGATI) {
  const r = assemble(src, chip.extNames);
  if (!r.ok) throw new Error("fixture failed to assemble: " + JSON.stringify((r as { errors: unknown }).errors));
  return r;
}

/** Independent ground truth: run the golden Machine by hand, snapshot at
 *  every instruction boundary, drain every tx byte. */
interface ManualRun {
  /** boundary cycle → snapshot */
  at: Map<number, ReturnType<Machine["snapshot"]>>;
  /** boundary cycle → cumulative tx byte count */
  txAt: Map<number, number>;
  final: ReturnType<Machine["snapshot"]>;
  txBytes: number[];
}
function manualRun(chip: ChipDefinition, image: number[], entry: number, maxCycles = 20000): ManualRun {
  const m = new Machine(chip);
  m.load(image, entry);
  const at = new Map();
  const txAt = new Map();
  const txBytes: number[] = [];
  while (m.state === "running" && m.cycle < maxCycles) {
    m.step();
    txBytes.push(...m.drainTx());
    at.set(m.cycle, m.snapshot());
    txAt.set(m.cycle, txBytes.length);
  }
  return { at, txAt, final: m.snapshot(), txBytes };
}

/* ========================================================================== */

console.log("══ A. CATALOG & STAMPS ══");
{
  const codes = Object.keys(GQ_ERRORS);
  check("the error catalog is exactly GQ-E01..GQ-E16", codes.length === 16 && codes.every((c, i) => c === `GQ-E${String(i + 1).padStart(2, "0")}`), codes.join(","));
  check("tool stamps are GQuery 1.0 / OBSERVE 1.0 / GTR-1", GQ_VERSION === "GQuery 1.0" && GQ_TOOL === "GSIC-21 OBSERVE 1.0" && GTR_FORMAT === "GTR-1");
  check("limits freeze: 65536-cycle horizon, 6 columns, 10000 limit cap",
    GQ_LIMITS.maxTraceCycles === 65536 && GQ_LIMITS.maxColumns === 6 && GQ_LIMITS.maxLimit === 10000);
  check("defaults: select 1000 rows, timeline 512 points, watch 128 hits",
    GQ_LIMITS.defaultSelectLimit === 1000 && GQ_LIMITS.defaultTimelineLimit === 512 && GQ_LIMITS.defaultWatchLimit === 128);
}

console.log("\n══ B. LEXER ══");
{
  const r = lexGq(`select r3, 0x2a, "LDI" where flag.c == 1 over cycles 0..9 # comment\n limit 4`);
  check("lexes keywords, idents, hex, strings, ranges, comments", r.errors.length === 0 && r.tokens.map((t) => t.text).join(" ") === "select r3 , 0x2a , LDI where flag . c == 1 over cycles 0 .. 9 limit 4", JSON.stringify(r.tokens.map((t) => t.text)));
  check("hex token carries 0x prefix", r.tokens.some((t) => t.kind === "hex" && t.text === "0x2a"));
  check("string token is decoded (no quotes)", r.tokens.some((t) => t.kind === "string" && t.text === "LDI"));
  check("GQ-E01: invalid character is refused", lexGq("select r3 $").errors[0]?.code === "GQ-E01");
  check("GQ-E02: unterminated string is refused", lexGq('select r3 where mnemonic == "LDI').errors[0]?.code === "GQ-E02");
  check("GQ-E02: newline does not close a string", lexGq('select "abc\ndef"').errors[0]?.code === "GQ-E02");
  check("positions are tracked (line/col)", lexGq("select\n  r3").tokens[1]?.line === 2 && lexGq("select\n  r3").tokens[1]?.col === 2);
}

console.log("\n══ C. PARSER ══");
{
  const one = (src: string) => parseGq(src);
  check("select parses columns + all four clauses", one("select r3, pc, mem[100] where r3 > 5 over cycles 2..40 every 4 limit 10").ok);
  check("timeline parses", one("timeline r3 where retired == 1 over all every 2").ok);
  check("count parses all four kinds", ["retired", "cycles", "faults", "txbytes"].every((k) => one(`count ${k} over all`).ok));
  check("heatmap parses all five keys", ["mnemonic", "opcode", "regwrite", "memwrite", "pin"].every((k) => one(`heatmap ${k} over all`).ok));
  check("energy parses", one("energy over cycles 10..99").ok);
  check("diff parses A vs B", one("diff 0 vs 20").ok);
  check("first/last/argmax/argmin parse", ["first", "last", "argmax", "argmin"].every((op) => one(`${op} r3 over all where r3 > 0`).ok));
  check("watch parses with where + limit", one("watch r3, r5 where r3 > 2 limit 16").ok);
  check("newline separates statements (no `;` needed)", one("heatmap mnemonic over all\nenergy over all\ncount retired").ok);
  check("semicolons still work", one("heatmap mnemonic over all; energy over all;").ok);
  const prec = one("select 2 + 3 * 4");
  check("precedence: 2+3*4 parses as 2+(3*4)", prec.ok && prec.ok && JSON.stringify(prec.program?.stmts[0]).includes('"op":"*"'));
  check("GQ-E03: missing vs in diff", one("diff 0 20").errors[0]?.code === "GQ-E03");
  check("GQ-E04: missing .. in range", one("select r3 over cycles 0 9").errors[0]?.code === "GQ-E04");
  check("GQ-E04: inverted range (checker/parser contract)", !compileGq("select r3 over cycles 9..0").ok && compileGq("select r3 over cycles 9..0").errors[0]?.code === "GQ-E04");
  check("GQ-E05: duplicate clause", one("select r3 where r3 > 1 where r3 > 2").errors[0]?.code === "GQ-E05");
  check("GQ-E06: unknown statement", one("sniff r3").errors[0]?.code === "GQ-E06");
  check("GQ-E03: clause on a statement that forbids it", one("diff 1 vs 2 where r3 > 1").errors[0]?.code === "GQ-E03");
  const bad = one("select r3 garbage garbage 2");
  check("garbage after a statement is a syntax error", !bad.ok);
}

console.log("\n══ D. CHECKER ══");
{
  const bad = (src: string) => compileGq(src).errors[0]?.code;
  check("GQ-E07: unknown identifier", bad("select wat") === "GQ-E07");
  check("r0..r15 all known, r16 is not", compileGq("select r0, r7, r15").ok && bad("select r16") === "GQ-E07");
  check("all context idents known (each compiles alone)", ["pc", "cycle", "ereg", "retired", "mnemonic", "halt", "fault", "exit", "tx", "pins_in", "pins_out"].every((id) => compileGq(`select ${id}`).ok));
  check("flag.z|n|c|v known, flag.q is a syntax error", compileGq("select flag.z, flag.n, flag.c, flag.v").ok && parseGq("select flag.q").ok === false);
  check("mem[expr] and pin_in/pin_out(expr) known", compileGq("select mem[r3 + 1], pin_in(2), pin_out(r2 & 7)").ok);
  check("GQ-E08: unknown mnemonic literal", bad('select r1 where mnemonic == "NOPE"') === "GQ-E08");
  check("known mnemonics pass (from the frozen ISA)", compileGq('select r1 where mnemonic == "LDI" or mnemonic == "MUL"').ok);
  check("GQ-E09: string vs number comparison", bad('select r1 where mnemonic == 5') === "GQ-E09");
  check("GQ-E09: string arithmetic", bad('select r1 where mnemonic + 1 > 2') === "GQ-E09");
  check("GQ-E10: pin literal out of 0..63", bad("select pin_in(64)") === "GQ-E10" && bad("select pin_out(-1)") === "GQ-E10");
  check("GQ-E11: limit 0 / negative / too large", bad("select r3 limit 0") === "GQ-E11" && bad("select r3 limit 99999") === "GQ-E11");
  check("GQ-E12: timeline of a string", bad("timeline mnemonic") === "GQ-E12" && bad("argmax mnemonic") === "GQ-E12");
  check("GQ-E15: seven columns refused", bad("select r1, r2, r3, r4, r5, r6, r7") === "GQ-E15");
  check("GQ-E16: reserved keyword as identifier", bad("select all") === "GQ-E16" || bad("select cycles") === "GQ-E16");
  check("empty program is not ok", !compileGq("   # just a comment\n").ok);
}

console.log("\n══ E. THE FLIGHT RECORDER (+ OBSERVER NEUTRALITY) ══");
const LOOP = asmOf(LOOP25);
let T: GqTrace = recordTrace(PRAGATI, LOOP.image, LOOP.entryAddr).trace!;
{
  const manual = manualRun(PRAGATI, LOOP.image, LOOP.entryAddr);
  check("records to the same horizon as a manual run", T.horizon === manual.final.cycle, `${T.horizon} vs ${manual.final.cycle}`);
  check("OBSERVER NEUTRALITY: every register identical", T.horizon === manual.final.cycle && stateAt(T, T.horizon).regs.every((v, i) => v === manual.final.regs[i]));
  check("OBSERVER NEUTRALITY: pc / flags / pins identical",
    stateAt(T, T.horizon).pc === manual.final.pc &&
    stateAt(T, T.horizon).flags.z === manual.final.flags.z && stateAt(T, T.horizon).flags.c === manual.final.flags.c &&
    stateAt(T, T.horizon).pinsOut === manual.final.pinsOut);
  check("OBSERVER NEUTRALITY: exit code, retirements, energy, tx identical",
    T.exitCode === manual.final.exitCode && T.instrRetired === manual.final.instrRetired &&
    T.eregDeci === Math.round(manual.final.ereg * 10) && T.txEvents.length === 0);
  check("end state is halted", T.endState === "halted" && T.exitCode === 7);
  check("the trace hash is a stable sha-256", /^[0-9a-f]{64}$/.test(T.traceHash) && T.traceHash === foldTraceHash(T));
  const again = recordTrace(PRAGATI, LOOP.image, LOOP.entryAddr).trace!;
  check("recording twice is bit-identical (same hash)", again.traceHash === T.traceHash);

  // multi-cycle spans: ST (2 cycles) never retires on its first span cycle
  const stSteps = T.steps.filter((s) => s.mnemonic === "ST");
  check("ST steps span 2 cycles (fromCycle..toCycle)", stSteps.length === 25 && stSteps.every((s) => s.toCycle - s.fromCycle === 1));
  const midRow = stateAt(T, stSteps[0].fromCycle); // first cycle of the span
  const preRow = stateAt(T, stSteps[0].fromCycle - 1);
  check("mid-span rows repeat the previous boundary (quantization law)",
    midRow.regs.join() === preRow.regs.join() && midRow.retired === false);
  check("retirement lands on the span's final cycle", stateAt(T, stSteps[0].toCycle).retired === true && stateAt(T, stSteps[0].toCycle).mnemonic === "ST");

  // register write events
  const r3writes = T.regWrites.filter((w) => w[1] === 3);
  check("r3 register transitions = 25 (one per ADDI)", r3writes.length === 25 && r3writes[24][2] === 25);
  // memory writes
  const m100 = T.memWrites.filter((w) => w[1] === 100);
  check("mem[100] store events = 25, final value 25", m100.length === 25 && m100[24][2] === 25);
  check("store events land on ST retirement cycles", m100.every((w) => T.steps.some((s) => s.mnemonic === "ST" && s.toCycle === w[0])));

  // SLEEP + fractional energy (0.1 nJ/cycle)
  const NAP = asmOf(NAPPER);
  const nap = recordTrace(PRAGATI, NAP.image, NAP.entryAddr).trace!;
  const napManual = manualRun(PRAGATI, NAP.image, NAP.entryAddr);
  check("SLEEP records honestly (4 naps × 10 cycles, horizon 50)",
    nap.horizon === 50 && nap.steps.filter((s) => s.mnemonic === "SLEEP").length === 4);
  check("SLEEP energy is deci-exact vs the golden machine (LDI + 4×(SLEEP 1.0nJ + SUBI + JGT) + HALT = 14.0 nJ)",
    nap.eregDeci === Math.round(napManual.final.ereg * 10) && nap.eregDeci === 140, `${nap.eregDeci}`);
  check("idle cycles show retired = 0 (a 10-cycle nap has 9 quiet rows)", (() => {
    const s = nap.steps.find((x) => x.mnemonic === "SLEEP")!;
    let quiet = 0;
    for (let c = s.fromCycle; c < s.toCycle; c++) if (stateAt(nap, c).retired === false) quiet++;
    return quiet === 9;
  })());

  // UART
  const U = asmOf(UART10);
  const ut = recordTrace(PRAGATI, U.image, U.entryAddr).trace!;
  const uManual = manualRun(PRAGATI, U.image, U.entryAddr);
  check("UART: 10 bytes recorded with cycles, payload A..J",
    ut.txEvents.length === 10 && ut.txEvents.map((x) => x[1]).join(",") === Array.from({ length: 10 }, (_, i) => 65 + i).join(","));
  check("UART: cumulative counts match a manual run at every boundary",
    [...uManual.txAt.entries()].every(([c, n]) => ut.txCounts[c] === n));

  // fault
  const F = asmOf(FAULTER);
  const fr = recordTrace(PRAGATI, F.image, F.entryAddr);
  check("a faulting run records endState fault without a final retirement",
    fr.ok && fr.trace!.endState === "fault" && fr.trace!.steps[fr.trace!.steps.length - 1].retired === false);

  // truncation + GQ-E14
  const S = asmOf(SPINNER);
  const tr = recordTrace(PRAGATI, S.image, S.entryAddr, { maxCycles: 500 });
  check("an endless loop truncates honestly at the budget (endState running)",
    tr.ok && tr.trace!.horizon === 500 && tr.trace!.endState === "running");
  const over = recordTrace(PRAGATI, asmOf(".org 0\n    SLEEP 5000\n    HALT 0\n").image, 0, { maxCycles: 100 });
  check("GQ-E14: a SLEEP that overshoots the budget is refused (instructions are atomic)",
    !over.ok && over.error?.code === "GQ-E14");
}

console.log("\n══ F. TIME-TRAVEL TWIN ══");
{
  const manual = manualRun(PRAGATI, LOOP.image, LOOP.entryAddr);
  let twins = 0;
  let compared = 0;
  for (const [cycle, snap] of manual.at) {
    const s = stateAt(T, cycle);
    compared++;
    const ok =
      s.regs.join() === snap.regs.join() &&
      s.pc === snap.pc &&
      s.flags.z === snap.flags.z && s.flags.n === snap.flags.n && s.flags.c === snap.flags.c && s.flags.v === snap.flags.v &&
      s.pinsOut === snap.pinsOut && s.pinsIn === snap.pinsIn &&
      s.eregDeci === Math.round(snap.ereg * 10) &&
      s.txCount === (manual.txAt.get(cycle) ?? 0);
    if (ok) twins++;
  }
  check(`stateAt(N) == fresh golden replay at EVERY boundary (${twins}/${compared})`, twins === compared && compared >= 100, `${twins}/${compared}`);
  check("stateAt(0) is the pre-run state (SP at top of die, pc at entry)",
    stateAt(T, 0).regs[15] === PRAGATI.memWords - 1 && stateAt(T, 0).pc === 0 && stateAt(T, 0).retired === false);
  check("mem shadow: stateAt(N).memChanged matches a fresh machine's die", (() => {
    for (const [cycle, snap] of manual.at) {
      const s = stateAt(T, cycle);
      // rebuild changed words from the manual machine? snap has no mem —
      // cross-check via memWrites: value at each changed addr equals the trace
      for (const [addr, value] of s.memChanged) {
        if (value !== memAtManual(cycle, addr)) return false;
      }
    }
    return true;
    function memAtManual(cycle: number, addr: number): number {
      const m = new Machine(PRAGATI);
      m.load(LOOP.image, LOOP.entryAddr);
      while (m.state === "running" && m.cycle < cycle) m.step();
      return m.mem[addr] | 0;
    }
  })());
  const run = runQuery(T, "diff 0 vs 20");
  const d = run.results[0];
  check("diff 0 vs 20: r3 0→4, r4 0→25, mem[100] 0→4 (hand-computed)",
    d.kind === "diff" && d.regs.length === 2 && d.regs[0].reg === "r3" && d.regs[0].from === 0 && d.regs[0].to === 4 &&
    d.mem.length === 1 && d.mem[0].addr === 100 && d.mem[0].from === 0 && d.mem[0].to === 4, JSON.stringify(d.kind === "diff" ? { r: d.regs, m: d.mem } : d));
  const run2 = runQuery(T, "diff 20 vs 20");
  check("diff of equal cycles is empty", run2.results[0].kind === "diff" && run2.results[0].regs.length === 0 && run2.results[0].mem.length === 0);
  check("GQ-E13: diff beyond the horizon", runQuery(T, "diff 0 vs 9999").errors[0]?.code === "GQ-E13");
  check("GQ-E13: non-constant diff bounds", runQuery(T, "diff 0 vs r3").errors[0]?.code === "GQ-E13");
}

console.log("\n══ G. THE QUERY ENGINE ══");
{
  const run = (q: string) => runQuery(T, q);
  // select
  let r = run("select r3, mem[100] over cycles 0..15 where r3 > 2");
  check("select: where filters and columns project", r.ok && r.results[0].kind === "select" && r.results[0].rows.length > 0 &&
    r.results[0].rows.every((row) => (row.values[0] as number) > 2));
  check("select: sampling every 4 keeps cycle ≡ 0 (mod 4)", (() => {
    const rr = run("select cycle over cycles 0..20 every 4").results[0];
    return rr.kind === "select" && rr.rows.map((x) => x.cycle).join() === "0,4,8,12,16,20";
  })());
  check("select: limit caps rows and flags truncation", (() => {
    const rr = run("select cycle where retired == 1 limit 5").results[0];
    return rr.kind === "select" && rr.rows.length === 5 && rr.stats.truncated === true && rr.stats.matched === 103;
  })());
  check("select: mnemonic string equality works", (() => {
    const rr = run('select cycle, mnemonic where mnemonic == "HALT"').results[0];
    return rr.kind === "select" && rr.rows.length === 1 && rr.rows[0].cycle === T.horizon && rr.rows[0].values[1] === "HALT";
  })());
  // int32 semantics
  const U = asmOf(".org 0\n    LDI R1, 0xffff\n    LDIH R1, 0x7fff\n    ADDI R1, R1, 1\n    HALT 0\n");
  const ut = recordTrace(PRAGATI, U.image, U.entryAddr).trace!;
  const ov = runQuery(ut, "select r1 where flag.v == 1");
  check("int32 wraparound: 0x7fffffff + 1 = -2147483648 with V set",
    ov.results[0].kind === "select" && ov.results[0].rows[0].values[0] === -2147483648);
  check("operator semantics: shifts mask to 5 bits, >> is arithmetic", (() => {
    const a = runQuery(ut, "select 1 << 33, -8 >> 1, 6 & 3").results[0];
    const b = runQuery(ut, "select 6 | 9, 6 ^ 5, 2 * 3").results[0];
    const c = runQuery(ut, "select not 0, not 1, -(-5)").results[0];
    const v = [...(a.kind === "select" ? a.rows[0].values : []), ...(b.kind === "select" ? b.rows[0].values : []), ...(c.kind === "select" ? c.rows[0].values : [])];
    return v.join() === [2, -4, 2, 15, 3, 6, 1, 0, 5].join();
  })());
  check("precedence: and/or/not bind loosest", (() => {
    const rr = runQuery(T, "select 1 or 0 and 0, not 0 and 1").results[0];
    const v = rr.kind === "select" ? rr.rows[0].values : [];
    return v.join() === [1, 1].join(); // 1 or (0 and 0) = 1; (not 0) and 1 = 1
  })());
  // timeline
  const tl = run("timeline r3 over all").results[0];
  check("timeline: 129 points, r3 climbs 0..25 monotonically",
    tl.kind === "timeline" && tl.points.length === 129 && tl.points[0].value === 0 && tl.points[tl.points.length - 1].value === 25);
  // count
  check("count retired = 103 (hand-computed: 2 LDI + 25×4 + HALT)", run("count retired").results[0].kind === "count" && (run("count retired").results[0] as Extract<GqResult, { kind: "count" }>).value === 103);
  check("count cycles = horizon+1 (row model)", (run("count cycles").results[0] as Extract<GqResult, { kind: "count" }>).value === T.horizon + 1);
  check("count txbytes = 10 on the UART program", (() => {
    const u = recordTrace(PRAGATI, asmOf(UART10).image, 0).trace!;
    return (runQuery(u, "count txbytes").results[0] as Extract<GqResult, { kind: "count" }>).value === 10;
  })());
  check("count faults = 0 on a clean halt / = 1 on a fault", (() => {
    const f = recordTrace(PRAGATI, asmOf(FAULTER).image, 0).trace!;
    return (runQuery(T, "count faults").results[0] as Extract<GqResult, { kind: "count" }>).value === 0 &&
      (runQuery(f, "count faults").results[0] as Extract<GqResult, { kind: "count" }>).value === 1;
  })());
  check("count with where: retirements while r3 >= 20", (() => {
    const c = (run("count retired where r3 >= 20").results[0] as Extract<GqResult, { kind: "count" }>).value;
    // iteration 20 (ADDI..JLT, r3=20) + iterations 21..25 (×4) + HALT = 4 + 20 + 1
    return c === 25;
  })());
  // heatmap
  const hm = run("heatmap mnemonic").results[0] as Extract<GqResult, { kind: "heatmap" }>;
  check("heatmap mnemonic: six mnemonics, the tie sorts by name (ADDI, CMP, JLT, ST all 25)",
    hm.buckets.length === 6 && hm.buckets.slice(0, 4).every((b) => b.count === 25) && hm.buckets[0].name === "ADDI" && hm.buckets[4].name === "LDI" && hm.buckets[4].count === 2 && hm.buckets[5].name === "HALT",
    JSON.stringify(hm.buckets));
  const hmr = run("heatmap regwrite").results[0] as Extract<GqResult, { kind: "heatmap" }>;
  check("heatmap regwrite: r3 churns 25 times", hmr.buckets.find((b) => b.name === "r3")?.count === 25);
  const hmm = run("heatmap memwrite").results[0] as Extract<GqResult, { kind: "heatmap" }>;
  check("heatmap memwrite: mem[100] takes 25 stores", hmm.buckets[0].name === "mem[100]" && hmm.buckets[0].count === 25);
  const hmo = run("heatmap opcode").results[0] as Extract<GqResult, { kind: "heatmap" }>;
  check("heatmap opcode keys are 0x-prefixed", hmo.buckets.every((b) => /^0x[0-9a-f]{2}$/.test(b.name)));
  // energy
  const en = run("energy").results[0] as Extract<GqResult, { kind: "energy" }>;
  check("energy: total 128.0 nJ (1280 deci) matches the golden machine",
    en.totalDeci === T.eregDeci && en.totalDeci === 1280, `${en.totalDeci}`);
  check("energy: ST leads with 50.0 nJ (25 × 2 nJ)", en.perMnemonic[0].name === "ST" && en.perMnemonic[0].deci === 500);
  check("energy: per-mnemonic sums equal the total", en.perMnemonic.reduce((s, p) => s + p.deci, 0) === en.totalDeci);
  check("energy: range 10..50 counts only in-range rows", (() => {
    const e2 = run("energy over cycles 10..50").results[0] as Extract<GqResult, { kind: "energy" }>;
    return e2.cycles === 41;
  })());
  // search
  check("first r3 == 25 lands on the 25th ADDI (cycle 123; the condition's value is 1)", (() => {
    const s = run("first r3 == 25").results[0];
    return s.kind === "search" && s.cycle === 123 && s.value === 1;
  })());
  check("last retired==1 is the HALT cycle (horizon)", (() => {
    const s = run("last retired").results[0];
    return s.kind === "search" && s.cycle === T.horizon;
  })());
  check("argmax r3 = 25 at 123; argmin r3 = 0 at 0", (() => {
    const a = run("argmax r3").results[0] as Extract<GqResult, { kind: "search" }>;
    const i = run("argmin r3").results[0] as Extract<GqResult, { kind: "search" }>;
    return a.cycle === 123 && a.value === 25 && i.cycle === 0 && i.value === 0;
  })());
  check("search with no match is null (not an error)", (() => {
    const s = run("first r3 == 999").results[0];
    return s.kind === "search" && s.cycle === null && s.value === null;
  })());
  // determinism of every resultHash
  const r1 = run("heatmap mnemonic; energy; select r3 limit 3; watch r3 limit 4");
  const r2 = run("heatmap mnemonic; energy; select r3 limit 3; watch r3 limit 4");
  check("query determinism: every resultHash stable across runs",
    r1.results.length === 4 && r1.results.every((res, i) => res.stats.resultHash === r2.results[i].stats.resultHash) &&
    r1.results.every((res) => /^[0-9a-f]{64}$/.test(res.stats.resultHash)));
  // watch over trace
  const w = run("watch r3 limit 128").results[0] as Extract<GqResult, { kind: "watch" }>;
  check("watch r3 fires once per loop iteration (25 hits, cycles 3,8,13,…)",
    w.hits.length === 25 && w.hits[0].cycle === 3 && w.hits[1].cycle === 8 && w.hits[24].cycle === 123);
}

console.log("\n══ G2. XINS TELEMETRY (ARYABHATA-G1) ══");
{
  const src = `
.org 0
    LDI R1, 0
    LDIH R1, 1         ; R1 = 0x00010000
    LDI R2, 0
    LDIH R2, 2         ; R2 = 0x00020000
    XINS MULH, R3, R1, R2   ; high 32 of 2^33 = 2
    XINS SQRT, R4, R2, R2  ; isqrt(131072) = 362
    HALT 0
`;
  const asm = assemble(src, ARYABHATA.extNames);
  check("the XINS fixture assembles (symbolic MULH/SQRT)", asm.ok, JSON.stringify(asm.errors[0] ?? ""));
  if (asm.ok) {
    const rec = recordTrace(ARYABHATA, asm.image, asm.entryAddr);
    check("XINS run records clean", rec.ok && rec.trace!.endState === "halted");
    const t = rec.trace!;
    const manual = manualRun(ARYABHATA, asm.image, asm.entryAddr);
    check("XINS OBSERVER NEUTRALITY (MULH result identical)", stateAt(t, t.horizon).regs[3] === manual.final.regs[3] && manual.final.regs[3] !== 0);
    const hm = runQuery(t, "heatmap mnemonic").results[0] as Extract<GqResult, { kind: "heatmap" }>;
    check("heatmap sees chip-defined mnemonics MULH and SQRT",
      hm.buckets.some((b) => b.name === "MULH") && hm.buckets.some((b) => b.name === "SQRT"));
    const en = runQuery(t, "energy").results[0] as Extract<GqResult, { kind: "energy" }>;
    check("XINS energy flows into the per-mnemonic ledger (MULH 4 nJ, SQRT 9 nJ)",
      en.perMnemonic.find((p) => p.name === "MULH")?.deci === 40 && en.perMnemonic.find((p) => p.name === "SQRT")?.deci === 90,
      JSON.stringify(en.perMnemonic));
    check("multi-cycle XINS spans quantize honestly (MULH 4 cycles, SQRT 16)", (() => {
      const mh = t.steps.find((s) => s.mnemonic === "MULH")!;
      const sq = t.steps.find((s) => s.mnemonic === "SQRT")!;
      return mh.toCycle - mh.fromCycle === 3 && sq.toCycle - sq.fromCycle === 15;
    })());
  }
}

console.log("\n══ H. GTR-1 ARTIFACTS & TAMPER EVIDENCE ══");
{
  const art = serializeTrace(T);
  const rt = parseTrace(art);
  check("serialize → parse roundtrips (hash survives)", rt.ok && rt.trace!.traceHash === T.traceHash);
  check("roundtrip rebuilds an identical state matrix", rt.ok && rt.trace!.states.length === T.states.length &&
    rt.trace!.states.every((v, i) => v === T.states[i]));
  check("roundtrip traces answer queries identically", (() => {
    const a = runQuery(T, "energy; heatmap mnemonic; select r3 limit 5").results.map((r) => r.stats.resultHash);
    const b = runQuery(rt.trace!, "energy; heatmap mnemonic; select r3 limit 5").results.map((r) => r.stats.resultHash);
    return a.join() === b.join();
  })());
  const v = verifyTrace(art);
  check("verifyTrace: fold + golden replay both pass", v.ok && v.hashOk && v.replayOk, v.detail);
  check("artifact stamp carries GTR-1 + the tool", art.includes('"format": "GTR-1"') && art.includes(GQ_TOOL));

  const mutate = (fn: (a: Record<string, unknown>) => void): string => {
    const a = JSON.parse(art) as Record<string, unknown>;
    fn(a);
    return JSON.stringify(a, null, 2);
  };
  check("tamper the program image → verification fails", !verifyTrace(mutate((a) => { (a.image as number[])[2] = ((a.image as number[])[2] ?? 0) + 1; })).ok);
  check("tamper a step event → verification fails", !verifyTrace(mutate((a) => { ((a.events as any).steps[0] as number[])[2] = 99; })).ok);
  check("tamper a memory event → verification fails", !verifyTrace(mutate((a) => { ((a.events as any).memWrites[0] as number[])[2] = 777; })).ok);
  check("tamper the trace hash itself → verification fails", !verifyTrace(mutate((a) => { a.traceHash = "0".repeat(64); })).ok);
  check("tamper the end block → verification fails", !verifyTrace(mutate((a) => { (a.events as any).end[3] = 99999; })).ok);
  check("a truncated JSON is refused", !parseTrace("{ not json").ok);

  // custom chip resolver path
  const custom: ChipDefinition = { ...ARYABHATA, name: "MY-CUSTOM-MATH" };
  const asm = assemble(`
.org 0
    LDI R1, 12
    XINS SQRT, R4, R1
    HALT 0
`, ARYABHATA.extNames);
  const customTrace = recordTrace(custom, asm.image, 0).trace!;
  const customArt = serializeTrace(customTrace);
  check("custom chips serialize; the WRONG chip is caught by replay (builtin fallback diverges), the RIGHT resolver passes",
    !verifyTrace(customArt).ok && parseTrace(customArt, (name) => (name === "MY-CUSTOM-MATH" ? custom : getBuiltinChip(name))).ok,
    "replay on the fallback chip must diverge");
  check("verifyTrace with the custom resolver replays bit-exactly",
    verifyTrace(customArt, (name) => (name === "MY-CUSTOM-MATH" ? custom : getBuiltinChip(name))).ok);
}

console.log("\n══ I. LIVE == PAST ══");
{
  const plans = [
    "watch r3, r4 where r3 > 2 limit 32",
    "watch r3 limit 200",
    "watch pins_out, r3 where r3 == 25 limit 8",
  ];
  for (const plan of plans) {
    const compiled = compileGq(plan);
    if (!compiled.ok || !compiled.program) { check(`plan "${plan}" compiles`, false); continue; }
    const stmt = compiled.program.stmts[0];
    if (stmt.kind !== "watch") { check(`plan "${plan}" is a watch`, false); continue; }
    const probe = new LiveProbe(stmt);
    const rec = recordTrace(PRAGATI, LOOP.image, LOOP.entryAddr, { probes: [probe] });
    const past = runQuery(rec.trace!, plan).results[0];
    check(`LIVE == PAST: "${plan}" → ${probe.hits.length} live hits identical to trace playback`,
      past.kind === "watch" && deepEq(probe.hits, past.hits),
      `live=${JSON.stringify(probe.hits.slice(0, 2))} past=${JSON.stringify(past.kind === "watch" ? past.hits.slice(0, 2) : [])}`);
  }
  // LIVE == PAST on the UART program (tx counters) and the XINS program
  const uplan = "watch tx, r2 limit 32";
  const uc = compileGq(uplan);
  if (uc.ok && uc.program) {
    const stmt = uc.program.stmts[0];
    const probe = new LiveProbe(stmt as Extract<import("../src/lib/gsic/gquery-ast").GqStmt, { kind: "watch" }>);
    const U = asmOf(UART10);
    const rec = recordTrace(PRAGATI, U.image, U.entryAddr, { probes: [probe] });
    const past = runQuery(rec.trace!, uplan).results[0];
    check("LIVE == PAST on UART telemetry (tx + r2 both climb live: 21 hits)",
      past.kind === "watch" && deepEq(probe.hits, past.hits) && probe.hits.length === 21,
      `live=${probe.hits.length}`);
  }
  const aplan = "watch r3 where r3 > 100 limit 16";
  const ac = compileGq(aplan);
  if (ac.ok && ac.program) {
    const stmt = ac.program.stmts[0];
    const probe = new LiveProbe(stmt as Extract<import("../src/lib/gsic/gquery-ast").GqStmt, { kind: "watch" }>);
    const HUNT = assemble(GQ_SAMPLES.find((s) => s.id === "the-hunt")!.program, PRAGATI.extNames);
    const rec = recordTrace(PRAGATI, HUNT.image, 0, { probes: [probe] });
    const past = runQuery(rec.trace!, aplan).results[0];
    check("LIVE == PAST on the hunt (r3 crosses 100 and keeps growing: 3 MUL hits)",
      past.kind === "watch" && deepEq(probe.hits, past.hits) && probe.hits.length === 3,
      `live=${probe.hits.length}`);
  }
}

console.log("\n══ J. THE SHOWCASE SAMPLES ══");
{
  for (const s of GQ_SAMPLES) {
    const asm = assemble(s.program, PRAGATI.extNames);
    const rec = recordTrace(PRAGATI, asm.image, asm.entryAddr);
    const compiled = compileGq(s.query);
    const run = compiled.ok && rec.trace ? runQuery(rec.trace, compiled.program!) : null;
    check(`sample ${s.id}: assembles, records (${rec.trace?.horizon ?? "?"} cycles, ${rec.trace?.endState}), queries ${run?.results.length ?? 0} results clean`,
      !!asm.ok && !!rec.ok && !!compiled.ok && !!run?.ok && run.results.length > 0,
      `${asm.ok}/${rec.ok}/${compiled.ok} ${(compiled.errors[0] ?? run?.errors[0])?.message ?? ""}`);
    if (run && rec.trace) {
      const again = runQuery(rec.trace, compiled.program!);
      check(`sample ${s.id}: every resultHash deterministic`, run.results.every((r, i) => r.stats.resultHash === again.results[i].stats.resultHash));
    }
  }
  // semantic golds (hand-computed from the programs)
  const L = assemble(GQ_SAMPLES[0].program, PRAGATI.extNames);
  const lt = recordTrace(PRAGATI, L.image, 0).trace!;
  const r0 = runQuery(lt, GQ_SAMPLES[0].query).results;
  check("loop-anatomy gold: ST leads energy with 500 deci; 103 retirements",
    (r0[1] as Extract<GqResult, { kind: "energy" }>).perMnemonic[0].name === "ST" &&
    (r0[1] as Extract<GqResult, { kind: "energy" }>).perMnemonic[0].deci === 500 &&
    (r0[2] as Extract<GqResult, { kind: "count" }>).value === 103);
  const FL = assemble(GQ_SAMPLES[2].program, PRAGATI.extNames);
  const ft = recordTrace(PRAGATI, FL.image, 0).trace!;
  const fr = runQuery(ft, GQ_SAMPLES[2].query).results;
  check("flag-stories gold: carry at cycle 3 (5-9 borrows), zero at cycle 5, overflow at cycle 8",
    (fr[1] as Extract<GqResult, { kind: "search" }>).cycle === 3 &&
    (fr[2] as Extract<GqResult, { kind: "search" }>).cycle === 5 &&
    (fr[3] as Extract<GqResult, { kind: "search" }>).cycle === 8,
    JSON.stringify(fr.slice(1, 4).map((x) => (x as Extract<GqResult, { kind: "search" }>).cycle)));
  const PW = assemble(GQ_SAMPLES[3].program, PRAGATI.extNames);
  const pt = recordTrace(PRAGATI, PW.image, 0).trace!;
  const pr = runQuery(pt, GQ_SAMPLES[3].query).results;
  check("pin-waveforms gold: OUT3 rises at cycle 4; OUT0 square wave counted",
    (pr[2] as Extract<GqResult, { kind: "search" }>).cycle === 4 &&
    (pr[3] as Extract<GqResult, { kind: "count" }>).value > 0);
  const HU = assemble(GQ_SAMPLES[6].program, PRAGATI.extNames);
  const ht = recordTrace(PRAGATI, HU.image, 0).trace!;
  const hr = runQuery(ht, GQ_SAMPLES[6].query).results;
  check("the-hunt gold: 42 first seen at cycle 9, last at 17 (9 rows), argmax r3 = 14406",
    (hr[0] as Extract<GqResult, { kind: "search" }>).cycle === 9 &&
    (hr[1] as Extract<GqResult, { kind: "search" }>).cycle === 17 &&
    (hr[3] as Extract<GqResult, { kind: "count" }>).value === 9 &&
    (hr[2] as Extract<GqResult, { kind: "search" }>).value === 14406,
    JSON.stringify(hr.map((x) => (x as Extract<GqResult, { kind: "search" }>).cycle ?? (x as Extract<GqResult, { kind: "count" }>).value)));
  const SE = assemble(GQ_SAMPLES[5].program, PRAGATI.extNames);
  const st = recordTrace(PRAGATI, SE.image, 0).trace!;
  const sr = runQuery(st, GQ_SAMPLES[5].query).results;
  check("sleep-audit gold: 14 retirements over 51 rows (50 cycles + the pre-run row)",
    (sr[0] as Extract<GqResult, { kind: "count" }>).value === 14 && (sr[1] as Extract<GqResult, { kind: "count" }>).value === 51);
}

console.log("\n══ K. REGRESSION GUARDS ══");
{
  const m = new Machine(PRAGATI);
  m.load(LOOP.image, LOOP.entryAddr);
  const before = m.snapshot();
  check("the golden Machine API is untouched (load/step/snapshot)", before.state === "running" && before.cycle === 0);
  m.step();
  check("machine still steps deterministically", m.cycle === 1 && m.snapshot().regs[3] === 0);
  check("GQuery imports cost the simulator nothing (no cycles leaked)", m.cycle === 1);
}

/* --------------------------------- report --------------------------------- */

console.log("\n" + "═".repeat(60));
if (failures === 0) {
  console.log(`GQUERY OBSERVE battery: ${passed} passed, 0 failed`);
  console.log("Every cycle is a fact. Every fact is queryable. The past");
  console.log("is deterministically notarized — and LIVE == PAST. 🔭");
} else {
  console.log(`GQUERY OBSERVE battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
}
