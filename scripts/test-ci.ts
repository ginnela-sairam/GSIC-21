/**
 * ============================================================================
 *  GSIC-21 · Iteration 19 "INDUSTRY" — CI Integration Battery
 * ============================================================================
 *  GSpec contracts in continuous integration, proven:
 *    W. the workflow — this repo's GitHub Actions pipeline is sound
 *    A. the action — the reusable gsic-verify composite action
 *    G. the gate — every shipped sample passes, the violation fails
 *    X. cross-implementation agreement — Python vs C SDK on the same law
 *    E. exit semantics — 0 / 1 / 2 are honored end to end
 *    S. the sample contracts — the files on disk match the shipped sources
 *    T. templates — GitLab and Azure templates reference real suites
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { execFileSync } from "node:child_process";
import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseGspec, canonicalGspec } from "../src/lib/gsic/gspec";
import { GSPEC_SAMPLES } from "../src/lib/gsic/gspec-samples";

const ROOT = resolve(import.meta.dir, "..");

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}
function gate(args: string[]): { code: number; out: string } {
  try {
    const out = execFileSync("bun", ["scripts/ci-gate.ts", ...args], { cwd: ROOT, encoding: "utf-8", maxBuffer: 1 << 26 });
    return { code: 0, out };
  } catch (e) {
    const err = e as { status?: number; stdout?: string };
    return { code: err.status ?? -1, out: err.stdout ?? "" };
  }
}

console.log("GSIC-21 · ITERATION 19 CI BATTERY\n");

/* ================== W. the workflow (6) ================== */
console.log("W · the workflow — this repo's own CI");
{
  const wf = readFileSync(`${ROOT}/.github/workflows/gsic.yml`, "utf-8");
  check("the workflow exists at .github/workflows/gsic.yml", wf.includes("name: gsic21"));
  check("it runs on push and pull_request", wf.includes("on:") && wf.includes("push:") && wf.includes("pull_request:"));
  const suites = ["test-gspec", "test-sdk-python", "test-sdk-c", "test-sdk-rust", "test-ci"];
  check("it runs every new Iteration-19 suite", suites.every((s) => wf.includes(s)));
  check("it gates the shipped sample contracts", wf.includes("ci/samples/add2-acceptance.gspec") && wf.includes("ci/samples/sensor-hub.gspec"));
  check("it asserts the violation contract fails", wf.includes("violation.gspec") && wf.includes("must fail the gate"));
  check("it installs the toolchain honestly (python3, gcc, make)", wf.includes("python3") && wf.includes("gcc"));
}

/* ================== A. the action (5) ================== */
console.log("A · the action — the reusable gsic-verify");
{
  const act = readFileSync(`${ROOT}/ci/action.yml`, "utf-8");
  check("the composite action is named gsic-verify", act.includes('name: "gsic-verify"'));
  check("it declares the contracts input (required)", act.includes("contracts:") && act.includes("required: true"));
  check("it runs the same ci-gate.ts runner", act.includes("ci-gate.ts"));
  check("it annotates failures with ::error::", act.includes("::error::"));
  check("the input defaults are honest (chip pragati, bun latest)", act.includes('default: "pragati"') && act.includes("default: \"latest\""));
}

/* ================== G. the gate (10) ================== */
console.log("G · the gate — samples pass, violations fail");
{
  const passing = ["add2-acceptance", "sensor-hub", "echo-service", "math-kit", "clock-discipline"];
  for (const s of passing) {
    const r = gate(["--contract", `ci/samples/${s}.gspec`]);
    check(`${s}.gspec passes the gate (exit 0)`, r.code === 0 && r.out.includes("RESULT: PASS"));
  }
  const v = gate(["--contract", "ci/samples/violation.gspec"]);
  check("violation.gspec fails the gate (exit 1)", v.code === 1 && v.out.includes("RESULT: FAIL"));
  check("the violation report shows every measured miss", v.out.includes("✗ require TOO_SLOW") && v.out.includes("✗ require WRONG_ANSWER") && v.out.includes("✗ require TOO_THIRSTY"));
}

