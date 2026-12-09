/**
 * ============================================================================
 *  GSIC-21 · GFLOW — Language #3 (Iteration 5 "TEJAS")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  GFlow is the dataflow kernel language of the TEJAS fabric. You describe
 *  WHAT flows; the compiler decides WHERE on the PE grid it lives.
 *
 *      kernel matmul8 {
 *          desc "C = A×B, 8×8 — MACC chains, systolic reuse"
 *          in  A[64]
 *          in  B[64]
 *          out C[64]
 *          flow {
 *              for r in 0..7 {
 *                  for c in 0..7 {
 *                      acc = 0
 *                      for k in 0..7 {
 *                          acc = acc + A[r*8 + k] * B[k*8 + c]
 *                      }
 *                      C[r*8 + c] = acc
 *                  }
 *              }
 *          }
 *      }
 *
 *  COMPILATION PIPELINE (mirrors the Virtual Fab's philosophy):
 *
 *      source ──► LEX ──► PARSE ──► UNROLL+fuse ──► SCHEDULE ──► TEJAS-CFG-1
 *                (tok)   (AST)     (DFG + MACC)    (waves+PEs)   (fabric
 *                                                            "bitstream")
 *
 *  1. STATIC UNROLLING — every `for` runs at compile time with constant
 *     bounds; the fabric never sees a loop counter.
 *  2. MACC FUSION — the systolic pattern `acc = acc + E1 * E2` inside a
 *     constant-trip loop collapses into ONE processing element that fires
 *     `steps` times, accumulating in place. 512 multiplies become 64 PEs.
 *  3. SINK FUSION — a value consumed only by an output slot drains straight
 *     from its PE; no wasted drain hop.
 *  4. WAVE SCHEDULING — when nodes outnumber PEs, time-multiplexing packs
 *     them into deterministic waves; cross-wave values spill to the wave
 *     buffer at deterministic slots.
 *
 *  Everything is deterministic: same source → same config → same cycles,
 *  same energy, same outputs. Forever.
 * ============================================================================
 */

import {
  TEJAS_DEFAULT_COLS,
  TEJAS_DEFAULT_ROWS,
  type PeAssign,
  type PeDst,
  type StepAddr,
  type TejasConfig,
  type TejasWave,
} from "./tejas";

export const GFLOW_VERSION = "GFlow 1.0";

/* ========================================================================== *
 *  Errors & result
 * ========================================================================== */

export interface GFlowError {
  line: number;
  message: string;
}

export interface GFlowStats {
  /** DFG nodes after fusion (alu + macc + delay + snk). */
  nodes: number;
  /** MACC chains fused. */
  chains: number;
  /** PE firings the schedule will execute. */
  firings: number;
  /** Waves in the final schedule. */
  waves: number;
  /** PEs used (peak per wave, summed over waves). */
  peAssigns: number;
  /** Wave-buffer spill slots allocated. */
  wbSlots: number;
}

export interface GFlowCompileResult {
  ok: boolean;
  errors: GFlowError[];
  config?: TejasConfig;
  stats?: GFlowStats;
}

/* ========================================================================== *
 *  Lexer
 * ========================================================================== */

type TokKind = "kw" | "ident" | "num" | "punct" | "eof";

interface Tok {
  k: TokKind;
  v: string;
  line: number;
}

const KEYWORDS = new Set([
  "kernel", "desc", "in", "out", "flow", "for", "sum", "min", "max", "delay",
]);

const PUNCTS = ["<<", ">>", "..", "{", "}", "[", "]", "(", ")", ",", ";", "=", "+", "-", "*", "&", "|", "^"];

function lex(src: string): Tok[] {
  const toks: Tok[] = [];
  let i = 0;
  let line = 1;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === "\n") { line++; i++; continue; }
    if (ch === " " || ch === "\t" || ch === "\r") { i++; continue; }
    // comments
    if (ch === "/" && src[i + 1] === "/") {
      while (i < n && src[i] !== "\n") i++;
      continue;
    }
    if (ch === "/" && src[i + 1] === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) {
        if (src[i] === "\n") line++;
        i++;
      }
      i += 2;
      continue;
    }
    // numbers (decimal or 0x hex)
    if (/[0-9]/.test(ch)) {
      let j = i;
      if (ch === "0" && (src[i + 1] === "x" || src[i + 1] === "X")) {
        j = i + 2;
        while (j < n && /[0-9a-fA-F]/.test(src[j])) j++;
      } else {
        while (j < n && /[0-9]/.test(src[j])) j++;
      }
      toks.push({ k: "num", v: src.slice(i, j), line });
      i = j;
      continue;
    }
    // identifiers / keywords
    if (/[A-Za-z_]/.test(ch)) {
      let j = i;
      while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
      const word = src.slice(i, j);
      toks.push({ k: KEYWORDS.has(word) ? "kw" : "ident", v: word, line });
      i = j;
      continue;
    }
    // strings (for desc)
    if (ch === '"') {
      let j = i + 1;
      while (j < n && src[j] !== '"') {
        if (src[j] === "\n") throw { line, message: "unterminated string in desc" };
        j++;
      }
      if (j >= n) throw { line, message: "unterminated string in desc" };
      toks.push({ k: "punct", v: `str:${src.slice(i + 1, j)}`, line });
      i = j + 1;
      continue;
    }
    // punctuation (longest match first)
    let matched = false;
    for (const p of PUNCTS) {
      if (src.startsWith(p, i)) {
        toks.push({ k: "punct", v: p, line });
        i += p.length;
        matched = true;
        break;
      }
    }
    if (!matched) throw { line, message: `unexpected character '${ch}'` };
  }
  toks.push({ k: "eof", v: "", line });
  return toks;
}

