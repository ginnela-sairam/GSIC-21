/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1/sessions/{id}/tx
 * Drain the TX bytes the chip has spoken since the last drain.
 * (Read-side convenience; the session's stateHash already covers ALL tx.)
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
    return gspOk(mgr.drainTx(id));
  });
}
