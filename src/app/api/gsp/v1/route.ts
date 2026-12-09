/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1 — the machine-readable protocol descriptor.
 * Any client can discover the protocol: version, endpoints, limits, contracts.
 */

import { gspHandle, gspOk } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";
import { protocolDescriptor } from "@/lib/gsic/gsp";

export const dynamic = "force-dynamic";

export async function GET() {
  return gspHandle(() => {
    const mgr = getSessionManager();
    return gspOk(protocolDescriptor(mgr.list().length));
  });
}
