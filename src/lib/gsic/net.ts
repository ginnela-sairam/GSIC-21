/**
 * ============================================================================
 *  GSIC-21 · GDN-1 — The GSIC Distributed Network (Iteration 16 "NET")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  THE NETWORK BECOMES THE MACHINE.
 *
 *        ┌───────────────────────────────────────────────────────────┐
 *        │  node N1 (PRAGATI-G1)          node N2 (GAGAN-C1)         │
 *        │  node N3 … up to 16 nodes, every chip a first-class peer  │
 *        │                                                           │
 *        │  LINKS    N1 <-> N2 latency 1 bw 2 — flight time in      │
 *        │           ticks, datagrams per tick, CUT & RESTORE live  │
 *        │  ROUTING  shortest-path tables (BFS, index tie-break),   │
 *        │           manual `route` overrides, loop-checked         │
 *        │  GDN      the 16-word network window in every node —     │
 *        │           discovery by name hash, word datagrams, TTL    │
 *        │  AGENTS   sensor · monitor · gateway — deterministic     │
 *        │           life at the edge of the network                │
 *        └───────────────────────────────────────────────────────────┘
 *
 *  THE NETWORK TICK (the determinism contract, locked):
 *    PHASE A · ARRIVE  — every datagram in flight burns one tick of flight;
 *                        arrivals land in inboxes (final hop) or transit
 *                        queues (store-and-forward — the hop is honest).
 *    PHASE B · AGENTS  — edge agents run, in declaration order: sensors
 *                        drive pins from seeded streams, monitors record
 *                        transitions, gateways hold the world's door.
 *    PHASE C · EXECUTE — every node, in DECLARATION ORDER, retires up to
 *                        its `rate` instructions on its own real machine.
 *    PHASE D · ROUTE   — outboxes drain, node 0 first, FIFO within a node
 *                        (head-of-line blocking is real networking and is
 *                        kept, documented); link bandwidth is spent per
 *                        direction; TTL is spent per hop; cut links drop.
 *    PHASE E · DRAIN   — each machine's TX bytes move to the session log.
 *
 *  A datagram posted in tick N over latency-L links arrives L ticks later
 *  per hop — posted N, readable N+L·hops. Store-and-forward: a datagram
 *  hops, it never teleports.
 *
 *  DETERMINISM: a network is a pure function of its source and its world
 *  journal. Same net, same journal ⇒ same tick, same links, same inboxes,
 *  same networkHash — on any conforming runtime, forever. The NET TWIN
 *  PROOF re-executes the journal on a fresh Network and compares hashes.
 *
 *  The AISC-1 ISA stays frozen. The GDN window is packaging, exactly like
 *  the GICP mailbox: a memory overlay, never an opcode.
 * ============================================================================
 */

import { Machine, type MemOverlay } from "./simulator";
import type { ChipDefinition } from "./isa-spec";
import { assemble, type AsmResult } from "./assembler";
import type { ChipResolver } from "./gnet";
import { peerNameHash } from "./cluster";
import { stateHashOf } from "./gsp";
import { canonicalJson, type LintFinding } from "./fabric";
import { sha256Hex } from "./sha256";
import { buildRoutes } from "./topology";

/* ========================================================================== *
 *  Diagnostics — the frozen GN-E catalog (16 codes, stable forever)
 * ========================================================================== */

export const GDN_VERSION = "GDN-1 v1.0";
export const GDN_TOOL = "GSIC-21 NET 1.0";
export const GSN_FORMAT = "GSN-1";

export type GdnErrorCode =
  | "GN-E01" // unknown node reference (link / route / agent)
  | "GN-E02" // node name invalid or duplicated
  | "GN-E03" // node count out of range (2..16)
  | "GN-E04" // node missing chip/program, or program failed to assemble
  | "GN-E05" // link latency/bw out of range
  | "GN-E06" // duplicate link, self-link, or link budget exceeded
  | "GN-E07" // network disconnected
  | "GN-E08" // route references unknown nodes, aims at self, or via ≠ neighbor
  | "GN-E09" // manual routes create a routing loop
  | "GN-E10" // node rate out of range
  | "GN-E11" // agent kind/attach/seed/every/mode/watch invalid
  | "GN-E12" // agent pin conflicts / budget exceeded
  | "GN-E13" // the world cannot fight a sensor (runtime)
  | "GN-E14" // inject to a node without a gateway agent (runtime)
  | "GN-E15" // unknown node/link at runtime (failLink, restoreLink, host APIs)
  | "GN-E16"; // run budget / bad ticks / bad pin / rx batch cap (runtime)

export class GdnError extends Error {
  readonly code: GdnErrorCode;
  readonly details?: Record<string, unknown>;
  constructor(code: GdnErrorCode, message: string, details?: Record<string, unknown>) {
    super(`[${code}] ${message}`);
    this.code = code;
    this.details = details;
    this.name = "GdnError";
  }
}

function gerr(code: GdnErrorCode, message: string, details?: Record<string, unknown>): never {
  throw new GdnError(code, message, details);
}

export interface GdnErrorItem {
  line: number;
  message: string;
}

export interface GdnWarning {
  line: number;
  message: string;
}

/* ========================================================================== *
 *  Limits and the GDN register window
 * ========================================================================== */

export const GDN_LIMITS = {
  minNodes: 2,
  maxNodes: 16,
  maxLinks: 64,
  maxRate: 4096,
  latencyMax: 8,
  bwMax: 8,
  maxAgents: 8,
  /** Payload words per datagram (DNRP0..3). */
  datagramWords: 4,
  /** Delivered datagrams buffered per node before overflow drops. */
  inboxCap: 256,
  /** Max hops a datagram may fly (DNTTL clamps into 1..16). */
  ttlMax: 16,
  ttlDefault: 8,
  maxTicksPerRun: 100_000,
  maxRxBatch: 1024,
  /** Session log ring size (derived telemetry — never part of stateHash). */
  logRing: 240,
} as const;

/** The GDN window — 16 words, overlaid at `windowBase` in EVERY node. */
export const GDN_MMIO = {
  /** RW  write 1 → reset this node's TX/RX/post counters. Read → 0x0100. */
  DNCTL: 0,
  /** RO  network tick counter. */
  DNCLK: 1,
  /** RO  number of nodes on the network. */
  DNNOD: 2,
  /** WO  select the destination node index (self = loopback, arrives next tick). */
  DNSEL: 3,
  /** RO  selected node's name hash — FNV-1a 32 of the NODE name. WHO is out there? */
  DNHSH: 4,
  /** WO  push one payload word into the armed datagram (max 4). */
  DNPSH: 5,
  /** WO  commit the armed datagram to the outbox (any value commits). */
  DNSND: 6,
  /** RO  bit0 rxEmpty · bit1 dstValid · bit2 armed · bits16..31 rxPending. */
  DNPND: 7,
  /** RO  sender node index — the head datagram's sender, latching to the last
   *      popped sender when the inbox empties (-1 = none / the world). */
  DNSRC: 8,
  /** RO  head datagram payload word 0. */
  DNRP0: 9,
  /** RO  head datagram payload word 1. */
  DNRP1: 10,
  /** RO  head datagram payload word 2. */
  DNRP2: 11,
  /** RO  head datagram payload word 3. */
  DNRP3: 12,
  /** RO  head datagram word count. */
  DNRLN: 13,
  /** WO  pop the head datagram (write 1). */
  DNPOP: 14,
  /** RW  max hops for datagrams this node sends; read = current (1..16, default 8). */
  DNTTL: 15,
} as const;

/** Node identity is its net-level name — discovery by name hash, like GICP. */
export function nodeNameHash(name: string): number {
  return peerNameHash(name);
}

/* ========================================================================== *
 *  Source pipeline — program pre-scan, lexer, parser
 * ========================================================================== */

interface ProgramBlock {
  text: string;
  startLine: number;
}

function preScanPrograms(source: string): { source2: string; programs: ProgramBlock[] } {
  let src = source;
  const programs: ProgramBlock[] = [];
  const lineOf = (s: string, pos: number) => 1 + (s.slice(0, pos).match(/\n/g) ?? []).length;
  for (;;) {
    const m = /(^|\s)program\s*\{/.exec(src);
    if (!m) break;
    const openStart = m.index + m[0].length; // first char after '{'
    // Inline form `program { HALT 0 }` closes at the first '}' on the line.
    // Block form opens at end of line and runs to the first line that STARTS
    // with '}' — a '}' inside a GASM comment never ends the block.
    const lineEnd = src.indexOf("\n", openStart);
    const inline = lineEnd !== -1 && src.slice(openStart, lineEnd).trim().length > 0;
    const closeRel = inline
      ? src.indexOf("}", openStart)
      : src.slice(openStart).search(/^[ \t]*\}/m) === -1
        ? -1
        : openStart + src.slice(openStart).search(/^[ \t]*\}/m);
    if (closeRel === -1) {
      // Unterminated program block — take the rest; the parser will report it.
      programs.push({ text: src.slice(openStart), startLine: lineOf(src, openStart) });
      src = src.slice(0, m.index) + `program "\u00A7${programs.length - 1}\u00A7"`;
      break;
    }
    // Block mode: the closing line's leading '}' belongs to the program
    // block — consume it so the node's own '}' still closes the node.
    const closeEnd = inline ? closeRel + 1 : closeRel + (/^[ \t]*\}/.exec(src.slice(closeRel)) ?? [""])[0].length;
    const body = src.slice(openStart, closeRel);
    programs.push({ text: body, startLine: lineOf(src, openStart) });
    const idx = programs.length - 1;
    // Preserve the line count: the replacement carries exactly as many
    // newlines as the span it replaces.
    const newlines = (src.slice(m.index, closeEnd).match(/\n/g) ?? []).length;
    const replacement = `program "\u00A7${idx}\u00A7"` + "\n".repeat(newlines);
    src = src.slice(0, m.index) + replacement + src.slice(closeEnd);
  }
  return { source2: src, programs };
}

type TokKind =
  | "ident"
  | "number"
  | "string"
  | "arrow" // <->
  | "lbrace"
  | "rbrace"
  | "range" // ..
  | "comma";

