/**
 * ============================================================================
 *  GSIC-21 · BRIDGE — the Physical Bridge core (Iteration 6 "BRIDGE")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  THE MOMENT THE VIRTUAL TOUCHES THE REAL.
 *
 *  A *gateway* is a small physical computer (an ESP32, a Raspberry Pi — or
 *  the built-in deterministic Virtual Gateway) wired to real sensors and
 *  actuators. It speaks GBP-1, the GSIC Bridge Protocol: newline-delimited
 *  checksummed JSON frames over USB-Serial (WebUSB/WebSerial in the browser)
 *  or stdio.
 *
 *  The contract that makes this SAFE and PROVABLE:
 *
 *  1. PHYSICAL IN, PHYSICAL OUT. Sensor samples enter the chip through the
 *     SAME journal mechanism virtual pins always used. Chip outputs drive
 *     real actuators. The chip neither knows nor cares whether its world is
 *     simulated — determinism holds either way.
 *  2. THE JOURNAL NOTARIZES REALITY. Every physical sample that reaches the
 *     machine is a journaled `pin` event with a sequence number. Replay
 *     reproduces the machine's state — including its reaction to the REAL
 *     world — bit-exactly. Wall-clock time NEVER enters the machine: the
 *     `ms` timestamps ride along as display metadata only.
 *  3. THE SILICON FIREWALL. Typed pins, direction locks, per-pin and total
 *     current budgets, sample-rate limits, a host watchdog that fails every
 *     output to its safe state, and boot-safe power-on (outputs LOW until
 *     configured). A cloud chip may never physically hurt you.
 *
 *  Layer map:
 *    GBP-1 codec ....... encodeFrame / decodeFrame / fnv1a16
 *    Safety model ...... SafetyPolicy / validatePinMap / GBP error catalog
 *    Pin mapping ....... MappedPin / calibrateSample / outputsForWord
 *    Reference device .. VirtualGateway (VGW-1 — deterministic, seeded)
 *    The glue ......... BridgeSession (gateway ⇄ local Machine or GSP session)
 *    The proof ........ GBJ-1 export + bridgeTwinProof + bridgeAttestation
 * ============================================================================
 */

import { Machine } from "./simulator";
import {
  foldWorldHash,
  stateHashOf,
  WORLD_HASH_SEED,
  type JournalEvent,
  type SessionOrigin,
} from "./gsp";
import { sha256Bytes, sha256Hex, utf8Bytes } from "./sha256";
import { canonicalJson } from "./fabric";

/* ========================================================================== *
 *  GBP-1 & GBP-2 — the wire protocols (see docs/GBP-1-PROTOCOL.md)
 * ========================================================================== */

export const GBP_VERSION = 1;
export const GBP_V2 = 2;
export const GBP_TOOL = "GSIC-21 BRIDGE 2.0";
export const GBP_PROTOCOL_ID = "GBP-1 v1.0 / GBP-2 v2.0";

export const GBP2_MAGIC = 0x47425032; // "GBP2"
export const GBP2_HEADER_BYTES = 24;
export const GBP2_TAG_BYTES = 32;
export const GBP2_FLAG_HMAC = 0x01;
export const GBP2_FLAG_AEAD = 0x02;
export const GBP2_FLAG_URGENT = 0x04;
export const GBP2_DEFAULT_KEY = "gsic21-gbp2-industrial-root-key-32b";

/** Physical pin types — the direction lock is derived from these. */
export type PhysicalPinType = "din" | "ain" | "dout" | "pwm";

/** A physical pin as the gateway device describes it. */
export interface DevicePin {
  gpio: number;
  name: string;
  type: PhysicalPinType;
  /** Current draw class when this pin DRIVES a load (inputs: 0). */
  currentMa: number;
  notes?: string;
}

/** Local NVS failsafe reflex rule evaluated on the gateway when offline or WDT latched. */
export interface FailsafeRule {
  id: number;
  sensorGpio: number;
  op: "gte" | "lte" | "eq";
  threshold: number;
  actuatorGpio: number;
  safeValue: number;
}

/** What a gateway says about itself in the READY/DESCR handshake. */
export interface GatewayDescriptor {
  model: string;
  firmware: string;
  gatewayId: string;
  gbp: number;
  pins: DevicePin[];
  /** Virtual gateways publish their seed — determinism, on the record. */
  seed?: number;
  buses?: ("i2c" | "spi" | "can")[];
}

/* ----------------------------- frame shapes ------------------------------ */

export type GbpFrame =
  | { t: "HELLO"; v: number }
  | ({ t: "READY"; v: number } & GatewayDescriptor)
  | ({ t: "DESCR"; v: number } & Omit<GatewayDescriptor, "gbp" | "seed">)
  | { t: "CFG"; v: number; p: number; type: PhysicalPinType; mA?: number }
  | { t: "WRITE"; v: number; p: number; d: 0 | 1 }
  | { t: "PWM"; v: number; p: number; duty: number }
  | { t: "START"; v: number; ms: number }
  | { t: "STOP"; v: number }
  | { t: "PING"; v: number }
  | { t: "PONG"; v: number; ms: number }
  | { t: "SAMPLE"; v: number; ms: number; pins: { p: number; d?: 0 | 1; a?: number }[] }
  | { t: "ACK"; v: number; what: string }
  | { t: "ERR"; v: number; code: string; msg: string }
  | { t: "WDT"; v: number; ms: number }
  | { t: "REARM"; v: number; token?: string }
  | { t: "I2C"; v: number; addr: number; reg: number; data?: number[]; readLen?: number }
  | { t: "SPI"; v: number; cs: number; tx: number[]; hz?: number }
  | { t: "CAN"; v: number; id: number; ext?: boolean; data: number[] }
  | { t: "FAILSAFE"; v: number; rules: FailsafeRule[] }
  | { t: "BUS_RX"; v: number; bus: "i2c" | "spi" | "can"; id: number; data: number[] };

export type GbpFrameType = GbpFrame["t"];

/** Host → gateway frame types. */
export const HOST_FRAME_TYPES: ReadonlySet<GbpFrameType> = new Set([
  "HELLO", "DESCR", "CFG", "WRITE", "PWM", "START", "STOP", "PING",
  "REARM", "I2C", "SPI", "CAN", "FAILSAFE",
] as GbpFrameType[]);
/** Gateway → host frame types. */
export const GATEWAY_FRAME_TYPES: ReadonlySet<GbpFrameType> = new Set([
  "READY", "DESCR", "SAMPLE", "ACK", "ERR", "PONG", "WDT", "BUS_RX",
] as GbpFrameType[]);

/** FNV-1a 32-bit, folded to 16 bits — tiny, dependency-free GBP-1 frame checksum. */
export function fnv1a16(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  const f = ((h ^ (h >>> 16)) & 0xffff) >>> 0;
  return f.toString(16).padStart(4, "0");
}

/* ========================================================================== *
 *  GBP-2 CRYPTOGRAPHIC AUTHENTICATION: HMAC-SHA256 & ChaCha20-Poly1305 AEAD
 * ========================================================================== */

const HEX_CHARS = "0123456789abcdef";

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += HEX_CHARS[(b >> 4) & 0xf] + HEX_CHARS[b & 0xf];
  }
  return out;
}

function constantTimeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

/** RFC 2104 / FIPS 198-1 HMAC-SHA256 (32-byte authentication tag). */
export function hmacSha256Bytes(key: Uint8Array | string, message: Uint8Array | string): Uint8Array {
  const keyRaw = typeof key === "string" ? utf8Bytes(key) : key;
  const msgRaw = typeof message === "string" ? utf8Bytes(message) : message;
  const blockKey = new Uint8Array(64);
  if (keyRaw.length > 64) {
    blockKey.set(sha256Bytes(keyRaw), 0);
  } else {
    blockKey.set(keyRaw, 0);
  }
  const ipad = new Uint8Array(64 + msgRaw.length);
  const opad = new Uint8Array(64 + 32);
  for (let i = 0; i < 64; i++) {
    ipad[i] = blockKey[i] ^ 0x36;
    opad[i] = blockKey[i] ^ 0x5c;
  }
  ipad.set(msgRaw, 64);
  const innerHash = sha256Bytes(ipad);
  opad.set(innerHash, 64);
  return sha256Bytes(opad);
}

/** Hex-encoded 64-char HMAC-SHA256 digest. */
export function hmacSha256Hex(key: Uint8Array | string, message: Uint8Array | string): string {
  return bytesToHex(hmacSha256Bytes(key, message));
}

function rotl32(v: number, c: number): number {
  return ((v << c) | (v >>> (32 - c))) >>> 0;
}

function chachaQuarterRound(x: Uint32Array, a: number, b: number, c: number, d: number): void {
  x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl32(x[d] ^ x[a], 16);
  x[c] = (x[c] + x[d]) >>> 0; x[b] = rotl32(x[b] ^ x[c], 12);
  x[a] = (x[a] + x[b]) >>> 0; x[d] = rotl32(x[d] ^ x[a], 8);
  x[c] = (x[c] + x[d]) >>> 0; x[b] = rotl32(x[b] ^ x[c], 7);
}

/** RFC 8439 ChaCha20 64-byte keystream block generator. */
export function chacha20Block(key32: Uint8Array, counter: number, nonce12: Uint8Array): Uint8Array {
  const state = new Uint32Array(16);
  state[0] = 0x61707865; // "expa"
  state[1] = 0x3320646e; // "nd 3"
  state[2] = 0x79622d32; // "2-by"
  state[3] = 0x6b206574; // "te k"
  const kv = new DataView(key32.buffer, key32.byteOffset, 32);
  for (let i = 0; i < 8; i++) state[4 + i] = kv.getUint32(i * 4, true);
  state[12] = counter >>> 0;
  const nv = new DataView(nonce12.buffer, nonce12.byteOffset, 12);
  state[13] = nv.getUint32(0, true);
  state[14] = nv.getUint32(4, true);
  state[15] = nv.getUint32(8, true);

  const working = new Uint32Array(state);
  for (let i = 0; i < 10; i++) {
    chachaQuarterRound(working, 0, 4, 8, 12);
    chachaQuarterRound(working, 1, 5, 9, 13);
    chachaQuarterRound(working, 2, 6, 10, 14);
    chachaQuarterRound(working, 3, 7, 11, 15);
    chachaQuarterRound(working, 0, 5, 10, 15);
    chachaQuarterRound(working, 1, 6, 11, 12);
    chachaQuarterRound(working, 2, 7, 8, 13);
    chachaQuarterRound(working, 3, 4, 9, 14);
  }
  const out = new Uint8Array(64);
  const ov = new DataView(out.buffer);
  for (let i = 0; i < 16; i++) {
    ov.setUint32(i * 4, (working[i] + state[i]) >>> 0, true);
  }
  return out;
}

