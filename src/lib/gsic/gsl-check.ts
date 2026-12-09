/**
 * ============================================================================
 *  GSIC-21 · GSL Semantic Checker — the gatekeeper of the language
 * ============================================================================
 *  Validates a parsed chip: names, widths, ranges, scopes, read-only
 *  protection, operand roles, resource limits. This is Iteration 2's
 *  "DRC-lite" — a chip that does not pass here can never exist. Iteration 3
 *  (FABRIC) will extend this into the signed cloud-GDS artifact pipeline.
 *
 *  Everything is checked BEFORE the chip runs: same source, same verdict,
 *  same silicon — every time, forever.
 * ============================================================================
 */

import type {
  CheckedChip, CheckedVector, CheckedXins, Expr, GslChipAst, GslError, GslWarning, Stmt,
} from "./gsl-ast";

export interface CheckResult {
  chip: CheckedChip | null;
  errors: GslError[];
  warnings: GslWarning[];
}

/* Resource limits — the Iteration 2/3 rulebook. */
export const GSL_LIMITS = {
  chipName: 24,
  xinsName: 16,
  maxXins: 16,
  maxBanksPerDir: 32,
  maxPinsPerDir: 32,
  minMem: 256,
  maxMem: 16384,
  maxRegs: 32,
  maxCycles: 256,
  maxEnergy: 65535,
  maxVectors: 64,
} as const;

/** Names the runtime owns — chip registers and locals may not use them. */
const RESERVED = new Set([
  "rd", "rs", "rt", "mem", "pin_in", "pin_out", "cycle", "ereg",
  "abs", "min", "max", "sext", "zext",
  "chip", "version", "vendor", "desc", "core", "pins", "mem", "ram", "words",
  "regs", "xins", "cycles", "energy", "let", "if", "else", "while", "repeat",
  "emit", "fault", "in", "out", "u8", "u16", "u32", "vectors",
]);

const FUNCTIONS: Record<string, { arity: number; docs: string }> = {
  abs: { arity: 1, docs: "abs(x) — absolute value (INT32_MIN stays INT32_MIN)" },
  min: { arity: 2, docs: "min(a, b) — signed minimum" },
  max: { arity: 2, docs: "max(a, b) — signed maximum" },
  sext: { arity: 2, docs: "sext(x, bits) — sign-extend the low `bits` bits (1..31)" },
  zext: { arity: 2, docs: "zext(x, bits) — zero-extend the low `bits` bits (1..32)" },
};