interface Tok {
  kind: TokKind;
  text: string;
  line: number;
}

function lexGdn(source: string): { toks: Tok[]; errors: GdnErrorItem[] } {
  const toks: Tok[] = [];
  const errors: GdnErrorItem[] = [];
  const src = source.replace(/\r\n?/g, "\n");
  let i = 0;
  let line = 1;
  while (i < src.length) {
    const ch = src[i];
    if (ch === "\n") {
      line++;
      i++;
      continue;
    }
    if (ch === " " || ch === "\t" || ch === "\r") {
      i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      const close = src.indexOf("*/", i + 2);
      const nl = (src.slice(i, close === -1 ? src.length : close).match(/\n/g) ?? []).length;
      line += nl;
      i = close === -1 ? src.length : close + 2;
      continue;
    }
    if (ch === "{") {
      toks.push({ kind: "lbrace", text: "{", line });
      i++;
      continue;
    }
    if (ch === "}") {
      toks.push({ kind: "rbrace", text: "}", line });
      i++;
      continue;
    }
    if (ch === ",") {
      toks.push({ kind: "comma", text: ",", line });
      i++;
      continue;
    }
    if (ch === "<" && src.slice(i, i + 3) === "<->") {
      toks.push({ kind: "arrow", text: "<->", line });
      i += 3;
      continue;
    }
    if (ch === "." && src[i + 1] === ".") {
      toks.push({ kind: "range", text: "..", line });
      i += 2;
      continue;
    }
    if (ch === '"') {
      const close = src.indexOf('"', i + 1);
      if (close === -1) {
        errors.push({ line, message: "Unterminated string." });
        break;
      }
      const text = src.slice(i + 1, close);
      const nl = (text.match(/\n/g) ?? []).length;
      toks.push({ kind: "string", text, line });
      line += nl;
      i = close + 1;
      continue;
    }
    if (/[0-9]/.test(ch) || (ch === "-" && /[0-9]/.test(src[i + 1] ?? ""))) {
      let j = i + 1;
      while (j < src.length && /[0-9a-fA-FxX]/.test(src[j])) j++;
      toks.push({ kind: "number", text: src.slice(i, j), line });
      i = j;
      continue;
    }
    // ident — [A-Za-z_][A-Za-z0-9_-]* (net names and chip refs carry '-')
    if (/[A-Za-z_]/.test(ch)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_-]/.test(src[j])) j++;
      toks.push({ kind: "ident", text: src.slice(i, j), line });
      i = j;
      continue;
    }
    errors.push({ line, message: `Unexpected character '${ch}' in net source.` });
    i++;
  }
  return { toks, errors };
}

/* ------------------------------- AST ------------------------------------- */

interface NodeAst {
  name: string;
  chipRef: string | null;
  rate: number | null;
  programIdx: number | null;
  line: number;
}

interface LinkAst {
  a: string;
  b: string;
  latency: number | null;
  bw: number | null;
  down: boolean;
  line: number;
}

interface RouteAst {
  from: string;
  to: string;
  via: string;
  line: number;
}

interface AgentAst {
  name: string;
  kind: string | null;
  attach: string | null;
  seed: number | null;
  every: number | null;
  pinsFirst: number | null;
  pinsLast: number | null;
  watchFirst: number | null;
  watchLast: number | null;
  mode: string | null;
  line: number;
}

interface NetAst {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  window: number | null | "auto";
  nodes: NodeAst[];
  links: LinkAst[];
  routes: RouteAst[];
  agents: AgentAst[];
  line: number;
}

class Parser {
  private pos = 0;
  readonly errors: GdnErrorItem[] = [];
  constructor(
    private readonly toks: Tok[],
    private readonly programs: ProgramBlock[],
  ) {}

  private peek(): Tok {
    return this.toks[this.pos] ?? { kind: "ident" as const, text: "", line: this.toks.length ? this.toks[this.toks.length - 1].line : 1 };
  }
  private next(): Tok {
    return this.toks[this.pos++] ?? this.peek();
  }
  private err(line: number, message: string): void {
    if (this.errors.length < 32) this.errors.push({ line, message });
  }
  private expect(kind: TokKind, what: string): Tok | null {
    const t = this.peek();
    if (t.kind !== kind) {
      this.err(t.line, `Expected ${what} (got '${t.text || "end of source"}').`);
      return null;
    }
    return this.next();
  }

  parseNet(): NetAst | null {
    const head = this.expect("ident", "'net' to open the description");
    if (!head) return null;
    if (head.text !== "net") {
      this.err(head.line, `Expected 'net' (got '${head.text}').`);
      return null;
    }
    const name = this.expect("ident", "a net name");
    if (!name) return null;
    if (!this.expect("lbrace", "'{' to open the net body")) return null;
    const ast: NetAst = {
      name: name.text,
      version: "1.0.0",
      vendor: "GSIC Community",
      desc: "",
      window: "auto",
      nodes: [],
      links: [],
      routes: [],
      agents: [],
      line: head.line,
    };
    for (;;) {
      const t = this.peek();
      if (t.kind === "rbrace") {
        this.next();
        break;
      }
      if (t.text === "" ) {
        this.err(t.line, "Missing '}' — the net body never closes.");
        return null;
      }
      if (t.kind !== "ident") {
        this.err(t.line, `Expected a net field (node, link, route, agent…) — got '${t.text}'.`);
        this.next();
        continue;
      }
      switch (t.text) {
        case "version":
        case "vendor":
        case "desc": {
          this.next();
          const v = this.expect("string", `a quoted string for ${t.text}`);
          if (v) ast[t.text as "version" | "vendor" | "desc"] = v.text;
          break;
        }
        case "window": {
          this.next();
          const w = this.peek();
          if (w.kind === "ident" && w.text === "auto") {
            this.next();
            ast.window = "auto";
          } else if (w.kind === "number") {
            this.next();
            const n = parseNum(w.text);
            if (!Number.isInteger(n) || n < 0) {
              this.err(w.line, `window must be 'auto' or a word address (got '${w.text}').`);
            } else {
              ast.window = n;
            }
          } else {
            this.err(w.line, "Expected 'auto' or a word address after 'window'.");
            this.next();
          }
          break;
        }
        case "node": {
          const node = this.parseNode();
          if (node) ast.nodes.push(node);
          break;
        }
        case "link": {
          const link = this.parseLink();
          if (link) ast.links.push(link);
          break;
        }
        case "route": {
          const route = this.parseRoute();
          if (route) ast.routes.push(route);
          break;
        }
        case "agent": {
          const agent = this.parseAgent();
          if (agent) ast.agents.push(agent);
          break;
        }
        default:
          this.err(t.line, `Unknown net field '${t.text}' (expected node, link, route, agent, version, vendor, desc, window).`);
          this.next();
      }
    }
    return ast;
  }

  private parseNode(): NodeAst | null {
    this.next(); // 'node'
    const name = this.expect("ident", "a node name");
    if (!name) return null;
    const node: NodeAst = { name: name.text, chipRef: null, rate: null, programIdx: null, line: name.line };
    if (!this.expect("lbrace", "'{' to open the node body")) return null;
    for (;;) {
      const t = this.peek();
      if (t.kind === "rbrace") {
        this.next();
        break;
      }
      if (t.text === "") {
        this.err(t.line, `Node '${node.name}' never closes — missing '}'.`);
        return null;
      }
      if (t.kind === "ident" && t.text === "chip") {
        this.next();
        const c = this.expect("ident", "a chip reference (e.g. PRAGATI-G1)");
        if (c) node.chipRef = c.text;
      } else if (t.kind === "ident" && t.text === "rate") {
        this.next();
        const r = this.expect("number", "a rate (instructions per tick)");
        if (r) node.rate = parseNum(r.text);
      } else if (t.kind === "ident" && t.text === "program") {
        this.next();
        const p = this.expect("string", "a program block");
        if (p) {
          const m = /^\u00A7(\d+)\u00A7$/.exec(p.text);
          if (!m) {
            this.err(p.line, "Expected a program { … } block.");
          } else {
            node.programIdx = parseInt(m[1], 10);
          }
        }
      } else {
        this.err(t.line, `Unknown node field '${t.text}' (expected chip, rate, program).`);
        this.next();
      }
    }
    return node;
  }

  private parseLink(): LinkAst | null {
    this.next(); // 'link'
    if (!this.expect("lbrace", "'{' to open the link body")) return null;
    const a = this.expect("ident", "the first node name");
    if (!a) return null;
    if (!this.expect("arrow", "'<->' between the two linked nodes")) return null;
    const b = this.expect("ident", "the second node name");
    if (!b) return null;
    const link: LinkAst = { a: a.text, b: b.text, latency: null, bw: null, down: false, line: a.line };
    for (;;) {
      const t = this.peek();
      if (t.kind === "rbrace") {
        this.next();
        break;
      }
      if (t.text === "") {
        this.err(t.line, "Link never closes — missing '}'.");
        return null;
      }
      if (t.kind === "ident" && t.text === "latency") {
        this.next();
        const v = this.expect("number", "a latency (ticks per hop, 1..8)");
        if (v) link.latency = parseNum(v.text);
      } else if (t.kind === "ident" && t.text === "bw") {
        this.next();
        const v = this.expect("number", "a bandwidth (datagrams per tick, 1..8)");
        if (v) link.bw = parseNum(v.text);
      } else if (t.kind === "ident" && t.text === "down") {
        this.next();
        link.down = true;
      } else {
        this.err(t.line, `Unknown link field '${t.text}' (expected latency, bw, down).`);
        this.next();
      }
    }
    return link;
  }

  private parseRoute(): RouteAst | null {
    this.next(); // 'route'
    if (!this.expect("lbrace", "'{' to open the route body")) return null;
    const from = this.expect("ident", "the source node");
    if (!from) return null;
    const toKw = this.expect("ident", "'to'");
    if (!toKw || toKw.text !== "to") {
      this.err(toKw?.line ?? from.line, "Routes read: route { FROM to DEST via NEXT }.");
      return null;
    }
    const to = this.expect("ident", "the destination node");
    if (!to) return null;
    const viaKw = this.expect("ident", "'via'");
    if (!viaKw || viaKw.text !== "via") {
      this.err(viaKw?.line ?? from.line, "Routes read: route { FROM to DEST via NEXT }.");
      return null;
    }
    const via = this.expect("ident", "the next-hop node");
    if (!via) return null;
    if (!this.expect("rbrace", "'}' to close the route")) return null;
    return { from: from.text, to: to.text, via: via.text, line: from.line };
  }

