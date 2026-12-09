import { gspBody, gspHandle, gspOk } from "@/lib/gsic/gsp-http";
import {
  encodeGsp2StreamFrame,
  getCloudChipOsManager,
  Gsp2StreamChannel,
} from "@/lib/gsic/cloud-chip-os";

export async function GET(
  _req: Request,
  context: { params: Promise<{ user: string; chip: string }> }
) {
  return gspHandle(async () => {
    const { user, chip } = await context.params;
    const mgr = getCloudChipOsManager();
    const record = mgr.getPublicChipByPath(user, chip);
    return gspOk({
      publicUrl: `/c/${record.ownerUsername}/${record.chipSlug}`,
      chip: record,
      s3Objects: mgr.listS3Objects(record.tenantId),
    });
  });
}

export async function POST(
  req: Request,
  context: { params: Promise<{ user: string; chip: string }> }
) {
  return gspHandle(async () => {
    const { user, chip } = await context.params;
    const body = await gspBody(req);
    const mgr = getCloudChipOsManager();
    const action = String(body.action ?? "fork");

    if (action === "fork") {
      const targetUser = String(body.targetUsername ?? "cloud-builder");
      const reg = mgr.registerOAuthUser({
        provider: "github",
        username: targetUser,
        email: `${targetUser}@gsic21.org`,
        plan: "pro",
      });
      const forked = mgr.forkPublicChip(
        reg.auth,
        user,
        chip,
        typeof body.customSlug === "string" ? body.customSlug : undefined
      );
      return gspOk(
        {
          ...forked,
          issuedJwt: reg.jwt,
          issuedApiKey: reg.apiKey,
        },
        201
      );
    }

    // Live sandboxed stream interaction on the public chip
    const record = mgr.getPublicChipByPath(user, chip);
    const ownerReg = mgr.registerOAuthUser({
      provider: "github",
      username: record.ownerUsername,
      email: `${record.ownerUsername}@gsic21.org`,
    });
    const channel = (Number(body.channel ?? Gsp2StreamChannel.DISPLAY_60FPS) as Gsp2StreamChannel);
    const frame = encodeGsp2StreamFrame({
      channel,
      flags: 1,
      seq: Number(body.seq ?? 1),
      cycle: 0,
      ereg: 0,
      payload: new Uint8Array(Array.isArray(body.payload) ? body.payload : [0, 1]),
    });
    const exchanged = mgr.exchangeGsp2BinaryFrame(ownerReg.auth, record.id, frame);
    return gspOk({
      instanceId: record.id,
      latencyMs: exchanged.latencyMs,
      seq: exchanged.decodedResponse.seq,
      cycle: exchanged.decodedResponse.cycle,
      ereg: exchanged.decodedResponse.ereg,
      crc32: exchanged.decodedResponse.crc32,
      payloadBytes: Array.from(exchanged.decodedResponse.payload),
    });
  });
}