/* ========================================================================== *
 *  AST
 * ========================================================================== */

export type BinOp = "+" | "-" | "*" | "&" | "|" | "^" | "<<" | ">>";

interface ExprAst {
  k: "num" | "ref" | "idx" | "bin" | "neg" | "call";
  line: number;
  v?: number;                       // num
  name?: string;                    // ref / idx / call
  e?: ExprAst;                      // idx index / neg / call arg0
  a?: ExprAst;                      // bin lhs
  b?: ExprAst;                      // bin rhs
  o?: BinOp;                        // bin op
  args?: ExprAst[];                 // call args
}

interface StmtAst {
  k: "for" | "assign" | "sink";
  line: number;
  v?: string;    // for var / target name
  a?: ExprAst;   // for lower / sink index / assign rhs
  b?: ExprAst;   // for upper
  e?: ExprAst;   // sink value
  body?: StmtAst[];
}

interface KernelAst {
  name: string;
  desc: string;
  inputs: { name: string; len: number }[];
  outputs: { name: string; len: number }[];
  body: StmtAst[];
}

/* ========================================================================== *
 *  Parser
 * ========================================================================== */

class Parser {
  private t: Tok[];
  private p = 0;

  constructor(toks: Tok[]) {
    this.t = toks;
  }

  private peek(): Tok {
    return this.t[this.p];
  }

  private next(): Tok {
    return this.t[this.p++];
  }

  private expectPunct(v: string): Tok {
    const tk = this.peek();
    if (tk.k === "punct" && tk.v === v) return this.next();
    throw { line: tk.line, message: `expected '${v}' but found '${tk.v || "end of file"}'` };
  }

  private expectKw(v: string): Tok {
    const tk = this.peek();
    if (tk.k === "kw" && tk.v === v) return this.next();
    throw { line: tk.line, message: `expected keyword '${v}' but found '${tk.v || "end of file"}'` };
  }

  private expectIdent(what: string): string {
    const tk = this.peek();
    if (tk.k === "ident") { this.next(); return tk.v; }
    throw { line: tk.line, message: `expected ${what} (identifier) but found '${tk.v || "end of file"}'` };
  }

  private expectNum(what: string): number {
    const tk = this.peek();
    if (tk.k === "num") {
      this.next();
      return tk.v.startsWith("0x") || tk.v.startsWith("0X")
        ? parseInt(tk.v, 16)
        : parseInt(tk.v, 10);
    }
    throw { line: tk.line, message: `expected ${what} (number) but found '${tk.v || "end of file"}'` };
  }

  parseKernel(): KernelAst {
    this.expectKw("kernel");
    const name = this.expectIdent("kernel name");
    this.expectPunct("{");
    let desc = "";
    const inputs: { name: string; len: number }[] = [];
    const outputs: { name: string; len: number }[] = [];
    // header
    for (;;) {
      const tk = this.peek();
      if (tk.k === "punct" && tk.v === "}") { this.next(); break; }
      if (tk.k === "kw" && tk.v === "flow") break; // header done — flow block follows
      if (tk.k === "kw" && tk.v === "desc") {
        this.next();
        const s = this.peek();
        if (s.k === "punct" && s.v.startsWith("str:")) {
          this.next();
          desc = s.v.slice(4);
        } else {
          throw { line: s.line, message: "desc expects a quoted string" };
        }
      } else if (tk.k === "kw" && tk.v === "in") {
        this.next();
        const iname = this.expectIdent("input stream name");
        this.expectPunct("[");
        const len = this.expectNum("input stream length");
        this.expectPunct("]");
        inputs.push({ name: iname, len });
      } else if (tk.k === "kw" && tk.v === "out") {
        this.next();
        const oname = this.expectIdent("output stream name");
        let len = 1;
        if (this.peek().k === "punct" && this.peek().v === "[") {
          this.next();
          len = this.expectNum("output stream length");
          this.expectPunct("]");
        }
        outputs.push({ name: oname, len });
      } else if (tk.k === "punct" && tk.v === ";") {
        this.next();
      } else {
        throw { line: tk.line, message: `expected desc/in/out in kernel header but found '${tk.v || "end of file"}'` };
      }
    }
    // flow
    this.expectKw("flow");
    this.expectPunct("{");
    const body: StmtAst[] = [];
    for (;;) {
      const tk = this.peek();
      if (tk.k === "punct" && tk.v === "}") { this.next(); break; }
      if (tk.k === "eof") throw { line: tk.line, message: "unexpected end of file inside flow block" };
      body.push(this.parseStmt());
    }
    this.expectPunct("}"); // the kernel's closing brace
    const tk = this.peek();
    if (tk.k !== "eof") throw { line: tk.line, message: `unexpected trailing input after kernel '${name}'` };
    return { name, desc, inputs, outputs, body };
  }

