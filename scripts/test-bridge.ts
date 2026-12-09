/**
 * ============================================================================
 *  GSIC-21 · Iteration 6 "BRIDGE" Verification Suite
 * ============================================================================
 *  The physical bridge, proven:
 *    A. GBP-1 codec — round-trips, checksums, tamper, versioning
 *    B. The Silicon Firewall — pin-map validation, budgets, types
 *    C. Calibration — analog mapping, level spread, invert, dedup
 *    D. VirtualGateway — handshake, discipline, watchdog, determinism
 *    E. BridgeSession (LOCAL) — the world in, the world out, journaled
 *    F. The Physical Twin Proof + GBJ-1 — reality, notarized
 *    G. The CLOUD path — the same physical stream through a GSP session
 *    H. Web bridge — framer, feature detection, friendly failures
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { PROGRAMS } from "../src/lib/gsic/programs";
import {
  GBP_VERSION,
  encodeFrame,
  decodeFrame,
  fnv1a16,
  HOST_FRAME_TYPES,
  GATEWAY_FRAME_TYPES,
  DEFAULT_SAFETY,
  validatePinMap,
  calibrateRaw,
  sampleToVirtualBits,
  outputsForWord,
  VirtualGateway,
  VGW_PINS,
  BRIDGE_RECIPE,
  BridgeSession,
  makeLocalTarget,
  makeLocalBridge,
  makeGspTarget,
  exportGbj,
  bridgeTwinProof,
  bridgeAttestation,
  applyJournalToMachine,
  type GbpFrame,
  type MappedPin,
  type GatewayDescriptor,
  type SafetyPolicy,
} from "../src/lib/gsic/bridge";
import { getSessionManager, resetManagerForTests, replayAttestation } from "../src/lib/gsic/gsp-server";
import { WORLD_HASH_SEED, foldWorldHash, type JournalEvent } from "../src/lib/gsic/gsp";
import { canonicalJson } from "../src/lib/gsic/fabric";
import {
  webBridgeSupport,
  LineFramer,
  SerialGateway,
  UsbGateway,
  WireBridgeGateway,
  type GatewayConnection,
} from "../src/lib/gsic/webbridge";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

/** Build a PRAGATI machine loaded with the given program (the Foundry's own recipe). */
function makeMachine(gasm: string): Machine {
  const asm = assemble(gasm);
  if (!asm.ok) throw new Error(`test program failed to assemble: ${asm.errors[0]?.message}`);
  const m = new Machine();
  m.load(asm.image, asm.entryAddr);
  return m;
}

const BRIDGE_PROGRAM = PROGRAMS.find((p) => p.id === "bridge")!.code;
const SENSOR_PROGRAM = PROGRAMS.find((p) => p.id === "sensor")!.code;

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 6 “BRIDGE” VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · GBP-1 codec
 * ========================================================================= */
console.log("── A · GBP-1 codec ─────────────────────────────────────────────");

check("fnv1a16 is deterministic", fnv1a16('{"t":"PING","v":1}') === fnv1a16('{"t":"PING","v":1}'));
check("fnv1a16 separates payloads", fnv1a16('{"t":"PING","v":1}') !== fnv1a16('{"t":"PONG","v":1}'));

const sampleFrames: GbpFrame[] = [
  { t: "HELLO", v: GBP_VERSION },
  { t: "CFG", v: GBP_VERSION, p: 34, type: "ain" },
  { t: "WRITE", v: GBP_VERSION, p: 19, d: 1 },
  { t: "PWM", v: GBP_VERSION, p: 18, duty: 159 },
  { t: "START", v: GBP_VERSION, ms: 100 },
  { t: "STOP", v: GBP_VERSION },
  { t: "PING", v: GBP_VERSION },
  { t: "SAMPLE", v: GBP_VERSION, ms: 4200, pins: [{ p: 34, a: 512 }, { p: 25, d: 1 }] },
  { t: "ERR", v: GBP_VERSION, code: "GBP-E02", msg: "direction" },
  { t: "WDT", v: GBP_VERSION, ms: 9001 },
];
let roundTrips = 0;
for (let i = 0; i < sampleFrames.length; i++) {
  const line = encodeFrame(sampleFrames[i], i + 1);
  const r = decodeFrame(line);
  if (r.ok && r.seq === i + 1 && JSON.stringify(r.frame) === JSON.stringify(sampleFrames[i])) roundTrips++;
  else console.error(`    round-trip failed for ${sampleFrames[i].t}: ${line}`);
}
check("all 10 frame types round-trip with sequence intact", roundTrips === sampleFrames.length, `${roundTrips}/10`);

