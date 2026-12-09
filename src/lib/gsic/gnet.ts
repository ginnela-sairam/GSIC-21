/**
 * ============================================================================
 *  GSIC-21 · GNet — Language #4: the interconnect topology language
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  GNet describes BOARDS: which chips are mounted in which sockets, how their
 *  pins are wired together, which buses cross the board — and where the GICP
 *  mailbox window lives. One text file is one virtual backplane:
 *
 *      board RING-3 {
 *          version "1.0.0"
 *          socket A { chip PRAGATI-G1  rate 8  program { …GASM… } }
 *          socket B { chip PRAGATI-G1  rate 8  program { …GASM… } }
 *          wire { A.OUT0 -> B.IN0 }
 *          mailbox { base auto  sockets A, B }
 *      }
 *
 *  Pipeline:  source → lexer → parser → semantic checker → CheckedBoard
 *  The checker resolves chips through an injected resolver (built-in chips,
 *  fabricated artifacts, MY CHIP — anything that can produce a
 *  ChipDefinition), assembles every socket program on its own chip, and
 *  validates the whole interconnect: pin geometry, single-driver nets,
 *  double-driven inputs, mailbox window fit. A board that compiles here can
 *  be instantiated on the Backplane immediately (cluster.ts).
 *
 *  DETERMINISM: a board is a pure function of its source. Same source, same
 *  chips, same programs ⇒ same topology, same wires, same mailbox, forever.
 * ============================================================================
 */

import type { ChipDefinition } from "./isa-spec";
import { assemble, type AsmResult } from "./assembler";
import type { LintFinding } from "./fabric";

/* ========================================================================== *
 *  Diagnostics
 * ========================================================================== */

export interface GnetError {
  line: number;
  message: string;
}

export interface GnetWarning {
  line: number;
  message: string;
}

/* ========================================================================== *
 *  Program-block pre-scan
 *
 *  GASM is not GNet: it has ';', ':', '\'A\'' and other characters the GNet
 *  lexer rightly rejects on board level. So BEFORE lexing, every
 *  `program { … }` block is lifted out verbatim (line-based) and replaced by
 *  a synthetic `program "§N§"` line; the parser re-injects the raw text by
 *  index. Blank padding keeps every line number stable for diagnostics.
 * ========================================================================== */

interface ProgramBlock {
  text: string;
  /** 1-based line of the first program body line. */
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
    const closeRel = src.indexOf("}", openStart);
    if (closeRel === -1) {
      // Unterminated program block — take the rest; the parser will report it.
      programs.push({ text: src.slice(openStart), startLine: lineOf(src, openStart) });
      src = src.slice(0, m.index) + `program "\u00A7${programs.length - 1}\u00A7"`;
      break;
    }
    const body = src.slice(openStart, closeRel);
    programs.push({ text: body, startLine: lineOf(src, openStart) });
    const idx = programs.length - 1;
    // Preserve the line count: one synthetic line per line the block spanned.
    const newlines = (body.match(/\n/g) ?? []).length;
    const replacement = `program "\u00A7${idx}\u00A7"` + "\n".repeat(newlines);
    src = src.slice(0, m.index) + replacement + src.slice(closeRel + 1);
  }
  return { source2: src, programs };
}

/* ========================================================================== *
 *  Lexer
 * ========================================================================== */

type TokKind =
  | "ident"
  | "number"
  | "string"
  | "arrow"
  | "lbrace"
  | "rbrace"
  | "lbracket"
  | "rbracket"
  | "comma"
  | "dot"
  | "range" // ..
  | "eof";

interface Tok {
  kind: TokKind;
  text: string;
  line: number;
}

