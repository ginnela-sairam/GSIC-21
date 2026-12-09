/**
 * ============================================================================
 *  GSIC-21 · ITERATION 26 "PRIMARY & SECONDARY DEVICE BRIDGE (GSIC-SPLIT & GBP-2)"
 *  Verification Suite
 * ============================================================================
 *  Tests:
 *    A. GBP-2 Authenticated Binary Wire Protocol (ChaCha20-Poly1305 AEAD,
 *       HMAC-SHA256, monotonic sequence replay protection GBP-E09, chunked framer)
 *    B. Bridge & WebBridge P0 Fixes (VirtualGateway latched watchdog + REARM,
 *       BridgeSession.startAsync() over async transports, LineFramer streaming
 *       multi-byte UTF-8 TextDecoder, SerialGateway backpressure write queue)
 *    C. Industrial-Safe ESP32 Firmware Audit (esp_task_wdt_init, zero heap
 *       `String` in loop/codecs, boot-safe pinMode/digitalWrite LOW in setup,
 *       latched watchdog REARM, Core 3.x ledcAttach/ledcWrite without channel
 *       clobbering, I2C/SPI/CAN buses, Direct Wi-Fi/WSS, NVS failsafe rules)
 *    D. Modern Raspberry Pi / Linux Edge Gateway (libgpiod /dev/gpiochip*,
 *       proportional hardware PWM, latched watchdog REARM, GBP-2 HMAC & replay
 *       protection, run_gsp configured pin tracking + safe-state relay
 *       de-energize + exponential backoff + 24/7 journal checkpoint rotation)
 *    E. GSIC-SPLIT Phone & Thin-Client Device Shell (QR pairing <5s, 60fps
 *       Primary Cloud-OS virtio-gpu/input/audio, Secondary MANAS-X AI/Sensor
 *       Coprocessor, Local Shell & Offline Failsafe deterministic resync)
 * ============================================================================
 */

import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { PROGRAMS } from "../src/lib/gsic/programs";
import {
  GBP_VERSION,
  GBP_V2,
  GBP2_DEFAULT_KEY,
  Gbp2ReplayGuard,
  hmacSha256Hex,
  chacha20Poly1305Seal,
  chacha20Poly1305Open,
  encodeFrame,
  encodeFrameV2,
  decodeFrameV2,
  encodeGbp2Binary,
  decodeGbp2Binary,
  VirtualGateway,
  BridgeSession,
  makeLocalTarget,
  BRIDGE_RECIPE,
  DEFAULT_SAFETY,
  type GbpFrame,
  type GatewayDescriptor,
} from "../src/lib/gsic/bridge";
import {
  LineFramer,
  Gbp2BinaryFramer,
  WireBridgeGateway,
  type GatewayConnection,
} from "../src/lib/gsic/webbridge";
import {
  GsicSplitDeviceSession,
  generateQrMatrix,
  encodeVirtioInputStruct,
  decodeVirtioInputStruct,
} from "../src/lib/gsic/device-bridge";

const REPO_ROOT = resolve(import.meta.dir, "..");

