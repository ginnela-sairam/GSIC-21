/**
 * GSIC-21 · GSP-1 · /api/gsp/v1/sessions
 *   GET  — list live sessions
 *   POST — create a session: POST an artifact (.gsa) or name a built-in chip,
 *          plus the GASM program. The chip now runs SERVER-SIDE.
 */

import { gspBody, gspHandle, gspFail, gspOk } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";
import { GSP_LIMITS, type SessionOrigin } from "@/lib/gsic/gsp";

export const dynamic = "force-dynamic";

export async function GET() {
  return gspHandle(() => {
    const mgr = getSessionManager();
    return gspOk(mgr.list());
  });
}

export async function POST(req: Request) {
  return gspHandle(async () => {
    const body = await gspBody(req);
    const gasm = body.gasm;
    if (typeof gasm !== "string" || gasm.length === 0) {
      return gspFail("GSP-E03", "Field \"gasm\" (assembly source) is required", 400);
    }
    if (gasm.length > GSP_LIMITS.maxGasmBytes) {
      return gspFail("GSP-E03", "GASM source exceeds the size limit", 400, {
        bytes: gasm.length,
        limit: GSP_LIMITS.maxGasmBytes,
      });
    }

    const artifact = typeof body.artifact === "string" ? body.artifact : undefined;
    const builtinId = typeof body.builtinId === "string" ? body.builtinId : undefined;
    if (!artifact && !builtinId) {
      return gspFail(
        "GSP-E03",
        "Provide either \"artifact\" (serialized .gsa text) or \"builtinId\" (pragati | pragati-gsl | aryabhata | gagan)",
        400
      );
    }
    if (artifact && artifact.length > GSP_LIMITS.maxArtifactBytes) {
      return gspFail("GSP-E03", "Artifact exceeds the size limit", 400, {
        bytes: artifact.length,
        limit: GSP_LIMITS.maxArtifactBytes,
      });
    }

    let clockHz = 0;
    if (body.clockHz !== undefined) {
      if (typeof body.clockHz !== "number" || !Number.isFinite(body.clockHz)) {
        return gspFail("GSP-E03", "Field \"clockHz\" must be a number", 400);
      }
      clockHz = Math.floor(body.clockHz);
      if (clockHz !== 0 && (clockHz < GSP_LIMITS.clockHzMin || clockHz > GSP_LIMITS.clockHzMax)) {
        return gspFail(
          "GSP-E03",
          `clockHz must be 0 (manual) or ${GSP_LIMITS.clockHzMin}..${GSP_LIMITS.clockHzMax}`,
          400
        );
      }
    }

    const origin: SessionOrigin = artifact
      ? { kind: "artifact", chipName: "", artifactText: artifact, gasm, clockHz }
      : {
          kind: "builtin",
          chipName: "",
          builtinId: builtinId!,
          gasm,
          clockHz,
        };

    const mgr = getSessionManager();
    return gspOk(mgr.create(origin), 201);
  });
}
