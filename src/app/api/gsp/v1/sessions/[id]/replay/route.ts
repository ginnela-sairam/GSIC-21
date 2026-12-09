/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/replay
 * THE TWIN PROOF: re-execute the session's origin + journal on a fresh
 * private machine and compare attestations. match === true is the protocol's
 * core guarantee — same chip, same determinism, anywhere.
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
    return gspOk(mgr.replay(id));
  });
}