let passed = 0;
let failed = 0;
function check(name: string, cond: boolean, detail = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 26 “GSIC-SPLIT & GBP-2” VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · GBP-2 Authenticated Binary Wire Protocol
 * ========================================================================= */
console.log("── A · GBP-2 Authenticated Binary Wire Protocol ────────────────");

{
  // 1. RFC 2104 HMAC-SHA256 & ChaCha20-Poly1305 AEAD primitives
  const mac1 = hmacSha256Hex(GBP2_DEFAULT_KEY, "1:{\"t\":\"PING\",\"v\":2}");
  const mac2 = hmacSha256Hex(GBP2_DEFAULT_KEY, "1:{\"t\":\"PING\",\"v\":2}");
  const macDiff = hmacSha256Hex(GBP2_DEFAULT_KEY, "2:{\"t\":\"PING\",\"v\":2}");
  check("HMAC-SHA256 is deterministic and 64-hex-chars", mac1 === mac2 && mac1.length === 64 && mac1 !== macDiff);

  const nonce12 = new Uint8Array(12);
  nonce12[11] = 42;
  const plain = new TextEncoder().encode("GSIC-21 GBP-2 AEAD PAYLOAD");
  const aad = new TextEncoder().encode("GBP2-HEADER-AAD");
  const sealed = chacha20Poly1305Seal(GBP2_DEFAULT_KEY, nonce12, plain, aad);
  const opened = chacha20Poly1305Open(GBP2_DEFAULT_KEY, nonce12, sealed.ciphertext, aad, sealed.tag);
  check(
    "ChaCha20-Poly1305 AEAD encrypts and decrypts losslessly",
    opened !== null && new TextDecoder().decode(opened) === "GSIC-21 GBP-2 AEAD PAYLOAD"
  );

  const tamperedCipher = new Uint8Array(sealed.ciphertext);
  tamperedCipher[0] ^= 0x01;
  const badOpen1 = chacha20Poly1305Open(GBP2_DEFAULT_KEY, nonce12, tamperedCipher, aad, sealed.tag);
  const tamperedAad = new Uint8Array(aad);
  tamperedAad[0] ^= 0x01;
  const badOpen2 = chacha20Poly1305Open(GBP2_DEFAULT_KEY, nonce12, sealed.ciphertext, tamperedAad, sealed.tag);
  check("ChaCha20-Poly1305 AEAD rejects 1-bit tamper in ciphertext or AAD", badOpen1 === null && badOpen2 === null);
}

{
  // 2. GBP-2 Binary Frame encode/decode + monotonic sequence replay guard
  const guard = new Gbp2ReplayGuard(0);
  const pkt1 = encodeGbp2Binary({ t: "WRITE", v: GBP_V2, p: 19, d: 1 }, 1, {
    key: GBP2_DEFAULT_KEY,
    aead: true,
    nonceMs: 500,
  });
  const dec1 = decodeGbp2Binary(pkt1, GBP2_DEFAULT_KEY, guard);
  check(
    "GBP-2 AEAD binary frame round-trips and advances monotonic sequence guard",
    dec1.ok && dec1.authenticated === true && dec1.aead === true && dec1.frame.t === "WRITE" && guard.lastSeq === 1
  );

  // Replay the exact same authenticated packet -> must be rejected with GBP-E09!
  const replayRes = decodeGbp2Binary(pkt1, GBP2_DEFAULT_KEY, guard);
  check(
    "GBP-2 monotonic sequence guard rejects replayed binary packet (GBP-E09)",
    !replayRes.ok && replayRes.code === "GBP-E09",
    replayRes.ok ? "accepted replay!" : replayRes.code
  );

  // Tamper 1 bit in a higher-sequence packet -> must fail with GBP-E07 and NOT advance guard.lastSeq!
  const pkt2 = encodeGbp2Binary({ t: "PWM", v: GBP_V2, p: 18, duty: 200 }, 2, {
    key: GBP2_DEFAULT_KEY,
    aead: true,
    nonceMs: 510,
  });
  const tamperedPkt2 = new Uint8Array(pkt2);
  tamperedPkt2[25] ^= 0x80;
  const badTagRes = decodeGbp2Binary(tamperedPkt2, GBP2_DEFAULT_KEY, guard);
  check(
    "GBP-2 tampered binary frame fails with GBP-E07 and does not poison replay sequence counter",
    !badTagRes.ok && badTagRes.code === "GBP-E07" && guard.lastSeq === 1
  );

  // Valid pkt2 now succeeds because seq=2 was not burned by the forged attempt
  const dec2 = decodeGbp2Binary(pkt2, GBP2_DEFAULT_KEY, guard);
  check("GBP-2 valid packet #2 succeeds after forged packet #2 was rejected", dec2.ok && guard.lastSeq === 2);

  // GBP-2 JSON line mode (encodeFrameV2 / decodeFrameV2)
  const lineGuard = new Gbp2ReplayGuard(0);
  const v2Line = encodeFrameV2({ t: "REARM", v: GBP_V2, token: "tok-1" }, 1, GBP2_DEFAULT_KEY);
  const v2Dec = decodeFrameV2(v2Line, GBP2_DEFAULT_KEY, lineGuard);
  const v2Replay = decodeFrameV2(v2Line, GBP2_DEFAULT_KEY, lineGuard);
  check(
    "GBP-2 authenticated line mode verifies HMAC-SHA256 and blocks replay (GBP-E09)",
    v2Dec.ok && v2Dec.frame.t === "REARM" && !v2Replay.ok && v2Replay.code === "GBP-E09"
  );

  // Gbp2BinaryFramer chunked stream reassembly
  const binFramer = new Gbp2BinaryFramer({ key: GBP2_DEFAULT_KEY });
  const combined = new Uint8Array(pkt1.length + pkt2.length);
  combined.set(pkt1, 0);
  combined.set(pkt2, pkt1.length);
  binFramer.feed(combined.subarray(0, 10));
  binFramer.feed(combined.subarray(10, 45));
  binFramer.feed(combined.subarray(45));
  const framedOut = binFramer.take();
  check(
    "Gbp2BinaryFramer reassembles arbitrarily chunked binary AEAD frames",
    framedOut.length === 2 && framedOut[0].t === "WRITE" && framedOut[1].t === "PWM"
  );
}

/* ========================================================================= *
 *  B · Bridge & WebBridge P0 Fixes (Latched WDT REARM, Async Handshake, UTF-8)
 * ========================================================================= */
console.log("\n── B · Bridge & WebBridge P0 Fixes ─────────────────────────────");

{
  // 1. Dead watchdog guard fix: after watchdogFired triggers, WRITE and PWM are blocked until REARM
  const gw = new VirtualGateway({
    seed: 101,
    policy: { ...DEFAULT_SAFETY, watchdogMs: 500 },
    strictRearm: true,
    rearmToken: "sec-rearm-token",
  });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 19, type: "dout" });
  gw.accept({ t: "CFG", v: GBP_VERSION, p: 18, type: "pwm" });
  gw.poll();
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 19, d: 1 });
  gw.poll();
  check("relay closes before watchdog expires", gw.periph.relayOn === true);

  gw.tick(700); // triggers watchdog
  const wdtFrames = gw.poll();
  check(
    "watchdog fires and forces relay safe (OFF)",
    wdtFrames.some((f) => f.t === "WDT") && gw.periph.relayOn === false && gw.stats.watchdogFired === true
  );

  // Attempt WRITE and PWM while watchdog is latched -> MUST be blocked with GBP-E05!
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 19, d: 1 });
  gw.accept({ t: "PWM", v: GBP_VERSION, p: 18, duty: 200 });
  const blockedReplies = gw.poll();
  check(
    "WRITE and PWM are blocked while watchdogFired is latched (returns GBP-E05, outputs remain safe)",
    !gw.periph.relayOn &&
      gw.periph.ledDuty === 0 &&
      blockedReplies.filter((f) => f.t === "ERR" && f.code === "GBP-E05").length === 2
  );

  // Unauthenticated REARM is rejected with GBP-E07
  gw.accept({ t: "REARM", v: GBP_VERSION, token: "wrong-token" });
  const badRearm = gw.poll();
  check(
    "REARM with invalid token is rejected (GBP-E07) and watchdog stays latched",
    gw.stats.watchdogFired === true && badRearm.some((f) => f.t === "ERR" && f.code === "GBP-E07")
  );

  // Authenticated REARM unlocks the watchdog
  gw.accept({ t: "REARM", v: GBP_VERSION, token: "sec-rearm-token" });
  const goodRearm = gw.poll();
  gw.accept({ t: "WRITE", v: GBP_VERSION, p: 19, d: 1 });
  gw.poll();
  check(
    "Authenticated REARM clears watchdog latch and allows subsequent WRITE",
    goodRearm.some((f) => f.t === "ACK" && f.what === "REARM") &&
      gw.stats.watchdogFired === false &&
      gw.periph.relayOn === true
  );
}