  private parseStmt(): StmtAst {
    const tk = this.peek();
    if (tk.k === "kw" && tk.v === "for") {
      this.next();
      const v = this.expectIdent("loop variable");
      const kw = this.expectKw("in");
      void kw;
      const a = this.parseExpr();
      this.expectPunct("..");
      const b = this.parseExpr();
      this.expectPunct("{");
      const body: StmtAst[] = [];
      for (;;) {
        const t2 = this.peek();
        if (t2.k === "punct" && t2.v === "}") { this.next(); break; }
        if (t2.k === "eof") throw { line: t2.line, message: "unexpected end of file inside for body" };
        body.push(this.parseStmt());
      }
      return { k: "for", line: tk.line, v, a, b, body };
    }
    if (tk.k === "ident") {
      this.next();
      const name = tk.v;
      if (this.peek().k === "punct" && this.peek().v === "[") {
        this.next();
        const idx = this.parseExpr();
        this.expectPunct("]");
        this.expectPunct("=");
        const e = this.parseExpr();
        this.skipSemis();
        return { k: "sink", line: tk.line, v: name, a: idx, e };
      }
      if (this.peek().k === "punct" && this.peek().v === "=") {
        this.next();
        const e = this.parseExpr();
        this.skipSemis();
        return { k: "assign", line: tk.line, v: name, a: e };
      }
      throw { line: tk.line, message: `expected '[' or '=' after '${name}'` };
    }
    throw { line: tk.line, message: `expected a statement but found '${tk.v || "end of file"}'` };
  }

  private skipSemis(): void {
    while (this.peek().k === "punct" && this.peek().v === ";") this.next();
  }

  parseExpr(): ExprAst {
    return this.parseOr();
  }

  private parseOr(): ExprAst {
    let a = this.parseXor();
    while (this.peek().k === "punct" && this.peek().v === "|") {
      const tk = this.next();
      a = { k: "bin", line: tk.line, o: "|", a, b: this.parseXor() };
    }
    return a;
  }

  private parseXor(): ExprAst {
    let a = this.parseAnd();
    while (this.peek().k === "punct" && this.peek().v === "^") {
      const tk = this.next();
      a = { k: "bin", line: tk.line, o: "^", a, b: this.parseAnd() };
    }
    return a;
  }

  private parseAnd(): ExprAst {
    let a = this.parseShift();
    while (this.peek().k === "punct" && this.peek().v === "&") {
      const tk = this.next();
      a = { k: "bin", line: tk.line, o: "&", a, b: this.parseShift() };
    }
    return a;
  }

  private parseShift(): ExprAst {
    let a = this.parseAdd();
    for (;;) {
      const tk = this.peek();
      if (tk.k === "punct" && (tk.v === "<<" || tk.v === ">>")) {
        this.next();
        a = { k: "bin", line: tk.line, o: tk.v as BinOp, a, b: this.parseAdd() };
      } else return a;
    }
  }

  private parseAdd(): ExprAst {
    let a = this.parseMul();
    for (;;) {
      const tk = this.peek();
      if (tk.k === "punct" && (tk.v === "+" || tk.v === "-")) {
        this.next();
        a = { k: "bin", line: tk.line, o: tk.v as BinOp, a, b: this.parseMul() };
      } else return a;
    }
  }

  private parseMul(): ExprAst {
    let a = this.parseUnary();
    while (this.peek().k === "punct" && this.peek().v === "*") {
      const tk = this.next();
      a = { k: "bin", line: tk.line, o: "*", a, b: this.parseUnary() };
    }
    return a;
  }

  private parseUnary(): ExprAst {
    const tk = this.peek();
    if (tk.k === "punct" && tk.v === "-") {
      this.next();
      return { k: "neg", line: tk.line, e: this.parseUnary() };
    }
    return this.parseAtom();
  }

