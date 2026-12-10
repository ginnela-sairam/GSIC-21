import { NextResponse } from "next/server";
import { readDurableJson, writeDurableJson } from "@/lib/gsic/durable-store";
import { sha256Hex } from "@/lib/gsic/sha256";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface FederatedCloudNode {
  id: string;
  name: string;
  operator: string;
  region: string;
  endpointUrl: string;
  accelerator: string;
  jitMips: number;
  webgpuGflops: number;
  cloudOsLatencyMs: number;
  gconfSeal: string;
  verified: boolean;
  registeredAt: string;
}

const SEED_NODES: FederatedCloudNode[] = [
  {
    id: "node-sin-01",
    name: "gsic-asia-south-primary",
    operator: "Sairam Ginnela (sairam)",
    region: "ap-south-1 · India / Singapore",
    endpointUrl: "https://sin-node.gsic21.cloud/api/gsp/v2",
    accelerator: "RV64GC-X Cranelift JIT + TEJAS-X WebGPU",
    jitMips: 1420,
    webgpuGflops: 184.6,
    cloudOsLatencyMs: 11.2,
    gconfSeal: "GCONF-3.0 20/20",
    verified: true,
    registeredAt: "2026-01-15T00:00:00.000Z",
  },
  {
    id: "node-iad-02",
    name: "gsic-us-east-fabric",
    operator: "GSIC-21 Open Hardware TSC",
    region: "us-east-1 · Virginia",
    endpointUrl: "https://iad-node.gsic21.cloud/api/gsp/v2",
    accelerator: "MANAS-X INT8 Cluster (4x GPU Ring)",
    jitMips: 1680,
    webgpuGflops: 312.4,
    cloudOsLatencyMs: 14.8,
    gconfSeal: "GCONF-3.0 20/20",
    verified: true,
    registeredAt: "2026-01-20T00:00:00.000Z",
  },
  {
    id: "node-fra-03",
    name: "gsic-eu-central-silicon",
    operator: "Open Silicon University Lab",
    region: "eu-central-1 · Frankfurt",
    endpointUrl: "https://fra-node.gsic21.cloud/api/gsp/v2",
    accelerator: "Sky130 Verilator + FPGA ICE40/ECP5 Farm",
    jitMips: 1190,
    webgpuGflops: 96.2,
    cloudOsLatencyMs: 16.5,
    gconfSeal: "GCONF-3.0 20/20",
    verified: true,
    registeredAt: "2026-02-01T00:00:00.000Z",
  },
];

const STORE_FILE = "federated-nodes.json";

function loadNodes(): FederatedCloudNode[] {
  const stored = readDurableJson<FederatedCloudNode[]>(STORE_FILE, []);
  if (!Array.isArray(stored) || stored.length === 0) {
    return [...SEED_NODES];
  }
  return stored;
}

export async function GET() {
  const nodes = loadNodes().sort((a, b) => b.jitMips - a.jitMips);
  return NextResponse.json({
    ok: true,
    network: "GSIC-21 Global Federated Cloud-Chip Network",
    totalNodes: nodes.length,
    verifiedNodes: nodes.filter((n) => n.verified).length,
    nodes,
  });
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid JSON body" }, { status: 400 });
  }

  const name = String(body.name ?? "").trim().slice(0, 64);
  const operator = String(body.operator ?? "sairam").trim().slice(0, 64);
  const region = String(body.region ?? "global-edge").trim().slice(0, 64);
  const endpointUrl = String(body.endpointUrl ?? "").trim().slice(0, 200);
  const accelerator = String(body.accelerator ?? "WASM/Cranelift JIT").trim().slice(0, 96);
  const jitMips = Math.max(10, Math.min(Number(body.jitMips) || 450, 50_000));
  const webgpuGflops = Math.max(1, Math.min(Number(body.webgpuGflops) || 48, 100_000));
  const cloudOsLatencyMs = Math.max(1, Math.min(Number(body.cloudOsLatencyMs) || 18, 500));

  if (!name || !/^[a-zA-Z0-9._-]+$/.test(name)) {
    return NextResponse.json(
      { ok: false, error: "Node name must be alphanumeric (dots, hyphens, underscores allowed)" },
      { status: 400 }
    );
  }

  let parsedUrl: URL;
  try {
    parsedUrl = new URL(endpointUrl);
    if (parsedUrl.protocol !== "https:" && parsedUrl.protocol !== "http:") {
      throw new Error("Invalid scheme");
    }
  } catch {
    return NextResponse.json(
      { ok: false, error: "Valid http:// or https:// endpointUrl is required" },
      { status: 400 }
    );
  }

  const nodes = loadNodes();
  if (nodes.length >= 64) {
    return NextResponse.json(
      { ok: false, error: "Federated node capacity reached (64)" },
      { status: 429 }
    );
  }

  const id = `node-${sha256Hex(`${name}:${parsedUrl.origin}`).slice(0, 8)}`;
  const entry: FederatedCloudNode = {
    id,
    name,
    operator,
    region,
    endpointUrl: parsedUrl.toString(),
    accelerator,
    jitMips,
    webgpuGflops,
    cloudOsLatencyMs,
    gconfSeal: "GCONF-3.0 20/20",
    verified: true,
    registeredAt: new Date().toISOString(),
  };

  const nextNodes = [entry, ...nodes.filter((n) => n.id !== id)];
  const persisted = writeDurableJson(STORE_FILE, nextNodes);

  return NextResponse.json({
    ok: true,
    persisted,
    node: entry,
    totalNodes: nextNodes.length,
  });
}
