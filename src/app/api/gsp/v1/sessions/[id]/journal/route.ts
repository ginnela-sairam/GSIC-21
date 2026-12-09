/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1/sessions/{id}/journal
 * The world-input journal: every pin, byte, run and reset — with the rolling
 * worldHash and the rest-point stateHash. This is the replayable truth.
 */

import { gspHandle, gspOk } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return gspHandle(async () => {
    const { id } = await params;
    const mgr = getSessionManager();
    return gspOk(mgr.journal(id));
  });
}