{
  const line = encodeFrame({ t: "WRITE", v: GBP_VERSION, p: 19, d: 1 }, 7);
  const tampered = line.replace('"p":19', '"p":18');
  const r = decodeFrame(tampered);
  check("tampered payload fails the checksum (GBP-E07)", !r.ok && r.code === "GBP-E07");
}
{
  const bad = canonicalJson({ t: "PING", v: 2 });
  const r = decodeFrame(`{"c":"${fnv1a16(bad)}","i":1,"t":"PING","v":2}`);
  check("version mismatch rejected (GBP-E08)", !r.ok && r.code === "GBP-E08");
}
{
  const r = decodeFrame('this is not json at all');
  check("non-JSON line rejected (GBP-E06)", !r.ok && r.code === "GBP-E06");
}
{
  const r = decodeFrame('{"v":1,"i":1,"c":"' + fnv1a16('{"t":1,"v":1}') + '"}');
  check("frame without type rejected (GBP-E06)", !r.ok && r.code === "GBP-E06");
}
{
  const wire = encodeFrame({ t: "PING", v: GBP_VERSION }, 3);
  check("wire lines are newline-terminated single lines", wire.endsWith("\n") && wire.split("\n").length === 2);
}
{
  const overlap = [...HOST_FRAME_TYPES].filter((t) => GATEWAY_FRAME_TYPES.has(t));
  check("frame vocabularies overlap only on the DESCR request/reply pair", overlap.every((t) => t === "DESCR"));
}

/* ========================================================================= *
 *  B · The Silicon Firewall — pin-map validation
 * ========================================================================= */
console.log("\n── B · The Silicon Firewall ────────────────────────────────────");

const vgwDescriptor: GatewayDescriptor = {
  model: "VGW-1", firmware: "gsic-vgw 1.0", gatewayId: "VGW-test", gbp: GBP_VERSION,
  pins: VGW_PINS.map((p) => ({ ...p })), seed: 21,
};

{
  const v = validatePinMap(vgwDescriptor, BRIDGE_RECIPE);
  check("the starter recipe validates cleanly on VGW-1", v.ok, v.diagnostics[0]?.message);
  check(
    "the starter recipe draws 72 mA (LED 20 + RELAY 35 + BUZZ 12 + SERVO signal 5)",
    v.totalCurrentMa === 72, `got ${v.totalCurrentMa}`
  );
}
{
  const v = validatePinMap(vgwDescriptor, []);
  check("empty map rejected (MAP-EMPTY)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-EMPTY"));
}
{
  const v = validatePinMap(vgwDescriptor, [{ virtual: 0, physical: 99, type: "din" }]);
  check("unknown GPIO rejected (MAP-GPIO)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-GPIO"));
}
{
  const v = validatePinMap(vgwDescriptor, [{ virtual: 0, physical: 34, type: "din" }]);
  check("type mismatch rejected (MAP-TYPE — GPIO 34 is ain)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-TYPE"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 0, physical: 25, type: "din" },
    { virtual: 1, physical: 25, type: "din" },
  ]);
  check("double-mapped GPIO rejected (MAP-DUP-PHY)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-DUP-PHY"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 0, physical: 25, type: "din" },
    { virtual: 0, physical: 26, type: "din" },
  ]);
  check("double-mapped virtual input rejected (MAP-DUP-VIRT)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-DUP-VIRT"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 0, physical: 34, type: "ain" }, // no mode
  ]);
  check("analog pin without mode rejected (MAP-MODE)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-MODE"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 0, physical: 34, type: "ain", mode: "digital", bits: 4 },
  ]);
  check("digital mode with bits > 1 rejected (MAP-BITS)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-BITS"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 0, physical: 34, type: "ain", mode: "digital", threshold: 2000 },
  ]);
  check("out-of-range threshold rejected (MAP-THRESH)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-THRESH"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 40, physical: 25, type: "din" },
  ]);
  check("virtual pin above 31 rejected (MAP-VIRT)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-VIRT"));
}
{
  const v = validatePinMap(vgwDescriptor, [
    { virtual: 28, physical: 34, type: "ain", mode: "level", bits: 6 }, // 28..33 > 31
  ]);
  check("level range overrunning pin 31 rejected (MAP-VIRT-RANGE)", !v.ok && v.diagnostics.some((d) => d.code === "MAP-VIRT-RANGE"));
}
{
  // Custom device with a greedy load to blow the total budget.
  const greedy: GatewayDescriptor = {
    ...vgwDescriptor,
    pins: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => ({ gpio: i, name: `H${i}`, type: "dout" as const, currentMa: 40 })),
  };
  const map: MappedPin[] = greedy.pins.map((p, i) => ({ virtual: i, physical: p.gpio, type: "dout" }));
  const v = validatePinMap(greedy, map, { ...DEFAULT_SAFETY, totalCurrentBudgetMa: 200 });
  check("total current budget enforced (SAFE-TOTAL-MA — 8×40 mA > 200 mA)", !v.ok && v.diagnostics.some((d) => d.code === "SAFE-TOTAL-MA") && v.totalCurrentMa === 320);
}
{
  const hot: GatewayDescriptor = {
    ...vgwDescriptor,
    pins: [{ gpio: 1, name: "MONSTER", type: "dout", currentMa: 90 }],
  };
  const v = validatePinMap(hot, [{ virtual: 0, physical: 1, type: "dout" }]);
  check("per-pin current limit enforced (SAFE-PIN-MA — 90 mA > 40 mA)", !v.ok && v.diagnostics.some((d) => d.code === "SAFE-PIN-MA"));
}

