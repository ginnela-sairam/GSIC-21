/**
 * ============================================================================
 *  GSIC-21 · GSB-1 — The GSIC Standards Body (Iteration 20 "STANDARD")
 * ============================================================================
 *  GSIC stops being a project and becomes infrastructure nobody owns
 *  and everybody trusts.
 *
 *  Three organs, one principle (THE PROOF IS THE PRODUCT):
 *
 *   1. THE SPECIFICATION REGISTRY — every ratified specification of the
 *      stack (AISC-1, GSL-1, GAF-1, GSP-1, …) with its normative clauses,
 *      frozen forever, folded into one specCorpusHash. The law of the
 *      stack, as data.
 *
 *   2. THE CONFORMANCE SUITE (GCONF-1) — a portable, implementation-
 *      agnostic battery that certifies ANY implementation of AISC-1 and
 *      GAF-1 through a frozen adapter protocol (assemble / run / verify).
 *      The same suite certifies the TypeScript reference AND the Python
 *      SDK — the suite has no favorite child. Same implementation + same
 *      suite = same conformanceHash, forever. THE CERTIFICATE NEVER LIES.
 *
 *   3. THE GOVERNANCE PROCESS — the standards body as a deterministic
 *      machine: Ed25519-identified members, proposals with constitutional
 *      review, signed votes, unanimity to ratify, and an append-only
 *      ledger whose hash chain makes history tamper-evident. The
 *      constitution (five eternal invariants) has NO amendment path —
 *      you cannot vote away determinism or freedom; you can only fork
 *      and stop being GSIC.
 *
 *  Determinism rules (like everywhere in GSIC): no clocks, no randomness,
 *  no trust. Same inputs = same outputs, forever.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { sha256Hex } from "./sha256";
import { ed25519Keygen, ed25519Sign, ed25519Verify, bytesToHex, hexToBytes, type Ed25519KeyPair } from "./ed25519";
import { assemble } from "./assembler";
import { Machine } from "./simulator";
import { getBuiltinChip } from "./chips";
import { INSTRUCTIONS, MACHINE, ISA_VERSION } from "./isa-spec";
import { parseArtifact, certifyArtifact, type GafArtifact } from "./fabric";

/* ========================================================================== *
 *  PART 1 · Stamps, limits and the frozen error catalog
 * ========================================================================== */

export const GSB_VERSION = "GSB-1 v1.0";
export const GSB_TOOL = "GSIC-21 STANDARD 1.0";
export const GSB_FORMAT = "GSB-1";
export const SUITE_VERSION = "GCONF-1 v1.0";
export const GSB_HASH_DOMAIN = "GSIC-GSB1";
export const GSB_VOTE_DOMAIN = "GSIC-GSB1-VOTE";
/** The run cap every conformance run shares with the GSpec gate (2M instr). */
export const GSB_RUN_CAP = 2_000_000;

/** The conformance ladder, low to high. */
export const SUITE_LEVELS = ["L1-CORE", "L2-ARTIFACTS"] as const;
export type ConformanceLevel = (typeof SUITE_LEVELS)[number];

export const GSB_LIMITS = {
  /** Proposal ids: 2-24 chars, UPPER-CASE letters/digits/dashes. */
  idMin: 2,
  idMax: 24,
  /** Proposal title and text bounds (chars). */
  titleMax: 120,
  textMax: 4000,
  /** Review comment bound (chars). */
  commentMax: 2000,
  /** Max proposals and ledger entries in one state. */
  maxProposals: 256,
  maxLedger: 4096,
} as const;

/** Frozen diagnostic catalog GSB-E01..GSB-E16 (the body's own law). */
export const GSB_ERRORS: Record<string, string> = {
  "GSB-E01": "Unknown action — the body only knows PROPOSE, REVIEW, VOTE, RATIFY and WITHDRAW.",
  "GSB-E02": "The actor is not a seated member of the board.",
  "GSB-E03": "Proposal ids are UPPER-CASE letters/digits/dashes, 2-24 chars.",
  "GSB-E04": "A proposal with this id already exists — ids are forever.",
  "GSB-E05": "Unknown proposal type — SPEC-NEW, SPEC-REVISE, SPEC-FREEZE, BOARD-SEAT or PROCESS-CHANGE.",
  "GSB-E06": "UNCONSTITUTIONAL — the proposal declares it affects an eternal invariant. The constitution has no amendment path; fork instead.",
  "GSB-E07": "SPEC-REVISE / SPEC-FREEZE must name a known specification id.",
  "GSB-E08": "A RATIFIED specification is frozen forever — revise through a new spec id (SPEC-NEW), never in place.",
  "GSB-E09": "No such proposal — review, vote, ratify and withdraw all need a live proposal id.",
  "GSB-E10": "Vote signature invalid — the ballot is signed Ed25519 over the canonical vote message, or it is not a ballot.",
  "GSB-E11": "One member, one vote — this member already voted on this proposal.",
  "GSB-E12": "Votes are only cast on proposals IN-REVIEW.",
  "GSB-E13": "Not ratifiable — a proposal must be IN-REVIEW, carry at least one review, and carry the UNANIMOUS approval of the seated board (no rejections).",
  "GSB-E14": "Only the CHAIR executes ratification — the gavel is not communal.",
  "GSB-E15": "Only the author may withdraw, and only before ratification.",
  "GSB-E16": "Ledger integrity failure — the chain of hashes no longer recomputes. History was touched.",
};

/** A standards-body error: code from the frozen catalog + human detail. */
export class GsbError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = "GsbError";
  }
}

/* ========================================================================== *
 *  PART 2 · The constitution — five eternal invariants
 * ========================================================================== */

export interface Invariant {
  id: string;
  title: string;
  text: string;
}

/**
 * THE CONSTITUTION. These are not policies; they are the definition of
 * GSIC. Remove one and the thing you have left is not GSIC — which is
 * why the governance engine rejects any proposal that declares an
 * effect on them. There is no amendment path. Forks are legal; betrayal
 * is not.
 */
export const CONSTITUTION: Invariant[] = [
  {
    id: "INV-1",
    title: "FREE FOREVER",
    text: "The specifications, the tools and the silicon they describe are free for all humanity — Apache-2.0, no fee, no field-of-use fence, forever.",
  },
  {
    id: "INV-2",
    title: "DETERMINISM IS SACRED",
    text: "Same program + same world inputs = same state, same cycles, same energy, same bytes. On every machine, forever. A nondeterministic GSIC is a counterfeit GSIC.",
  },
  {
    id: "INV-3",
    title: "THE ISA FREEZES",
    text: "AISC-1 v1.0 PRAGATI never changes — no new opcodes, no renumbering, no reinterpretation. The instruction set grows only through XINS and chip definitions.",
  },
  {
    id: "INV-4",
    title: "IDENTITY IS CONTENT",
    text: "Same artifact bytes = same identity, forever; content addressing never lies. A ratified specification freezes the same way — change demands a new id, never a silent edit.",
  },
  {
    id: "INV-5",
    title: "THE PROOF IS THE PRODUCT",
    text: "Every claim — conformance, admission, certification, grading — is measured, notarized and reproducible by anyone. No trust in authors, vendors or boards; only verification.",
  },
];

export const INVARIANT_BY_ID: Record<string, Invariant> = Object.fromEntries(
  CONSTITUTION.map((i) => [i.id, i])
);

/** SHA-256 over the canonical constitution text — the root of the charter. */
export function constitutionHash(): string {
  return sha256Hex(
    GSB_HASH_DOMAIN + "|CONSTITUTION|" + CONSTITUTION.map((i) => `${i.id}:${i.title}:${i.text}`).join("\n")
  );
}

/* ========================================================================== *
 *  PART 3 · The specification registry — the law of the stack, as data
 * ========================================================================== */

export type SpecKind =
  | "isa"
  | "language"
  | "artifact"
  | "protocol"
  | "engine"
  | "governance";

export type SpecStatus = "RATIFIED" | "DRAFT";

export interface SpecClause {
  /** Unique clause id, e.g. "AISC-1/C3". */
  id: string;
  /** RFC-2119 level. */
  level: "MUST" | "SHOULD" | "MAY";
  text: string;
  /** Conformance check ids that mechanically test this clause (if any). */
  evidence?: string[];
}

export interface RatifiedSpec {
  /** Registry id, e.g. "AISC-1". Frozen forever once RATIFIED (INV-4). */
  id: string;
  title: string;
  kind: SpecKind;
  version: string;
  status: SpecStatus;
  /** The iteration that ratified it. */
  ratifiedIn: number;
  /** The normative document in this repo. */
  doc: string;
  summary: string;
  clauses: SpecClause[];
}

const C = (
  spec: string,
  n: number,
  level: SpecClause["level"],
  text: string,
  evidence?: string[]
): SpecClause => ({ id: `${spec}/C${n}`, level, text, evidence });

/**
 * The ratified corpus. Every specification the 20 iterations shipped —
 * one registry, one hash, one truth. Clauses marked with `evidence` are
 * mechanically enforced by the GCONF-1 suite; the rest are enforced by
 * the owning iteration's own battery (the reference implementation is
 * the first conformant implementation, not the only one).
 */