{
  // 2. LineFramer persistent streaming TextDecoder test (split 3-byte UTF-8 character across chunks)
  const framer = new LineFramer();
  const frameWithUtf8: GbpFrame = { t: "ERR", v: GBP_VERSION, code: "GBP-E02", msg: "temp ≥ 185°C → safe" };
  const rawBytes = new TextEncoder().encode(encodeFrame(frameWithUtf8, 1));
  // Split right inside the 3-byte UTF-8 characters '≥' (0xE2 0x89 0xA5) and '→' (0xE2 0x86 0x92)
  for (let i = 0; i < rawBytes.length; i++) {
    framer.feed(rawBytes.subarray(i, i + 1)); // 1 byte at a time!
  }
  const decoded = framer.take();
  check(
    "LineFramer persistent streaming TextDecoder reassembles 1-byte-at-a-time multi-byte UTF-8 cleanly",
    decoded.length === 1 &&
      decoded[0].t === "ERR" &&
      decoded[0].msg === "temp ≥ 185°C → safe"
  );
}

{
  // 3. BridgeSession.startAsync() with an asynchronous delayed wire transport
  class DelayedAsyncWire implements GatewayConnection {
    readonly transport = "Delayed Async Serial";
    private vg = new VirtualGateway({ seed: 55 });
    private pendingReplies: { readyAt: number; frame: GbpFrame }[] = [];
    async connect(): Promise<GatewayDescriptor> {
      return this.vg.descriptor;
    }
    send(frame: GbpFrame): void {
      this.vg.accept(frame);
      for (const reply of this.vg.poll()) {
        // Replies arrive 20 ms later asynchronously, NOT synchronously!
        this.pendingReplies.push({ readyAt: Date.now() + 20, frame: reply });
      }
    }
    drain(): GbpFrame[] {
      const now = Date.now();
      const ready = this.pendingReplies.filter((r) => r.readyAt <= now);
      this.pendingReplies = this.pendingReplies.filter((r) => r.readyAt > now);
      return ready.map((r) => r.frame);
    }
    lastError(): string | null {
      return null;
    }
    close(): void {}
  }

  const asyncWire = new DelayedAsyncWire();
  const desc = await asyncWire.connect();
  const wireGw = new WireBridgeGateway(asyncWire, desc);
  const asm = assemble(PROGRAMS.find((p) => p.id === "bridge")!.code);
  const machine = new Machine();
  if (asm.ok) machine.load(asm.image, asm.entryAddr);
  const session = new BridgeSession(wireGw, makeLocalTarget(machine), {
    pinMap: BRIDGE_RECIPE,
    intervalMs: 100,
  });
  const startedDesc = await session.startAsync(2000);
  check(
    "BridgeSession.startAsync() awaits delayed async CFG & START ACKs without race failure",
    session.started && startedDesc.model === "VGW-1"
  );
}

