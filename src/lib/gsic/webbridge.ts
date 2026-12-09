/**
 * ============================================================================
 *  GSIC-21 · Web Bridge — WebUSB / WebSerial transports (Iteration 6 "BRIDGE")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  REAL HARDWARE, STRAIGHT FROM THE BROWSER TAB.
 *
 *  The Web Serial API (Chrome/Edge 89+, Opera 75+) gives a web page a
 *  115200-baud serial pipe to an ESP32 or Raspberry Pi running the GSIC
 *  gateway firmware. The WebUSB API covers CDC-ACM devices where Serial is
 *  unavailable. Both speak the SAME GBP-1 line protocol as the Virtual
 *  Gateway — the BridgeSession cannot tell them apart, and that is the point:
 *  develop against the virtual world, deploy against the real one, change
 *  nothing.
 *
 *      ┌────────────┐   WebUSB / WebSerial (115200 8N1)   ┌──────────────┐
 *      │  browser   │ ◀────── GBP-1 JSON lines ─────────▶ │ ESP32 / RPi  │
 *      │  Foundry   │                                     │ real sensors │
 *      └────────────┘                                     └──────────────┘
 *
 *  Safety note: the browser permission prompt is the human's consent gate.
 *  A page can never silently attach to hardware — the user picks the port.
 * ============================================================================
 */

import {
  GBP_VERSION,
  GBP2_MAGIC,
  GBP2_HEADER_BYTES,
  GBP2_TAG_BYTES,
  GBP2_DEFAULT_KEY,
  Gbp2ReplayGuard,
  encodeFrame,
  decodeFrame,
  decodeFrameV2,
  decodeGbp2Binary,
  type GbpFrame,
  type GatewayDescriptor,
} from "./bridge";

/* ------------------------------------------------------------------------- *
 *  Transport — the shape every gateway connection implements
 * ------------------------------------------------------------------------- */

export interface GatewayConnection {
  /** Human-readable transport name ("Web Serial", "WebUSB", "Virtual"). */
  readonly transport: string;
  /** Open the pipe and run the GBP-1 HELLO → READY handshake. */
  connect(): Promise<GatewayDescriptor>;
  /** Send one frame (adds sequence + checksum). */
  send(frame: GbpFrame): void;
  /** Wait for all queued outbound writes to flush through the stream. */
  flush?(): Promise<void>;
  /** Frames received since the last drain. */
  drain(): GbpFrame[];
  /** True when the last decode failed (checksum/version) — surfaced in the UI. */
  lastError(): string | null;
  /** Close the pipe. Idempotent. */
  close(): void;
}

/* ------------------------------------------------------------------------- *
 *  Feature detection — friendly guidance instead of silent failure
 * ------------------------------------------------------------------------- */

export interface WebBridgeSupport {
  serial: boolean;
  usb: boolean;
  /** The reason string shown when neither API exists. */
  hint: string;
}

export function webBridgeSupport(): WebBridgeSupport {
  const serial = typeof navigator !== "undefined" && "serial" in navigator;
  const usb = typeof navigator !== "undefined" && "usb" in navigator;
  let hint = "";
  if (!serial && !usb) {
    hint =
      "This browser exposes neither Web Serial nor WebUSB. Use Chrome or Edge " +
      "on desktop (or Opera) to attach real hardware — or run the built-in " +
      "Virtual Gateway, which needs no permissions at all.";
  } else if (!serial) {
    hint = "WebUSB is available but Web Serial is not; ESP32-class CDC devices will still connect.";
  }
  return { serial, usb, hint };
}

/* ------------------------------------------------------------------------- *
 *  LineFramer — turn a byte stream into \n-delimited GBP-1 / GBP-2 frames
 * ------------------------------------------------------------------------- */

export class LineFramer {
  private buf = "";
  private lines: string[] = [];
  private error: string | null = null;
  /** Persistent streaming TextDecoder so split UTF-8 byte sequences reassemble cleanly across chunks. */
  private decoder = new TextDecoder();
  private readonly maxBufferChars: number;
  private readonly gbp2Key: string;
  private readonly replayGuard = new Gbp2ReplayGuard();