  private parseAgent(): AgentAst | null {
    this.next(); // 'agent'
    const name = this.expect("ident", "an agent name");
    if (!name) return null;
    const agent: AgentAst = {
      name: name.text,
      kind: null,
      attach: null,
      seed: null,
      every: null,
      pinsFirst: null,
      pinsLast: null,
      watchFirst: null,
      watchLast: null,
      mode: null,
      line: name.line,
    };
    if (!this.expect("lbrace", "'{' to open the agent body")) return null;
    for (;;) {
      const t = this.peek();
      if (t.kind === "rbrace") {
        this.next();
        break;
      }
      if (t.text === "") {
        this.err(t.line, `Agent '${agent.name}' never closes — missing '}'.`);
        return null;
      }
      if (t.kind !== "ident") {
        this.err(t.line, `Unknown agent field '${t.text}'.`);
        this.next();
        continue;
      }
      switch (t.text) {
        case "kind": {
          this.next();
          const v = this.expect("ident", "an agent kind (sensor, monitor, gateway)");
          if (v) agent.kind = v.text;
          break;
        }
        case "attach": {
          this.next();
          const v = this.expect("ident", "a node name");
          if (v) agent.attach = v.text;
          break;
        }
        case "seed": {
          this.next();
          const v = this.expect("number", "a nonzero 32-bit seed");
          if (v) agent.seed = parseNum(v.text);
          break;
        }
        case "every": {
          this.next();
          const v = this.expect("number", "an emission period (1..64 ticks)");
          if (v) agent.every = parseNum(v.text);
          break;
        }
        case "mode": {
          this.next();
          const v = this.expect("ident", "a sensor mode (random, ramp, pulse)");
          if (v) agent.mode = v.text;
          break;
        }
        case "pins":
        case "watch": {
          const which = t.text as "pins" | "watch";
          this.next();
          const f = this.expect("number", `the first ${which} pin`);
          if (!f) break;
          if (!this.expect("range", "'..' in a pin range")) break;
          const l = this.expect("number", `the last ${which} pin`);
          if (!l) break;
          if (which === "pins") {
            agent.pinsFirst = parseNum(f.text);
            agent.pinsLast = parseNum(l.text);
          } else {
            agent.watchFirst = parseNum(f.text);
            agent.watchLast = parseNum(l.text);
          }
          break;
        }
        default:
          this.err(t.line, `Unknown agent field '${t.text}' (expected kind, attach, seed, every, mode, pins, watch).`);
          this.next();
      }
    }
    return agent;
  }
}

function parseNum(text: string): number {
  if (/^0[xX]/.test(text)) return parseInt(text.slice(2), 16);
  return parseInt(text, 10);
}

/* ========================================================================== *
 *  The checked net
 * ========================================================================== */

export interface CheckedNode {
  name: string;
  chipRef: string;
  chip: ChipDefinition;
  rate: number;
  program: string;
  image: number[];
  entry: number;
  line: number;
}

export interface CheckedLink {
  /** Lower node index. */
  a: number;
  /** Higher node index. */
  b: number;
  latency: number;
  bw: number;
  down: boolean;
  label: string;
  line: number;
}

export interface CheckedRoute {
  from: number;
  to: number;
  via: number;
  line: number;
}

export type AgentKind = "sensor" | "monitor" | "gateway";
export type SensorMode = "random" | "ramp" | "pulse";

export interface CheckedAgent {
  name: string;
  kind: AgentKind;
  /** Node index the agent is attached to. */
  node: number;
  seed: number;
  every: number;
  /** Sensor: input-pin range. Monitor: output-pin range. */
  first: number;
  last: number;
  mode: SensorMode;
  line: number;
}

export interface CheckedNet {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  nodes: CheckedNode[];
  links: CheckedLink[];
  manualRoutes: CheckedRoute[];
  /** Merged routing table (BFS + manual overrides): next[src][dst]. */
  routes: number[][];
  hops: number[][];
  agents: CheckedAgent[];
  /** Word address of the 16-word GDN window (identical in every node). */
  windowBase: number;
  lint: LintFinding[];
}

export interface GdnResult {
  ok: boolean;
  net?: CheckedNet;
  errors: GdnErrorItem[];
  warnings: GdnWarning[];
}

export function compileNet(source: string, resolveChip: ChipResolver): GdnResult {
  const scan = preScanPrograms(source);
  const lex = lexGdn(scan.source2);
  if (lex.errors.length > 0) return { ok: false, errors: lex.errors, warnings: [] };
  const parser = new Parser(lex.toks, scan.programs);
  const ast = parser.parseNet();
  if (!ast || parser.errors.length > 0) {
    return {
      ok: false,
      errors: parser.errors.length ? parser.errors : [{ line: 1, message: "Could not parse the net." }],
      warnings: [],
    };
  }
  const check = checkNet(ast, resolveChip, scan.programs);
  if (!check.net || check.errors.length > 0) {
    return { ok: false, errors: check.errors, warnings: check.warnings };
  }
  return { ok: true, net: check.net, errors: [], warnings: check.warnings };
}

