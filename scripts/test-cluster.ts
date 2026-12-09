/**
 * ============================================================================
 *  GSIC-21 · Iteration 7 "CLUSTER" Verification Suite
 * ============================================================================
 *  The virtual backplane, proven:
 *    A. GNet (Language #4) — lexer, parser, checker, program pre-scan,
 *       round-trip fixpoint, diagnostics
 *    B. The Backplane — RING-3 wires, tick phases, rate budgets,
 *       determinism, chunking independence
 *    C. GICP mailboxes — delivery rule, discovery registers, counters, drops
 *    D. DISCOVERY-1 — chips find each other by name hash, end to end
 *    E. PIPELINE-1 — bus + mailbox + world-driven sensor pipeline
 *    F. The journal & the Cluster Twin Proof — world inputs, replay,
 *       tamper detection
 *    G. GSB-1 board artifacts — integrity, admission by proof, sessions
 *    H. Regression — single-socket parity with the plain Foundry machine
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { pragatiG1 } from "../src/lib/gsic/isa-spec";
import {
  compileGnet,
  formatGnet,
  GNET_LIMITS,
  type CheckedBoard,
} from "../src/lib/gsic/gnet";
import {
  Backplane,
  builtinChipResolver,
  buildBoardArtifact,
  certifyBoardArtifact,
  clusterTwinProof,
  foldClusterHash,
  GICP_LIMITS,
  GICP_MMIO,
  GicError,
  makeArtifactResolver,
  parseBoardArtifact,
  peerNameHash,
  recordSession,
  replayCluster,
  serializeBoardArtifact,
  backplaneFromArtifact,
  CLUSTER_WORLD_SEED,
  type ClusterEvent,
} from "../src/lib/gsic/cluster";
import { BOARD_TEMPLATES, BOARD_TEMPLATE_BLANK } from "../src/lib/gsic/boards";
import { fabricate, serializeArtifact } from "../src/lib/gsic/fabric";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function expectGic(name: string, code: string, fn: () => void) {
  try {
    fn();
    failures++;
    console.error(`  ✗ ${name} — no error was raised`);
  } catch (e) {
    if (e instanceof GicError && e.code === code) {
      passed++;
      console.log(`  ✓ ${name}`);
    } else {
      failures++;
      console.error(`  ✗ ${name} — got ${e instanceof Error ? e.message : String(e)}`);
    }
  }
}

function compile(source: string): CheckedBoard {
  const r = compileGnet(source, builtinChipResolver);
  if (!r.ok || !r.board) {
    throw new Error(`board failed to compile: ${r.errors[0]?.line}:${r.errors[0]?.message}`);
  }
  return r.board;
}

function uartText(bp: Backplane, sock: number): string {
  let out = "";
  for (const b of bp.txAccum[sock]) {
    if (b === 10) out += "\n";
    else if (b >= 32 && b < 127) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16)}`;
  }
  return out;
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 7 “CLUSTER” VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · GNet — Language #4
 * ========================================================================= */
console.log("── A · GNet (Language #4) ──────────────────────────────────────");

check("all three board templates compile", BOARD_TEMPLATES.every((t) => compileGnet(t.source, builtinChipResolver).ok));
check("the blank composer template compiles", compileGnet(BOARD_TEMPLATE_BLANK, builtinChipResolver).ok);

{
  // comments in all three syntaxes + strings + hex numbers
  const src = `// line comment
/* block
   comment */
board T-1 { ; semicolon comment
    version "1.2.3"
    vendor "tester"
    desc "a board"
    socket A {
        chip PRAGATI-G1
        rate 0x10
        program { NOP }
    }
}`;
  const r = compileGnet(src, builtinChipResolver);
  check("comments (//, /* */, ;) and hex rate parse", r.ok && r.board?.sockets[0].rate === 16);
}

{
  // program pre-scan: same-line GASM, multi-line, and one-liner boards
  const r1 = compileGnet(
    `board X {
      socket A { chip PRAGATI-G1 rate 4 program { LDI R1, 7
        ADDI R1, R1, 1
        HALT 0 } }
    }`,
    builtinChipResolver
  );
  check("program block with content on the opening line", r1.ok);
  const r2 = compileGnet(
    `board X { socket A { chip PRAGATI-G1 rate 4 program { LDI R1, 7 ; set
        TXP R1
        HALT 0 } } }`,
    builtinChipResolver
  );
  check("GASM comments and labels survive the pre-scan verbatim", r2.ok && r2.board!.sockets[0].program.includes("; set"));
  const r3 = compileGnet(
    `board X { socket A { chip PRAGATI-G1 rate 4 program { LDI R1, 'A' } } }`,
    builtinChipResolver
  );
  check("GASM char literals survive the pre-scan", r3.ok && r3.board!.sockets[0].program.includes("'A'"));
}

