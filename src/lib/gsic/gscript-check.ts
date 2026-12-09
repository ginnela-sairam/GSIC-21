/**
 * ============================================================================
 *  GSIC-21 · GScript Semantic Checker  (Language #5, stage 3 of 4)
 * ============================================================================
 *  Scopes, arity, arrays, literals — everything the codegen needs to be
 *  certain of before it emits a single GASM line:
 *
 *    - name resolution: locals (params + assigned names) shadow globals;
 *      globals = top-level assignments + arrays + functions
 *    - user function arity, builtin arity and literal-only arguments
 *      (pin indices and halt codes are ISA immediates — honest silicon)
 *    - strings live only as DIRECT arguments of print()/put()
 *    - return/break/continue placement, def/array placement
 *    - hard limits (params, locals, globals, arrays, functions)
 * ============================================================================
 */

import {
  GS_BUILTIN_NAMES,
  GS_BUILTINS,
  GS_ERRORS,
  GSCRIPT_LIMITS,
  type Expr,
  type GsError,
  type GsProgram,
  type Stmt,
} from "./gscript-ast";

export interface GlobalVar {
  name: string;
  init: number;
}

export interface GlobalArray {
  name: string;
  size: number;
  inits: number[];
}

export interface FuncInfo {
  name: string;
  params: string[];
  /** Assigned names in the body beyond params = locals. */
  locals: string[];
}

export interface CheckResult {
  ok: boolean;
  errors: GsError[];
  globals: GlobalVar[];
  arrays: GlobalArray[];
  functions: FuncInfo[];
}

interface Scope {
  kind: "top" | "function";
  fn?: FuncInfo;
}

/** Literal or a trivially-foldable literal (True/False, -5, paren-wrapped). */
export function literalOf(e: Expr): number | null {
  switch (e.tag) {
    case "num": return e.value;
    case "bool": return e.value ? 1 : 0;
    case "unary":
      if (e.op === "-") { const v = literalOf(e.expr); return v === null ? null : -v; }
      if (e.op === "+") return literalOf(e.expr);
      return null;
    case "paren": return literalOf(e.expr);
    default: return null;
  }
}

/** Collect names ASSIGNED by a statement list (flow-insensitive, Python rule).
 *  Does not descend into nested function definitions. */
function collectAssigned(body: Stmt[], into: Set<string>): void {
  for (const s of body) {
    switch (s.tag) {
      case "assign":
        if (s.target.tag === "name") into.add(s.target.name);
        break;
      case "if":
        for (const b of s.branches) collectAssigned(b.body, into);
        if (s.orelse) collectAssigned(s.orelse, into);
        break;
      case "while":
        collectAssigned(s.body, into);
        break;
      case "for":
        into.add(s.var);
        collectAssigned(s.body, into);
        break;
      case "funcdef":
        break; // nested defs are rejected; do not leak their locals
      default:
        break;
    }
  }
}

