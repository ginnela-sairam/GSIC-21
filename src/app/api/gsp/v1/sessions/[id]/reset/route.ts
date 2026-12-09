/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/reset
 * Reload the program image. Journaled as a world event — a reset is part of
 * the reproducible history, not an escape from it.
 */

import { gspHandle, gspOk } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";

export const dynamic = "force-dynamic";

export async function POST(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return gspHandle(async () => {
    const { id } = await params;
    const mgr = getSessionManager();
    return gspOk(mgr.reset(id));
  });
}