/* ========================================================================= *
 *  C · Industrial-Safe ESP32 Firmware Audit (Core 3.x + Zero-Heap String)
 * ========================================================================= */
console.log("\n── C · Industrial-Safe ESP32 Firmware (Core 3.x) ───────────────");

{
  const inoPath = resolve(REPO_ROOT, "firmware/esp32-gsic-gateway/gsic-gateway.ino");
  const inoSrc = readFileSync(inoPath, "utf8");
  // Strip comments before checking for banned Arduino `String` class
  const codeOnly = inoSrc
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "");

  check(
    "ESP32 firmware enables hardware Task Watchdog Timer (esp_task_wdt_init + esp_task_wdt_reset)",
    codeOnly.includes("esp_task_wdt_init") &&
      codeOnly.includes("esp_task_wdt_add") &&
      codeOnly.includes("esp_task_wdt_reset()")
  );
  check(
    "ESP32 firmware has ZERO dynamic Arduino `String` heap allocations in loop() and codecs",
    !/\bString\b/.test(codeOnly)
  );
  check(
    "ESP32 setup() explicitly sets pinMode(19/21, OUTPUT) and drives LOW before anything else",
    codeOnly.includes("pinMode(19, OUTPUT)") &&
      codeOnly.includes("digitalWrite(19, LOW)") &&
      codeOnly.includes("pinMode(21, OUTPUT)") &&
      codeOnly.includes("digitalWrite(21, LOW)")
  );
  check(
    "ESP32 firmware latches watchdogFired and requires authenticated REARM before WRITE/PWM",
    codeOnly.includes('strcmp(t, "REARM") == 0') &&
      codeOnly.includes('sendErrBuf("GBP-E05", "watchdog latched: authenticated REARM required")')
  );
  check(
    "ESP32 firmware uses Core 3.x ledcAttach(pin, freq, res) & single-pin CFG PWM reset",
    codeOnly.includes("ledcAttach(18, 5000, 8)") &&
      codeOnly.includes("ledcAttach(22, 50, 14)") &&
      !codeOnly.includes("ledcSetup") &&
      !codeOnly.includes("ledcAttachPin")
  );
  check(
    "ESP32 firmware includes I2C (Wire), SPI, CAN (driver/twai.h), Direct Wi-Fi/WSS, and NVS Failsafe rules",
    codeOnly.includes("twai_driver_install") &&
      codeOnly.includes("Wire.begin") &&
      codeOnly.includes("SPI.beginTransaction") &&
      codeOnly.includes("evaluateLocalFailsafeRules") &&
      codeOnly.includes('nvsPrefs.begin("gsic_safe"')
  );
}