export const SPECS: RatifiedSpec[] = [
  {
    id: "AISC-1",
    title: "PRAGATI — the AISC-1 Instruction Set Architecture",
    kind: "isa",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 1,
    doc: "docs/AISC-ISA-v1.md",
    summary:
      "The frozen bedrock: 16 registers of 32 bits, 16384 unified words, 60 instructions, cycle and energy accounting as architectural state, XINS growth. Everything GSIC is built on.",
    clauses: [
      C("AISC-1", 1, "MUST", "The machine has 16 general-purpose 32-bit registers (R0..R15) and a unified word memory of 16384 words addressed 0..16383.", ["CORE-01"]),
      C("AISC-1", 2, "MUST", "The instruction table — 60 mnemonics with their opcodes, formats, cycles and nanojoules — is frozen exactly as shipped; an implementation honors the declared cost of every instruction.", ["CORE-36", "CORE-37", "CORE-38"]),
      C("AISC-1", 3, "MUST", "Arithmetic is int32 two's-complement: results wrap, MUL keeps the low 32 bits, DIV truncates toward zero.", ["CORE-11", "CORE-13", "CORE-14"]),
      C("AISC-1", 4, "MUST", "DIV and MOD by zero fault the machine; the state becomes fault and no exit code is emitted.", ["CORE-15"]),
      C("AISC-1", 5, "MUST", "An illegal opcode faults the machine.", ["CORE-44"]),
      C("AISC-1", 6, "MUST", "CYCLE and EREG are architectural registers, readable with RDCY/RDER; HALT carries the exit code; SLEEP idles at reduced energy.", ["CORE-02", "CORE-36"]),
      C("AISC-1", 7, "MUST", "The 64 virtual pins and the byte UART are the only world interfaces: PINR/PINW/PINRB/PINWB sample and drive, TXP/RXP speak and listen, RXP never blocks.", ["CORE-30", "CORE-31", "CORE-32", "CORE-33", "CORE-34", "CORE-35"]),
      C("AISC-1", 8, "MUST", "DETERMINISM: same program + same world inputs = same state, same cycles, same energy, same bytes — on every conformant implementation, forever.", ["CORE-39", "CORE-40", "CORE-41", "CORE-42", "CORE-43"]),
      C("AISC-1", 9, "MUST", "XINS executes chip-declared extensions with their declared latency and energy; the base ISA never grows a new opcode.", ["CORE-41"]),
      C("AISC-1", 10, "MAY", "Implementations may add clocks, UIs and clouds — but never a second source of architectural truth."),
    ],
  },
  {
    id: "GSL-1",
    title: "GSL — the GSIC Specification Language",
    kind: "language",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 2,
    doc: "docs/GSL-LANGUAGE.md",
    summary:
      "Chips as text: pin banks, memory maps, chip registers and custom XINS extensions — written in GSL itself. A chip is a file.",
    clauses: [
      C("GSL-1", 1, "MUST", "Every GSL source compiles to exactly one chip definition; the reference chip PRAGATI-G1 has a bit-exact GSL twin."),
      C("GSL-1", 2, "MUST", "A GSL-declared chip runs on the same Machine as the reference chip — pin banks and memory maps are honored, not advisory."),
      C("GSL-1", 3, "MUST", "XINS extensions declared in GSL carry their own cycles and nanojoules; the cost is law, not a hint."),
      C("GSL-1", 4, "MAY", "Tooling may extend GSL with new constructs — never reinterpret existing ones."),
    ],
  },
  {
    id: "GAF-1",
    title: "GAF — the cloud-GDS Artifact Format",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 3,
    doc: "docs/GAF-ARTIFACT.md",
    summary:
      "A chip is a signed, versioned, content-addressed file: five-stage fabrication, embedded self-certification vectors, SHA-256 integrity, fork lineage.",
    clauses: [
      C("GAF-1", 1, "MUST", "An artifact is a JSON document stamped gsa.format GAF-1 carrying the chip manifest, the embedded GSL source, the vector set and the integrity block.", ["ART-01", "ART-05"]),
      C("GAF-1", 2, "MUST", "IDENTITY IS CONTENT: the artifact id is NAME@hash8 of the canonical payload — same bytes, same id, forever.", ["ART-02", "ART-06"]),
      C("GAF-1", 3, "MUST", "Integrity is recomputed on every import: a payload whose hash does not match its integrity block is rejected.", ["ART-03", "ART-04"]),
      C("GAF-1", 4, "MUST", "Embedded self-certification vectors re-run on a fresh machine at admission — the artifact proves itself, you never trust the author."),
      C("GAF-1", 5, "MAY", "Fork lineage is carried, never erased — an artifact may outlive its parent, but not its history."),
    ],
  },
  {
    id: "GSP-1",
    title: "GSP — the GSIC Socket Protocol",
    kind: "protocol",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 4,
    doc: "docs/GSP-1-PROTOCOL.md",
    summary:
      "15 REST + SSE endpoints to instantiate, program, feed and read chips server-side. Admission by proof, journaled world inputs, worldHash/stateHash, bit-exact replay.",
    clauses: [
      C("GSP-1", 1, "MUST", "Artifacts travel the wire and are admitted by proof — re-hashed and re-certified — before any session exists."),
      C("GSP-1", 2, "MUST", "Every world input is journaled and folded into a rolling worldHash; every rest point carries a stateHash over the full machine."),
      C("GSP-1", 3, "MUST", "POST /replay re-executes the journal bit-exactly: LOCAL == REMOTE == REPLAY."),
      C("GSP-1", 4, "MUST", "Errors answer with the frozen 14-code catalog — a client can rely on the code, not the prose."),
    ],
  },
  {
    id: "GSIC-SYSTEM-1",
    title: "Composite System Profiles",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 5,
    doc: "docs/COMPATIBILITY.md",
    summary:
      "Any chip is a file — including systems: P/E core clusters, unified memory, MMIO-mapped fabrics, deterministic composite machines from clean-room profiles.",
    clauses: [
      C("GSIC-SYSTEM-1", 1, "MUST", "A system profile validates and constructs as ONE deterministic composite machine — same profile, same machine, forever."),
      C("GSIC-SYSTEM-1", 2, "MUST", "Composite determinism matches single-chip determinism: the system stateHash is a pure function of the profile + journal."),
    ],
  },
  {
    id: "GBP-1",
    title: "GBP — the GSIC Bridge Protocol",
    kind: "protocol",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 6,
    doc: "docs/BRIDGE-PHYSICAL.md",
    summary:
      "Checksummed JSON frames over USB-serial/stdio/WebUSB — the physical world enters the chip through the same journal. The Silicon Firewall, the Virtual Gateway, the Physical Twin Proof.",
    clauses: [
      C("GBP-1", 1, "MUST", "Every frame is checksummed; a corrupt frame is dropped, never guessed."),
      C("GBP-1", 2, "MUST", "Device firmware enforces the Silicon Firewall: boot-safe outputs, direction locks, current budgets, rate limits, fail-safe watchdog."),
      C("GBP-1", 3, "MUST", "The world's journal re-executes on a fresh machine: LOCAL == REPLAY, reality notarized."),
    ],
  },
  {
    id: "GICP-1",
    title: "GICP — the GSIC Inter-Chip Protocol",
    kind: "protocol",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 7,
    doc: "docs/GICP-1-PROTOCOL.md",
    summary:
      "Chips find each other: boards as text, deterministic multi-chip clocks, discovery by name hash, the Cluster Twin Proof, .gsb board artifacts.",
    clauses: [
      C("GICP-1", 1, "MUST", "A board is text and constructs a deterministic multi-chip machine — the shared clock ticks every chip exactly once per tick."),
      C("GICP-1", 2, "MUST", "The Cluster Twin Proof holds: the board journal replayed on a fresh fabric reproduces the whole board state bit-exactly."),
    ],
  },
  {
    id: "GSY-1",
    title: "GSY — synthesizable Verilog emission",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 13,
    doc: "docs/SYNTH-GSY1.md",
    summary:
      "GSL to synthesizable Verilog, twin-proven by bounded model checking and iverilog co-simulation: the RTL behaves like the golden Machine or the gate is red.",
    clauses: [
      C("GSY-1", 1, "MUST", "Emitted Verilog synthesizes (yosys) and matches the golden Machine on bounded model checking and co-simulation."),
      C("GSY-1", 2, "MUST", "The twin verdict is deterministic: same GSL + same toolchain = same verdicts, forever."),
    ],
  },
  {
    id: "GTDX-1",
    title: "GTDX — Tensor Model Artifacts",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 15,
    doc: "docs/TENSOR-MANAS.md",
    summary:
      "MANAS-1 Q16.16 neural networks on pure integers: content-hashed, vector-proven, tamper-evident model artifacts. AI you can notarize.",
    clauses: [
      C("GTDX-1", 1, "MUST", "A model artifact is content-hashed and carries proof vectors that re-run bit-exactly on the Q16.16 engine."),
      C("GTDX-1", 2, "MUST", "Training is canonical: the same seeded data + the same trainer reproduce the same weights, forever."),
    ],
  },
  {
    id: "GDN-1",
    title: "GDN — Distributed Nets",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 16,
    doc: "docs/NET-GDN1.md",
    summary:
      "The network is the machine: nets as text, real flight time and bandwidth, store-and-forward routing, live link cuts, edge agents, the NET Twin Proof, GSN-1 sessions.",
    clauses: [
      C("GDN-1", 1, "MUST", "Datagrams hop — store-and-forward through transit outboxes with TTL; they never teleport."),
      C("GDN-1", 2, "MUST", "The whole world journal (pins, injects, cuts, restores) replays bit-exactly on a fresh fabric: LOCAL == REPLAY."),
      C("GDN-1", 3, "MUST", "A GSN-1 session is self-verifying on any runtime — forge the hash, the journal or the source and verification fails."),
    ],
  },
  {
    id: "GTR-1",
    title: "GTR — the Flight Recorder Trace Format",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 17,
    doc: "docs/GQUERY-LANGUAGE.md",
    summary:
      "Every cycle is a fact: full per-cycle state matrices folded into one traceHash, observer neutrality proven, time travel and temporal diffs, self-verifying .gtr.json artifacts.",
    clauses: [
      C("GTR-1", 1, "MUST", "Recording changes nothing — a recorded run is byte-identical to an unrecorded one (Observer Neutrality)."),
      C("GTR-1", 2, "MUST", "A trace artifact self-verifies by matrix rebuild + golden-machine replay; five tamperings, five failures."),
    ],
  },
  {
    id: "GAC-1",
    title: "GAC — Course Pack Artifacts",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 18,
    doc: "docs/ACADEMY.md",
    summary:
      "A course as one content-hashed file: labs graded by RUNNING REAL SILICON, grading a pure function, transcripts folding into one transcriptHash, re-proven on install.",
    clauses: [
      C("GAC-1", 1, "MUST", "Grading is a pure function of the work: same work = same verdicts = same labHash, forever."),
      C("GAC-1", 2, "MUST", "Every lab ships a reference solution that passes its own criteria — no starter is a free pass; verifyCourse() gates every import."),
    ],
  },
  {
    id: "GSC-1",
    title: "GSC — Requirements Contract Packs",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 19,
    doc: "docs/GSPEC-LANGUAGE.md",
    summary:
      "The contract as one self-verifying file: canonical form DERIVED from the fields, contractHash over GSIC-GSPEC-V1, every claim measured on real silicon, the gate never lies.",
    clauses: [
      C("GSC-1", 1, "MUST", "The canonical form is derived from the fields — tamper any value and the hash breaks."),
      C("GSC-1", 2, "MUST", "Same contract + same evidence = same verdicts + same gateHash, forever; unmeasurable is an error, never a pass."),
    ],
  },
  {
    id: "GSB-1",
    title: "GSB — the GSIC Standards Body & Conformance Suite",
    kind: "governance",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 20,
    doc: "docs/STANDARDS-BODY.md",
    summary:
      "The body that owns nothing: the ratified corpus, the GCONF-1 conformance suite, the deterministic governance engine, the eternal constitution. Nobody owns GSIC — everybody can verify it.",
    clauses: [
      C("GSB-1", 1, "MUST", "The specification corpus is data with one specCorpusHash; the registry and the shipped modules cannot drift silently.", ["REG-01"]),
      C("GSB-1", 2, "MUST", "The conformance suite is implementation-agnostic: it certifies any implementation through the frozen adapter protocol, and has no favorite child.", ["CORE-40", "CORE-41", "CORE-42", "CORE-43"]),
      C("GSB-1", 3, "MUST", "THE CERTIFICATE NEVER LIES: same implementation + same suite = same conformanceHash, forever.", ["CERT-01"]),
      C("GSB-1", 4, "MUST", "The constitution is eternal: proposals that touch an invariant are rejected, and there is no amendment path — forks are legal, betrayal is not."),
      C("GSB-1", 5, "MUST", "Governance is deterministic: same actions from genesis = same ledger, same ledgerHash, forever; votes are Ed25519-signed and the ledger chain is tamper-evident."),
    ],
  },
  {
    id: "GUBR-1",
    title: "GUBR — the Universal Block Runtime",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 21,
    doc: "docs/OMKAR-GUBR1.md",
    summary:
      "The chip's end card: ANY CHIP IS A GRAPH. ANY GRAPH IS A FILE. ANY FILE RUNS. Chip classes as GSIC-UBR-1 block graphs (cores, fabric, tensor and custom engines, banked shared memory, a declared interconnect), one deterministic runtime, one uniform engine door — and the Universal Twin Proof: one program, every chip class, same answer.",
    clauses: [
      C("GUBR-1", 1, "MUST", "A chip class is a GSIC-UBR-1 graph document; its identity is the SHA-256 of its canonical form (chipHash) — same graph, same chip, forever."),
      C("GUBR-1", 2, "MUST", "Every block declares its cost honestly: cores carry clock and energyScale, engines carry their clock, the interconnect carries latency and bandwidth — and the runtime charges idle energy per block per tick."),
      C("GUBR-1", 3, "MUST", "All accelerators fire through one uniform engine door (NCFG/NIN/NOUT/NLEN/NFIRE); the firing core is stalled for the engine's honest tick cost."),
      C("GUBR-1", 4, "MUST", "Mailbox delivery obeys the declared link latency and bandwidth, in core order; DMA moves words at the declared bandwidth — the schedule is law, never a hint."),
      C("GUBR-1", 5, "MUST", "THE UNIVERSAL TWIN: the observable answer (exit status, spoken bytes, published words) of a correct program is identical across every chip class that seats the blocks it needs, while ticks and energy differ honestly."),
      C("GUBR-1", 6, "MUST", "Backward compatibility is proven, not promised: every shipped GSIC-SYSTEM-1 profile compiles to a legacy-map graph that reproduces the Iteration-5 CompositeMachine run bit for bit."),
      C("GUBR-1", 7, "MAY", "Anyone may add a chip class — a user-written graph validates, runs and earns its chipHash like any built-in. Any chip is a file, not a permission."),
    ],
  },
  {
    id: "GJIT-1",
    title: "GJIT — the Deterministic JIT & WebAssembly Binary Translator",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 22,
    doc: "docs/JIT-GJIT1.md",
    summary:
      "Native speed, architectural truth: basic-block superinstruction CFG compiler, clean-room WebAssembly (.wasm) binary emitter, epoch-locked cycle and nano-joule accounting, and the JIT Twin Proof (InterpretedMachine === TurboMachine bit for bit).",
    clauses: [
      C("GJIT-1", 1, "MUST", "Every assembled AISC-1 image compiles deterministically to a basic-block Control Flow Graph and a valid WebAssembly binary module (\\0asm v1) whose gjitHash is the SHA-256 of the canonical CFG and image."),
      C("GJIT-1", 2, "MUST", "Basic-block superinstruction execution commits exact architectural CYCLE, EREG, PC, flags (Z,N,C,V), and memory state at every block boundary and falls back transparently on self-modifying code."),
      C("GJIT-1", 3, "MUST", "THE JIT TWIN PROOF: for every valid program and world input, InterpretedMachine and TurboMachine produce bit-for-bit identical stateHash, CYCLE, EREG, registers, memory, pins, UART TX, and exitCode."),
      C("GJIT-1", 4, "MUST", "The JIT Twin verification gate rejects any 1-cycle, 1-nanojoule, 1-bit register, or 1-bit memory drift between the interpreted reference and the accelerated runtime."),
    ],
  },
  {
    id: "GARCH-2",
    title: "GARCH-2 — Privileged Architecture, 16-Region MPU & Preemptive Cloud OS Microkernel",
    kind: "isa",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 23,
    doc: "docs/KERNEL-GARCH2.md",
    summary:
      "Dual privilege rings (RING-0 Supervisor / RING-1 User), 16-region hardware Memory Protection Unit (MPU), cycle-quantum timer preemption, TRAP syscall dispatch, and the GOS-1 microkernel with exact per-PID energy ledgers.",
    clauses: [
      C("GARCH-2", 1, "MUST", "The processor enforces Ring 0 (Supervisor) and Ring 1 (User) privilege separation; any Ring-1 attempt to access supervisor CSRs (0x3FE0..0x3FFF) traps with GARCH-E08."),
      C("GARCH-2", 2, "MUST", "The 64 KiB die is partitioned into sixteen 1,024-word hardware MPU regions; every Ring-1 read, write, and instruction fetch is validated before architectural state is mutated."),
      C("GARCH-2", 3, "MUST", "Preemption is driven strictly by deterministic architectural CYCLE quanta and TRAP (0x4C) syscalls — never by host wall-clock timers."),
      C("GARCH-2", 4, "MUST", "THE KERNEL ISOLATION TWIN PROOF: concurrent user tasks under GOS-1 produce the exact same registers, UART output, exit code, and task cycles as standalone bare-metal runs, even alongside a faulting rogue task."),
    ],
  },
  {
    id: "GMESH-1",
    title: "GMESH — Peer-to-Peer Browser Supercomputer Fabric & Byzantine Quorum",
    kind: "protocol",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 24,
    doc: "docs/MESH-GMESH1.md",
    summary:
      "Zero-backend peer-to-peer cluster fabric: content-hashed SDP pairing tokens, 2f+1 Ed25519-signed shard replication, automatic slashing of Byzantine state/cycle liars, and Merkle-ized epoch certificates.",
    clauses: [
      C("GMESH-1", 1, "MUST", "Peers pair via content-addressed GMESH-1/SDP signaling tokens verified by SHA-256 sdpHash without requiring a central coordinator."),
      C("GMESH-1", 2, "MUST", "Every shard replica signs the canonical (epoch, shardId, exitCode, cycles, deciNJ, stateHash) digest with its Ed25519 private key."),
      C("GMESH-1", 3, "MUST", "Shards commit only when at least 2 of 3 (2f+1) valid-signature receipts match bit-for-bit; divergent or forged peers are automatically slashed."),
      C("GMESH-1", 4, "MUST", "THE MESH BYZANTINE TWIN PROOF: a mesh under f=1 Byzantine attack produces the exact same epoch merkleRoot, cycles, and energy as an all-honest mesh and a standalone single die."),
    ],
  },
  {
    id: "GCORTEX-1",
    title: "GCORTEX — Bit-Exact Integer Transformer & Edge LLM Compiler",
    kind: "engine",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 25,
    doc: "docs/CORTEX-GCORTEX1.md",
    summary:
      "Eliminates GPU floating-point non-determinism: compiles causal Multi-Head QKV Attention, integer RMSNorm, Q8 integer Softmax, and SwiGLU FFN into bit-exact INT8/INT4 integer arithmetic across MANAS-T16, OMKAR-SIMT32, and AISC-1.",
    clauses: [
      C("GCORTEX-1", 1, "MUST", "All Transformer projections, RMSNorm, Q8 Softmax (sum=256), and SwiGLU activations execute strictly in signed integer arithmetic with zero IEEE-754 floating-point drift."),
      C("GCORTEX-1", 2, "MUST", "Every quantized Transformer model carries a canonical 64-hex SHA-256 modelHash over its vocabulary, embeddings, RMSNorm scales, attention matrices, and FFN weights."),
      C("GCORTEX-1", 3, "MUST", "Every autoregressive forward step verifies its winning logit dot-product on the real AISC-1 Machine die."),
      C("GCORTEX-1", 4, "MUST", "THE CORTEX TWIN PROOF: executing a model across SCALAR-AISC1, OMKAR-SIMT32, and MANAS-T16-SYSTOLIC yields the exact same inferenceHash, output tokens, and final logits."),
    ],
  },
  {
    id: "GFAB-2",
    title: "GFAB-2 — Physical FPGA Bitstream & Sky130 ASIC Tape-Out Engine",
    kind: "artifact",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 26,
    doc: "docs/SILICON-GFAB2.md",
    summary:
      "Physical synthesis and tape-out packages for Lattice iCE40 (.pcf), Lattice ECP5 (.lpf), Xilinx Artix-7 (.xdc), and SkyWater Sky130 130nm CMOS (.sdc + OpenLane 2), paired with the RTL Co-Simulation Twin Proof.",
    clauses: [
      C("GFAB-2", 1, "MUST", "Physical synthesis bundles target ICE40-UP5K (.pcf), ECP5-ULX3S-85F (.lpf), XILINX-ARTIX7-35T (.xdc), and SKY130-130NM-ASIC (.sdc + OpenLane .tcl)."),
      C("GFAB-2", 2, "MUST", "Every tape-out bundle verifies static timing closure and rejects negative setup slack (setupSlackNs < 0) with GFAB2-E04."),
      C("GFAB-2", 3, "MUST", "Every physical bundle emits a synthesizable Verilog-2005 SoC top module, a 32-bit hex firmware ROM image, pin constraints, and an open-EDA build script."),
      C("GFAB-2", 4, "MUST", "THE RTL CO-SIMULATION TWIN PROOF: the synchronous posedge clk_in RTL state machine matches the golden AISC-1 Machine bit-for-bit on stateHash, cycles, energy, registers, pins, and UART TX."),
    ],
  },
  {
    id: "GPOSIX-1",
    title: "GPOSIX — Clean-Room C99 Systems Compiler & Content-Addressed Virtual File System",
    kind: "language",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 27,
    doc: "docs/POSIX-GPOSIX1.md",
    summary:
      "Language #12 (Clean-Room C99-Subset Systems Compiler) + GVFS-1 content-addressed Merkle Virtual File System, proven bit-exact against the C99 reference AST evaluator by the POSIX Twin Proof.",
    clauses: [
      C("GPOSIX-1", 1, "MUST", "The C99 compiler translates structured C99 programs (int main, integer expressions, while loops, putchar, puts, vfs_write, return) deterministically into AISC-1 GASM and machine words."),
      C("GPOSIX-1", 2, "MUST", "GVFS-1 provides deterministic file descriptors (open, read, write, close) and commits every filesystem state to a Merkle vfsRootHash."),
      C("GPOSIX-1", 3, "MUST", "Syntax errors, undeclared variables, and filesystem violations fail deterministically with frozen codes GPOSIX-E01..GPOSIX-E12."),
      C("GPOSIX-1", 4, "MUST", "THE POSIX TWIN PROOF: compiled C99 programs running on the golden AISC-1 Machine match the reference C99 AST evaluator bit-for-bit on exitCode, stdout, and vfsRootHash."),
    ],
  },
  {
    id: "GEDGE-1",
    title: "GEDGE — Zero-Install Edge Micro-VM, Live Die Migration & <gsic-chip> Cartridge",
    kind: "protocol",
    version: "1.0",
    status: "RATIFIED",
    ratifiedIn: 28,
    doc: "docs/VISHWA-GEDGE1.md",
    summary:
      "Phase II Crown (VISHWA): content-addressed live die migration capsules (.gedge.json), WebSerial/WebBluetooth/MQTT hardware bridge frames (GEDGE-1/IO), universal <gsic-chip> Web Component cartridges, and the Edge Migration Twin Proof.",
    clauses: [
      C("GEDGE-1", 1, "MUST", "A running die can be suspended at any cycle into a sparse content-addressed EdgeMigrationCapsule (capsuleHash) and restored on any remote edge runtime; tampered capsules fail with GEDGE-E02."),
      C("GEDGE-1", 2, "MUST", "Physical GPIO pin and UART frames across WebSerial, WebBluetooth, and MQTT are notarized with cycleStamp and SHA-256 frameHash."),
      C("GEDGE-1", 3, "MUST", "Every edge capsule compiles into a self-contained <gsic-chip> HTML Custom Element snippet and a zero-dependency serverless Edge Worker handler."),
      C("GEDGE-1", 4, "MUST", "THE VISHWA EDGE MIGRATION TWIN PROOF: suspending a live die mid-run, migrating its GEDGE-1 capsule, and resuming to completion produces the exact same stateHash, CYCLE, EREG, registers, pins, and UART output as an uninterrupted run."),
    ],
  },
];