function checkNet(
  ast: NetAst,
  resolveChip: ChipResolver,
  programs: ProgramBlock[],
): { net?: CheckedNet; errors: GdnErrorItem[]; warnings: GdnWarning[] } {
  const errors: GdnErrorItem[] = [];
  const warnings: GdnWarning[] = [];
  const lint: LintFinding[] = [];

  /* ---- nodes ---- */
  const nodes: CheckedNode[] = [];
  const nodeIndex = new Map<string, number>();
  if (ast.nodes.length < GDN_LIMITS.minNodes || ast.nodes.length > GDN_LIMITS.maxNodes) {
    errors.push({
      line: ast.nodes[0]?.line ?? ast.line,
      message: `A network needs ${GDN_LIMITS.minNodes}..${GDN_LIMITS.maxNodes} nodes (found ${ast.nodes.length}).`,
    });
  }
  for (const s of ast.nodes) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(s.name)) {
      errors.push({ line: s.line, message: `Node name '${s.name}' must be UPPER_SNAKE (N1, HUB, EDGE_2…).` });
      continue;
    }
    if (nodeIndex.has(s.name)) {
      errors.push({ line: s.line, message: `Node '${s.name}' is declared twice.` });
      continue;
    }
    if (!s.chipRef) {
      errors.push({ line: s.line, message: `Node '${s.name}' has no chip — add: chip PRAGATI-G1` });
      continue;
    }
    const chip = resolveChip(s.chipRef);
    if (!chip) {
      errors.push({ line: s.line, message: `Unknown chip '${s.chipRef}' in node '${s.name}'.` });
      continue;
    }
    const rate = s.rate ?? 1;
    if (!Number.isInteger(rate) || rate < 1 || rate > GDN_LIMITS.maxRate) {
      errors.push({ line: s.line, message: `rate ${rate} on node '${s.name}' must be 1..${GDN_LIMITS.maxRate}.` });
      continue;
    }
    if (s.programIdx === null || !programs[s.programIdx] || programs[s.programIdx].text.trim().length === 0) {
      errors.push({ line: s.line, message: `Node '${s.name}' has no program block.` });
      continue;
    }
    const program = programs[s.programIdx].text;
    const programLine = programs[s.programIdx].startLine;
    const asm: AsmResult = assemble(program, chip.extNames);
    if (!asm.ok) {
      const first = asm.errors[0];
      errors.push({
        line: programLine + (first ? first.line - 1 : 0),
        message: `Node '${s.name}' program failed to assemble: ${first ? first.message : "unknown error"}`,
      });
      continue;
    }
    nodeIndex.set(s.name, nodes.length);
    nodes.push({ name: s.name, chipRef: s.chipRef, chip, rate, program, image: asm.image, entry: asm.entryAddr, line: s.line });
  }
  if (errors.length > 0) return { errors, warnings };

  const nodeByName = (name: string, line: number): number => {
    const i = nodeIndex.get(name);
    if (i === undefined) {
      errors.push({ line, message: `Unknown node '${name}'.` });
      return -1;
    }
    return i;
  };

  /* ---- links ---- */
  const links: CheckedLink[] = [];
  const linkKey = (a: number, b: number) => `${Math.min(a, b)}:${Math.max(a, b)}`;
  const seenLinks = new Set<string>();
  if (ast.links.length > GDN_LIMITS.maxLinks) {
    errors.push({
      line: ast.links[0].line,
      message: `${ast.links.length} links exceed the network budget of ${GDN_LIMITS.maxLinks}.`,
    });
  }
  for (const l of ast.links) {
    const a = nodeByName(l.a, l.line);
    const b = nodeByName(l.b, l.line);
    if (a < 0 || b < 0) continue;
    if (a === b) {
      errors.push({ line: l.line, message: `Node '${l.a}' cannot link to itself — loopback is DNSND to self, no wire needed.` });
      continue;
    }
    const key = linkKey(a, b);
    if (seenLinks.has(key)) {
      errors.push({ line: l.line, message: `Link ${l.a} <-> ${l.b} is declared twice.` });
      continue;
    }
    const latency = l.latency ?? 1;
    const bw = l.bw ?? 1;
    if (!Number.isInteger(latency) || latency < 1 || latency > GDN_LIMITS.latencyMax) {
      errors.push({ line: l.line, message: `Link latency ${latency} must be 1..${GDN_LIMITS.latencyMax} ticks.` });
      continue;
    }
    if (!Number.isInteger(bw) || bw < 1 || bw > GDN_LIMITS.bwMax) {
      errors.push({ line: l.line, message: `Link bandwidth ${bw} must be 1..${GDN_LIMITS.bwMax} datagrams/tick.` });
      continue;
    }
    seenLinks.add(key);
    links.push({
      a: Math.min(a, b),
      b: Math.max(a, b),
      latency,
      bw,
      down: l.down,
      label: `${nodes[Math.min(a, b)].name}<->${nodes[Math.max(a, b)].name}`,
      line: l.line,
    });
  }
  if (errors.length > 0) return { errors, warnings };

  /* ---- connectivity (down links still count — the wire exists) ---- */
  {
    const adj: number[][] = nodes.map(() => []);
    for (const l of links) {
      adj[l.a].push(l.b);
      adj[l.b].push(l.a);
    }
    const seen = new Array<boolean>(nodes.length).fill(false);
    const queue = [0];
    seen[0] = true;
    for (let head = 0; head < queue.length; head++) {
      for (const v of adj[queue[head]]) {
        if (!seen[v]) {
          seen[v] = true;
          queue.push(v);
        }
      }
    }
    if (seen.some((s) => !s)) {
      const island = nodes.findIndex((_, i) => !seen[i]);
      errors.push({
        line: nodes[island].line,
        message: `The network is disconnected — node '${nodes[island].name}' cannot be reached from '${nodes[0].name}'. A net is ONE fabric.`,
      });
    }
  }
  if (errors.length > 0) return { errors, warnings };

  /* ---- routing: BFS base table + manual overrides + loop check ---- */
  const base = buildRoutes(
    nodes.length,
    links.map((l) => ({ a: l.a, b: l.b })),
  );
  const next = base.next.map((row) => row.slice());
  const hops = base.hops.map((row) => row.slice());
  const manual: CheckedRoute[] = [];
  const neighborSet = new Set<string>();
  for (const l of links) {
    neighborSet.add(`${l.a}>${l.b}`);
    neighborSet.add(`${l.b}>${l.a}`);
  }
  for (const r of ast.routes) {
    const from = nodeByName(r.from, r.line);
    const to = nodeByName(r.to, r.line);
    const via = nodeByName(r.via, r.line);
    if (from < 0 || to < 0 || via < 0) continue;
    if (from === to) {
      errors.push({ line: r.line, message: `Route 'to ${r.to}' aims at the source itself — a node needs no route to itself.` });
      continue;
    }
    if (!neighborSet.has(`${from}>${via}`)) {
      errors.push({ line: r.line, message: `Route via '${r.via}' is not a direct neighbor of '${r.from}' — a route names the first HOP, and it must be wired.` });
      continue;
    }
    manual.push({ from, to, via, line: r.line });
    next[from][to] = via;
    hops[from][to] = -1; // recomputed implicitly by the walk below
  }
  // Loop check: every (src, dst) walk must reach dst within nodeCount hops.
  for (const r of manual) {
    let cur = r.from;
    let ok = false;
    for (let step = 0; step <= nodes.length; step++) {
      if (cur === r.to) {
        ok = true;
        break;
      }
      const nxt = next[cur][r.to];
      if (nxt < 0) break;
      cur = nxt;
    }
    if (!ok) {
      errors.push({
        line: r.line,
        message: `Route ${r.from} to ${r.to} via ${r.via} never arrives — manual routes formed a loop. The checker walks every path before the net may run.`,
      });
    }
  }
  // Hop counts under the merged table (walk once per pair, bounded).
  for (let s = 0; s < nodes.length; s++) {
    for (let d = 0; d < nodes.length; d++) {
      if (s === d || next[s][d] < 0) continue;
      let cur = s;
      let h = 0;
      while (cur !== d && h <= nodes.length) {
        cur = next[cur][d];
        h++;
      }
      hops[s][d] = cur === d ? h : -1;
    }
  }
  if (errors.length > 0) return { errors, warnings };

  /* ---- agents ---- */
  const agents: CheckedAgent[] = [];
  const agentNames = new Set<string>();
  const sensorPins = new Map<string, string>(); // "node:pin" → agent name
  for (const a of ast.agents) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(a.name)) {
      errors.push({ line: a.line, message: `Agent name '${a.name}' must be UPPER_SNAKE.` });
      continue;
    }
    if (agentNames.has(a.name)) {
      errors.push({ line: a.line, message: `Agent '${a.name}' is declared twice.` });
      continue;
    }
    const kind = a.kind as AgentKind | null;
    if (!kind || (kind !== "sensor" && kind !== "monitor" && kind !== "gateway")) {
      errors.push({ line: a.line, message: `Agent '${a.name}' needs a kind — sensor, monitor or gateway.` });
      continue;
    }
    if (a.attach === null) {
      errors.push({ line: a.line, message: `Agent '${a.name}' needs: attach NODE.` });
      continue;
    }
    const node = nodeByName(a.attach, a.line);
    if (node < 0) continue;
    if (agents.length >= GDN_LIMITS.maxAgents) {
      errors.push({ line: a.line, message: `${GDN_LIMITS.maxAgents} agents is the network budget.` });
      continue;
    }
    const agent: CheckedAgent = {
      name: a.name,
      kind,
      node,
      seed: 0,
      every: 1,
      first: 0,
      last: 0,
      mode: "random",
      line: a.line,
    };
    if (kind === "sensor") {
      const seed = a.seed ?? 1;
      if (!Number.isInteger(seed) || seed === 0) {
        errors.push({ line: a.line, message: `Sensor '${a.name}' needs a nonzero integer seed — the stream must be reproducible.` });
        continue;
      }
      const every = a.every ?? 1;
      if (!Number.isInteger(every) || every < 1 || every > 64) {
        errors.push({ line: a.line, message: `Sensor '${a.name}' period ${every} must be 1..64 ticks.` });
        continue;
      }
      const mode = (a.mode ?? "random") as SensorMode;
      if (mode !== "random" && mode !== "ramp" && mode !== "pulse") {
        errors.push({ line: a.line, message: `Sensor '${a.name}' mode '${a.mode}' must be random, ramp or pulse.` });
        continue;
      }
      if (a.pinsFirst === null || a.pinsLast === null) {
        errors.push({ line: a.line, message: `Sensor '${a.name}' needs: pins FIRST..LAST (the input pins it drives).` });
        continue;
      }
      const chip = nodes[node].chip;
      if (
        a.pinsFirst < 0 ||
        a.pinsLast < a.pinsFirst ||
        a.pinsLast >= chip.pinsInCount
      ) {
        errors.push({
          line: a.line,
          message: `Sensor '${a.name}' pins ${a.pinsFirst}..${a.pinsLast} do not fit node '${a.attach}' (${chip.name}: IN0..IN${chip.pinsInCount - 1}).`,
        });
        continue;
      }
      // Exclusive pin ownership — the world cannot fight a sensor.
      for (let p = a.pinsFirst; p <= a.pinsLast; p++) {
        const key = `${node}:${p}`;
        if (sensorPins.has(key)) {
          errors.push({
            line: a.line,
            message: `IN${p} on node '${a.attach}' is already owned by sensor '${sensorPins.get(key)}' — one driver per input pin.`,
          });
        } else {
          sensorPins.set(key, a.name);
        }
      }
      agent.seed = seed;
      agent.every = every;
      agent.first = a.pinsFirst;
      agent.last = a.pinsLast;
      agent.mode = mode;
    } else if (kind === "monitor") {
      if (a.watchFirst === null || a.watchLast === null) {
        errors.push({ line: a.line, message: `Monitor '${a.name}' needs: watch FIRST..LAST (the output pins it records).` });
        continue;
      }
      const chip = nodes[node].chip;
      if (a.watchFirst < 0 || a.watchLast < a.watchFirst || a.watchLast >= chip.pinsOutCount) {
        errors.push({
          line: a.line,
          message: `Monitor '${a.name}' watch ${a.watchFirst}..${a.watchLast} do not fit node '${a.attach}' (${chip.name}: OUT0..OUT${chip.pinsOutCount - 1}).`,
        });
        continue;
      }
      agent.first = a.watchFirst;
      agent.last = a.watchLast;
    }
    agentNames.add(a.name);
    agents.push(agent);
  }
  if (errors.length > 0) return { errors, warnings };

  /* ---- the GDN window ---- */
  const minMem = Math.min(...nodes.map((n) => n.chip.memWords));
  let windowBase: number;
  if (ast.window === "auto" || ast.window === null) {
    windowBase = Math.max(256, minMem - 32);
  } else {
    windowBase = ast.window;
  }
  if (windowBase < 64) {
    errors.push({ line: ast.line, message: `Window base ${windowBase} is too low — programs live at the bottom of memory.` });
  } else if (windowBase + 16 > minMem) { // the 16-word GDN window
    errors.push({
      line: ast.line,
      message: `The 16-word GDN window [${windowBase}..${windowBase + 16}) does not fit the smallest die (${minMem} words).`,
    });
  }
  if (errors.length > 0) return { errors, warnings };

  /* ---- lint (never blocks, always informs) ---- */
  for (const l of links) {
    if (l.down) {
      lint.push({
        severity: "warn",
        code: "GDN-W01",
        message: `Link ${l.label} starts CUT — datagrams over it drop until the world restores it.`,
      });
    }
  }
  const totalRate = nodes.reduce((acc, n) => acc + n.rate, 0);
  if (totalRate > 512) {
    lint.push({
      severity: "info",
      code: "GDN-I01",
      message: `The network retires up to ${totalRate} instructions per tick across ${nodes.length} nodes.`,
    });
  }
  for (const n of nodes) {
    const wired = links.some((l) => l.a === nodeIndex.get(n.name) || l.b === nodeIndex.get(n.name));
    if (!wired) {
      lint.push({
        severity: "warn",
        code: "GDN-W02",
        message: `Node '${n.name}' is an island — no links connect it (the checker rejects true disconnection only).`,
      });
    }
  }

  return {
    net: {
      name: ast.name,
      version: ast.version,
      vendor: ast.vendor,
      desc: ast.desc,
      nodes,
      links,
      manualRoutes: manual,
      routes: next,
      hops,
      agents,
      windowBase,
      lint,
    },
    errors,
    warnings,
  };
}

/* ========================================================================== *
 *  The network journal — the world's side of the net
 * ========================================================================== */