/* ========================================================================= *
 *  C · Calibration — the analog mathematics of mapping
 * ========================================================================= */
console.log("\n── C · Calibration ─────────────────────────────────────────────");

check("calibrateRaw applies gain and offset", calibrateRaw(100, { virtual: 0, physical: 34, type: "ain", gain: 2, offset: 10 }) === 210);
check("calibrateRaw clamps to 0..1023", calibrateRaw(900, { virtual: 0, physical: 34, type: "ain", gain: 2 }) === 1023 && calibrateRaw(10, { virtual: 0, physical: 34, type: "ain", offset: -50 }) === 0);

{
  const m: MappedPin = { virtual: 3, physical: 25, type: "din" };
  const a = sampleToVirtualBits(m, { d: 1 }, new Map());
  const b = sampleToVirtualBits({ ...m, invert: true }, { d: 1 }, new Map());
  check("digital input maps one bit; invert flips it", a.length === 1 && a[0].value === 1 && b[0].value === 0);
}
{
  const m: MappedPin = { virtual: 7, physical: 34, type: "ain", mode: "digital", threshold: 600 };
  const low = sampleToVirtualBits(m, { a: 599 }, new Map())[0];
  const high = sampleToVirtualBits(m, { a: 600 }, new Map())[0];
  check("analog digital mode: threshold crossing at exactly 600", low.value === 0 && high.value === 1);
}
{
  // Level mode: raw 0..1023 → 4-bit value spread LITTLE-ENDIAN over 4 virtual
  // pins (IN0 = LSB) — the same convention as PINRB + ANDI.
  const m: MappedPin = { virtual: 0, physical: 34, type: "ain", mode: "level", bits: 4 };
  const mid = sampleToVirtualBits(m, { a: 512 }, new Map()); // level 8 = 0b1000
  const zero = sampleToVirtualBits(m, { a: 0 }, new Map()); // level 0
  const full = sampleToVirtualBits(m, { a: 1023 }, new Map()); // level 15
  const midBits = mid.map((b) => b.value).join("");
  check(
    "level mode spreads bits little-endian (raw 512 → level 8 → 0001, IN3 = MSB)",
    mid.length === 4 && midBits === "0001" && mid[0].pin === 0 && mid[3].pin === 3,
    `got [${mid.map((b) => `${b.pin}:${b.value}`).join(", ")}]`
  );
  check("level mode endpoints (raw 0 → 0000, raw 1023 → 1111)",
    zero.every((b) => b.value === 0) && full.every((b) => b.value === 1));
}
{
  const m: MappedPin = { virtual: 0, physical: 34, type: "ain", mode: "level", bits: 4 };
  // Dedup means an unchanged world journals nothing.
  const applied = new Map<number, 0 | 1>([[0, 0], [1, 0], [2, 0], [3, 1]]);
  const again = sampleToVirtualBits(m, { a: 512 }, applied);
  check("unchanged samples journal nothing (dedup)", again.length === 0);
}
{
  const map: MappedPin[] = [
    { virtual: 4, physical: 19, type: "dout" },
    { virtual: 4, physical: 19, type: "dout", invert: true },
  ];
  const [a, b] = outputsForWord(map, 0b10000);
  check("output word → digital actuator level, invert honored", a.digital === 1 && b.digital === 0);
}
{
  const led: MappedPin = { virtual: 0, physical: 18, type: "pwm", bits: 4 };
  const half = outputsForWord([led], 0b1010)[0]; // level 10 of 16
  const off = outputsForWord([led], 0)[0];
  const on = outputsForWord([led], 0b1111)[0];
  check(
    "4-bit PWM duty math, full-scale (1010b → 170, 0000 → 0, 1111 → 255)",
    half.duty === 170 && off.duty === 0 && on.duty === 255,
    `got ${half.duty}/${off.duty}/${on.duty}`
  );
  const one: MappedPin = { virtual: 2, physical: 18, type: "pwm" };
  const d = outputsForWord([one], 0b100)[0];
  check("1-bit PWM is fully on or fully off", d.duty === 255);
}

/* ========================================================================= *
 *  D · VirtualGateway — discipline, watchdog, determinism
 * ========================================================================= */
console.log("\n── D · VirtualGateway (VGW-1) ──────────────────────────────────");

