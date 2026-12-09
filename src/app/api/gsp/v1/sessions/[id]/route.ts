/**
 * GSIC-21 · GSP-1 · /api/gsp/v1/sessions/{id}
 *   GET    — full snapshot: regs, pins, cycle, energy, hashes
 *   DELETE — destroy the session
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
    return gspOk(mgr.snapshot(id));
  });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return gspHandle(async () => {
    const { id } = await params;
    const mgr = getSessionManager();
    mgr.destroy(id);
    return gspOk({ destroyed: id });
  });
}