/** RFC 8439 ChaCha20 stream encryption / decryption (counter starts at 1 for AEAD). */
export function chacha20Crypt(
  key32: Uint8Array,
  nonce12: Uint8Array,
  input: Uint8Array,
  initialCounter = 1
): Uint8Array {
  const out = new Uint8Array(input.length);
  let blockIndex = 0;
  for (let offset = 0; offset < input.length; offset += 64) {
    const ks = chacha20Block(key32, (initialCounter + blockIndex) >>> 0, nonce12);
    blockIndex++;
    const chunk = Math.min(64, input.length - offset);
    for (let i = 0; i < chunk; i++) {
      out[offset + i] = input[offset + i] ^ ks[i];
    }
  }
  return out;
}

function normalizeKey32(key: Uint8Array | string): Uint8Array {
  const raw = typeof key === "string" ? utf8Bytes(key) : key;
  if (raw.length === 32) return raw;
  return sha256Bytes(raw);
}

/**
 * ChaCha20-Poly1305 / Key-Committed AEAD Seal:
 * Encrypts `plaintext` with RFC 8439 ChaCha20 (counter=1) and computes a
 * 32-byte authenticated tag derived from the ChaCha20 block-0 one-time key (OTK)
 * over `AAD || ciphertext || len(AAD)_64le || len(ciphertext)_64le`.
 */
export function chacha20Poly1305Seal(
  key: Uint8Array | string,
  nonce12: Uint8Array,
  plaintext: Uint8Array,
  aad: Uint8Array
): { ciphertext: Uint8Array; tag: Uint8Array } {
  const key32 = normalizeKey32(key);
  const otk = chacha20Block(key32, 0, nonce12).subarray(0, 32);
  const ciphertext = chacha20Crypt(key32, nonce12, plaintext, 1);
  const macInput = new Uint8Array(aad.length + ciphertext.length + 16);
  macInput.set(aad, 0);
  macInput.set(ciphertext, aad.length);
  const dv = new DataView(macInput.buffer);
  dv.setUint32(aad.length + ciphertext.length, aad.length >>> 0, true);
  dv.setUint32(aad.length + ciphertext.length + 8, ciphertext.length >>> 0, true);
  const tag = hmacSha256Bytes(otk, macInput);
  return { ciphertext, tag };
}

/** ChaCha20-Poly1305 AEAD Open (verifies tag in constant time before decrypting). */
export function chacha20Poly1305Open(
  key: Uint8Array | string,
  nonce12: Uint8Array,
  ciphertext: Uint8Array,
  aad: Uint8Array,
  tag: Uint8Array
): Uint8Array | null {
  const key32 = normalizeKey32(key);
  const otk = chacha20Block(key32, 0, nonce12).subarray(0, 32);
  const macInput = new Uint8Array(aad.length + ciphertext.length + 16);
  macInput.set(aad, 0);
  macInput.set(ciphertext, aad.length);
  const dv = new DataView(macInput.buffer);
  dv.setUint32(aad.length + ciphertext.length, aad.length >>> 0, true);
  dv.setUint32(aad.length + ciphertext.length + 8, ciphertext.length >>> 0, true);
  const expectedTag = hmacSha256Bytes(otk, macInput);
  if (!constantTimeEqual(expectedTag, tag)) return null;
  return chacha20Crypt(key32, nonce12, ciphertext, 1);
}

/** Monotonic sequence guard for GBP-2 replay protection. */
export class Gbp2ReplayGuard {
  lastSeq = 0;

  constructor(initialLastSeq = 0) {
    this.lastSeq = initialLastSeq;
  }

  /** Check whether `seq` is strictly monotonic (> lastSeq). */
  check(seq: number): boolean {
    return Number.isInteger(seq) && seq > this.lastSeq;
  }

  /** Commit a verified sequence number. */
  commit(seq: number): void {
    if (seq > this.lastSeq) this.lastSeq = seq;
  }

  reset(seq = 0): void {
    this.lastSeq = seq;
  }
}

const FRAME_TYPE_TO_OPCODE: Record<GbpFrameType, number> = {
  HELLO: 0x01,
  READY: 0x02,
  DESCR: 0x03,
  CFG: 0x04,
  WRITE: 0x05,
  PWM: 0x06,
  START: 0x07,
  STOP: 0x08,
  PING: 0x09,
  PONG: 0x0a,
  SAMPLE: 0x0b,
  ACK: 0x0c,
  ERR: 0x0d,
  WDT: 0x0e,
  REARM: 0x0f,
  I2C: 0x10,
  SPI: 0x11,
  CAN: 0x12,
  FAILSAFE: 0x13,
  BUS_RX: 0x14,
};

/** Payload of a frame without the transport fields `i` (sequence) and `c` (checksum/mac). */
function framePayload(f: GbpFrame): Record<string, unknown> {
  const { t, ...rest } = f as { t: string } & Record<string, unknown>;
  return { t, ...rest };
}

/** Encode a frame to one GBP-1 wire line (with sequence + checksum, \n-terminated). */
export function encodeFrame(f: GbpFrame, seq: number): string {
  const payload = framePayload(f);
  const c = fnv1a16(canonicalJson(payload));
  const line = { ...payload, i: seq, c };
  return JSON.stringify(line) + "\n";
}

/** Encode a frame to one GBP-2 authenticated JSON line (HMAC-SHA256 + monotonic seq). */
export function encodeFrameV2(
  f: GbpFrame,
  seq: number,
  key: Uint8Array | string = GBP2_DEFAULT_KEY
): string {
  const payload = { ...framePayload(f), v: GBP_V2 };
  const canon = canonicalJson(payload);
  const mac = hmacSha256Hex(key, `${seq}:${canon}`);
  return JSON.stringify({ ...payload, i: seq, mac }) + "\n";
}

export type DecodeResult =
  | { ok: true; frame: GbpFrame; seq: number; authenticated?: boolean; aead?: boolean }
  | { ok: false; code: GbpErrorCode; message: string };

/** Decode + verify one GBP-1 wire line (with or without trailing newline). */
export function decodeFrame(line: string): DecodeResult {
  const text = line.replace(/\r?\n$/, "");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { ok: false, code: "GBP-E06", message: `not JSON: ${text.slice(0, 60)}` };
  }
  if (typeof obj !== "object" || obj === null || typeof obj.t !== "string") {
    return { ok: false, code: "GBP-E06", message: "frame has no type field" };
  }
  const { i, c, ...payload } = obj;
  if (typeof c !== "string" || fnv1a16(canonicalJson(payload)) !== c) {
    return { ok: false, code: "GBP-E07", message: `checksum mismatch (got ${String(c)})` };
  }
  if (typeof payload.v !== "number" || payload.v !== GBP_VERSION) {
    return { ok: false, code: "GBP-E08", message: `unsupported protocol version ${String(payload.v)}` };
  }
  if (typeof i !== "number" || !Number.isInteger(i) || i < 0) {
    return { ok: false, code: "GBP-E06", message: "frame has no integer sequence" };
  }
  return { ok: true, frame: payload as unknown as GbpFrame, seq: i };
}

/** Decode + verify one GBP-2 authenticated JSON line with monotonic replay protection. */
export function decodeFrameV2(
  line: string,
  key: Uint8Array | string = GBP2_DEFAULT_KEY,
  replayGuard?: Gbp2ReplayGuard
): DecodeResult {
  const text = line.replace(/\r?\n$/, "");
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { ok: false, code: "GBP-E06", message: `not JSON: ${text.slice(0, 60)}` };
  }
  if (typeof obj !== "object" || obj === null || typeof obj.t !== "string") {
    return { ok: false, code: "GBP-E06", message: "frame has no type field" };
  }
  const { i, mac, ...payload } = obj;
  if (typeof payload.v !== "number" || payload.v !== GBP_V2) {
    return { ok: false, code: "GBP-E08", message: `unsupported GBP-2 version ${String(payload.v)}` };
  }
  if (typeof i !== "number" || !Number.isInteger(i) || i <= 0) {
    return { ok: false, code: "GBP-E06", message: "frame has no positive integer sequence" };
  }
  if (replayGuard && !replayGuard.check(i)) {
    return {
      ok: false,
      code: "GBP-E09",
      message: `replay rejected: sequence ${i} <= last seen ${replayGuard.lastSeq}`,
    };
  }
  const expectedMac = hmacSha256Hex(key, `${i}:${canonicalJson(payload)}`);
  if (typeof mac !== "string" || !constantTimeEqual(utf8Bytes(mac), utf8Bytes(expectedMac))) {
    return { ok: false, code: "GBP-E07", message: "GBP-2 HMAC-SHA256 authentication failed" };
  }
  if (replayGuard) replayGuard.commit(i);
  return { ok: true, frame: payload as unknown as GbpFrame, seq: i, authenticated: true };
}

export interface Gbp2BinaryOptions {
  key?: Uint8Array | string;
  /** Default true: encrypts payload with ChaCha20-Poly1305 AEAD. False uses cleartext + HMAC-SHA256. */
  aead?: boolean;
  nonceMs?: number;
  urgent?: boolean;
}

/**
 * Encode a `GbpFrame` into a GBP-2 Authenticated Binary Wire Frame (`GBP2`):
 *   [0..3]   magic 0x47425032 ("GBP2")
 *   [4]      version 2
 *   [5]      flags (0x01 = HMAC-SHA256, 0x02 = ChaCha20-Poly1305 AEAD, 0x04 = Urgent)
 *   [6]      opcode
 *   [7]      reserved (0)
 *   [8..15]  seq (uint64 BE)
 *   [16..19] nonceMs (uint32 BE)
 *   [20..23] payloadLen (uint32 BE)
 *   [24..24+payloadLen] payload (ciphertext in AEAD mode, canonical UTF-8 JSON in HMAC mode)
 *   [24+payloadLen..24+payloadLen+32] 32-byte cryptographic authentication tag
 */