export type NetEvent =
  | { seq: number; op: "pin"; node: number; pin: number; value: 0 | 1 }
  | { seq: number; op: "rx"; node: number; bytes: number[] }
  | { seq: number; op: "inject"; node: number; words: number[] }
  | { seq: number; op: "fail"; a: number; b: number }
  | { seq: number; op: "restore"; a: number; b: number }
  | { seq: number; op: "run"; ticks: number }
  | { seq: number; op: "reset" };

export const NET_WORLD_SEED = sha256Hex("GSIC-GDN1-WORLD");

export function foldNetHash(prev: string, ev: NetEvent): string {
  return sha256Hex(prev + canonicalJson(ev));
}

/* ========================================================================== *
 *  Datagrams, flights, agents — the runtime state
 * ========================================================================== */

interface Datagram {
  /** Network-wide emission order — the deterministic tiebreaker. */
  seq: number;
  /** -1 = the world (gateway inject). */
  src: number;
  dst: number;
  words: number[];
  /** Remaining hop budget. */
  ttl: number;
  bornTick: number;
}

interface Flight {
  dg: Datagram;
  /** Link index (flights only exist on real links). */
  link: number;
  /** true: a→b, false: b→a. */
  aToB: boolean;
  remaining: number;
}

interface SelfFlight {
  dg: Datagram;
  remaining: number;
}

interface NodeNetState {
  sel: number;
  pending: number[];
  ttl: number;
  outbox: Datagram[];
  inbox: Datagram[];
  txCount: number;
  rxCount: number;
  postDrops: number;
  overflow: number;
  lastSrc: number;
}

interface LinkRunState {
  up: boolean;
  creditsA: number; // a→b budget this tick
  creditsB: number; // b→a budget this tick
  sent: number;
  delivered: number;
  cutDrops: number;
}

interface AgentRunState {
  /** Sensor: LCG state (xorshift32). Monitor: last seen output word. */
  stream: number;
  emissions: number;
  lastValue: number;
}

/** Derived telemetry — presentation only, never part of stateHash. */
export type NetLogEntry =
  | { tick: number; kind: "deliver"; node: number; src: number; words: number[] }
  | { tick: number; kind: "monitor"; node: number; pin: number; from: 0 | 1; to: 0 | 1 }
  | { tick: number; kind: "drop"; reason: "ttl" | "noroute" | "down" | "cut" | "overflow"; node: number; src: number; dst: number };

/* ========================================================================== *
 *  Snapshots
 * ========================================================================== */

export interface GdnNodeSnapshot {
  name: string;
  chip: string;
  chipRef: string;
  state: string;
  exitCode: number | null;
  fault: string | null;
  pc: number;
  cycle: number;
  ereg: number;
  instrRetired: number;
  rate: number;
  pinsIn: number;
  pinsOut: number;
  pinsInCount: number;
  pinsOutCount: number;
  edgePins: number[];
  sensorPins: number[];
  gdn: {
    sel: number;
    pendingWords: number;
    ttl: number;
    inboxPending: number;
    outboxPending: number;
    txCount: number;
    rxCount: number;
    postDrops: number;
    overflow: number;
    lastSrc: number;
  };
  txTotal: number;
}

export interface GdnLinkSnapshot {
  label: string;
  a: string;
  b: string;
  latency: number;
  bw: number;
  up: boolean;
  inFlight: number;
  sent: number;
  delivered: number;
  cutDrops: number;
}

export interface GdnAgentSnapshot {
  name: string;
  kind: AgentKind;
  node: string;
  emissions: number;
  lastValue: number;
}

export interface GdnNetworkSnapshot {
  net: string;
  tick: number;
  nodes: GdnNodeSnapshot[];
  links: GdnLinkSnapshot[];
  agents: GdnAgentSnapshot[];
  flights: number;
  totals: {
    sent: number;
    delivered: number;
    postDrops: number;
    drops: { ttl: number; noroute: number; down: number; cut: number; overflow: number };
  };
  windowBase: number;
  journalLength: number;
  worldHash: string;
  stateHash: string;
  alive: boolean;
  haltedAll: boolean;
  faults: string[];
}

/* ========================================================================== *
 *  The Network
 * ========================================================================== */

export interface NetworkOptions {
  net: CheckedNet;
}

/**
 * The distributed fabric runtime. Pure TypeScript, zero platform APIs —
 * the same object powers the Foundry NET tab, the verification suite and
 * the NET Twin Proof.
 */
export class Network {
  readonly net: CheckedNet;
  readonly machines: Machine[] = [];
  readonly nodeIndex = new Map<string, number>();

  netTick = 0;
  journal: NetEvent[] = [];
  worldHash = NET_WORLD_SEED;

  readonly txAccum: number[][] = [];
  private readonly txCursor: number[] = [];

  private readonly gdn: NodeNetState[] = [];
  private readonly linkState: LinkRunState[] = [];
  private readonly agentState: AgentRunState[] = [];
  private readonly flights: Flight[] = [];
  private readonly selfFlights: SelfFlight[] = [];
  private nextSeq = 1;
  private nextDgSeq = 1;

  /** Derived telemetry ring — presentation only. */
  readonly netLog: NetLogEntry[] = [];

  private totals = {
    sent: 0,
    delivered: 0,
    postDrops: 0,
    drops: { ttl: 0, noroute: 0, down: 0, cut: 0, overflow: 0 },
  };

  private readonly linkOfMap = new Map<string, number>();

  private linkOf(x: number, y: number): number {
    const key = `${Math.min(x, y)}:${Math.max(x, y)}`;
    const idx = this.linkOfMap.get(key);
    if (idx === undefined) gerr("GN-E15", `No link between '${this.net.nodes[x].name}' and '${this.net.nodes[y].name}'`);
    return idx;
  }

  constructor(opts: NetworkOptions) {
    this.net = opts.net;
    this.net.nodes.forEach((n, i) => this.nodeIndex.set(n.name, i));
    this.net.links.forEach((l, i) => this.linkOfMap.set(`${l.a}:${l.b}`, i));
    for (const spec of this.net.nodes) {
      const m = new Machine(spec.chip);
      m.load(spec.image, spec.entry);
      this.machines.push(m);
      this.txAccum.push([]);
      this.txCursor.push(0);
    }
    for (const l of this.net.links) {
      this.linkState.push({ up: !l.down, creditsA: l.bw, creditsB: l.bw, sent: 0, delivered: 0, cutDrops: 0 });
    }
    for (const a of this.net.agents) {
      this.agentState.push({ stream: a.seed | 0 || 1, emissions: 0, lastValue: 0 });
    }
    for (let i = 0; i < this.machines.length; i++) this.installWindow(i);
  }

  /* ------------------------------ world inputs ---------------------------- */

  private nodeIdx(nameOrIndex: number | string): number {
    if (typeof nameOrIndex === "number") {
      if (nameOrIndex < 0 || nameOrIndex >= this.machines.length) {
        gerr("GN-E15", `Unknown node index ${nameOrIndex}`, { nodes: this.machines.length });
      }
      return nameOrIndex;
    }
    const i = this.nodeIndex.get(nameOrIndex);
    if (i === undefined) gerr("GN-E15", `Unknown node '${nameOrIndex}'`);
    return i;
  }

  /** Input pins a sensor owns on this node. */
  sensorPinsOf(node: number | string): number[] {
    const i = this.nodeIdx(node);
    const out: number[] = [];
    for (const a of this.net.agents) {
      if (a.kind === "sensor" && a.node === i) {
        for (let p = a.first; p <= a.last; p++) out.push(p);
      }
    }
    return out;
  }

  /** Input pins the world may still drive (not owned by any sensor). */
  edgePins(node: number | string): number[] {
    const i = this.nodeIdx(node);
    const owned = new Set(this.sensorPinsOf(i));
    const out: number[] = [];
    for (let p = 0; p < this.machines[i].pinsInCount; p++) if (!owned.has(p)) out.push(p);
    return out;
  }

  /** Drive a world input pin on a node — journaled; sensors own their pins. */
  setPin(node: number | string, pin: number, value: 0 | 1): void {
    const i = this.nodeIdx(node);
    const name = this.net.nodes[i].name;
    if (!Number.isInteger(pin) || pin < 0 || pin >= this.machines[i].pinsInCount) {
      gerr("GN-E16", `Input pin ${pin} does not exist on node '${name}' (0..${this.machines[i].pinsInCount - 1})`);
    }
    for (const a of this.net.agents) {
      if (a.kind === "sensor" && a.node === i && pin >= a.first && pin <= a.last) {
        gerr(
          "GN-E13",
          `IN${pin} on node '${name}' is owned by sensor '${a.name}' — the world cannot fight a sensor`,
        );
      }
    }
    const ev: NetEvent = { seq: this.nextSeq++, op: "pin", node: i, pin, value: value ? 1 : 0 };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.machines[i].setPin(pin, value === 1);
  }

  /** Feed RX bytes to one node's UART — journaled. */
  feedRx(node: number | string, bytes: number[] | string): void {
    const i = this.nodeIdx(node);
    const clean = typeof bytes === "string"
      ? Array.from(bytes).map((c) => c.charCodeAt(0) & 0xff)
      : bytes.map((b) => b & 0xff);
    if (clean.length > GDN_LIMITS.maxRxBatch) {
      gerr("GN-E16", `RX batch of ${clean.length} bytes exceeds ${GDN_LIMITS.maxRxBatch}`);
    }
    if (clean.length === 0) return;
    const ev: NetEvent = { seq: this.nextSeq++, op: "rx", node: i, bytes: clean };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.machines[i].feedRx(clean);
  }

  /**
   * The world speaks: inject a datagram straight into a node's inbox through
   * its GATEWAY agent — journaled, tapped to the session log, no link flown.
   */
  inject(node: number | string, words: number[]): void {
    const i = this.nodeIdx(node);
    if (!this.net.agents.some((a) => a.kind === "gateway" && a.node === i)) {
      gerr("GN-E14", `Node '${this.net.nodes[i].name}' has no gateway agent — the world may only speak through a gateway.`);
    }
    const clean = words.map((w) => w | 0);
    if (clean.length < 1 || clean.length > GDN_LIMITS.datagramWords) {
      gerr("GN-E16", `An injected datagram carries 1..${GDN_LIMITS.datagramWords} words (got ${clean.length})`);
    }
    const ev: NetEvent = { seq: this.nextSeq++, op: "inject", node: i, words: clean };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.rawInject(i, clean);
  }