export function checkGscript(program: GsProgram): CheckResult {
  const errors: GsError[] = [];
  const err = (line: number, code: string, message: string) => {
    if (errors.length < 80) errors.push({ line, code, message });
  };

  const globals: GlobalVar[] = [];
  const arrays: GlobalArray[] = [];
  const functions: FuncInfo[] = [];
  const globalNames = new Set<string>();
  const arrayNames = new Set<string>();
  const funcNames = new Map<string, FuncInfo>();

  const functionCount = program.body.filter((s) => s.tag === "funcdef").length;
  if (functionCount > GSCRIPT_LIMITS.maxFunctions) {
    err(1, GS_ERRORS.E24, `Too many functions (${functionCount} > ${GSCRIPT_LIMITS.maxFunctions}).`);
  }

  /* ---------- pass A: declare functions & arrays (order-independent) ------- */
  for (const s of program.body) {
    if (s.tag === "funcdef") {
      if (globalNames.has(s.name)) {
        err(s.line, GS_ERRORS.E12, `Name '${s.name}' is already defined.`);
      } else if (GS_BUILTIN_NAMES.has(s.name)) {
        err(s.line, GS_ERRORS.E22, `Cannot define '${s.name}' — it is a builtin.`);
      } else {
        const fn: FuncInfo = { name: s.name, params: s.params, locals: [] };
        funcNames.set(s.name, fn);
        functions.push(fn);
        globalNames.add(s.name);
      }
    } else if (s.tag === "arraydecl") {
      if (globalNames.has(s.name)) {
        err(s.line, GS_ERRORS.E12, `Name '${s.name}' is already defined.`);
      } else if (GS_BUILTIN_NAMES.has(s.name)) {
        err(s.line, GS_ERRORS.E22, `Cannot define '${s.name}' — it is a builtin.`);
      } else if (s.size <= 0 || s.size > GSCRIPT_LIMITS.maxArrayWords) {
        err(s.line, GS_ERRORS.E19, `Array size must be 1..${GSCRIPT_LIMITS.maxArrayWords} words, got ${s.size}.`);
      } else if (s.inits.length > s.size) {
        err(s.line, GS_ERRORS.E19, `Array '${s.name}' has ${s.inits.length} initializers but size ${s.size}.`);
      } else {
        arrayNames.add(s.name);
        arrays.push({ name: s.name, size: s.size, inits: s.inits });
        globalNames.add(s.name);
      }
    }
  }
  if (arrays.length > GSCRIPT_LIMITS.maxArrays) {
    err(1, GS_ERRORS.E24, `Too many arrays (${arrays.length} > ${GSCRIPT_LIMITS.maxArrays}).`);
  }

  /* ---------- pass A0: declare top-level globals in first-assignment order ------- */
  const topAssigned = new Set<string>();
  collectAssigned(program.body, topAssigned);
  for (const name of topAssigned) {
    if (globalNames.has(name) || GS_BUILTIN_NAMES.has(name)) continue;
    if (globals.length >= GSCRIPT_LIMITS.maxGlobals) {
      err(1, GS_ERRORS.E24, `Too many globals (${GSCRIPT_LIMITS.maxGlobals} max).`);
      break;
    }
    globalNames.add(name);
    globals.push({ name, init: 0 });
  }

  /* ---------- pass A2: pre-collect locals per function (Python rule) ------- */
  for (const s of program.body) {
    if (s.tag !== "funcdef") continue;
    const fn = funcNames.get(s.name);
    if (!fn) continue;
    const assigned = new Set<string>();
    collectAssigned(s.body, assigned);
    const paramSet = new Set(s.params);
    fn.locals = [...assigned].filter((n) => !paramSet.has(n));
    // locals may never shadow globals — GScript 1.0 has no 'global' keyword
    for (const n of fn.locals) {
      if (globalNames.has(n)) {
        err(s.line, GS_ERRORS.E20, `Global '${n}' would be shadowed by a local in '${s.name}' — GScript 1.0 has no 'global' keyword; rename one of them.`);
      }
    }
    if (fn.locals.length > GSCRIPT_LIMITS.maxLocals) {
      err(s.line, GS_ERRORS.E24, `Too many locals in '${s.name}' (${fn.locals.length} > ${GSCRIPT_LIMITS.maxLocals}).`);
    }
  }

  /* ---------- helpers ---------- */

  const initPatched = new Set<string>();

  const declareGlobal = (name: string, line: number, init: number): void => {
    if (GS_BUILTIN_NAMES.has(name)) {
      err(line, GS_ERRORS.E22, `Cannot assign to builtin '${name}'.`);
      return;
    }
    if (globalNames.has(name)) {
      // declared in pass A0 — patch the .word initializer on first assignment
      const slot = globals.find((x) => x.name === name);
      if (slot && !initPatched.has(name)) {
        initPatched.add(name);
        slot.init = init;
      }
      return;
    }
    if (globals.length >= GSCRIPT_LIMITS.maxGlobals) {
      err(line, GS_ERRORS.E24, `Too many globals (${GSCRIPT_LIMITS.maxGlobals} max).`);
      return;
    }
    globalNames.add(name);
    globals.push({ name, init });
  };

  type NameKind = "local" | "global" | "func" | "builtin" | "array" | "unknown";
  const resolveName = (name: string, scope: Scope): NameKind => {
    if (scope.kind === "function" && scope.fn) {
      if (scope.fn.params.includes(name) || scope.fn.locals.includes(name)) return "local";
    }
    if (arrayNames.has(name)) return "array";
    if (funcNames.has(name)) return "func";
    if (globalNames.has(name)) return "global";
    if (GS_BUILTIN_NAMES.has(name)) return "builtin";
    return "unknown";
  };

  function checkExpr(e: Expr, scope: Scope, stringOk: boolean): void {
    switch (e.tag) {
      case "num":
      case "bool":
        return;
      case "str":
        if (!stringOk) {
          err(e.line, GS_ERRORS.E27, "Strings live only inside print() and put() — GScript 1.0 has no string values.");
        }
        return;
      case "paren":
        return checkExpr(e.expr, scope, stringOk);
      case "name": {
        const r = resolveName(e.name, scope);
        if (r === "unknown") {
          err(e.line, GS_ERRORS.E11, `Name '${e.name}' is not defined.`);
        } else if (r === "func") {
          err(e.line, GS_ERRORS.E13, `'${e.name}' is a function — call it: ${e.name}(...)`);
        } else if (r === "array") {
          err(e.line, GS_ERRORS.E21, `Array '${e.name}' must be indexed: ${e.name}[i]`);
        }
        return;
      }
      case "unary":
        return checkExpr(e.expr, scope, stringOk);
      case "not":
        return checkExpr(e.expr, scope, stringOk);
      case "binary":
      case "and":
      case "or":
        checkExpr(e.left, scope, stringOk);
        checkExpr(e.right, scope, stringOk);
        return;
      case "power":
        checkExpr(e.base, scope, stringOk);
        checkExpr(e.exp, scope, stringOk);
        return;
      case "index": {
        if (!arrayNames.has(e.name)) {
          const r = resolveName(e.name, scope);
          if (r === "unknown") err(e.line, GS_ERRORS.E11, `Name '${e.name}' is not defined.`);
          else err(e.line, GS_ERRORS.E21, `'${e.name}' is not an array — only arrays can be indexed.`);
        }
        checkExpr(e.index, scope, false);
        return;
      }
      case "call": {
        if (e.name === "print" || e.name === "put") {
          const def = GS_BUILTINS.find((b) => b.name === e.name)!;
          if (e.args.length < def.arityMin || e.args.length > def.arityMax) {
            err(e.line, GS_ERRORS.E15, `${e.name}() takes ${def.arityMin === def.arityMax ? def.arityMin : `${def.arityMin}..${def.arityMax}`} argument(s), got ${e.args.length}.`);
          }
          for (const a of e.args) {
            if (a.tag === "str") continue; // direct string arg: allowed
            checkExpr(a, scope, false);
          }
          return;
        }
        const r = resolveName(e.name, scope);
        if (r === "unknown") {
          err(e.line, GS_ERRORS.E11, `Name '${e.name}' is not defined.`);
          return;
        }
        if (r !== "builtin" && r !== "func") {
          err(e.line, GS_ERRORS.E13, `'${e.name}' is not a function — it cannot be called.`);
          return;
        }
        if (r === "func") {
          const fn = funcNames.get(e.name)!;
          if (e.args.length !== fn.params.length) {
            err(e.line, GS_ERRORS.E14, `${e.name}() expects ${fn.params.length} argument(s), got ${e.args.length}.`);
          }
          if (e.args.length > GSCRIPT_LIMITS.maxArgs) {
            err(e.line, GS_ERRORS.E28, `Too many arguments (max ${GSCRIPT_LIMITS.maxArgs}).`);
          }
        } else {
          const def = GS_BUILTINS.find((b) => b.name === e.name);
          if (def) {
            if (e.args.length < def.arityMin || e.args.length > def.arityMax) {
              err(e.line, GS_ERRORS.E15, `${e.name}() takes ${def.arityMin === def.arityMax ? def.arityMin : `${def.arityMin}..${def.arityMax}`} argument(s), got ${e.args.length}.`);
            }
            if (def.literalArgs) {
              for (const pos of def.literalArgs) {
                const a = e.args[pos];
                if (a === undefined) continue;
                const v = literalOf(a);
                if (v === null) {
                  const litCode = def.name === "halt" ? GS_ERRORS.E26 : GS_ERRORS.E25;
                  err(a.line, litCode, `${e.name}() argument #${pos + 1} must be a literal — the ISA addresses pins and halt codes as immediates.`);
                } else if ((def.name === "pin_read" || def.name === "pin_write") && (v < 0 || v > 31)) {
                  err(a.line, GS_ERRORS.E25, `Pin index must be 0..31, got ${v}.`);
                } else if (def.name === "halt" && (v < 0 || v > 255)) {
                  err(a.line, GS_ERRORS.E26, `Halt code must be 0..255, got ${v}.`);
                } else if (def.name === "sleep" && (v < 0 || v > 65535)) {
                  err(a.line, GS_ERRORS.E25, `sleep() literal must be 0..65535, got ${v}.`);
                }
              }
            }
          }
        }
        for (const a of e.args) checkExpr(a, scope, false);
        return;
      }
    }
  }

  function checkStmt(s: Stmt, scope: Scope, loopDepth: number): void {
    switch (s.tag) {
      case "assign": {
        const t = s.target;
        if (t.tag === "name") {
          const r = resolveName(t.name, scope);
          if (r === "func") {
            err(s.line, GS_ERRORS.E22, `Cannot assign to function '${t.name}'.`);
          } else if (r === "builtin") {
            err(s.line, GS_ERRORS.E22, `Cannot assign to builtin '${t.name}'.`);
          } else if (r === "array") {
            err(s.line, GS_ERRORS.E22, `Cannot assign to array '${t.name}' as a whole — index it: ${t.name}[i] = v`);
          } else if (r === "global" && scope.kind === "function") {
            err(s.line, GS_ERRORS.E20, `Global '${t.name}' would be shadowed by a local here — GScript 1.0 has no 'global' keyword; rename one of them.`);
          } else if (r === "unknown") {
            if (scope.kind === "function") {
              // pre-collected in pass A2 — if we get here it is new (e.g. an
              // error path); add defensively
              if (!scope.fn!.locals.includes(t.name)) scope.fn!.locals.push(t.name);
            } else {
              declareGlobal(t.name, s.line, literalOf(s.value) ?? 0);
            }
          }
        } else if (t.tag === "index") {
          if (!arrayNames.has(t.name)) {
            const r = resolveName(t.name, scope);
            if (r === "unknown") err(s.line, GS_ERRORS.E11, `Name '${t.name}' is not defined.`);
            else err(s.line, GS_ERRORS.E21, `'${t.name}' is not an array.`);
          }
          checkExpr(t.index, scope, false);
        } else {
          err(s.line, GS_ERRORS.E09, "Assignment target must be a variable or an array element.");
        }
        checkExpr(s.value, scope, false);
        return;
      }
      case "if": {
        for (const b of s.branches) {
          checkExpr(b.cond, scope, false);
          for (const st of b.body) checkStmt(st, scope, loopDepth);
        }
        if (s.orelse) for (const st of s.orelse) checkStmt(st, scope, loopDepth);
        return;
      }
      case "while": {
        checkExpr(s.cond, scope, false);
        for (const st of s.body) checkStmt(st, scope, loopDepth + 1);
        return;
      }
      case "for": {
        const r = resolveName(s.var, scope);
        if (r === "func" || r === "builtin" || r === "array") {
          err(s.line, GS_ERRORS.E22, `Loop variable '${s.var}' shadows a ${r === "func" ? "function" : r === "array" ? "an array" : "builtin"} — rename it.`);
        } else if (r === "global" && scope.kind === "function") {
          err(s.line, GS_ERRORS.E20, `Global '${s.var}' would be shadowed by the loop variable here — rename it.`);
        } else if (r === "unknown") {
          if (scope.kind === "function") {
            if (!scope.fn!.locals.includes(s.var)) scope.fn!.locals.push(s.var);
          } else {
            declareGlobal(s.var, s.line, 0);
          }
        }
        checkExpr(s.start, scope, false);
        checkExpr(s.stop, scope, false);
        if (s.step) {
          checkExpr(s.step, scope, false);
          if (literalOf(s.step) === 0) {
            err(s.line, GS_ERRORS.E10, "range() step of 0 is an empty range — GScript rejects literal 0 steps.");
          }
        }
        for (const st of s.body) checkStmt(st, scope, loopDepth + 1);
        return;
      }
      case "return": {
        if (scope.kind !== "function") {
          err(s.line, GS_ERRORS.E16, "'return' is only valid inside a function.");
        }
        if (s.value) checkExpr(s.value, scope, false);
        return;
      }
      case "break":
      case "continue": {
        if (loopDepth === 0) {
          err(s.line, GS_ERRORS.E17, `'${s.tag}' is only valid inside a loop.`);
        }
        return;
      }
      case "pass":
        return;
      case "exprstmt":
        checkExpr(s.expr, scope, false);
        return;
      case "funcdef": {
        if (scope.kind !== "top") {
          err(s.line, GS_ERRORS.E18, "Function definitions are only allowed at the top level in GScript 1.0.");
        }
        if (s.params.length > GSCRIPT_LIMITS.maxParams) {
          err(s.line, GS_ERRORS.E23, `Too many parameters (${s.params.length} > ${GSCRIPT_LIMITS.maxParams}).`);
        }
        const fn = funcNames.get(s.name) ?? { name: s.name, params: s.params, locals: [] };
        const fnScope: Scope = { kind: "function", fn };
        for (const st of s.body) checkStmt(st, fnScope, 0);
        return;
      }
      case "arraydecl": {
        if (scope.kind !== "top") {
          err(s.line, GS_ERRORS.E18, "Array declarations are only allowed at the top level — silicon memory is static.");
        }
        return;
      }
    }
  }

  /* ---------- pass B: full walk (globals declared in first-assignment order) ---------- */
  const top: Scope = { kind: "top" };
  for (const s of program.body) {
    checkStmt(s, top, 0);
  }

  return { ok: errors.length === 0, errors, globals, arrays, functions };
}