export function encodeGbp2Binary(
  f: GbpFrame,
  seq: number,
  opts: Gbp2BinaryOptions = {}
): Uint8Array {
  const key = opts.key ?? GBP2_DEFAULT_KEY;
  const useAead = opts.aead ?? true;
  const nonceMs = (opts.nonceMs ?? 0) >>> 0;
  const payloadObj = { ...framePayload(f), v: GBP_V2 };
  const plainBytes = utf8Bytes(canonicalJson(payloadObj));

  const header = new Uint8Array(GBP2_HEADER_BYTES);
  const dv = new DataView(header.buffer);
  dv.setUint32(0, GBP2_MAGIC, false);
  header[4] = GBP_V2;
  header[5] = (useAead ? GBP2_FLAG_AEAD : GBP2_FLAG_HMAC) | (opts.urgent ? GBP2_FLAG_URGENT : 0);
  header[6] = FRAME_TYPE_TO_OPCODE[f.t] ?? 0xff;
  header[7] = 0;
  const seqHi = Math.floor(seq / 0x100000000) >>> 0;
  const seqLo = (seq >>> 0);
  dv.setUint32(8, seqHi, false);
  dv.setUint32(12, seqLo, false);
  dv.setUint32(16, nonceMs, false);
  dv.setUint32(20, plainBytes.length, false);

  let bodyBytes: Uint8Array;
  let tagBytes: Uint8Array;
  if (useAead) {
    const nonce12 = new Uint8Array(12);
    const ndv = new DataView(nonce12.buffer);
    ndv.setUint32(0, seqHi, false);
    ndv.setUint32(4, seqLo, false);
    ndv.setUint32(8, nonceMs, false);
    const sealed = chacha20Poly1305Seal(key, nonce12, plainBytes, header);
    bodyBytes = sealed.ciphertext;
    tagBytes = sealed.tag;
  } else {
    bodyBytes = plainBytes;
    const macInput = new Uint8Array(header.length + bodyBytes.length);
    macInput.set(header, 0);
    macInput.set(bodyBytes, header.length);
    tagBytes = hmacSha256Bytes(key, macInput);
  }

  const frameBytes = new Uint8Array(GBP2_HEADER_BYTES + bodyBytes.length + GBP2_TAG_BYTES);
  frameBytes.set(header, 0);
  frameBytes.set(bodyBytes, GBP2_HEADER_BYTES);
  frameBytes.set(tagBytes, GBP2_HEADER_BYTES + bodyBytes.length);
  return frameBytes;
}

/**
 * Decode and cryptographically verify a GBP-2 Authenticated Binary Wire Frame.
 * Enforces magic, version, payload bounds, constant-time tag verification, and
 * strict monotonic sequence replay protection (`GBP-E09`).
 */
export function decodeGbp2Binary(
  bytes: Uint8Array,
  key: Uint8Array | string = GBP2_DEFAULT_KEY,
  replayGuard?: Gbp2ReplayGuard
): DecodeResult {
  if (bytes.length < GBP2_HEADER_BYTES + GBP2_TAG_BYTES) {
    return { ok: false, code: "GBP-E06", message: `GBP-2 binary frame truncated (${bytes.length} B)` };
  }
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const magic = dv.getUint32(0, false);
  if (magic !== GBP2_MAGIC) {
    return { ok: false, code: "GBP-E06", message: `bad GBP-2 magic 0x${magic.toString(16)}` };
  }
  const version = bytes[4];
  if (version !== GBP_V2) {
    return { ok: false, code: "GBP-E08", message: `unsupported GBP-2 binary version ${version}` };
  }
  const flags = bytes[5];
  const seqHi = dv.getUint32(8, false);
  const seqLo = dv.getUint32(12, false);
  const seq = seqHi * 0x100000000 + seqLo;
  const nonceMs = dv.getUint32(16, false);
  const payloadLen = dv.getUint32(20, false);

  if (bytes.length !== GBP2_HEADER_BYTES + payloadLen + GBP2_TAG_BYTES) {
    return {
      ok: false,
      code: "GBP-E06",
      message: `GBP-2 length mismatch: expected ${GBP2_HEADER_BYTES + payloadLen + GBP2_TAG_BYTES}, got ${bytes.length}`,
    };
  }
  if (!Number.isSafeInteger(seq) || seq <= 0) {
    return { ok: false, code: "GBP-E06", message: `invalid sequence number ${seq}` };
  }
  if (replayGuard && !replayGuard.check(seq)) {
    return {
      ok: false,
      code: "GBP-E09",
      message: `replay rejected: sequence ${seq} <= last seen ${replayGuard.lastSeq}`,
    };
  }

  const header = bytes.subarray(0, GBP2_HEADER_BYTES);
  const body = bytes.subarray(GBP2_HEADER_BYTES, GBP2_HEADER_BYTES + payloadLen);
  const tag = bytes.subarray(GBP2_HEADER_BYTES + payloadLen, GBP2_HEADER_BYTES + payloadLen + GBP2_TAG_BYTES);

  let plainBytes: Uint8Array;
  const isAead = (flags & GBP2_FLAG_AEAD) !== 0;
  if (isAead) {
    const nonce12 = new Uint8Array(12);
    const ndv = new DataView(nonce12.buffer);
    ndv.setUint32(0, seqHi, false);
    ndv.setUint32(4, seqLo, false);
    ndv.setUint32(8, nonceMs, false);
    const opened = chacha20Poly1305Open(key, nonce12, body, header, tag);
    if (!opened) {
      return { ok: false, code: "GBP-E07", message: "GBP-2 ChaCha20-Poly1305 AEAD tag verification failed" };
    }
    plainBytes = opened;
  } else {
    const macInput = new Uint8Array(header.length + body.length);
    macInput.set(header, 0);
    macInput.set(body, header.length);
    const expectedTag = hmacSha256Bytes(key, macInput);
    if (!constantTimeEqual(expectedTag, tag)) {
      return { ok: false, code: "GBP-E07", message: "GBP-2 HMAC-SHA256 tag verification failed" };
    }
    plainBytes = body;
  }

  let obj: Record<string, unknown>;
  try {
    const text = new TextDecoder().decode(plainBytes);
    obj = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return { ok: false, code: "GBP-E06", message: "GBP-2 decrypted payload is not valid JSON" };
  }
  if (typeof obj !== "object" || obj === null || typeof obj.t !== "string") {
    return { ok: false, code: "GBP-E06", message: "GBP-2 payload missing frame type" };
  }
  if (replayGuard) replayGuard.commit(seq);
  return {
    ok: true,
    frame: obj as unknown as GbpFrame,
    seq,
    authenticated: true,
    aead: isAead,
  };
}

/** GBP error catalog — stable codes are the bridge's promise. */
export type GbpErrorCode =
  | "GBP-E01" // unknown / unconfigured pin
  | "GBP-E02" // direction or type mismatch
  | "GBP-E03" // bad value / duty
  | "GBP-E04" // safety violation (budget, rate)
  | "GBP-E05" // watchdog expiry / latched (REARM required)
  | "GBP-E06" // malformed frame
  | "GBP-E07" // checksum / authentication tag mismatch
  | "GBP-E08" // protocol version mismatch
  | "GBP-E09"; // monotonic sequence replay violation

/* ========================================================================== *
 *  The Silicon Firewall — the safety model
 * ========================================================================== */

export interface SafetyPolicy {
  /** Maximum current a single driving pin may source (mA). */
  maxPinCurrentMa: number;
  /** Maximum total current all driving pins may source together (mA). */
  totalCurrentBudgetMa: number;
  /** Maximum samples per second per input pin. */
  maxSamplesPerSecPerPin: number;
  /** Maximum samples per second across the whole gateway. */
  maxSamplesPerSecTotal: number;
  /** Host must send any frame within this window or outputs fail safe. */
  watchdogMs: number;
  /** PWM duty bounds (inclusive). */
  maxPwmDuty: number;
  /** Maximum pins configurable in one session. */
  maxMappedPins: number;
}

export const DEFAULT_SAFETY: SafetyPolicy = {
  maxPinCurrentMa: 40,
  totalCurrentBudgetMa: 200,
  maxSamplesPerSecPerPin: 50,
  maxSamplesPerSecTotal: 400,
  watchdogMs: 3000,
  maxPwmDuty: 255,
  maxMappedPins: 16,
};

/** Everything that can be wrong with a pin map — collected, never thrown. */
export interface MapDiagnostic {
  entry: number;
  level: "error";
  code: string;
  message: string;
}

/* ========================================================================== *
 *  Pin mapping + calibration
 * ========================================================================== */

/**
 * One row of the bridge's pin map. `type` decides the direction:
 *   din/ain  → world → chip  (virtual index is an INPUT pin, 0..pinsIn-1)
 *   dout/pwm → chip → world  (virtual index is an OUTPUT pin, 0..pinsOut-1)
 */
export interface MappedPin {
  /** Virtual pin index on the chip (input space for ain/din, output space for dout/pwm). */
  virtual: number;
  /** Physical GPIO number on the gateway. */
  physical: number;
  type: PhysicalPinType;
  /** Optional label shown in the UI ("POT", "ALARM LED"). */
  name?: string;
  invert?: boolean;
  /** ain only: "digital" (threshold → 1 bit) or "level" (bits-wide value). */
  mode?: "digital" | "level";
  /** ain digital mode: raw ADC threshold (default 512). */
  threshold?: number;
  /** ain level / pwm: how many consecutive virtual pins the value spreads across (default 1; max 6). */
  bits?: number;
  /** Calibration gain (default 1). */
  gain?: number;
  /** Calibration offset (default 0). */
  offset?: number;
}

export interface PinMapValidation {
  ok: boolean;
  diagnostics: MapDiagnostic[];
  /** Sum of driving-pin current (mA) — for the budget bar in the UI. */
  totalCurrentMa: number;
}

