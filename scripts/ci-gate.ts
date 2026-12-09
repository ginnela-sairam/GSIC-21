#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 · ci-gate.ts — THE GSpec gate runner for CI
 * ============================================================================
 *  The requirements are the law — in your build pipeline.
 *
 *  Usage (any CI, any machine with bun):
 *
 *      bun scripts/ci-gate.ts --contract contract1.gspec [--contract contract2.gspec ...]
 *                              [--program-dir DIR]
 *                              [--program evidence.gasm | --program-id add2]
 *                              [--chip pragati]
 *
 *  Resolution order for evidence:
 *    1. --program FILE       — a GASM file on disk
 *    2. --program-id ID      — a shipped sample program (add2, aisc, echo, …)
 *    3. the contract's own `program "name"` — searched in --program-dir (if given),
 *       next to the contract file, in cwd, and finally as a shipped sample id.
 *
 *  Exit codes: 0 = every requirement PASSES · 1 = a requirement FAILED ·
 *  2 = the gate could not run (bad contract / missing evidence).
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseGspec, runGate, renderGateReport, type GsEvidence } from "../src/lib/gsic/gspec";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { programSourceById } from "../src/lib/gsic/gspec-samples";

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function allArgs(name: string): string[] {
  const out: string[] = [];
  const flag = `--${name}`;
  for (let i = 0; i < process.argv.length; i++) {
    if (process.argv[i] === flag && process.argv[i + 1]) {
      out.push(process.argv[i + 1]);
      i++;
    }
  }
  return out;
}

const contractPaths = allArgs("contract");
if (contractPaths.length === 0) {
  console.error(
    "usage: bun scripts/ci-gate.ts --contract CONTRACT.gspec [--contract ANOTHER.gspec ...] [--program-dir DIR] [--program FILE | --program-id ID] [--chip ID]",
  );
  process.exit(2);
}

const programDir = arg("program-dir");
const programFile = arg("program");
const programId = arg("program-id");
const explicitChipId = arg("chip");

let anyFailed = false;

for (const contractPath of contractPaths) {
  /* 1 · the contract */
  let contractSrc: string;
  try {
    contractSrc = readFileSync(contractPath, "utf-8");
  } catch (e) {
    console.error(`ci-gate: cannot read contract '${contractPath}': ${String(e)}`);
    process.exit(2);
  }
  const parsed = parseGspec(contractSrc);
  if (!parsed.ok || !parsed.contract) {
    console.error(`ci-gate: the contract '${contractPath}' is not law (parse failed):`);
    for (const err of parsed.errors) console.error(`  ${err.code} (line ${err.line}): ${err.message}`);
    process.exit(2);
  }
  const contract = parsed.contract;

  /* 2 · the evidence program */
  let asmSource: string | undefined;
  if (programFile) {
    const candidates = programDir ? [programFile, join(programDir, programFile)] : [programFile];
    const found = candidates.find((c) => existsSync(c));
    if (!found) {
      console.error(`ci-gate: --program '${programFile}' not found`);
      process.exit(2);
    }
    asmSource = readFileSync(found, "utf-8");
  } else if (programId) {
    asmSource = programSourceById(programId) ?? undefined;
    if (!asmSource) {
      console.error(`ci-gate: --program-id '${programId}' is not a shipped sample`);
      process.exit(2);
    }
  } else {
    const contractDir = dirname(contractPath);
    const searchCandidates: string[] = [];
    if (programDir) {
      searchCandidates.push(join(programDir, contract.program), join(programDir, `${contract.program}.gasm`));
    }
    searchCandidates.push(
      contract.program,
      `${contract.program}.gasm`,
      join(contractDir, contract.program),
      join(contractDir, `${contract.program}.gasm`),
    );
    for (const cand of searchCandidates) {
      if (existsSync(cand)) {
        asmSource = readFileSync(cand, "utf-8");
        break;
      }
    }
    if (!asmSource) {
      asmSource = programSourceById(contract.program) ?? undefined;
    }
  }
  if (!asmSource) {
    console.error(
      `ci-gate: cannot resolve evidence program '${contract.program}' — pass --program FILE, --program-dir DIR, or --program-id ID`,
    );
    process.exit(2);
  }

  /* 3 · the evidence chip */
  const chipId = explicitChipId ?? contract.chip ?? "pragati";
  let chip;
  try {
    chip = getBuiltinChip(chipId);
  } catch {
    console.error(`ci-gate: unknown chip '${chipId}' (built-ins: pragati, pragati-gsl, aryabhata, gagan, manas)`);
    process.exit(2);
  }

  /* 4 · the gate */
  const evidence: GsEvidence = { chip, asmSource };
  const result = runGate(contract, evidence);
  console.log(renderGateReport(contract, result));

  if (!result.runnable) process.exit(2);
  if (!result.allPass) anyFailed = true;
}

process.exit(anyFailed ? 1 : 0);
