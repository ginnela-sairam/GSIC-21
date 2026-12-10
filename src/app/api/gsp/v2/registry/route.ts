/**
 * ============================================================================
 *  GSIC-21 · GSP-2 OCI / Git-Backed Federated Chip Registry API
 *  Endpoint: /api/gsp/v2/registry
 * ============================================================================
 *  - GET  /api/gsp/v2/registry
 *      Returns the OCI Image Manifest v2 + Git-backed Federated Registry with
 *      10 verified cloud chips, full 256-bit SHA-256 content & manifest digests,
 *      pinned namespace Ed25519 keys, and the Sigstore/Rekor RFC 6962
 *      Transparency Log (with Merkle root & inclusion proofs).
 *      Query parameters: ?q= & ?namespace= & ?slug= & ?tag= & ?role=
 *  - POST /api/gsp/v2/registry
 *      Authenticated `gsic21 publish` endpoint. Requires Bearer token or
 *      `token` field matching a pinned namespace identity, fabricates &
 *      self-certifies the chip payload, computes full 256-bit SHA-256 OCI
 *      digests, appends a `hashedrekord` entry to the transparency log, and
 *      returns the RFC 6962 Merkle inclusion proof.
 * ============================================================================
 */

import { NextRequest, NextResponse } from "next/server";
import {
  publishFederatedChip,
  seedFederatedRegistry,
  verifyFederatedRegistry,
  type ChipDeploymentRole,
  type FederatedRegistryBundle,
} from "@/lib/gsic/registry";
import type { GafArtifact } from "@/lib/gsic/fabric";
import { readDurableJson, writeDurableJson } from "@/lib/gsic/durable-store";

interface CommunitySocialMeta {
  stars: Record<string, string[]>;
  forks: Array<{
    id: string;
    sourceSlug: string;
    forkSlug: string;
    owner: string;
    createdAt: string;
  }>;
}

const SOCIAL_STORE_FILE = "registry-community.json";

const globalForFederated = globalThis as unknown as {
  __gsicFederatedRegistryV2?: FederatedRegistryBundle;
  __gsicSocialMeta?: CommunitySocialMeta;
};

function getSocialMeta(): CommunitySocialMeta {
  if (!globalForFederated.__gsicSocialMeta) {
    globalForFederated.__gsicSocialMeta = readDurableJson<CommunitySocialMeta>(
      SOCIAL_STORE_FILE,
      {
        stars: {
          "sairam/pragati-primary-64": ["sairam", "gsic.tsc"],
          "gsic-foundation/manas-x-vision-npu": ["sairam"],
        },
        forks: [],
      }
    );
  }
  return globalForFederated.__gsicSocialMeta;
}

function saveSocialMeta(meta: CommunitySocialMeta): boolean {
  globalForFederated.__gsicSocialMeta = meta;
  return writeDurableJson(SOCIAL_STORE_FILE, meta);
}

function getLiveFederatedRegistry(): FederatedRegistryBundle {
  if (!globalForFederated.__gsicFederatedRegistryV2) {
    globalForFederated.__gsicFederatedRegistryV2 = seedFederatedRegistry();
  }
  return globalForFederated.__gsicFederatedRegistryV2;
}