export function checkGsl(ast: GslChipAst): CheckResult {
  const errors: GslError[] = [];
  const warnings: GslWarning[] = [];

  const err = (line: number, col: number, message: string, excerpt?: string) =>
    errors.push({ line, col, message, excerpt });

  /* ------------------------ constant evaluation -------------------------- */
  /** Evaluates a constant expression with exact int32 semantics. */
  const constEval = (e: Expr): number | null => {
    switch (e.kind) {
      case "int":
        return e.value;
      case "unary": {
        const v = constEval(e.expr);
        if (v === null) return null;
        if (e.op === "-") return (-v) | 0;
        if (e.op === "~") return ~v;
        return v === 0 ? 1 : 0;
      }
      case "binary": {
        const a = constEval(e.left);
        const b = constEval(e.right);
        if (a === null || b === null) return null;
        switch (e.op) {
          case "+": return (a + b) | 0;
          case "-": return (a - b) | 0;
          case "*": return Math.imul(a, b);
          case "/": if (b === 0) return null; return (a / b) | 0;
          case "%": if (b === 0) return null; return (a % b) | 0;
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
          case "&&": return (a !== 0 && b !== 0) ? 1 : 0;
          case "||": return (a !== 0 || b !== 0) ? 1 : 0;
        }
        return null;
      }
      case "ternary": {
        const c = constEval(e.cond);
        if (c === null) return null;
        return constEval(c !== 0 ? e.then : e.other);
      }
      case "slice": {
        const v = constEval(e.expr);
        if (v === null) return null;
        return (v >>> e.lo) & maskBits(e.hi - e.lo + 1);
      }
      case "call": {
        // constant folding for pure helpers with constant args
        const args = e.args.map(constEval);
        if (args.some((a) => a === null)) return null;
        const [a = 0, b = 0] = args as number[];
        switch (e.fn) {
          case "abs": return a === -2147483648 ? a : a < 0 ? -a : a;
          case "min": return Math.min(a, b);
          case "max": return Math.max(a, b);
          case "sext": return sextBits(a, b);
          case "zext": return (a >>> 0) & maskBits(b);
          default: return null;
        }
      }
      default:
        return null; // names, memory, pins → not constant
    }
  };

  /* ------------------------------ structure ------------------------------ */

  if (!/^[A-Z][A-Z0-9-]{1,23}$/.test(ast.name)) {
    err(ast.line, 1,
      `Chip name '${ast.name}' must be UPPER-CASE letters/digits/dashes, 2–${GSL_LIMITS.chipName} characters (e.g. ARYABHATA-G1).`,
      ast.name);
  }

  if (ast.core !== "AISC1") {
    err(ast.coreLine || ast.line, 1,
      ast.core === ""
        ? "Missing 'core AISC1' — every GSIC chip stands on the frozen AISC-1 base."
        : `Unknown core '${ast.core}'. Iteration 2 supports core AISC1 only.`);
  }

  /* pins */
  let pinsIn = 0;
  let pinsOut = 0;
  const bankNamesIn = new Set<string>();
  const bankNamesOut = new Set<string>();
  const banksIn: { name: string; count: number }[] = [];
  const banksOut: { name: string; count: number }[] = [];

  for (const bank of ast.banksIn) {
    const size = constEval(bank.size);
    if (size === null || size < 1 || size > GSL_LIMITS.maxPinsPerDir) {
      err(bank.line, 1, `Input bank '${bank.name}' width must be a constant 1..${GSL_LIMITS.maxPinsPerDir}.`);
      continue;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(bank.name)) {
      err(bank.line, 1, `Pin bank name '${bank.name}' must be lower-case (e.g. sensors, ctrl).`);
      continue;
    }
    if (bankNamesIn.has(bank.name)) {
      err(bank.line, 1, `Duplicate input bank '${bank.name}'.`);
      continue;
    }
    bankNamesIn.add(bank.name);
    pinsIn += size;
    banksIn.push({ name: bank.name, count: size });
    if (pinsIn > GSL_LIMITS.maxPinsPerDir) {
      err(bank.line, 1, `Input pins exceed ${GSL_LIMITS.maxPinsPerDir} (got ${pinsIn}).`);
    }
  }
  for (const bank of ast.banksOut) {
    const size = constEval(bank.size);
    if (size === null || size < 1 || size > GSL_LIMITS.maxPinsPerDir) {
      err(bank.line, 1, `Output bank '${bank.name}' width must be a constant 1..${GSL_LIMITS.maxPinsPerDir}.`);
      continue;
    }
    if (!/^[a-z][a-z0-9_]*$/.test(bank.name)) {
      err(bank.line, 1, `Pin bank name '${bank.name}' must be lower-case (e.g. leds, actuators).`);
      continue;
    }
    if (bankNamesOut.has(bank.name)) {
      err(bank.line, 1, `Duplicate output bank '${bank.name}'.`);
      continue;
    }
    bankNamesOut.add(bank.name);
    pinsOut += size;
    banksOut.push({ name: bank.name, count: size });
    if (pinsOut > GSL_LIMITS.maxPinsPerDir) {
      err(bank.line, 1, `Output pins exceed ${GSL_LIMITS.maxPinsPerDir} (got ${pinsOut}).`);
    }
  }

  /* omitted pins block → the friendly full legacy geometry (32/32) */
  if (ast.banksIn.length === 0 && ast.banksOut.length === 0) {
    pinsIn = 32;
    pinsOut = 32;
  }

  /* memory */
  let memWords = 16384;
  if (ast.memWords !== null) {
    const v = constEval(ast.memWords);
    if (v === null || v < GSL_LIMITS.minMem || v > GSL_LIMITS.maxMem) {
      err(ast.line, 1, `ram size must be a constant ${GSL_LIMITS.minMem}..${GSL_LIMITS.maxMem} words.`);
    } else {
      memWords = v;
    }
  }

  /* registers */
  if (ast.regs.length > GSL_LIMITS.maxRegs) {
    err(ast.line, 1, `Too many chip registers (max ${GSL_LIMITS.maxRegs}, got ${ast.regs.length}).`);
  }
  const regNames = new Set<string>();
  const regs: { name: string; width: 8 | 16 | 32; init: number }[] = [];
  for (const r of ast.regs) {
    if (!/^[a-z][a-z0-9_]*$/.test(r.name)) {
      err(r.line, 1, `Register name '${r.name}' must be lower-case (e.g. acc, sens_seed).`);
      continue;
    }
    if (RESERVED.has(r.name)) {
      err(r.line, 1, `Register name '${r.name}' is reserved by the language.`);
      continue;
    }
    if (regNames.has(r.name)) {
      err(r.line, 1, `Duplicate register '${r.name}'.`);
      continue;
    }
    regNames.add(r.name);
    const init = constEval(r.init);
    if (init === null) {
      err(r.line, 1, `Register '${r.name}' initial value must be a constant expression.`);
      continue;
    }
    const isExplicitNegative = (e: Expr): boolean => {
      if (e.kind === "unary" && e.op === "-") {
        const v = constEval(e.expr);
        return v !== null && v > 0;
      }
      if (e.kind === "binary" && e.op === "-") {
        const a = constEval(e.left);
        const b = constEval(e.right);
        return a !== null && b !== null && !isExplicitNegative(e.left) && !isExplicitNegative(e.right) && (a >>> 0) < (b >>> 0);
      }
      return false;
    };
    const neg = isExplicitNegative(r.init);
    if (r.width === 32) {
      if (neg) {
        err(r.line, 1, `Register '${r.name}' initial value ${init} does not fit u32 (0..0xFFFFFFFF).`);
        continue;
      }
      regs.push({ name: r.name, width: r.width, init: init | 0 });
    } else {
      const limit = r.width === 8 ? 0xff : 0xffff;
      if (neg || init < 0 || init > limit) {
        err(r.line, 1, `Register '${r.name}' initial value ${init} does not fit u${r.width}.`);
        continue;
      }
      regs.push({ name: r.name, width: r.width, init });
    }
  }

  /* xins */
  if (ast.xins.length > GSL_LIMITS.maxXins) {
    err(ast.line, 1, `Too many extensions (max ${GSL_LIMITS.maxXins} opcode slots, got ${ast.xins.length}).`);
  }
  const xinsNames = new Set<string>();
  const checkedXins: CheckedXins[] = [];

  ast.xins.forEach((decl, slot) => {
    if (!/^[A-Z][A-Z0-9_]{0,15}$/.test(decl.name)) {
      err(decl.line, 1, `Extension name '${decl.name}' must be UPPER-CASE letters/digits/underscores, ≤ ${GSL_LIMITS.xinsName} characters.`);
    }
    if (xinsNames.has(decl.name)) {
      err(decl.line, 1, `Duplicate extension '${decl.name}'.`);
    }
    xinsNames.add(decl.name);

    for (const op of decl.operands) {
      if (!["rd", "rs", "rt"].includes(op)) {
        err(decl.line, 1, `Extension '${decl.name}': operand role '${op}' must be one of rd, rs, rt.`);
      }
    }
    if (new Set(decl.operands).size !== decl.operands.length) {
      err(decl.line, 1, `Extension '${decl.name}': duplicate operand role.`);
    }

    const cycles = constEval(decl.cycles);
    const energy = constEval(decl.energy);
    if (cycles === null || cycles < 1 || cycles > GSL_LIMITS.maxCycles) {
      err(decl.line, 1, `Extension '${decl.name}' cycles must be a constant 1..${GSL_LIMITS.maxCycles}.`);
    }
    if (energy === null || energy < 0 || energy > GSL_LIMITS.maxEnergy) {
      err(decl.line, 1, `Extension '${decl.name}' energy must be a constant 0..${GSL_LIMITS.maxEnergy} nJ.`);
    }

    // scope: operands + chip registers + block-scoped locals (never hoisted out of if/while/repeat)
    const regUsage = new Set<string>();
    const baseReadable = new Set<string>([...decl.operands, ...regNames, "cycle", "ereg"]);
    const baseWritable = new Set<string>([...regNames, "rd"]);

    const checkExpr = (e: Expr, localsInScope: Set<string>): void => {
      switch (e.kind) {
        case "name":
          if (!baseReadable.has(e.name) && !localsInScope.has(e.name)) {
            err(e.line, e.col,
              `Unknown name '${e.name}' in extension '${decl.name}'. In scope: ${[...decl.operands, ...regNames, ...localsInScope].join(", ") || "(none)"}.`,
              e.name);
          } else if (regNames.has(e.name)) {
            regUsage.add(e.name);
          }
          break;
        case "unary": checkExpr(e.expr, localsInScope); break;
        case "binary": checkExpr(e.left, localsInScope); checkExpr(e.right, localsInScope); break;
        case "ternary": checkExpr(e.cond, localsInScope); checkExpr(e.then, localsInScope); checkExpr(e.other, localsInScope); break;
        case "slice":
          checkExpr(e.expr, localsInScope);
          if (e.hi < 0 || e.hi > 31 || e.lo < 0 || e.lo > 31 || e.lo > e.hi) {
            err(e.line, e.col, `Bit slice [${e.hi}:${e.lo}] is invalid — bounds must be 0..31 with hi ≥ lo.`);
          }
          break;
        case "call": {
          const f = FUNCTIONS[e.fn];
          if (!f) {
            err(e.line, e.col, `Unknown function '${e.fn}'. Available: ${Object.keys(FUNCTIONS).join(", ")}.`);
          } else if (e.args.length !== f.arity) {
            err(e.line, e.col, `${f.docs} — got ${e.args.length} argument(s).`);
          }
          for (const a of e.args) checkExpr(a, localsInScope);
          if (f && (e.fn === "sext" || e.fn === "zext")) {
            const bits = constEval(e.args[1]);
            const maxBits = e.fn === "sext" ? 31 : 32;
            if (bits === null || bits < 1 || bits > maxBits) {
              err(e.line, e.col, `${e.fn} width must be a constant 1..${maxBits}.`);
            }
          }
          break;
        }
        case "mem": case "pin_in": case "pin_out":
          checkExpr(e.index, localsInScope);
          break;
        case "int":
          break;
      }
    };

    const checkStmts = (stmts: Stmt[], parentScope: Set<string>): void => {
      const localsInScope = new Set<string>(parentScope);
      for (const s of stmts) {
        switch (s.kind) {
          case "assign": {
            const t = s.target;
            if (t.kind === "name") {
              if (!baseWritable.has(t.name) && !localsInScope.has(t.name)) {
                if (decl.operands.includes(t.name) && t.name !== "rd") {
                  err(t.line, t.col, `Cannot assign to '${t.name}' — only rd (the destination) is writable; rs and rt are sources.`);
                } else if (t.name === "cycle" || t.name === "ereg") {
                  err(t.line, t.col, `Cannot assign to '${t.name}' — it is a read-only machine counter.`);
                } else {
                  err(t.line, t.col, `Cannot assign to '${t.name}' — unknown name.`, t.name);
                }
              } else if (regNames.has(t.name)) {
                regUsage.add(t.name);
              }
            }
            checkExpr(s.expr, localsInScope);
            if (t.kind !== "name") checkExpr(t.index, localsInScope);
            break;
          }
          case "let":
            checkExpr(s.expr, localsInScope);
            if (localsInScope.has(s.name)) {
              err(s.line, s.col, `Local '${s.name}' declared twice in extension '${decl.name}'.`);
            }
            if (regNames.has(s.name) || decl.operands.includes(s.name)) {
              err(s.line, s.col, `Local '${s.name}' shadows a register or operand — pick another name.`);
            }
            localsInScope.add(s.name);
            break;
          case "if":
            checkExpr(s.cond, localsInScope);
            checkStmts(s.then, localsInScope);
            if (s.other) checkStmts(s.other, localsInScope);
            break;
          case "while":
            checkExpr(s.cond, localsInScope);
            checkStmts(s.body, localsInScope);
            break;
          case "repeat":
            checkExpr(s.count, localsInScope);
            checkStmts(s.body, localsInScope);
            break;
          case "emit": checkExpr(s.expr, localsInScope); break;
          case "fault": break;
        }
      }
    };
    checkStmts(decl.body, new Set<string>());

    checkedXins.push({
      name: decl.name,
      slot,
      operands: decl.operands,
      cycles: cycles ?? 1,
      energy: energy ?? 1,
      doc: decl.doc,
      body: decl.body,
    });
  });

  /* ----------------- vectors (Iteration 3 — self-certification) ------------- */

  if (ast.vectors.length > GSL_LIMITS.maxVectors) {
    err(ast.line, 1, `Too many test vectors (max ${GSL_LIMITS.maxVectors}, got ${ast.vectors.length}).`);
  }
  const slotByExt = new Map(checkedXins.map((x) => [x.name, x.slot]));
  const checkedVectors: CheckedVector[] = [];
  for (const v of ast.vectors) {
    const slot = slotByExt.get(v.ext);
    if (slot === undefined) {
      err(v.line, 1, `Vector references '${v.ext}' — no extension with that name exists on this chip.`, v.ext);
      continue;
    }
    const rs = constEval(v.rs);
    const rt = constEval(v.rt);
    if (rs === null || rt === null) {
      err(v.line, 1, `Vector for '${v.ext}': operands must be constant expressions.`);
      continue;
    }
    if (v.expectFault) {
      checkedVectors.push({ ext: v.ext, slot, rs: rs | 0, rt: rt | 0, expect: null, expectFault: true, line: v.line });
      continue;
    }
    const e = v.expect === null ? null : constEval(v.expect);
    if (e === null) {
      err(v.line, 1, `Vector for '${v.ext}': expected value must be a constant expression (or the keyword FAULT).`);
      continue;
    }
    if (e > 2147483647 || e < -2147483648) {
      err(v.line, 1, `Vector for '${v.ext}': expected value ${e} does not fit an int32.`);
      continue;
    }
    checkedVectors.push({ ext: v.ext, slot, rs: rs | 0, rt: rt | 0, expect: e | 0, expectFault: false, line: v.line });
  }

  /* warnings: registers nobody touches */
  for (const r of regs) {
    if (!regTouched(ast.xins, r.name)) {
      warnings.push({ line: ast.line, message: `Register '${r.name}' is never read or written by any extension.` });
    }
  }

  if (errors.length > 0) return { chip: null, errors, warnings };

  return {
    chip: {
      name: ast.name,
      version: ast.version ?? "1.0.0",
      vendor: ast.vendor ?? "unknown",
      desc: ast.desc ?? "",
      pinsInCount: pinsIn,
      pinsOutCount: pinsOut,
      banksIn,
      banksOut,
      memWords,
      regs,
      xins: checkedXins,
      vectors: checkedVectors,
    },
    errors,
    warnings,
  };
}