  private parseAtom(): ExprAst {
    const tk = this.peek();
    if (tk.k === "num") {
      this.next();
      const v = tk.v.startsWith("0x") || tk.v.startsWith("0X") ? parseInt(tk.v, 16) : parseInt(tk.v, 10);
      return { k: "num", line: tk.line, v };
    }
    if (tk.k === "kw" && (tk.v === "sum" || tk.v === "min" || tk.v === "max" || tk.v === "delay")) {
      this.next();
      this.expectPunct("(");
      const args: ExprAst[] = [];
      if (!(this.peek().k === "punct" && this.peek().v === ")")) {
        args.push(this.parseExpr());
        while (this.peek().k === "punct" && this.peek().v === ",") {
          this.next();
          args.push(this.parseExpr());
        }
      }
      this.expectPunct(")");
      return { k: "call", line: tk.line, name: tk.v, args };
    }
    if (tk.k === "ident") {
      this.next();
      const name = tk.v;
      if (this.peek().k === "punct" && this.peek().v === "[") {
        this.next();
        const e = this.parseExpr();
        this.expectPunct("]");
        return { k: "idx", line: tk.line, name, e };
      }
      if (this.peek().k === "punct" && this.peek().v === "(") {
        this.next();
        const args: ExprAst[] = [];
        if (!(this.peek().k === "punct" && this.peek().v === ")")) {
          args.push(this.parseExpr());
          while (this.peek().k === "punct" && this.peek().v === ",") {
            this.next();
            args.push(this.parseExpr());
          }
        }
        this.expectPunct(")");
        return { k: "call", line: tk.line, name, args };
      }
      return { k: "ref", line: tk.line, name };
    }
    if (tk.k === "punct" && tk.v === "(") {
      this.next();
      const e = this.parseExpr();
      this.expectPunct(")");
      return e;
    }
    throw { line: tk.line, message: `expected an expression but found '${tk.v || "end of file"}'` };
  }
}

/* ========================================================================== *
 *  Wires — the DFG
 * ========================================================================== */

type AluOp = "ADD" | "SUB" | "MUL" | "AND" | "OR" | "XOR" | "SHL" | "SHR" | "MIN" | "MAX";

interface Wire {
  op: "const" | "src" | "alu" | "macc" | "snk" | "delay";
  v?: number;                     // const
  stream?: 0 | 1;                 // src
  off?: number;                   // src
  o?: AluOp;                      // alu
  a?: Wire;                       // alu/delay/snk operand
  b?: Wire;                       // alu operand
  depth?: number;                 // delay
  steps?: number;                 // macc
  init?: number;                  // macc
  aSide?: StepAddr[];             // macc
  bSide?: StepAddr[];             // macc
  outIdx?: number;                // set when this wire drains directly (sink fusion)
}

const BIN_TO_ALU: Record<BinOp, AluOp> = {
  "+": "ADD", "-": "SUB", "*": "MUL", "&": "AND", "|": "OR", "^": "XOR", "<<": "SHL", ">>": "SHR",
};

function isNodeWire(w: Wire): boolean {
  return w.op === "alu" || w.op === "macc" || w.op === "delay" || w.op === "snk";
}

/* ========================================================================== *
 *  Interpreter — static unrolling + MACC fusion
 * ========================================================================== */

type Binding =
  | { k: "scalar"; w: Wire }
  | { k: "array"; ws: Wire[] }
  | { k: "stream"; idx: 0 | 1; len: number }
  | { k: "loop"; v: number };

class Interp {
  env = new Map<string, Binding>();
  sinks: Wire[] = [];               // snk wires, in program order
  chainsFused = 0;
  private nextOutSlot = 0;

  constructor(
    private ast: KernelAst,
    private streamOf: Map<string, { idx: 0 | 1; len: number }>,
    private outName: string,
    private outLen: number,
  ) {}

  private err(line: number, message: string): never {
    throw { line, message };
  }

  run(): void {
    this.interpStmts(this.ast.body);
  }

  private interpStmts(stmts: StmtAst[]): void {
    for (let i = 0; i < stmts.length; i++) {
      const st = stmts[i];
      // ---- MACC fusion: `X = NUM;` followed by `for V in A..B { X = X + E1*E2 }`
      if (
        st.k === "assign" && st.a && st.a.k === "num" &&
        i + 1 < stmts.length && stmts[i + 1].k === "for"
      ) {
        const loop = stmts[i + 1];
        const loopBody = loop.body;
        if (
          loopBody &&
          loopBody.length === 1 &&
          loopBody[0].k === "assign" && loopBody[0].v === st.v &&
          loopBody[0].a && loopBody[0].a.k === "bin" && loopBody[0].a.o === "+" &&
          loopBody[0].a.a && loopBody[0].a.a.k === "ref" && loopBody[0].a.a.name === st.v &&
          loopBody[0].a.b && loopBody[0].a.b.k === "bin" && loopBody[0].a.b.o === "*"
        ) {
          const mul = loopBody[0].a.b;
          const lo = this.evalConst(loop.a!);
          const hi = this.evalConst(loop.b!);
          if (hi < lo) this.err(loop.line, `loop range ${lo}..${hi} is empty`);
          const steps = hi - lo + 1; // inclusive range
          const aSide: StepAddr[] = [];
          const bSide: StepAddr[] = [];
          let fusable = true;
          for (let t = lo; t <= hi; t++) {
            this.env.set(loop.v!, { k: "loop", v: t });
            const sa = this.pureStream(mul.a!);
            const sb = this.pureStream(mul.b!);
            if (sa === null || sb === null) { fusable = false; break; }
            aSide.push(sa);
            bSide.push(sb);
          }
          this.env.delete(loop.v!);
          if (fusable) {
            const chain: Wire = {
              op: "macc", steps, init: (st.a.v ?? 0) | 0, aSide, bSide,
            };
            this.env.set(st.v!, { k: "scalar", w: chain });
            this.chainsFused++;
            i++; // consume the for-loop too
            continue;
          }
          // fall through: interpret both statements generically
        }
      }
      this.interpStmt(st);
    }
  }