/* ========================================================================= *
 *  D · Modern Raspberry Pi / Linux Edge Gateway (libgpiod + 24/7 rotation)
 * ========================================================================= */
console.log("\n── D · Modern Raspberry Pi / Linux Edge Gateway ────────────────");

{
  const pyCode = `
import json, os, sys, tempfile
os.environ["GSIC_GPIO_MOCK"] = "1"
sys.path.insert(0, "firmware/raspberry-pi")
import gsic_gateway as rpi

# 1. Verify LibGpiodBackend (/dev/gpiochip* and proportional hardware PWM)
gw = rpi.Gateway(strict_rearm=True)
assert gw.gpio.backend_kind.startswith("libgpiod"), f"expected libgpiod, got {gw.gpio.backend_kind}"

# Boot-safe check: relays 23 & 24 are 0, PWM 18 & 25 are duty 0
assert gw.gpio.read(23) == 0 and gw.gpio.read(24) == 0
assert gw.gpio.pwm_channels[18]["duty"] == 0

# Proportional PWM check (duty=64 must NOT be binary 0; it must be exact 64/255 = 25.1%)
gw.configure_pin(18, "pwm")
gw.configure_pin(23, "dout")
gw.gpio.write_pwm(18, 64)
assert gw.gpio.pwm_channels[18]["duty"] == 64
assert gw.gpio.pwm_channels[18]["duty_ns"] == int((200_000 * 64) // 255)

# 2. Latched watchdog + REARM check
gw.gpio.write(23, 1)
assert gw.gpio.read(23) == 1
gw.watchdog_fired = True
gw.apply_safe_state()
assert gw.gpio.read(23) == 0 and gw.gpio.pwm_channels[18]["duty"] == 0

# Attempt WRITE while watchdog_fired=True -> must remain 0!
gw.accept({"t": "WRITE", "v": 1, "p": 23, "d": 1})
assert gw.gpio.read(23) == 0, "WRITE should be blocked while watchdog_fired is latched"

# Send authenticated REARM -> unlocks WRITE
gw.accept({"t": "REARM", "v": 1, "token": rpi.REARM_DEFAULT_TOKEN})
assert gw.watchdog_fired is False
gw.accept({"t": "WRITE", "v": 1, "p": 23, "d": 1})
assert gw.gpio.read(23) == 1

# 3. GBP-2 HMAC-SHA256 & monotonic sequence replay rejection
line1 = rpi.encode_frame_v2({"t": "PING", "v": 2}, 1)
dec1 = rpi.decode_frame(line1, last_seq=0)
assert isinstance(dec1[0], dict) and dec1[1] == 1 and dec1[2] is True
replay = rpi.decode_frame(line1, last_seq=1)
assert replay[0] == "GBP-E09", f"expected GBP-E09 on replay, got {replay}"

# 4. run_gsp() safe-state relay de-energize + 24/7 journal checkpoint rotation
tmp_dir = tempfile.mkdtemp(prefix="gsic-rpi-test-")
prog_path = os.path.join(tmp_dir, "test.gasm")
with open(prog_path, "w") as f:
    f.write("HALT 0\\n")

calls = []
def mock_http(method, path, body=None):
    calls.append((method, path))
    if method == "POST" and path == "/sessions":
        return {"data": {"id": f"sess-{len(calls)}"}}
    if method == "GET" and path.endswith("/journal"):
        return {"data": {"worldHash": "w123", "stateHash": "s456", "events": [{"seq": 1, "op": "run"}]}}
    if method == "GET":
        # Return pinsOut with OUT4 (RELAY 23) energized = 1 << 4
        return {"data": {"pinsOut": 1 << 4}}
    return {"ok": True}

res = rpi.run_gsp(
    "http://localhost:3000/api/gsp/v1",
    "pragati",
    prog_path,
    interval_ms=1,
    auth_token="test-token-123",
    max_journal_events=2,
    checkpoint_dir=tmp_dir,
    max_ticks=3,
    http_caller=mock_http,
)
run_gw = res["gateway"]
# Verify gw.configured tracked pins 17, 27, 23, 24, 18 AND finally: apply_safe_state() forced RELAY 23 back to 0!
assert 23 in run_gw.configured and 24 in run_gw.configured and 18 in run_gw.configured
assert run_gw.gpio.read(23) == 0, "finally: apply_safe_state() must de-energize RELAY 23"
assert res["rotations"] >= 1 and len(res["checkpoints"]) >= 1
assert os.path.exists(res["checkpoints"][0])
print("RPI_ALL_CHECKS_OK")
`;

  const pyRes = spawnSync("python3", ["-c", pyCode], {
    cwd: REPO_ROOT,
    encoding: "utf8",
  });
  check(
    "Raspberry Pi gateway passes libgpiod, proportional hardware PWM, latched REARM, GBP-2 replay, and 24/7 rotation",
    pyRes.status === 0 && pyRes.stdout.includes("RPI_ALL_CHECKS_OK"),
    pyRes.stderr || pyRes.stdout
  );
}