export const SPEC_BY_ID: Record<string, RatifiedSpec> = Object.fromEntries(
  SPECS.map((s) => [s.id, s])
);

/** All clauses of the corpus, in registry order. */
export const ALL_CLAUSES: SpecClause[] = SPECS.flatMap((s) => s.clauses);

export function clauseById(id: string): SpecClause | undefined {
  return ALL_CLAUSES.find((c) => c.id === id);
}

export function specById(id: string): RatifiedSpec | undefined {
  return SPEC_BY_ID[id];
}

/**
 * The canonical corpus text — the identity of the law. Every spec, every
 * clause, in registry order. specCorpusHash folds it: change ANY letter
 * of ANY clause and the hash of the law changes.
 */
export function specCorpus(): string {
  return (
    SPECS.map((s) => {
      const head = `spec ${s.id} v${s.version} ${s.status} (iteration ${s.ratifiedIn}) — ${s.title}`;
      const body = s.clauses.map((c) => `  ${c.id} ${c.level}: ${c.text}`).join("\n");
      return head + "\n" + body;
    }).join("\n\n")
  );
}

export function specCorpusHash(): string {
  return sha256Hex(GSB_HASH_DOMAIN + "|CORPUS|" + specCorpus());
}

/* ========================================================================== *
 *  PART 4 · The conformance suite (GCONF-1)
 * ========================================================================== */

/* ------------------------- the adapter protocol --------------------------- */

/** What one assembly returned. */
export interface TargetAsm {
  ok: boolean;
  /** 32-bit words as 8-char lowercase hex — the frozen wire shape. */
  image?: string[];
  entry?: number;
  errors?: string[];
}

/** The frozen run record — the CROSS-LANGUAGE TWIN CONTRACT shape (Iteration 19). */
export interface TargetRun {
  ok: boolean;
  state?: string;
  exit?: number | null;
  cycles?: number;
  ereg?: number;
  retired?: number;
  tx?: string;
  regs?: number[];
  pinsOut?: number;
  fault?: string | null;
}

export interface TargetWorld {
  feed?: string;
  pins?: Array<[number, boolean]>;
}

/** What one artifact verification returned. */
export interface TargetVerify {
  ok: boolean;
  /** Content-addressed artifact id, e.g. "PRAGATI-GSL@b2fcc9c5". */
  id?: string;
  error?: string;
}

/**
 * THE ADAPTER PROTOCOL — the whole portability of the suite lives here.
 * Any implementation of AISC-1 that can (1) assemble GASM text, (2) run
 * it with world inputs and (3) optionally verify GAF-1 artifacts can be
 * certified. The suite asks NOTHING else of the candidate — not a
 * language, not a process, not a repo. The TypeScript reference, the
 * Python SDK and any third-party core sit behind the same three calls.
 */
export interface ConformanceTarget {
  /** Human name shown on the certificate. */
  name: string;
  /** Short implementation stamp (version string of the candidate). */
  impl: string;
  assemble(src: string): TargetAsm;
  run(src: string, world?: TargetWorld): TargetRun;
  /** Optional capability — present ⇒ the L2-ARTIFACTS checks run. */
  verifyArtifact?(text: string): TargetVerify;
}

/* ------------------------- the frozen fixtures ----------------------------- */

/**
 * The suite's test vectors are part of the standard. The four twin-contract
 * programs are the same frozen fixtures the Iteration 19 SDKs proved
 * bit-exact across TypeScript, Python, C and Rust — carrying their frozen
 * measured values (cycles / nJ / retired / tx / exit) into the suite.
 */