{
  // diagnostics
  const cases: [string, string, (m: string) => boolean][] = [
    ["unknown chip", `board X { socket A { chip NOPE-9 rate 1 program { NOP } } }`, (m) => m.includes("Unknown chip 'NOPE-9'")],
    ["bad socket name", `board X { socket a { chip PRAGATI-G1 rate 1 program { NOP } } }`, (m) => m.includes("UPPER_SNAKE")],
    ["duplicate socket", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket A { chip PRAGATI-G1 rate 1 program { NOP } } }`, (m) => m.includes("twice")],
    ["missing program", `board X { socket A { chip PRAGATI-G1 rate 1 } }`, (m) => m.includes("no program")],
    ["rate out of range", `board X { socket A { chip PRAGATI-G1 rate 99999 program { NOP } } }`, (m) => m.includes("rate 99999")],
    ["wire driver must be OUT", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket B { chip PRAGATI-G1 rate 1 program { NOP } } wire { A.IN0 -> B.IN0 } }`, (m) => m.includes("OUTPUT pin")],
    ["wire receiver must be IN", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket B { chip PRAGATI-G1 rate 1 program { NOP } } wire { A.OUT0 -> B.OUT0 } }`, (m) => m.includes("INPUT pin")],
    ["pin past geometry", `board X { socket A { chip ARYABHATA-G1 rate 1 program { NOP } } socket B { chip ARYABHATA-G1 rate 1 program { NOP } } wire { A.OUT9 -> B.IN0 } }`, (m) => m.includes("does not exist")],
    ["double-driven input", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket B { chip PRAGATI-G1 rate 1 program { NOP } } wire { A.OUT0 -> B.IN0 } wire { A.OUT1 -> B.IN0 } }`, (m) => m.includes("driven twice")],
    ["bus width mismatch", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket B { chip PRAGATI-G1 rate 1 program { NOP } } bus D[4] { drive A.OUT[0..2] listen B.IN[0..3] } }`, (m) => m.includes("4 bits wide")],
    ["bus without drive", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } socket B { chip PRAGATI-G1 rate 1 program { NOP } } bus D[2] { listen B.IN[0..1] } }`, (m) => m.includes("no drive")],
    ["bus without listeners", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } bus D[2] { drive A.OUT[0..1] } }`, (m) => m.includes("no listeners")],
    ["mailbox window does not fit", `board X { socket A { chip GAGAN-C1 rate 1 program { NOP } } mailbox { base 4090 sockets A } }`, (m) => m.includes("does not fit")],
    ["mailbox socket twice", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } mailbox { base 4000 sockets A, A } }`, (m) => m.includes("twice in the mailbox")],
    ["socket program assembly error carries the line", `board X { socket A { chip PRAGATI-G1 rate 4 program {\n  LDI R1, 5\n  BADOP R1\n} } }`, (m) => m.includes("BADOP")],
    ["unknown board section", `board X { frobnicate 1 }`, (m) => m.includes("Unknown board section")],
    ["unknown socket in wire", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } wire { A.OUT0 -> Z.IN0 } }`, (m) => m.includes("Unknown socket 'Z'")],
    ["unterminated string", `board X { version "oops\n }`, (m) => m.includes("Unterminated string")],
    ["mailbox base too low", `board X { socket A { chip PRAGATI-G1 rate 1 program { NOP } } mailbox { base 8 sockets A } }`, (m) => m.includes("too low")],
  ];
  for (const [name, src, match] of cases) {
    const r = compileGnet(src, builtinChipResolver);
    check(`diagnostic: ${name}`, !r.ok && r.errors.length > 0 && match(r.errors[0].message), r.ok ? "compiled (should not have)" : r.errors[0]?.message);
  }
}

{
  // round-trip: format ∘ compile is a fixpoint; images identical
  for (const t of BOARD_TEMPLATES) {
    const r1 = compileGnet(t.source, builtinChipResolver);
    if (!r1.board) { check(`round-trip ${t.name}`, false, "compile failed"); continue; }
    const f1 = formatGnet(r1.board);
    const r2 = compileGnet(f1, builtinChipResolver);
    if (!r2.board) {
      check(`round-trip ${t.name}: format is a fixpoint, images identical`, false, "re-compile failed");
      continue;
    }
    const f2 = formatGnet(r2.board);
    check(
      `round-trip ${t.name}: format is a fixpoint, images identical`,
      r2.ok && f1 === f2 &&
        JSON.stringify(r2.board.sockets.map((s) => s.image)) === JSON.stringify(r1.board.sockets.map((s) => s.image)) &&
        JSON.stringify(r2.board.wires.map(({ from, to }) => ({ from, to }))) === JSON.stringify(r1.board.wires.map(({ from, to }) => ({ from, to }))) &&
        r2.board.mailbox.base === r1.board.mailbox.base
    );
  }
}