  private rawInject(i: number, words: number[]): void {
    const dg: Datagram = { seq: this.nextDgSeq++, src: -1, dst: i, words, ttl: 0, bornTick: this.netTick };
    this.deliver(i, dg);
  }

  /** Replay's private door: apply a raw inject without re-validating. */
  rawInjectForReplay(i: number, words: number[]): void {
    this.rawInject(i, words);
  }

  /** Cut a link live — in-flight datagrams are lost, counted, journaled. */
  failLink(a: number | string, b: number | string): void {
    const link = this.linkIdx(a, b);
    const st = this.linkState[link];
    if (!st.up) return; // already cut — idempotent, still journaled
    const ev: NetEvent = { seq: this.nextSeq++, op: "fail", a: this.net.links[link].a, b: this.net.links[link].b };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.cutLink(link);
  }

  /** Restore a cut link — journaled. */
  restoreLink(a: number | string, b: number | string): void {
    const link = this.linkIdx(a, b);
    const st = this.linkState[link];
    if (st.up) return;
    const ev: NetEvent = { seq: this.nextSeq++, op: "restore", a: this.net.links[link].a, b: this.net.links[link].b };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    st.up = true;
  }

  private linkIdx(a: number | string, b: number | string): number {
    const ai = this.nodeIdx(a);
    const bi = this.nodeIdx(b);
    const lo = Math.min(ai, bi);
    const hi = Math.max(ai, bi);
    const idx = this.net.links.findIndex((l) => l.a === lo && l.b === hi);
    if (idx === -1) {
      gerr("GN-E15", `No link between '${this.net.nodes[lo].name}' and '${this.net.nodes[hi].name}'`);
    }
    return idx;
  }

  /** Replay's private door: cut without re-validating. */
  cutLinkForReplay(link: number): void {
    this.cutLink(link);
  }

  /** Replay's private door: restore without re-validating. */
  restoreLinkForReplay(link: number): void {
    this.linkState[link].up = true;
  }

  private cutLink(link: number): void {
    const st = this.linkState[link];
    st.up = false;
    for (let i = this.flights.length - 1; i >= 0; i--) {
      if (this.flights[i].link === link) {
        const f = this.flights[i];
        this.flights.splice(i, 1);
        st.cutDrops++;
        this.totals.drops.cut++;
        this.logDrop("cut", this.currentHolder(f), f.dg);
      }
    }
  }

  /** Which node currently holds a datagram (its launch end of the flight). */
  private currentHolder(f: Flight): number {
    return f.aToB ? this.net.links[f.link].a : this.net.links[f.link].b;
  }

  /* -------------------------------- the tick ------------------------------- */

  tick(): void {
    const ev: NetEvent = { seq: this.nextSeq++, op: "run", ticks: 1 };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.tickOnce();
  }

  runTicks(ticks: number): { ticks: number; tick: number; haltedAll: boolean } {
    if (!Number.isInteger(ticks) || ticks < 1) {
      gerr("GN-E16", `ticks must be a positive integer (got ${ticks})`);
    }
    if (ticks > GDN_LIMITS.maxTicksPerRun) {
      gerr("GN-E16", `Run of ${ticks} ticks exceeds the ${GDN_LIMITS.maxTicksPerRun} budget`);
    }
    const ev: NetEvent = { seq: this.nextSeq++, op: "run", ticks };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    for (let i = 0; i < ticks; i++) this.tickOnce();
    return { ticks, tick: this.netTick, haltedAll: this.haltedAll };
  }

  reset(): void {
    const ev: NetEvent = { seq: this.nextSeq++, op: "reset" };
    this.journal.push(ev);
    this.worldHash = foldNetHash(this.worldHash, ev);
    this.powerCycle();
  }

  powerCycle(): void {
    for (let i = 0; i < this.machines.length; i++) {
      const spec = this.net.nodes[i];
      this.machines[i].overlay = undefined;
      this.machines[i].load(spec.image, spec.entry);
    }
    this.linkState.forEach((st, i) => {
      st.up = !this.net.links[i].down;
      st.creditsA = this.net.links[i].bw;
      st.creditsB = this.net.links[i].bw;
      st.sent = 0;
      st.delivered = 0;
      st.cutDrops = 0;
    });
    this.agentState.forEach((st, i) => {
      st.stream = this.net.agents[i].seed | 0 || 1;
      st.emissions = 0;
      st.lastValue = 0;
    });
    this.flights.length = 0;
    this.selfFlights.length = 0;
    this.totals = { sent: 0, delivered: 0, postDrops: 0, drops: { ttl: 0, noroute: 0, down: 0, cut: 0, overflow: 0 } };
    this.netTick = 0;
    for (let i = 0; i < this.machines.length; i++) this.installWindow(i);
  }

  /** One network tick: ARRIVE → AGENTS → EXECUTE → ROUTE → DRAIN. */
  tickOnce(): void {
    // PHASE A — flights burn one tick; arrivals land in FLIGHT ORDER (FIFO:
    // collect first, then remove — never reverse same-tick arrivals).
    if (this.flights.length > 0) {
      const arrived: Flight[] = [];
      for (const f of this.flights) {
        f.remaining--;
        if (f.remaining <= 0) arrived.push(f);
      }
      // In-place compaction, order preserved (flights is readonly).
      let w = 0;
      for (let i = 0; i < this.flights.length; i++) {
        if (this.flights[i].remaining > 0) this.flights[w++] = this.flights[i];
      }
      this.flights.length = w;
      for (const f of arrived) {
        const link = this.net.links[f.link];
        const landing = f.aToB ? link.b : link.a;
        this.linkState[f.link].delivered++;
        if (landing === f.dg.dst) {
          this.deliver(landing, f.dg);
        } else {
          // Store-and-forward: the datagram now waits in the transit node's
          // outbox and flies onward on the NEXT tick's ROUTE phase.
          this.gdn[landing].outbox.push(f.dg);
        }
      }
    }
    if (this.selfFlights.length > 0) {
      const landed: Datagram[] = [];
      for (const f of this.selfFlights) {
        f.remaining--;
        if (f.remaining <= 0) landed.push(f.dg);
      }
      let w = 0;
      for (let i = 0; i < this.selfFlights.length; i++) {
        if (this.selfFlights[i].remaining > 0) this.selfFlights[w++] = this.selfFlights[i];
      }
      this.selfFlights.length = w;
      for (const dg of landed) this.deliver(dg.dst, dg);
    }

    // PHASE B — agents run, in declaration order.
    for (let ai = 0; ai < this.net.agents.length; ai++) {
      const a = this.net.agents[ai];
      const st = this.agentState[ai];
      if (a.kind === "sensor") {
        if (this.netTick > 0 && this.netTick % a.every === 0) {
          const width = a.last - a.first + 1;
          const mask = width >= 31 ? 0x7fffffff : (1 << width) - 1;
          let value: number;
          if (a.mode === "random") {
            st.stream = xorshift32(st.stream);
            value = st.stream & mask;
          } else if (a.mode === "ramp") {
            value = (st.emissions + 1) & mask; // 1, 2, 3 … mask wrap
          } else {
            value = st.emissions % 2 === 0 ? mask : 0; // full, 0, full, 0 …
          }
          st.emissions++;
          st.lastValue = value;
          const m = this.machines[a.node];
          for (let p = a.first; p <= a.last; p++) {
            m.setPin(p, ((value >>> (p - a.first)) & 1) === 1);
          }
        }
      } else if (a.kind === "monitor") {
        const m = this.machines[a.node];
        const width = a.last - a.first + 1;
        const mask = width >= 31 ? 0x7fffffff : (1 << width) - 1;
        const cur = (m.pinsOut >>> a.first) & mask;
        const before = st.lastValue & mask;
        for (let p = a.first; p <= a.last; p++) {
          const k = p - a.first;
          const from = ((before >>> k) & 1) as 0 | 1;
          const to = ((cur >>> k) & 1) as 0 | 1;
          if (from !== to) {
            this.log({ tick: this.netTick, kind: "monitor", node: a.node, pin: p, from, to });
          }
        }
        st.lastValue = cur;
        st.emissions++;
      }
      // gateway: reactive — its door opens through inject()/deliver().
    }

    // PHASE C — every node executes, in declaration order.
    for (let i = 0; i < this.machines.length; i++) {
      this.machines[i].runBatch(this.net.nodes[i].rate);
    }

    // PHASE D — outboxes drain, node 0 first, FIFO within (head-of-line
    // blocking is real store-and-forward behavior and is kept).
    for (let li = 0; li < this.net.links.length; li++) {
      this.linkState[li].creditsA = this.net.links[li].bw;
      this.linkState[li].creditsB = this.net.links[li].bw;
    }
    for (let i = 0; i < this.machines.length; i++) {
      const st = this.gdn[i];
      while (st.outbox.length > 0) {
        const dg = st.outbox[0];
        if (dg.dst === i) {
          // Self-addressed at a transit? Impossible (DNSND to self never
          // enters an outbox) — defensive: deliver immediately.
          st.outbox.shift();
          this.deliver(i, dg);
          continue;
        }
        const nxt = this.net.routes[i][dg.dst];
        if (nxt === undefined || nxt < 0) {
          st.outbox.shift();
          this.totals.drops.noroute++;
          this.logDrop("noroute", i, dg);
          continue;
        }
        const link = this.linkOf(i, nxt);
        const lst = this.linkState[link];
        if (!lst.up) {
          st.outbox.shift();
          this.totals.drops.down++;
          this.logDrop("down", i, dg);
          continue;
        }
        const aToB = this.net.links[link].a === i;
        const credit = aToB ? lst.creditsA : lst.creditsB;
        if (credit <= 0) break; // head-of-line blocking: the wire is full
        if (dg.ttl - 1 < 0) {
          st.outbox.shift();
          this.totals.drops.ttl++;
          this.logDrop("ttl", i, dg);
          continue;
        }
        dg.ttl--;
        if (aToB) lst.creditsA--; else lst.creditsB--;
        lst.sent++;
        this.totals.sent++;
        st.outbox.shift();
        this.flights.push({ dg, link, aToB, remaining: this.net.links[link].latency });
      }
    }

    // PHASE E — TX bytes drain to the session log.
    for (let i = 0; i < this.machines.length; i++) {
      this.txAccum[i].push(...this.machines[i].drainTx());
    }

    this.netTick++;
  }