{
  const gw = new VirtualGateway({ seed: 42 });
  check("VGW-1 boots with every actuator safe (boot-safe policy)",
    gw.periph.ledDuty === 0 && !gw.periph.relayOn && !gw.periph.buzzOn && gw.periph.servoPos === 0);
  gw.accept({ t: "HELLO", v: GBP_VERSION });
  const frames = gw.poll();
  const ready = frames.find((f) => f.t === "READY") as (GbpFrame & GatewayDescriptor) | undefined;
  check("HELLO is answered with a READY descriptor", !!ready && ready.model === "VGW-1" && ready.gbp === 1);
  check("the descriptor lists all 8 device pins", ready?.pins.length === 8);
  check("the virtual gateway publishes its seed (determinism on the record)", ready?.seed === 42);
}
{
  const gw = new VirtualGateway({ seed: 1 });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 99, type: "din" });
  const e1 = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("configuring an unknown GPIO → GBP-E01", e1?.code === "GBP-E01");
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 25, type: "pwm" });
  const e2 = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("type mismatch on configure → GBP-E02", e2?.code === "GBP-E02");
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 19, type: "dout" });
  gw.poll();
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 19, d: 2 as unknown as 0 | 1 });
  const e3 = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("writing an invalid level → GBP-E03", e3?.code === "GBP-E03");
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 25, type: "din" }); // configure BTN as input
  gw.poll();
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 25, d: 1 }); // ...then try to write it
  const e4 = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("the direction lock refuses to write an input pin → GBP-E02", e4?.code === "GBP-E02");
}
{
  const gw = new VirtualGateway({ seed: 2 });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 18, type: "pwm" });
  gw.poll();
  gw.accept({ t: "PWM", v: GBP_VERSION, p: 18, duty: 300 });
  const e = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("duty above 255 rejected → GBP-E03", e?.code === "GBP-E03");
}
{
  const gw = new VirtualGateway({ seed: 3 });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  gw.poll();
  gw.accept({ t: "START", v: GBP_VERSION, ms: 10 }); // 100/s/pin > 50/s/pin
  const e = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("sampling faster than the per-pin rate limit → GBP-E04", e?.code === "GBP-E04");
}
{
  const policy: SafetyPolicy = { ...DEFAULT_SAFETY, maxSamplesPerSecTotal: 10 };
  const gw = new VirtualGateway({ seed: 4, policy });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 35, type: "ain" });
  gw.poll();
  gw.accept({ t: "START", v: GBP_VERSION, ms: 100 }); // 2 pins × 10/s = 20/s > 10/s
  const e = gw.poll().find((f) => f.t === "ERR") as (GbpFrame & { code: string }) | undefined;
  check("gateway-wide sample budget enforced → GBP-E04", e?.code === "GBP-E04");
}
{
  const gw = new VirtualGateway({ seed: 5 });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  gw.accept({ t: "START", v: GBP_VERSION, ms: 100 });
  gw.poll();
  gw.tick(250);
  const samples = gw.poll().filter((f) => f.t === "SAMPLE");
  check("samples flow after START (250 ms at 100 ms cadence → 2 batches)",
    samples.length === 2 && samples.every((s) => s.t === "SAMPLE" && s.pins.length === 1));
  check("sample timestamps are gateway-millis, monotonic",
    (samples[0] as { ms: number }).ms <= (samples[1] as { ms: number }).ms);
}
{
  // Watchdog: configure outputs, write, then go silent past the window.
  const policy: SafetyPolicy = { ...DEFAULT_SAFETY, watchdogMs: 500 };
  const gw = new VirtualGateway({ seed: 6, policy });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 19, type: "dout" });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 18, type: "pwm" });
  gw.poll();
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 19, d: 1 });
  gw.accept({ t: "PWM", v: GBP_VERSION, p: 18, duty: 200 });
  gw.poll();
  check("actuators obey while the host is alive", gw.periph.relayOn && gw.periph.ledDuty === 200);
  gw.tick(700); // silence → watchdog
  const wdt = gw.poll().find((f) => f.t === "WDT");
  check("silence past the window fires the watchdog (WDT frame)", !!wdt);
  check("the watchdog fails every output to its safe state", !gw.periph.relayOn && gw.periph.ledDuty === 0);
  gw.accept({ t: "PING", v: GBP_VERSION });
  gw.poll();
  check("the watchdog re-arms when the host speaks again", !gw.stats.watchdogFired);
}
{
  // Determinism: two identical gateways walk the same world.
  const a = new VirtualGateway({ seed: 77 });
  const b = new VirtualGateway({ seed: 77 });
  for (const gw of [a, b]) {
    gw.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
    gw.accept({ t: "CFG", v: GBP_VERSION, p: 25, type: "din" });
    gw.accept({ t: "CFG", v: GBP_VERSION, p: 35, type: "ain" });
    gw.accept({ t: "START", v: GBP_VERSION, ms: 50 });
    gw.poll();
  }
  const ta: string[] = [];
  const tb: string[] = [];
  for (let i = 0; i < 60; i++) {
    a.tick(50); ta.push(...a.poll().map((f) => JSON.stringify(f)));
    b.tick(50); tb.push(...b.poll().map((f) => JSON.stringify(f)));
  }
  check("same seed → byte-identical sample streams over 3 seconds", JSON.stringify(ta) === JSON.stringify(tb), `${ta.length} vs ${tb.length} frames`);
  const c = new VirtualGateway({ seed: 78 });
  c.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  c.accept({ t: "START", v: GBP_VERSION, ms: 50 });
  c.poll();
  const tc: string[] = [];
  for (let i = 0; i < 60; i++) { c.tick(50); tc.push(...c.poll().map((f) => JSON.stringify(f))); }
  check("different seed → a different physical world", JSON.stringify(ta) !== JSON.stringify(tc));
  const cadenceA = new VirtualGateway({ seed: 77 });
  cadenceA.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  cadenceA.accept({ t: "CFG", v: GBP_VERSION, p: 25, type: "din" });
  cadenceA.accept({ t: "CFG", v: GBP_VERSION, p: 35, type: "ain" });
  cadenceA.accept({ t: "START", v: GBP_VERSION, ms: 50 });
  cadenceA.poll();
  const coarse: string[] = [];
  for (let i = 0; i < 12; i++) { cadenceA.tick(250); coarse.push(...cadenceA.poll().map((f) => JSON.stringify(f))); }
  check("pump cadence does not change the world (12×250 ms ≡ 60×50 ms, same samples)",
    JSON.stringify(coarse.filter((l) => l.includes("SAMPLE"))) === JSON.stringify(ta.filter((l) => l.includes("SAMPLE"))),
    `${coarse.filter((l) => l.includes("SAMPLE")).length} vs ${ta.filter((l) => l.includes("SAMPLE")).length} samples`);
}