export const SUITE_FIXTURES = {
  add2: {
    source: `; GSIC-21 conformance fixture · add2 (the frozen twin contract)
.org 0
  LDI  R1, 1975
  LDI  R2, 2021
  ADD  R3, R1, R2
  LDI  R4, 512
  ST   [R4, 0], R3
  MOV  R1, R3
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  HALT 0
print_dec:
  LDI  R5, 10
  LDI  R2, 0
pd_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`,
    cycles: 130,
    ereg: 162,
    retired: 63,
    tx: "3996\n",
    exit: 0,
  },
  aisc: {
    source: `; GSIC-21 conformance fixture · aisc (XINS SENS/CRC8/PACK on PRAGATI)
.org 0
  LDI  R2, 100
  XINS 1, R1, R0, R2
  CALL print_dec
  LDI  R7, ' '
  TXP  R7
  LDI  R8, 0
  LDI  R2, 'G'
  XINS 0, R8, R8, R2
  LDI  R2, 'S'
  XINS 0, R8, R8, R2
  LDI  R2, 'I'
  XINS 0, R8, R8, R2
  LDI  R2, 'C'
  XINS 0, R8, R8, R2
  MOV  R1, R8
  CALL print_dec
  LDI  R7, ' '
  TXP  R7
  LDI  R2, 0x1234
  LDI  R3, 0x5678
  XINS 2, R1, R2, R3
  LDI  R4, 0x400
  ST   [R4, 0], R1
  HALT 0
print_dec:
  LDI  R5, 10
  LDI  R2, 0
pd_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`,
    cycles: 180,
    ereg: 225,
    retired: 94,
    tx: "36 116 ",
    exit: 0,
  },
  cycles: {
    source: `; GSIC-21 conformance fixture · cycles (CYCLE/EREG as architectural state)
.org 0
  RDCY R1
  LDI  R3, 100
l:
  DEC  R3
  JNZ  l
  RDCY R2
  SUB  R4, R2, R1
  MOV  R1, R4
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  RDER R5
  MOV  R1, R5
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  HALT 0
print_dec:
  LDI  R5, 10
  LDI  R2, 0
pd_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`,
    cycles: 396,
    ereg: 444,
    retired: 296,
    tx: "202\n323\n",
    exit: 0,
  },
  echo: {
    source: `; GSIC-21 conformance fixture · echo (the world-fed daemon)
.org 0
loop:
  RXP  R1
  JZ   loop
  TXP  R1
  JMP  loop
`,
    feed: "GSIC",
  },
} as const;

/**
 * The L2 artifact fixture: the shipped PRAGATI-GSL .gsa, byte-for-byte.
 * (Injected from chips/ at module load — see below; the battery proves the
 * embedded bytes equal the shipped file, so the standard cannot drift.)
 */
const ARTIFACT_FIXTURE_RAW = "{\"gsa\":{\"format\":\"GAF-1\",\"tool\":\"GSIC-21 FABRIC 1.0\",\"authors\":[\"Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)\",\"Z.AI\"],\"license\":\"Apache-2.0\",\"created\":\"2026-11-01T00:00:00.000Z\"},\"chip\":{\"name\":\"PRAGATI-GSL\",\"version\":\"1.0.0\",\"vendor\":\"GSIC Community\",\"desc\":\"The reference chip, re-expressed in GSL itself \u2014 same three extensions (CRC8, SENS, PACK), same bit-exact behavior. Proof that GSL can describe its own reference silicon.\",\"pinsInCount\":32,\"pinsOutCount\":32,\"banksIn\":[{\"name\":\"world\",\"count\":32}],\"banksOut\":[{\"name\":\"world\",\"count\":32}],\"memWords\":16384,\"regs\":[{\"name\":\"sens_seed\",\"width\":32,\"init\":784929191}],\"xins\":[{\"name\":\"CRC8\",\"slot\":0,\"operands\":[\"rd\",\"rs\",\"rt\"],\"cycles\":1,\"energy\":2,\"doc\":\"One-cycle CRC-8 (reflected, poly 0x8C): fold byte rt into running CRC rs.\"},{\"name\":\"SENS\",\"slot\":1,\"operands\":[\"rd\",\"rs\",\"rt\"],\"cycles\":2,\"energy\":3,\"doc\":\"Deterministic synthetic sensor sample (LCG). rt selects the range; rt = 0 gives 0..1023.\"},{\"name\":\"PACK\",\"slot\":2,\"operands\":[\"rd\",\"rs\",\"rt\"],\"cycles\":1,\"energy\":1,\"doc\":\"Pack two 16-bit halves into one 32-bit word.\"}]},\"source\":\"/*\\n * PRAGATI-GSL \u2014 the PRAGATI-G1 reference chip, written in GSL.\\n * Bit-exact twin of the Iteration-1 TypeScript definition.\\n */\\nchip PRAGATI-GSL {\\n    version \\\"1.0.0\\\"\\n    vendor  \\\"GSIC Community\\\"\\n    desc    \\\"The reference chip, re-expressed in GSL itself \u2014 same three extensions (CRC8, SENS, PACK), same bit-exact behavior. Proof that GSL can describe its own reference silicon.\\\"\\n\\n    core AISC1\\n\\n    pins {\\n        in  world[32]     // IN0..IN31  \u2014 the world speaks\\n        out world[32]     // OUT0..OUT31 \u2014 the chip answers\\n    }\\n\\n    mem { ram 16384 words }\\n\\n    regs {\\n        sens_seed : u32 = 0x2EC911A7;   // deterministic sensor LCG state\\n    }\\n\\n    xins {\\n        CRC8 rd, rs, rt cycles 1 energy 2\\n            \\\"One-cycle CRC-8 (reflected, poly 0x8C): fold byte rt into running CRC rs.\\\"\\n        {\\n            let c = rs & 0xFF;\\n            let b = rt & 0xFF;\\n            let i = 0;\\n            while (i < 8) {\\n                let mix = (c ^ b) & 1;\\n                c = c >>> 1;\\n                if (mix != 0) { c = c ^ 0x8C; }\\n                b = b >>> 1;\\n                i = i + 1;\\n            }\\n            rd = c & 0xFF;\\n        }\\n\\n        SENS rd, rs, rt cycles 2 energy 3\\n            \\\"Deterministic synthetic sensor sample (LCG). rt selects the range; rt = 0 gives 0..1023.\\\"\\n        {\\n            sens_seed = sens_seed * 1664525 + 1013904223;\\n            let raw = sens_seed >>> 16;\\n            let span = rt == 0 ? 1024 : rt;\\n            rd = raw % span;\\n        }\\n\\n        PACK rd, rs, rt cycles 1 energy 1\\n            \\\"Pack two 16-bit halves into one 32-bit word.\\\"\\n        {\\n            rd = ((rs & 0xFFFF) << 16) | (rt & 0xFFFF);\\n        }\\n    }\\n\\n    // self-certification \u2014 the proof this chip carries with it forever\\n    vectors {\\n        CRC8 (0x31, 0x47)  => 37;\\n        CRC8 (0, 0)        => 0;\\n        SENS (0, 100)      => 36;\\n        SENS (0, 0)        => 764;\\n        PACK (4660, 22136) => 305419896;\\n    }\\n}\",\"vectors\":[{\"ext\":\"CRC8\",\"slot\":0,\"rs\":49,\"rt\":71,\"expect\":37,\"expectFault\":false,\"line\":58},{\"ext\":\"CRC8\",\"slot\":0,\"rs\":0,\"rt\":0,\"expect\":0,\"expectFault\":false,\"line\":59},{\"ext\":\"SENS\",\"slot\":1,\"rs\":0,\"rt\":100,\"expect\":36,\"expectFault\":false,\"line\":60},{\"ext\":\"SENS\",\"slot\":1,\"rs\":0,\"rt\":0,\"expect\":764,\"expectFault\":false,\"line\":61},{\"ext\":\"PACK\",\"slot\":2,\"rs\":4660,\"rt\":22136,\"expect\":305419896,\"expectFault\":false,\"line\":62}],\"resources\":{\"process\":\"CLOUD-180\",\"areaMM2\":6.087,\"coreMM2\":1.2,\"sramMM2\":4,\"padsMM2\":0.512,\"xinsMM2\":0.36,\"regsMM2\":0.015,\"pinsIn\":32,\"pinsOut\":32,\"pinCount\":64,\"memWords\":16384,\"memKiB\":64,\"extensions\":3,\"regs\":1,\"avgLatency\":1.33,\"avgOpEnergy\":2,\"energyClass\":\"A++\",\"complexity\":57,\"gslLines\":64},\"lint\":[{\"severity\":\"info\",\"code\":\"F004\",\"message\":\"Largest cloud die (16384 words / 64 KiB) selected.\"},{\"severity\":\"info\",\"code\":\"F009\",\"message\":\"64 lines of GSL \u00b7 3 extensions \u00b7 1 chip registers \u00b7 5 vectors.\"}],\"lineage\":{\"parent\":null,\"note\":\"Fork lineage \u2014 the artifact this chip was edited from. Recorded outside the content hash.\"},\"integrity\":{\"algorithm\":\"gsic-sha256-v1\",\"payloadHash\":\"b2fcc9c581056eadafbacf7c7781b012087eba82ac3802d052ffe16d98221256\",\"artifactId\":\"PRAGATI-GSL@b2fcc9c5\"}}";
export const ARTIFACT_FIXTURE: string = ARTIFACT_FIXTURE_RAW;
/** The content-addressed id every conformant verifier must derive. */
export const ARTIFACT_FIXTURE_ID = "PRAGATI-GSL@b2fcc9c5";

/* --------------------------- the checks ----------------------------------- */

export interface ConformanceResult {
  id: string;
  level: ConformanceLevel;
  clause: string;
  name: string;
  pass: boolean;
  detail?: string;
}

export interface ConformanceCheck {
  id: string;
  level: ConformanceLevel;
  /** Spec clause this check enforces. */
  clause: string;
  name: string;
  run: (t: ConformanceTarget) => { pass: boolean; detail?: string };
}

const ok = (pass: boolean, detail?: string): { pass: boolean; detail?: string } => ({ pass, detail });
const eq = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Run one program and expect a clean halt — the suite's workhorse. */
function mustRun(t: ConformanceTarget, src: string, world?: TargetWorld): { r: TargetRun; pass: boolean; detail: string } {
  const r = t.run(src, world);
  if (!r.ok || r.state !== "halted") {
    return { r, pass: false, detail: `expected a clean halt, got ${r.ok ? r.state : "unrunnable"}` };
  }
  return { r, pass: true, detail: "" };
}

/** A check body that asserts a register value after a clean halt. */
function regCheck(
  src: string,
  reg: number,
  want: number,
  name: string,
  clause: string,
  world?: TargetWorld
): ConformanceCheck {
  return {
    id: "",
    level: "L1-CORE",
    clause,
    name,
    run: (t) => {
      const { r, pass, detail } = mustRun(t, src, world);
      if (!pass) return ok(false, detail);
      const got = r.regs?.[reg];
      return got === want ? ok(true) : ok(false, `R${reg} = ${got}, want ${want}`);
    },
  };
}

/**
 * The GCONF-1 checks. 46 × L1-CORE (AISC-1 — the ISA is the law) and
 * 6 × L2-ARTIFACTS (GAF-1 — the artifact proves itself). Every check is
 * a pure function of the target: no clocks, no randomness, no favorites.
 */