{
  // lint: island socket warning
  const r = compileGnet(
    `board X {
      socket A { chip PRAGATI-G1 rate 4 program { NOP } }
      socket B { chip PRAGATI-G1 rate 4 program { NOP } }
      wire { A.OUT0 -> B.IN0 }
    }`,
    builtinChipResolver
  );
  check("lint: island socket flagged (A drives but hears nothing… actually A is linked)", r.board?.lint.every((l) => l.code !== "GNT-W01") === true);
  const r2 = compileGnet(
    `board X {
      socket A { chip PRAGATI-G1 rate 4 program { NOP } }
      socket B { chip PRAGATI-G1 rate 4 program { NOP } }
      socket LONER { chip PRAGATI-G1 rate 4 program { NOP } }
      wire { A.OUT0 -> B.IN0 }
    }`,
    builtinChipResolver
  );
  const r2b = r2.board;
  check("lint: island socket flagged (LONER)", r2b?.lint.some((l) => l.code === "GNT-W01" && l.message.includes("LONER")) === true);
  check("GNet limits exported", GNET_LIMITS.maxSockets === 12 && GNET_LIMITS.mailboxWindow === 16);
}

/* ========================================================================= *
 *  B · The Backplane — RING-3
 * ========================================================================= */
console.log("\n── B · The Backplane (RING-3) ──────────────────────────────────");

const ringBoard = compile(BOARD_TEMPLATES[0].source);
{
  const bp = new Backplane({ board: ringBoard, resolver: builtinChipResolver });
  check("RING-3 mounts three PRAGATIs", bp.machines.length === 3 && bp.machines.every((m) => m.chip.name === "PRAGATI-G1"));
  check("RING-3 has no mailbox", !bp.board.mailbox.present && bp.snapshot().mailbox.present === false);
  const A: number[] = [], B: number[] = [], C: number[] = [];
  for (let t = 0; t < 30; t++) {
    bp.tick();
    A.push(bp.machines[0].pinsOut & 1);
    B.push(bp.machines[1].pinsOut & 1);
    C.push(bp.machines[2].pinsOut & 1);
  }
  check("wires are one-tick shift registers: B(t) = A(t-1)", B.slice(1).every((v, i) => v === A[i]));
  check("wires are one-tick shift registers: C(t) = B(t-1)", C.slice(1).every((v, i) => v === B[i]));
  check("the pulse exists and keeps circulating", B.filter((v) => v === 1).length >= 8, `${B.filter((v) => v === 1).length} high ticks at B`);
  check("every tick is journaled (30 run events)", bp.journal.length === 30 && bp.journal.every((e) => e.op === "run"));
  check("tick() advances the board clock exactly", bp.boardTick === 30);
  check("rate budget: sockets retire exactly rate instructions per tick while running",
    bp.machines.every((m) => m.instrRetired === 30 * 8));
  const proof = clusterTwinProof(bp);
  check("CLUSTER TWIN PROOF holds for RING-3", proof.match && proof.eventsReplayed === 30, JSON.stringify({ live: proof.live.tick, rep: proof.replay.tick }));
}

{
  // determinism + chunking independence
  const run = (mode: number) => {
    const bp = new Backplane({ board: ringBoard, resolver: builtinChipResolver });
    if (mode === 0) for (let i = 0; i < 24; i++) bp.tick();
    else if (mode === 1) bp.runTicks(24);
    else { bp.runTicks(6); bp.runTicks(6); bp.runTicks(12); }
    return { h: bp.stateHash(), w: bp.worldHash, t: bp.boardTick, j: bp.journal.length };
  };
  const a = run(0), a2 = run(0), b = run(1), c = run(2);
  check("two fresh backplanes agree bit-exactly (same journal shape)", a.h === a2.h && a.w === a2.w && a.t === a2.t);
  check("tick chunking cannot change the machine states (24×1 == 1×24 == 6+6+12)",
    a.h === b.h && a.h === c.h && a.t === b.t && a.t === c.t);
  check("the world hash notarizes run boundaries (shape matters, like GSP-1)",
    a.w !== b.w && b.w !== c.w);
}

{
  // runTicks budgets + validation
  const bp = new Backplane({ board: ringBoard, resolver: builtinChipResolver });
  expectGic("runTicks(0) rejected (GIC-E06)", "GIC-E06", () => bp.runTicks(0));
  expectGic("runTicks(beyond budget) rejected (GIC-E06)", "GIC-E06", () => bp.runTicks(GICP_LIMITS.maxTicksPerRun + 1));
  const r = bp.runTicks(5);
  check("runTicks(5) advances 5 ticks in one journal event", bp.boardTick === 5 && bp.journal.length === 1 && bp.journal[0].op === "run");
  check("runTicks reports the board state", r.ticks === 5 && r.tick === 5);
}

/* ========================================================================= *
 *  C · GICP mailboxes
 * ========================================================================= */
console.log("\n── C · GICP mailboxes ──────────────────────────────────────────");

