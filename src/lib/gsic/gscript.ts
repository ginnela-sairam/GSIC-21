/**
 * ============================================================================
 *  GSIC-21 · GScript Compiler — Codegen & Runtime  (Language #5, stage 4)
 * ============================================================================
 *  GScript is the high-level Python of silicon. It compiles THROUGH GASM:
 *
 *      GScript source  →  readable GASM text  →  AISC-1 machine words
 *
 *  The generated GASM is part of the product: every statement is preceded
 *  by a '; [line N] source' marker so a learner can read exactly what their
 *  Python-ish line became. Same source → same GASM → same CYCLE/EREG,
 *  forever. That is the determinism contract, inherited unchanged.
 *
 *  Register contract of generated code (locked):
 *      R0..R10  expression pool (spilled to the stack across calls)
 *      R11      marshalling scratch for runtime helpers (never allocated)
 *      R12      globals base — always points at __data
 *      R13      FP — frame pointer (R13 convention)
 *      R14      LR — link register
 *      R15      SP — stack pointer, grows down
 *
 *  Calling convention (locked):
 *      caller   evaluates args left→right, pushes each, CALLs, then pops
 *               ADDI R15, R15, n. Pool must be spilled (spillAll) first.
 *      callee   PSH R14 / PSH R13 / MOV R13, R15 / SUBI R15, R15, nlocals
 *               locals at [FP-1..], args at [FP+2..] (arg i: FP+n+2-i),
 *               zeroes its locals, returns value in R0 via the epilogue.
 *      helpers  __gs_lib_* take R1 (and R2), return R1, preserve R2..R11.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import type { AsmResult } from "./assembler";
import { assemble } from "./assembler";
import type { Expr, GsError, Stmt } from "./gscript-ast";
import { lexGscript } from "./gscript-lexer";
import { parseGscript } from "./gscript-parser";
import { checkGscript, literalOf, type CheckResult } from "./gscript-check";

/* ------------------------------ public result ----------------------------- */

export interface GsStats {
  sourceLines: number;
  functions: number;
  globals: number;
  arrayWords: number;
  strings: number;
  libUsed: { printNum: boolean; printStr: boolean; pow: boolean; oob: boolean };
}

export interface GscriptCompileResult {
  ok: boolean;
  errors: GsError[];
  /** The generated, readable GASM (valid on success). */
  gasm: string;
  stats: GsStats;
  /** GASM line number → GScript line number (for live PC highlighting). */
  gsLineByAsmLine: Record<number, number>;
  /** Stage that failed, when !ok. */
  stage: "lex" | "parse" | "check" | "codegen";
}

export interface GscriptBuildResult extends GscriptCompileResult {
  /** Assembler result over the generated GASM (null unless codegen succeeded). */
  asm: AsmResult | null;
}

/* -------------------------------- compiler -------------------------------- */

class GsCodeGen {
  private out: string[] = [];
  private labelN = 0;
  private curGsLine = 0;
  readonly gsLineByAsmLine: Record<number, number> = {};
  readonly libUsed = { printNum: false, printStr: false, pow: false, oob: false };
  stringCount = 0;

  /** Allocated (possibly spilled) pool registers, in acquisition order. */
  private live: number[] = [];

  constructor(
    private readonly program: Stmt[],
    private readonly chk: CheckResult,
    private readonly srcLines: string[],
  ) {}

  /* --------------------------- emission helpers -------------------------- */

  private emit(text: string): void {
    this.out.push(text);
    this.gsLineByAsmLine[this.out.length] = this.curGsLine;
  }

  private marker(gsLine: number): void {
    this.curGsLine = gsLine;
    const src = (this.srcLines[gsLine - 1] ?? "").trim();
    this.out.push(`; [line ${gsLine}] ${src.slice(0, 72)}`);
    this.gsLineByAsmLine[this.out.length] = gsLine;
  }

  private label(prefix: string): string {
    return `__gs_${prefix}${this.labelN++}`;
  }

  private get asmText(): string {
    return this.out.join("\n");
  }

  /* ---------------------------- pool registers --------------------------- */

  private acquire(): number {
    for (let r = 0; r <= 10; r++) {
      if (!this.live.includes(r)) {
        this.live.push(r);
        return r;
      }
    }
    throw new GsCodegenError("expression too complex — nest fewer operands (pool of 11 registers exhausted)");
  }

  private release(r: number): void {
    const i = this.live.indexOf(r);
    if (i >= 0) this.live.splice(i, 1);
  }

  /** Push every live pool register; returns how many. */
  private spillAll(): number {
    for (const r of this.live) this.emit(`PSH R${r}`);
    return this.live.length;
  }

  /** Pop the registers pushed by spillAll (new acquisitions stay live). */
  private unspill(count: number): void {
    for (let i = count - 1; i >= 0; i--) this.emit(`POP R${this.live[i]}`);
  }

  /* --------------------------- runtime helpers --------------------------- */

  /** CALL a 1-arg helper (arg in R1). Preserves outer R1 if it is live. */
  private callHelper1(argReg: number, helper: string): void {
    const saved = this.live.includes(1);
    if (saved) this.emit(`PSH R1`);
    if (argReg !== 1) this.emit(`MOV R1, R${argReg}`);
    this.emit(`CALL ${helper}`);
    if (saved) this.emit(`POP R1`);
  }