  constructor(opts: { maxBufferChars?: number; gbp2Key?: string } = {}) {
    this.maxBufferChars = opts.maxBufferChars ?? 65536;
    this.gbp2Key = opts.gbp2Key ?? GBP2_DEFAULT_KEY;
  }

  /** Feed raw bytes; complete lines become available via take(). */
  feed(bytes: Uint8Array): void {
    this.buf += this.decoder.decode(bytes, { stream: true });
    if (this.buf.length > this.maxBufferChars) {
      this.error = `GBP-E06: line buffer overflow (${this.buf.length} > ${this.maxBufferChars} chars)`;
      this.buf = "";
      this.decoder = new TextDecoder();
      return;
    }
    for (;;) {
      const idx = this.buf.indexOf("\n");
      if (idx < 0) break;
      const line = this.buf.slice(0, idx);
      this.buf = this.buf.slice(idx + 1);
      const trimmed = line.replace(/\r$/, "").trim();
      if (trimmed.length > 0) this.lines.push(trimmed);
    }
  }

  /** Decode all complete lines; malformed lines set lastError but never throw. */
  take(): GbpFrame[] {
    const out: GbpFrame[] = [];
    for (const line of this.lines.splice(0)) {
      if (line.includes('"mac":')) {
        const r2 = decodeFrameV2(line, this.gbp2Key, this.replayGuard);
        if (r2.ok) out.push(r2.frame);
        else this.error = `${r2.code}: ${r2.message}`;
      } else {
        const r = decodeFrame(line);
        if (r.ok) out.push(r.frame);
        else this.error = `${r.code}: ${r.message}`;
      }
    }
    return out;
  }

  lastError(): string | null {
    return this.error;
  }
}

/* ------------------------------------------------------------------------- *
 *  Gbp2BinaryFramer — reassemble chunked GBP-2 binary streams
 * ------------------------------------------------------------------------- */

export class Gbp2BinaryFramer {
  private buf = new Uint8Array(0);
  private frames: GbpFrame[] = [];
  private error: string | null = null;
  readonly replayGuard = new Gbp2ReplayGuard();
  private readonly key: Uint8Array | string;
  private readonly maxBufferBytes: number;

  constructor(opts: { key?: Uint8Array | string; maxBufferBytes?: number } = {}) {
    this.key = opts.key ?? GBP2_DEFAULT_KEY;
    this.maxBufferBytes = opts.maxBufferBytes ?? 262144;
  }

  feed(chunk: Uint8Array): void {
    if (chunk.length === 0) return;
    if (this.buf.length + chunk.length > this.maxBufferBytes) {
      this.error = `GBP-E06: binary framer buffer overflow (${this.buf.length + chunk.length} B)`;
      this.buf = new Uint8Array(0);
      return;
    }
    const merged = new Uint8Array(this.buf.length + chunk.length);
    merged.set(this.buf, 0);
    merged.set(chunk, this.buf.length);
    this.buf = merged;

    while (this.buf.length >= GBP2_HEADER_BYTES + GBP2_TAG_BYTES) {
      const dv = new DataView(this.buf.buffer, this.buf.byteOffset, this.buf.byteLength);
      const magic = dv.getUint32(0, false);
      if (magic !== GBP2_MAGIC) {
        this.error = `GBP-E06: bad binary magic 0x${magic.toString(16)}`;
        this.buf = new Uint8Array(0);
        return;
      }
      const payloadLen = dv.getUint32(20, false);
      const totalFrameBytes = GBP2_HEADER_BYTES + payloadLen + GBP2_TAG_BYTES;
      if (totalFrameBytes > this.maxBufferBytes) {
        this.error = `GBP-E06: binary frame payload too large (${payloadLen} B)`;
        this.buf = new Uint8Array(0);
        return;
      }
      if (this.buf.length < totalFrameBytes) break; // wait for remaining bytes
      const packet = this.buf.subarray(0, totalFrameBytes);
      this.buf = this.buf.slice(totalFrameBytes);
      const r = decodeGbp2Binary(packet, this.key, this.replayGuard);
      if (r.ok) {
        this.frames.push(r.frame);
      } else {
        this.error = `${r.code}: ${r.message}`;
      }
    }
  }