const CHECKS: Array<Omit<ConformanceCheck, "id"> & { id?: string }> = [
  /* ---- L1 CORE · the assembler (AISC-1 §4) ---- */
  {
    level: "L1-CORE", clause: "AISC-1/C1", name: "a minimal program assembles and halts with exit 0",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, "LDI R1, 1\nHALT 0");
      return pass && r.exit === 0 ? ok(true) : ok(false, detail || `exit ${r.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C6", name: "HALT carries its immediate as the exit code",
    run: (t) => {
      const r = t.run("HALT 7");
      return r.ok && r.state === "halted" && r.exit === 7 ? ok(true) : ok(false, `exit ${r.exit}, state ${r.state}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C1", name: "the image is a flat array of 32-bit hex words",
    run: (t) => {
      const a = t.assemble("LDI R1, 1\nHALT 0");
      if (!a.ok || !a.image || a.image.length !== 2) return ok(false, `image ${a.image?.length ?? 0} words, ok=${a.ok}`);
      return a.image.every((w) => /^[0-9a-f]{8}$/.test(w)) ? ok(true) : ok(false, `non-word entry: ${a.image[0]}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C1", name: "execution begins at entry (default address 0)",
    run: (t) => {
      const a = t.assemble("LDI R1, 5\nHALT 0");
      const r = t.run("LDI R1, 5\nHALT 0");
      if (!a.ok || !r.ok) return ok(false, "assemble/run failed");
      return (a.entry ?? 0) === 0 && r.regs?.[1] === 5 ? ok(true) : ok(false, `entry ${a.entry}, R1 ${r.regs?.[1]}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "labels resolve to word addresses (a backward loop counts)",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, "LDI R1, 0\nLDI R2, 5\nloop: ADDI R1, R1, 1\nDEC R2\nJNZ loop\nHALT 0");
      if (!pass) return ok(false, detail);
      return r.regs?.[1] === 5 ? ok(true) : ok(false, `R1 = ${r.regs?.[1]}, want 5`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: ".WORD emits data a program can load",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, "JMP main\ndata: .WORD 4242\nmain: LDI R1, data\nLD R2, [R1, 0]\nHALT 0");
      if (!pass) return ok(false, detail);
      return r.regs?.[2] === 4242 ? ok(true) : ok(false, `R2 = ${r.regs?.[2]}, want 4242`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "LDI sign-extends 16-bit immediates",
    run: (t) => { const { r, pass, detail } = mustRun(t, "LDI R1, -5\nHALT 0"); return pass && r.regs?.[1] === -5 ? ok(true) : ok(false, detail || `R1 = ${r.regs?.[1]}`); },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "LDI+LDIH build 32-bit constants",
    run: (t) => { const { r, pass, detail } = mustRun(t, "LDI R2, 0x5678\nLDIH R2, 0x1234\nHALT 0"); return pass && r.regs?.[2] === 0x12345678 ? ok(true) : ok(false, detail || `R2 = ${r.regs?.[2]}`); },
  },
  regCheck("LDI R1, 42\nMOV R2, R1\nHALT 0", 2, 42, "MOV copies registers", "AISC-1/C2"),
  regCheck("LDI R1, 1975\nLDI R2, 2021\nADD R3, R1, R2\nHALT 0", 3, 3996, "ADD adds (1975 + 2021 = 3996)", "AISC-1/C3"),
  regCheck("LDI R1, 0xFFFF\nLDIH R1, 0x7FFF\nLDI R2, 1\nADD R3, R1, R2\nHALT 0", 3, -2147483648, "int32 wraparound: 0x7FFFFFFF + 1 = INT32_MIN", "AISC-1/C3"),
  regCheck("LDI R1, 2021\nLDI R2, 1975\nSUB R3, R1, R2\nHALT 0", 3, 46, "SUB subtracts (2021 - 1975 = 46)", "AISC-1/C3"),
  regCheck("LDI R1, 0x86A0\nLDIH R1, 0x0001\nMOV R2, R1\nMUL R3, R1, R2\nHALT 0", 3, 1410065408, "MUL keeps the low 32 bits (100000² mod 2³²)", "AISC-1/C3"),
  regCheck("LDI R1, -7\nLDI R2, 2\nDIV R3, R1, R2\nHALT 0", 3, -3, "DIV truncates toward zero (-7 / 2 = -3)", "AISC-1/C3"),
  {
    level: "L1-CORE", clause: "AISC-1/C4", name: "DIV by zero faults the machine",
    run: (t) => {
      const r = t.run("LDI R1, 7\nLDI R2, 0\nDIV R3, R1, R2\nHALT 0");
      return r.ok && r.state === "fault" && r.exit === null ? ok(true) : ok(false, `state ${r.state}, exit ${r.exit}`);
    },
  },
  regCheck("LDI R1, 7\nLDI R2, 3\nMOD R3, R1, R2\nHALT 0", 3, 1, "MOD computes the remainder (7 mod 3 = 1)", "AISC-1/C3"),
  regCheck("LDI R1, 41\nINC R1\nINC R1\nDEC R1\nHALT 0", 1, 42, "INC / DEC count", "AISC-1/C2"),
  regCheck("LDI R1, 42\nNEG R2, R1\nHALT 0", 2, -42, "NEG negates", "AISC-1/C2"),
  regCheck("LDI R1, -42\nABS R2, R1\nHALT 0", 2, 42, "ABS takes the absolute value", "AISC-1/C2"),
  regCheck("LDI R1, 0b1100\nLDI R2, 0b1010\nAND R3, R1, R2\nOR R4, R1, R2\nXOR R5, R1, R2\nHALT 0", 3, 0b1000, "AND / OR / XOR — the AND verdict", "AISC-1/C2"),
  regCheck("LDI R1, 0\nNOT R2, R1\nHALT 0", 2, -1, "NOT inverts (~0 = -1)", "AISC-1/C2"),
  regCheck("LDI R1, -8\nLDI R2, 1\nSHR R3, R1, R2\nHALT 0", 3, 2147483644, "SHR shifts logical (zero-fill): -8 >> 1 = 0x7FFFFFFC", "AISC-1/C2"),
  regCheck("LDI R1, -8\nLDI R2, 1\nSAR R3, R1, R2\nHALT 0", 3, -4, "SAR shifts arithmetic (sign-fill): -8 >> 1 = -4", "AISC-1/C2"),
  regCheck("LDI R1, 1\nLDIH R1, 0x8000\nLDI R2, 1\nROL R3, R1, R2\nHALT 0", 3, 3, "ROL rotates left through the ends (0x80000001 → 3)", "AISC-1/C2"),
  regCheck("LDI R1, 1\nLDIH R1, 0x8000\nLDI R2, 1\nROR R3, R1, R2\nHALT 0", 3, -1073741824, "ROR rotates right (0x80000001 → 0xC0000000)", "AISC-1/C2"),
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "CMP + JZ / JNZ branch on equality",
    run: (t) => {
      const a = t.run("LDI R1, 5\nLDI R2, 5\nCMP R1, R2\nJZ good\nHALT 9\ngood: HALT 1");
      const b = t.run("LDI R1, 5\nLDI R2, 6\nCMP R1, R2\nJNZ good\nHALT 9\ngood: HALT 1");
      return a.exit === 1 && b.exit === 1 ? ok(true) : ok(false, `JZ exit ${a.exit}, JNZ exit ${b.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "the signed branch family JGT / JLT / JGE / JLE",
    run: (t) => {
      const gt = t.run("LDI R1, 5\nLDI R2, -3\nCMP R1, R2\nJGT good\nHALT 9\ngood: HALT 1");
      const lt = t.run("LDI R1, -3\nLDI R2, 5\nCMP R1, R2\nJLT good\nHALT 9\ngood: HALT 1");
      const ge = t.run("LDI R1, 5\nLDI R2, 5\nCMP R1, R2\nJGE good\nHALT 9\ngood: HALT 1");
      const le = t.run("LDI R1, 5\nLDI R2, 5\nCMP R1, R2\nJLE good\nHALT 9\ngood: HALT 1");
      return gt.exit === 1 && lt.exit === 1 && ge.exit === 1 && le.exit === 1
        ? ok(true)
        : ok(false, `JGT ${gt.exit} JLT ${lt.exit} JGE ${ge.exit} JLE ${le.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "the carry branches JCN / JNC honor unsigned carry",
    run: (t) => {
      const c = t.run("LDI R1, 0xFFFF\nLDIH R1, 0xFFFF\nLDI R2, 1\nADD R3, R1, R2\nJCN good\nHALT 9\ngood: HALT 1");
      const nc = t.run("LDI R1, 1\nLDI R2, 1\nADD R3, R1, R2\nJNC good\nHALT 9\ngood: HALT 1");
      return c.exit === 1 && nc.exit === 1 ? ok(true) : ok(false, `JCN ${c.exit}, JNC ${nc.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "CALL / RET nest through the stack (LR saved and restored)",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, "CALL f\nHALT 0\nf: PSH R14\nCALL g\nPOP R14\nRET\ng: LDI R1, 55\nRET");
      if (!pass) return ok(false, detail);
      return r.regs?.[1] === 55 ? ok(true) : ok(false, `R1 = ${r.regs?.[1]}, want 55`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "PSH / POP are LIFO across the stack",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, "LDI R1, 11\nPSH R1\nLDI R1, 22\nPSH R1\nPOP R2\nPOP R3\nHALT 0");
      if (!pass) return ok(false, detail);
      return r.regs?.[2] === 22 && r.regs?.[3] === 11 ? ok(true) : ok(false, `R2 ${r.regs?.[2]} R3 ${r.regs?.[3]} (want 22, 11)`);
    },
  },
  regCheck("LDI R1, 100\nLDI R2, 777\nST [R1, 5], R2\nLD R3, [R1, 5]\nHALT 0", 3, 777, "LD / ST address memory through base + offset", "AISC-1/C1"),
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "TXP speaks to the UART journal",
    run: (t) => {
      const r = t.run("LDI R1, 72\nTXP R1\nLDI R1, 105\nTXP R1\nHALT 0");
      return r.ok && r.tx === "Hi" ? ok(true) : ok(false, `tx ${JSON.stringify(r.tx)}, want "Hi"`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "RXP receives what the world fed",
    run: (t) => {
      const r = t.run("RXP R1\nRXP R2\nHALT 0", { feed: "hi" });
      return r.ok && r.regs?.[1] === 104 && r.regs?.[2] === 105 ? ok(true) : ok(false, `R1 ${r.regs?.[1]} R2 ${r.regs?.[2]} (want 104, 105)`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "RXP on an empty stream sets Z (non-blocking poll)",
    run: (t) => {
      const r = t.run("RXP R1\nJZ empty\nHALT 9\nempty: HALT 1");
      return r.ok && r.exit === 1 ? ok(true) : ok(false, `exit ${r.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "PINR samples a world input pin (on and off)",
    run: (t) => {
      const on = t.run("PINR R1, 3\nHALT 0", { pins: [[3, true]] });
      const off = t.run("PINR R1, 3\nHALT 0", { pins: [[3, false]] });
      return on.ok && off.ok && on.regs?.[1] === 1 && off.regs?.[1] === 0
        ? ok(true)
        : ok(false, `on ${on.regs?.[1]}, off ${off.regs?.[1]}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "PINW drives one output pin",
    run: (t) => {
      const r = t.run("LDI R1, 1\nPINW R1, 7\nHALT 0");
      return r.ok && r.pinsOut === 128 ? ok(true) : ok(false, `pinsOut ${r.pinsOut}, want 128`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "PINRB / PINWB move whole pin bank images",
    run: (t) => {
      const b = t.run("PINRB R1\nHALT 0", { pins: [[0, true], [5, true]] });
      const w = t.run("LDI R1, 5\nPINWB R1\nHALT 0");
      return b.ok && w.ok && b.regs?.[1] === 33 && w.pinsOut === 5
        ? ok(true)
        : ok(false, `bank ${b.regs?.[1]} (want 33), drive ${w.pinsOut} (want 5)`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C6", name: "the declared costs are honored (LDI×2 + MUL + HALT = 6 cycles / 8 nJ)",
    run: (t) => {
      const r = t.run("LDI R1, 3\nLDI R2, 4\nMUL R3, R1, R2\nHALT 0");
      return r.ok && r.cycles === 6 && r.ereg === 8 ? ok(true) : ok(false, `${r.cycles} cycles / ${r.ereg} nJ (want 6 / 8)`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C2", name: "the declared costs are honored (DIV = 8 cycles / 12 nJ)",
    run: (t) => {
      const r = t.run("LDI R1, 7\nLDI R2, 2\nDIV R3, R1, R2\nHALT 0");
      return r.ok && r.cycles === 11 && r.ereg === 15 ? ok(true) : ok(false, `${r.cycles} cycles / ${r.ereg} nJ (want 11 / 15)`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C6", name: "RDCY / RDER expose the architectural counters",
    run: (t) => {
      const { r, pass, detail } = mustRun(t, SUITE_FIXTURES.cycles.source);
      if (!pass) return ok(false, detail);
      return r.cycles === SUITE_FIXTURES.cycles.cycles && r.ereg === SUITE_FIXTURES.cycles.ereg && r.tx === SUITE_FIXTURES.cycles.tx
        ? ok(true)
        : ok(false, `${r.cycles} cycles / ${r.ereg} nJ / tx ${JSON.stringify(r.tx)}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C8", name: "DETERMINISM: same program + same world, run twice — identical state",
    run: (t) => {
      const a = t.run(SUITE_FIXTURES.add2.source, { feed: "GSIC", pins: [[3, true]] });
      const b = t.run(SUITE_FIXTURES.add2.source, { feed: "GSIC", pins: [[3, true]] });
      return eq(a, b) ? ok(true) : ok(false, "two runs of the same world diverged");
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C8", name: "the frozen twin contract · add2 — 130 cycles / 162 nJ / 63 retired / tx 3996",
    run: (t) => {
      const r = t.run(SUITE_FIXTURES.add2.source);
      return r.ok && r.cycles === 130 && r.ereg === 162 && r.retired === 63 && r.tx === "3996\n" && r.exit === 0 && r.state === "halted"
        ? ok(true)
        : ok(false, `${r.cycles} cycles / ${r.ereg} nJ / ${r.retired} retired / tx ${JSON.stringify(r.tx)} / exit ${r.exit}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C9", name: "the frozen twin contract · aisc — XINS SENS/CRC8/PACK, 180 cycles / 225 nJ",
    run: (t) => {
      const r = t.run(SUITE_FIXTURES.aisc.source);
      return r.ok && r.cycles === 180 && r.ereg === 225 && r.retired === 94 && r.tx === "36 116 " && r.exit === 0
        ? ok(true)
        : ok(false, `${r.cycles} cycles / ${r.ereg} nJ / ${r.retired} retired / tx ${JSON.stringify(r.tx)}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C8", name: "the frozen twin contract · cycles — 396 cycles / 444 nJ / tx 202,323",
    run: (t) => {
      const r = t.run(SUITE_FIXTURES.cycles.source);
      return r.ok && r.cycles === 396 && r.ereg === 444 && r.retired === 296 && r.tx === "202\n323\n" && r.exit === 0
        ? ok(true)
        : ok(false, `${r.cycles} cycles / ${r.ereg} nJ / tx ${JSON.stringify(r.tx)}`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C7", name: "the frozen twin contract · echo — the world-fed daemon answers honestly",
    run: (t) => {
      const r = t.run(SUITE_FIXTURES.echo.source, { feed: SUITE_FIXTURES.echo.feed });
      const s = t.run(SUITE_FIXTURES.echo.source, { feed: SUITE_FIXTURES.echo.feed });
      if (!r.ok || !s.ok) return ok(false, "the daemon would not run");
      return r.tx === "GSIC" && eq(r, s) ? ok(true) : ok(false, `tx ${JSON.stringify(r.tx)} (want "GSIC")`);
    },
  },
  {
    level: "L1-CORE", clause: "AISC-1/C5", name: "an illegal opcode faults the machine",
    run: (t) => {
      const r = t.run(".org 0\n.WORD 0x00000000");
      return r.ok && r.state === "fault" ? ok(true) : ok(false, `state ${r.state}`);
    },
  },
];

/* ---- L2 ARTIFACTS · GAF-1 (the artifact proves itself) ---- */

const ART_PREFIX = "L2-ARTIFACTS";

CHECKS.push(
  {
    level: ART_PREFIX, clause: "GAF-1/C1", name: "a GAF-1 artifact parses and proves itself",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const v = t.verifyArtifact(ARTIFACT_FIXTURE);
      return v.ok ? ok(true) : ok(false, v.error ?? "verification failed");
    },
  },
  {
    level: ART_PREFIX, clause: "GAF-1/C2", name: "IDENTITY IS CONTENT: same bytes, same id — twice, forever",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const a = t.verifyArtifact(ARTIFACT_FIXTURE);
      const b = t.verifyArtifact(ARTIFACT_FIXTURE);
      return a.ok && b.ok && a.id === b.id ? ok(true) : ok(false, `${a.id ?? "?"} vs ${b.id ?? "?"}`);
    },
  },
  {
    level: ART_PREFIX, clause: "GAF-1/C2", name: "the id is the content-addressed NAME@hash8",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const v = t.verifyArtifact(ARTIFACT_FIXTURE);
      return v.ok && v.id === ARTIFACT_FIXTURE_ID ? ok(true) : ok(false, `id ${v.id}, want ${ARTIFACT_FIXTURE_ID}`);
    },
  },
  {
    level: ART_PREFIX, clause: "GAF-1/C3", name: "a tampered payload cannot prove itself",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const tampered = ARTIFACT_FIXTURE.replace("PRAGATI-GSL", "PRAGATI-XXL");
      const v = t.verifyArtifact(tampered);
      return !v.ok ? ok(true) : ok(false, "a tampered artifact verified clean — integrity is broken");
    },
  },
  {
    level: ART_PREFIX, clause: "GAF-1/C3", name: "a missing integrity block is rejected",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const raw = JSON.parse(ARTIFACT_FIXTURE) as Record<string, unknown>;
      delete raw.integrity;
      const v = t.verifyArtifact(JSON.stringify(raw));
      return !v.ok ? ok(true) : ok(false, "an artifact without integrity verified clean");
    },
  },
  {
    level: ART_PREFIX, clause: "GAF-1/C1", name: "a foreign format stamp is rejected",
    run: (t) => {
      if (!t.verifyArtifact) return ok(false, "the target cannot verify artifacts");
      const raw = JSON.parse(ARTIFACT_FIXTURE) as { gsa: Record<string, string> };
      raw.gsa.format = "SOMEONE-ELSES-FORMAT";
      const v = t.verifyArtifact(JSON.stringify(raw));
      return !v.ok ? ok(true) : ok(false, "a foreign format was admitted as GAF-1");
    },
  }
);

/** The frozen check list — ids assigned in order (CORE-01.., ART-01..). */
export const CONFORMANCE_CHECKS: ConformanceCheck[] = (() => {
  let core = 0;
  let art = 0;
  return CHECKS.map((c) => {
    const id = c.level === "L1-CORE" ? `CORE-${String(++core).padStart(2, "0")}` : `ART-${String(++art).padStart(2, "0")}`;
    return { ...c, id } as ConformanceCheck;
  });
})();

export const CHECK_BY_ID: Record<string, ConformanceCheck> = Object.fromEntries(
  CONFORMANCE_CHECKS.map((c) => [c.id, c])
);

export const CORE_CHECK_COUNT = CONFORMANCE_CHECKS.filter((c) => c.level === "L1-CORE").length;
export const ART_CHECK_COUNT = CONFORMANCE_CHECKS.filter((c) => c.level === "L2-ARTIFACTS").length;

/* -------------------- the TypeScript reference target ---------------------- */

/**
 * The reference implementation behind the adapter — the same assemble() +
 * Machine the whole platform runs on. The reference is a candidate like
 * any other: the suite has no favorite child.
 */
export function tsReferenceTarget(): ConformanceTarget {
  const chip = getBuiltinChip("pragati");
  return {
    name: "gsic21-typescript (the reference)",
    impl: "GSIC-21 TypeScript reference",
    assemble(src) {
      const m = new Machine(chip);
      const a = assemble(src, m.ext_names);
      return a.ok
        ? { ok: true, image: a.image.map((w) => (w >>> 0).toString(16).padStart(8, "0")), entry: a.entryAddr }
        : { ok: false, errors: a.errors.map((e) => `line ${e.line}: ${e.message}`) };
    },
    run(src, world) {
      const m = new Machine(chip);
      const a = assemble(src, m.ext_names);
      if (!a.ok) return { ok: false };
      m.load(a.image, a.entryAddr);
      if (world?.feed) m.feedRx(world.feed);
      for (const [i, v] of world?.pins ?? []) m.setPin(i, v);
      m.runBatch(GSB_RUN_CAP);
      const snap = m.snapshot();
      return {
        ok: true,
        state: snap.state,
        exit: snap.exitCode,
        cycles: snap.cycle,
        ereg: Math.round(snap.ereg * 100) / 100,
        retired: snap.instrRetired,
        tx: String.fromCharCode(...m.drainTx()),
        regs: snap.regs,
        pinsOut: snap.pinsOut,
        fault: snap.fault,
      };
    },
    verifyArtifact(text) {
      const p = parseArtifact(text);
      if (!p.ok || !p.artifact) return { ok: false, error: p.error };
      const cert = certifyArtifact(p.artifact as GafArtifact);
      if (!cert.integrityOk) return { ok: false, error: "payloadHash mismatch — the bytes and the claim disagree" };
      if (!cert.certified) return { ok: false, error: "embedded self-certification vectors failed on a fresh machine" };
      return { ok: true, id: cert.artifactId };
    },
  };
}

/* ------------------------- the runner + certificate ----------------------- */

export interface LevelVerdict {
  level: ConformanceLevel;
  passed: number;
  total: number;
  complete: boolean;
}

export interface ConformanceReport {
  target: string;
  impl: string;
  suite: string;
  results: ConformanceResult[];
  passed: number;
  total: number;
  levels: LevelVerdict[];
  /** Highest fully-passed level, or "NONE". */
  badge: string;
  conformanceHash: string;
}

/**
 * THE CERTIFICATE NEVER LIES: the hash covers the target identity, the
 * suite version and every verdict — nothing else. Same implementation +
 * same suite = same conformanceHash, forever. No dates, no signatories,
 * no trust: the verdicts are their own proof.
 */
export function conformanceHashOf(target: string, impl: string, results: ConformanceResult[]): string {
  return sha256Hex(
    GSB_HASH_DOMAIN +
      "|CONFORMANCE|" +
      target +
      "|" +
      impl +
      "|" +
      SUITE_VERSION +
      "|" +
      results.map((r) => `${r.id}:${r.pass ? 1 : 0}`).join(",")
  );
}

export function runConformance(
  target: ConformanceTarget,
  opts?: { levels?: ConformanceLevel[] }
): ConformanceReport {
  const wanted = opts?.levels ?? [...SUITE_LEVELS];
  const results: ConformanceResult[] = [];
  for (const c of CONFORMANCE_CHECKS) {
    if (!wanted.includes(c.level)) continue;
    let out: { pass: boolean; detail?: string };
    try {
      out = c.run(target);
    } catch (e) {
      out = { pass: false, detail: `threw: ${(e as Error).message}` };
    }
    results.push({ id: c.id, level: c.level, clause: c.clause, name: c.name, pass: out.pass, detail: out.detail });
  }
  const levels: LevelVerdict[] = wanted.map((lv) => {
    const rs = results.filter((r) => r.level === lv);
    return { level: lv, passed: rs.filter((r) => r.pass).length, total: rs.length, complete: rs.length > 0 && rs.every((r) => r.pass) };
  });
  const l1 = levels.find((l) => l.level === "L1-CORE");
  const l2 = levels.find((l) => l.level === "L2-ARTIFACTS");
  let badge = "NOT CONFORMANT";
  if (l1?.complete && l2?.complete) badge = "GSIC CONFORMANT · L1 CORE + L2 ARTIFACTS";
  else if (l1?.complete) badge = "GSIC CONFORMANT · L1 CORE";
  return {
    target: target.name,
    impl: target.impl,
    suite: SUITE_VERSION,
    results,
    passed: results.filter((r) => r.pass).length,
    total: results.length,
    levels,
    badge,
    conformanceHash: conformanceHashOf(target.name, target.impl, results),
  };
}

/** The conformance badge line, e.g. "GSIC CONFORMANT · L1 CORE + L2 ARTIFACTS". */
export function conformanceBadge(report: ConformanceReport): string {
  return report.badge;
}

/** An ASCII conformance certificate — deterministic, frameable, forge-proof. */
export function renderCertificate(report: ConformanceReport): string {
  const line = "-".repeat(66);
  const rows = report.levels
    .map((l) => `   ${l.level.padEnd(14)} : ${String(l.passed).padStart(2)}/${String(l.total).padStart(2)}  ${l.complete ? "COMPLETE" : "INCOMPLETE"}`)
    .join("\n");
  const h = report.conformanceHash;
  return [
    `+${line}+`,
    `|${"GSIC CONFORMANCE CERTIFICATE · GCONF-1".padStart(52).padEnd(66)}|`,
    `+${line}+`,
    `   implementation : ${report.target}`,
    `   stamp          : ${report.impl}`,
    `   suite          : ${report.suite} (${report.total} checks)`,
    `   verdict        : ${report.passed}/${report.total} PASS — ${report.badge}`,
    `   ${line}`,
    rows,
    `   ${line}`,
    `   conformanceHash: ${h.slice(0, 16)}…${h.slice(-8)}`,
    ``,
    `   THE CERTIFICATE NEVER LIES — same implementation + same suite`,
    `   = same hash, forever. No dates, no signatories, no trust:`,
    `   the verdicts are their own proof.`,
    `+${line}+`,
  ].join("\n");
}

/* ========================================================================== *
 *  PART 5 · The governance process — the standards body as a machine
 * ========================================================================== */

/* ------------------------------- members ----------------------------------- */

export interface GsbMember {
  id: string;
  name: string;
  role: "CHAIR" | "BOARD";
  /** Ed25519 public key, lowercase hex — the identity IS the key. */
  publicKey: string;
}

/**
 * The founding board. In the REFERENCE WORLD the member keys are derived
 * from canonical seeds so the founding ledger is reproducible (same seeds
 * = same keys = same signatures = same ledgerHash, forever — determinism
 * applies to governance too). A production deployment MUST hold its keys
 * outside the repo; its ledger will then honestly diverge from the
 * reference — different world, same law.
 */
function seedKeyPair(canonicalSeed: string): Ed25519KeyPair {
  const hex = sha256Hex(GSB_HASH_DOMAIN + "|SEED|" + canonicalSeed);
  const seedBytes = hexToBytes(hex.slice(0, 64))!;
  return ed25519Keygen(seedBytes);
}

function member(id: string, name: string, role: GsbMember["role"], canonicalSeed: string): GsbMember {
  return { id, name, role, publicKey: bytesToHex(seedKeyPair(canonicalSeed).publicKey) };
}

function foundingDomainSeed(memberId: string): string {
  const envKey = `GSIC_FOUNDING_KEY_SEED_${memberId}`;
  const fromEnv = typeof process !== "undefined" && process.env ? process.env[envKey] : undefined;
  return fromEnv && fromEnv.length > 0 ? fromEnv : ["BOARD", memberId, "2026", "FOUNDING"].join("-");
}

export const SOFTWARE_LICENSE = "Apache-2.0";
export const HARDWARE_RTL_LICENSE = "CERN-OHL-S-2.0 OR Apache-2.0";
export const GOVERNANCE_MODEL = "Founder -> Technical Steering Committee (TSC) · GitHub PR RFC Process (GOVERNANCE.md)";

export interface RatifiedRfcDoc {
  number: string;
  path: string;
  title: string;
  specs: string[];
  status: "TEMPLATE" | "RATIFIED";
}

export const RATIFIED_RFCS: RatifiedRfcDoc[] = [
  {
    number: "0000",
    path: "rfcs/0000-template.md",
    title: "Standard GSIC-21 RFC Template",
    specs: ["GSB-1"],
    status: "TEMPLATE",
  },
  {
    number: "0001",
    path: "rfcs/0001-aisc64-rv64x.md",
    title: "64-Bit RV64GC-X (AISC-64) Primary OS-Capable Architecture & Sv39/Sv48 MMU",
    specs: ["AISC-64", "GARCH-2", "GPOSIX-1"],
    status: "RATIFIED",
  },
  {
    number: "0002",
    path: "rfcs/0002-gsl-v2.md",
    title: "GSL v2 Dual-Lowering to IEEE 1800 SystemVerilog RTL & Cranelift JIT",
    specs: ["GSL-2", "GSY-1", "GFAB-2"],
    status: "RATIFIED",
  },
  {
    number: "0003",
    path: "rfcs/0003-gsp2-gbp2-split.md",
    title: "GSP-2 Binary Cloud Protocol, GBP-2 HMAC Hardware Bridge & GSIC-SPLIT",
    specs: ["GSP-2", "GBP-2", "GEDGE-1"],
    status: "RATIFIED",
  },
];

export const FOUNDING_BOARD: GsbMember[] = [
  member("SAIRAM", "Ginnela Someswara Sai Ram Prasad — Founder & TSC Chair", "CHAIR", foundingDomainSeed("SAIRAM")),
  member("TSC", "GSIC-21 Technical Steering Committee — Elected Community Representative, BOARD", "BOARD", foundingDomainSeed("TSC")),
];

/** The reference-world keypair of a seated TSC member (demo path — see above). */
export function foundingKeyOf(memberId: string): Ed25519KeyPair {
  const m = FOUNDING_BOARD.find((x) => x.id === memberId);
  if (!m) throw new GsbError("GSB-E02", `no seated member '${memberId}'`);
  return seedKeyPair(foundingDomainSeed(m.id));
}


/* ------------------------------ proposals ---------------------------------- */

export type GsbProposalType =
  | "SPEC-NEW"
  | "SPEC-REVISE"
  | "SPEC-FREEZE"
  | "BOARD-SEAT"
  | "PROCESS-CHANGE";

export type GsbProposalStatus = "DRAFT" | "IN-REVIEW" | "RATIFIED" | "WITHDRAWN";

export interface GsbReview {
  by: string;
  comment: string;
}

export interface GsbVote {
  by: string;
  approve: boolean;
  /** Ed25519 signature over the canonical vote message (hex). */
  sig: string;
}

export interface GsbProposal {
  id: string;
  title: string;
  type: GsbProposalType;
  /** Spec id this proposal targets (SPEC-* types). */
  spec: string | null;
  text: string;
  /** Declared invariants this proposal would touch — non-empty is UNCONSTITUTIONAL. */
  affects: string[];
  author: string;
  status: GsbProposalStatus;
  reviews: GsbReview[];
  votes: GsbVote[];
  proposalHash: string;
}

/** The canonical proposal text — the identity of the proposal (INV-4). */
export function canonicalProposal(p: Omit<GsbProposal, "status" | "reviews" | "votes" | "proposalHash">): string {
  return `proposal ${p.id} "${p.title}" type ${p.type}${p.spec ? ` spec ${p.spec}` : ""} by ${p.author}\naffects ${p.affects.length === 0 ? "none" : p.affects.join(",")}\n${p.text}`;
}

export function proposalHashOf(p: Omit<GsbProposal, "status" | "reviews" | "votes" | "proposalHash">): string {
  return sha256Hex(GSB_HASH_DOMAIN + "|PROPOSAL|" + canonicalProposal(p));
}

/** The canonical vote message a member signs (domain-separated). */
export function voteMessage(proposalId: string, by: string, approve: boolean): Uint8Array {
  return new TextEncoder().encode(`${GSB_VOTE_DOMAIN}|${proposalId}|${by}|${approve ? "APPROVE" : "REJECT"}`);
}

/** Sign a ballot with a member's keypair (the voter owns the key and the id). */
export function signBallot(memberId: string, kp: Ed25519KeyPair, proposalId: string, approve: boolean): string {
  return bytesToHex(ed25519Sign(kp, voteMessage(proposalId, memberId, approve)));
}

/* -------------------------------- ledger ----------------------------------- */

export type GsbEntryKind = "FOUND" | "PROPOSE" | "REVIEW" | "VOTE" | "RATIFY" | "WITHDRAW";

export interface GsbLedgerEntry {
  seq: number;
  kind: GsbEntryKind;
  actor: string;
  /** Proposal id (all kinds except FOUND). */
  proposal: string | null;
  /** Kind-specific canonical note (proposal hash, vote sig, review comment…). */
  note: string;
  prev: string;
  hash: string;
}

export interface GsbState {
  proposals: GsbProposal[];
  ledger: GsbLedgerEntry[];
  /** Hash of the last entry — the fold of the whole history. */
  ledgerHash: string;
}

function entryHash(e: Omit<GsbLedgerEntry, "hash">): string {
  return sha256Hex(
    GSB_HASH_DOMAIN +
      "|LEDGER|" +
      e.prev +
      "|" +
      e.seq +
      "|" +
      e.kind +
      "|" +
      e.actor +
      "|" +
      (e.proposal ?? "-") +
      "|" +
      e.note
  );
}

/** The genesis state: the constitution seated, the founding board seated. */
export function gsbGenesis(): GsbState {
  const note = `constitution ${constitutionHash().slice(0, 16)}… seated; board ${FOUNDING_BOARD.map((m) => m.id).join("+")} seated; corpus ${specCorpusHash().slice(0, 16)}… ratified`;
  const base: Omit<GsbLedgerEntry, "hash"> = {
    seq: 0,
    kind: "FOUND",
    actor: "gsb-genesis",
    proposal: null,
    note,
    prev: "0".repeat(64),
  };
  const entry: GsbLedgerEntry = { ...base, hash: entryHash(base) };
  return { proposals: [], ledger: [entry], ledgerHash: entry.hash };
}

/* ------------------------------ the reducer --------------------------------- */

export type GsbAction =
  | { kind: "PROPOSE"; id: string; title: string; type: GsbProposalType; spec?: string; text: string; affects: string[]; by: string }
  | { kind: "REVIEW"; proposal: string; by: string; comment: string }
  | { kind: "VOTE"; proposal: string; by: string; approve: boolean; sig: string }
  | { kind: "RATIFY"; proposal: string; by: string }
  | { kind: "WITHDRAW"; proposal: string; by: string };

export interface GsbContext {
  members: GsbMember[];
}

function clone(s: GsbState): GsbState {
  return {
    proposals: s.proposals.map((p) => ({ ...p, reviews: p.reviews.map((r) => ({ ...r })), votes: p.votes.map((v) => ({ ...v })) })),
    ledger: s.ledger.map((e) => ({ ...e })),
    ledgerHash: s.ledgerHash,
  };
}

function append(s: GsbState, kind: GsbEntryKind, actor: string, proposal: string | null, note: string): GsbState {
  const prev = s.ledger[s.ledger.length - 1];
  const base: Omit<GsbLedgerEntry, "hash"> = { seq: prev.seq + 1, kind, actor, proposal, note, prev: prev.hash };
  const entry: GsbLedgerEntry = { ...base, hash: entryHash(base) };
  s.ledger.push(entry);
  s.ledgerHash = entry.hash;
  return s;
}

function requireMember(ctx: GsbContext, id: string): GsbMember {
  const m = ctx.members.find((x) => x.id === id);
  if (!m) throw new GsbError("GSB-E02", `actor '${id}' is not a seated member of the board`);
  return m;
}

/**
 * THE STANDARDS PROCESS, as a pure reducer. Same genesis + same actions =
 * same ledger + same ledgerHash, forever. Every invalid action throws a
 * frozen-catalog GsbError; every valid action appends one ledger entry.
 */
export function gsbStep(state: GsbState, action: GsbAction, ctx: GsbContext): GsbState {
  const next = clone(state);
  if (next.ledger.length >= GSB_LIMITS.maxLedger) throw new GsbError("GSB-E01", "ledger is full");

  switch (action.kind) {
    case "PROPOSE": {
      requireMember(ctx, action.by);
      if (!/^[A-Z0-9][A-Z0-9-]{1,23}$/.test(action.id)) throw new GsbError("GSB-E03", `proposal id '${action.id}' is not UPPER-CASE letters/digits/dashes, 2-24 chars`);
      if (next.proposals.some((p) => p.id === action.id)) throw new GsbError("GSB-E04", `proposal '${action.id}' already exists — ids are forever`);
      const known: GsbProposalType[] = ["SPEC-NEW", "SPEC-REVISE", "SPEC-FREEZE", "BOARD-SEAT", "PROCESS-CHANGE"];
      if (!known.includes(action.type)) throw new GsbError("GSB-E05", `unknown proposal type '${action.type}'`);
      if (action.title.length < 2 || action.title.length > GSB_LIMITS.titleMax) throw new GsbError("GSB-E03", `title must be 2-${GSB_LIMITS.titleMax} chars`);
      if (action.text.length < 2 || action.text.length > GSB_LIMITS.textMax) throw new GsbError("GSB-E03", `text must be 2-${GSB_LIMITS.textMax} chars`);
      /* THE CONSTITUTIONAL GATE — no amendment path exists. */
      const bad = action.affects.filter((i) => INVARIANT_BY_ID[i] !== undefined);
      if (bad.length > 0) {
        throw new GsbError("GSB-E06", `proposal declares it affects ${bad.join(", ")}: ${INVARIANT_BY_ID[bad[0]].title}. The constitution is eternal — fork instead`);
      }
      /* The mechanical freeze guard (INV-4): a RATIFIED spec is never revised in place. */
      if ((action.type === "SPEC-REVISE" || action.type === "SPEC-FREEZE") && action.spec) {
        const target = SPEC_BY_ID[action.spec];
        if (!target) throw new GsbError("GSB-E07", `unknown specification '${action.spec}'`);
        if (target.status === "RATIFIED") throw new GsbError("GSB-E08", `${action.spec} is RATIFIED and frozen forever — revise through a new spec id (SPEC-NEW)`);
      }
      if (next.proposals.length >= GSB_LIMITS.maxProposals) throw new GsbError("GSB-E01", "the proposal register is full");
      const body = {
        id: action.id,
        title: action.title,
        type: action.type,
        spec: action.spec ?? null,
        text: action.text,
        affects: [...action.affects],
        author: action.by,
      };
      const p: GsbProposal = { ...body, status: "DRAFT", reviews: [], votes: [], proposalHash: proposalHashOf(body) };
      next.proposals.push(p);
      return append(next, "PROPOSE", action.by, action.id, p.proposalHash.slice(0, 32));
    }

    case "REVIEW": {
      requireMember(ctx, action.by);
      const p = next.proposals.find((x) => x.id === action.proposal);
      if (!p) throw new GsbError("GSB-E09", `no proposal '${action.proposal}'`);
      if (p.status === "RATIFIED" || p.status === "WITHDRAWN") throw new GsbError("GSB-E09", `proposal '${p.id}' is ${p.status} — reviews are closed`);
      if (action.comment.length < 2 || action.comment.length > GSB_LIMITS.commentMax) throw new GsbError("GSB-E03", `review comment must be 2-${GSB_LIMITS.commentMax} chars`);
      p.reviews.push({ by: action.by, comment: action.comment });
      if (p.status === "DRAFT") p.status = "IN-REVIEW";
      return append(next, "REVIEW", action.by, action.proposal, sha256Hex(action.comment).slice(0, 32));
    }

    case "VOTE": {
      const m = requireMember(ctx, action.by);
      const p = next.proposals.find((x) => x.id === action.proposal);
      if (!p) throw new GsbError("GSB-E09", `no proposal '${action.proposal}'`);
      if (p.status !== "IN-REVIEW") throw new GsbError("GSB-E12", `proposal '${p.id}' is ${p.status} — votes are cast on proposals IN-REVIEW`);
      if (p.votes.some((v) => v.by === action.by)) throw new GsbError("GSB-E11", `${action.by} already voted on '${p.id}' — one member, one vote`);
      const keyBytes = hexToBytes(m.publicKey);
      const sigBytes = hexToBytes(action.sig);
      const good = keyBytes !== null && sigBytes !== null && sigBytes.length === 64 &&
        ed25519Verify(keyBytes, voteMessage(p.id, action.by, action.approve), sigBytes);
      if (!good) throw new GsbError("GSB-E10", `ballot on '${p.id}' does not verify against ${action.by}'s published key`);
      p.votes.push({ by: action.by, approve: action.approve, sig: action.sig });
      return append(next, "VOTE", action.by, p.id, action.sig.slice(0, 32) + (action.approve ? " APPROVE" : " REJECT"));
    }

    case "RATIFY": {
      const chair = requireMember(ctx, action.by);
      if (chair.role !== "CHAIR") throw new GsbError("GSB-E14", `${action.by} is not the CHAIR — the gavel is not communal`);
      const p = next.proposals.find((x) => x.id === action.proposal);
      if (!p) throw new GsbError("GSB-E09", `no proposal '${action.proposal}'`);
      if (p.reviews.length === 0) throw new GsbError("GSB-E13", `'${p.id}' carries no review yet`);
      const seats = ctx.members.map((m) => m.id);
      const approvals = p.votes.filter((v) => v.approve).map((v) => v.by);
      const rejections = p.votes.filter((v) => !v.approve);
      const unanimous = seats.every((id) => approvals.includes(id));
      if (!unanimous || rejections.length > 0) {
        const missing = seats.filter((id) => !approvals.includes(id));
        throw new GsbError("GSB-E13", `'${p.id}' lacks unanimity — awaiting ${missing.join(", ")}${rejections.length > 0 ? ` (and carries ${rejections.length} rejection(s))` : ""}`);
      }
      /* Defense in depth: the constitutional gate re-checks at the gavel. */
      const bad = p.affects.filter((i) => INVARIANT_BY_ID[i] !== undefined);
      if (bad.length > 0) throw new GsbError("GSB-E06", `proposal touches ${bad.join(", ")} — unconstitutional at the gavel`);
      p.status = "RATIFIED";
      return append(next, "RATIFY", action.by, p.id, p.proposalHash.slice(0, 32));
    }

    case "WITHDRAW": {
      requireMember(ctx, action.by);
      const p = next.proposals.find((x) => x.id === action.proposal);
      if (!p) throw new GsbError("GSB-E09", `no proposal '${action.proposal}'`);
      if (p.author !== action.by) throw new GsbError("GSB-E15", `only the author (${p.author}) may withdraw '${p.id}'`);
      if (p.status === "RATIFIED" || p.status === "WITHDRAWN") throw new GsbError("GSB-E15", `'${p.id}' is ${p.status} — too late`);
      p.status = "WITHDRAWN";
      return append(next, "WITHDRAW", action.by, p.id, p.proposalHash.slice(0, 32));
    }

    default:
      throw new GsbError("GSB-E01", `unknown action kind '${(action as { kind: string }).kind}'`);
  }
}

/** Convenience: run a script of actions from genesis (the deterministic path). */
export function gsbRun(actions: GsbAction[], ctx: GsbContext): GsbState {
  return actions.reduce((s, a) => gsbStep(s, a, ctx), gsbGenesis());
}

/**
 * Recompute the whole chain, re-verify every vote signature and every
 * ratification quorum. Any touch of history breaks the recomputation
 * (GSB-E16). THE LEDGER NEVER FORGETS.
 */
export function verifyLedger(state: GsbState, ctx: GsbContext): { ok: true } | { ok: false; error: string } {
  if (state.ledger.length === 0) return { ok: false, error: "empty ledger — no genesis" };
  const genesis = gsbGenesis();
  if (state.ledger[0].hash !== genesis.ledger[0].hash) return { ok: false, error: "genesis entry does not match the canonical genesis" };
  let prev = state.ledger[0].hash;
  for (let i = 1; i < state.ledger.length; i++) {
    const e = state.ledger[i];
    if (e.prev !== prev) return { ok: false, error: `entry ${e.seq}: prev hash broken` };
    const want = entryHash({ seq: e.seq, kind: e.kind, actor: e.actor, proposal: e.proposal, note: e.note, prev: e.prev });
    if (want !== e.hash) return { ok: false, error: `entry ${e.seq}: hash does not recompute` };
    prev = e.hash;
  }
  if (state.ledgerHash !== prev) return { ok: false, error: "ledgerHash does not match the last entry" };
  /* vote signatures re-verify against the published keys */
  for (const p of state.proposals) {
    for (const v of p.votes) {
      const m = ctx.members.find((x) => x.id === v.by);
      const keyBytes = m ? hexToBytes(m.publicKey) : null;
      const sigBytes = hexToBytes(v.sig);
      if (!m || !keyBytes || !sigBytes || !ed25519Verify(keyBytes, voteMessage(p.id, v.by, v.approve), sigBytes)) {
        return { ok: false, error: `vote by ${v.by} on ${p.id} does not re-verify` };
      }
    }
    if (p.status === "RATIFIED") {
      const seats = ctx.members.map((x) => x.id);
      const approvals = p.votes.filter((v) => v.approve).map((v) => v.by);
      if (!seats.every((id) => approvals.includes(id)) || p.votes.some((v) => !v.approve)) {
        return { ok: false, error: `ratified proposal ${p.id} lacks its recorded unanimity` };
      }
    }
  }
  return { ok: true };
}

/** Sign a ballot for a seated member using the reference-world keypair. */
export function ballotOf(memberId: string, proposalId: string, approve: boolean): string {
  const kp = foundingKeyOf(memberId);
  return bytesToHex(ed25519Sign(kp, voteMessage(proposalId, memberId, approve)));
}

/* ========================================================================== *
 *  PART 6 · The public governance charter
 * ========================================================================== */

/**
 * THE CHARTER — deterministic public text. The same document every time,
 * hashable, forkable, translatable — but never quietly editable.
 */
export function renderCharter(): string {
  return charterBody() + `charterHash: ${charterHashOf().slice(0, 32)}…\n`;
}

/** SHA-256 over the charter body — the charter's identity. */
export function charterHashOf(): string {
  return sha256Hex(GSB_HASH_DOMAIN + "|CHARTER|" + charterBody());
}

function charterBody(): string {
  const inv = CONSTITUTION.map((i) => `${i.id} · ${i.title}\n    ${i.text}`).join("\n\n");
  const board = FOUNDING_BOARD.map((m) => `  · ${m.id} (${m.role}) — ${m.name}\n    key ${m.publicKey.slice(0, 32)}…`).join("\n");
  const specs = SPECS.map((s) => `  · ${s.id} v${s.version} — ${s.title} (${s.clauses.length} clauses, ratified in iteration ${s.ratifiedIn})`).join("\n");
  return `THE GSIC STANDARDS BODY CHARTER · ${GSB_VERSION}
=====================================================

PREAMBLE
--------
GSIC-21 was built so that silicon could live in the cloud, free for all
humanity. Twenty iterations shipped it; this body exists so that nobody —
not the founders, not the board, not a committee, not a company — can
un-ship what humanity was given. GSIC stops being a project and becomes
infrastructure nobody owns and everybody trusts. This charter is the
deed of that gift.

ARTICLE I — THE ETERNAL CONSTITUTION
------------------------------------
These five invariants are not policies; they are the definition of GSIC.
Remove one and the thing you have left is not GSIC. There is NO amendment
path — the governance engine rejects any proposal that declares an effect
on them, and the engine is the law, not the board. Forks are legal.
Betrayal is not.

${inv}

ARTICLE II — THE SPECIFICATION REGISTRY
---------------------------------------
The law of the stack is data: every ratified specification with its
normative clauses, frozen forever, folded into one specCorpusHash.
A RATIFIED specification never changes in place — revision means a NEW
spec id, and the old truth remains true forever. The registry currently
seats ${SPECS.length} specifications:

${specs}

The corpus hash of record: ${specCorpusHash().slice(0, 32)}…

ARTICLE III — THE CONFORMANCE SUITE (GCONF-1)
---------------------------------------------
The suite is implementation-agnostic: any implementation of AISC-1 that
can assemble GASM, run it with world inputs and (optionally) verify GAF-1
artifacts can be certified through the frozen adapter protocol. The suite
certifies the TypeScript reference and the Python SDK through the same
checks — it has no favorite child, and it can say NO (a mutant that lies
about cycles, bytes or hashes fails, loudly). The ladder:

  L1-CORE        the ISA is the law — ${CORE_CHECK_COUNT} checks over AISC-1
  L2-ARTIFACTS   the artifact proves itself — ${ART_CHECK_COUNT} checks over GAF-1

THE CERTIFICATE NEVER LIES: same implementation + same suite = same
conformanceHash, forever. No dates, no signatories, no trust — the
verdicts are their own proof.

ARTICLE IV — THE PROCESS
------------------------
Specifications move by proposal: PROPOSE → REVIEW → VOTE → RATIFY.
  · Proposals carry an id (UPPER-CASE, 2-24 chars, forever), a type
    (SPEC-NEW, SPEC-REVISE, SPEC-FREEZE, BOARD-SEAT, PROCESS-CHANGE),
    and the invariants they declare to affect — non-empty is
    UNCONSTITUTIONAL and rejected on the spot.
  · Every member may review; a first review moves a proposal to
    IN-REVIEW.
  · Votes are Ed25519-signed over the canonical ballot message and verify
    against the member's published key. One member, one vote.
  · Ratification requires UNANIMITY of the seated board and the CHAIR's
    gavel. A single rejection blocks; the author may withdraw and propose
    better.
  · Every action appends one entry to the ledger; every entry commits to
    the hash of the one before it. History cannot be rewritten — only
    extended. Same actions from genesis = same ledgerHash, forever.

ARTICLE V — THE BOARD
---------------------
The founding board seats two members; the CHAIR holds the gavel. In the
reference world the founding keys derive from canonical seeds so the
founding ledger is reproducible — determinism applies to governance too.
A production deployment MUST hold its keys outside the repo; its ledger
will honestly diverge from the reference. Different world, same law.

${board}

ARTICLE VI — THE GIFT
---------------------
The specifications, the conformance suite, the tools and the silicon they
describe are free for all humanity — Apache-2.0, forever (INV-1). Anybody
may implement, certify, teach with, sell around, or fork GSIC. Nobody may
tax it, close it, or make it lie. If the body ever fails, the artifacts
remain: they prove themselves without us.

The constitution is not law because we voted on it. It is law because
without it, GSIC is not GSIC.

`;
}

/* ========================================================================== *
 *  Registry self-agreement (GSB-1/C1) — the registry cannot drift from code
 * ========================================================================== */

/**
 * The registry's claims cross-checked against the LIVE modules it describes:
 * the ISA stamp, the machine constants, the frozen instruction count, the
 * artifact format stamp, the adapter protocol's twin fixtures. If the code
 * and the registry ever disagree, this returns false — and the battery
 * goes red (check REG-01).
 */
export function registryAgreesWithCode(): { ok: boolean; problems: string[] } {
  const problems: string[] = [];
  const isa = SPEC_BY_ID["AISC-1"];
  if (!isa) problems.push("AISC-1 missing from the registry");
  else {
    if (isa.version !== "1.0") problems.push("AISC-1 registry version is not 1.0");
    if (!ISA_VERSION.includes("AISC-1 v1.0")) problems.push(`ISA_VERSION stamp drifted: ${ISA_VERSION}`);
    if (MACHINE.numRegs !== 16 || MACHINE.memWords !== 16384) problems.push("machine constants drifted from the ratified AISC-1 clauses");
    if (INSTRUCTIONS.length !== 60) problems.push(`the instruction table has ${INSTRUCTIONS.length} entries — the frozen ISA has 60`);
    if (isa.clauses.length !== 10) problems.push(`AISC-1 carries ${isa.clauses.length} clauses — the registry froze 10`);
  }
  const gaf = SPEC_BY_ID["GAF-1"];
  if (!gaf) problems.push("GAF-1 missing from the registry");
  else if (gaf.version !== "1.0") problems.push("GAF-1 registry version is not 1.0");
  const gsb = SPEC_BY_ID["GSB-1"];
  if (!gsb) problems.push("GSB-1 missing from the registry — the body must ratify itself");
  if (SPECS.filter((s) => s.status === "RATIFIED").length !== SPECS.length) {
    problems.push("the registry mixes DRAFT and RATIFIED specs — the corpus must be clean");
  }
  for (const c of ALL_CLAUSES) {
    if (c.evidence) {
      for (const ev of c.evidence) {
        if (!CHECK_BY_ID[ev] && ev !== "CERT-01" && ev !== "REG-01") {
          problems.push(`clause ${c.id} cites unknown check ${ev}`);
        }
      }
    }
  }
  return { ok: problems.length === 0, problems };
}
