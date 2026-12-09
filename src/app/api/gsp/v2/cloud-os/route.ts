import { NextResponse } from "next/server";
import { gspBody, gspHandle, gspOk } from "@/lib/gsic/gsp-http";
import {
  encodeGsp2StreamFrame,
  getCloudChipOsManager,
  Gsp2StreamChannel,
  runCloudChipOsAcceptanceGate,
} from "@/lib/gsic/cloud-chip-os";

export async function GET() {
  return gspHandle(() => {
    const mgr = getCloudChipOsManager();
    const publicChips = mgr.listPublicChips();
    const s3Objects = mgr.listS3Objects();
    return gspOk({
      protocol: "GSP-2 v2.5 (Cloud-Chip OS)",
      persistence: "PostgreSQL 16 / SQLite-WAL + S3 / Cloudflare R2",
      sandbox: "Linux seccomp-bpf + cgroups v2 isolated workers (<500ms binary wake)",
      streaming: ["Binary WebSockets (GSP2)", "WebTransport / QUIC (:4433/udp)", "60fps H.264/AV1 Display", "48kHz Audio/DMA"],
      publicChips,
      s3Objects,
      crossTenantBlockedCount: mgr.crossTenantBlockedCount,
    });
  });
}

export async function POST(req: Request) {
  return gspHandle(async () => {
    const body = await gspBody(req);
    const mgr = getCloudChipOsManager();
    const action = String(body.action ?? "info");

    if (action === "register_oauth") {
      const reg = mgr.registerOAuthUser({
        provider: (body.provider as "github" | "google" | "gsic-id") ?? "github",
        username: String(body.username ?? "developer"),
        email: String(body.email ?? "dev@gsic21.org"),
        plan: (body.plan as "free" | "pro" | "datacenter") ?? "pro",
      });
      return gspOk(reg, 201);
    }

    if (action === "load_test_100") {
      const count = Math.min(200, Math.max(10, Number(body.chipCount ?? 100)));
      const report = runCloudChipOsAcceptanceGate(count);
      return gspOk(report);
    }

    const auth = mgr.authenticate({
      authorization: req.headers.get("authorization"),
      apiKey: req.headers.get("x-gsic-api-key"),
    });

    if (action === "create_instance") {
      const inst = mgr.createChipInstance(auth, {
        chipSlug: typeof body.chipSlug === "string" ? body.chipSlug : undefined,
        chipName: typeof body.chipName === "string" ? body.chipName : undefined,
        builtinId: typeof body.builtinId === "string" ? body.builtinId : "pragati",
        gasm: typeof body.gasm === "string" ? body.gasm : "LDI R1, 42\nTXD R1\nHALT 0",
        isPublic: body.isPublic !== false,
      });
      return gspOk(inst, 201);
    }

    if (action === "hibernate") {
      const snap = mgr.hibernateInstance(auth, String(body.instanceId ?? ""));
      return gspOk(snap);
    }

    if (action === "wake") {
      const woken = mgr.wakeInstance(auth, String(body.instanceId ?? ""));
      return gspOk(woken);
    }

    if (action === "fork") {
      const forked = mgr.forkPublicChip(
        auth,
        String(body.sourceUser ?? "sairam"),
        String(body.sourceChip ?? "pragati-primary-64"),
        typeof body.customSlug === "string" ? body.customSlug : undefined
      );
      return gspOk(forked, 201);
    }

    if (action === "gsp2_stream") {
      const instanceId = String(body.instanceId ?? "");
      const channel = (Number(body.channel ?? Gsp2StreamChannel.IO_PINS_RX_TX) as Gsp2StreamChannel);
      const rawFrame = encodeGsp2StreamFrame({
        channel,
        flags: 1,
        seq: Number(body.seq ?? 1),
        cycle: 0,
        ereg: 0,
        payload: new Uint8Array(Array.isArray(body.payload) ? body.payload : [0, 1]),
      });
      const res = mgr.exchangeGsp2BinaryFrame(auth, instanceId, rawFrame);
      return NextResponse.json({
        ok: true,
        data: {
          latencyMs: res.latencyMs,
          channel: res.decodedResponse.channel,
          seq: res.decodedResponse.seq,
          cycle: res.decodedResponse.cycle,
          ereg: res.decodedResponse.ereg,
          crc32: res.decodedResponse.crc32,
          payloadBytes: Array.from(res.decodedResponse.payload),
        },
      });
    }

    return gspOk({ authenticatedAs: auth });
  });
}