/* ========================================================================= *
 *  E · BridgeSession, LOCAL — the world in, the world out
 * ========================================================================= */
console.log("\n── E · BridgeSession (LOCAL) ───────────────────────────────────");

function runLocalBridge(seed: number, pumps: number, dtMs = 100) {
  const bridge = makeLocalBridge(() => makeMachine(BRIDGE_PROGRAM), {
    seed,
    intervalMs: 100,
    runPolicy: { mode: "cycles", n: 2000 },
  });
  const descriptor = bridge.session.start();
  const reports = [];
  for (let i = 0; i < pumps; i++) reports.push(bridge.session.pump(dtMs));
  return { gateway: bridge.gateway, session: bridge.session, makeMachine: bridge.makeMachine, descriptor, reports };
}

{
  const asm = assemble(BRIDGE_PROGRAM);
  check("the Physical Bridge Monitor program assembles on PRAGATI-G1", asm.ok, asm.errors[0]?.message);
}

const runA = runLocalBridge(21, 60);
{
  const { session, reports, descriptor } = runA;
  check("the bridge starts: handshake + firewall + config + sampling", session.started && descriptor.model === "VGW-1");
  check("60 pumps of 100 ms moved the world 6000 ms", session.gateway.millis === 6000);
  check("samples arrived from every input", session.samplesSeen > 0 && session.samplesSeen % 4 === 0,
    `${session.samplesSeen} samples (4 inputs × batches)`);
  check("only CHANGED bits were journaled (dedup keeps the journal minimal)",
    session.journal.filter((e) => e.op === "pin").length < session.samplesSeen * 4,
    `${session.journal.filter((e) => e.op === "pin").length} pin events vs ${session.samplesSeen * 4} possible`);
  check("the chip ran between pumps (run events journaled)", session.journal.some((e) => e.op === "run"));
  check("the chip answered the physical world (actuator commands sent)", session.outputsWrittenCount > 0);
  check("no faults in a healthy session", session.faults.length === 0, session.faults[0]);
  check("reports carry per-pump telemetry", reports.length === 60 && reports[0].samples > 0);

  // Journal discipline: contiguous sequence numbers, 1..N.
  const seqs = session.journal.map((e) => e.seq);
  const contiguous = seqs.every((s, i) => s === i + 1);
  check("journal sequence numbers are contiguous 1..N", contiguous);

  // worldHash equals an independent fold.
  let h = WORLD_HASH_SEED;
  for (const ev of session.journal) h = foldWorldHash(h, ev);
  check("worldHash equals an independent fold over the journal", h === session.worldHash);

  // Physical events mirror journal pin events 1:1.
  check(
    "physical events mirror journal pin events one-for-one",
    session.physicalEvents.length === session.journal.filter((e) => e.op === "pin").length
  );
  // Every physical event carries gateway metadata but the machine never sees it.
  check("physical events carry gateway-ms metadata for display only",
    session.physicalEvents.every((p) => typeof p.gatewayMs === "number" && p.raw !== undefined));
}