  take(): GbpFrame[] {
    return this.frames.splice(0);
  }

  lastError(): string | null {
    return this.error;
  }
}

/* ------------------------------------------------------------------------- *
 *  SerialGateway — Web Serial API transport with backpressure queue
 * ------------------------------------------------------------------------- */

interface SerialPortLike {
  readonly readable: ReadableStream<Uint8Array> | null;
  readonly writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo(): { usbVendorId?: number; usbProductId?: number };
}
interface NavigatorSerialLike {
  requestPort(options?: { filters?: { usbVendorId?: number; usbProductId?: number }[] }): Promise<SerialPortLike>;
}

const GSIC_USB_VID = 0x10c4; // SiLabs CP210x — the common ESP32 dev-board bridge
const BAUD = 115200;
const MAX_PENDING_WRITES = 64;

export class SerialGateway implements GatewayConnection {
  readonly transport = "Web Serial";
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private framer = new LineFramer();
  private encoder = new TextEncoder();
  private frames: GbpFrame[] = [];
  private closing = false;
  private hostSeq = 0;
  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;
  private writeErr: string | null = null;

  constructor(private readonly nav: NavigatorSerialLike | null = null) {}

  private serial(): NavigatorSerialLike {
    const s = this.nav ?? ((navigator as unknown as { serial?: NavigatorSerialLike }).serial ?? null);
    if (!s) throw new Error("Web Serial is not available in this browser (use Chrome/Edge, or the Virtual Gateway).");
    return s;
  }

  async connect(): Promise<GatewayDescriptor> {
    const serial = this.serial();
    this.port = await serial.requestPort({
      filters: [
        { usbVendorId: GSIC_USB_VID }, // SiLabs CP210x (most ESP32 boards)
        { usbVendorId: 0x1a86 }, // WCH CH340
        { usbVendorId: 0x0403 }, // FTDI FT232
      ],
    });
    await this.port.open({ baudRate: BAUD });
    if (!this.port.readable || !this.port.writable) {
      throw new Error("The selected port is not readable+writable — is another tab using it?");
    }
    this.writer = this.port.writable.getWriter();
    void this.readLoop();

    // HELLO → READY handshake (the gateway answers with its descriptor).
    const ready = await this.roundtrip({ t: "HELLO", v: GBP_VERSION }, "READY", 4000);
    const d = ready as GbpFrame & GatewayDescriptor;
    return {
      model: d.model,
      firmware: d.firmware,
      gatewayId: d.gatewayId,
      gbp: d.gbp,
      pins: d.pins,
      seed: d.seed,
    };
  }

  private async readLoop(): Promise<void> {
    if (!this.port?.readable) return;
    try {
      this.reader = this.port.readable.getReader();
      for (;;) {
        const { done, value } = await this.reader.read();
        if (done || this.closing) break;
        if (value) {
          this.framer.feed(value);
          this.frames.push(...this.framer.take());
        }
      }
    } catch {
      /* port unplugged or closed — drain() will simply go quiet */
    } finally {
      try { this.reader?.releaseLock(); } catch { /* already released */ }
    }
  }

