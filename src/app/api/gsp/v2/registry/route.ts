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

const globalForFederated = globalThis as unknown as {
  __gsicFederatedRegistryV2?: FederatedRegistryBundle;
};

function getLiveFederatedRegistry(): FederatedRegistryBundle {
  if (!globalForFederated.__gsicFederatedRegistryV2) {
    globalForFederated.__gsicFederatedRegistryV2 = seedFederatedRegistry();
  }
  return globalForFederated.__gsicFederatedRegistryV2;
}

export async function GET(req: NextRequest) {
  const reg = getLiveFederatedRegistry();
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
    transparencyLog: reg.transparencyLog,
    verification,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      action?: "publish" | "reset";
      slug?: string;
      namespace?: string;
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

    if (body.action === "reset") {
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