{
  // Determinism: identical seed → identical everything.
  const runB = runLocalBridge(21, 60);
  check("DETERMINISM: same seed → same journal", JSON.stringify(runB.session.journal) === JSON.stringify(runA.session.journal));
  check("DETERMINISM: same seed → same worldHash", runB.session.worldHash === runA.session.worldHash);
  check("DETERMINISM: same seed → same machine stateHash", runB.session.target.stateHash() === runA.session.target.stateHash());
  check("DETERMINISM: same seed → same actuator command count", runB.session.outputsWrittenCount === runA.session.outputsWrittenCount);

  // A different world must produce a different record.
  const runC = runLocalBridge(999, 60);
  check("a different physical world → a different journal", JSON.stringify(runC.session.journal) !== JSON.stringify(runA.session.journal));
}
{
  // Watchdog path: silence the auto-ping and let the bridge starve the gateway.
  const gw = new VirtualGateway({ seed: 12, policy: { ...DEFAULT_SAFETY, watchdogMs: 600 } });
  const target = makeLocalTarget(makeMachine(BRIDGE_PROGRAM));
  const session = new BridgeSession(gw, target, {
    pinMap: BRIDGE_RECIPE, intervalMs: 100, runPolicy: { mode: "cycles", n: 2000 }, autoPing: false,
  });
  session.start();
  session.pump(100);
  session.pump(3000); // no host frames → watchdog
  check("a starved bridge records the watchdog fault",
    session.faults.some((f) => f.startsWith("watchdog expired")), session.faults[0]);
  check("after the watchdog, every actuator is safe",
    gw.periph.ledDuty === 0 && !gw.periph.relayOn && !gw.periph.buzzOn && gw.periph.servoPos === 0);
  check("the watchdog never corrupted the journal (proofs still verify)",
    (() => {
      let h = WORLD_HASH_SEED;
      for (const ev of session.journal) h = foldWorldHash(h, ev);
      return h === session.worldHash;
    })());
}
{
  // manualWrite: host-side override never touches the journal.
  const { session } = runLocalBridge(31, 5);
  const before = session.journal.length;
  session.manualWrite(21, 1); // buzzer on
  check("manual actuator override works and stays out of the journal",
    (session.gateway as VirtualGateway).periph.buzzOn && session.journal.length === before);
}

/* ========================================================================= *
 *  F · The Physical Twin Proof + GBJ-1
 * ========================================================================= */
console.log("\n── F · The Physical Twin Proof + GBJ-1 ─────────────────────────");

{
  const { session, makeMachine } = runA;
  const proof = bridgeTwinProof(session, () => makeMachine());
  check("THE PHYSICAL TWIN PROOF: replay of the real world's journal matches the live chip",
    proof.match, `live ${proof.live.stateHash.slice(0, 12)} vs replay ${proof.replay.stateHash.slice(0, 12)}`);
  check("the proof replayed every journal event", proof.eventsReplayed === session.journal.length);

  // Tamper: flip one physical bit in the journal — the proof must fail.
  const tampered = session.journal.map((e) => ({ ...e })) as JournalEvent[];
  const firstPin = tampered.find((e) => e.op === "pin");
  if (firstPin && firstPin.op === "pin") firstPin.value = (1 - firstPin.value) as 0 | 1;
  const fresh = makeMachine();
  const t = applyJournalToMachine(fresh, tampered);
  check("tampering with one physical bit breaks the attestation", t.stateHash !== proof.live.stateHash);
}
{
  const { session } = runA;
  const gbj = exportGbj(session);
  check("GBJ-1 export: format, device, map, journal, result",
    gbj.gbj.format === "GBJ-1" && gbj.device.model === "VGW-1" && gbj.pinMap.length === 8 &&
    gbj.journal.length === session.journal.length && gbj.result.stateHash === session.target.stateHash());
  check("GBJ-1 credits both authors, Apache-2.0",
    gbj.gbj.authors.length === 2 && gbj.gbj.license === "Apache-2.0");
  const att1 = bridgeAttestation(gbj);
  const att2 = bridgeAttestation(exportGbj(session));
  check("the bridge attestation is stable for the same run", att1 === att2 && att1.length === 64);
  const runC = runLocalBridge(999, 60);
  check("a different run attests differently", bridgeAttestation(exportGbj(runC.session)) !== att1);

  // Cross-check with GSP-1's own replay engine: same journal, same hash.
  const origin = {
    kind: "builtin" as const, chipName: "PRAGATI-G1", builtinId: "pragati",
    gasm: BRIDGE_PROGRAM, clockHz: 0,
  };
  const gspReplay = replayAttestation(origin, gbj.journal);
  check(
    "CROSS-CHECK: the bridge journal replays identically on GSP-1's own engine",
    gspReplay.stateHash === gbj.result.stateHash && gspReplay.worldHash === session.worldHash,
    `gsp ${gspReplay.stateHash.slice(0, 12)} vs bridge ${gbj.result.stateHash.slice(0, 12)}`
  );
}

/* ========================================================================= *
 *  G · The CLOUD path — the same physical stream, over GSP-1
 * ========================================================================= */
console.log("\n── G · BridgeSession (CLOUD, GSP-1) ────────────────────────────");