  private deliver(node: number, dg: Datagram): void {
    const st = this.gdn[node];
    if (st.inbox.length >= GDN_LIMITS.inboxCap) {
      this.totals.drops.overflow++;
      this.logDrop("overflow", node, dg);
      return;
    }
    st.inbox.push(dg);
    st.rxCount++;
    this.totals.delivered++;
    if (this.net.agents.some((a) => a.kind === "gateway" && a.node === node)) {
      this.log({ tick: this.netTick, kind: "deliver", node, src: dg.src, words: dg.words.slice() });
    }
  }

  private log(entry: NetLogEntry): void {
    this.netLog.push(entry);
    if (this.netLog.length > GDN_LIMITS.logRing) this.netLog.splice(0, this.netLog.length - GDN_LIMITS.logRing);
  }

  private logDrop(reason: "ttl" | "noroute" | "down" | "cut" | "overflow", node: number, dg: Datagram): void {
    this.log({ tick: this.netTick, kind: "drop", reason, node, src: dg.src, dst: dg.dst });
  }

  /* ------------------------------ the GDN window --------------------------- */

  private installWindow(nodeIdx: number): void {
    const base = this.net.windowBase;
    const overlay: MemOverlay = {
      base,
      read: (addr) => this.gdnRead(nodeIdx, addr - base),
      write: (addr, v) => this.gdnWrite(nodeIdx, addr - base, v),
    };
    this.machines[nodeIdx].overlay = overlay;
    this.machines[nodeIdx].regs[15] = base - 1;
    this.gdn[nodeIdx] = {
      sel: nodeIdx,
      pending: [],
      ttl: GDN_LIMITS.ttlDefault,
      outbox: [],
      inbox: [],
      txCount: 0,
      rxCount: 0,
      postDrops: 0,
      overflow: 0,
      lastSrc: -1,
    };
  }

  private gdnRead(nodeIdx: number, off: number): number {
    const st = this.gdn[nodeIdx];
    if (!st || off < 0 || off >= 16) return 0;
    switch (off) {
      case GDN_MMIO.DNCTL:
        return 0x0100; // GDN-1 v1.0
      case GDN_MMIO.DNCLK:
        return this.netTick | 0;
      case GDN_MMIO.DNNOD:
        return this.machines.length;
      case GDN_MMIO.DNSEL:
        return st.sel;
      case GDN_MMIO.DNHSH:
        return st.sel >= 0 && st.sel < this.machines.length
          ? nodeNameHash(this.net.nodes[st.sel].name)
          : 0;
      case GDN_MMIO.DNPSH:
        return st.pending.length;
      case GDN_MMIO.DNPND: {
        const empty = st.inbox.length === 0 ? 1 : 0;
        const valid = st.sel >= 0 && st.sel < this.machines.length ? 2 : 0;
        const armed = st.pending.length > 0 ? 4 : 0;
        const pending = Math.min(st.inbox.length, 0xffff);
        return empty | valid | armed | (pending << 16);
      }
      case GDN_MMIO.DNSRC:
        // Peek semantics: while a datagram waits, DNSRC is ITS sender; after
        // the last pop it latches to that sender — reply-to-sender works both
        // before and after the pop, exactly like GICP's ICSRC.
        return st.inbox.length > 0 ? st.inbox[0].src : st.lastSrc;
      case GDN_MMIO.DNRP0:
      case GDN_MMIO.DNRP1:
      case GDN_MMIO.DNRP2:
      case GDN_MMIO.DNRP3: {
        const head = st.inbox[0];
        if (!head) return 0;
        return (head.words[off - GDN_MMIO.DNRP0] ?? 0) | 0;
      }
      case GDN_MMIO.DNRLN:
        return st.inbox[0]?.words.length ?? 0;
      case GDN_MMIO.DNTTL:
        return st.ttl;
      default:
        return 0; // write-only registers read as 0
    }
  }

  private gdnWrite(nodeIdx: number, off: number, value: number): void {
    const st = this.gdn[nodeIdx];
    if (!st || off < 0 || off >= 16) return;
    switch (off) {
      case GDN_MMIO.DNCTL:
        if (value === 1) {
          st.txCount = 0;
          st.rxCount = 0;
          st.postDrops = 0;
        }
        return;
      case GDN_MMIO.DNSEL: {
        const v = value | 0;
        if (v >= 0 && v < this.machines.length) st.sel = v;
        return;
      }
      case GDN_MMIO.DNPSH: {
        if (st.pending.length < GDN_LIMITS.datagramWords) st.pending.push(value | 0);
        return;
      }
      case GDN_MMIO.DNSND: {
        const words = st.pending;
        st.pending = [];
        if (st.sel < 0 || st.sel >= this.machines.length || words.length === 0) {
          st.postDrops++;
          this.totals.postDrops++;
          return;
        }
        const dg: Datagram = {
          seq: this.nextDgSeq++,
          src: nodeIdx,
          dst: st.sel,
          words,
          ttl: st.ttl,
          bornTick: this.netTick,
        };
        st.txCount++;
        if (dg.dst === nodeIdx) {
          this.selfFlights.push({ dg, remaining: 1 });
        } else {
          st.outbox.push(dg);
        }
        return;
      }
      case GDN_MMIO.DNPOP: {
        if (value === 1 && st.inbox.length > 0) {
          st.lastSrc = st.inbox[0].src;
          st.inbox.shift();
        }
        return;
      }
      case GDN_MMIO.DNTTL: {
        const v = value | 0;
        st.ttl = Math.max(1, Math.min(GDN_LIMITS.ttlMax, v));
        return;
      }
      default:
        return; // read-only registers ignore writes
    }
  }

  /* -------------------------------- reading -------------------------------- */

  drainNodeTx(node: number | string): number[] {
    const i = this.nodeIdx(node);
    const bytes = this.txAccum[i].slice(this.txCursor[i]);
    this.txCursor[i] = this.txAccum[i].length;
    return bytes;
  }

  get haltedAll(): boolean {
    return this.machines.every((m) => m.state === "halted" || m.state === "fault" || m.state === "idle");
  }

  get alive(): boolean {
    return this.machines.some((m) => m.state === "running" || m.state === "breakpoint");
  }

  inFlightOn(linkIdx: number): number {
    return this.flights.filter((f) => f.link === linkIdx).length;
  }

  snapshot(): GdnNetworkSnapshot {
    const nodes: GdnNodeSnapshot[] = this.net.nodes.map((spec, i) => {
      const m = this.machines[i];
      const snap = m.snapshot();
      const st = this.gdn[i];
      return {
        name: spec.name,
        chip: m.chip.name,
        chipRef: spec.chipRef,
        state: snap.state,
        exitCode: snap.exitCode,
        fault: snap.fault,
        pc: snap.pc,
        cycle: snap.cycle,
        ereg: snap.ereg,
        instrRetired: snap.instrRetired,
        rate: spec.rate,
        pinsIn: snap.pinsIn,
        pinsOut: snap.pinsOut,
        pinsInCount: m.pinsInCount,
        pinsOutCount: m.pinsOutCount,
        edgePins: this.edgePins(i),
        sensorPins: this.sensorPinsOf(i),
        gdn: {
          sel: st.sel,
          pendingWords: st.pending.length,
          ttl: st.ttl,
          inboxPending: st.inbox.length,
          outboxPending: st.outbox.length,
          txCount: st.txCount,
          rxCount: st.rxCount,
          postDrops: st.postDrops,
          overflow: st.overflow,
          lastSrc: st.lastSrc,
        },
        txTotal: this.txAccum[i].length,
      };
    });
    const links: GdnLinkSnapshot[] = this.net.links.map((l, i) => ({
      label: l.label,
      a: this.net.nodes[l.a].name,
      b: this.net.nodes[l.b].name,
      latency: l.latency,
      bw: l.bw,
      up: this.linkState[i].up,
      inFlight: this.inFlightOn(i),
      sent: this.linkState[i].sent,
      delivered: this.linkState[i].delivered,
      cutDrops: this.linkState[i].cutDrops,
    }));
    const agents: GdnAgentSnapshot[] = this.net.agents.map((a, i) => ({
      name: a.name,
      kind: a.kind,
      node: this.net.nodes[a.node].name,
      emissions: this.agentState[i].emissions,
      lastValue: this.agentState[i].lastValue,
    }));
    return {
      net: this.net.name,
      tick: this.netTick,
      nodes,
      links,
      agents,
      flights: this.flights.length + this.selfFlights.length,
      totals: { ...this.totals, drops: { ...this.totals.drops } },
      windowBase: this.net.windowBase,
      journalLength: this.journal.length,
      worldHash: this.worldHash,
      stateHash: this.stateHash(),
      alive: this.alive,
      haltedAll: this.haltedAll,
      faults: this.machines
        .map((m, i) => (m.fault ? `[${this.net.nodes[i].name}] ${m.fault}` : null))
        .filter((x): x is string => x !== null),
    };
  }

