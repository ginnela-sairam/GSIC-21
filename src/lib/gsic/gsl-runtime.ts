/**
 * ============================================================================
 *  GSIC-21 · GSL Runtime — deterministic execution of extension bodies
 * ============================================================================
 *  Interprets checked GSL statements with exact int32 two's-complement
 *  semantics — identical to the AISC-1 base core. Every execution runs under
 *  a fixed statement budget, so a GSL extension can ALWAYS be relied upon to
 *  terminate: determinism is sacred.
 *
 *  The runtime talks to the machine only through the XinsContext interface,
 *  which the simulator provides. It never touches machine internals directly.
 * ============================================================================
 */

import type { Expr, Stmt } from "./gsl-ast";
import { maskBits, sextBits } from "./gsl-check";
import type { XinsContextLike } from "./isa-spec";

/** The window a GSL extension sees of its host machine — built by the simulator. */
export type XinsContext = XinsContextLike;

/** Maximum statements + loop tests per single XINS execution. */
export const GSL_EXECUTION_BUDGET = 20_000;

/**
 * Executes one checked extension body against a context.
 * All arithmetic is int32, matching the base core exactly.
 */
export class GslExec {
  private budget: number;
  private readonly locals = new Map<string, number>();

  constructor(
    private readonly ctx: XinsContext,
    budget: number = GSL_EXECUTION_BUDGET,
  ) {
    this.budget = budget;
  }

  run(body: Stmt[]): void {
    this.execStmts(body);
  }

  /* ------------------------------ statements ------------------------------ */

  private tick(): void {
    if (--this.budget < 0) {
      this.ctx.raiseFault(
        `GSL extension exceeded its execution budget (${GSL_EXECUTION_BUDGET} steps) — possible infinite loop. Determinism is protected; the chip stopped.`
      );
    }
  }

  private execStmts(stmts: Stmt[]): void {
    const outerKeys = new Set(this.locals.keys());
    for (const s of stmts) {
      if (this.ctx.faulted) break;
      this.execStmt(s);
    }
    for (const k of [...this.locals.keys()]) {
      if (!outerKeys.has(k)) this.locals.delete(k);
    }
  }

  private execStmt(s: Stmt): void {
    this.tick();
    if (this.ctx.faulted) return;

    switch (s.kind) {
      case "assign": {
        const v = this.eval(s.expr);
        if (this.ctx.faulted) return;
        this.assign(s.target, v);
        return;
      }
      case "let": {
        const v = this.eval(s.expr);
        if (this.ctx.faulted) return;
        this.locals.set(s.name, v);
        return;
      }
      case "if": {
        const c = this.eval(s.cond);
        if (this.ctx.faulted) return;
        if (c !== 0) this.execStmts(s.then);
        else if (s.other) this.execStmts(s.other);
        return;
      }
      case "while": {
        for (;;) {
          this.tick();
          if (this.ctx.faulted) return;
          const c = this.eval(s.cond);
          if (this.ctx.faulted) return;
          if (c === 0) return;
          this.execStmts(s.body);
          if (this.ctx.faulted) return;
        }
      }
      case "repeat": {
        let n = this.eval(s.count);
        if (this.ctx.faulted) return;
        if (n < 0) n = 0;
        while (n > 0) {
          this.tick();
          if (this.ctx.faulted) return;
          this.execStmts(s.body);
          if (this.ctx.faulted) return;
          n--;
        }
        return;
      }
      case "emit": {
        const v = this.eval(s.expr);
        if (this.ctx.faulted) return;
        this.ctx.emitByte(v & 0xff);
        return;
      }
      case "fault": {
        this.ctx.raiseFault(`GSL fault: ${s.message}`);
        return;
      }
    }
  }

  private assign(
    target: { kind: "name"; name: string } | { kind: "mem"; index: Expr } | { kind: "pin_out"; index: Expr },
    v: number,
  ): void {
    if (target.kind === "name") {
      if (this.locals.has(target.name)) {
        this.locals.set(target.name, v | 0);
      } else if (target.name === "rd") {
        this.ctx.setRd(v | 0);
      } else {
        this.ctx.setChipReg(target.name, v);
      }
      return;
    }
    const idx = this.eval(target.index);
    if (this.ctx.faulted) return;
    if (target.kind === "mem") {
      this.ctx.writeMem(idx, v);
    } else {
      this.ctx.setPinOut(idx, v & 1);
    }
  }

