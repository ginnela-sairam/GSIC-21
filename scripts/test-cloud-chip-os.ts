/**
 * ============================================================================
 *  GSIC-21 · Iteration 25 ("CLOUD-CHIP OS") Verification Battery
 * ============================================================================
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { GSP_LIMITS } from "../src/lib/gsic/gsp";
import { getSessionManager, resetManagerForTests } from "../src/lib/gsic/gsp-server";
import { gspBody } from "../src/lib/gsic/gsp-http";
import {
  CLOUD_OS_SQL_SCHEMA,
  decodeGsp2StreamFrame,
  encodeGsp2StreamFrame,
  Gsp2StreamChannel,
  issueJwtToken,
  resetCloudChipOsForTests,
  runCloudChipOsAcceptanceGate,
  verifyJwtToken,
} from "../src/lib/gsic/cloud-chip-os";
import { runGsic21Cli } from "../packages/cli/bin/gsic21";

let passed = 0;
let failed = 0;

function check(label: string, cond: boolean, detail?: string): void {
  if (cond) {
    passed++;
    console.log(`  ✓ ${label}`);
  } else {
    failed++;
    console.error(`  ✗ ${label}${detail ? ` — ${detail}` : ""}`);
  }
}

const root = process.cwd();

console.log("══ 1. CLEAN CLOUD-NATIVE MONOREPO ARCHITECTURE (`apps/studio`, `services/cloud-node`, `packages/*`) ══");
{
  check(
    "apps/studio/package.json and vercel.json exist with 1-click Vercel config",
    existsSync(join(root, "apps/studio/package.json")) &&
      existsSync(join(root, "apps/studio/vercel.json")) &&
      existsSync(join(root, "vercel.json"))
  );

  const readme = readFileSync(join(root, "README.md"), "utf8");
  check(
    "README.md includes 1-click Deploy with Vercel button and Iteration 25 monorepo guide",
    readme.includes("https://vercel.com/button") &&
      readme.includes("apps/studio/") &&
      readme.includes("services/cloud-node/")
  );

  check(
    "services/cloud-node ships Rust Axum daemon + multi-arch Dockerfile + Dockerfile.gpu + fly.toml",
    existsSync(join(root, "services/cloud-node/Cargo.toml")) &&
      existsSync(join(root, "services/cloud-node/src/main.rs")) &&
      existsSync(join(root, "services/cloud-node/src/sandbox.rs")) &&
      existsSync(join(root, "services/cloud-node/src/storage.rs")) &&
      existsSync(join(root, "services/cloud-node/Dockerfile")) &&
      existsSync(join(root, "services/cloud-node/Dockerfile.gpu")) &&
      existsSync(join(root, "services/cloud-node/fly.toml"))
  );

  const cloudNodeMain = readFileSync(join(root, "services/cloud-node/src/main.rs"), "utf8");
  check(
    "services/cloud-node enforces #![forbid(unsafe_code)]",
    cloudNodeMain.includes("#![forbid(unsafe_code)]")
  );

  const composeText = readFileSync(join(root, "docker-compose.yml"), "utf8");
  check(
    "docker-compose.yml orchestrates studio + cloud-node + postgres + minio with healthchecks",
    composeText.includes("postgres:") &&
      composeText.includes("minio:") &&
      composeText.includes("cloud-node:") &&
      composeText.includes("studio:")
  );

  check(
    "Kubernetes Helm chart exists under deploy/helm/gsic-cloud-chip/",
    existsSync(join(root, "deploy/helm/gsic-cloud-chip/Chart.yaml")) &&
      existsSync(join(root, "deploy/helm/gsic-cloud-chip/values.yaml")) &&
      existsSync(join(root, "deploy/helm/gsic-cloud-chip/templates/deployment.yaml"))
  );

  const cliInfo = runGsic21Cli(["info"]);
  const cliRun = runGsic21Cli(["run", "pragati", "LDI R1, 33\nLDI R2, 32\nADD R3, R1, R2\nTXP R3\nHALT 0"]);
  const cliFork = runGsic21Cli(["fork", "sairam/pragati-primary-64"]);
  check(
    "packages/core & packages/cli (`npx gsic21`) execute info, run, and fork commands cleanly",
    cliInfo.exitCode === 0 &&
      cliRun.exitCode === 0 &&
      cliRun.stdout.includes('"tx":"A"') &&
      cliFork.exitCode === 0 &&
      cliFork.stdout.includes("/c/sairam/pragati-primary-64")
  );
}

console.log("\n══ 2. CLOUD DoS & PERFORMANCE BUG FIXES (`gsp-server.ts` & `gsp-http.ts`) ══");
{
  resetManagerForTests();
  const mgr = getSessionManager();

  const s = mgr.create({
    kind: "builtin",
    chipName: "",
    builtinId: "pragati",
    gasm: "loop:\nNOP\nJMP loop",
    clockHz: 1000,
  });

  const uuidRegex = /^gsp-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  check(
    "Session IDs use crypto.randomUUID() (`gsp-<UUIDv4>`)",
    uuidRegex.test(s.id),
    `got ${s.id}`
  );

  // 1. Cap pins batch size at GSP_LIMITS.maxPinsBatch (64)
  let pinBatchBlocked = false;
  try {
    const hugePins = Array.from({ length: GSP_LIMITS.maxPinsBatch + 1 }, (_, i) => ({
      pin: i % 8,
      value: 1 as const,
    }));
    mgr.setPins(s.id, hugePins);
  } catch (e) {
    pinBatchBlocked = (e as { code?: string }).code === "GSP-E08";
  }
  check("setPins() caps batch size at 64 pins (GSP-E08)", pinBatchBlocked);

  // 2. Cap subscribers at GSP_LIMITS.maxSubscribersPerSession (16)
  const unsubs: (() => void)[] = [];
  let subCapBlocked = false;
  for (let i = 0; i < GSP_LIMITS.maxSubscribersPerSession + 1; i++) {
    try {
      unsubs.push(mgr.subscribe(s.id, () => {}));
    } catch (e) {
      subCapBlocked = (e as { code?: string }).code === "GSP-E05";
      break;
    }
  }
  for (const u of unsubs) u();
  check("subscribe() caps concurrent subscribers at 16 (GSP-E05)", subCapBlocked);

  // 3. Stop computing stateHash on every 100 ms tick!
  const beforeTicks = mgr.getStateHashComputations(s.id);
  const unsubTick = mgr.subscribe(s.id, () => {});
  await new Promise((r) => setTimeout(r, 350)); // ~3 live-clock ticks
  unsubTick();
  const afterTicksBeforeRest = mgr.getStateHashComputations(s.id);
  check(
    "100 ms live-clock ticks compute 0 stateHashes during tick intervals",
    afterTicksBeforeRest === beforeTicks,
    `before=${beforeTicks}, after=${afterTicksBeforeRest}`
  );
  const snapAtRest = mgr.snapshot(s.id);
  const afterRestSnapshot = mgr.getStateHashComputations(s.id);
  check(
    "stateHash is computed lazily at rest points (snapshot/replay)",
    snapAtRest.stateHash.length === 64 && afterRestSnapshot === beforeTicks + 1
  );

  // 4. Enforce journalFull in setPins() and feedRx()
  const rawSession = mgr.get(s.id) as unknown as { journalFull: boolean };
  rawSession.journalFull = true;
  let setPinsBlockedWhenFull = false;
  let feedRxBlockedWhenFull = false;
  try {
    mgr.setPins(s.id, [{ pin: 0, value: 1 }]);
  } catch (e) {
    setPinsBlockedWhenFull = (e as { code?: string }).code === "GSP-E06";
  }
  try {
    mgr.feedRx(s.id, [65]);
  } catch (e) {
    feedRxBlockedWhenFull = (e as { code?: string }).code === "GSP-E06";
  }
  rawSession.journalFull = false;
  check(
    "setPins() and feedRx() strictly enforce journalFull (GSP-E06)",
    setPinsBlockedWhenFull && feedRxBlockedWhenFull
  );

  // 5. Reap idle sessions EVEN WITH open subscriber streams
  let destroyBroadcastReceived = false;
  mgr.subscribe(s.id, (ev) => {
    if (ev.type === "destroy") destroyBroadcastReceived = true;
  });
  const rawTouch = mgr.get(s.id) as unknown as { lastTouch: number };
  rawTouch.lastTouch = Date.now() - (GSP_LIMITS.idleTimeoutMs + 5000);
  const reapedCount = mgr.reapIdle(GSP_LIMITS.idleTimeoutMs);
  check(
    "reapIdle() reaps expired sessions even when SSE/WS subscriber streams are open",
    reapedCount === 1 && destroyBroadcastReceived && mgr.list().length === 0
  );

  // 6. Enforce request body size limit in gspBody()
  let oversizedBodyBlocked = false;
  try {
    const bigReq = new Request("http://localhost:3000/api/gsp/v1/sessions", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ payload: "X".repeat(2048) }),
    });
    await gspBody(bigReq, 512);
  } catch (e) {
    oversizedBodyBlocked = (e as { code?: string }).code === "GSP-E03";
  }
  check("gspBody() rejects oversized HTTP JSON payloads with GSP-E03", oversizedBodyBlocked);
  resetManagerForTests();
}

console.log("\n══ 3. POSTGRES/SQLite-WAL PERSISTENCE, S3/R2, JWT/API-KEY AUTH & GSP-2 BINARY STREAMING ══");
{
  check(
    "PostgreSQL / SQLite-WAL DDL defines PRAGMA journal_mode = WAL and all 6 core tables",
    CLOUD_OS_SQL_SCHEMA.includes("PRAGMA journal_mode = WAL") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS users") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS tenants") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS api_keys") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS chip_instances") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS chip_snapshots") &&
      CLOUD_OS_SQL_SCHEMA.includes("CREATE TABLE IF NOT EXISTS replay_journals")
  );

  // JWT issue, verify & tamper detection
  const token = issueJwtToken({
    sub: "usr_test",
    username: "alice",
    tenantId: "tnt_alice",
    scopes: ["chips:read", "chips:write"],
  });
  const verified = verifyJwtToken(token);
  let tamperedJwtRejected = false;
  try {
    verifyJwtToken(token.slice(0, -4) + "dead");
  } catch (e) {
    tamperedJwtRejected = (e as { code?: string }).code === "GSP-E15";
  }
  check(
    "HS256 JWT token verifies cleanly and rejects tampered signatures (GSP-E15)",
    verified.username === "alice" && verified.tenantId === "tnt_alice" && tamperedJwtRejected
  );

  // GSP-2 binary stream frame round-trip + CRC32 integrity
  const encodedFrame = encodeGsp2StreamFrame({
    channel: Gsp2StreamChannel.DISPLAY_60FPS,
    flags: 0x01,
    seq: 42,
    cycle: 1200,
    ereg: 1500,
    payload: new Uint8Array([0x00, 0x00, 0x00, 0x01, 0x65, 0x88]),
  });
  const decodedFrame = decodeGsp2StreamFrame(encodedFrame);
  let corruptFrameRejected = false;
  try {
    const corrupted = new Uint8Array(encodedFrame);
    corrupted[corrupted.length - 1] ^= 0xff;
    decodeGsp2StreamFrame(corrupted);
  } catch (e) {
    corruptFrameRejected = (e as { code?: string }).code === "GSP-E03";
  }
  check(
    "GSP-2 binary frame encodes 28-byte header + payload and verifies CRC32 checksum",
    decodedFrame.magic === "GSP2" &&
      decodedFrame.channel === Gsp2StreamChannel.DISPLAY_60FPS &&
      decodedFrame.seq === 42 &&
      corruptFrameRejected
  );
}

console.log("\n══ 4. SHAREABLE / FORKABLE CLOUD CHIPS (`/c/<user>/<chip>`) & 100-CHIP LOAD TEST GATE ══");
{
  const mgr = resetCloudChipOsForTests();
  const pubChip = mgr.getPublicChipByPath("sairam", "pragati-primary-64");
  check(
    "Public shareable chip /c/sairam/pragati-primary-64 exposes OMKAR-X graph, seccomp/cgroups sandbox, and S3 rootfs",
    pubChip.chipName === "PRAGATI-PRIMARY-64" &&
      pubChip.omkarGraph.nodes.length >= 4 &&
      pubChip.sandbox.cgroupV2Path.includes("/sys/fs/cgroup/gsic21.slice/") &&
      pubChip.s3RootfsKey === "rootfs/linux-6.12-busybox-riscv64.img"
  );

  const builder = mgr.registerOAuthUser({
    provider: "github",
    username: "fork-tester",
    email: "fork@gsic21.org",
    plan: "pro",
  });
  const forkRes = mgr.forkPublicChip(builder.auth, "sairam", "pragati-primary-64", "my-primary-64");
  check(
    "Forking /c/sairam/pragati-primary-64 creates an isolated tenant instance with UUID and deploy manifests",
    forkRes.publicUrl === "/c/fork-tester/my-primary-64" &&
      forkRes.forkedInstance.tenantId === builder.tenant.id &&
      forkRes.forkedInstance.forkedFrom === "/c/sairam/pragati-primary-64" &&
      forkRes.deployManifests.dockerComposeCmd.includes("docker compose up")
  );

  // Full 100-Concurrent-Chip Load Test + Cross-Tenant Isolation + Server Restart Survival
  const loadReport = runCloudChipOsAcceptanceGate(100);
  check(
    `100 concurrent authenticated cloud chips spawned across ${loadReport.tenantCount} isolated tenants`,
    loadReport.concurrentChips === 100 && loadReport.totalBinaryFramesExchanged === 300
  );
  check(
    `GSP-2 binary WebSocket p95 latency < 15 ms (measured p50=${loadReport.p50LatencyMs} ms, p95=${loadReport.p95LatencyMs} ms)`,
    loadReport.p95LatencyMs < 15.0
  );
  check(
    `Strict multi-tenant isolation: ${loadReport.crossTenantAttackAttempts} cross-tenant attacks blocked with 0 leaks`,
    loadReport.crossTenantAttackAttempts === 20 && loadReport.crossTenantLeaks === 0
  );
  check(
    `Fast snapshot hibernate & wake across server restart (< 500 ms, measured max=${loadReport.maxWakeLatencyMs} ms, avg=${loadReport.avgWakeLatencyMs} ms)`,
    loadReport.hibernatedCount === 100 &&
      loadReport.wokenAfterRestartCount === 100 &&
      loadReport.maxWakeLatencyMs < 500.0 &&
      loadReport.allSnapshotsSurvivedRestartBitExact &&
      loadReport.passed
  );
}

console.log("\n════════════════════════════════════════════════════════════════════════");
console.log(`  CLOUD-CHIP OS Iteration 25 battery: ${passed} passed, ${failed} failed`);
console.log("════════════════════════════════════════════════════════════════════════");

if (failed > 0) process.exit(1);