  /** CALL a 2-arg helper (base→R1, exp→R2); result returned in a fresh reg. */
  private callHelper2(ra: number, rb: number, helper: string): number {
    const s1 = this.live.includes(1);
    const s2 = this.live.includes(2);
    if (s2) this.emit(`PSH R2`);
    if (s1) this.emit(`PSH R1`);
    if (rb === 1) {
      this.emit(`MOV R11, R1`);
      this.emit(`MOV R1, R${ra}`);
      this.emit(`MOV R2, R11`);
    } else {
      this.emit(`MOV R1, R${ra}`);
      this.emit(`MOV R2, R${rb}`);
    }
    this.emit(`CALL ${helper}`);
    const r = this.acquire();
    this.emit(`MOV R${r}, R1`);
    if (s1) this.emit(`POP R1`);
    if (s2) this.emit(`POP R2`);
    return r;
  }

  /* ---------------------------- name lookup ------------------------------ */

  private dataOffsets = new Map<string, number>();

  private setupDataLayout(): void {
    let off = 0;
    for (const g of this.chk.globals) {
      this.dataOffsets.set(`g:${g.name}`, off);
      off += 1;
    }
    for (const a of this.chk.arrays) {
      this.dataOffsets.set(`a:${a.name}`, off);
      off += a.size;
    }
  }

  /** Frame offset of a local/param, or null when the name is global. */
  private frameOffsetOf(name: string, fn: FnCtx | null): number | null {
    if (!fn) return null;
    const pi = fn.params.indexOf(name);
    if (pi >= 0) return fn.params.length + 1 - pi; // arg i at [FP + n + 1 - pi]
    const li = fn.locals.indexOf(name);
    if (li >= 0) return -(li + 1); // [FP - 1 - k]
    return null;
  }

  private loadVar(name: string, fn: FnCtx | null): number {
    const r = this.acquire();
    const fo = this.frameOffsetOf(name, fn);
    if (fo !== null) this.emit(`LD R${r}, [R13, ${fo}]`);
    else this.emit(`LD R${r}, [R12, ${this.dataOffsets.get(`g:${name}`) ?? 0}]`);
    return r;
  }

  private storeVar(name: string, r: number, fn: FnCtx | null): void {
    const fo = this.frameOffsetOf(name, fn);
    if (fo !== null) this.emit(`ST [R13, ${fo}], R${r}`);
    else this.emit(`ST [R12, ${this.dataOffsets.get(`g:${name}`) ?? 0}], R${r}`);
  }

  /* ------------------------------ expressions ---------------------------- */

  private genExpr(e: Expr, fn: FnCtx | null): number {
    switch (e.tag) {
      case "num":
      case "bool": {
        const v = e.tag === "num" ? e.value : e.value ? 1 : 0;
        return this.loadConst(v);
      }
      case "str": {
        // Only reachable via print/put paths or defensive fallbacks.
        const r = this.acquire();
        this.emit(`LDI R${r}, "${escapeForGasm(e.value)}"`);
        this.stringCount++;
        return r;
      }
      case "paren":
        return this.genExpr(e.expr, fn);
      case "name":
        return this.loadVar(e.name, fn);
      case "unary": {
        const r = this.genExpr(e.expr, fn);
        if (e.op === "-") this.emit(`NEG R${r}, R${r}`);
        else if (e.op === "~") this.emit(`NOT R${r}, R${r}`);
        return r;
      }
      case "not": {
        const r = this.genExpr(e.expr, fn);
        const t = this.label("nT");
        const end = this.label("nE");
        this.emit(`CMPI R${r}, 0`);
        this.emit(`JZ ${t}`);
        this.emit(`LDI R${r}, 0`);
        this.emit(`JMP ${end}`);
        this.emit(`${t}:`);
        this.emit(`LDI R${r}, 1`);
        this.emit(`${end}:`);
        return r;
      }
      case "and": {
        const ra = this.genExpr(e.left, fn);
        const f = this.label("andF");
        const end = this.label("andE");
        this.emit(`CMPI R${ra}, 0`);
        this.emit(`JZ ${f}`);
        const rb = this.genExpr(e.right, fn);
        this.emit(`CMPI R${rb}, 0`);
        this.emit(`JZ ${f}`);
        this.release(rb);
        this.emit(`LDI R${ra}, 1`);
        this.emit(`JMP ${end}`);
        this.emit(`${f}:`);
        this.emit(`LDI R${ra}, 0`);
        this.emit(`${end}:`);
        return ra;
      }
      case "or": {
        const ra = this.genExpr(e.left, fn);
        const t = this.label("orT");
        const end = this.label("orE");
        this.emit(`CMPI R${ra}, 0`);
        this.emit(`JNZ ${t}`);
        const rb = this.genExpr(e.right, fn);
        this.emit(`CMPI R${rb}, 0`);
        this.emit(`JNZ ${t}`);
        this.release(rb);
        this.emit(`LDI R${ra}, 0`);
        this.emit(`JMP ${end}`);
        this.emit(`${t}:`);
        this.emit(`LDI R${ra}, 1`);
        this.emit(`${end}:`);
        return ra;
      }
      case "binary": {
        const ra = this.genExpr(e.left, fn);
        const rb = this.genExpr(e.right, fn);
        const op = e.op;
        if (op === "+" || op === "-" || op === "*" || op === "//" || op === "%" ||
            op === "&" || op === "|" || op === "^" || op === "<<" || op === ">>") {
          const mn = op === "+" ? "ADD" : op === "-" ? "SUB" : op === "*" ? "MUL"
            : op === "//" ? "DIV" : op === "%" ? "MOD" : op === "&" ? "AND"
            : op === "|" ? "OR" : op === "^" ? "XOR" : op === "<<" ? "SHL" : "SAR";
          this.emit(`${mn} R${ra}, R${ra}, R${rb}`);
        } else {
          // comparison → 0/1
          const cc = op === "==" ? "JZ" : op === "!=" ? "JNZ" : op === "<" ? "JLT"
            : op === "<=" ? "JLE" : op === ">" ? "JGT" : "JGE";
          const end = this.label("cmpE");
          this.emit(`CMP R${ra}, R${rb}`);
          this.emit(`LDI R${ra}, 1`);
          this.emit(`${cc} ${end}`);
          this.emit(`LDI R${ra}, 0`);
          this.emit(`${end}:`);
        }
        this.release(rb);
        return ra;
      }
      case "power": {
        const ra = this.genExpr(e.base, fn);
        const rb = this.genExpr(e.exp, fn);
        this.libUsed.pow = true;
        const r = this.callHelper2(ra, rb, "__gs_lib_pow");
        this.release(ra);
        this.release(rb);
        return r;
      }
      case "index": {
        const arr = this.chk.arrays.find((a) => a.name === e.name);
        const size = arr?.size ?? 1;
        const off = this.dataOffsets.get(`a:${e.name}`) ?? 0;
        const ri = this.genExpr(e.index, fn);
        this.boundsCheck(ri, size);
        const raddr = this.acquire();
        this.emit(`ADDI R${raddr}, R12, ${off}`);
        this.emit(`ADD R${raddr}, R${raddr}, R${ri}`);
        this.release(ri);
        const r = this.acquire();
        this.emit(`LD R${r}, [R${raddr}, 0]`);
        this.release(raddr);
        return r;
      }
      case "call":
        return this.genCall(e, fn);
    }
  }