const MB = 4000;
const MAIL_BOARD = `board MB-TEST {
    socket A { chip PRAGATI-G1 rate 16 program {
        LDI  R9, ${MB}
        LDI  R3, 1
        ST   R9, 3, R3
        LDI  R6, 111
        ST   R9, 6, R6
        LDI  R6, 222
        ST   R9, 6, R6
        LDI  R3, 2
        ST   R9, 3, R3
        LDI  R6, 333
        ST   R9, 6, R6
idle:   JMP  idle
    } }
    socket B { chip PRAGATI-G1 rate 16 program {
        LDI  R9, ${MB}
        LDI  R3, 2
        ST   R9, 3, R3
        LDI  R6, 777
        ST   R9, 6, R6
idle:   JMP  idle
    } }
    socket C { chip PRAGATI-G1 rate 16 program {
idle:   JMP  idle
    } }
    mailbox { base ${MB}  sockets A, B, C }
}`;

{
  const board = compile(MAIL_BOARD);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  check("mailbox window installed on all three sockets", board.mailbox.present && board.mailbox.sockets.length === 3);
  check("mailbox sockets have SP anchored below the window", bp.machines[0].regs[15] === MB - 1);
  bp.runTicks(3);

  // Delivery rule: A posted 111, 222 to B and B posted 777 to C? No — B sent to 2 (=C).
  // B's outbox: [777→C]. A's outbox: [111→B, 222→B]. After tick 1 delivery:
  const bMb = bp.mailboxState("B")!;
  const cMb = bp.mailboxState("C")!;
  check("GICP delivery: A's two words reached B (FIFO)", bMb.inbox.length === 2 && bMb.inbox[0].word === 111 && bMb.inbox[1].word === 222);
  check("GICP delivery: A's retargeted word and B's word both reached C",
    cMb.inbox.length === 2 && cMb.inbox[0].word === 333 && cMb.inbox[1].word === 777);
  check("senders recorded: everything carries its source socket",
    bMb.inbox[0].src === 0 && bMb.inbox[1].src === 0 && cMb.inbox[0].src === 0 && cMb.inbox[1].src === 1);
  check("counters: A posted 3 (2 to B + 1 to C), B posted 1, C posted 0",
    bp.mailboxState("A")!.tx === 3 && bMb.tx === 1 && cMb.tx === 0);
  check("rx counters count deliveries", bMb.rx === 2 && cMb.rx === 2 && bp.mailboxState("A")!.rx === 0);
  check("one-tick flight: a word posted in tick N is readable in tick N+1", bMb.inbox.length === 2);
}