  private interpStmt(st: StmtAst): void {
    switch (st.k) {
      case "for": {
        const lo = this.evalConst(st.a!);
        const hi = this.evalConst(st.b!);
        if (hi < lo) this.err(st.line, `loop range ${lo}..${hi} is empty`);
        const saved = this.env.get(st.v!);
        for (let t = lo; t <= hi; t++) {
          this.env.set(st.v!, { k: "loop", v: t });
          this.interpStmts(st.body!);
        }
        if (saved === undefined) this.env.delete(st.v!);
        else this.env.set(st.v!, saved);
        return;
      }
      case "assign": {
        const name = st.v!;
        if (name === this.outName) {
          // scalar output: takes the next drain slot, in order
          if (this.nextOutSlot >= this.outLen) {
            this.err(st.line, `too many values written to output '${name}' (len ${this.outLen})`);
          }
          const w = this.evalExpr(st.a!);
          this.sinks.push({ op: "snk", a: w, outIdx: this.nextOutSlot++ });
          return;
        }
        this.env.set(name, { k: "scalar", w: this.evalExpr(st.a!) });
        return;
      }
      case "sink": {
        const name = st.v!;
        if (name !== this.outName) {
          // array element definition: p[i] = expr
          const idx = this.evalConst(st.a!);
          const bind = this.env.get(name);
          if (bind && bind.k !== "array") {
            this.err(st.line, `'${name}' is not an array`);
          }
          const ws = bind ? (bind as { k: "array"; ws: Wire[] }).ws : [];
          if (idx !== ws.length) {
            this.err(st.line, `array '${name}' elements must be defined in index order (got ${idx}, expected ${ws.length})`);
          }
          ws.push(this.evalExpr(st.e!));
          this.env.set(name, { k: "array", ws });
          return;
        }
        // output slot write: OUT[const] = expr
        const idx = this.evalConst(st.a!);
        if (idx < 0 || idx >= this.outLen) {
          this.err(st.line, `output index ${idx} out of range 0..${this.outLen - 1}`);
        }
        if (this.nextOutSlot !== idx) {
          // allow any order, but forbid double-writes
        }
        if (this.sinks.some((s) => s.outIdx === idx)) {
          this.err(st.line, `output slot ${idx} written twice`);
        }
        this.sinks.push({ op: "snk", a: this.evalExpr(st.e!), outIdx: idx });
        return;
      }
    }
  }

  /** Evaluate an expression to a constant number, or throw. */
  private evalConst(e: ExprAst): number {
    const w = this.evalExpr(e);
    if (w.op !== "const") this.err(e.line, "this index/bound must be a compile-time constant");
    return w.v!;
  }

  /** A pure stream read or constant — MACC-chain operand material. */
  private pureStream(e: ExprAst): StepAddr | null {
    const w = this.evalExpr(e);
    if (w.op === "src") return { s: w.stream!, off: w.off! };
    if (w.op === "const") return { c: w.v! };
    return null;
  }