  send(frame: GbpFrame): void {
    if (!this.writer) throw new Error("Serial gateway is not connected");
    if (this.pendingWrites >= MAX_PENDING_WRITES) {
      this.writeErr = `GBP-E04: serial write queue backpressure limit (${MAX_PENDING_WRITES}) exceeded`;
      return;
    }
    const line = encodeFrame(frame, ++this.hostSeq);
    const bytes = this.encoder.encode(line);
    const writer = this.writer;
    this.pendingWrites++;
    this.writeChain = this.writeChain
      .then(async () => {
        if (this.closing || !this.writer) return;
        await writer.ready;
        await writer.write(bytes);
      })
      .catch((err) => {
        this.writeErr = `serial write failed: ${(err as Error)?.message ?? String(err)}`;
      })
      .finally(() => {
        this.pendingWrites = Math.max(0, this.pendingWrites - 1);
      });
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  /** Send a frame and wait for a reply of the wanted type (handshake only). */
  private async roundtrip(frame: GbpFrame, want: GbpFrame["t"], timeoutMs: number): Promise<GbpFrame> {
    this.send(frame);
    await this.flush();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const hit = this.drain().find((f) => f.t === want);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error(`Gateway did not answer ${frame.t} with ${want} within ${timeoutMs} ms — check baud 115200 and firmware`);
  }

  drain(): GbpFrame[] {
    return this.frames.splice(0);
  }

  lastError(): string | null {
    return this.writeErr ?? this.framer.lastError();
  }

  close(): void {
    this.closing = true;
    try { this.reader?.cancel(); } catch { /* already closed */ }
    try { void this.writer?.close(); } catch { /* already closed */ }
    try { void this.port?.close(); } catch { /* already closed */ }
    this.writer = null;
    this.port = null;
  }
}

/* ------------------------------------------------------------------------- *
 *  UsbGateway — WebUSB transport for CDC-ACM gateway firmware
 * ------------------------------------------------------------------------- */

interface UsbDeviceLike {
  readonly configuration?: { interfaces: { interfaceNumber: number; alternate: { interfaceClass: number; endpoints: { endpointNumber: number; direction: string; type: string }[] }[] }[] };
  open(): Promise<void>;
  selectConfiguration(n: number): Promise<void>;
  claimInterface(n: number): Promise<void>;
  transferIn(endpoint: number, length: number): Promise<{ status: string; data?: Uint8Array }>;
  transferOut(endpoint: number, data: Uint8Array): Promise<{ status: string; bytesWritten?: number }>;
  close(): Promise<void>;
}
interface NavigatorUsbLike {
  requestDevice(options: { filters: { vendorId?: number; classCode?: number }[] }): Promise<UsbDeviceLike>;
}

export class UsbGateway implements GatewayConnection {
  readonly transport = "WebUSB";
  private device: UsbDeviceLike | null = null;
  private ifNum = 0;
  private epIn = 0;
  private epOut = 0;
  private framer = new LineFramer();
  private encoder = new TextEncoder();
  private frames: GbpFrame[] = [];
  private hostSeq = 0;
  private polling = false;
  private writeChain: Promise<void> = Promise.resolve();
  private pendingWrites = 0;
  private writeErr: string | null = null;

  constructor(private readonly nav: NavigatorUsbLike | null = null) {}

  private usb(): NavigatorUsbLike {
    const u = this.nav ?? ((navigator as unknown as { usb?: NavigatorUsbLike }).usb ?? null);
    if (!u) throw new Error("WebUSB is not available in this browser (use Chrome/Edge, or the Virtual Gateway).");
    return u;
  }

  async connect(): Promise<GatewayDescriptor> {
    const usb = this.usb();
    this.device = await usb.requestDevice({ filters: [{ classCode: 0x0a /* CDC Data */ }, { classCode: 0x02 /* CDC Control */ }] });
    const dev = this.device;
    await dev.open();
    await dev.selectConfiguration(1);
    const conf = dev.configuration;
    if (!conf) throw new Error("USB device exposes no configuration");
    let found = false;
    for (const iface of conf.interfaces) {
      for (const alt of iface.alternate) {
        if (alt.interfaceClass !== 0x0a) continue;
        await dev.claimInterface(iface.interfaceNumber);
        this.ifNum = iface.interfaceNumber;
        for (const ep of alt.endpoints) {
          if (ep.direction === "in" && ep.type === "bulk") this.epIn = ep.endpointNumber;
          if (ep.direction === "out" && ep.type === "bulk") this.epOut = ep.endpointNumber;
        }
        found = true;
        break;
      }
      if (found) break;
    }
    if (!found || !this.epIn || !this.epOut) {
      throw new Error("No CDC bulk endpoints found — is the gateway firmware in USB-CDC mode?");
    }

    const ready = await this.roundtrip({ t: "HELLO", v: GBP_VERSION }, "READY", 4000);
    const d = ready as GbpFrame & GatewayDescriptor;
    return {
      model: d.model, firmware: d.firmware, gatewayId: d.gatewayId,
      gbp: d.gbp, pins: d.pins, seed: d.seed,
    };
  }