/** Does any xins body reference the given register name? */
function regTouched(xins: GslChipAst["xins"], name: string): boolean {
  const exprUses = (e: Expr): boolean => {
    switch (e.kind) {
      case "name": return e.name === name;
      case "unary": return exprUses(e.expr);
      case "binary": return exprUses(e.left) || exprUses(e.right);
      case "ternary": return exprUses(e.cond) || exprUses(e.then) || exprUses(e.other);
      case "slice": return exprUses(e.expr);
      case "call": return e.args.some(exprUses);
      case "mem": case "pin_in": case "pin_out": return exprUses(e.index);
      case "int": return false;
    }
  };
  const stmtUses = (s: Stmt): boolean => {
    switch (s.kind) {
      case "assign": {
        const t = s.target;
        return (t.kind === "name" && t.name === name)
          || (t.kind !== "name" && exprUses(t.index))
          || exprUses(s.expr);
      }
      case "let": return exprUses(s.expr);
      case "if": return exprUses(s.cond) || s.then.some(stmtUses) || (s.other?.some(stmtUses) ?? false);
      case "while": return exprUses(s.cond) || s.body.some(stmtUses);
      case "repeat": return exprUses(s.count) || s.body.some(stmtUses);
      case "emit": return exprUses(s.expr);
      case "fault": return false;
    }
  };
  return xins.some((x) => x.body.some(stmtUses));
}

/* --------------------------- bit helpers (shared) -------------------------- */

export function maskBits(bits: number): number {
  // bits is 1..32
  if (bits >= 32) return 0xffffffff;
  return ((1 << bits) - 1) >>> 0;
}

export function sextBits(v: number, bits: number): number {
  const shift = 32 - bits;
  return (v << shift) >> shift;
}