  private evalExpr(e: ExprAst): Wire {
    switch (e.k) {
      case "num":
        return { op: "const", v: e.v! | 0 };
      case "ref": {
        const name = e.name!;
        if (name === this.outName) this.err(e.line, `output '${name}' is write-only`);
        const b = this.env.get(name);
        if (!b) this.err(e.line, `unknown name '${name}'`);
        if (b.k === "scalar") return b.w;
        if (b.k === "loop") return { op: "const", v: b.v | 0 };
        if (b.k === "array") this.err(e.line, `array '${name}' needs an index`);
        this.err(e.line, `stream '${name}' needs an index`);
        break;
      }
      case "idx": {
        const name = e.name!;
        if (name === this.outName) this.err(e.line, `output '${name}' is write-only`);
        const b = this.env.get(name);
        if (!b) this.err(e.line, `unknown name '${name}'`);
        if (b.k === "stream") {
          const off = this.evalConst(e.e!);
          if (off < 0 || off >= b.len) this.err(e.line, `stream '${name}' index ${off} out of range 0..${b.len - 1}`);
          return { op: "src", stream: b.idx, off };
        }
        if (b.k === "array") {
          const i = this.evalConst(e.e!);
          if (i < 0 || i >= b.ws.length) this.err(e.line, `array '${name}' index ${i} out of range 0..${b.ws.length - 1}`);
          return b.ws[i];
        }
        this.err(e.line, `'${name}' is not indexable`);
        break;
      }
      case "neg": {
        const w = this.evalExpr(e.e!);
        if (w.op === "const") return { op: "const", v: (-w.v!) | 0 };
        return { op: "alu", o: "SUB", a: { op: "const", v: 0 }, b: w };
      }
      case "bin": {
        const a = this.evalExpr(e.a!);
        const b = this.evalExpr(e.b!);
        if (a.op === "const" && b.op === "const") {
          return { op: "const", v: foldConst(e.o!, a.v!, b.v!) };
        }
        // algebraic economy: identity operands cost no PEs
        if (e.o === "+") {
          if (b.op === "const" && b.v === 0) return a;
          if (a.op === "const" && a.v === 0) return b;
        }
        if (e.o === "*" ) {
          if (b.op === "const" && b.v === 1) return a;
          if (a.op === "const" && a.v === 1) return b;
        }
        return { op: "alu", o: BIN_TO_ALU[e.o!], a, b };
      }
      case "call": {
        const args = e.args ?? [];
        switch (e.name) {
          case "sum": {
            if (args.length !== 1 && args.length !== 3) {
              this.err(e.line, "sum(array) or sum(array, lo, hi)");
            }
            const arr = args[0];
            if (arr.k !== "ref") this.err(arr.line, "sum() expects an array name");
            const b = this.env.get(arr.name!);
            if (!b || b.k !== "array") this.err(arr.line, `sum() expects an array; '${arr.name}' is not one`);
            let lo = 0;
            let hi = b.ws.length - 1;
            if (args.length === 3) {
              lo = this.evalConst(args[1]);
              hi = this.evalConst(args[2]);
            }
            if (lo < 0 || hi >= b.ws.length || hi < lo) {
              this.err(e.line, `sum() range ${lo}..${hi} invalid for array of ${b.ws.length}`);
            }
            return this.sumTree(b.ws, lo, hi, e.line);
          }
          case "min":
          case "max": {
            if (args.length !== 2) this.err(e.line, `${e.name}(a, b) takes two arguments`);
            const a = this.evalExpr(args[0]);
            const b = this.evalExpr(args[1]);
            if (a.op === "const" && b.op === "const") {
              return { op: "const", v: e.name === "min" ? Math.min(a.v!, b.v!) : Math.max(a.v!, b.v!) };
            }
            return { op: "alu", o: e.name === "min" ? "MIN" : "MAX", a, b };
          }
          case "delay": {
            if (args.length !== 2) this.err(e.line, "delay(x, depth) takes two arguments");
            const w = this.evalExpr(args[0]);
            const depth = this.evalConst(args[1]);
            if (depth < 1 || depth > 8) this.err(e.line, "delay depth must be 1..8");
            return { op: "delay", a: w, depth };
          }
          default:
            this.err(e.line, `unknown function '${e.name}'`);
        }
        break;
      }
    }
    throw { line: e.line, message: "unreachable expression" };
  }

  private sumTree(ws: Wire[], lo: number, hi: number, line: number): Wire {
    if (lo === hi) return ws[lo];
    const mid = lo + ((hi - lo) >> 1);
    const a = this.sumTree(ws, lo, mid, line);
    const b = this.sumTree(ws, mid + 1, hi, line);
    if (a.op === "const" && b.op === "const") return { op: "const", v: (a.v! + b.v!) | 0 };
    return { op: "alu", o: "ADD", a, b };
  }
}

function foldConst(o: BinOp, a: number, b: number): number {
  switch (o) {
    case "+": return (a + b) | 0;
    case "-": return (a - b) | 0;
    case "*": return Math.imul(a, b);
    case "&": return a & b;
    case "|": return a | b;
    case "^": return a ^ b;
    case "<<": return a << (b & 31);
    case ">>": return a >>> (b & 31);
  }
}

/* ========================================================================== *
 *  Scheduler — waves, PEs, wave-buffer spills
 * ========================================================================== */

