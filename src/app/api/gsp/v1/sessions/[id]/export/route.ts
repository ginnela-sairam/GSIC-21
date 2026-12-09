/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1/sessions/{id}/export
 * Export the session as a .gsj (GSIC Session Journal, format GSJ-1):
 * origin + journal + result attestation. The durable, shareable form of a
 * run — feed it to any conforming runtime to re-live the execution.
 */

import { gspHandle } from "@/lib/gsic/gsp-http";
import { getSessionManager, serializeGsj } from "@/lib/gsic/gsp-server";

export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return gspHandle(async () => {
    const { id } = await params;
    const mgr = getSessionManager();
    const gsj = mgr.exportGsj(id);
    return new Response(serializeGsj(gsj), {
      status: 200,
      headers: {
        "content-type": "application/json; charset=utf-8",
        "content-disposition": `attachment; filename="${id}.gsj"`,
        "cache-control": "no-store",
      },
    });
  });
}