  private loadConst(v: number): number {
    const r = this.acquire();
    if (v >= -32768 && v <= 32767) {
      this.emit(`LDI R${r}, ${v}`);
    } else {
      const lo = v & 0xffff;
      const hi = (v >>> 16) & 0xffff;
      this.emit(`LDI R${r}, ${lo}`);
      if (hi !== 0 || (v & 0xffff8000) !== 0) {
        this.emit(`LDIH R${r}, ${hi}`);
      }
    }
    return r;
  }

  /** Inline bounds check: 0 <= ri < size, else the deterministic oob trap. */
  private boundsCheck(ri: number, size: number): void {
    this.libUsed.oob = true;
    this.emit(`CMPI R${ri}, 0`);
    this.emit(`JLT __gs_oob`);
    this.emit(`CMPI R${ri}, ${size}`);
    this.emit(`JGE __gs_oob`);
  }

  /* -------------------------------- calls -------------------------------- */

  private genCall(e: Extract<Expr, { tag: "call" }>, fn: FnCtx | null): number {
    // print / put — UART statements that also legally appear as 0-valued exprs
    if (e.name === "print" || e.name === "put") {
      this.genPrint(e, fn);
      return this.loadConst(0);
    }

    // user function — full spill/args/CALL/cleanup
    const userFn = this.chk.functions.find((f) => f.name === e.name);
    if (userFn) {
      const k = this.spillAll();
      for (const a of e.args) {
        const r = this.genExpr(a, fn);
        this.emit(`PSH R${r}`);
        this.release(r);
      }
      this.emit(`CALL __gs_fn_${userFn.name}`);
      if (e.args.length > 0) this.emit(`ADDI R15, R15, ${e.args.length}`);
      const r = this.acquire();
      this.emit(`MOV R${r}, R0`);
      this.unspill(k);
      return r;
    }

    // builtins
    switch (e.name) {
      case "pin_read": {
        const p = literalOf(e.args[0]) ?? 0;
        const r = this.acquire();
        this.emit(`PINR R${r}, ${p}`);
        return r;
      }
      case "pin_write": {
        const p = literalOf(e.args[0]) ?? 0;
        const rv = this.genExpr(e.args[1], fn);
        this.emit(`PINW R${rv}, ${p}`);
        this.release(rv);
        return this.loadConst(0);
      }
      case "pins_read": {
        const r = this.acquire();
        this.emit(`PINRB R${r}`);
        return r;
      }
      case "pins_write": {
        const rv = this.genExpr(e.args[0], fn);
        this.emit(`PINWB R${rv}`);
        this.release(rv);
        return this.loadConst(0);
      }
      case "uart_send": {
        const rv = this.genExpr(e.args[0], fn);
        this.emit(`TXP R${rv}`);
        this.release(rv);
        return this.loadConst(0);
      }
      case "uart_recv": {
        const r = this.acquire();
        const got = this.label("rxGot");
        this.emit(`RXP R${r}`);
        this.emit(`JNZ ${got}`);
        this.emit(`LDI R${r}, -1`);
        this.emit(`${got}:`);
        return r;
      }
      case "cycle": {
        const r = this.acquire();
        this.emit(`RDCY R${r}`);
        return r;
      }
      case "energy": {
        const r = this.acquire();
        this.emit(`RDER R${r}`);
        return r;
      }
      case "sleep": {
        const v = literalOf(e.args[0]);
        if (v !== null) {
          this.emit(`SLEEP ${v}`);
        } else {
          const r = this.genExpr(e.args[0], fn);
          const loop = this.label("slp");
          const end = this.label("slpE");
          this.emit(`${loop}:`);
          this.emit(`CMPI R${r}, 0`);
          this.emit(`JLE ${end}`);
          this.emit(`SLEEP 1`);
          this.emit(`DEC R${r}`);
          this.emit(`JMP ${loop}`);
          this.emit(`${end}:`);
          this.release(r);
        }
        return this.loadConst(0);
      }
      case "halt": {
        const v = e.args.length ? literalOf(e.args[0]) ?? 0 : 0;
        this.emit(`HALT ${v}`);
        return this.loadConst(0);
      }
      case "abs": {
        const r = this.genExpr(e.args[0], fn);
        this.emit(`ABS R${r}, R${r}`);
        return r;
      }
      case "min": {
        const ra = this.genExpr(e.args[0], fn);
        const rb = this.genExpr(e.args[1], fn);
        const keep = this.label("minK");
        this.emit(`CMP R${ra}, R${rb}`);
        this.emit(`JLE ${keep}`);
        this.emit(`MOV R${ra}, R${rb}`);
        this.emit(`${keep}:`);
        this.release(rb);
        return ra;
      }
      case "max": {
        const ra = this.genExpr(e.args[0], fn);
        const rb = this.genExpr(e.args[1], fn);
        const keep = this.label("maxK");
        this.emit(`CMP R${ra}, R${rb}`);
        this.emit(`JGE ${keep}`);
        this.emit(`MOV R${ra}, R${rb}`);
        this.emit(`${keep}:`);
        this.release(rb);
        return ra;
      }
      default:
        throw new GsCodegenError(`builtin '${e.name}' is not implemented by the codegen`);
    }
  }