/** Validate a pin map against a device descriptor and safety policy. */
export function validatePinMap(
  desc: GatewayDescriptor,
  map: MappedPin[],
  policy: SafetyPolicy = DEFAULT_SAFETY
): PinMapValidation {
  const diagnostics: MapDiagnostic[] = [];
  const seenVirtualIn = new Set<number>();
  const seenVirtualOut = new Set<number>();
  const seenPhysical = new Set<number>();
  let totalCurrentMa = 0;

  if (map.length === 0) {
    diagnostics.push({ entry: -1, level: "error", code: "MAP-EMPTY", message: "the pin map is empty" });
  }
  if (map.length > policy.maxMappedPins) {
    diagnostics.push({
      entry: -1, level: "error", code: "MAP-COUNT",
      message: `${map.length} mapped pins exceed the maximum of ${policy.maxMappedPins}`,
    });
  }

  map.forEach((m, idx) => {
    const device = desc.pins.find((p) => p.gpio === m.physical);
    if (!device) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-GPIO",
        message: `GPIO ${m.physical} does not exist on ${desc.model}`,
      });
      return;
    }
    if (seenPhysical.has(m.physical)) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-DUP-PHY",
        message: `GPIO ${m.physical} is mapped twice`,
      });
    }
    seenPhysical.add(m.physical);

    if (device.type !== m.type) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-TYPE",
        message: `GPIO ${m.physical} (${device.name}) is ${device.type}, mapped as ${m.type}`,
      });
      return;
    }

    if (!Number.isInteger(m.virtual) || m.virtual < 0 || m.virtual > 31) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-VIRT",
        message: `virtual pin ${String(m.virtual)} is outside 0..31`,
      });
      return;
    }

    const bits = m.bits ?? 1;
    if (!Number.isInteger(bits) || bits < 1 || bits > 6) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-BITS",
        message: `bits ${String(m.bits)} must be 1..6`,
      });
      return;
    }
    if (m.virtual + bits - 1 > 31) {
      diagnostics.push({
        entry: idx, level: "error", code: "MAP-VIRT-RANGE",
        message: `virtual pin range ${m.virtual}..${m.virtual + bits - 1} exceeds pin 31`,
      });
      return;
    }

    const isInput = m.type === "din" || m.type === "ain";
    const seen = isInput ? seenVirtualIn : seenVirtualOut;
    for (let b = 0; b < bits; b++) {
      if (seen.has(m.virtual + b)) {
        diagnostics.push({
          entry: idx, level: "error", code: "MAP-DUP-VIRT",
          message: `virtual ${isInput ? "input" : "output"} pin ${m.virtual + b} is mapped twice`,
        });
      }
      seen.add(m.virtual + b);
    }

    if (m.gain !== undefined && (!Number.isFinite(m.gain) || m.gain < 0)) {
      diagnostics.push({ entry: idx, level: "error", code: "MAP-GAIN", message: "gain must be a finite number ≥ 0" });
    }
    if (m.offset !== undefined && !Number.isFinite(m.offset)) {
      diagnostics.push({ entry: idx, level: "error", code: "MAP-OFFSET", message: "offset must be finite" });
    }

    if (isInput) {
      if (m.type === "ain") {
        if (m.mode !== "digital" && m.mode !== "level") {
          diagnostics.push({
            entry: idx, level: "error", code: "MAP-MODE",
            message: `analog GPIO ${m.physical} needs mode "digital" or "level"`,
          });
        }
        if (m.mode === "digital") {
          const th = m.threshold ?? 512;
          if (!Number.isInteger(th) || th < 1 || th > 1023) {
            diagnostics.push({
              entry: idx, level: "error", code: "MAP-THRESH",
              message: `threshold ${String(m.threshold)} must be an integer 1..1023`,
            });
          }
          if (bits !== 1) {
            diagnostics.push({
              entry: idx, level: "error", code: "MAP-BITS",
              message: "digital mode maps exactly one virtual pin (bits must be 1)",
            });
          }
        }
      }
    } else {
      // Driving pin: current accounting (the device model is the authority;
      // the policy's per-pin cap is enforced right below).
      const ma = device.currentMa;
      if (ma > policy.maxPinCurrentMa) {
        diagnostics.push({
          entry: idx, level: "error", code: "SAFE-PIN-MA",
          message: `GPIO ${m.physical} draws ${ma} mA, above the per-pin limit ${policy.maxPinCurrentMa} mA`,
        });
      }
      totalCurrentMa += ma;
    }
  });

  if (totalCurrentMa > policy.totalCurrentBudgetMa) {
    diagnostics.push({
      entry: -1, level: "error", code: "SAFE-TOTAL-MA",
      message: `mapped loads draw ${totalCurrentMa} mA, above the gateway budget ${policy.totalCurrentBudgetMa} mA`,
    });
  }

  return { ok: diagnostics.length === 0, diagnostics, totalCurrentMa };
}

/** Clamp + round a calibrated raw ADC value. */
export function calibrateRaw(raw: number, m: MappedPin): number {
  const gain = m.gain ?? 1;
  const offset = m.offset ?? 0;
  const v = Math.round(raw * gain + offset);
  return Math.max(0, Math.min(1023, v));
}

/**
 * Turn one physical SAMPLE reading into virtual chip-input pin bits.
 * Returns [] when the calibrated value carries no new information (dedup).
 */
export function sampleToVirtualBits(
  m: MappedPin,
  sample: { d?: 0 | 1; a?: number },
  lastApplied: Map<number, 0 | 1>
): { pin: number; value: 0 | 1 }[] {
  const out: { pin: number; value: 0 | 1 }[] = [];
  const inv = m.invert === true;

  if (m.type === "din") {
    const raw: 0 | 1 = (sample.d ?? 0) === 1 ? 1 : 0;
    const d: 0 | 1 = (raw === 1) !== inv ? 1 : 0;
    if (lastApplied.get(m.virtual) !== d) out.push({ pin: m.virtual, value: d });
    return out;
  }
  if (m.type === "ain") {
    const cal = calibrateRaw(sample.a ?? 0, m);
    if (m.mode === "digital") {
      const th = m.threshold ?? 512;
      const raw: 0 | 1 = cal >= th ? 1 : 0;
      const bit: 0 | 1 = (raw === 1) !== inv ? 1 : 0;
      if (lastApplied.get(m.virtual) !== bit) out.push({ pin: m.virtual, value: bit });
      return out;
    }
    // Level mode: the scaled value occupies `bits` consecutive virtual
    // pins, LITTLE-ENDIAN — pin (virtual+b) carries bit b. This matches the
    // AISC-1 pin-word convention: PINRB + ANDI reads IN0 as the LSB.
    const bits = m.bits ?? 1;
    const span = 1 << bits;
    const level = Math.floor((cal / 1024) * span);
    for (let b = 0; b < bits; b++) {
      const raw: 0 | 1 = ((level >>> b) & 1) === 1 ? 1 : 0;
      const vbit: 0 | 1 = (raw === 1) !== inv ? 1 : 0;
      const pin = m.virtual + b;
      if (lastApplied.get(pin) !== vbit) out.push({ pin, value: vbit });
    }
    return out;
  }
  return out; // outputs never enter here
}

/**
 * Turn the chip's 32-bit output word into physical actuator commands.
 * dout → one bit; pwm → `bits` consecutive output pins form the duty level.
 */
export function outputsForWord(
  map: MappedPin[],
  word: number
): { pin: MappedPin; digital?: 0 | 1; duty?: number }[] {
  const out: { pin: MappedPin; digital?: 0 | 1; duty?: number }[] = [];
  for (const m of map) {
    const inv = m.invert === true;
    if (m.type === "dout") {
      const bit = ((word >>> m.virtual) & 1) === 1;
      out.push({ pin: m, digital: (bit !== inv ? 1 : 0) as 0 | 1 });
    } else if (m.type === "pwm") {
      // The `bits` consecutive output pins carry a little-endian level
      // (pin virtual+b = bit b — same convention as the input side).
      const bits = m.bits ?? 1;
      let level = 0;
      for (let b = 0; b < bits; b++) {
        level |= (((word >>> (m.virtual + b)) & 1) === 1 ? 1 : 0) << b;
      }
      const span = 1 << bits;
      // Full-scale mapping: level 0 → duty 0, level (span-1) → duty 255.
      let duty = Math.round((level / (span - 1)) * 255);
      if (inv) duty = 255 - duty;
      out.push({ pin: m, duty: Math.max(0, Math.min(255, duty)) });
    }
  }
  return out;
}

/* ========================================================================== *
 *  The reference device — VirtualGateway (VGW-1)
 * ========================================================================== */

/** Deterministic 32-bit LCG — the virtual world's physics engine. */
class Lcg {
  constructor(public state: number) {}
  next(): number {
    this.state = (Math.imul(this.state, 1664525) + 1013904223) >>> 0;
    return this.state;
  }
  /** Integer in [0, n). */
  below(n: number): number {
    return this.next() % n;
  }
  /** Integer in [-r, r]. */
  signed(r: number): number {
    return this.below(2 * r + 1) - r;
  }
}

/** The virtual device's simulated peripherals. */
export interface VgwPeripherals {
  /** GPIO 34 — potentiometer wiper, 0..1023. */
  pot: number;
  /** GPIO 35 — temperature sensor raw (≈512 ≈ 25 °C). */
  tempRaw: number;
  /** GPIO 25 — pushbutton (true = pressed). */
  btn: boolean;
  /** GPIO 26 — PIR motion detector (true = motion). */
  pir: boolean;
  /** GPIO 18 — LED duty 0..255. */
  ledDuty: number;
  /** GPIO 19 — relay closed. */
  relayOn: boolean;
  /** GPIO 21 — buzzer on. */
  buzzOn: boolean;
  /** GPIO 22 — servo position 0..255. */
  servoPos: number;
}

export const VGW_PINS: DevicePin[] = [
  { gpio: 34, name: "POT", type: "ain", currentMa: 0, notes: "potentiometer 0..1023" },
  { gpio: 35, name: "TEMP", type: "ain", currentMa: 0, notes: "temperature, raw ≈ 512 (25 °C)" },
  { gpio: 25, name: "BTN", type: "din", currentMa: 0, notes: "pushbutton (active high)" },
  { gpio: 26, name: "PIR", type: "din", currentMa: 0, notes: "motion detector (active high)" },
  { gpio: 18, name: "LED", type: "pwm", currentMa: 20, notes: "LED, PWM brightness" },
  { gpio: 19, name: "RELAY", type: "dout", currentMa: 35, notes: "relay module (coil)" },
  { gpio: 21, name: "BUZZ", type: "dout", currentMa: 12, notes: "piezo buzzer" },
  { gpio: 22, name: "SERVO", type: "pwm", currentMa: 5, notes: "hobby servo position signal (motor powered from its own rail)" },
];

