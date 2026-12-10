import { NextResponse } from "next/server";
import {
  runNativeWasmJitBenchmark,
  type JitBenchmarkResult,
} from "@/lib/gsic/native-jit-engine";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED_WORKLOADS = new Set<JitBenchmarkResult["workload"]>([
  "fnv-mix-loop",
  "matmul-accum",
  "crc-stream",
]);

export async function GET() {
  const result = runNativeWasmJitBenchmark("fnv-mix-loop", 500_000, "cloud-node");
  return NextResponse.json({
    ok: true,
    nodeEngine: "GSIC-21 Cloud-Node Native WASM/Cranelift JIT",
    result,
  });
}

export async function POST(req: Request) {
  let body: { workload?: string; iterations?: number } = {};
  try {
    body = (await req.json()) as { workload?: string; iterations?: number };
  } catch {
    return NextResponse.json(
      { ok: false, error: "Invalid JSON payload" },
      { status: 400 }
    );
  }

  const workload = ALLOWED_WORKLOADS.has(body.workload as JitBenchmarkResult["workload"])
    ? (body.workload as JitBenchmarkResult["workload"])
    : "fnv-mix-loop";
  const iterations =
    typeof body.iterations === "number" && Number.isFinite(body.iterations)
      ? Math.max(10_000, Math.min(Math.floor(body.iterations), 5_000_000))
      : 1_000_000;

  const result = runNativeWasmJitBenchmark(workload, iterations, "cloud-node");
  return NextResponse.json({
    ok: true,
    nodeEngine: "GSIC-21 Cloud-Node Native WASM/Cranelift JIT",
    result,
  });
}