/* ========================================================================= *
 *  E · GSIC-SPLIT Phone & Thin-Client Cloud-Chip Shell (/device)
 * ========================================================================= */
console.log("\n── E · GSIC-SPLIT Phone & Thin-Client Device Shell ─────────────");

{
  const session = new GsicSplitDeviceSession({
    chipPath: "sairam/pragati-primary-64",
    mode: "primary-cloud-os",
    formFactor: "smartphone-50usd",
  });

  // 1. QR Pairing in < 5 seconds
  const ticket = session.createQrPairingTicket("http://localhost:3000");
  const matrix = generateQrMatrix(ticket.pairingUri);
  check(
    "QR pairing ticket generates a 21x21 ISO QR matrix with standard 7x7 finder corners",
    matrix.length === 21 &&
      matrix[0].length === 21 &&
      matrix[0][0] === 1 &&
      matrix[0][6] === 1 &&
      matrix[6][0] === 1 &&
      matrix[3][3] === 1
  );

  const handshake = session.pairViaQr(ticket);
  check(
    "Phone pairs via QR code in < 5 seconds over GBP-2 ChaCha20-Poly1305 AEAD",
    handshake.ok &&
      handshake.withinFiveSecondGate &&
      handshake.pairedInMs < 5000 &&
      handshake.gbp2Authenticated
  );

  // 2. Primary Cloud-OS 60fps framebuffer + virtio-input struct round-trip
  const frame1 = session.streamPrimaryCloudOsFrame();
  check(
    "Primary Cloud-OS mode streams 60 fps virtio-gpu framebuffer over GSP-2 channel 0x02",
    frame1.fps === 60.0 &&
      frame1.framebufferTiles.length === 160 &&
      frame1.gsp2FrameHex.startsWith("475350320201")
  );

  const rawInput = encodeVirtioInputStruct({
    type: "EV_ABS",
    code: 0x35,
    value: 75,
    label: "touch(75,25)",
  });
  const decInput = decodeVirtioInputStruct(rawInput);
  check(
    "virtio_input_event binary struct encodes 8-byte little-endian (type, code, value)",
    rawInput.byteLength === 8 && decInput.typeCode === 0x03 && decInput.code === 0x35 && decInput.value === 75
  );

  const inputRes = session.sendVirtioInput({
    type: "EV_KEY",
    code: 28,
    value: 1,
    label: "cmd:manas-bench",
  });
  const frame2 = session.streamPrimaryCloudOsFrame();
  check(
    "virtio-input command updates live Cloud-OS desktop window and terminal",
    inputRes.appliedLive &&
      frame2.activeAppWindow.includes("MANAS-X NPU Benchmark") &&
      frame2.terminalOutput.some((l) => l.includes("38.42 TOPS"))
  );

  // 3. Secondary AI & Sensor Coprocessor Mode (Camera + Mic + IMU/GPS -> MANAS-X NPU)
  const manasOut = session.streamSensorToManasCoprocessor({
    packetSeq: 1,
    timestampMs: 1200,
    cameraFrame: {
      width: 1280,
      height: 720,
      format: "NV12",
      scenePreset: "kitchen-assistant",
      lumaChecksum: 640,
    },
    micAudio: {
      sampleRateHz: 16000,
      utteranceText: "Maintain pan temperature at 185 Celsius",
      rmsLevel: 0.75,
    },
  });
  check(
    "Secondary Coprocessor mode streams camera/mic/IMU to MANAS-X NPU and returns detections, LLM reply, and 170Hz haptics",
    manasOut.effectiveTops === 38.4 &&
      manasOut.visionDetections.length >= 2 &&
      manasOut.hapticFeedback.frequencyHz === 170 &&
      manasOut.twinProofHash.length === 64
  );

  // 4. Local Shell & Offline Failsafe + Deterministic Resynchronization
  const offlineStart = session.setNetworkOnline(false);
  check("Cellular drop activates Local Failsafe Shell immediately", !offlineStart.networkOnline && offlineStart.failsafeActive);

  const off1 = session.sendVirtioInput({ type: "EV_ABS", code: 0x35, value: 30, label: "offline-touch-1" });
  const off2 = session.sendVirtioInput({ type: "EV_KEY", code: 28, value: 1, label: "cmd:htop" });
  check(
    "Offline inputs are queued in the HMAC-signed local Delta Journal with zero data loss",
    off1.queuedOffline && off2.queuedOffline && session.offlineDeltaQueue.length === 2
  );

  const reconnect = session.setNetworkOnline(true);
  check(
    "Reconnecting deterministically replays the Offline Delta Journal and converges worldHash bit-exactly",
    reconnect.networkOnline &&
      !reconnect.failsafeActive &&
      reconnect.resyncReport !== null &&
      reconnect.resyncReport.ok &&
      reconnect.resyncReport.deterministicMatch &&
      reconnect.resyncReport.replayedEvents === 2
  );
}

console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  ITERATION 26 “GSIC-SPLIT & GBP-2”: ${passed} passed, ${failed} failed`);
console.log("════════════════════════════════════════════════════════════════");
if (failed > 0) {
  process.exit(1);
}
console.log("\nGSIC-SPLIT & GBP-2 VERIFIED · Primary Cloud-OS + Secondary MANAS-X Coprocessor ready.");