  /* -------------------------------- print -------------------------------- */

  private genPrint(e: Extract<Expr, { tag: "call" }>, fn: FnCtx | null): void {
    let first = true;
    for (const a of e.args) {
      if (!first) {
        const rt = this.acquire();
        this.emit(`LDI R${rt}, 32`);
        this.emit(`TXP R${rt}`);
        this.release(rt);
      }
      if (a.tag === "str") {
        this.libUsed.printStr = true;
        this.stringCount++;
        const saved = this.live.includes(1);
        if (saved) this.emit(`PSH R1`);
        this.emit(`LDI R1, "${escapeForGasm(a.value)}"`);
        this.emit(`CALL __gs_lib_print_str`);
        if (saved) this.emit(`POP R1`);
      } else {
        this.libUsed.printNum = true;
        const r = this.genExpr(a, fn);
        this.callHelper1(r, "__gs_lib_print_num");
        this.release(r);
      }
      first = false;
    }
    if (e.name === "print") {
      const rt = this.acquire();
      this.emit(`LDI R${rt}, 10`);
      this.emit(`TXP R${rt}`);
      this.release(rt);
    }
  }

  /* ------------------------------ statements ----------------------------- */

  private genStmt(s: Stmt, fn: FnCtx | null, loop: LoopCtx | null): void {
    this.marker(s.line);
    switch (s.tag) {
      case "assign":
        this.genAssign(s, fn);
        return;
      case "if": {
        const endLabels: string[] = [];
        for (let i = 0; i < s.branches.length; i++) {
          const b = s.branches[i];
          const r = this.genExpr(b.cond, fn);
          const next = this.label("ifN");
          this.emit(`CMPI R${r}, 0`);
          this.emit(`JZ ${next}`);
          this.release(r);
          for (const st of b.body) this.genStmt(st, fn, loop);
          const end = this.label("ifE");
          this.emit(`JMP ${end}`);
          endLabels.push(end);
          this.emit(`${next}:`);
        }
        if (s.orelse) {
          for (const st of s.orelse) this.genStmt(st, fn, loop);
        }
        for (const e2 of endLabels) this.emit(`${e2}:`);
        return;
      }
      case "while": {
        const cond = this.label("whC");
        const end = this.label("whE");
        const ctx: LoopCtx = { breakLabel: end, continueLabel: cond };
        this.emit(`${cond}:`);
        const r = this.genExpr(s.cond, fn);
        this.emit(`CMPI R${r}, 0`);
        this.emit(`JZ ${end}`);
        this.release(r);
        for (const st of s.body) this.genStmt(st, fn, ctx);
        this.emit(`JMP ${cond}`);
        this.emit(`${end}:`);
        return;
      }
      case "for": {
        this.genFor(s, fn, loop);
        return;
      }
      case "return": {
        if (fn) {
          if (s.value) {
            const r = this.genExpr(s.value, fn);
            this.emit(`MOV R0, R${r}`);
            this.release(r);
          } else {
            this.emit(`LDI R0, 0`);
          }
          this.emit(`JMP ${fn.retLabel}`);
        }
        return;
      }
      case "break":
        if (loop) this.emit(`JMP ${loop.breakLabel}`);
        return;
      case "continue":
        if (loop) this.emit(`JMP ${loop.continueLabel}`);
        return;
      case "pass":
        this.emit(`NOP`);
        return;
      case "exprstmt": {
        const r = this.genExpr(s.expr, fn);
        this.release(r);
        return;
      }
      case "funcdef":
      case "arraydecl":
        return; // emitted elsewhere
    }
  }

