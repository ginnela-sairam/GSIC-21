/**
 * GSIC-21 · GSP-1 HTTP helpers — the envelope, the errors, the glue.
 * Shared by every /api/gsp/v1 route handler. (Iteration 4 "PROTOCOL")
 */

import { NextResponse } from "next/server";
import { GspSessionError } from "@/lib/gsic/gsp-server";
import { GSP_LIMITS, type GspEnvelope, type GspError, type GspErrorCode } from "@/lib/gsic/gsp";

export function gspOk<T>(data: T, status = 200): NextResponse {
  return NextResponse.json({ ok: true, data } satisfies GspEnvelope<T>, { status });
}

export function gspFail(
  code: GspErrorCode,
  message: string,
  status: number,
  detail?: unknown
): NextResponse {
  const error: GspError = detail === undefined ? { code, message } : { code, message, detail };
  return NextResponse.json({ ok: false, error } satisfies GspEnvelope<never>, { status });
}

/** Map protocol errors to HTTP status codes (spec §8). */
function statusOf(code: string): number {
  switch (code) {
    case "GSP-E01":
      return 404; // unknown session
    case "GSP-E02":
    case "GSP-E03":
    case "GSP-E04":
    case "GSP-E08":
    case "GSP-E09":
    case "GSP-E10":
    case "GSP-E13":
      return 400; // bad request / admission failure
    case "GSP-E15":
      return 403; // authentication failed or cross-tenant isolation denied
    case "GSP-E05":
    case "GSP-E06":
    case "GSP-E07":
    case "GSP-E16":
      return 429; // resource limits / quota / rate limit exceeded
    case "GSP-E12":
      return 409; // state conflict
    case "GSP-E11":
      return 500; // determinism violation — an alarm, not a client error
    default:
      return 500;
  }
}

/** Wrap a route body: GspSessionError → envelope; anything else → GSP-E14.
 *
 *  NOTE: we recognize protocol errors by SHAPE, not instanceof — Next dev
 *  HMR and edge/server bundling can load two copies of gsp-server.ts, and
 *  instanceof would silently fail across them. `name` + `code` never lie.
 */
function isGspSessionError(e: unknown): e is { code: string; message: string; detail?: unknown } {
  return (
    typeof e === "object" &&
    e !== null &&
    (e as { name?: unknown }).name === "GspSessionError" &&
    typeof (e as { code?: unknown }).code === "string"
  );
}

export async function gspHandle(fn: () => Promise<Response> | Response): Promise<Response> {
  try {
    return await fn();
  } catch (e) {
    if (isGspSessionError(e)) {
      return gspFail(e.code as GspErrorCode, e.message, statusOf(e.code), e.detail);
    }
    const message = e instanceof Error ? e.message : String(e);
    return gspFail("GSP-E14", `Internal runtime error: ${message}`, 500);
  }
}

/** Parse a JSON request body with strict body size enforcement, or fail with GSP-E03. */
export async function gspBody(
  req: Request,
  maxBytes: number = GSP_LIMITS.maxRequestBodyBytes
): Promise<Record<string, unknown>> {
  const contentLengthHeader = req.headers.get("content-length");
  if (contentLengthHeader !== null) {
    const contentLen = Number(contentLengthHeader);
    if (Number.isFinite(contentLen) && contentLen > maxBytes) {
      throw new GspSessionError("GSP-E03", "Request body exceeds maximum size limit", {
        bytes: contentLen,
        limit: maxBytes,
      });
    }
  }
  let rawText: string;
  try {
    rawText = await req.text();
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new GspSessionError("GSP-E03", `Invalid request body stream: ${message}`);
  }
  const byteLen = new TextEncoder().encode(rawText).byteLength;
  if (byteLen > maxBytes) {
    throw new GspSessionError("GSP-E03", "Request body exceeds maximum size limit", {
      bytes: byteLen,
      limit: maxBytes,
    });
  }
  try {
    const body = JSON.parse(rawText);
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
      throw new Error("body must be a JSON object");
    }
    return body as Record<string, unknown>;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    throw new GspSessionError("GSP-E03", `Invalid request body: ${message}`);
  }
}
