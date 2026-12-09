/**
 * ============================================================================
 *  GSIC-21 · GSL Compiler — source text becomes runnable silicon
 * ============================================================================
 *  GSL (GSIC Specification Language) — Language #2 of the 11-language GSIC
 *  family, delivered by Iteration 2 "LANGUAGE".
 *
 *  Pipeline:  source → lexer → parser → semantic checker → ChipDefinition
 *  A chip that compiles here can be instantiated in the Machine immediately:
 *  same source, same chip, same behavior — every time, forever.
 *
 *    chip ARYABHATA-G1 {
 *        core AISC1
 *        pins { in sensors[8]  out leds[8] }
 *        mem  { ram 8192 words }
 *        regs { acc : u32 = 0 }
 *        xins {
 *            MULH rd, rs, rt cycles 4 energy 4 { rd = …; }
 *        }
 *    }
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import type { CheckedChip, GslError, GslWarning } from "./gsl-ast";
import { lexGsl } from "./gsl-lexer";
import { parseGsl } from "./gsl-parser";
import { checkGsl } from "./gsl-check";
import { GslExec } from "./gsl-runtime";
import type { ChipDefinition, ExtensionDef } from "./isa-spec";

export interface GslResult {
  ok: boolean;
  /** The compiled chip, present iff ok. */
  chip?: ChipDefinition;
  /** The semantically checked chip (with vectors), present iff ok. Iteration 3. */
  checked?: CheckedChip;
  errors: GslError[];
  warnings: GslWarning[];
  /** Line count of the source (diagnostics convenience). */
  lineCount: number;
}

/** Compile GSL source into a runnable chip definition. */
export function compileGsl(source: string): GslResult {
  const lex = lexGsl(source);
  if (lex.errors.length > 0) {
    return { ok: false, errors: lex.errors, warnings: [], lineCount: source.split("\n").length };
  }

  const parse = parseGsl(lex.tokens);
  if (parse.errors.length > 0 || !parse.ast) {
    return { ok: false, errors: parse.errors, warnings: [], lineCount: source.split("\n").length };
  }

  const check = checkGsl(parse.ast);
  if (!check.chip || check.errors.length > 0) {
    return { ok: false, errors: check.errors, warnings: check.warnings, lineCount: source.split("\n").length };
  }

  const chip = materialize(check.chip, source);
  return { ok: true, chip, checked: check.chip, errors: [], warnings: check.warnings, lineCount: source.split("\n").length };
}

/** Turn a checked chip into a live ChipDefinition with executable extensions. */
function materialize(c: CheckedChip, source: string): ChipDefinition {
  const extensions = new Map<number, ExtensionDef>();
  const extNames = new Map<string, number>();

  for (const x of c.xins) {
    const def: ExtensionDef = {
      xcode: x.slot,
      name: x.name,
      signature: buildSignature(x.slot, x.name, x.operands),
      cycles: x.cycles,
      nanoJoules: x.energy,
      summary: x.doc ?? `GSL extension ${x.name} (${x.cycles} cycles, ${x.energy} nJ).`,
      execute: (ctx) => {
        new GslExec(ctx).run(x.body);
      },
    };
    extensions.set(x.slot, def);
    extNames.set(x.name, x.slot);
  }

  return {
    name: c.name,
    version: c.version,
    vendor: c.vendor,
    desc: c.desc,
    origin: "gsl",
    pinsInCount: c.pinsInCount,
    pinsOutCount: c.pinsOutCount,
    banksIn: c.banksIn,
    banksOut: c.banksOut,
    memWords: c.memWords,
    regs: c.regs,
    extensions,
    extNames,
    gslSource: source,
  };
}

function buildSignature(slot: number, name: string, operands: string[]): string {
  const roles = operands.join(", ");
  return `XINS ${slot}, ${padRoles(operands)}  ·  ${name} ${roles}`;
}

function padRoles(operands: string[]): string {
  // assembly operand order is always rd, rs, rt — mark unused roles with '—'
  const order = ["rd", "rs", "rt"];
  return order.filter((r) => operands.includes(r)).join(", ") || "—";
}
