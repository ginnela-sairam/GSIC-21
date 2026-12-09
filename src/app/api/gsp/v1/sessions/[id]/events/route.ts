/**
 * GSIC-21 · GSP-1 · GET /api/gsp/v1/sessions/{id}/events
 * The live wire: Server-Sent Events stream of everything the session does —
 * runs (with TX bytes + output pins), world inputs, resets, notices.
 *
 * Attaching with clockHz > 0 starts the server-side live clock (each tick is
 * journaled with an exact instruction budget, so replay stays bit-exact).
 */

import { gspFail } from "@/lib/gsic/gsp-http";
import { getSessionManager } from "@/lib/gsic/gsp-server";
import { GSP_LIMITS, type GspEvent } from "@/lib/gsic/gsp";
import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const mgr = getSessionManager();

  // Validate before streaming — an unknown session must answer as JSON.
  try {
    mgr.get(id);
  } catch (e) {
    const message = e instanceof Error ? e.message : "unknown session";
    return gspFail("GSP-E01", message, 404, { id });
  }

  const encoder = new TextEncoder();
  let unsubscribe: (() => void) | null = null;
  let keepalive: ReturnType<typeof setInterval> | null = null;
  let closed = false;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const cleanup = () => {
        if (closed) return;
        closed = true;
        unsubscribe?.();
        if (keepalive) clearInterval(keepalive);
        try {
          controller.close();
        } catch {
          /* already closed */
        }
      };

      const send = (ev: GspEvent) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(ev)}\n\n`));
        } catch {
          // Dead connection — release the subscriber NOW so the tick engine
          // and the reaper see the truth immediately.
          cleanup();
        }
      };

      // Hello: current state, so a late subscriber syncs immediately.
      const snap = mgr.snapshot(id);
      send({
        type: "session",
        id: snap.id,
        chip: snap.chip,
        cycle: snap.cycle,
        ereg: snap.ereg,
        state: snap.state,
      });

      unsubscribe = mgr.subscribe(id, send);

      keepalive = setInterval(() => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(`: keepalive\n\n`));
        } catch {
          cleanup();
        }
      }, GSP_LIMITS.keepaliveMs);

      req.signal.addEventListener("abort", cleanup);
    },
    cancel() {
      closed = true;
      unsubscribe?.();
      if (keepalive) clearInterval(keepalive);
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "content-type": "text/event-stream; charset=utf-8",
      "cache-control": "no-cache, no-transform",
      connection: "keep-alive",
      "x-accel-buffering": "no",
    },
  });
}