  /** The network attestation: every node, every queue, every flight. */
  stateHash(): string {
    const nodeHashes = this.machines.map((m, i) => {
      const snap = m.snapshot();
      return stateHashOf({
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
        mem: Array.from(m.mem),
        txAccum: this.txAccum[i],
      });
    });
    const dgCanonical = (d: Datagram) => [d.seq, d.src, d.dst, d.ttl, d.bornTick, ...d.words.map((w) => w | 0)];
    const gdnState = this.gdn.map((st) => ({
      sel: st.sel,
      pending: st.pending.map((w) => w | 0),
      ttl: st.ttl,
      outbox: st.outbox.map(dgCanonical),
      inbox: st.inbox.map(dgCanonical),
      txCount: st.txCount,
      rxCount: st.rxCount,
      postDrops: st.postDrops,
      overflow: st.overflow,
      lastSrc: st.lastSrc,
    }));
    const links = this.linkState.map((st) => [st.up ? 1 : 0, st.creditsA, st.creditsB, st.sent, st.delivered, st.cutDrops]);
    const flights = this.flights.map((f) => [f.dg.seq, f.link, f.aToB ? 1 : 0, f.remaining]);
    const selfs = this.selfFlights.map((f) => [f.dg.seq, f.remaining]);
    const agents = this.agentState.map((st) => [st.stream, st.emissions, st.lastValue]);
    return sha256Hex(
      canonicalJson({
        v: 1,
        net: this.net.name,
        tick: this.netTick,
        nodes: nodeHashes,
        gdn: gdnState,
        links,
        flights,
        selfs,
        agents,
        totals: this.totals,
        dgSeq: this.nextDgSeq,
      }),
    );
  }

  get digest(): string {
    return this.stateHash().slice(0, 8);
  }
}

/** xorshift32 — the seeded sensor stream. */
function xorshift32(x: number): number {
  let s = x | 0;
  s ^= s << 13;
  s ^= s >>> 17;
  s ^= s << 5;
  return s >>> 0;
}

/* ========================================================================== *
 *  Replay — the NET Twin Proof
 * ========================================================================== */

export interface NetReplayAttestation {
  worldHash: string;
  stateHash: string;
  tick: number;
  eventsApplied: number;
  faults: string[];
}

/**
 * Deterministically re-execute a checked net + journal on a FRESH private
 * Network. Mirrors the Network's semantics exactly — same guards bypassed
 * (the journal IS the record), same phases, same delivery order.
 */
export function replayNet(net: CheckedNet, journal: NetEvent[]): NetReplayAttestation {
  const nw = new Network({ net });
  for (const ev of journal) {
    switch (ev.op) {
      case "pin":
        nw.machines[ev.node].setPin(ev.pin, ev.value === 1);
        break;
      case "rx":
        nw.machines[ev.node].feedRx(ev.bytes);
        break;
      case "inject":
        nw.rawInjectForReplay(ev.node, ev.words);
        break;
      case "fail": {
        const idx = nw.net.links.findIndex((l) => l.a === ev.a && l.b === ev.b);
        if (idx >= 0) nw.cutLinkForReplay(idx);
        break;
      }
      case "restore": {
        const idx = nw.net.links.findIndex((l) => l.a === ev.a && l.b === ev.b);
        if (idx >= 0) nw.restoreLinkForReplay(idx);
        break;
      }
      case "reset":
        nw.powerCycle();
        break;
      case "run":
        for (let i = 0; i < ev.ticks; i++) nw.tickOnce();
        break;
    }
    nw.worldHash = foldNetHash(nw.worldHash, ev);
  }
  return {
    worldHash: nw.worldHash,
    stateHash: nw.stateHash(),
    tick: nw.netTick,
    eventsApplied: journal.length,
    faults: nw.machines
      .map((m, i) => (m.fault ? `[${net.nodes[i].name}] ${m.fault}` : null))
      .filter((x): x is string => x !== null),
  };
}

export interface NetTwinProof {
  match: boolean;
  live: { worldHash: string; stateHash: string; tick: number };
  replay: { worldHash: string; stateHash: string; tick: number };
  eventsReplayed: number;
}

/**
 * THE NET TWIN PROOF — re-execute the network's journal on a fresh,
 * identically-constructed Network and compare attestations. If the world
 * inputs and the fabric's reaction are honestly recorded, the hashes match.
 */
export function netTwinProof(nw: Network): NetTwinProof {
  const rep = replayNet(nw.net, nw.journal);
  const live = { worldHash: nw.worldHash, stateHash: nw.stateHash(), tick: nw.netTick };
  return {
    match: rep.worldHash === live.worldHash && rep.stateHash === live.stateHash && rep.tick === live.tick,
    live,
    replay: { worldHash: rep.worldHash, stateHash: rep.stateHash, tick: rep.tick },
    eventsReplayed: rep.eventsApplied,
  };
}

/* ========================================================================== *
 *  GSN-1 — the network session artifact (.gsn)
 * ========================================================================== */

export const GSN_AUTHORS = [
  "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
  "Z.AI",
  "The GSIC-21 Community",
];

export interface GsnResult {
  tick: number;
  worldHash: string;
  networkHash: string;
  journalLength: number;
  sent: number;
  delivered: number;
  drops: { ttl: number; noroute: number; down: number; cut: number; overflow: number };
  nodeDigests: { name: string; state: string; cycle: number; ereg: number; txTotal: number }[];
}

export interface GsnArtifact {
  gsn: {
    format: typeof GSN_FORMAT;
    version: string;
    tool: string;
    createdAt: string;
    authors: string[];
  };
  net: {
    name: string;
    version: string;
    nodeCount: number;
    linkCount: number;
    agentCount: number;
    source: string;
  };
  journal: NetEvent[];
  result: GsnResult;
}

/** Record a live run into a GSN-1 session — the network remembers. */
export function recordNetSession(nw: Network): GsnArtifact {
  const snap = nw.snapshot();
  return {
    gsn: {
      format: GSN_FORMAT,
      version: GDN_VERSION,
      tool: GDN_TOOL,
      createdAt: new Date().toISOString(),
      authors: GSN_AUTHORS,
    },
    net: {
      name: nw.net.name,
      version: nw.net.version,
      nodeCount: nw.net.nodes.length,
      linkCount: nw.net.links.length,
      agentCount: nw.net.agents.length,
      source: serializeNetSource(nw.net),
    },
    journal: nw.journal,
    result: {
      tick: nw.netTick,
      worldHash: nw.worldHash,
      networkHash: nw.stateHash(),
      journalLength: nw.journal.length,
      sent: snap.totals.sent,
      delivered: snap.totals.delivered,
      drops: { ...snap.totals.drops },
      nodeDigests: snap.nodes.map((n) => ({
        name: n.name,
        state: n.state,
        cycle: n.cycle,
        ereg: n.ereg,
        txTotal: n.txTotal,
      })),
    },
  };
}

/** Regenerate canonical GDN source from a checked net (session embedding). */
export function serializeNetSource(net: CheckedNet): string {
  const head = `net ${net.name} {
    version "${net.version}"
    vendor  "${net.vendor}"`;
  const nodes = net.nodes
    .map((n) => `    node ${n.name} { chip ${n.chipRef}  rate ${n.rate}  program {\n${n.program
      .split("\n")
      .map((l) => "        " + l)
      .join("\n")}\n    } }`)
    .join("\n");
  const links = net.links
    .map((l) => `    link { ${net.nodes[l.a].name} <-> ${net.nodes[l.b].name}  latency ${l.latency}  bw ${l.bw}${l.down ? "  down" : ""} }`)
    .join("\n");
  const routes = net.manualRoutes
    .map((r) => `    route { ${net.nodes[r.from].name} to ${net.nodes[r.to].name} via ${net.nodes[r.via].name} }`)
    .join("\n");
  const agents = net.agents
    .map((a) => {
      const fields = [`kind ${a.kind}`, `attach ${net.nodes[a.node].name}`];
      if (a.kind === "sensor") {
        fields.push(`seed ${a.seed}`, `every ${a.every}`, `pins ${a.first}..${a.last}`, `mode ${a.mode}`);
      } else if (a.kind === "monitor") {
        fields.push(`watch ${a.first}..${a.last}`);
      }
      return `    agent ${a.name} { ${fields.join("  ") } }`;
    })
    .join("\n");
  const window = net.windowBase === Math.max(256, Math.min(...net.nodes.map((n) => n.chip.memWords)) - 32)
    ? "    window auto"
    : `    window ${net.windowBase}`;
  const body = [head, window, nodes, links, routes, agents].filter((s) => s.length > 0).join("\n");
  return `${body}\n}`;
}

export function serializeNetSession(a: GsnArtifact): string {
  return JSON.stringify(a, null, 2) + "\n";
}

export interface ParsedNetSession {
  ok: boolean;
  artifact?: GsnArtifact;
  error?: string;
}

export function parseNetSession(text: string): ParsedNetSession {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON — a .gsn session must be a GSN-1 JSON document." };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Session must be a JSON object." };
  const a = raw as Partial<GsnArtifact> & Record<string, unknown>;
  if (!a.gsn || typeof a.gsn !== "object" || a.gsn.format !== GSN_FORMAT) {
    return { ok: false, error: `Missing gsn.format "${GSN_FORMAT}" — this is not a GSIC network session.` };
  }
  if (!a.net || typeof a.net.source !== "string") return { ok: false, error: "Missing embedded GDN source." };
  if (!Array.isArray(a.journal)) return { ok: false, error: "Missing journal." };
  if (!a.result || typeof a.result.networkHash !== "string") return { ok: false, error: "Missing result block." };
  return { ok: true, artifact: a as GsnArtifact };
}

export interface NetSessionVerifyResult {
  ok: boolean;
  reason?: string;
  replay?: NetReplayAttestation;
  expected?: GsnResult;
}

/**
 * Verify a session ON THIS MACHINE: recompile the embedded source, replay the
 * journal on a fresh Network, compare the attestation to the embedded one.
 * You never trust the author — the session proves itself.
 */
export function verifyNetSession(
  a: GsnArtifact,
  resolveChip: ChipResolver,
): NetSessionVerifyResult {
  const compile = compileNet(a.net.source, resolveChip);
  if (!compile.ok || !compile.net) {
    return { ok: false, reason: `Embedded net source does not compile: ${compile.errors[0]?.message ?? "unknown"}` };
  }
  const replay = replayNet(compile.net, a.journal);
  const match =
    replay.worldHash === a.result.worldHash &&
    replay.stateHash === a.result.networkHash &&
    replay.tick === a.result.tick;
  return {
    ok: match,
    reason: match ? undefined : "Replayed attestation differs from the embedded result — the session does not prove itself.",
    replay,
    expected: a.result,
  };
}