  /* ------------------------------ expressions ----------------------------- */

  private eval(e: Expr): number {
    if (this.ctx.faulted) return 0;
    switch (e.kind) {
      case "int":
        return e.value;

      case "name":
        if (this.locals.has(e.name)) return this.locals.get(e.name)!;
        if (e.name === "rs") return this.ctx.rs;
        if (e.name === "rt") return this.ctx.rt;
        if (e.name === "rd") return this.ctx.rd;
        if (e.name === "cycle") return this.ctx.cycle;
        if (e.name === "ereg") return this.ctx.ereg;
        return this.ctx.getChipReg(e.name);

      case "unary": {
        const v = this.eval(e.expr);
        if (this.ctx.faulted) return 0;
        if (e.op === "-") return (-v) | 0;
        if (e.op === "~") return ~v;
        return v === 0 ? 1 : 0;
      }

      case "binary": {
        const op = e.op;
        // short-circuit
        if (op === "&&") {
          const l = this.eval(e.left);
          if (this.ctx.faulted) return 0;
          if (l === 0) return 0;
          return this.eval(e.right) !== 0 ? 1 : 0;
        }
        if (op === "||") {
          const l = this.eval(e.left);
          if (this.ctx.faulted) return 0;
          if (l !== 0) return 1;
          return this.eval(e.right) !== 0 ? 1 : 0;
        }
        const a = this.eval(e.left);
        if (this.ctx.faulted) return 0;
        const b = this.eval(e.right);
        if (this.ctx.faulted) return 0;
        switch (op) {
          case "+": return (a + b) | 0;
          case "-": return (a - b) | 0;
          case "*": return Math.imul(a, b);
          case "/":
            if (b === 0) {
              this.ctx.raiseFault("Division by zero inside a GSL extension.");
              return 0;
            }
            return (a / b) | 0;
          case "%":
            if (b === 0) {
              this.ctx.raiseFault("Modulo by zero inside a GSL extension.");
              return 0;
            }
            return (a % b) | 0;
          case "&": return a & b;
          case "|": return a | b;
          case "^": return a ^ b;
          case "<<": return (a << (b & 31)) | 0;
          case ">>": return (a >> (b & 31)) | 0;
          case ">>>": return (a >>> (b & 31)) | 0;
          case "==": return a === b ? 1 : 0;
          case "!=": return a !== b ? 1 : 0;
          case "<": return a < b ? 1 : 0;
          case "<=": return a <= b ? 1 : 0;
          case ">": return a > b ? 1 : 0;
          case ">=": return a >= b ? 1 : 0;
        }
        return 0;
      }

      case "ternary": {
        const c = this.eval(e.cond);
        if (this.ctx.faulted) return 0;
        return this.eval(c !== 0 ? e.then : e.other);
      }

      case "slice": {
        const v = this.eval(e.expr);
        if (this.ctx.faulted) return 0;
        return (v >>> e.lo) & maskBits(e.hi - e.lo + 1);
      }

      case "call": {
        const args = e.args.map((a) => this.eval(a));
        if (this.ctx.faulted) return 0;
        const a = args[0] ?? 0;
        const b = args[1] ?? 0;
        switch (e.fn) {
          case "abs": return a === -2147483648 ? a : a < 0 ? -a : a;
          case "min": return Math.min(a, b);
          case "max": return Math.max(a, b);
          case "sext": return sextBits(a, b);
          case "zext": return (a >>> 0) & maskBits(b);
          default: return 0;
        }
      }

      case "mem": {
        const a = this.eval(e.index);
        if (this.ctx.faulted) return 0;
        return this.ctx.readMem(a);
      }
      case "pin_in": {
        const i = this.eval(e.index);
        if (this.ctx.faulted) return 0;
        return this.ctx.pinIn(i);
      }
      case "pin_out": {
        const i = this.eval(e.index);
        if (this.ctx.faulted) return 0;
        return this.ctx.pinOut(i);
      }
    }
  }
}