function lexGnet(source: string): { toks: Tok[]; errors: GnetError[] } {
  const toks: Tok[] = [];
  const errors: GnetError[] = [];
  let i = 0;
  let line = 1;
  const n = source.length;

  const isIdentStart = (c: string) => /[A-Za-z_]/.test(c);
  const isIdentChar = (c: string) => /[A-Za-z0-9_]/.test(c);

  while (i < n) {
    const c = source[i];
    // whitespace
    if (c === "\n") { line++; i++; continue; }
    if (c === " " || c === "\t" || c === "\r") { i++; continue; }
    // comments — //, /* */ and ';' (GASM habit welcome on board level)
    if (c === ";") {
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && source[i + 1] === "/") {
      while (i < n && source[i] !== "\n") i++;
      continue;
    }
    if (c === "/" && source[i + 1] === "*") {
      i += 2;
      while (i < n && !(source[i] === "*" && source[i + 1] === "/")) {
        if (source[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }
    // string literal — plain, no escapes (descriptions)
    if (c === '"') {
      const startLine = line;
      let j = i + 1;
      let text = "";
      while (j < n && source[j] !== '"' && source[j] !== "\n") {
        text += source[j];
        j++;
      }
      if (j >= n || source[j] === "\n") {
        errors.push({ line: startLine, message: "Unterminated string literal." });
        i = j;
        continue;
      }
      toks.push({ kind: "string", text, line: startLine });
      i = j + 1;
      continue;
    }
    // arrow before ident (idents may contain '-')
    if (c === "-" && source[i + 1] === ">") {
      toks.push({ kind: "arrow", text: "->", line });
      i += 2;
      continue;
    }
    // range
    if (c === "." && source[i + 1] === ".") {
      toks.push({ kind: "range", text: "..", line });
      i += 2;
      continue;
    }
    // number (decimal or 0x hex)
    if (/[0-9]/.test(c)) {
      let j = i;
      if (c === "0" && (source[i + 1] === "x" || source[i + 1] === "X")) {
        j = i + 2;
        while (j < n && /[0-9a-fA-F]/.test(source[j])) j++;
      } else {
        while (j < n && /[0-9]/.test(source[j])) j++;
      }
      toks.push({ kind: "number", text: source.slice(i, j), line });
      i = j;
      continue;
    }
    // ident — [A-Za-z_][A-Za-z0-9_-]*, but never swallow "->"
    if (isIdentStart(c)) {
      let j = i + 1;
      while (j < n) {
        const d = source[j];
        if (d === "-" && source[j + 1] === ">") break; // arrow wins
        if (isIdentChar(d) || d === "-") { j++; continue; }
        break;
      }
      toks.push({ kind: "ident", text: source.slice(i, j), line });
      i = j;
      continue;
    }
    // punctuation
    if (c === "{") { toks.push({ kind: "lbrace", text: "{", line }); i++; continue; }
    if (c === "}") { toks.push({ kind: "rbrace", text: "}", line }); i++; continue; }
    if (c === "[") { toks.push({ kind: "lbracket", text: "[", line }); i++; continue; }
    if (c === "]") { toks.push({ kind: "rbracket", text: "]", line }); i++; continue; }
    if (c === ",") { toks.push({ kind: "comma", text: ",", line }); i++; continue; }
    if (c === ".") { toks.push({ kind: "dot", text: ".", line }); i++; continue; }
    errors.push({ line, message: `Unexpected character '${c}'.` });
    i++;
  }
  toks.push({ kind: "eof", text: "", line });
  return { toks, errors };
}

/* ========================================================================== *
 *  AST
 * ========================================================================== */

export interface PinRefAst {
  line: number;
  sock: string;
  dir: "in" | "out";
  pin: number;
}

export interface PinRangeAst {
  line: number;
  sock: string;
  dir: "in" | "out";
  start: number;
  end: number;
}

export interface SocketAst {
  line: number;
  name: string;
  chipRef: string;
  chipIsQuoted: boolean;
  rate: number | null;
  programText: string | null;
  programLine: number; // 1-based line of the first program body line
}

export interface WireAst {
  line: number;
  from: PinRefAst;
  to: PinRefAst[];
}

export interface BusAst {
  line: number;
  name: string;
  width: number;
  drive: PinRangeAst | null;
  listens: PinRangeAst[];
}

export interface MailboxAst {
  line: number;
  base: number | null | "auto";
  sockets: string[];
}

export interface BoardAst {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  sockets: SocketAst[];
  wires: WireAst[];
  buses: BusAst[];
  mailbox: MailboxAst | null;
}

/* ========================================================================== *
 *  Parser
 * ========================================================================== */

class Parser {
  private pos = 0;
  readonly errors: GnetError[] = [];

  constructor(private readonly toks: Tok[], private readonly programs: ProgramBlock[]) {}

  private peek(): Tok {
    return this.toks[this.pos];
  }
  private next(): Tok {
    return this.toks[this.pos++];
  }
  private err(line: number, message: string): void {
    this.errors.push({ line, message });
  }
  private expect(kind: TokKind, what: string): Tok | null {
    const t = this.peek();
    if (t.kind !== kind) {
      this.err(t.line, `Expected ${what}, found '${t.text || "end of file"}'.`);
      return null;
    }
    return this.next();
  }
  private expectKw(kw: string): boolean {
    const t = this.peek();
    if (t.kind === "ident" && t.text === kw) { this.pos++; return true; }
    this.err(t.line, `Expected keyword '${kw}', found '${t.text || "end of file"}'.`);
    return false;
  }
  private isKw(kw: string): boolean {
    const t = this.peek();
    return t.kind === "ident" && t.text === kw;
  }

  parseBoard(): BoardAst | null {
    const head = this.peek();
    if (!this.expectKw("board")) return null;
    const nameTok = this.expect("ident", "a board name (e.g. RING-3)");
    if (!nameTok) return null;
    if (!this.expect("lbrace", "'{' to open the board body")) return null;

    const ast: BoardAst = {
      name: nameTok.text,
      version: "1.0.0",
      vendor: "GSIC Community",
      desc: "",
      sockets: [],
      wires: [],
      buses: [],
      mailbox: null,
    };

    while (this.peek().kind !== "eof" && this.peek().kind !== "rbrace") {
      const t = this.peek();
      if (t.kind !== "ident") {
        this.err(t.line, `Expected a board section (socket / wire / bus / mailbox / version / vendor / desc), found '${t.text}'.`);
        this.next();
        continue;
      }
      switch (t.text) {
        case "version": {
          this.next();
          const s = this.expect("string", "a version string");
          if (s) ast.version = s.text;
          break;
        }
        case "vendor": {
          this.next();
          const s = this.expect("string", "a vendor string");
          if (s) ast.vendor = s.text;
          break;
        }
        case "desc": {
          this.next();
          const s = this.expect("string", "a description string");
          if (s) ast.desc = s.text;
          break;
        }
        case "socket": {
          const sock = this.parseSocket();
          if (sock) ast.sockets.push(sock);
          break;
        }
        case "wire": {
          const w = this.parseWire();
          if (w) ast.wires.push(w);
          break;
        }
        case "bus": {
          const b = this.parseBus();
          if (b) ast.buses.push(b);
          break;
        }
        case "mailbox": {
          const mb = this.parseMailbox();
          if (mb) ast.mailbox = mb;
          break;
        }
        default:
          this.err(t.line, `Unknown board section '${t.text}' (expected socket, wire, bus, mailbox, version, vendor or desc).`);
          this.next();
      }
    }
    this.expect("rbrace", "'}' to close the board body");
    if (this.peek().kind !== "eof") {
      this.err(this.peek().line, "Unexpected content after the board's closing '}'.");
    }
    return this.errors.length === 0 ? ast : null;
  }

  private parseSocket(): SocketAst | null {
    const line = this.peek().line;
    if (!this.expectKw("socket")) return null;
    const name = this.expect("ident", "a socket name (A, CPU, SENSOR…)");
    if (!name) return null;
    if (!this.expect("lbrace", "'{' to open the socket body")) return null;

    const sock: SocketAst = {
      line,
      name: name.text,
      chipRef: "",
      chipIsQuoted: false,
      rate: null,
      programText: null,
      programLine: 0,
    };

    while (this.peek().kind !== "eof" && this.peek().kind !== "rbrace") {
      const t = this.peek();
      if (t.kind === "ident" && t.text === "chip") {
        this.next();
        const ref = this.peek();
        if (ref.kind === "ident") { sock.chipRef = ref.text; sock.chipIsQuoted = false; this.next(); }
        else if (ref.kind === "string") { sock.chipRef = ref.text; sock.chipIsQuoted = true; this.next(); }
        else this.err(ref.line, "Expected a chip reference (PRAGATI-G1) or a quoted artifact id (\"MYCHIP@ab12cd34\").");
      } else if (t.kind === "ident" && t.text === "rate") {
        this.next();
        const num = this.expect("number", "an instruction budget per board tick (rate 8)");
        if (num) sock.rate = parseNum(num.text);
      } else if (t.kind === "ident" && t.text === "program") {
        this.next();
        const ref = this.expect("string", "a program block");
        if (!ref) return null;
        const m = /^\u00A7(\d+)\u00A7$/.exec(ref.text);
        if (!m) {
          this.err(ref.line, "A socket's program must be a raw { … } block, not a string.");
          return null;
        }
        const blk = this.programs[Number(m[1])];
        if (!blk) {
          this.err(ref.line, "Internal: program block index out of range.");
          return null;
        }
        sock.programText = blk.text;
        sock.programLine = blk.startLine;
      } else {
        this.err(t.line, `Unknown socket field '${t.text}' (expected chip, rate or program).`);
        this.next();
      }
    }
    this.expect("rbrace", "'}' to close the socket body");
    return sock;
  }

  private parsePinRef(): PinRefAst | null {
    const t = this.expect("ident", "a pin reference like A.OUT3 or B.IN0");
    if (!t) return null;
    if (!this.expect("dot", "'.' in a pin reference (A.OUT3)")) return null;
    const pinTok = this.expect("ident", "a pin name like IN0 or OUT12");
    if (!pinTok) return null;
    const m = /^(IN|OUT)(\d+)$/.exec(pinTok.text);
    if (!m) {
      this.err(pinTok.line, `'${pinTok.text}' is not a pin name — use IN0..IN31 or OUT0..OUT31.`);
      return null;
    }
    return {
      line: t.line,
      sock: t.text,
      dir: m[1] === "IN" ? "in" : "out",
      pin: parseInt(m[2], 10),
    };
  }

  private parsePinRange(): PinRangeAst | null {
    const t = this.expect("ident", "a socket name");
    if (!t) return null;
    if (!this.expect("dot", "'.' in a pin range (A.OUT[0..3])")) return null;
    const dirTok = this.expect("ident", "IN or OUT");
    if (!dirTok) return null;
    if (dirTok.text !== "IN" && dirTok.text !== "OUT") {
      this.err(dirTok.line, `'${dirTok.text}' is not a direction — use IN or OUT.`);
      return null;
    }
    if (!this.expect("lbracket", "'[' to open a pin range")) return null;
    const a = this.expect("number", "the first pin of the range");
    if (!a) return null;
    if (!this.expect("range", "'..' inside a pin range")) return null;
    const b = this.expect("number", "the last pin of the range");
    if (!b) return null;
    if (!this.expect("rbracket", "']' to close a pin range")) return null;
    return {
      line: t.line,
      sock: t.text,
      dir: dirTok.text === "IN" ? "in" : "out",
      start: parseNum(a.text),
      end: parseNum(b.text),
    };
  }

  private parseWire(): WireAst | null {
    const line = this.peek().line;
    if (!this.expectKw("wire")) return null;
    if (!this.expect("lbrace", "'{' to open the wire body")) return null;
    const from = this.parsePinRef();
    if (!from) return null;
    if (!this.expect("arrow", "'->' between the driver and the receivers")) return null;
    const to: PinRefAst[] = [];
    for (;;) {
      const r = this.parsePinRef();
      if (!r) return null;
      to.push(r);
      if (this.peek().kind === "comma") { this.next(); continue; }
      break;
    }
    if (!this.expect("rbrace", "'}' to close the wire body")) return null;
    return { line, from, to };
  }

  private parseBus(): BusAst | null {
    const line = this.peek().line;
    if (!this.expectKw("bus")) return null;
    const name = this.expect("ident", "a bus name");
    if (!name) return null;
    if (!this.expect("lbracket", "'[' after the bus name")) return null;
    const w = this.expect("number", "the bus width in bits");
    if (!w) return null;
    if (!this.expect("rbracket", "']' after the bus width")) return null;
    if (!this.expect("lbrace", "'{' to open the bus body")) return null;

    const bus: BusAst = { line, name: name.text, width: parseNum(w.text), drive: null, listens: [] };
    while (this.peek().kind !== "eof" && this.peek().kind !== "rbrace") {
      const t = this.peek();
      if (t.kind === "ident" && t.text === "drive") {
        this.next();
        const r = this.parsePinRange();
        if (r) bus.drive = r;
      } else if (t.kind === "ident" && t.text === "listen") {
        this.next();
        const r = this.parsePinRange();
        if (r) bus.listens.push(r);
      } else {
        this.err(t.line, `Unknown bus field '${t.text}' (expected drive or listen).`);
        this.next();
      }
    }
    this.expect("rbrace", "'}' to close the bus body");
    return bus;
  }

  private parseMailbox(): MailboxAst | null {
    const line = this.peek().line;
    if (!this.expectKw("mailbox")) return null;
    if (!this.expect("lbrace", "'{' to open the mailbox body")) return null;
    const mb: MailboxAst = { line, base: "auto", sockets: [] };
    while (this.peek().kind !== "eof" && this.peek().kind !== "rbrace") {
      const t = this.peek();
      if (t.kind === "ident" && t.text === "base") {
        this.next();
        const b = this.peek();
        if (b.kind === "ident" && b.text === "auto") { mb.base = "auto"; this.next(); }
        else if (b.kind === "number") { mb.base = parseNum(b.text); this.next(); }
        else this.err(b.line, "Expected 'auto' or a word address (mailbox { base 4000 … }).");
      } else if (t.kind === "ident" && t.text === "sockets") {
        this.next();
        for (;;) {
          const s = this.expect("ident", "a socket name");
          if (!s) return null;
          mb.sockets.push(s.text);
          if (this.peek().kind === "comma") { this.next(); continue; }
          break;
        }
      } else {
        this.err(t.line, `Unknown mailbox field '${t.text}' (expected base or sockets).`);
        this.next();
      }
    }
    this.expect("rbrace", "'}' to close the mailbox body");
    return mb;
  }
}

function parseNum(text: string): number {
  if (/^0[xX]/.test(text)) return parseInt(text.slice(2), 16);
  return parseInt(text, 10);
}

/* ========================================================================== *
 *  The checked board — what the Backplane consumes
 * ========================================================================== */

/** How a socket's chip is resolved: a built-in name or an artifact id. */
export type ChipResolver = (ref: string) => ChipDefinition | null;

export interface CheckedSocket {
  name: string;
  chipRef: string;
  chip: ChipDefinition;
  /** Instructions retired per board tick. */
  rate: number;
  /** Raw GASM source (as written in the program block). */
  program: string;
  /** Assembled image + entry (assembled on the socket's own chip). */
  image: number[];
  entry: number;
  line: number;
}

export interface CheckedWire {
  label: string;
  from: { sock: string; pin: number };
  to: { sock: string; pin: number }[];
  line: number;
}

export interface CheckedBus {
  name: string;
  width: number;
  drive: { sock: string; start: number };
  listens: { sock: string; start: number }[];
  line: number;
}

export interface CheckedMailbox {
  present: boolean;
  /** Word address of the 16-word GICP window in every participating socket. */
  base: number;
  /** Socket indices (into CheckedBoard.sockets) that carry the window. */
  sockets: number[];
}

export interface CheckedBoard {
  name: string;
  version: string;
  vendor: string;
  desc: string;
  sockets: CheckedSocket[];
  wires: CheckedWire[];
  buses: CheckedBus[];
  mailbox: CheckedMailbox;
  /**
   * Input pins owned by nets: "SOCK:PIN" → net label. The journal may only
   * drive pins that are NOT in this map (the world cannot fight a wire).
   */
  ownedInputs: Map<string, string>;
  lint: LintFinding[];
}

export interface GnetResult {
  ok: boolean;
  board?: CheckedBoard;
  errors: GnetError[];
  warnings: GnetWarning[];
}

/* ========================================================================== *
 *  The semantic checker
 * ========================================================================== */

export const GNET_LIMITS = {
  maxSockets: 12,
  maxRate: 4096,
  maxBusWidth: 32,
  mailboxWindow: 16,
} as const;

export function compileGnet(source: string, resolveChip: ChipResolver): GnetResult {
  const lineCount = source.split("\n").length;
  const scan = preScanPrograms(source);
  const lex = lexGnet(scan.source2);
  if (lex.errors.length > 0) {
    return { ok: false, errors: lex.errors, warnings: [] };
  }
  const parser = new Parser(lex.toks, scan.programs);
  const ast = parser.parseBoard();
  if (!ast || parser.errors.length > 0) {
    return { ok: false, errors: parser.errors.length ? parser.errors : [{ line: 1, message: "Could not parse the board." }], warnings: [] };
  }
  const check = checkBoard(ast, resolveChip);
  if (!check.board || check.errors.length > 0) {
    return { ok: false, errors: check.errors, warnings: check.warnings, board: undefined };
  }
  return { ok: true, board: check.board, errors: [], warnings: check.warnings };
}

function checkBoard(ast: BoardAst, resolveChip: ChipResolver): { board?: CheckedBoard; errors: GnetError[]; warnings: GnetWarning[] } {
  const errors: GnetError[] = [];
  const warnings: GnetWarning[] = [];
  const lint: LintFinding[] = [];

  /* ---- sockets ---- */
  const sockets: CheckedSocket[] = [];
  const sockIndex = new Map<string, number>();
  if (ast.sockets.length === 0) {
    errors.push({ line: ast.name ? 1 : 1, message: "A board needs at least one socket." });
  }
  if (ast.sockets.length > GNET_LIMITS.maxSockets) {
    errors.push({ line: ast.sockets[0].line, message: `${ast.sockets.length} sockets exceed the maximum of ${GNET_LIMITS.maxSockets}.` });
  }
  for (const s of ast.sockets) {
    if (!/^[A-Z][A-Z0-9_]*$/.test(s.name)) {
      errors.push({ line: s.line, message: `Socket name '${s.name}' must be UPPER_SNAKE (A, CPU, SENSOR_2…).` });
      continue;
    }
    if (sockIndex.has(s.name)) {
      errors.push({ line: s.line, message: `Socket '${s.name}' is declared twice.` });
      continue;
    }
    if (!s.chipRef) {
      errors.push({ line: s.line, message: `Socket '${s.name}' has no chip — add: chip PRAGATI-G1` });
      continue;
    }
    const chip = resolveChip(s.chipRef);
    if (!chip) {
      errors.push({ line: s.line, message: `Unknown chip '${s.chipRef}' in socket '${s.name}'.` });
      continue;
    }
    const rate = s.rate ?? 1;
    if (rate < 1 || rate > GNET_LIMITS.maxRate) {
      errors.push({ line: s.line, message: `rate ${rate} must be 1..${GNET_LIMITS.maxRate}.` });
      continue;
    }
    if (!s.programText || s.programText.trim().length === 0) {
      errors.push({ line: s.line, message: `Socket '${s.name}' has no program block.` });
      continue;
    }
    const program = s.programText;
    const asm: AsmResult = assemble(program, chip.extNames);
    if (!asm.ok) {
      const first = asm.errors[0];
      errors.push({
        line: s.programLine + (first ? first.line - 1 : 0),
        message: `Socket '${s.name}' program failed to assemble: ${first ? first.message : "unknown error"}`,
      });
      continue;
    }
    sockIndex.set(s.name, sockets.length);
    sockets.push({
      name: s.name,
      chipRef: s.chipRef,
      chip,
      rate,
      program,
      image: asm.image,
      entry: asm.entryAddr,
      line: s.line,
    });
  }
  if (errors.length > 0) return { errors, warnings };

  const sockByName = (name: string, line: number): CheckedSocket | null => {
    const i = sockIndex.get(name);
    if (i === undefined) {
      errors.push({ line, message: `Unknown socket '${name}'.` });
      return null;
    }
    return sockets[i];
  };

  /* ---- wires ---- */
  const ownedInputs = new Map<string, string>();
  const wires: CheckedWire[] = [];
  for (const w of ast.wires) {
    const from = sockByName(w.from.sock, w.line);
    if (!from) continue;
    if (w.from.dir !== "out") {
      errors.push({ line: w.line, message: `Wire driver ${w.from.sock}.${w.from.dir === "in" ? "IN" : "OUT"}${w.from.pin} must be an OUTPUT pin.` });
      continue;
    }
    if (w.from.pin >= from.chip.pinsOutCount) {
      errors.push({ line: w.line, message: `${from.name}.OUT${w.from.pin} does not exist — ${from.chip.name} has ${from.chip.pinsOutCount} output pins.` });
      continue;
    }
    if (w.to.length === 0) {
      errors.push({ line: w.line, message: "A wire needs at least one receiver." });
      continue;
    }
    const to: { sock: string; pin: number }[] = [];
    let ok = true;
    for (const r of w.to) {
      const rs = sockByName(r.sock, r.line);
      if (!rs) { ok = false; continue; }
      if (r.dir !== "in") {
        errors.push({ line: r.line, message: `Wire receiver ${r.sock}.OUT${r.pin} must be an INPUT pin.` });
        ok = false;
        continue;
      }
      if (r.pin >= rs.chip.pinsInCount) {
        errors.push({ line: r.line, message: `${rs.name}.IN${r.pin} does not exist — ${rs.chip.name} has ${rs.chip.pinsInCount} input pins.` });
        ok = false;
        continue;
      }
      const key = `${r.sock}:${r.pin}`;
      if (ownedInputs.has(key)) {
        errors.push({
          line: r.line,
          message: `Input pin ${r.sock}.IN${r.pin} is driven twice (${ownedInputs.get(key)} and this wire). One pin, one driver.`,
        });
        ok = false;
        continue;
      }
      ownedInputs.set(key, `wire ${w.from.sock}.OUT${w.from.pin}`);
      to.push({ sock: r.sock, pin: r.pin });
    }
    if (!ok) continue;
    wires.push({
      label: `${w.from.sock}.OUT${w.from.pin}`,
      from: { sock: w.from.sock, pin: w.from.pin },
      to,
      line: w.line,
    });
  }

  /* ---- buses ---- */
  const busNames = new Set<string>();
  const buses: CheckedBus[] = [];
  for (const b of ast.buses) {
    if (busNames.has(b.name)) {
      errors.push({ line: b.line, message: `Bus '${b.name}' is declared twice.` });
      continue;
    }
    busNames.add(b.name);
    if (b.width < 1 || b.width > GNET_LIMITS.maxBusWidth) {
      errors.push({ line: b.line, message: `Bus '${b.name}' width ${b.width} must be 1..${GNET_LIMITS.maxBusWidth}.` });
      continue;
    }
    if (!b.drive) {
      errors.push({ line: b.line, message: `Bus '${b.name}' has no drive — a net needs exactly one driver.` });
      continue;
    }
    if (b.listens.length === 0) {
      errors.push({ line: b.line, message: `Bus '${b.name}' has no listeners.` });
      continue;
    }
    const d = b.drive;
    const ds = sockByName(d.sock, d.line);
    if (!ds) continue;
    if (d.dir !== "out") {
      errors.push({ line: d.line, message: `Bus '${b.name}' drive must be an OUT range.` });
      continue;
    }
    if (d.end - d.start + 1 !== b.width) {
      errors.push({ line: d.line, message: `Bus '${b.name}' is ${b.width} bits wide but the drive range ${d.start}..${d.end} is ${d.end - d.start + 1}.` });
      continue;
    }
    if (d.start + b.width > ds.chip.pinsOutCount) {
      errors.push({ line: d.line, message: `${ds.name}.OUT[${d.start}..${d.end}] runs past ${ds.chip.name}'s ${ds.chip.pinsOutCount} output pins.` });
      continue;
    }
    const listens: { sock: string; start: number }[] = [];
    let ok = true;
    for (const l of b.listens) {
      const ls = sockByName(l.sock, l.line);
      if (!ls) { ok = false; continue; }
      if (l.dir !== "in") {
        errors.push({ line: l.line, message: `Bus '${b.name}' listen must be an IN range.` });
        ok = false;
        continue;
      }
      if (l.end - l.start + 1 !== b.width) {
        errors.push({ line: l.line, message: `Bus '${b.name}' is ${b.width} bits wide but the listen range ${l.start}..${l.end} is ${l.end - l.start + 1}.` });
        ok = false;
        continue;
      }
      if (l.start + b.width > ls.chip.pinsInCount) {
        errors.push({ line: l.line, message: `${ls.name}.IN[${l.start}..${l.end}] runs past ${ls.chip.name}'s ${ls.chip.pinsInCount} input pins.` });
        ok = false;
        continue;
      }
      for (let k = 0; k < b.width; k++) {
        const key = `${l.sock}:${l.start + k}`;
        if (ownedInputs.has(key)) {
          errors.push({
            line: l.line,
            message: `Input pin ${l.sock}.IN${l.start + k} is driven twice (${ownedInputs.get(key)} and bus ${b.name}). One pin, one driver.`,
          });
          ok = false;
        }
        ownedInputs.set(key, `bus ${b.name}[${k}]`);
      }
      listens.push({ sock: l.sock, start: l.start });
    }
    if (!ok) continue;
    buses.push({ name: b.name, width: b.width, drive: { sock: d.sock, start: d.start }, listens, line: b.line });
  }

  /* ---- mailbox ---- */
  let mailbox: CheckedMailbox = { present: false, base: 0, sockets: [] };
  if (ast.mailbox) {
    const mb = ast.mailbox;
    if (mb.sockets.length === 0) {
      errors.push({ line: mb.line, message: "A mailbox needs at least one socket (mailbox { sockets A, B })." });
    } else {
      const idxs: number[] = [];
      const seen = new Set<string>();
      let ok = true;
      for (const name of mb.sockets) {
        if (seen.has(name)) {
          errors.push({ line: mb.line, message: `Socket '${name}' appears twice in the mailbox.` });
          ok = false;
          continue;
        }
        seen.add(name);
        const s = sockByName(name, mb.line);
        if (!s) { ok = false; continue; }
        idxs.push(sockIndex.get(name)!);
      }
      if (ok && idxs.length > 0) {
        const minMem = Math.min(...idxs.map((i) => sockets[i].chip.memWords));
        let base: number;
        if (mb.base === "auto" || mb.base === null) {
          base = Math.max(256, minMem - 32);
        } else {
          base = mb.base;
        }
        if (base < 64) {
          errors.push({ line: mb.line, message: `Mailbox base ${base} is too low — the program lives at the bottom of memory.` });
        } else if (base + GNET_LIMITS.mailboxWindow > minMem) {
          errors.push({
            line: mb.line,
            message: `Mailbox window [${base}..${base + GNET_LIMITS.mailboxWindow}) does not fit the smallest participating die (${minMem} words).`,
          });
        } else {
          mailbox = { present: true, base, sockets: idxs };
          if (base < 512) {
            warnings.push({ line: mb.line, message: `Mailbox base ${base} leaves little room for programs — consider a higher base.` });
          }
        }
      }
    }
  }

  if (errors.length > 0) return { errors, warnings };

  /* ---- board-level lint (never blocks, always informs) ---- */
  const linkedSocks = new Set<string>();
  for (const w of wires) {
    linkedSocks.add(w.from.sock);
    for (const t of w.to) linkedSocks.add(t.sock);
  }
  for (const b of buses) {
    linkedSocks.add(b.drive.sock);
    for (const l of b.listens) linkedSocks.add(l.sock);
  }
  if (mailbox.present) for (const i of mailbox.sockets) linkedSocks.add(sockets[i].name);

  for (const s of sockets) {
    if (!linkedSocks.has(s.name)) {
      lint.push({
        severity: "warn",
        code: "GNT-W01",
        message: `Socket '${s.name}' is an island — no wires, buses or mailbox connect it to the board.`,
      });
    }
  }
  if (sockets.length === 1) {
    lint.push({
      severity: "info",
      code: "GNT-I01",
      message: "Single-socket board — this is a chip on a carrier; consider the plain Foundry socket instead.",
    });
  }
  const totalRate = sockets.reduce((a, s) => a + s.rate, 0);
  if (totalRate > 512) {
    lint.push({
      severity: "info",
      code: "GNT-I02",
      message: `Board retires up to ${totalRate} instructions per tick across ${sockets.length} sockets.`,
    });
  }
  for (const s of sockets) {
    if (mailbox.present && mailbox.sockets.includes(sockIndex.get(s.name)!) && s.image.length + s.entry > mailbox.base) {
      lint.push({
        severity: "warn",
        code: "GNT-W02",
        message: `Socket '${s.name}' program image (${s.image.length} words from ${s.entry}) reaches into the mailbox window at ${mailbox.base} — LD/ST there will hit GICP registers.`,
      });
    }
  }

  return {
    board: {
      name: ast.name,
      version: ast.version,
      vendor: ast.vendor,
      desc: ast.desc,
      sockets,
      wires,
      buses,
      mailbox,
      ownedInputs,
      lint,
    },
    errors,
    warnings,
  };
}

/** Render a checked board back to GNet source (round-trip for the composer). */
export function formatGnet(b: CheckedBoard): string {
  const out: string[] = [];
  out.push(`board ${b.name} {`);
  out.push(`    version "${b.version}"`);
  out.push(`    vendor "${b.vendor}"`);
  if (b.desc) out.push(`    desc "${b.desc}"`);
  out.push("");
  for (const s of b.sockets) {
    const quoted = s.chipRef.includes("@") ? `"${s.chipRef}"` : s.chipRef;
    out.push(`    socket ${s.name} {`);
    out.push(`        chip ${quoted}`);
    out.push(`        rate ${s.rate}`);
    out.push(`        program {`);
    // Canonical form (fixpoint under parse∘format): every GASM line trimmed
    // and re-indented; leading/trailing blank lines dropped.
    const plines = s.program.split("\n");
    while (plines.length > 0 && plines[0].trim() === "") plines.shift();
    while (plines.length > 0 && plines[plines.length - 1].trim() === "") plines.pop();
    for (const ln of plines) out.push(`            ${ln.trim()}`);
    out.push(`        }`);
    out.push(`    }`);
    out.push("");
  }
  for (const w of b.wires) {
    out.push(`    wire { ${w.from.sock}.OUT${w.from.pin} -> ${w.to.map((t) => `${t.sock}.IN${t.pin}`).join(", ")} }`);
  }
  for (const bu of b.buses) {
    out.push(`    bus ${bu.name}[${bu.width}] {`);
    out.push(`        drive  ${bu.drive.sock}.OUT[${bu.drive.start}..${bu.drive.start + bu.width - 1}]`);
    for (const l of bu.listens) {
      out.push(`        listen ${l.sock}.IN[${l.start}..${l.start + bu.width - 1}]`);
    }
    out.push(`    }`);
  }
  if (b.mailbox.present) {
    out.push(`    mailbox { base ${b.mailbox.base}  sockets ${b.mailbox.sockets.map((i) => b.sockets[i].name).join(", ")} }`);
  }
  out.push(`}`);
  return out.join("\n") + "\n";
}