export async function GET(req: NextRequest) {
  const reg = getLiveFederatedRegistry();
  const social = getSocialMeta();
  const url = new URL(req.url);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const namespace = url.searchParams.get("namespace")?.trim().toLowerCase();
  const slug = url.searchParams.get("slug")?.trim().toLowerCase();
  const tag = url.searchParams.get("tag")?.trim().toLowerCase();
  const role = url.searchParams.get("role")?.trim().toLowerCase();

  let listings = reg.listings;
  if (namespace) {
    listings = listings.filter((l) => l.namespace.toLowerCase() === namespace);
  }
  if (slug) {
    listings = listings.filter((l) => l.slug.toLowerCase() === slug);
  }
  if (tag) {
    listings = listings.filter((l) => l.tags.some((t) => t.toLowerCase() === tag));
  }
  if (role) {
    listings = listings.filter((l) => l.role.toLowerCase() === role);
  }
  if (q) {
    const tokens = q.split(/\s+/).filter(Boolean);
    listings = listings.filter((l) => {
      const hay = [
        l.slug,
        l.namespace,
        l.coordinate,
        l.title,
        l.description,
        l.arch,
        l.role,
        ...l.tags,
        ...l.capabilities,
      ]
        .join(" ")
        .toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }

  const verification = verifyFederatedRegistry(reg);

  return NextResponse.json({
    ok: verification.ok,
    format: reg.format,
    registryUrl: reg.registryUrl,
    gitRepoUrl: reg.gitRepoUrl,
    logID: reg.logID,
    merkleRoot: reg.merkleRoot,
    treeSize: reg.treeSize,
    pinnedNamespaces: reg.pinnedNamespaces,
    totalSeeded: reg.listings.length,
    count: listings.length,
    listings,
    community: social,
    transparencyLog: reg.transparencyLog,
    verification,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "publish" | "reset" | "star" | "fork";
      slug?: string;
      namespace?: string;
      owner?: string;
      newSlug?: string;
      version?: string;
      arch?: "RV64GC-X" | "AISC-1";
      role?: ChipDeploymentRole;
      title?: string;
      description?: string;
      tags?: string[];
      capabilities?: string[];
      license?: string;
      gslSource?: string;
      artifact?: GafArtifact;
      token?: string;
    };

    if (body.action === "star") {
      const targetSlug = (body.slug ?? "").trim().slice(0, 80);
      const actor = (body.owner ?? body.namespace ?? "sairam")
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, "")
        .slice(0, 40) || "sairam";
      if (!targetSlug) {
        return NextResponse.json({ ok: false, error: "GR-E05: missing slug to star" }, { status: 400 });
      }
      const social = getSocialMeta();
      const existing = new Set(social.stars[targetSlug] ?? []);
      existing.add(actor);
      social.stars[targetSlug] = Array.from(existing).sort();
      const persisted = saveSocialMeta(social);
      return NextResponse.json({
        ok: true,
        action: "star",
        persisted,
        slug: targetSlug,
        stars: social.stars[targetSlug],
      });
    }

    if (body.action === "fork") {
      const sourceSlug = (body.slug ?? "").trim().slice(0, 80);
      const owner = (body.owner ?? body.namespace ?? "sairam")
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, "")
        .slice(0, 40) || "sairam";
      const chipName = (body.newSlug ?? `${sourceSlug.split("/").pop() ?? "chip"}-fork`)
        .trim()
        .replace(/[^a-zA-Z0-9._-]/g, "")
        .slice(0, 48);
      if (!sourceSlug) {
        return NextResponse.json({ ok: false, error: "GR-E05: missing source slug to fork" }, { status: 400 });
      }
      const forkSlug = `${owner}/${chipName}`;
      const social = getSocialMeta();
      const forkEntry = {
        id: `fork-${Date.now().toString(36)}`,
        sourceSlug,
        forkSlug,
        owner,
        createdAt: new Date().toISOString(),
      };
      social.forks = [forkEntry, ...social.forks.slice(0, 49)];
      const persisted = saveSocialMeta(social);
      return NextResponse.json({
        ok: true,
        action: "fork",
        persisted,
        fork: forkEntry,
        totalForks: social.forks.length,
      });
    }

    if (body.action === "reset") {
      const authToken = (req.headers.get("authorization") ?? body.token ?? "").replace(/^Bearer\s+/i, "").trim();
      const adminSecret = process.env.GSIC_ADMIN_TOKEN?.trim();
      if (!adminSecret || authToken.length !== adminSecret.length) {
        return NextResponse.json(
          { ok: false, error: "GR-E11: unauthorized registry reset request" },
          { status: 401 }
        );
      }
      const { timingSafeEqual } = await import("node:crypto");
      const allowedReset = timingSafeEqual(
        Buffer.from(authToken, "utf8"),
        Buffer.from(adminSecret, "utf8")
      );
      if (!allowedReset) {
        return NextResponse.json(
          { ok: false, error: "GR-E11: unauthorized registry reset request" },
          { status: 401 }
        );
      }
      globalForFederated.__gsicFederatedRegistryV2 = seedFederatedRegistry();
      return NextResponse.json({
        ok: true,
        action: "reset",
        treeSize: globalForFederated.__gsicFederatedRegistryV2.treeSize,
        merkleRoot: globalForFederated.__gsicFederatedRegistryV2.merkleRoot,
      });
    }

    const authHeader = req.headers.get("authorization");
    const token = authHeader ?? body.token ?? "";
    const namespace = (body.namespace ?? "community").trim();
    const slug = (body.slug ?? "").trim();

    if (!slug) {
      return NextResponse.json(
        { ok: false, error: "GR-E05: missing 'slug' for federated chip publish" },
        { status: 400 }
      );
    }

    const current = getLiveFederatedRegistry();
    const published = publishFederatedChip(current, {
      slug,
      namespace,
      version: body.version,
      arch: body.arch,
      role: body.role,
      title: body.title,
      description: body.description,
      tags: body.tags,
      capabilities: body.capabilities,
      license: body.license,
      gslSource: body.gslSource,
      artifact: body.artifact,
      token,
    });

    globalForFederated.__gsicFederatedRegistryV2 = published.bundle;

    return NextResponse.json(
      {
        ok: true,
        existing: published.existing,
        coordinate: published.listing.coordinate,
        ociReference: published.listing.ociReference,
        contentDigest: published.listing.contentDigest,
        manifestDigest: published.listing.manifestDigest,
        gitCommitOid: published.listing.gitCommitOid,
        merkleRoot: published.bundle.merkleRoot,
        treeSize: published.bundle.treeSize,
        listing: published.listing,
        rekorLogEntry: published.logEntry,
      },
      { status: published.existing ? 200 : 201 }
    );
  } catch (err) {
    const message = (err as Error).message ?? "publish failed";
    const isAuthErr = message.startsWith("GR-E11:");
    return NextResponse.json(
      { ok: false, error: message },
      { status: isAuthErr ? 401 : 400 }
    );
  }
}
