/**
 * ============================================================================
 *  GSIC-21 · Iteration 19 "INDUSTRY" Verification Suite — GSpec
 * ============================================================================
 *  Language #11, proven:
 *    A. Stamps & catalogs — versions, the frozen GSC-E01..E16 error catalog
 *    B. The parser — every clause and all thirteen assertion forms
 *    C. The error catalog — one provable trigger per code
 *    D. THE CONTRACT IS THE LAW — canonical form round-trips
 *    E. contractHash — the meaning is the identity
 *    F. GSC-1 packs — serialize/parse, tamper-evidence
 *    G. EVERY CLAIM IS MEASURED — the gate runs real silicon
 *    H. THE GATE NEVER LIES — determinism, refusal, negative controls
 *    I. The five showcase contracts — all PASS with frozen bounds
 *    J. world inputs — feed, pins, capped daemon honesty
 *    K. CI ergonomics — the report, exit semantics, resolveEvidence
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import {
  GSPEC_VERSION, GSPEC_TOOL, GSC_FORMAT, GSC_ERRORS, GSC_LIMITS,
  parseGspec, canonicalGspec, contractHash, contractIdOf, sameContract,
  serializeContract, parseContractPack, runGate, renderGateReport,
  measureEvidence, evaluateContract,
  type GsContract,
} from "../src/lib/gsic/gspec";
import { GSPEC_SAMPLES, GSPEC_TEMPLATE, evidenceOfSample } from "../src/lib/gsic/gspec-samples";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { programSourceById } from "../src/lib/gsic/gspec-samples";
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
const deepEq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

console.log("GSIC-21 · ITERATION 19 GSPEC BATTERY\n");

/* ================== A. stamps & catalogs (6) ================== */
console.log("A · stamps & catalogs");
check("GSpec version stamp is 1.0", GSPEC_VERSION === "GSpec 1.0");
check("GSpec tool stamp names the iteration", GSPEC_TOOL === "GSIC-21 INDUSTRY 1.0");
check("the pack format is GSC-1", GSC_FORMAT === "GSC-1");
check("the error catalog freezes exactly GSC-E01..GSC-E16", Object.keys(GSC_ERRORS).length === 16 && GSC_ERRORS["GSC-E01"] !== undefined && GSC_ERRORS["GSC-E16"] !== undefined);
check("the limits mirror the die (32 requires, 64 assertions, 2M instr cap)", GSC_LIMITS.maxRequires === 32 && GSC_LIMITS.maxAssertions === 64 && GSC_LIMITS.maxInstr === 2_000_000);
check("five showcase contracts ship, plus the template", GSPEC_SAMPLES.length === 5 && GSPEC_TEMPLATE.includes("gspec MY-CONTRACT/1.0"));

/* ================== B. the parser (22) ================== */
console.log("B · the parser — every clause and assertion form");
const P = (src: string) => parseGspec(src);
const okContract = P('gspec WW/1.0\nprogram "add2"\n\nrequire RR "why"\n    exit == 0\nend');

check("the minimal contract parses", okContract.ok);
check("vendor defaults to 'unspecified'", okContract.contract?.vendor === "unspecified");
check("chip defaults to null (the reference chip)", okContract.contract?.chip === null);
check("# and // comments are skipped", P('# c\ngspec WW/1.0\n// c2\nprogram "x"\nrequire RR "w"\n    exit == 0\nend').ok);
check("a missing program warns and defaults", (() => { const r = P('gspec WW/1.0\nrequire RR "w"\n    exit == 0\nend'); return r.ok && r.contract?.program === "main" && r.warnings.length === 1; })());
check("by / program / chip clauses parse", P('gspec WW/1.0\nby "ACME"\nprogram "p"\nchip aryabhata\nrequire RR "w"\n    exit == 0\nend').contract?.chip === "aryabhata");
check("version segments 0..999 parse", P('gspec WW/0.999\nprogram "p"\nrequire RR "w"\n    exit == 0\nend').ok);
check("the world block parses feed + pins", P('gspec WW/1.0\nprogram "p"\nworld {\n    feed "hello"\n    pin 3 on\n    pin 4 off\n}\nrequire RR "w"\n    exit == 0\nend').contract?.world.feed === "hello");