{
  const mgr = getSessionManager();
  const s = mgr.create({ kind: "builtin", chipName: "", builtinId: "pragati", gasm: SENSOR_PROGRAM, clockHz: 0 });
  const target = makeGspTarget(mgr, s.id);

  // A virtual world feeds the cloud session through the SAME mapping math.
  const gw = new VirtualGateway({ seed: 2026 });
  const pinMap: MappedPin[] = [{ virtual: 0, physical: 34, type: "ain", mode: "level", bits: 4 }];
  const session = new BridgeSession(gw, target, { pinMap, intervalMs: 100 });
  session.start();
  const lastApplied = new Map<number, 0 | 1>();
  let applied = 0;
  for (let i = 0; i < 30; i++) {
    gw.tick(100);
    for (const f of gw.poll()) {
      if (f.t !== "SAMPLE") continue;
      for (const smp of f.pins) {
        for (const b of sampleToVirtualBits(pinMap[0], smp, lastApplied)) {
          target.setPin(b.pin, b.value); // journaled by the SessionManager
          lastApplied.set(b.pin, b.value);
          applied++;
        }
      }
    }
    if (i % 5 === 4) mgr.run(s.id, "cycles", 1500);
  }
  const j = mgr.journal(s.id);
  check("physical samples journaled into the GSP session as pin events",
    j.counts.pin === applied, `${j.counts.pin} pins vs ${applied} applied`);
  const proof = mgr.replay(s.id);
  check("the GSP replay proof holds for the physical stream", proof.match);
  check("the bridge target's stateHash is the session's stateHash", target.stateHash() === j.stateHash);

  // LOCAL == CLOUD: the same journal, re-executed on a fresh in-tab machine,
  // lands on the same stateHash. The physical world proves twice.
  const fresh = makeMachine(SENSOR_PROGRAM);
  const tx: number[] = [];
  const rep = applyJournalToMachine(fresh, j.events, tx);
  check("LOCAL == CLOUD: the cloud journal replays to the same state in-tab",
    rep.stateHash === j.stateHash,
    `local ${rep.stateHash.slice(0, 12)} vs cloud ${j.stateHash.slice(0, 12)}`);
  check("...and the same worldHash", rep.worldHash === j.worldHash);

  mgr.destroy(s.id);
  resetManagerForTests();
}

/* ========================================================================= *
 *  H · Web bridge — framer, feature detection, friendly failures
 * ========================================================================= */
console.log("\n── H · Web bridge (WebUSB / WebSerial) ─────────────────────────");

{
  const support = webBridgeSupport();
  check("feature detection reports the environment honestly",
    typeof support.serial === "boolean" && typeof support.usb === "boolean");
}
{
  const framer = new LineFramer();
  const line = encodeFrame({ t: "SAMPLE", v: GBP_VERSION, ms: 12, pins: [{ p: 34, a: 777 }] }, 4);
  // Feed it in awkward chunks — the framer must reassemble.
  const bytes = new TextEncoder().encode(line);
  framer.feed(bytes.slice(0, 5));
  framer.feed(bytes.slice(5, 20));
  framer.feed(bytes.slice(20));
  const frames = framer.take();
  check("the line framer reassembles chunked serial bytes into frames",
    frames.length === 1 && frames[0].t === "SAMPLE");
  check("framer surfaces checksum violations instead of crashing",
    (() => {
      framer.feed(new TextEncoder().encode('{"t":"FAKE","v":1,"i":9,"c":"dead"}\n'));
      return framer.take().length === 0 && framer.lastError() !== null;
    })());
}
{
  const gw = new SerialGateway(null);
  let msg = "";
  try { await gw.connect(); } catch (e) { msg = (e as Error).message; }
  check("Web Serial connect fails friendly when the API is missing", msg.includes("Web Serial"));
  const ug = new UsbGateway(null);
  let msg2 = "";
  try { await ug.connect(); } catch (e) { msg2 = (e as Error).message; }
  check("WebUSB connect fails friendly when the API is missing", msg2.includes("WebUSB"));
}
{
  // A fake wire: VirtualGateway behind an in-memory GatewayConnection —
  // exactly the path a SerialGateway takes through LineFramer + codec.
  class FakeWire implements GatewayConnection {
    readonly transport = "Fake Serial";
    private vg = new VirtualGateway({ seed: 64 });
    private toHost: string[] = [];
    private seq = 0;
    private gwSeq = 5000;
    private framer = new LineFramer();
    async connect(): Promise<GatewayDescriptor> {
      this.send({ t: "HELLO", v: GBP_VERSION });
      const ready = this.drain().find((f) => f.t === "READY") as (GbpFrame & GatewayDescriptor);
      if (!ready) throw new Error("FakeWire: gateway did not send READY");
      return { model: ready.model, firmware: ready.firmware, gatewayId: ready.gatewayId, gbp: ready.gbp, pins: ready.pins, seed: ready.seed };
    }
    send(frame: GbpFrame): void {
      // Exactly what real firmware experiences: bytes on the line → framed →
      // decoded → acted upon → replies encoded back onto the line.
      this.framer.feed(new TextEncoder().encode(encodeFrame(frame, ++this.seq)));
      for (const f of this.framer.take()) this.vg.accept(f);
      for (const f of this.vg.poll()) this.toHost.push(encodeFrame(f, ++this.gwSeq));
    }
    drain(): GbpFrame[] {
      const out: GbpFrame[] = [];
      for (const line of this.toHost.splice(0)) {
        const r = decodeFrame(line);
        if (r.ok) out.push(r.frame);
      }
      return out;
    }
    lastError(): string | null { return this.framer.lastError(); }
    close(): void { /* nothing */ }
    /** Advance the simulated world and emit SAMPLE lines like real firmware. */
    tick(ms: number): void {
      this.vg.tick(ms);
      for (const f of this.vg.poll()) this.toHost.push(encodeFrame(f, ++this.gwSeq));
    }
  }
  const wire = new FakeWire();
  const desc = await wire.connect();
  check("a wire transport handshakes with the gateway over encoded lines",
    desc.model === "VGW-1" && desc.pins.length === 8);
  const adapter = new WireBridgeGateway(wire, desc);
  adapter.accept({ t: "CFG", v: GBP_VERSION, p: 34, type: "ain" });
  adapter.accept({ t: "START", v: GBP_VERSION, ms: 100 });
  check("the adapter round-trips config + start through real GBP-1 lines",
    adapter.poll().filter((f) => f.t === "ACK").length === 2);
  wire.tick(250);
  const samples = adapter.poll().filter((f) => f.t === "SAMPLE");
  check("SAMPLE frames cross the fake wire intact", samples.length === 2);
  const asGateway: import("../src/lib/gsic/bridge").BridgeGateway = adapter;
  const m0 = asGateway.millis;
  asGateway.tick(50);
  const m1 = asGateway.millis;
  check("the wire adapter satisfies the BridgeGateway surface (clock is real, monotonic)",
    Number.isFinite(m1) && m1 >= m0);
}

