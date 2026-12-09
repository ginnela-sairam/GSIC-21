/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/sessions/{id}/run
 * Run the server-side chip: to HALT, for N cycles, or one STEP.
 * Every run is journaled — replay reproduces it exactly.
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
    const mode = body.mode ?? "halt";
    if (mode !== "halt" && mode !== "cycles" && mode !== "step") {
      return gspFail("GSP-E03", "Field \"mode\" must be \"halt\" | \"cycles\" | \"step\"", 400);
    }
    let n: number | undefined;
    if (body.n !== undefined) {
      if (typeof body.n !== "number" || !Number.isInteger(body.n) || body.n < 1) {
        return gspFail("GSP-E03", "Field \"n\" must be a positive integer", 400);
      }
      n = body.n;
    }
    const mgr = getSessionManager();
    return gspOk(mgr.run(id, mode, n));
  });
}
