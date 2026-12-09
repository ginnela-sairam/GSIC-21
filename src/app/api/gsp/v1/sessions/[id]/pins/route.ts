/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/pins
 * The world speaks: drive the chip's input pins. Accepts a single
 * {pin, value} or a batch {pins: [{pin, value}, ...]}. Journaled.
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

    let list: { pin: number; value: 0 | 1 }[] = [];
    if (Array.isArray(body.pins)) {
      for (const p of body.pins) {
        if (
          !p ||
          typeof p !== "object" ||
          typeof (p as { pin?: unknown }).pin !== "number" ||
          !Number.isInteger((p as { pin: number }).pin)
        ) {
          return gspFail("GSP-E03", "Each pin entry needs an integer \"pin\"", 400);
        }
        const value = (p as { value?: unknown }).value;
        if (value !== 0 && value !== 1 && value !== true && value !== false) {
          return gspFail("GSP-E03", "Pin \"value\" must be 0 or 1", 400);
        }
        list.push({
          pin: (p as { pin: number }).pin,
          value: value === 1 || value === true ? 1 : 0,
        });
      }
    } else if (typeof body.pin === "number") {
      const value = body.value;
      if (value !== 0 && value !== 1 && value !== true && value !== false) {
        return gspFail("GSP-E03", "Pin \"value\" must be 0 or 1", 400);
      }
      list.push({ pin: body.pin, value: value === 1 || value === true ? 1 : 0 });
    } else {
      return gspFail(
        "GSP-E03",
        "Body must be {pin, value} or {pins: [{pin, value}, ...]}",
        400
      );
    }
    if (list.length === 0) {
      return gspFail("GSP-E03", "No pin operations supplied", 400);
    }

    const mgr = getSessionManager();
    mgr.setPins(id, list);
    return gspOk(mgr.snapshot(id));
  });
}
