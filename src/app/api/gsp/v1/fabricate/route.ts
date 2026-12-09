/**
 * GSIC-21 · GSP-1 · POST /api/gsp/v1/fabricate
 * The Virtual Fab over the wire: POST GSL source, receive a certified .gsa
 * artifact. The server runs the identical five-stage pipeline as the browser.
 */

import { gspBody, gspHandle, gspFail, gspOk } from "@/lib/gsic/gsp-http";
import { fabricate, serializeArtifact } from "@/lib/gsic/fabric";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  return gspHandle(async () => {
    const body = await gspBody(req);
    const gsl = body.gsl;
    if (typeof gsl !== "string" || gsl.length === 0) {
      return gspFail("GSP-E03", "Field \"gsl\" (GSL source text) is required", 400);
    }
    const parent = typeof body.parent === "string" ? body.parent : null;

    const r = fabricate(gsl, { parent });
    if (!r.ok || !r.artifact || !r.chip) {
      return gspFail(
        "GSP-E04",
        `Fabrication rejected at stage "${r.stage}"`,
        400,
        {
          stage: r.stage,
          errors: r.errors.slice(0, 8).map((e) => `line ${e.line}: ${e.message}`),
          lint: r.lint.filter((f) => f.severity === "error").slice(0, 8),
          vectors: r.vectorResults
            .filter((v) => !v.pass)
            .slice(0, 8)
            .map((v) => ({ ext: v.vector.ext, expected: v.expected, got: v.got })),
        }
      );
    }

    const art = r.artifact;
    return gspOk({
      artifactId: art.integrity.artifactId,
      artifactText: serializeArtifact(art),
      chip: art.chip.name,
      extensions: art.chip.xins.length,
      vectors: {
        total: r.vectorResults.length,
        passed: r.vectorResults.filter((v) => v.pass).length,
      },
      areaMM2: art.resources.areaMM2,
      energyClass: art.resources.energyClass,
    });
  });
}