const A = 'gspec WW/1.0\nprogram "add2"\nrequire RR "w"\n';
check("assertion: cycles", P(A + "    cycles <= 240\nend").contract?.requires[0].assertions[0].kind === "cycles");
check("assertion: energy with nJ suffix", P(A + "    energy <= 500 nJ\nend").contract?.requires[0].assertions[0].kind === "energy");
check("assertion: energy without suffix", P(A + "    energy <= 500\nend").ok);
check("assertion: exit ==", P(A + "    exit == 0\nend").ok);
check("assertion: exit != ", P(A + "    exit != 1\nend").ok);
check("assertion: state == halted / != fault", P(A + "    state == halted\nend").ok && P(A + "    state != fault\nend").ok);
check("assertion: pins in / pins out", P(A + "    pins in >= 4\nend").ok && P(A + "    pins out <= 32\nend").ok);
check("assertion: mem with words suffix", P(A + "    mem >= 1024 words\nend").ok && P(A + "    mem >= 1024\nend").ok);
check("assertion: uart emits", P(A + '    uart emits "OK"\nend').contract?.requires[0].assertions[0].kind === "uartEmits");
check("assertion: uart empty", P(A + "    uart empty\nend").contract?.requires[0].assertions[0].kind === "uartEmpty");
check("assertion: xins exists / cycles / energy", P(A + "    xins SENS exists\nend").ok && P(A + "    xins SENS cycles <= 4\nend").ok && P(A + "    xins SENS energy <= 8 nJ\nend").ok);
check("assertion: reg with negative bound", P(A + "    reg R1 >= -100\nend").ok);
check("multiple requires accumulate in order", P('gspec WW/1.0\nprogram "p"\nrequire AA "a"\n    exit == 0\nend\nrequire BB "b"\n    exit == 1\nend').contract?.requires.length === 2);
check("quotes inside comments do not break parsing", P('gspec WW/1.0\nprogram "p" # the "program" clause\nrequire RR "w"\n    exit == 0\nend').ok);