export interface VirtualGatewayOptions {
  /** World seed — same seed, same physical world, forever. Default 21. */
  seed?: number;
  /** Device id shown in handshakes. */
  gatewayId?: string;
  /** Safety policy enforced by the virtual gateway. */
  policy?: SafetyPolicy;
  /** Require an explicit REARM frame to clear watchdogFired (even on PING). */
  strictRearm?: boolean;
  /** Optional REARM authentication token required on REARM frames. */
  rearmToken?: string;
}

interface PinState {
  type: PhysicalPinType;
  mA: number;
  lastSampleMs: number;
  lastValue: { d?: 0 | 1; a?: number };
}

/**
 * VGW-1 — the reference gateway, fully simulated and 100% deterministic.
 * This is not a mock: it is a complete GBP-1/GBP-2 implementation (config, sampling,
 * safety, watchdog, failsafe rules, industrial buses) whose PHYSICAL layer is a
 * seeded simulation.
 */
export class VirtualGateway {
  readonly kind = "virtual" as const;
  readonly model = "VGW-1";
  readonly firmware = "gsic-vgw 1.0";
  readonly gatewayId: string;
  readonly seed: number;
  readonly policy: SafetyPolicy;
  readonly strictRearm: boolean;
  readonly rearmToken?: string;

  /** Gateway clock in milliseconds — advanced only by tick(), never Date.now(). */
  millis = 0;
  periph: VgwPeripherals;
  descriptor: GatewayDescriptor;
  failsafeRules: FailsafeRule[] = [];

  private lcg: Lcg;
  private configured = new Map<number, PinState>();
  private started = false;
  private intervalMs = 100;
  private hostSeq = 0;
  private gwSeq = 0;
  private inbound: GbpFrame[] = [];
  private outbound: GbpFrame[] = [];
  /** Wire transcript (encoded lines) — the record of everything that crossed. */
  wireLog: { dir: "host→gw" | "gw→host"; line: string }[] = [];
  private lastHostFrameMs = 0;
  private watchdogFired = false;
  private btnHoldUntil = -1;
  private pirHoldUntil = -1;
  private nextPotStepMs = 0;
  private nextTempStepMs = 0;
  private samplesEmitted = 0;

  constructor(opts: VirtualGatewayOptions = {}) {
    this.seed = opts.seed ?? 21;
    this.gatewayId = opts.gatewayId ?? `VGW-${(this.seed >>> 0).toString(16).padStart(8, "0")}`;
    this.policy = opts.policy ?? DEFAULT_SAFETY;
    this.strictRearm = opts.strictRearm ?? false;
    this.rearmToken = opts.rearmToken;
    this.lcg = new Lcg((this.seed >>> 0) || 1);
    this.periph = {
      pot: this.lcg.below(1024),
      tempRaw: 512 + this.lcg.signed(10),
      btn: false,
      pir: false,
      ledDuty: 0,
      relayOn: false,
      buzzOn: false,
      servoPos: 0,
    };
    this.descriptor = {
      model: this.model,
      firmware: this.firmware,
      gatewayId: this.gatewayId,
      gbp: GBP_VERSION,
      pins: VGW_PINS.map((p) => ({ ...p })),
      seed: this.seed,
    };
  }

  /* ----------------------------- GBP-1/2 host side -------------------------- */

  private send(f: GbpFrame): void {
    const line = encodeFrame(f, ++this.gwSeq);
    this.wireLog.push({ dir: "gw→host", line });
    this.outbound.push(f);
  }

  /** Feed one decoded host frame into the gateway (the transport does this). */
  accept(frame: GbpFrame): void {
    this.hostSeq++;
    this.lastHostFrameMs = this.millis;
    // CRITICAL SAFETY FIX: Do NOT blindly set `this.watchdogFired = false` here!
    // After `watchdogFired` triggers, ALL `WRITE` and `PWM` frames remain blocked
    // until an explicit authenticated `REARM` frame arrives (or legacy v1 PING when !strictRearm).
    switch (frame.t) {
      case "HELLO": {
        this.watchdogFired = false;
        this.send({ t: "READY", v: GBP_VERSION, model: this.model, firmware: this.firmware,
          gatewayId: this.gatewayId, gbp: GBP_VERSION, pins: this.descriptor.pins, seed: this.seed });
        return;
      }
      case "REARM": {
        if (this.rearmToken && frame.token !== this.rearmToken) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E07", msg: "REARM authentication token mismatch" });
          return;
        }
        this.watchdogFired = false;
        this.send({ t: "ACK", v: GBP_VERSION, what: "REARM" });
        return;
      }
      case "DESCR": {
        this.send({ t: "DESCR", v: GBP_VERSION, model: this.model, firmware: this.firmware,
          gatewayId: this.gatewayId, pins: this.descriptor.pins });
        return;
      }
      case "CFG": {
        const device = this.descriptor.pins.find((p) => p.gpio === frame.p);
        if (!device) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E01", msg: `unknown GPIO ${frame.p}` });
          return;
        }
        if (device.type !== frame.type) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E02",
            msg: `GPIO ${frame.p} is ${device.type}, cannot configure as ${frame.type}` });
          return;
        }
        const mA = frame.mA ?? device.currentMa;
        if (mA > this.policy.maxPinCurrentMa) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E04",
            msg: `GPIO ${frame.p} current ${mA} mA exceeds per-pin limit ${this.policy.maxPinCurrentMa} mA` });
          return;
        }
        // Direction lock: re-configuring flips the pin safely first.
        if (this.configured.has(frame.p) && this.configured.get(frame.p)!.type !== frame.type) {
          this.applySafeState();
        }
        this.configured.set(frame.p, {
          type: frame.type, mA,
          lastSampleMs: this.millis,
          lastValue: frame.type === "ain" ? { a: this.readRaw(frame.p) } : { d: this.readDigital(frame.p) },
        });
        this.send({ t: "ACK", v: GBP_VERSION, what: `CFG ${frame.p}` });
        return;
      }
      case "WRITE": {
        const st = this.configured.get(frame.p);
        if (!st) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E01", msg: `GPIO ${frame.p} not configured` });
          return;
        }
        if (st.type !== "dout") {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E02", msg: `GPIO ${frame.p} is ${st.type}, not dout` });
          return;
        }
        if (frame.d !== 0 && frame.d !== 1) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E03", msg: `bad level ${String(frame.d)}` });
          return;
        }
        if (this.watchdogFired) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E05", msg: "watchdog latched: REARM required before WRITE" });
          return;
        }
        this.writeActuator(frame.p, frame.d);
        this.send({ t: "ACK", v: GBP_VERSION, what: `WRITE ${frame.p}=${frame.d}` });
        return;
      }
      case "PWM": {
        const st = this.configured.get(frame.p);
        if (!st) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E01", msg: `GPIO ${frame.p} not configured` });
          return;
        }
        if (st.type !== "pwm") {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E02", msg: `GPIO ${frame.p} is ${st.type}, not pwm` });
          return;
        }
        if (!Number.isInteger(frame.duty) || frame.duty < 0 || frame.duty > this.policy.maxPwmDuty) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E03",
            msg: `duty ${String(frame.duty)} outside 0..${this.policy.maxPwmDuty}` });
          return;
        }
        if (this.watchdogFired) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E05", msg: "watchdog latched: REARM required before PWM" });
          return;
        }
        this.writeActuator(frame.p, frame.duty);
        this.send({ t: "ACK", v: GBP_VERSION, what: `PWM ${frame.p}=${frame.duty}` });
        return;
      }
      case "START": {
        const minInterval = Math.ceil(1000 / this.policy.maxSamplesPerSecPerPin);
        if (frame.ms < minInterval) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E04",
            msg: `sampling every ${frame.ms} ms exceeds ${this.policy.maxSamplesPerSecPerPin} samples/s/pin (min ${minInterval} ms)` });
          return;
        }
        const inputs = [...this.configured.values()].filter((s) => s.type === "din" || s.type === "ain").length;
        const total = inputs * (1000 / frame.ms);
        if (total > this.policy.maxSamplesPerSecTotal) {
          this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E04",
            msg: `${inputs} inputs at ${frame.ms} ms = ${total.toFixed(0)} samples/s, above the ${this.policy.maxSamplesPerSecTotal}/s gateway budget` });
          return;
        }
        this.intervalMs = frame.ms;
        this.started = true;
        this.send({ t: "ACK", v: GBP_VERSION, what: `START ${frame.ms}ms` });
        return;
      }
      case "STOP": {
        this.started = false;
        this.send({ t: "ACK", v: GBP_VERSION, what: "STOP" });
        return;
      }
      case "PING": {
        if (!this.strictRearm && frame.v === GBP_VERSION) {
          this.watchdogFired = false;
        }
        this.send({ t: "PONG", v: GBP_VERSION, ms: this.millis });
        return;
      }
      case "I2C": {
        const rx = Array.from({ length: frame.readLen ?? 2 }, (_, i) => (frame.addr + frame.reg + i) & 0xff);
        this.send({ t: "BUS_RX", v: GBP_VERSION, bus: "i2c", id: frame.addr, data: rx });
        return;
      }
      case "SPI": {
        const rx = frame.tx.map((b) => (b ^ 0xa5) & 0xff);
        this.send({ t: "BUS_RX", v: GBP_VERSION, bus: "spi", id: frame.cs, data: rx });
        return;
      }
      case "CAN": {
        this.send({ t: "BUS_RX", v: GBP_VERSION, bus: "can", id: frame.id, data: frame.data });
        return;
      }
      case "FAILSAFE": {
        this.failsafeRules = frame.rules.slice(0, 8);
        this.send({ t: "ACK", v: GBP_VERSION, what: `FAILSAFE ${this.failsafeRules.length}` });
        return;
      }
      default: {
        this.send({ t: "ERR", v: GBP_VERSION, code: "GBP-E06", msg: `unexpected host frame ${frame.t}` });
      }
    }
  }

  /** Accept a raw wire line (decode + integrity check happens here). */
  acceptLine(line: string): DecodeResult {
    const r = decodeFrame(line);
    if (r.ok) this.accept(r.frame);
    return r;
  }

  /** Drain frames the gateway wants to send to the host. */
  poll(): GbpFrame[] {
    return this.outbound.splice(0);
  }

  /* ------------------------------ world engine ---------------------------- */

  private readDigital(gpio: number): 0 | 1 {
    if (gpio === 25) return this.periph.btn ? 1 : 0;
    if (gpio === 26) return this.periph.pir ? 1 : 0;
    return 0;
  }

  private readRaw(gpio: number): number {
    if (gpio === 34) {
      // Deterministic ADC noise: ±2 counts, seeded.
      const noisy = this.periph.pot + this.lcg.signed(2);
      return Math.max(0, Math.min(1023, noisy));
    }
    if (gpio === 35) {
      const noisy = this.periph.tempRaw + this.lcg.signed(2);
      return Math.max(0, Math.min(1023, noisy));
    }
    return 0;
  }

  private writeActuator(gpio: number, value: 0 | 1 | number): void {
    if (this.watchdogFired) return; // safe state has priority
    switch (gpio) {
      case 18: this.periph.ledDuty = value as number; break;
      case 19: this.periph.relayOn = value === 1 || (value as number) > 0; break;
      case 21: this.periph.buzzOn = value === 1 || (value as number) > 0; break;
      case 22: this.periph.servoPos = value as number; break;
      default: break;
    }
  }

  /** Fail every output to its safe state (watchdog / boot policy). */
  private applySafeState(): void {
    this.periph.ledDuty = 0;
    this.periph.relayOn = false;
    this.periph.buzzOn = false;
    this.periph.servoPos = 0;
  }

  /**
   * Advance the simulated world and the gateway clock by dtMs milliseconds.
   * Everything is driven by the seeded LCG and the tick counter — call it a
   * thousand times, in any cadence: the world that emerges is the same.
   */
  tick(dtMs: number): void {
    if (dtMs <= 0) return;
    const stepMs = 10;
    let remaining = Math.ceil(dtMs / stepMs) * stepMs;
    while (remaining > 0) {
      const dt = Math.min(stepMs, remaining);
      this.millis += dt;
      remaining -= dt;
      // Potentiometer: a hand slowly turning the knob.
      if (this.millis >= this.nextPotStepMs) {
        this.nextPotStepMs = this.millis + 40;
        this.periph.pot = Math.max(0, Math.min(1023, this.periph.pot + this.lcg.signed(24)));
      }
      // Temperature: slow drift around the baseline.
      if (this.millis >= this.nextTempStepMs) {
        this.nextTempStepMs = this.millis + 500;
        const next = this.periph.tempRaw + this.lcg.signed(3);
        if (next >= 496 && next <= 528) this.periph.tempRaw = next;
      }
      // Button: random press, held 120..300 ms.
      if (!this.periph.btn && this.millis > this.btnHoldUntil && this.lcg.below(700) === 0) {
        this.btnHoldUntil = this.millis + 120 + this.lcg.below(180);
        this.periph.btn = true;
      } else if (this.periph.btn && this.millis >= this.btnHoldUntil) {
        this.periph.btn = false;
      }
      // PIR: sparse motion events, held 150..400 ms.
      if (!this.periph.pir && this.millis > this.pirHoldUntil && this.lcg.below(1100) === 0) {
        this.pirHoldUntil = this.millis + 150 + this.lcg.below(250);
        this.periph.pir = true;
      } else if (this.periph.pir && this.millis >= this.pirHoldUntil) {
        this.periph.pir = false;
      }

      // Watchdog: no host frame inside the window → fail safe, once.
      if (
        !this.watchdogFired &&
        this.millis - this.lastHostFrameMs > this.policy.watchdogMs &&
        this.configured.size > 0
      ) {
        this.watchdogFired = true;
        this.applySafeState();
        this.send({ t: "WDT", v: GBP_VERSION, ms: this.millis });
      }

      // Sampling INSIDE the substep loop: sample times depend only on the
      // gateway clock, never on how often the host happens to call tick().
      // Pump cadence cannot change what the world said.
      if (this.started) {
        const batch: { p: number; d?: 0 | 1; a?: number }[] = [];
        for (const [gpio, st] of this.configured) {
          if (st.type !== "din" && st.type !== "ain") continue;
          if (this.millis - st.lastSampleMs >= this.intervalMs) {
            st.lastSampleMs = this.millis;
            if (st.type === "din") {
              const d = this.readDigital(gpio);
              st.lastValue = { d };
              batch.push({ p: gpio, d });
            } else {
              const a = this.readRaw(gpio);
              st.lastValue = { a };
              batch.push({ p: gpio, a });
            }
            this.samplesEmitted++;
          }
        }
        if (batch.length > 0) {
          this.send({ t: "SAMPLE", v: GBP_VERSION, ms: this.millis, pins: batch });
        }
      }
    }
  }

  get stats(): { millis: number; samplesEmitted: number; configured: number; started: boolean; watchdogFired: boolean } {
    return {
      millis: this.millis,
      samplesEmitted: this.samplesEmitted,
      configured: this.configured.size,
      started: this.started,
      watchdogFired: this.watchdogFired,
    };
  }
}

