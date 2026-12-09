/**
 * ============================================================================
 *  GSIC-21 · GSP-1 Client SDK (Iteration 4 "PROTOCOL")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  One class, every endpoint, zero dependencies. Runs in the browser AND in
 *  Node/Bun — the seed of the Python/C/Rust SDKs promised in Iteration 19.
 *
 *      const gsp = new GspClient();            // same-origin by default
 *      const s   = await gsp.createSession({ builtinId: "pragati", gasm });
 *      await gsp.run(s.id, { mode: "halt" });
 *      const j   = await gsp.journal(s.id);    // the replayable truth
 *      const p   = await gsp.replay(s.id);     // p.match === true, always
 * ============================================================================
 */

import type {
  GspEnvelope,
  JournalReport,
  ReplayProof,
  RunReport,
  SessionDescriptor,
  SessionSnapshot,
  GspEvent,
  GsjExport,
} from "./gsp";

export interface CreateSessionRequest {
  /** Serialized .gsa artifact text — travels over the wire. */
  artifact?: string;
  /** Built-in chip id: pragati | pragati-gsl | aryabhata | gagan. */
  builtinId?: string;
  /** GASM program to assemble into the session. */
  gasm: string;
  /** Live-clock rate in instructions/sec (0 = manual runs). */
  clockHz?: number;
}

export class GspClientError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly detail?: unknown,
    public readonly status: number = 500
  ) {
    super(`${code}: ${message}`);
    this.name = "GspClientError";
  }
}

export class GspClient {
  constructor(public readonly baseUrl: string = "/api/gsp/v1") {}

  /* ------------------------------ core plumbing --------------------------- */

  private async request<T>(
    method: string,
    path: string,
    body?: unknown
  ): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers: body !== undefined ? { "content-type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const json = (await res.json()) as GspEnvelope<T>;
    if (!json.ok) {
      throw new GspClientError(
        json.error.code,
        json.error.message,
        json.error.detail,
        res.status
      );
    }
    return json.data;
  }

  /* -------------------------------- endpoints ----------------------------- */

  /** GET / — the machine-readable protocol descriptor. */
  describe(): Promise<ReturnType<typeof import("./gsp").protocolDescriptor>> {
    return this.request("GET", "");
  }

  /** POST /fabricate — GSL source → certified artifact (admission over the wire). */
  fabricate(gsl: string, parent?: string | null) {
    return this.request<{
      artifactId: string;
      artifactText: string;
      chip: string;
      extensions: number;
      vectors: { total: number; passed: number };
      areaMM2: number;
      energyClass: string;
    }>("POST", "/fabricate", { gsl, parent: parent ?? null });
  }

  /** POST /sessions — instantiate a chip server-side. */
  createSession(req: CreateSessionRequest): Promise<SessionDescriptor> {
    return this.request("POST", "/sessions", req);
  }

  /** GET /sessions — list live sessions. */
  listSessions(): Promise<SessionDescriptor[]> {
    return this.request("GET", "/sessions");
  }

  /** GET /sessions/{id} — full snapshot + rest-point hashes. */
  snapshot(id: string): Promise<SessionSnapshot> {
    return this.request("GET", `/sessions/${id}`);
  }

  /** DELETE /sessions/{id} — destroy. */
  destroy(id: string): Promise<{ destroyed: string }> {
    return this.request("DELETE", `/sessions/${id}`);
  }

  /** POST /sessions/{id}/run — run to halt, N cycles, or one step. */
  run(
    id: string,
    opts: { mode: "halt" | "cycles" | "step"; n?: number } = { mode: "halt" }
  ): Promise<RunReport> {
    return this.request("POST", `/sessions/${id}/run`, opts);
  }

  /** POST /sessions/{id}/reset — reload the program (journaled). */
  reset(id: string): Promise<SessionSnapshot> {
    return this.request("POST", `/sessions/${id}/reset`);
  }

  /** POST /sessions/{id}/clock — arm/pause the live clock (host action, not journaled). */
  setClock(id: string, running: boolean): Promise<{ clockRunning: boolean; cycle: number; state: string }> {
    return this.request("POST", `/sessions/${id}/clock`, { running });
  }

  /** POST /sessions/{id}/pins — drive input pins (journaled world inputs). */
  setPins(id: string, pins: { pin: number; value: 0 | 1 }[]): Promise<SessionSnapshot> {
    return this.request("POST", `/sessions/${id}/pins`, { pins });
  }

  /** POST /sessions/{id}/rx — feed the chip's RX stream (journaled). */
  feedRx(id: string, text: string): Promise<SessionSnapshot> {
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i) & 0xff);
    return this.request("POST", `/sessions/${id}/rx`, { bytes });
  }

  /** GET /sessions/{id}/tx — drain new TX bytes since the last drain. */
  drainTx(id: string): Promise<{ bytes: number[]; total: number }> {
    return this.request("GET", `/sessions/${id}/tx`);
  }

  /** GET /sessions/{id}/journal — the world-input journal + hashes. */
  journal(id: string): Promise<JournalReport> {
    return this.request("GET", `/sessions/${id}/journal`);
  }

  /** POST /sessions/{id}/replay — the deterministic replay proof. */
  replay(id: string): Promise<ReplayProof> {
    return this.request("POST", `/sessions/${id}/replay`);
  }

  /** GET /sessions/{id}/export — the .gsj session journal. */
  exportGsj(id: string): Promise<GsjExport> {
    return this.request("GET", `/sessions/${id}/export`);
  }

  /* --------------------------------- SSE ---------------------------------- */

  /**
   * Subscribe to the live event stream. Returns a disposer.
   * Uses EventSource in the browser; falls back to a fetch stream reader
   * (Bun/Node) where EventSource is unavailable.
   */
  events(id: string, onEvent: (ev: GspEvent) => void, onOpen?: () => void): () => void {
    const url = `${this.baseUrl}/sessions/${id}/events`;

    if (typeof EventSource !== "undefined") {
      const es = new EventSource(url);
      es.onopen = () => onOpen?.();
      es.onmessage = (m) => {
        try {
          onEvent(JSON.parse(m.data) as GspEvent);
        } catch {
          /* ignore malformed frames */
        }
      };
      return () => es.close();
    }

    // fetch-stream fallback (Bun / Node)
    const ctrl = new AbortController();
    void (async () => {
      try {
        const res = await fetch(url, { signal: ctrl.signal, headers: { accept: "text/event-stream" } });
        if (!res.body) return;
        onOpen?.();
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = "";
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buf += dec.decode(value, { stream: true });
          for (;;) {
            const idx = buf.indexOf("\n\n");
            if (idx < 0) break;
            const frame = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            for (const line of frame.split("\n")) {
              if (line.startsWith("data:")) {
                try {
                  onEvent(JSON.parse(line.slice(5)) as GspEvent);
                } catch {
                  /* ignore malformed frames */
                }
              }
            }
          }
        }
      } catch {
        /* aborted or connection lost — silent */
      }
    })();
    return () => ctrl.abort();
  }
}

/** Render TX bytes as readable text (mirrors the Foundry's UART rendering). */
export function txToText(bytes: number[]): string {
  let out = "";
  for (const b of bytes) {
    if (b === 10) out += "\n";
    else if (b === 13) out += "";
    else if (b === 9) out += "\t";
    else if (b >= 32 && b < 127) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, "0")}`;
  }
  return out;
}
