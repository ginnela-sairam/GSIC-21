import { NextRequest, NextResponse } from "next/server";
import {
  GsicSplitDeviceSession,
  type DeviceRoleMode,
  type DeviceFormFactor,
  type VirtioInputEvent,
  type DeviceSensorPacket,
} from "@/lib/gsic/device-bridge";
import {
  GBP2_DEFAULT_KEY,
  Gbp2ReplayGuard,
  decodeGbp2Binary,
  encodeGbp2Binary,
} from "@/lib/gsic/bridge";

const MAX_DEVICE_SESSIONS = 128;
const deviceSessions = new Map<string, GsicSplitDeviceSession>();
const replayGuards = new Map<string, Gbp2ReplayGuard>();

function getOrCreateReplayGuard(clientKey: string): Gbp2ReplayGuard {
  let guard = replayGuards.get(clientKey);
  if (!guard) {
    if (replayGuards.size >= MAX_DEVICE_SESSIONS) {
      const oldest = replayGuards.keys().next().value;
      if (oldest) replayGuards.delete(oldest);
    }
    guard = new Gbp2ReplayGuard(0);
    replayGuards.set(clientKey, guard);
  }
  return guard;
}

function getOrCreateSession(chipPath = "sairam/pragati-primary-64", mode: DeviceRoleMode = "primary-cloud-os"): GsicSplitDeviceSession {
  const key = `${chipPath}:${mode}`;
  let session = deviceSessions.get(key);
  if (!session) {
    if (deviceSessions.size >= MAX_DEVICE_SESSIONS) {
      const oldest = deviceSessions.keys().next().value;
      if (oldest) deviceSessions.delete(oldest);
    }
    session = new GsicSplitDeviceSession({ chipPath, mode });
    session.pairViaQr();
    deviceSessions.set(key, session);
  }
  return session;
}

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const chipPath = searchParams.get("chip") ?? "sairam/pragati-primary-64";
  const mode = (searchParams.get("mode") as DeviceRoleMode) ?? "primary-cloud-os";
  const session = getOrCreateSession(chipPath, mode);
  const ticket = session.createQrPairingTicket();
  const frame = session.streamPrimaryCloudOsFrame();

  return NextResponse.json({
    ok: true,
    protocol: "GSIC-SPLIT/GBP-2 v26.0",
    chipPath: session.chipPath,
    instanceUuid: session.instanceUuid,
    mode: session.mode,
    paired: session.paired,
    pairedInMs: session.pairedInMs,
    ticket,
    frame,
    worldHash: session.worldHash,
    offlineCache: session.offlineCache,
  });
}

export async function POST(req: NextRequest) {
  const contentType = req.headers.get("content-type") ?? "";

  // Binary GBP-2 wire endpoint (ChaCha20-Poly1305 AEAD or HMAC-SHA256)
  if (contentType.includes("application/octet-stream")) {
    const raw = new Uint8Array(await req.arrayBuffer());
    const clientKey = req.headers.get("x-gsic-device-id")?.trim() || "default";
    const guard = getOrCreateReplayGuard(clientKey);
    const decoded = decodeGbp2Binary(raw, GBP2_DEFAULT_KEY, guard);
    if (!decoded.ok) {
      return NextResponse.json(
        { ok: false, code: decoded.code, error: decoded.message },
        { status: 400 }
      );
    }
    const replyBytes = encodeGbp2Binary(
      { t: "ACK", v: 2, what: `${decoded.frame.t}#${decoded.seq}` },
      decoded.seq + 1,
      { key: GBP2_DEFAULT_KEY, aead: true, nonceMs: Date.now() & 0xffffffff }
    );
    return new NextResponse(Buffer.from(replyBytes), {
      status: 200,
      headers: {
        "content-type": "application/octet-stream",
        "x-gsic-gbp2-authenticated": "true",
        "x-gsic-gbp2-seq": String(decoded.seq),
      },
    });
  }

  let body: {
    action: "pair" | "frame" | "virtio-input" | "manas-sensor" | "set-online";
    chipPath?: string;
    mode?: DeviceRoleMode;
    formFactor?: DeviceFormFactor;
    inputEvent?: VirtioInputEvent;
    sensorPacket?: DeviceSensorPacket;
    online?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "invalid JSON body" }, { status: 400 });
  }

  const session = getOrCreateSession(
    body.chipPath ?? "sairam/pragati-primary-64",
    body.mode ?? "primary-cloud-os"
  );

  if (body.action === "pair") {
    const handshake = session.pairViaQr();
    return NextResponse.json({ ok: true, handshake, ticket: session.createQrPairingTicket() });
  }

  if (body.action === "frame") {
    const frame = session.streamPrimaryCloudOsFrame();
    return NextResponse.json({ ok: true, frame, worldHash: session.worldHash });
  }

  if (body.action === "virtio-input" && body.inputEvent) {
    const res = session.sendVirtioInput(body.inputEvent);
    const frame = session.streamPrimaryCloudOsFrame();
    return NextResponse.json({
      ok: true,
      appliedLive: res.appliedLive,
      queuedOffline: res.queuedOffline,
      worldHash: res.worldHash,
      frame,
    });
  }

  if (body.action === "manas-sensor" && body.sensorPacket) {
    const result = session.streamSensorToManasCoprocessor(body.sensorPacket);
    return NextResponse.json({ ok: true, result, worldHash: session.worldHash });
  }

  if (body.action === "set-online") {
    const status = session.setNetworkOnline(Boolean(body.online));
    return NextResponse.json({ ok: true, ...status, worldHash: session.worldHash });
  }

  return NextResponse.json({ ok: false, error: "unknown action" }, { status: 400 });
}