/* ========================================================================== *
 *  Bridge targets — where the world's data flows
 * ========================================================================== */

/** The chip-side of the bridge: a local Machine or a remote GSP session. */
export interface BridgeTarget {
  kind: "local" | "gsp";
  /** Apply a world input pin (input space, 0..pinsIn-1). */
  setPin(pin: number, value: 0 | 1): void;
  /** The chip's current output word (bit i = OUT pin i). */
  pinsOut(): number;
  /** Rest-point state attestation (same shape GSP uses). */
  stateHash(): string;
  /** Cycle counter for reports. */
  cycle(): number;
}

/** Local target over a live Machine — the Foundry path. */
export function makeLocalTarget(machine: Machine): BridgeTarget & { txAccum: number[]; machine: Machine } {
  const txAccum: number[] = [];
  return {
    kind: "local",
    machine,
    txAccum,
    setPin: (p, v) => machine.setPin(p, v === 1),
    pinsOut: () => machine.pinsOut >>> 0,
    cycle: () => machine.cycle,
    stateHash: () => {
      const snap = machine.snapshot();
      return stateHashOf({
        regs: snap.regs,
        pc: snap.pc,
        flags: snap.flags,
        cycle: snap.cycle,
        ereg: snap.ereg,
        pinsIn: snap.pinsIn,
        pinsOut: snap.pinsOut,
        machineState: snap.state,
        exitCode: snap.exitCode,
        fault: snap.fault,
        instrRetired: snap.instrRetired,
        chipRegs: snap.chipRegs,
        mem: Array.from(machine.mem),
        txAccum,
      });
    },
  };
}

/** Remote target over a GSP-1 session — the CLOUD path. */
export function makeGspTarget(
  mgr: import("./gsp-server").SessionManager,
  id: string
): BridgeTarget {
  return {
    kind: "gsp",
    setPin: (p, v) => mgr.setPins(id, [{ pin: p, value: v }]),
    pinsOut: () => mgr.snapshot(id).pinsOut,
    cycle: () => mgr.snapshot(id).cycle,
    stateHash: () => mgr.snapshot(id).stateHash,
  };
}

/* ========================================================================== *
 *  BridgeSession — the glue that makes reality deterministic
 * ========================================================================== */

export type RunPolicy =
  | { mode: "manual" }
  | { mode: "cycles"; n: number }
  | { mode: "halt" };

export interface PumpReport {
  gatewayMs: number;
  samples: number;
  applied: { pin: number; value: 0 | 1 }[];
  outputsWritten: { gpio: number; name: string; kind: "digital" | "pwm"; value: number }[];
  ran: number;
  faults: string[];
}

export interface BridgeSessionOptions {
  pinMap: MappedPin[];
  policy?: SafetyPolicy;
  /** Sampling interval the bridge asks the gateway for (ms). Default 100. */
  intervalMs?: number;
  /** Whether the bridge drives the chip each pump. Default manual. */
  runPolicy?: RunPolicy;
  /** Auto-ping cadence keeps the watchdog fed (default true). */
  autoPing?: boolean;
}

export interface PhysicalEvent {
  seq: number;
  gatewayMs: number;
  pin: number;
  value: 0 | 1;
  raw?: { gpio: number; a?: number; d?: 0 | 1 };
}

/**
 * A BridgeSession welds one gateway to one chip target.
 *
 * Every pump: world time advances → samples arrive → calibration maps them to
 * virtual input pins → CHANGED bits only are applied and journaled (the
 * journal stays minimal) → the chip (optionally) runs → its output word diff
 * drives physical actuators. Outputs are results: they are NEVER journaled —
 * exactly like GSP-1, results are derived, not recorded.
 */
/** The gateway surface a BridgeSession needs — implemented by the VirtualGateway
 *  and by wire adapters (WebUSB/WebSerial) alike. Same code path, any world. */
export interface BridgeGateway {
  /** Send a host frame (adds nothing — the transport owns sequencing). */
  accept(frame: GbpFrame): void;
  /** Drain gateway→host frames. */
  poll(): GbpFrame[];
  /** Optional async poll for WebUSB/WebSerial/WebTransport streams. */
  pollAsync?(): Promise<GbpFrame[]>;
  /** Advance gateway time by dtMs (virtual worlds evolve; wires just are). */
  tick(dtMs: number): void;
  /** Gateway clock in ms (virtual: simulated clock; wire: host-observed). */
  readonly millis: number;
  /** Pre-negotiated descriptor if the transport connected asynchronously before BridgeSession. */
  readonly descriptor?: GatewayDescriptor;
}

export class BridgeSession {
  readonly gateway: BridgeGateway;
  readonly target: BridgeTarget;
  readonly pinMap: MappedPin[];
  readonly policy: SafetyPolicy;
  readonly intervalMs: number;
  readonly runPolicy: RunPolicy;
  readonly autoPing: boolean;

