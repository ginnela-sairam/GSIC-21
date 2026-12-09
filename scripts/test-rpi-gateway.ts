/**
 * Cross-implementation check: the Raspberry Pi Python gateway must speak the
 * SAME GBP-1 bytes as the TypeScript codec. We spawn the real Python process,
 * feed it frames encoded by encodeFrame, and decode its replies with
 * decodeFrame. If this passes, the firmware and the browser agree byte-for-byte.
 *
 * Run: bun scripts/test-rpi-gateway.ts   (requires python3 on PATH)
 */
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { encodeFrame, decodeFrame, fnv1a16, GBP_VERSION, type GbpFrame } from "../src/lib/gsic/bridge";

const REPO_ROOT = resolve(import.meta.dir, "..");

const py = spawn("python3", ["firmware/raspberry-pi/gsic_gateway.py"], {
  cwd: REPO_ROOT,
  stdio: ["pipe", "pipe", "inherit"],
});

const replies: string[] = [];
py.stdout.on("data", (d: Buffer) => replies.push(...d.toString().split("\n").filter((l: string) => l.trim())));

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

await sleep(400); // let python boot

// 1. HELLO → READY
py.stdin.write(encodeFrame({ t: "HELLO", v: GBP_VERSION }, 1));
await sleep(400);

// 2. CFG BTN as din (BCM 17), RELAY as dout (BCM 23)
py.stdin.write(encodeFrame({ t: "CFG", v: GBP_VERSION, p: 17, type: "din" }, 2));
await sleep(200);
py.stdin.write(encodeFrame({ t: "CFG", v: GBP_VERSION, p: 23, type: "dout" }, 3));
await sleep(200);

// 3. START sampling, then a WRITE, then a PING
py.stdin.write(encodeFrame({ t: "START", v: GBP_VERSION, ms: 200 }, 4));
await sleep(200);
py.stdin.write(encodeFrame({ t: "WRITE", v: GBP_VERSION, p: 23, d: 1 }, 5));
await sleep(200);
py.stdin.write(encodeFrame({ t: "PING", v: GBP_VERSION }, 6));
await sleep(400);

// 4. A tampered line must be rejected with GBP-E07
py.stdin.write('{"c":"dead","i":9,"t":"PING","v":1}\n');
await sleep(300);

// 5. And a version-mismatched frame with a VALID checksum → GBP-E08
const bad = '{"t":"PING","v":2}';
py.stdin.write(`{"c":"${fnv1a16(bad)}","i":10,"t":"PING","v":2}\n`);
await sleep(300);

py.stdin.end();
await sleep(200);
py.kill();

let pass = 0, fail = 0;
const check = (name: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ✓ ${name}`); }
  else { fail++; console.error(`  ✗ ${name} ${detail}`); }
};

const frames = replies
  .map((line) => decodeFrame(line))
  .filter((r) => r.ok)
  .map((r) => (r as { frame: GbpFrame }).frame);
const errors = frames.filter((f) => f.t === "ERR") as (GbpFrame & { code: string; msg: string })[];

console.log("── Raspberry Pi gateway ⇄ TypeScript codec ─────────────────────");
check(`the Python gateway replied with ${frames.length} decodable frames`, frames.length >= 7, `got ${frames.length}`);
check("HELLO answered with a READY descriptor",
  frames.some((f) => f.t === "READY" && (f as { model?: string }).model === "RPI-GW"));
check("CFG acknowledged",
  frames.filter((f) => f.t === "ACK").length === 4);
check("WRITE acknowledged (BCM 23 relay driven)",
  frames.some((f) => f.t === "ACK" && String((f as { what?: string }).what).includes("WRITE 23=1")));
check("PING answered with PONG",
  frames.some((f) => f.t === "PONG"));
check("tampered checksum rejected → GBP-E07",
  errors.some((e) => e.code === "GBP-E07"));
check("version mismatch (valid checksum) rejected → GBP-E08",
  errors.some((e) => e.code === "GBP-E08"));
check("every reply line carried a valid FNV-1a-16 checksum (decode never failed on replies)",
  !replies.some((line) => { const r = decodeFrame(line); return !r.ok; }));

console.log("───────────────────────────────────────────────────────────────");
console.log(`RPI GATEWAY WIRE CHECK: ${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
console.log("PYTHON AND TYPESCRIPT SPEAK THE SAME BYTES. ✅");