/* ================== X. cross-implementation agreement (3) ================== */
console.log("X · cross-implementation agreement — one law, every SDK");
{
  const fixtures: [string, string | null][] = [["add2", null], ["aisc", null], ["cycles", null]];
  for (const [f, feed] of fixtures) {
    const args = ["run", `${ROOT}/scripts/twin-fixtures/${f}.gasm`, "--json"];
    if (feed) args.push("--feed", feed);
    const py = JSON.parse(execFileSync("python3", ["-m", "gsic21", ...args], {
      cwd: `${ROOT}/sdks/python`, env: { ...process.env, PYTHONPATH: "." }, encoding: "utf-8",
    }));
    const c = JSON.parse(execFileSync("./gsic21", args, { cwd: `${ROOT}/sdks/c`, encoding: "utf-8", maxBuffer: 1 << 26 }));
    const strip = (j: Record<string, unknown>) => JSON.stringify({ ...j, tool: undefined });
    check(`${f}: Python and C emit byte-identical twin JSON (tool aside)`,
      strip(py).replace('"tool":undefined', "") === strip(c).replace('"tool":undefined', ""));
  }
}

/* ================== E. exit semantics (5) ================== */
console.log("E · exit semantics — 0 / 1 / 2 end to end");
{
  const dir = mkdtempSync(join(tmpdir(), "gsic-ci-"));
  try {
    writeFileSync(join(dir, "ok.gspec"), 'gspec OK-1/1.0\nprogram "add2"\nrequire RR "r"\n    exit == 0\nend\n');
    writeFileSync(join(dir, "no.gspec"), 'gspec NO-1/1.0\nprogram "add2"\nrequire RR "r"\n    cycles <= 1\nend\n');
    writeFileSync(join(dir, "un.gspec"), 'gspec UN-1/1.0\nprogram "ghost"\nrequire RR "r"\n    exit == 0\nend\n');
    writeFileSync(join(dir, "bad.gspec"), 'not a contract at all\n');

    check("exit 0 — every requirement passes", gate(["--contract", join(dir, "ok.gspec")]).code === 0);
    check("exit 1 — a requirement fails", gate(["--contract", join(dir, "no.gspec")]).code === 1);
    check("exit 2 — evidence cannot resolve", gate(["--contract", join(dir, "un.gspec")]).code === 2);
    check("exit 2 — the contract does not parse", gate(["--contract", join(dir, "bad.gspec")]).code === 2);
    check("--program-id override resolves evidence", gate(["--contract", join(dir, "un.gspec"), "--program-id", "add2"]).code === 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/* ================== S. sample contract files (5) ================== */
console.log("S · the sample files on disk match the shipped sources");
{
  for (const s of GSPEC_SAMPLES) {
    const onDisk = readFileSync(`${ROOT}/ci/samples/${s.id}.gspec`, "utf-8");
    const parsed = parseGspec(onDisk);
    check(`${s.id}.gspec on disk is the shipped contract (same canonical form)`,
      parsed.ok && parsed.contract !== undefined && canonicalGspec(parsed.contract) === canonicalGspec(parseGspec(s.contract).contract!));
  }
  const viol = parseGspec(readFileSync(`${ROOT}/ci/samples/violation.gspec`, "utf-8"));
  check("violation.gspec parses clean (it is law — just impossible law)", viol.ok && viol.contract?.requires.length === 3);
}

/* ================== T. templates (4) ================== */
console.log("T · the GitLab and Azure templates");
{
  const gl = readFileSync(`${ROOT}/ci/gitlab-template.yml`, "utf-8");
  check("the GitLab template gates the samples", gl.includes("ci/samples/add2-acceptance.gspec") && gl.includes("violation.gspec"));
  check("the GitLab template runs the Iteration-19 suites", gl.includes("test-gspec") && gl.includes("test-sdk-c"));
  const az = readFileSync(`${ROOT}/ci/azure-template.yml`, "utf-8");
  check("the Azure template gates the samples", az.includes("ci/samples/add2-acceptance.gspec"));
  check("the Azure template fails on the violation contract", az.includes("violation.gspec") && az.includes("must fail the gate"));
}

/* ================== summary ================== */
console.log("");
if (failures > 0) {
  console.error(`CI battery: ${passed} passed, ${failures} FAILED`);
  process.exit(1);
} else {
  console.log(`CI battery: ${passed} passed, 0 failed`);
  console.log("The requirements are the law — and the law runs in CI.");
}