  /** Poll bulk-in; safe to call from a UI timer (no await needed by callers). */
  async pollIn(): Promise<void> {
    if (!this.device || !this.epIn || this.polling) return;
    this.polling = true;
    try {
      for (;;) {
        const res = await this.device.transferIn(this.epIn, 512);
        if (res.status !== "ok" || !res.data) break;
        this.framer.feed(res.data);
        const got = this.framer.take();
        if (got.length === 0) break;
        this.frames.push(...got);
      }
    } catch {
      /* device detached — drain() goes quiet */
    } finally {
      this.polling = false;
    }
  }

  send(frame: GbpFrame): void {
    if (!this.device || !this.epOut) throw new Error("USB gateway is not connected");
    if (this.pendingWrites >= MAX_PENDING_WRITES) {
      this.writeErr = `GBP-E04: USB write queue backpressure limit (${MAX_PENDING_WRITES}) exceeded`;
      return;
    }
    const line = encodeFrame(frame, ++this.hostSeq);
    const bytes = this.encoder.encode(line);
    const dev = this.device;
    const epOut = this.epOut;
    this.pendingWrites++;
    this.writeChain = this.writeChain
      .then(async () => {
        if (!this.device) return;
        await dev.transferOut(epOut, bytes);
      })
      .catch((err) => {
        this.writeErr = `USB transferOut failed: ${(err as Error)?.message ?? String(err)}`;
      })
      .finally(() => {
        this.pendingWrites = Math.max(0, this.pendingWrites - 1);
      });
  }

  async flush(): Promise<void> {
    await this.writeChain;
  }

  private async roundtrip(frame: GbpFrame, want: GbpFrame["t"], timeoutMs: number): Promise<GbpFrame> {
    this.send(frame);
    await this.flush();
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      await this.pollIn();
      const hit = this.frames.splice(0).find((f) => f.t === want);
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 30));
    }
    throw new Error(`Gateway did not answer ${frame.t} with ${want} within ${timeoutMs} ms`);
  }

  drain(): GbpFrame[] {
    void this.pollIn(); // fire-and-forget poll keeps frames flowing in UI contexts
    return this.frames.splice(0);
  }

  lastError(): string | null {
    return this.writeErr ?? this.framer.lastError();
  }

  close(): void {
    try { void this.device?.close(); } catch { /* already closed */ }
    this.device = null;
  }
}

/* ------------------------------------------------------------------------- *
 *  WireGatewayAdapter — drive any GatewayConnection from a BridgeSession
 * ------------------------------------------------------------------------- */

export class WireBridgeGateway {
  readonly wireLog: { dir: "host→gw" | "gw→host"; line: string }[] = [];
  /** Host-observed gateway clock (display metadata only — never journaled). */
  millis = 0;
  private lastTick = Date.now();

  constructor(
    public readonly conn: GatewayConnection,
    public readonly descriptor: GatewayDescriptor
  ) {}

  accept(frame: GbpFrame): void {
    this.wireLog.push({ dir: "host→gw", line: JSON.stringify(frame) });
    if (this.wireLog.length > 500) this.wireLog.splice(0, 250);
    this.conn.send(frame);
  }

  poll(): GbpFrame[] {
    const frames = this.conn.drain();
    for (const f of frames) this.wireLog.push({ dir: "gw→host", line: JSON.stringify(f) });
    if (this.wireLog.length > 500) this.wireLog.splice(0, 250);
    return frames;
  }

  async pollAsync(): Promise<GbpFrame[]> {
    if (this.conn.flush) await this.conn.flush();
    if ("pollIn" in this.conn && typeof (this.conn as UsbGateway).pollIn === "function") {
      await (this.conn as UsbGateway).pollIn();
    }
    return this.poll();
  }

  tick(_dtMs: number): void {
    const now = Date.now();
    this.millis += now - this.lastTick;
    this.lastTick = now;
  }
}

