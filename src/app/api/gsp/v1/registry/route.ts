/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1/registry
 * The chip registry over the wire (read-only): browse the seed genome,
 * search it, and fetch a full listing with its payload. The wire serves
 * LISTINGS; proof still runs client-side at install time — the registry
 * trusts nothing, not even its own server.
 *
 *   GET /api/gsp/v1/registry                     → the whole genome (listings)
 *   GET /api/gsp/v1/registry?q=math&kind=chip    → filtered + ranked search
 *   GET /api/gsp/v1/registry?id=ARYABHATA-G1@…   → one full entry + payload
 */

import { gspHandle, gspOk, gspFail } from "@/lib/gsic/gsp-http";
import { SEED_GENOME } from "@/lib/gsic/seed-registry";
import {
  search,
  registryStateHash,
  type RegistryKind,
} from "@/lib/gsic/registry";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return gspHandle(async () => {
    const url = new URL(req.url);
    const id = url.searchParams.get("id");

    if (id) {
      const entry = SEED_GENOME.entries.find((e) => e.id === id);
      if (!entry) {
        return gspFail("GSP-E02", `Registry entry '${id}' not found`, 404);
      }
      return gspOk({
        entry,
        stateHash: registryStateHash(SEED_GENOME),
      });
    }

    const q = url.searchParams.get("q") ?? "";
    const kind = url.searchParams.get("kind") as RegistryKind | null;
    const tag = url.searchParams.get("tag");
    const namespace = url.searchParams.get("namespace");

    if (kind && !["chip", "board", "system", "kernel", "program"].includes(kind)) {
      return gspFail("GSP-E03", `Unknown kind '${kind}'`, 400);
    }

    const { rows, total } = search(SEED_GENOME, {
      q,
      kind: kind ?? undefined,
      tag: tag ?? undefined,
      namespace: namespace ?? undefined,
    });

    const byId = new Map(SEED_GENOME.entries.map((e) => [e.id, e]));
    return gspOk({
      registry: {
        name: SEED_GENOME.gsr.name,
        format: SEED_GENOME.gsr.format,
        revision: SEED_GENOME.gsr.revision,
        entryCount: SEED_GENOME.entries.length,
        stateHash: registryStateHash(SEED_GENOME),
      },
      counts: {
        chip: SEED_GENOME.entries.filter((e) => e.kind === "chip").length,
        board: SEED_GENOME.entries.filter((e) => e.kind === "board").length,
        system: SEED_GENOME.entries.filter((e) => e.kind === "system").length,
        kernel: SEED_GENOME.entries.filter((e) => e.kind === "kernel").length,
        program: SEED_GENOME.entries.filter((e) => e.kind === "program").length,
      },
      matched: rows.length,
      total,
      results: rows.slice(0, 64).map((r) => {
        const e = byId.get(r.id)!;
        return {
          id: e.id,
          kind: e.kind,
          name: e.name,
          namespace: e.namespace,
          version: e.version,
          desc: e.desc,
          tags: e.tags,
          stars: e.stars.length,
          signed: !!e.signature,
          forkOf: e.forkOf,
          score: r.score,
        };
      }),
    });
  });
}