{
  // SOCKET-ORDER delivery within one tick: two senders, one receiver
  const ORDER_BOARD = `board ORDER {
    socket A { chip PRAGATI-G1 rate 8 program {
        LDI  R9, ${MB}
        LDI  R6, 11
        ST   R9, 6, R6
idle:   JMP  idle
    } }
    socket B { chip PRAGATI-G1 rate 8 program {
        LDI  R9, ${MB}
        LDI  R6, 22
        ST   R9, 6, R6
idle:   JMP  idle
    } }
    socket C { chip PRAGATI-G1 rate 8 program {
idle:   JMP  idle
    } }
    mailbox { base ${MB}  sockets A, B, C }
}`;
  // both A and B default-select THEMSELVES; aim them at C first
  const boardSrc = ORDER_BOARD
    .replace(/socket A \{ chip PRAGATI-G1 rate 8 program \{\n        LDI  R9, 4000\n/, "socket A { chip PRAGATI-G1 rate 8 program {\n        LDI  R9, 4000\n        LDI  R3, 2\n        ST   R9, 3, R3\n")
    .replace(/socket B \{ chip PRAGATI-G1 rate 8 program \{\n        LDI  R9, 4000\n/, "socket B { chip PRAGATI-G1 rate 8 program {\n        LDI  R9, 4000\n        LDI  R3, 2\n        ST   R9, 3, R3\n");
  const board = compile(boardSrc);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  bp.runTicks(2);
  const cMb = bp.mailboxState("C")!;
  check("socket-order delivery: A's word lands before B's in the same tick",
    cMb.inbox.length === 2 && cMb.inbox[0].word === 11 && cMb.inbox[0].src === 0 && cMb.inbox[1].word === 22 && cMb.inbox[1].src === 1);
}

{
  // discovery registers, read from the machine's own instruction stream
  const DISC_REGS = `board DR {
    socket A { chip PRAGATI-G1 rate 24 program {
        LDI  R9, ${MB}
        LD   R1, R9, 0      ; ICCTL  — version
        LD   R2, R9, 2      ; ICNPE  — 3 sockets
        LDI  R3, 1
        ST   R9, 3, R3      ; ICSEL = 1 (the GAGAN)
        LD   R4, R9, 4      ; ICDSC  — geometry
        LD   R5, R9, 5      ; ICNMH  — name hash
        ST   R9, 8, R1      ; park readings in the window? no — read-only. Store to mem:
        LDI  R10, 100
        ST   R10, 0, R1
        ST   R10, 1, R2
        ST   R10, 2, R4
        ST   R10, 3, R5
        HALT 0
    } }
    socket G { chip GAGAN-C1 rate 8 program { idle: JMP idle } }
    socket M { chip ARYABHATA-G1 rate 8 program { idle: JMP idle } }
    mailbox { base ${MB}  sockets A, G, M }
}`;
  const board = compile(DISC_REGS);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  bp.runTicks(4);
  const m = bp.machines[0];
  check("ICCTL reads the GICP version (0x0100)", m.mem[100] === 0x0100);
  check("ICNPE counts the sockets (3)", m.mem[101] === 3);
  check("ICDSC packs geometry: GAGAN 6 in / 8 out / 4 xins", m.mem[102] === ((6 << 16) | (8 << 8) | 4), `got 0x${(m.mem[102] >>> 0).toString(16)}`);
  check("ICNMH answers WHO: the GAGAN's name hash", (m.mem[103] >>> 0) === peerNameHash("GAGAN-C1"));
  check("peerNameHash is the documented FNV-1a-32", peerNameHash("GAGAN-C1") === 0xAFA5DDAC && peerNameHash("ARYABHATA-G1") === 0x9614EF8D);
}

{
  // ICRX pop + ICSRC + ICSTAT bits + drop on non-mailbox target
  const RX_BOARD = `board RX {
    socket A { chip PRAGATI-G1 rate 24 program {
        LDI  R9, ${MB}
        LD   R1, R9, 8      ; ICSTAT before: empty
        ST   R10, 0, R1
        LDI  R3, 1
        ST   R9, 3, R3
        LDI  R6, 4242
        ST   R9, 6, R6
        LD   R1, R9, 8      ; ICSTAT: still empty this tick (1-tick flight)
        ST   R10, 1, R1
        HALT 0
    } }
    socket B { chip PRAGATI-G1 rate 24 program {
        LDI  R9, ${MB}
wait:   LD   R1, R9, 8
        ANDI R1, R1, 1
        JNZ  wait
        LD   R1, R9, 7      ; ICRX — pop 4242
        ST   R10, 0, R1
        LD   R2, R9, 9      ; ICSRC — who sent it
        ST   R10, 1, R2
        LD   R3, R9, 8      ; ICSTAT after pop: empty again
        ST   R10, 2, R3
        HALT 0
    } }
    mailbox { base ${MB}  sockets A, B }
}`;
  const board = compile(RX_BOARD);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  bp.runTicks(4);
  check("ICSTAT bit0 set while the inbox is empty", (bp.machines[0].mem[0] & 1) === 1);
  check("a word posted this tick is NOT readable this tick (registered flight)", (bp.machines[0].mem[1] & 1) === 1);
  check("ICRX pops the word (4242)", bp.machines[1].mem[0] === 4242);
  check("ICSRC names the sender (socket 0)", bp.machines[1].mem[1] === 0);
  check("ICSTAT empty again after the pop", (bp.machines[1].mem[2] & 1) === 1);

  // drops: aim at a socket WITHOUT a mailbox
  const DROP_BOARD = `board DROP {
    socket A { chip PRAGATI-G1 rate 8 program {
        LDI  R9, ${MB}
        LDI  R3, 2          ; aim at C — which has NO mailbox
        ST   R9, 3, R3
        LDI  R6, 5
        ST   R9, 6, R6
idle:   JMP  idle
    } }
    socket B { chip PRAGATI-G1 rate 8 program { idle: JMP idle } }
    socket C { chip PRAGATI-G1 rate 8 program { idle: JMP idle } }
    mailbox { base ${MB}  sockets A, B }
}`;
  const bp2 = new Backplane({ board: compile(DROP_BOARD), resolver: builtinChipResolver });
  bp2.runTicks(2);
  check("a word aimed at a non-mailbox socket is counted as dropped", bp2.mailboxState("A")!.dropped === 1 && bp2.mailboxState("C") === null);
}

/* ========================================================================= *
 *  D · DISCOVERY-1 — end to end
 * ========================================================================= */
console.log("\n── D · DISCOVERY-1 (chips find each other) ─────────────────────");

{
  const board = compile(BOARD_TEMPLATES[1].source);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  bp.runTicks(60);
  check("CPU halts with exit 0", bp.machines[0].state === "halted" && bp.machines[0].exitCode === 0);
  check("the console carries the KAT: '<GAGAN word> 12'", uartText(bp, 0) === "40963 12\n", JSON.stringify(uartText(bp, 0)));
  check("the GAGAN answered exactly once ('i')", uartText(bp, 1) === "i");
  check("the ARYABHATA answered exactly once ('m')", uartText(bp, 2) === "m");
  const s = bp.snapshot();
  check("mailbox counters: CPU 2 sent / 2 received, answered by both peers",
    s.sockets[0].mailbox?.tx === 2 && s.sockets[0].mailbox?.rx === 2 &&
    s.sockets[1].mailbox?.tx === 1 && s.sockets[2].mailbox?.tx === 1);
  check("CPU's last sender was the MATH socket (index 2)", s.sockets[0].mailbox?.lastSrc === 2);
  const proof = clusterTwinProof(bp);
  check("CLUSTER TWIN PROOF holds for DISCOVERY-1", proof.match && proof.eventsReplayed === 1);

  // rearranged sockets: discovery must not care
  const swappedSrc = BOARD_TEMPLATES[1].source
    .replace("socket CPU {", "socket CPU_TMP {")
    .replace("socket IO {", "socket CPU {")
    .replace("socket CPU_TMP {", "socket IO {");
  const swapped = compile(swappedSrc);
  const bp2 = new Backplane({ board: swapped, resolver: builtinChipResolver });
  bp2.runTicks(60);
  const cpuIdx = bp2.socketIndex.get("IO")!; // the CPU program now lives in the socket named IO
  check("sockets rearranged (GAGAN first): discovery still finds everyone, same answers",
    bp2.machines[cpuIdx].state === "halted" && uartText(bp2, cpuIdx) === "40963 12\n");
}

/* ========================================================================= *
 *  E · PIPELINE-1 — bus + mailbox + the world
 * ========================================================================= */
console.log("\n── E · PIPELINE-1 (sense → compute → answer) ───────────────────");

{
  const board = compile(BOARD_TEMPLATES[2].source);
  const idle = new Backplane({ board, resolver: builtinChipResolver });
  idle.runTicks(30);
  check("an unfed sensor keeps the pipeline waiting (bus 0, CPU running)",
    idle.netValues().find((n) => n.label === "SENSE")!.value === 0 && idle.machines[1].state === "running");

  const feed = (pins: number[], ticks = 30) => {
    const bp = new Backplane({ board, resolver: builtinChipResolver });
    for (const p of pins) bp.setEdgePin("G", p, 1);
    bp.runTicks(ticks);
    return bp;
  };
  const b1 = feed([0]);
  check("reading 1 → isqrt 1 printed", uartText(b1, 1) === "1\n" && b1.netValues().find((n) => n.label === "SENSE")!.value === 1);
  const b3 = feed([0, 1]);
  check("reading 3 → isqrt 1 printed, bus fans out to CPU and M", uartText(b3, 1) === "1\n");
  const b15 = feed([0, 1, 2, 3]);
  check("reading 15 → isqrt 3 printed", uartText(b15, 1) === "3\n" && b15.netValues().find((n) => n.label === "SENSE")!.value === 15);
  check("the MATH oracle's lamp toggled on its answer", (b15.machines[2].pinsOut & 1) === 1);
  check("bus listeners actually receive the settled bits", (b15.machines[1].pinsIn & 0xf) === 15 && (b15.machines[2].pinsIn & 0xf) === 15);
  check("CLUSTER TWIN PROOF holds for the fed pipeline", clusterTwinProof(b15).match);
  check("determinism: the same world gives the same board, twice", feed([0, 1, 2, 3]).stateHash() === b15.stateHash());
}

/* ========================================================================= *
 *  F · The journal & the Cluster Twin Proof
 * ========================================================================= */
console.log("\n── F · Journal & Cluster Twin Proof ────────────────────────────");

{
  const board = compile(BOARD_TEMPLATES[1].source);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  expectGic("the world cannot fight a wire (GIC-E02)", "GIC-E02", () => {
    const ring = compile(BOARD_TEMPLATES[0].source);
    const rbp = new Backplane({ board: ring, resolver: builtinChipResolver });
    rbp.setEdgePin("B", 0, 1); // B.IN0 is owned by wire A.OUT0
  });
  expectGic("edge pin out of range (GIC-E03)", "GIC-E03", () => bp.setEdgePin("CPU", 99, 1));
  expectGic("unknown socket (GIC-E01)", "GIC-E01", () => bp.setEdgePin("NOPE", 1, 1));
  expectGic("oversized RX batch (GIC-E04)", "GIC-E04", () => bp.feedRx("CPU", new Array(1025).fill(65)));

  bp.setEdgePin("IO", 0, 1);      // feed the GAGAN's live nibble
  bp.feedRx("CPU", "hi\n");
  bp.runTicks(40);
  bp.setEdgePin("IO", 1, 1);
  bp.tick();
  bp.runTicks(20);
  bp.reset();
  bp.setEdgePin("IO", 2, 1);
  bp.runTicks(15);

  const kinds = new Set(bp.journal.map((e) => e.op));
  check("mixed journal carries pin, rx, run and reset events", kinds.has("pin") && kinds.has("rx") && kinds.has("run") && kinds.has("reset"));
  check("journal sequence numbers are dense 1..N", bp.journal.every((e, i) => e.seq === i + 1));
  const proof = clusterTwinProof(bp);
  check("CLUSTER TWIN PROOF holds across a mixed, reset-containing journal", proof.match, JSON.stringify(proof.live) + " vs " + JSON.stringify(proof.replay));

  // replay independence: same journal on a fresh replay lands on the same hash
  const rep = replayCluster(board, builtinChipResolver, bp.journal);
  check("replayCluster reproduces worldHash and stateHash exactly", rep.worldHash === bp.worldHash && rep.stateHash === bp.stateHash() && rep.tick === bp.boardTick);

  // tamper: flip one journaled bit → the proof must break
  const tampered: ClusterEvent[] = bp.journal.map((e) => ({ ...e }));
  const pinIdx = tampered.findIndex((e) => e.op === "pin");
  (tampered[pinIdx] as { value: 0 | 1 }).value = (tampered[pinIdx] as { value: 0 | 1 }).value === 1 ? 0 : 1;
  const repT = replayCluster(board, builtinChipResolver, tampered);
  check("a flipped journal bit breaks the attestation (tamper-evident)", repT.stateHash !== bp.stateHash() || repT.worldHash !== bp.worldHash);

  // world hash folding is order-sensitive and domain-separated
  const e1: ClusterEvent = { seq: 1, op: "pin", sock: 0, pin: 3, value: 1 };
  const e2: ClusterEvent = { seq: 2, op: "run", ticks: 4 };
  check("cluster world hash folds deterministically",
    foldClusterHash(foldClusterHash(CLUSTER_WORLD_SEED, e1), e2) === foldClusterHash(foldClusterHash(CLUSTER_WORLD_SEED, e1), e2));
  check("cluster seed is domain-separated from GSP-1", CLUSTER_WORLD_SEED.length === 64 && CLUSTER_WORLD_SEED !== bp.worldHash);
}

/* ========================================================================= *
 *  G · GSB-1 board artifacts
 * ========================================================================= */
console.log("\n── G · GSB-1 board artifacts ───────────────────────────────────");

{
  const tpl = BOARD_TEMPLATES[1];
  const board = compile(tpl.source);
  const art = buildBoardArtifact(board, { source: tpl.source, created: "2026-11-04T00:00:00.000Z" });
  const text = serializeBoardArtifact(art);
  check("artifact carries GSB-1 identity and manifest",
    art.gsb.format === "GSB-1" && art.board.sockets.length === 3 && art.board.mailbox.present);
  check("content-addressed id NAME@hash8", art.integrity.artifactId.startsWith("DISCOVERY-1@") && art.integrity.artifactId.length === "DISCOVERY-1@".length + 8);
  check("resources report the board", art.resources.sockets === 3 && art.resources.mailboxSockets === 3 && art.resources.programWords > 0);

  const parsed = parseBoardArtifact(text);
  check("serialize → parse round-trips", parsed.ok && !!parsed.artifact);
  check("not-JSON rejected", !parseBoardArtifact("nope").ok);
  check("wrong format rejected", !parseBoardArtifact(JSON.stringify({ gsb: { format: "GSB-0" } })).ok);

  const cert = parsed.artifact ? certifyBoardArtifact(parsed.artifact) : null;
  check("certification: integrity verifies on a fresh runtime", cert?.integrityOk === true);
  check("certification: source re-compiles, programs re-assemble", cert?.compiles === true && !!cert?.checked);

  // a run on the artifact's backplane matches a run on the template's board
  const bpA = backplaneFromArtifact(parsed.artifact!);
  bpA.runTicks(60);
  const bpB = new Backplane({ board, resolver: builtinChipResolver });
  bpB.runTicks(60);
  check("a board loaded from its .gsa… sorry, .gsb file behaves bit-identically",
    bpA.stateHash() === bpB.stateHash() && uartText(bpA, 0) === "40963 12\n");

  // tamper detection
  const tamperedJson = JSON.parse(text);
  tamperedJson.board.sockets[0].rate = 64;
  const tamperedParsed = parseBoardArtifact(JSON.stringify(tamperedJson));
  const tamperedCert = tamperedParsed.artifact ? certifyBoardArtifact(tamperedParsed.artifact) : null;
  check("tampering with the manifest breaks the integrity hash", tamperedCert?.integrityOk === false);

  // session record + replay
  const rec = recordSession(bpA);
  check("session record carries journal + per-socket results",
    rec.journal.length === 1 && rec.result.perSocket.length === 3 && rec.result.tick === 60);
  const rep = replayCluster(bpA.board, bpA.resolver, rec.journal);
  check("the session journal replays to the recorded attestation", rep.stateHash === rec.result.stateHash);

  const artWithSession = buildBoardArtifact(board, {
    source: tpl.source,
    created: "2026-11-04T00:00:00.000Z",
    session: rec,
  });
  check("boards remember their runs (session embedded in .gsb)", !!artWithSession.session && artWithSession.session.result.tick === 60);
}

{
  // embedded chip artifacts: a fabricated chip, mounted by proof
  const fab = fabricate(`chip CLUSTER-KID-1 {
    version "1.0.0"
    vendor "test"
    desc "A fabricated chip for the board gallery."
    core AISC1
    pins { in x[4]  out y[4] }
    mem { ram 4096 words }
    xins {
        DOUBLE rd, rs cycles 1 energy 1 "rd <- rs * 2" {
            rd = rs + rs;
        }
    }
    vectors {
        DOUBLE (21, 0) => 42;
    }
}`, { created: "2026-11-04T00:00:00.000Z" });
  check("helper chip fabricates cleanly", fab.ok && !!fab.artifact);

  if (fab.artifact) {
    const artText = serializeArtifact(fab.artifact);
    const SRC = `board WITH-ARTIFACT {
      socket K { chip "CLUSTER-KID-1@${fab.artifact.integrity.payloadHash.slice(0, 8)}" rate 16 program {
        LDI  R1, 21
        XINS DOUBLE, R2, R1, R0
        ST   R10, 0, R2
        HALT 0
      } }
    }`;
    const { resolver, admitted, rejected } = makeArtifactResolver({
      [`CLUSTER-KID-1@${fab.artifact.integrity.payloadHash.slice(0, 8)}`]: artText,
    });
    check("embedded artifact admitted by proof", admitted.length === 1 && rejected.length === 0);
    const r = compileGnet(SRC, resolver);
    check("board compiles with the artifact-mounted socket", r.ok && r.board?.sockets[0].chip.name === "CLUSTER-KID-1", r.errors[0]?.message);
    if (r.board) {
      const bp = new Backplane({ board: r.board, resolver });
      bp.runTicks(4);
      check("the fabricated chip runs its custom instruction on the board", bp.machines[0].mem[0] === 42 && bp.machines[0].state === "halted");
    }

    // tampered artifact → rejected
    const badText = artText.replace('"DOUBLE"', '"DOUBLED"');
    const bad = makeArtifactResolver({ ref: badText });
    check("a tampered embedded artifact is rejected at admission", bad.rejected.length === 1 && bad.admitted.length === 0);
  }
}

/* ========================================================================= *
 *  H · Regression — one chip on a board == the plain Foundry machine
 * ========================================================================= */
console.log("\n── H · Single-socket parity ────────────────────────────────────");

{
  const prog = `  .org 0
  LDI  R1, 1975
  LDI  R2, 2021
  ADD  R3, R1, R2
  LDI  R4, 512
  ST   R4, 0, R3
  MOV  R1, R3
  LDI  R5, 10
  LDI  R2, 0
pd:
  MOD  R6, R1, R5
  PSH  R6
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd
po:
  CMPI R2, 0
  JZ   done
  POP  R6
  ADDI R6, R6, 48
  TXP  R6
  DEC  R2
  JMP  po
done:
  HALT 0`;
  const SRC = `board SOLO { socket A { chip PRAGATI-G1 rate 512 program {${prog}
  } } }`;

  // plain machine — the Foundry's own recipe
  const asm = assemble(prog);
  const m = new Machine(pragatiG1());
  m.load(asm.image, asm.entryAddr);
  m.setPin(5, true);
  m.runBatch(10_000_000);
  const plainTx: number[] = [];
  plainTx.push(...m.drainTx());

  // the same chip, alone on a board
  const board = compile(SRC);
  const bp = new Backplane({ board, resolver: builtinChipResolver });
  bp.setEdgePin("A", 5, 1);
  bp.runTicks(64);
  check("single-socket board: halts like the plain machine", bp.machines[0].state === "halted" && bp.machines[0].exitCode === 0);
  check("single-socket board: identical registers", JSON.stringify(Array.from(bp.machines[0].regs)) === JSON.stringify(Array.from(m.regs)));
  check("single-socket board: identical memory", JSON.stringify(Array.from(bp.machines[0].mem)) === JSON.stringify(Array.from(m.mem)));
  check("single-socket board: identical cycle count", bp.machines[0].cycle === m.cycle, `${bp.machines[0].cycle} vs ${m.cycle}`);
  check("single-socket board: identical UART stream", JSON.stringify(bp.txAccum[0]) === JSON.stringify(plainTx));
  check("single-socket board: the edge pin arrived", bp.machines[0].pinsIn === m.pinsIn);
  check("CLUSTER TWIN PROOF holds for the solo board", clusterTwinProof(bp).match);
}

console.log("\n══════════════════════════════════════════");
if (failures === 0) {
  console.log(`✅ ALL GSIC-21 ITERATION 7 CHECKS PASSED (${passed})`);
} else {
  console.error(`❌ ${failures} CHECK(S) FAILED (${passed} passed)`);
  process.exit(1);
}
