/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/rx
 * Feed the chip's serial RX stream: {text: "..."} or {bytes: [...]}. Journaled.
 */

import { gspBody, gspHandle, gspFail, gspOk } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";

export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return gspHandle(async () => {
    const { id } = await params;
    const body = await gspBody(req);

    let bytes: number[] = [];
    if (typeof body.text === "string") {
      for (let i = 0; i < body.text.length; i++) {
        bytes.push(body.text.charCodeAt(i) & 0xff);
      }
    } else if (Array.isArray(body.bytes)) {
      for (const b of body.bytes) {
        if (typeof b !== "number" || !Number.isInteger(b) || b < 0 || b > 255) {
          return gspFail("GSP-E03", "RX bytes must be integers 0..255", 400);
        }
        bytes.push(b);
      }
    } else {
      return gspFail("GSP-E03", "Body must be {text} or {bytes: [...]}", 400);
    }
    if (bytes.length === 0) {
      return gspFail("GSP-E03", "No RX bytes supplied", 400);
    }

    const mgr = getSessionManager();
    mgr.feedRx(id, bytes);
    return gspOk(mgr.snapshot(id));
  });
}