function schedule(
  ast: KernelAst,
  interp: Interp,
  rows: number,
  cols: number,
): { waves: TejasWave[]; stats: Omit<GFlowStats, "chains" | "nodes"> } {
  const budget = rows * cols;

  // Topological node order (post-order DFS from the sinks).
  const order: Wire[] = [];
  const seen = new Set<Wire>();
  const visit = (w: Wire) => {
    if (!isNodeWire(w) || seen.has(w)) return;
    seen.add(w);
    if (w.op === "alu") { visit(w.a!); visit(w.b!); }
    else if (w.op === "delay" || w.op === "snk") visit(w.a!);
    order.push(w);
  };
  for (const s of interp.sinks) visit(s);

  // Count node consumers of each node wire (for sink fusion).
  const consumers = new Map<Wire, number>();
  for (const n of order) {
    const inputs: Wire[] = [];
    if (n.op === "alu") inputs.push(n.a!, n.b!);
    else if (n.op === "delay" || n.op === "snk") inputs.push(n.a!);
    for (const x of inputs) {
      if (isNodeWire(x)) consumers.set(x, (consumers.get(x) ?? 0) + 1);
    }
  }

  // Sink fusion: value consumed only by its drain → the PE drains directly.
  const dropped = new Set<Wire>();
  for (const s of order) {
    if (s.op === "snk" && s.a && isNodeWire(s.a) && (consumers.get(s.a) ?? 0) === 1) {
      s.a.outIdx = s.outIdx;
      dropped.add(s);
    }
  }
  const nodes = order.filter((w) => !dropped.has(w));

  // Wave packing.
  const waves: TejasWave[] = [];
  let cur: PeAssign[] = [];
  let fill = 0;
  const placeOf = new Map<Wire, { r: number; c: number; wave: number }>();
  const pendingDsts = new Map<Wire, PeDst[]>();
  let wbSlot = 0;

  const newWave = () => {
    if (cur.length > 0) waves.push({ label: "", pes: cur });
    cur = [];
    fill = 0;
  };

  const wbSlotOf = new Map<Wire, number>();

  const operandSrc = (x: Wire): { k: "const"; v: number } | { k: "stream"; idx: 0 | 1; off: number } | { k: "pe"; r: number; c: number } | { k: "wb"; slot: number } => {
    if (x.op === "const") return { k: "const", v: x.v! };
    if (x.op === "src") return { k: "stream", idx: x.stream!, off: x.off! };
    const place = placeOf.get(x);
    if (!place) throw { line: 0, message: "internal: operand scheduled before producer" };
    if (place.wave === waves.length) return { k: "pe", r: place.r, c: place.c };
    // cross-wave: spill through the wave buffer (attach to producer PE's live dsts list)
    let slot = wbSlotOf.get(x);
    if (slot === undefined) {
      slot = wbSlot++;
      wbSlotOf.set(x, slot);
      let list = pendingDsts.get(x);
      if (!list) {
        list = [];
        pendingDsts.set(x, list);
      }
      list.push({ k: "wb", slot });
    }
    return { k: "wb", slot };
  };

  for (const nd of nodes) {
    if (fill >= budget) newWave();
    const r = Math.floor(fill / cols);
    const c = fill % cols;
    fill++;
    const waveIdx = waves.length;
    placeOf.set(nd, { r, c, wave: waveIdx });

    let dsts = pendingDsts.get(nd);
    if (!dsts) {
      dsts = [];
      pendingDsts.set(nd, dsts);
    }
    if (nd.outIdx !== undefined) dsts.push({ k: "out", idx: nd.outIdx });

    let pe: PeAssign;
    switch (nd.op) {
      case "alu":
        pe = {
          r, c, op: nd.o!,
          a: operandSrc(nd.a!),
          b: operandSrc(nd.b!),
          dsts,
        };
        break;
      case "delay":
        pe = {
          r, c, op: "DELAY",
          a: operandSrc(nd.a!),
          b: { k: "const", v: 0 },
          dsts,
          depth: nd.depth,
        };
        break;
      case "macc":
        pe = {
          r, c, op: "MAC",
          a: { k: "const", v: 0 },
          b: { k: "const", v: 0 },
          dsts,
          steps: nd.steps,
          init: nd.init,
          aAddr: nd.aSide,
          bAddr: nd.bSide,
        };
        break;
      case "snk":
        pe = {
          r, c, op: "SNK",
          a: operandSrc(nd.a!),
          b: { k: "const", v: 0 },
          dsts: [{ k: "out", idx: nd.outIdx! }],
        };
        break;
      default:
        throw { line: 0, message: "internal: non-node wire in schedule" };
    }
    cur.push(pe);
  }
  newWave();

  // Wave labels with firing counts.
  let firings = 0;
  waves.forEach((w, i) => {
    const f = w.pes.reduce((n, pe) => n + (pe.steps ?? 1), 0);
    firings += f;
    const ops = new Set(w.pes.map((pe) => pe.op));
    w.label = `W${i} · ${w.pes.length} PE · ${f} fire · ${[...ops].join("/")}`;
  });

  return {
    waves,
    stats: {
      firings,
      waves: waves.length,
      peAssigns: waves.reduce((n, w) => n + w.pes.length, 0),
      wbSlots: wbSlot,
    },
  };
}

/* ========================================================================== *
 *  Public compiler
 * ========================================================================== */