  private genAssign(s: Extract<Stmt, { tag: "assign" }>, fn: FnCtx | null): void {
    const t = s.target;

    if (t.tag === "name") {
      if (s.op === "=") {
        const r = this.genExpr(s.value, fn);
        this.storeVar(t.name, r, fn);
        this.release(r);
        return;
      }
      // augmented: load, apply, store
      const cur = this.loadVar(t.name, fn);
      this.applyAug(cur, s.op, s.value, fn);
      this.storeVar(t.name, cur, fn);
      this.release(cur);
      return;
    }

    if (t.tag === "index") {
      const arr = this.chk.arrays.find((a) => a.name === t.name);
      const size = arr?.size ?? 1;
      const off = this.dataOffsets.get(`a:${t.name}`) ?? 0;
      const ri = this.genExpr(t.index, fn);
      this.boundsCheck(ri, size);
      const raddr = this.acquire();
      this.emit(`ADDI R${raddr}, R12, ${off}`);
      this.emit(`ADD R${raddr}, R${raddr}, R${ri}`);
      this.release(ri);
      if (s.op === "=") {
        const rv = this.genExpr(s.value, fn);
        this.emit(`ST [R${raddr}, 0], R${rv}`);
        this.release(rv);
      } else {
        const cur = this.acquire();
        this.emit(`LD R${cur}, [R${raddr}, 0]`);
        this.applyAug(cur, s.op, s.value, fn);
        this.emit(`ST [R${raddr}, 0], R${cur}`);
        this.release(cur);
      }
      this.release(raddr);
      return;
    }
  }

  /** cur = cur <op> value  (in place, for augmented assignment). */
  private applyAug(cur: number, op: string, value: Expr, fn: FnCtx | null): void {
    if (op === "**=") {
      this.libUsed.pow = true;
      const rb = this.genExpr(value, fn);
      const r = this.callHelper2(cur, rb, "__gs_lib_pow");
      if (r !== cur) this.emit(`MOV R${cur}, R${r}`);
      this.release(rb);
      if (r !== cur) this.release(r);
      return;
    }
    const rv = this.genExpr(value, fn);
    const mn = op === "+=" ? "ADD" : op === "-=" ? "SUB" : op === "*=" ? "MUL"
      : op === "//=" ? "DIV" : op === "%=" ? "MOD" : op === "&=" ? "AND"
      : op === "|=" ? "OR" : op === "^=" ? "XOR" : op === "<<=" ? "SHL" : "SAR";
    this.emit(`${mn} R${cur}, R${cur}, R${rv}`);
    this.release(rv);
  }

  private genFor(s: Extract<Stmt, { tag: "for" }>, fn: FnCtx | null, _outer: LoopCtx | null): void {
    // init: var = start
    const r0 = this.genExpr(s.start, fn);
    this.storeVar(s.var, r0, fn);
    this.release(r0);

    const stopLit = literalOf(s.stop);
    const stepLit = s.step ? literalOf(s.step) : 1;

    // dynamic stop / step ride on the stack across the loop
    let stackSlots = 0;
    if (stopLit === null) {
      const rs = this.genExpr(s.stop, fn);
      this.emit(`PSH R${rs}`);
      this.release(rs);
      stackSlots++;
    }
    if (s.step && stepLit === null) {
      const rs = this.genExpr(s.step, fn);
      this.emit(`PSH R${rs}`);
      this.release(rs);
      stackSlots++;
    }
    const stopOff = s.step && stepLit === null ? 1 : 0; // [R15+stopOff] = stop

    const cond = this.label("forC");
    const body = this.label("forB");
    const incr = this.label("forI");
    const end = this.label("forE");
    const ctx: LoopCtx = { breakLabel: end, continueLabel: incr };

    this.emit(`${cond}:`);
    const ri = this.loadVar(s.var, fn);
    const fits16 = (v: number): boolean => v >= -32768 && v <= 32767;
    if (stopLit !== null && stepLit !== null && fits16(stopLit)) {
      this.emit(`CMPI R${ri}, ${stopLit}`);
      if (stepLit > 0) this.emit(`JGE ${end}`);
      else this.emit(`JLE ${end}`);
    } else if (stepLit !== null) {
      // dynamic stop (or a stop too large for CMPI), literal step
      const rt = this.acquire();
      if (stopLit !== null) {
        const rc = this.loadConst(stopLit);
        this.emit(`MOV R${rt}, R${rc}`);
        this.release(rc);
      } else {
        this.emit(`LD R${rt}, [R15, ${stopOff}]`);
      }
      this.emit(`CMP R${ri}, R${rt}`);
      this.release(rt);
      if (stepLit > 0) this.emit(`JGE ${end}`);
      else this.emit(`JLE ${end}`);
    } else {
      // dynamic step: 0 → empty; >0 → var >= stop exits; <0 → var <= stop exits
      const rst = this.acquire();
      this.emit(`LD R${rst}, [R15, 0]`);
      this.emit(`CMPI R${rst}, 0`);
      this.emit(`JZ ${end}`);
      const pos = this.label("forP");
      this.emit(`JGT ${pos}`);
      if (stopLit !== null && fits16(stopLit)) {
        this.emit(`CMPI R${ri}, ${stopLit}`);
      } else if (stopLit !== null) {
        const rc = this.loadConst(stopLit);
        this.emit(`CMP R${ri}, R${rc}`);
        this.release(rc);
      } else {
        const rt = this.acquire();
        this.emit(`LD R${rt}, [R15, ${stopOff}]`);
        this.emit(`CMP R${ri}, R${rt}`);
        this.release(rt);
      }
      this.emit(`JLE ${end}`);
      this.emit(`JMP ${body}`);
      this.emit(`${pos}:`);
      if (stopLit !== null && fits16(stopLit)) {
        this.emit(`CMPI R${ri}, ${stopLit}`);
      } else if (stopLit !== null) {
        const rc2 = this.loadConst(stopLit);
        this.emit(`CMP R${ri}, R${rc2}`);
        this.release(rc2);
      } else {
        const rt2 = this.acquire();
        this.emit(`LD R${rt2}, [R15, ${stopOff}]`);
        this.emit(`CMP R${ri}, R${rt2}`);
        this.release(rt2);
      }
      this.release(rst);
      this.emit(`JGE ${end}`);
    }
    this.release(ri);

    this.emit(`${body}:`);
    for (const st of s.body) this.genStmt(st, fn, ctx);

    this.emit(`${incr}:`);
    const rv = this.loadVar(s.var, fn);
    if (stepLit !== null && stepLit >= -32768 && stepLit <= 32767) {
      this.emit(`ADDI R${rv}, R${rv}, ${stepLit}`);
    } else if (stepLit !== null) {
      const rs = this.loadConst(stepLit);
      this.emit(`ADD R${rv}, R${rv}, R${rs}`);
      this.release(rs);
    } else {
      const rs = this.acquire();
      this.emit(`LD R${rs}, [R15, 0]`);
      this.emit(`ADD R${rv}, R${rv}, R${rs}`);
      this.release(rs);
    }
    this.storeVar(s.var, rv, fn);
    this.release(rv);
    this.emit(`JMP ${cond}`);

    this.emit(`${end}:`);
    if (stackSlots > 0) this.emit(`ADDI R15, R15, ${stackSlots}`);
  }