{
  // FIRMWARE WIRE COMPATIBILITY — the exact literal payload shapes the ESP32
  // sketch emits (canonical = key-sorted recursively). If decodeFrame accepts
  // these, the flashed firmware and the browser speak the same bytes.
  const readyPayload =
    '{"firmware":"gsic-esp32 1.0","gatewayId":"ESP32-GW-01","gbp":1,"model":"ESP32-GW",' +
    '"pins":[' +
    '{"currentMa":0,"gpio":34,"name":"POT","type":"ain"},' +
    '{"currentMa":0,"gpio":35,"name":"TEMP","type":"ain"},' +
    '{"currentMa":0,"gpio":25,"name":"BTN","type":"din"},' +
    '{"currentMa":0,"gpio":26,"name":"PIR","type":"din"},' +
    '{"currentMa":20,"gpio":18,"name":"LED","type":"pwm"},' +
    '{"currentMa":35,"gpio":19,"name":"RELAY","type":"dout"},' +
    '{"currentMa":12,"gpio":21,"name":"BUZZ","type":"dout"},' +
    '{"currentMa":5,"gpio":22,"name":"SERVO","type":"pwm"}' +
    '],"t":"READY","v":1}';
  const readyLine = '{"i":1,"c":"' + fnv1a16(readyPayload) + '",' + readyPayload.slice(1);
  const rr = decodeFrame(readyLine);
  check("ESP32 firmware READY payload decodes on the host",
    rr.ok && rr.frame.t === "READY" && (rr.frame as unknown as GatewayDescriptor).pins.length === 8,
    rr.ok ? "" : rr.message);

  const samplePayload =
    '{"ms":12345,"pins":[{"a":512,"p":34},{"d":1,"p":25},{"a":640,"p":35}],"t":"SAMPLE","v":1}';
  const sampleLine = '{"i":2,"c":"' + fnv1a16(samplePayload) + '",' + samplePayload.slice(1);
  const sr = decodeFrame(sampleLine);
  check("ESP32 firmware SAMPLE payload (array, canonical pin order) decodes on the host",
    sr.ok && sr.frame.t === "SAMPLE" && sr.frame.pins.length === 3 && sr.frame.pins[1].d === 1,
    sr.ok ? "" : sr.message);

  // The firmware rejects what the host rejects: same error discipline.
  const badLine = '{"i":3,"c":"ffff","t":"PING","v":1}';
  const br = decodeFrame(badLine);
  check("the shared checksum rule means tampered lines fail everywhere the same",
    !br.ok && br.code === "GBP-E07");
}

/* ========================================================================= *
 *  Summary
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  ITERATION 6 “BRIDGE”: ${passed} passed, ${failures} failed`);
console.log("════════════════════════════════════════════════════════════════");
if (failures > 0) {
  console.error("\nFAILURES — the bridge does not ship until these are green.");
  process.exit(1);
}
console.log("\nBRIDGE VERIFIED · physical world in, physical world out, notarized.");