export function compileGFlow(
  src: string,
  rows: number = TEJAS_DEFAULT_ROWS,
  cols: number = TEJAS_DEFAULT_COLS,
): GFlowCompileResult {
  try {
    const toks = lex(src);
    const ast = new Parser(toks).parseKernel();

    if (ast.inputs.length > 2) {
      return {
        ok: false,
        errors: [{ line: 1, message: `TEJAS-1 has two input streams; kernel '${ast.name}' declares ${ast.inputs.length}` }],
      };
    }
    if (ast.outputs.length !== 1) {
      return {
        ok: false,
        errors: [{ line: 1, message: `TEJAS-1 has one drain stream; kernel '${ast.name}' declares ${ast.outputs.length} outputs` }],
      };
    }

    const streamOf = new Map<string, { idx: 0 | 1; len: number }>();
    ast.inputs.forEach((inp, i) => {
      streamOf.set(inp.name, { idx: i as 0 | 1, len: inp.len });
    });
    const out = ast.outputs[0];

    const interp = new Interp(ast, streamOf, out.name, out.len);
    streamOf.forEach((v, name) => {
      interp.env.set(name, { k: "stream", idx: v.idx, len: v.len });
    });
    interp.run();

    if (interp.sinks.length !== out.len) {
      return {
        ok: false,
        errors: [{
          line: 1,
          message: `output '${out.name}[${out.len}]' has ${interp.sinks.length}/${out.len} slots written`,
        }],
      };
    }

    const { waves, stats } = schedule(ast, interp, rows, cols);

    const config: TejasConfig = {
      format: "TEJAS-CFG-1",
      kernel: ast.name,
      desc: ast.desc || undefined,
      rows,
      cols,
      aLen: ast.inputs[0]?.len ?? 0,
      bLen: ast.inputs[1]?.len ?? 0,
      outLen: out.len,
      waves,
    };

    return {
      ok: true,
      errors: [],
      config,
      stats: {
        nodes: interp.sinks.length,
        chains: interp.chainsFused,
        ...stats,
      },
    };
  } catch (e: unknown) {
    const err = e as { line?: number; message?: string };
    return {
      ok: false,
      errors: [{ line: err.line ?? 1, message: err.message ?? String(e) }],
    };
  }
}

/* ========================================================================== *
 *  Built-in kernel library (also used by the verification suite)
 * ========================================================================== */

export interface GFlowKernel {
  id: string;
  name: string;
  blurb: string;
  code: string;
}

export const GFLOW_KERNELS: GFlowKernel[] = [
  {
    id: "matmul8",
    name: "Matrix Multiply 8×8",
    blurb: "The GPU-killer classic: C = A×B. 64 MACC chains at 8 steps each — 512 multiplies fused into 64 PEs of pure systolic flow.",
    code: `// GFlow — the language of the TEJAS fabric
// C = A × B, both 8×8 row-major. The kernel IS the hardware.
kernel matmul8 {
    desc "C = A*B, 8x8 — 64 MACC chains, systolic reuse"

    in  A[64]          // stream 0 — row-major 8x8
    in  B[64]          // stream 1 — row-major 8x8
    out C[64]          // the drain stream

    flow {
        for r in 0..7 {
            for c in 0..7 {
                acc = 0
                for k in 0..7 {
                    acc = acc + A[r*8 + k] * B[k*8 + c]
                }
                C[r*8 + c] = acc
            }
        }
    }
}`,
  },
  {
    id: "dot8",
    name: "Dot Product 8",
    blurb: "y = Σ xᵢ·wᵢ — 8 parallel MUL lanes feeding a balanced reduction tree. One wave, ~3 cycles of compute.",
    code: `kernel dot8 {
    desc "y = sum(x[i] * w[i]) — lanes + reduction tree"

    in  x[8]
    in  w[8]
    out y

    flow {
        for i in 0..7 {
            p[i] = x[i] * w[i]
        }
        y = sum(p, 0, 7)
    }
}`,
  },
  {
    id: "vecadd8",
    name: "Vector Add 8",
    blurb: "z[i] = x[i] + y[i] — the dataflow 'Hello World'. Eight independent lanes, zero divergence, zero instruction fetch.",
    code: `kernel vecadd8 {
    desc "z[i] = x[i] + y[i] — embarrassingly parallel, embarrassingly cheap"

    in  x[8]
    in  y[8]
    out z[8]

    flow {
        for i in 0..7 {
            z[i] = x[i] + y[i]
        }
    }
}`,
  },
  {
    id: "relu8",
    name: "ReLU 8",
    blurb: "z[i] = max(x[i], 0) — the activation function of the neural era, one MIN/MAX PE per lane.",
    code: `kernel relu8 {
    desc "z[i] = max(x[i], 0) — neural activation as pure flow"

    in  x[8]
    out z[8]

    flow {
        for i in 0..7 {
            z[i] = max(x[i], 0)
        }
    }
}`,
  },
  {
    id: "fir4",
    name: "FIR Filter 4-tap",
    blurb: "y = Σ tapsᵢ·xᵢ — the streaming-filter shape that runs the physical world: sensor fusion in one wave.",
    code: `kernel fir4 {
    desc "y = sum(taps[i] * x[i]) — 4-tap FIR, dot form"

    in  x[4]
    in  taps[4]
    out y

    flow {
        for i in 0..3 {
            p[i] = x[i] * taps[i]
        }
        y = sum(p, 0, 3)
    }
}`,
  },
];