  /* ------------------------------- program ------------------------------- */

  compile(): string {
    this.setupDataLayout();

    const topStmts: Stmt[] = [];
    const funcs: Extract<Stmt, { tag: "funcdef" }>[] = [];
    for (const s of this.program) {
      if (s.tag === "funcdef") funcs.push(s);
      else if (s.tag !== "arraydecl") topStmts.push(s);
    }

    this.emit(`.org 0`);
    this.emit(`__gs_start:`);
    this.emit(`LDI R12, __data`);
    this.emit(`LDI R13, 0`);
    for (const s of topStmts) this.genStmt(s, null, null);
    this.emit(`HALT 0`);

    for (const f of funcs) {
      const info = this.chk.functions.find((x) => x.name === f.name);
      if (!info) continue;
      this.marker(f.line);
      const retLabel = `__gs_fn_${f.name}_ret`;
      const fn: FnCtx = { params: info.params, locals: info.locals, retLabel };
      this.emit(`__gs_fn_${f.name}:`);
      this.emit(`PSH R14`);
      this.emit(`PSH R13`);
      this.emit(`MOV R13, R15`);
      if (info.locals.length > 0) {
        this.emit(`SUBI R15, R15, ${info.locals.length}`);
        this.emit(`LDI R0, 0`);
        for (let k = 1; k <= info.locals.length; k++) {
          this.emit(`ST [R13, -${k}], R0`);
        }
      }
      for (const st of f.body) this.genStmt(st, fn, null);
      this.emit(`LDI R0, 0`);
      this.emit(`${retLabel}:`);
      this.emit(`MOV R15, R13`);
      this.emit(`POP R13`);
      this.emit(`POP R14`);
      this.emit(`RET`);
    }

    this.emitRuntime();

    this.emit(`__data:`);
    for (const g of this.chk.globals) {
      this.emit(`__gs_g_${g.name}: .word ${g.init}`);
    }
    for (const a of this.chk.arrays) {
      if (a.inits.length === 0) {
        this.emit(`__gs_a_${a.name}: .space ${a.size}`);
      } else {
        const words: number[] = [...a.inits];
        while (words.length < a.size) words.push(0);
        this.emit(`__gs_a_${a.name}: .word ${words.join(", ")}`);
      }
    }
    if (this.chk.globals.length === 0 && this.chk.arrays.length === 0) {
      this.emit(`__gs_g_pad: .word 0`);
    }

    return this.asmText;
  }