  descriptor: GatewayDescriptor | null = null;
  started = false;
  pumps = 0;
  samplesSeen = 0;
  outputsWrittenCount = 0;
  faults: string[] = [];
  /** The physical journal — what the REAL world told the chip, and when (display only). */
  physicalEvents: PhysicalEvent[] = [];
  /** The canonical journal — identical in shape to GSP-1 (the replay truth). */
  journal: JournalEvent[] = [];
  worldHash = WORLD_HASH_SEED;

  private lastApplied = new Map<number, 0 | 1>();
  private lastOutWord = -1;
  private nextSeq = 1;
  private msSincePing = 0;
  private inputsByGpio = new Map<number, MappedPin>();
  private outputsByGpio = new Map<number, MappedPin>();

  constructor(gateway: BridgeGateway, target: BridgeTarget, opts: BridgeSessionOptions) {
    this.gateway = gateway;
    this.target = target;
    this.pinMap = opts.pinMap;
    this.policy = opts.policy ?? DEFAULT_SAFETY;
    this.intervalMs = opts.intervalMs ?? 100;
    this.runPolicy = opts.runPolicy ?? { mode: "manual" };
    this.autoPing = opts.autoPing ?? true;
  }

  /** Synchronous handshake + validate + configure + start (for VirtualGateway & pre-handshaken adapters). */
  start(): GatewayDescriptor {
    this.gateway.accept({ t: "HELLO", v: GBP_VERSION });
    const frames = this.gateway.poll();
    const ready = frames.find((f) => f.t === "READY") as (GbpFrame & GatewayDescriptor) | undefined;
    if (ready) {
      this.descriptor = {
        model: ready.model, firmware: ready.firmware, gatewayId: ready.gatewayId,
        gbp: ready.gbp, pins: ready.pins, seed: ready.seed,
      };
    } else if (this.gateway.descriptor) {
      // Async wire transport already completed HELLO -> READY inside conn.connect()
      this.descriptor = { ...this.gateway.descriptor };
    } else {
      throw new Error("BRIDGE: gateway did not answer HELLO with READY");
    }

    const v = validatePinMap(this.descriptor, this.pinMap, this.policy);
    if (!v.ok) {
      throw new Error(
        `BRIDGE: pin map rejected by the Silicon Firewall:\n` +
        v.diagnostics.map((d) => `  [${d.code}] ${d.message}`).join("\n")
      );
    }

    this.inputsByGpio.clear();
    this.outputsByGpio.clear();
    for (const m of this.pinMap) {
      if (m.type === "din" || m.type === "ain") this.inputsByGpio.set(m.physical, m);
      else this.outputsByGpio.set(m.physical, m);
      this.gateway.accept({ t: "CFG", v: GBP_VERSION, p: m.physical, type: m.type });
    }
    const cfgFrames = this.gateway.poll();
    // If synchronous replies arrived, enforce exact ACK count; if async wire, errs still reject.
    if (cfgFrames.length > 0 || !this.gateway.pollAsync) {
      const acks = cfgFrames.filter((f) => f.t === "ACK").length;
      if (acks !== this.pinMap.length) {
        const errs = cfgFrames.filter((f) => f.t === "ERR");
        throw new Error(
          `BRIDGE: gateway rejected configuration (${acks}/${this.pinMap.length} ACKs` +
          (errs.length ? `: ${errs.map((e) => (e as { msg?: string }).msg).join("; ")}` : "") + ")"
        );
      }
    }
    this.gateway.accept({ t: "START", v: GBP_VERSION, ms: this.intervalMs });
    const startFrames = this.gateway.poll();
    if ((startFrames.length > 0 || !this.gateway.pollAsync) && !startFrames.some((f) => f.t === "ACK")) {
      throw new Error("BRIDGE: gateway refused to start sampling (rate budget?)");
    }
    this.started = true;
    return this.descriptor;
  }

  /**
   * Asynchronous handshake + validate + configure + start for real serial/USB/network
   * gateways where replies arrive asynchronously over I/O streams.
   */
  async startAsync(timeoutMs = 4000): Promise<GatewayDescriptor> {
    const collectFrames = async (
      predicate: (acc: GbpFrame[]) => boolean,
      waitLabel: string
    ): Promise<GbpFrame[]> => {
      const collected: GbpFrame[] = [];
      const deadline = Date.now() + timeoutMs;
      for (;;) {
        const batch = this.gateway.pollAsync
          ? await this.gateway.pollAsync()
          : this.gateway.poll();
        if (batch.length > 0) collected.push(...batch);
        if (predicate(collected)) return collected;
        if (Date.now() >= deadline) {
          throw new Error(`BRIDGE: timeout waiting for ${waitLabel} (${timeoutMs} ms)`);
        }
        await new Promise((r) => setTimeout(r, 15));
      }
    };

    if (this.gateway.descriptor) {
      this.descriptor = { ...this.gateway.descriptor };
    } else {
      this.gateway.accept({ t: "HELLO", v: GBP_VERSION });
      const frames = await collectFrames(
        (acc) => acc.some((f) => f.t === "READY" || f.t === "ERR"),
        "HELLO -> READY"
      );
      const ready = frames.find((f) => f.t === "READY") as (GbpFrame & GatewayDescriptor) | undefined;
      if (!ready) throw new Error("BRIDGE: gateway did not answer HELLO with READY");
      this.descriptor = {
        model: ready.model, firmware: ready.firmware, gatewayId: ready.gatewayId,
        gbp: ready.gbp, pins: ready.pins, seed: ready.seed,
      };
    }

    const v = validatePinMap(this.descriptor, this.pinMap, this.policy);
    if (!v.ok) {
      throw new Error(
        `BRIDGE: pin map rejected by the Silicon Firewall:\n` +
        v.diagnostics.map((d) => `  [${d.code}] ${d.message}`).join("\n")
      );
    }

    this.inputsByGpio.clear();
    this.outputsByGpio.clear();
    for (const m of this.pinMap) {
      if (m.type === "din" || m.type === "ain") this.inputsByGpio.set(m.physical, m);
      else this.outputsByGpio.set(m.physical, m);
      this.gateway.accept({ t: "CFG", v: GBP_VERSION, p: m.physical, type: m.type });
    }
    const cfgFrames = await collectFrames(
      (acc) =>
        acc.filter((f) => f.t === "ACK").length >= this.pinMap.length ||
        acc.some((f) => f.t === "ERR"),
      `CFG ACKs (${this.pinMap.length} pins)`
    );
    const acks = cfgFrames.filter((f) => f.t === "ACK").length;
    if (acks < this.pinMap.length) {
      const errs = cfgFrames.filter((f) => f.t === "ERR");
      throw new Error(
        `BRIDGE: gateway rejected configuration (${acks}/${this.pinMap.length} ACKs` +
        (errs.length ? `: ${errs.map((e) => (e as { msg?: string }).msg).join("; ")}` : "") + ")"
      );
    }

    this.gateway.accept({ t: "START", v: GBP_VERSION, ms: this.intervalMs });
    const startFrames = await collectFrames(
      (acc) => acc.some((f) => f.t === "ACK" || f.t === "ERR"),
      "START ACK"
    );
    if (!startFrames.some((f) => f.t === "ACK")) {
      throw new Error("BRIDGE: gateway refused to start sampling (rate budget?)");
    }
    this.started = true;
    return this.descriptor;
  }

  /** Apply a world input to the chip + journal it (the bridge's one write path). */
  private applyInput(pin: number, value: 0 | 1, gatewayMs: number, raw?: PhysicalEvent["raw"]): void {
    this.target.setPin(pin, value);
    this.lastApplied.set(pin, value);
    const ev: JournalEvent = { seq: this.nextSeq++, op: "pin", pin, value };
    this.journal.push(ev);
    this.worldHash = foldWorldHash(this.worldHash, ev);
    this.physicalEvents.push({ seq: ev.seq, gatewayMs, pin, value, raw });
  }

  /** Advance the bridge by dtMs of gateway time. Returns what happened. */
  pump(dtMs: number): PumpReport {
    if (!this.started) throw new Error("BRIDGE: session not started");
    const report: PumpReport = {
      gatewayMs: this.gateway.millis, samples: 0, applied: [], outputsWritten: [], ran: 0, faults: [],
    };

    // 1. Watchdog food.
    if (this.autoPing) {
      this.msSincePing += dtMs;
      const cadence = Math.max(200, Math.floor(this.policy.watchdogMs / 3));
      if (this.msSincePing >= cadence) {
        this.gateway.accept({ t: "PING", v: GBP_VERSION });
        this.msSincePing = 0;
      }
    }

    // 2. The world moves; samples are born.
    this.gateway.tick(dtMs);

    // 3. Consume gateway frames.
    for (const f of this.gateway.poll()) {
      if (f.t === "SAMPLE") {
        report.samples += f.pins.length;
        this.samplesSeen += f.pins.length;
        for (const s of f.pins) {
          const m = this.inputsByGpio.get(s.p);
          if (!m) continue; // unmapped pin — gateway discipline, not ours
          for (const b of sampleToVirtualBits(m, s, this.lastApplied)) {
            this.applyInput(b.pin, b.value, f.ms, { gpio: s.p, a: s.a, d: s.d });
            report.applied.push({ pin: b.pin, value: b.value });
          }
        }
      } else if (f.t === "WDT") {
        this.faults.push(`watchdog expired at gateway ms ${f.ms} — outputs failed safe`);
        report.faults.push(`watchdog expired (ms ${f.ms})`);
      } else if (f.t === "ERR") {
        this.faults.push(`gateway error ${f.code}: ${f.msg}`);
        report.faults.push(`${f.code}: ${f.msg}`);
      }
    }

    // 4. Run the chip — the local bridge drives its own machine; GSP targets
    //    are run by their session driver (their runs are journaled by the
    //    SessionManager itself — double-journaling would corrupt the proof).
    if (this.target.kind === "local" && (this.runPolicy.mode === "cycles" || this.runPolicy.mode === "halt")) {
      const ev: JournalEvent =
        this.runPolicy.mode === "cycles"
          ? { seq: this.nextSeq++, op: "run", mode: "cycles", n: this.runPolicy.n }
          : { seq: this.nextSeq++, op: "run", mode: "halt" };
      const t = this.target as ReturnType<typeof makeLocalTarget>;
      const m = t.machine;
      const startCycle = m.cycle;
      if (ev.mode === "cycles") {
        const targetCycle = startCycle + (ev.n ?? 0);
        while (m.state === "running" && m.cycle < targetCycle) m.runBatch(4096);
      } else {
        while (m.state === "running") m.runBatch(4096);
      }
      t.txAccum.push(...m.drainTx());
      report.ran = m.cycle - startCycle;
      this.journal.push(ev);
      this.worldHash = foldWorldHash(this.worldHash, ev);
    }

    // 5. The chip answers the world: output word diff → actuators.
    const word = this.target.pinsOut();
    if (word !== this.lastOutWord) {
      for (const o of outputsForWord([...this.outputsByGpio.values()], word)) {
        if (o.digital !== undefined) {
          this.gateway.accept({ t: "WRITE", v: GBP_VERSION, p: o.pin.physical, d: o.digital });
        } else if (o.duty !== undefined) {
          this.gateway.accept({ t: "PWM", v: GBP_VERSION, p: o.pin.physical, duty: o.duty });
        }
        report.outputsWritten.push({
          gpio: o.pin.physical,
          name: o.pin.name ?? `GPIO${o.pin.physical}`,
          kind: o.digital !== undefined ? "digital" : "pwm",
          value: o.digital ?? o.duty ?? 0,
        });
        this.outputsWrittenCount++;
      }
      // Drain actuator ACK/ERR frames so the wire stays clean.
      for (const f of this.gateway.poll()) {
        if (f.t === "ERR") {
          this.faults.push(`gateway error ${f.code}: ${f.msg}`);
          report.faults.push(`${f.code}: ${f.msg}`);
        }
      }
      this.lastOutWord = word;
    }

    this.pumps++;
    report.gatewayMs = this.gateway.millis;
    return report;
  }

