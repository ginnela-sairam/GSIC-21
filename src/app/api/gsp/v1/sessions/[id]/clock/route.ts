/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/clock
 * Arm or pause the server-side live clock: {running: true|false}.
 *
 * A HOST action, deliberately NOT a journal event: the journal records what
 * ran, never when — pausing the clock therefore cannot affect replay. This
 * is the deterministic freeze used by the Twin Proof.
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
    const running = body.running;
    if (typeof running !== "boolean") {
      return gspFail("GSP-E03", "Body must be {running: true|false}", 400);
    }
    const mgr = getSessionManager();
    return gspOk(mgr.setClock(id, running));
  });
}