  /** Emit only the runtime helpers the program actually uses. */
  private emitRuntime(): void {
    // print_num's INT32_MIN path and the oob trap both call print_str,
    // so those helpers pull it in transitively.
    if (this.libUsed.printNum || this.libUsed.oob) this.libUsed.printStr = true;
    if (this.libUsed.printStr) {
      this.emit("");
      this.emit(`; ---- runtime: print a packed string (R1 = word address) ----`);
      this.emit(`__gs_lib_print_str:`);
      this.emit(`PSH R2`);
      this.emit(`PSH R3`);
      this.emit(`__gs_pstr_word:`);
      this.emit(`LD R2, [R1, 0]`);
      for (let k = 0; k < 4; k++) {
        this.emit(`MOV R3, R2`);
        if (k > 0) this.emit(`SHRI R3, R3, ${k * 8}`);
        this.emit(`ANDI R3, R3, 255`);
        this.emit(`CMPI R3, 0`);
        this.emit(`JZ __gs_pstr_ret`);
        this.emit(`TXP R3`);
      }
      this.emit(`ADDI R1, R1, 1`);
      this.emit(`JMP __gs_pstr_word`);
      this.emit(`__gs_pstr_ret:`);
      this.emit(`POP R3`);
      this.emit(`POP R2`);
      this.emit(`RET`);
    }
    if (this.libUsed.printNum) {
      this.emit("");
      this.emit(`; ---- runtime: print R1 as signed decimal ----`);
      this.emit(`__gs_lib_print_num:`);
      this.emit(`PSH R2`);
      this.emit(`PSH R3`);
      this.emit(`PSH R4`);
      this.emit(`PSH R5`);
      this.emit(`LDI R3, 0`);
      this.emit(`CMPI R1, 0`);
      this.emit(`JGE __gs_pnum_pos`);
      this.emit(`LDI R2, 1`);
      this.emit(`SHLI R2, R2, 31`);
      this.emit(`CMP R1, R2`);
      this.emit(`JNZ __gs_pnum_neg`);
      this.emit(`LDI R1, "-2147483648"`);
      this.emit(`PSH R14`);
      this.emit(`CALL __gs_lib_print_str`);
      this.emit(`POP R14`);
      this.emit(`JMP __gs_pnum_done`);
      this.emit(`__gs_pnum_neg:`);
      this.emit(`LDI R2, 45`);
      this.emit(`TXP R2`);
      this.emit(`NEG R1, R1`);
      this.emit(`__gs_pnum_pos:`);
      this.emit(`LDI R2, 10`);
      this.emit(`__gs_pnum_loop:`);
      this.emit(`MOD R4, R1, R2`);
      this.emit(`PSH R4`);
      this.emit(`ADDI R3, R3, 1`);
      this.emit(`DIV R1, R1, R2`);
      this.emit(`JNZ __gs_pnum_loop`);
      this.emit(`__gs_pnum_out:`);
      this.emit(`CMPI R3, 0`);
      this.emit(`JZ __gs_pnum_done`);
      this.emit(`POP R4`);
      this.emit(`ADDI R4, R4, 48`);
      this.emit(`TXP R4`);
      this.emit(`DEC R3`);
      this.emit(`JMP __gs_pnum_out`);
      this.emit(`__gs_pnum_done:`);
      this.emit(`POP R5`);
      this.emit(`POP R4`);
      this.emit(`POP R3`);
      this.emit(`POP R2`);
      this.emit(`RET`);
    }
    if (this.libUsed.pow) {
      this.emit("");
      this.emit(`; ---- runtime: R1 = R1 ** R2 (int32 wrap; exp < 0 gives 0) ----`);
      this.emit(`__gs_lib_pow:`);
      this.emit(`PSH R2`);
      this.emit(`PSH R3`);
      this.emit(`PSH R4`);
      this.emit(`LDI R3, 1`);
      this.emit(`CMPI R2, 0`);
      this.emit(`JLT __gs_pow_zero`);
      this.emit(`JZ __gs_pow_done`);
      this.emit(`__gs_pow_loop:`);
      this.emit(`MOV R4, R2`);
      this.emit(`ANDI R4, R4, 1`);
      this.emit(`CMPI R4, 0`);
      this.emit(`JZ __gs_pow_sq`);
      this.emit(`MUL R3, R3, R1`);
      this.emit(`__gs_pow_sq:`);
      this.emit(`MUL R1, R1, R1`);
      this.emit(`SHRI R2, R2, 1`);
      this.emit(`CMPI R2, 0`);
      this.emit(`JNZ __gs_pow_loop`);
      this.emit(`__gs_pow_done:`);
      this.emit(`MOV R1, R3`);
      this.emit(`POP R4`);
      this.emit(`POP R3`);
      this.emit(`POP R2`);
      this.emit(`RET`);
      this.emit(`__gs_pow_zero:`);
      this.emit(`LDI R1, 0`);
      this.emit(`POP R4`);
      this.emit(`POP R3`);
      this.emit(`POP R2`);
      this.emit(`RET`);
    }
    if (this.libUsed.oob) {
      this.emit("");
      this.emit(`; ---- runtime: deterministic out-of-bounds trap ----`);
      this.emit(`__gs_oob:`);
      this.emit(`LDI R1, "GSCRIPT: index out of bounds"`);
      this.emit(`CALL __gs_lib_print_str`);
      this.emit(`LDI R1, 10`);
      this.emit(`TXP R1`);
      this.emit(`HALT 2`);
    }
  }
}

interface FnCtx {
  params: string[];
  locals: string[];
  retLabel: string;
}

interface LoopCtx {
  breakLabel: string;
  continueLabel: string;
}

class GsCodegenError extends Error {}

/** Escape a GScript string value into a GASM string literal body. */
function escapeForGasm(s: string): string {
  let out = "";
  for (const ch of s) {
    if (ch === "\n") out += "\\n";
    else if (ch === "\t") out += "\\t";
    else if (ch === '"') out += '\\"';
    else if (ch === "\\") out += "\\\\";
    else out += ch;
  }
  return out;
}

/* ------------------------------ entry points ------------------------------ */

export function compileGscript(source: string): GscriptCompileResult {
  const srcLines = source.split("\n");
  const emptyStats: GsStats = {
    sourceLines: srcLines.length,
    functions: 0, globals: 0, arrayWords: 0, strings: 0,
    libUsed: { printNum: false, printStr: false, pow: false, oob: false },
  };

  const lex = lexGscript(source);
  if (!lex.ok) {
    return { ok: false, errors: lex.errors, gasm: "", stats: emptyStats, gsLineByAsmLine: {}, stage: "lex" };
  }
  const parse = parseGscript(lex);
  if (!parse.ok || !parse.program) {
    return { ok: false, errors: parse.errors, gasm: "", stats: emptyStats, gsLineByAsmLine: {}, stage: "parse" };
  }
  const chk = checkGscript(parse.program);
  if (!chk.ok) {
    return { ok: false, errors: chk.errors, gasm: "", stats: emptyStats, gsLineByAsmLine: {}, stage: "check" };
  }

  try {
    const gen = new GsCodeGen(parse.program.body, chk, srcLines);
    const gasm = gen.compile();
    const stats: GsStats = {
      sourceLines: srcLines.length,
      functions: chk.functions.length,
      globals: chk.globals.length,
      arrayWords: chk.arrays.reduce((n, a) => n + a.size, 0),
      strings: gen.stringCount,
      libUsed: gen.libUsed,
    };
    return { ok: true, errors: [], gasm, stats, gsLineByAsmLine: gen.gsLineByAsmLine, stage: "codegen" };
  } catch (e) {
    return {
      ok: false,
      errors: [{ line: 1, message: e instanceof Error ? e.message : String(e), code: "GS-E09" }],
      gasm: "",
      stats: emptyStats,
      gsLineByAsmLine: {},
      stage: "codegen",
    };
  }
}