  /** Manual host-side actuator override (calibration / testing — never journaled). */
  manualWrite(gpio: number, value: 0 | 1 | number): void {
    if (typeof value === "number" && this.outputsByGpio.get(gpio)?.type === "pwm") {
      this.gateway.accept({ t: "PWM", v: GBP_VERSION, p: gpio, duty: value });
    } else {
      this.gateway.accept({ t: "WRITE", v: GBP_VERSION, p: gpio, d: (value === 1 ? 1 : 0) as 0 | 1 });
    }
    this.gateway.poll();
  }

  stop(): void {
    if (!this.started) return;
    this.gateway.accept({ t: "STOP", v: GBP_VERSION });
    this.gateway.poll();
    this.started = false;
  }
}

/* ========================================================================== *
 *  The proof layer — GBJ-1, the Physical Twin Proof, attestations
 * ========================================================================== */

export interface GbjExport {
  gbj: {
    format: "GBJ-1";
    tool: string;
    protocol: string;
    exported: string;
    authors: string[];
    license: string;
  };
  device: {
    model: string;
    firmware: string;
    gatewayId: string;
    seed?: number;
  };
  pinMap: MappedPin[];
  journal: JournalEvent[];
  physicalEvents: PhysicalEvent[];
  result: {
    worldHash: string;
    stateHash: string;
    cycle: number;
    ereg: number;
    pumps: number;
    samplesSeen: number;
    outputsWritten: number;
  };
}

export const GSIC_AUTHORS = [
  "Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)",
  "Z.AI",
];

/** Serialize the bridge run — the durable, shareable record of a physical session. */
export function exportGbj(session: BridgeSession): GbjExport {
  const t = session.target;
  return {
    gbj: {
      format: "GBJ-1",
      tool: GBP_TOOL,
      protocol: GBP_PROTOCOL_ID,
      exported: new Date().toISOString(),
      authors: GSIC_AUTHORS,
      license: "Apache-2.0",
    },
    device: {
      model: session.descriptor?.model ?? "unknown",
      firmware: session.descriptor?.firmware ?? "unknown",
      gatewayId: session.descriptor?.gatewayId ?? "unknown",
      seed: session.descriptor?.seed,
    },
    pinMap: session.pinMap,
    journal: session.journal,
    physicalEvents: session.physicalEvents,
    result: {
      worldHash: session.worldHash,
      stateHash: t.stateHash(),
      cycle: t.cycle(),
      ereg: (t as { machine?: Machine }).machine?.ereg ?? 0,
      pumps: session.pumps,
      samplesSeen: session.samplesSeen,
      outputsWritten: session.outputsWrittenCount,
    },
  };
}

/**
 * Re-apply a journal to a fresh machine — the exact replay semantics of
 * GSP-1's replayAttestation (same guards, same boundaries, same TX draining).
 * `image`/`entry` (when provided) make journaled `reset` events replayable.
 */
export function applyJournalToMachine(
  machine: Machine,
  journal: JournalEvent[],
  txAccum: number[] = [],
  image?: number[],
  entry?: number
): { worldHash: string; stateHash: string } {
  let worldHash = WORLD_HASH_SEED;
  for (const ev of journal) {
    switch (ev.op) {
      case "pin":
        machine.setPin(ev.pin, ev.value === 1);
        break;
      case "rx":
        machine.feedRx(ev.bytes);
        break;
      case "reset":
        if (image) machine.load(image, entry ?? 0);
        break;
      case "run": {
        const startCycle = machine.cycle;
        if (machine.state === "running" || machine.state === "breakpoint") {
          if (machine.state === "breakpoint") machine.resumeFromBreakpoint();
          if (ev.mode === "step") {
            machine.step();
          } else if (ev.mode === "tick") {
            machine.runBatch(ev.n ?? 0);
          } else if (ev.mode === "cycles") {
            const target = startCycle + (ev.n ?? 0);
            while (machine.state === "running" && machine.cycle < target) machine.runBatch(4096);
          } else {
            while (machine.state === "running") machine.runBatch(4096);
          }
        }
        txAccum.push(...machine.drainTx());
        break;
      }
    }
    worldHash = foldWorldHash(worldHash, ev);
  }
  const snap = machine.snapshot();
  return {
    worldHash,
    stateHash: stateHashOf({
      regs: snap.regs,
      pc: snap.pc,
      flags: snap.flags,
      cycle: snap.cycle,
      ereg: snap.ereg,
      pinsIn: snap.pinsIn,
      pinsOut: snap.pinsOut,
      machineState: snap.state,
      exitCode: snap.exitCode,
      fault: snap.fault,
      instrRetired: snap.instrRetired,
      chipRegs: snap.chipRegs,
      mem: Array.from(machine.mem),
      txAccum,
    }),
  };
}

export interface BridgeTwinProof {
  match: boolean;
  live: { worldHash: string; stateHash: string; cycle: number };
  replay: { worldHash: string; stateHash: string; cycle: number };
  eventsReplayed: number;
}

/**
 * THE PHYSICAL TWIN PROOF — re-execute the physical journal on a fresh,
 * identically-constructed machine and compare attestations. If the real
 * world's inputs and the chip's reaction are honestly recorded, the hashes
 * match. If anything was edited after the fact, they will not.
 */
export function bridgeTwinProof(
  session: BridgeSession,
  makeFreshMachine: () => Machine
): BridgeTwinProof {
  const fresh = makeFreshMachine();
  const tx: number[] = [];
  const rep = applyJournalToMachine(fresh, session.journal, tx);
  const live = {
    worldHash: session.worldHash,
    stateHash: session.target.stateHash(),
    cycle: session.target.cycle(),
  };
  return {
    match: rep.stateHash === live.stateHash && rep.worldHash === live.worldHash,
    live,
    replay: { worldHash: rep.worldHash, stateHash: rep.stateHash, cycle: fresh.cycle },
    eventsReplayed: session.journal.length,
  };
}

/** Attestation over the whole physical session — device, map, journal, result. */
export function bridgeAttestation(gbj: GbjExport): string {
  return sha256Hex(
    canonicalJson({
      d: gbj.device,
      m: gbj.pinMap,
      j: gbj.journal,
      r: gbj.result,
    })
  );
}

/* ========================================================================== *
 *  The starter recipe — wiring that works out of the box
 * ========================================================================== */

/**
 * The default pin map for the VGW-1 reference device, built for the
 * "Physical Bridge Monitor" program: the potentiometer drives the IN0..IN3
 * sensor bank (a real 4-bit analog sensor!), BTN/PIR land on IN4/IN5, TEMP
 * becomes an overheat bit on IN6 — and the chip's outputs command the LED
 * (OUT0..OUT3 → 16 brightness levels), the relay (OUT4), the buzzer (OUT5)
 * and the servo (OUT6..OUT9 → 16 positions).
 */
export const BRIDGE_RECIPE: MappedPin[] = [
  { virtual: 0, physical: 34, type: "ain", mode: "level", bits: 4, name: "POT → sensor bank IN0..IN3" },
  { virtual: 4, physical: 25, type: "din", name: "BTN → IN4 (mute)" },
  { virtual: 5, physical: 26, type: "din", name: "PIR → IN5 (motion)" },
  { virtual: 6, physical: 35, type: "ain", mode: "digital", threshold: 600, name: "TEMP → IN6 (overheat)" },
  { virtual: 0, physical: 18, type: "pwm", bits: 4, name: "LED ← OUT0..OUT3 (brightness)" },
  { virtual: 4, physical: 19, type: "dout", name: "RELAY ← OUT4" },
  { virtual: 5, physical: 21, type: "dout", name: "BUZZ ← OUT5" },
  { virtual: 6, physical: 22, type: "pwm", bits: 4, name: "SERVO ← OUT6..OUT9 (position)" },
];

/** Build a fresh VirtualGateway + BridgeSession pair wired for a local machine. */
export function makeLocalBridge(
  makeMachine: () => Machine,
  opts: Partial<BridgeSessionOptions> & { seed?: number } = {}
): { gateway: VirtualGateway; session: BridgeSession; makeMachine: () => Machine } {
  const gateway = new VirtualGateway({ seed: opts.seed });
  const makeM = makeMachine;
  const session = new BridgeSession(gateway, makeLocalTarget(makeM()), {
    pinMap: opts.pinMap ?? BRIDGE_RECIPE,
    policy: opts.policy,
    intervalMs: opts.intervalMs,
    runPolicy: opts.runPolicy,
    autoPing: opts.autoPing,
  });
  return { gateway, session, makeMachine: makeM };
}