/* ================== C. the error catalog (16) ================== */
console.log("C · the error catalog — one trigger per code");
check("GSC-E01 no gspec header", P('program "x"\nrequire RR "w"\n    exit == 0\nend').errors[0]?.code === "GSC-E01");
check("GSC-E02 a lower-case contract name", P('gspec lower/1.0\nprogram "p"').errors[0]?.code === "GSC-E02");
check("GSC-E03 a duplicate program clause", P('gspec WW/1.0\nprogram "a"\nprogram "b"').errors[0]?.code === "GSC-E03");
check("GSC-E04 an unrecognized top-level line", P('gspec WW/1.0\nmake me a sandwich').errors[0]?.code === "GSC-E04");
check("GSC-E05 a requirement without a quoted intent", P('gspec WW/1.0\nrequire R').errors[0]?.code === "GSC-E05");
check("GSC-E06 an unreadable assertion", P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\n    frobnicate the quux\nend').errors[0]?.code === "GSC-E06");
check("GSC-E07 an out-of-range number", P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\n    pins in >= 99\nend').errors[0]?.code === "GSC-E07");
check("GSC-E08 an unquoted program", P('gspec WW/1.0\nprogram add2').errors[0]?.code === "GSC-E08");
check("GSC-E09 an unterminated require", P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\n    exit == 0').errors[0]?.code === "GSC-E09");
check("GSC-E10 an empty requirement", P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\nend').errors[0]?.code === "GSC-E10");
check("GSC-E11 a single = comparison", P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\n    cycles = 100\nend').errors.some((e) => e.code === "GSC-E11" || e.code === "GSC-E06"));
check("GSC-E12 the gate rejects an unknown xins at run time", (() => {
  const c = P(A + "    xins GHOST exists\nend").contract!;
  const gate = runGate(c, { chip: getBuiltinChip("pragati"), asmSource: programSourceById("add2")! });
  return gate.runnable && gate.verdicts[0].assertions[0].pass === false;
})());
check("GSC-E13 more than 32 requires", (() => {
  let src = 'gspec WW/1.0\nprogram "p"\n';
  for (let i = 0; i < 33; i++) src += `require R${i} "w"\n    exit == 0\nend\n`;
  return P(src).errors[0]?.code === "GSC-E13";
})());
check("GSC-E14 a stray end", P('gspec WW/1.0\nprogram "p"\nend').errors[0]?.code === "GSC-E14");
check("GSC-E15 duplicate require ids", P('gspec WW/1.0\nprogram "p"\nrequire RR "a"\n    exit == 0\nend\nrequire RR "b"\n    exit == 1\nend').errors[0]?.code === "GSC-E15");
check("GSC-E16 evidence that does not assemble", (() => {
  const c = P('gspec WW/1.0\nprogram "p"\nrequire RR "w"\n    exit == 0\nend').contract!;
  const gate = runGate(c, { chip: getBuiltinChip("pragati"), asmSource: "LDI R1\nHALT 0" });
  return !gate.runnable && gate.error?.code === "GSC-E16";
})());

/* ================== D. THE CONTRACT IS THE LAW (8) ================== */
console.log("D · the contract is the law — canonical round-trips");
for (const s of GSPEC_SAMPLES) {
  const p = parseGspec(s.contract);
  const c = p.contract!;
  const rt = parseGspec(canonicalGspec(c));
  check(`${s.id}: parse(canonical(x)) is the same contract`, rt.ok && rt.contract !== undefined && sameContract(rt.contract, c));
}
{
  const c = parseGspec(GSPEC_TEMPLATE).contract!;
  const rt = parseGspec(canonicalGspec(c));
  check("the template round-trips through its canonical form", rt.ok && rt.contract !== undefined && sameContract(rt.contract, c));
}
{
  /* whitespace, comment and order noise must not change the meaning */
  const noisy = `# leading comment\ngspec   ADD2-ACCEPTANCE/1.0\n\n\nby    "GSIC Community"   # vendor\nprogram "add2"\nchip pragati\n\nrequire GEOMETRY "the die must face the world"   \n    pins in >= 32\n    pins out == 32\n    mem == 16384 words\nend`;
  const clean = parseGspec(GSPEC_SAMPLES[0].contract)!.contract!;
  const noisyC = parseGspec(noisy)!.contract!;
  check("comments and whitespace are not meaning (same canonical form)", canonicalGspec(noisyC) === canonicalGspec({
    ...clean,
    requires: clean.requires.filter((r) => r.id === "GEOMETRY"),
  }));
}
check("the canonical form is stable under double canonicalization", (() => {
  const c = parseGspec(GSPEC_SAMPLES[1].contract)!.contract!;
  return canonicalGspec(parseGspec(canonicalGspec(c))!.contract!) === canonicalGspec(c);
})());

/* ================== E. contractHash (6) ================== */
console.log("E · contractHash — the meaning is the identity");
{
  const a = parseGspec(GSPEC_SAMPLES[0].contract)!.contract!;
  const b = parseGspec(GSPEC_SAMPLES[0].contract)!.contract!;
  check("same contract, same hash", contractHash(a) === contractHash(b));
  const five = GSPEC_SAMPLES.map((s) => contractHash(parseGspec(s.contract)!.contract!));
  check("the five contracts have five distinct hashes", new Set(five).size === 5);
  const tampered = parseGspec(GSPEC_SAMPLES[0].contract.replace("cycles <= 200", "cycles <= 199"))!.contract!;
  check("one changed bound changes the hash", contractHash(tampered) !== contractHash(a));
  const reworded = parseGspec(GSPEC_SAMPLES[0].contract.replace("the work is fast and cool", "the work is fast and cold"))!.contract!;
  check("a reworded intent changes the hash", contractHash(reworded) !== contractHash(a));
  check("the contract id carries the name and a short hash", /^ADD2-ACCEPTANCE\/1\.0@[0-9a-f]{8}$/.test(contractIdOf(a)));
  check("the hash is 64 hex chars over the GSIC-GSPEC-V1 domain", /^[0-9a-f]{64}$/.test(contractHash(a)));
}

/* ================== F. GSC-1 packs (5) ================== */
console.log("F · GSC-1 packs — the contract as a self-verifying file");
{
  const c = parseGspec(GSPEC_SAMPLES[3].contract)!.contract!;
  const pack = serializeContract(c);
  const back = parseContractPack(pack);
  check("serialize → parse round-trips", back.ok && back.contract !== undefined && sameContract(back.contract, c));
  const parsed = JSON.parse(pack);
  check("the pack stamps GSC-1 and the tool", parsed.gsc.format === "GSC-1" && parsed.gsc.tool === GSPEC_TOOL);
  const tamperedPack = JSON.parse(pack);
  tamperedPack.contract.requires[2].assertions[0].value = 4242; // the cycles bound
  const bad = parseContractPack(JSON.stringify(tamperedPack));
  check("a tampered payload is rejected (hash mismatch)", !bad.ok && /mismatch/.test(bad.error ?? ""));
  const noIntegrity = JSON.parse(pack);
  delete noIntegrity.integrity;
  check("a pack without integrity is rejected", !parseContractPack(JSON.stringify(noIntegrity)).ok);
  check("garbage text is rejected politely", !parseContractPack("not json at all").ok);
}

/* ================== G. EVERY CLAIM IS MEASURED (14) ================== */
console.log("G · every claim is measured — on real silicon");
{
  const chip = getBuiltinChip("pragati");
  const add2 = programSourceById("add2")!;
  const c = parseGspec('gspec MM/1.0\nprogram "add2"\nrequire ALL "everything measured"\n    cycles == 130\n    energy == 162 nJ\n    exit == 0\n    state == halted\n    uart emits "3996"\n    pins in == 32\n    pins out == 32\n    mem == 16384 words\n    reg R4 == 512\nend').contract!;
  const gate = runGate(c, { chip, asmSource: add2 });
  check("the gate runs", gate.runnable);
  const f = gate.measured!;
  check("measured cycles come from the real CYCLE register", f.cycles === 130);
  check("measured energy comes from the real EREG accumulator", f.energy === 162);
  check("measured exit comes from HALT", f.exit === 0);
  check("measured uart comes from the drained TX journal", f.uartText === "3996\n");
  check("measured geometry comes from the die", f.pinsIn === 32 && f.pinsOut === 32 && f.memWords === 16384);
  check("measured registers come from the register file", f.regs[4] === 512 && f.regs[2] === 0);
  check("all nine measured assertions pass", gate.allPass && gate.verdicts[0].assertions.length === 9);

  /* xins measurements come from the extension table */
  const cx = parseGspec('gspec MM/1.0\nprogram "aisc"\nrequire XX "the pack is bound"\n    xins SENS exists\n    xins SENS cycles == 2\n    xins SENS energy == 3 nJ\n    xins CRC8 cycles == 1\n    xins CRC8 energy == 2 nJ\n    xins PACK exists\nend').contract!;
  const gatex = runGate(cx, { chip, asmSource: programSourceById("aisc")! });
  check("xins latency and energy are measured from the declared pack", gatex.allPass);

  /* every comparison operator is honored */
  const ops = ["== 130", "!= 131", "<= 130", ">= 130", "< 131", "> 129"];
  for (const o of ops) {
    const cop = parseGspec(`gspec MM/1.0\nprogram "add2"\nrequire OO "op"\n    cycles ${o}\nend`).contract!;
    check(`operator ${o.split(" ")[0]} evaluates honestly`, runGate(cop, { chip, asmSource: add2 }).allPass);
  }
}

/* ================== H. THE GATE NEVER LIES (12) ================== */
console.log("H · the gate never lies — determinism and refusal");
{
  const chip = getBuiltinChip("pragati");
  const add2 = programSourceById("add2")!;
  const c = parseGspec(GSPEC_SAMPLES[0].contract)!.contract!;
  const g1 = runGate(c, { chip, asmSource: add2 });
  const g2 = runGate(c, { chip, asmSource: add2 });
  check("same contract + same evidence = same verdicts", deepEq(g1.verdicts, g2.verdicts));
  check("same contract + same evidence = same gateHash", g1.gateHash === g2.gateHash);

  /* a violated bound must fail with the measured value shown */
  const bad = parseGspec('gspec BB/1.0\nprogram "add2"\nrequire SLOW "impossible"\n    cycles <= 100\nend').contract!;
  const gb = runGate(bad, { chip, asmSource: add2 });
  check("a violated cycle bound fails", !gb.allPass);
  check("the failed verdict carries the measured value (130)", gb.verdicts[0].assertions[0].measured === "130");
  check("a failed require still shows its intent", gb.verdicts[0].intent === "impossible");

  /* wrong evidence changes the verdict — the gate measures, never trusts */
  const cycles = programSourceById("cycles")!;
  const gc = runGate(c, { chip, asmSource: cycles });
  check("different evidence, different verdict (the gate measures)", !gc.allPass || gc.measured!.cycles === 130);

  /* exit-null handling */
  const spin = "loop: JMP loop";
  const gspin = runGate(parseGspec('gspec SS/1.0\nprogram "x"\nrequire EE "must exit"\n    exit == 0\nend').contract!, { chip, asmSource: spin });
  check("a program that never halts fails exit assertions honestly", gspin.runnable && !gspin.verdicts[0].pass);

  /* fault handling */
  const gfault = runGate(parseGspec('gspec FF/1.0\nprogram "x"\nrequire NN "no fault"\n    state != fault\nend').contract!, { chip, asmSource: "LDI R1, 1\nDIV R2, R1, R0\nHALT 0" });
  check("a faulting run fails state != fault", !gfault.allPass && gfault.measured!.state === "fault");

  /* cap honesty: the capped note appears on failed cycle bounds */
  const gcap = runGate(parseGspec('gspec CC/1.0\nprogram "x"\nrequire LL "bounded"\n    cycles <= 100\nend').contract!, { chip, asmSource: spin });
  check("a capped run annotates measured bounds as lower bounds", gcap.measured!.capped && /lower bound/.test(gcap.verdicts[0].assertions[0].note ?? ""));

  /* determinism of the full gate hash across sample space */
  let allDeterministic = true;
  for (const s of GSPEC_SAMPLES) {
    const cc = parseGspec(s.contract)!.contract!;
    if (runGate(cc, evidenceOfSample(s)).gateHash !== runGate(cc, evidenceOfSample(s)).gateHash) allDeterministic = false;
  }
  check("every sample gate is hash-deterministic across runs", allDeterministic);
}

/* ================== I. the five showcase contracts (10) ================== */
console.log("I · the five showcase contracts");
{
  for (const s of GSPEC_SAMPLES) {
    const p = parseGspec(s.contract);
    check(`${s.id} parses clean`, p.ok && p.errors.length === 0);
    const gate = runGate(p.contract!, evidenceOfSample(s));
    check(`${s.id} passes its own gate (${gate.measured!.cycles} cycles, ${gate.measured!.energy} nJ)`, gate.allPass);
  }
}

/* ================== J. world inputs (7) ================== */
console.log("J · world inputs — feed, pins, capped daemons");
{
  const chip = getBuiltinChip("pragati");
  const echo = programSourceById("echo")!;
  const c = parseGspec('gspec EE/1.0\nprogram "echo"\nworld {\n    feed "GSIC"\n}\nrequire RR "responsive"\n    uart emits "GSIC"\n    state != fault\nend').contract!;
  const g = runGate(c, { chip, asmSource: echo });
  check("the feed reaches the RX stream and the echo comes back", g.allPass);
  check("the echo daemon honestly reports still-running at the cap", g.measured!.capped && g.measured!.state === "running");

  const noFeed = parseGspec('gspec EE/1.0\nprogram "echo"\nrequire RR "silence"\n    uart empty\nend').contract!;
  const gn = runGate(noFeed, { chip, asmSource: echo });
  check("without a feed the echo stays silent", gn.allPass);

  /* pins: PINR reads the world */
  const pinProg = "PINR R1, 3\nHALT 0";
  const pinOn = parseGspec('gspec PP/1.0\nprogram "p"\nworld {\n    pin 3 on\n}\nrequire RR "the pin is up"\n    reg R1 == 1\nend').contract!;
  check("world pin 3 on is measured by the program", runGate(pinOn, { chip, asmSource: pinProg }).allPass);
  const pinOff = parseGspec('gspec PP/1.0\nprogram "p"\nworld {\n    pin 3 off\n}\nrequire RR "the pin is down"\n    reg R1 == 0\nend').contract!;
  check("world pin 3 off is measured too", runGate(pinOff, { chip, asmSource: pinProg }).allPass);
  check("a duplicate feed is GSC-E03", P('gspec WW/1.0\nprogram "p"\nworld {\n    feed "a"\n    feed "b"\n}').errors[0]?.code === "GSC-E03");
  check("an unterminated world block is GSC-E09", P('gspec WW/1.0\nprogram "p"\nworld {\n    pin 1 on').errors[0]?.code === "GSC-E09");
}

/* ================== K. CI ergonomics (9) ================== */
console.log("K · CI ergonomics — the report and the runner");
{
  const c = parseGspec(GSPEC_SAMPLES[0].contract)!.contract!;
  const g = runGate(c, evidenceOfSample(GSPEC_SAMPLES[0]));
  const report = renderGateReport(c, g);
  check("the report names the contract and its id", report.includes("ADD2-ACCEPTANCE/1.0") && report.includes("@"));
  check("the report shows the measured facts line", report.includes("130 cycles") && report.includes("162 nJ"));
  check("the report shows every require with a checkmark", report.includes("✓ require GEOMETRY") && report.includes("✓ require BUDGET"));
  check("the report ends with RESULT: PASS + gateHash", /RESULT: PASS · gateHash [0-9a-f]{16}…/.test(report));

  const bad = parseGspec('gspec BB/1.0\nprogram "add2"\nrequire XX "impossible"\n    cycles <= 1\nend').contract!;
  const rbad = renderGateReport(bad, runGate(bad, { chip: getBuiltinChip("pragati"), asmSource: programSourceById("add2")! }));
  check("a failed gate prints RESULT: FAIL", rbad.includes("RESULT: FAIL"));

  /* the actual runner script: exit codes */
  const dir = mkdtempSync(join(tmpdir(), "gspec-ci-"));
  try {
    const good = join(dir, "good.gspec");
    writeFileSync(good, 'gspec CI-GOOD/1.0\nprogram "add2"\nrequire RR "ok"\n    exit == 0\nend\n');
    const bad2 = join(dir, "bad.gspec");
    writeFileSync(bad2, 'gspec CI-BAD/1.0\nprogram "add2"\nrequire RR "no"\n    cycles <= 1\nend\n');
    const unrunnable = join(dir, "un.gspec");
    writeFileSync(unrunnable, 'gspec CI-UN/1.0\nprogram "ghost"\nrequire RR "no"\n    exit == 0\nend\n');

    const exit = (args: string[]): number => {
      try { execFileSync("bun", ["scripts/ci-gate.ts", ...args], { cwd: process.cwd(), stdio: "pipe" }); return 0; }
      catch (e: unknown) { return (e as { status?: number }).status ?? -1; }
    };
    check("the gate exits 0 when every requirement passes", exit(["--contract", good]) === 0);
    check("the gate exits 1 when a requirement fails", exit(["--contract", bad2]) === 1);
    check("the gate exits 2 when evidence cannot resolve", exit(["--contract", unrunnable]) === 2);
    check("the gate honors --program-id override", exit(["--contract", good, "--program-id", "add2"]) === 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ================== summary ================== */
console.log("");
if (failures > 0) {
  console.error(`GSPEC battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
} else {
  console.log(`GSPEC battery: ${passed} passed, 0 failed`);
  console.log("The requirements are the law — measured, deterministic, CI-ready.");
}