/** Compile GScript all the way to an AISC-1 image. */
export function buildGscript(source: string): GscriptBuildResult {
  const r = compileGscript(source);
  if (!r.ok) return { ...r, asm: null };
  const asm = assemble(r.gasm);
  return { ...r, asm };
}

/* -------------------------------- samples --------------------------------- */

export interface GsSample {
  id: string;
  name: string;
  blurb: string;
  tryIt: string;
  code: string;
}

export const GSCRIPT_SAMPLES: GsSample[] = [
  {
    id: "hello",
    name: "01 · Hello, Silicon",
    blurb: "The Python of silicon, in six lines: strings, numbers, arithmetic, a function — compiled through GASM before your eyes.",
    tryIt: "Press COMPILE, then read the generated GASM below the editor — every line of GScript becomes lines of honest assembly.",
    code: `# GScript — the Python of silicon
# This compiles through GASM into AISC-1 machine words.

def add(a, b):
    return a + b

x = add(1975, 2021)
print("1975 + 2021 =", x)
print("int32 wrap:", 2147483647 + 1)

for i in range(3):
    print("tick", i)
`,
  },
  {
    id: "fib",
    name: "02 · Recursive Fibonacci",
    blurb: "Real recursion on a stack machine: fib() calls itself, frames pushed and popped, results returned in R0.",
    tryIt: "Run it — then open the DISASSEMBLY tab and watch CALL/PSH/RET build the recursion live.",
    code: `# Recursion works: every call gets a fresh frame.

def fib(n):
    if n < 2:
        return n
    return fib(n - 1) + fib(n - 2)

for i in range(12):
    print("fib", i, fib(i))
`,
  },
  {
    id: "sieve",
    name: "03 · Prime Sieve",
    blurb: "Arrays with bounds checking: a classic Eratosthenes sieve in GScript, stored in the chip's data section.",
    tryIt: "Run it and read the primes under 60 in the UART console. Try raising the limit — arrays grow to 1024 words.",
    code: `# The sieve of Eratosthenes — with a bounds-checked array.

limit = 60
array sieve[61]

for i in range(2, limit + 1):
    sieve[i] = 1

i = 2
while i * i <= limit:
    if sieve[i]:
        j = i * i
        while j <= limit:
            sieve[j] = 0
            j = j + i
    i = i + 1

count = 0
for i in range(2, limit + 1):
    if sieve[i]:
        put(i, " ")
        count = count + 1
print()
print("primes:", count)
`,
  },
  {
    id: "sensor",
    name: "04 · Sensor Gate",
    blurb: "The Iteration-1 physical-world story, retold in 15 lines: read the IN0–IN3 sensor bank, alarm on OUT7 above threshold 8.",
    tryIt: "Run it, then toggle IN0..IN3 on the Pin Board — the alarm LED OUT7 answers live, readings print on change.",
    code: `# The physical world in, decisions out — in GScript.
# IN0..IN3 form a 4-bit sensor; OUT7 is the alarm.

last = -1
while True:
    v = pins_read() & 15
    if v != last:
        last = v
        print("reading:", v)
    if v > 8:
        pin_write(7, 1)
    else:
        pin_write(7, 0)
    sleep(5)
`,
  },
  {
    id: "blinky",
    name: "05 · Blinky",
    blurb: "The Hello-World of silicon, high-level edition: OUT0 toggles forever at 10% energy per idle cycle.",
    tryIt: "Run it and watch OUT0 glow on the Pin Board. Slow the clock to 1× to see each toggle.",
    code: `# OUT0 blinks forever.

state = 0
while True:
    pin_write(0, state)
    state = 1 - state
    sleep(120)
`,
  },
  {
    id: "echo",
    name: "06 · UART Echo",
    blurb: "Interactive serial in four lines: uart_recv() returns -1 when the stream is empty — non-blocking by design.",
    tryIt: "Run it, click into the UART console and type — the chip echoes every byte back to you.",
    code: `# Type in the console; the chip answers.

while True:
    c = uart_recv()
    if c >= 0:
        uart_send(c)
`,
  },
  {
    id: "determinism",
    name: "07 · Determinism Proof",
    blurb: "Accountability by design: cycle() and energy() are architectural registers — same program, same answer, forever.",
    tryIt: "Run it several times: the elapsed cycles and nJ never change. That is the GScript contract.",
    code: `# Time and energy are architectural, not accidental.

a = cycle()
e0 = energy()

total = 0
for i in range(1000):
    total = total + i

b = cycle()
e1 = energy()

print("sum 0..999 =", total)
print("cycles:", b - a)
print("energy nJ:", e1 - e0)
`,
  },
];
