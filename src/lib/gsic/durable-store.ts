/**
 * ============================================================================
 *  GSIC-21 · Durable Atomic Disk-Backed Persistence Store (JSON-WAL)
 * ============================================================================
 *  Author  : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)
 *  License : Apache-2.0
 *
 *  Persists multi-tenant registry chips, forks, stars, and federated cloud
 *  nodes to `.gsic-data/*.json` using atomic write-and-rename so state
 *  survives server restarts on Docker / Fly.io / VM hosts, while falling back
 *  gracefully to in-memory storage on read-only serverless runtimes.
 * ============================================================================
 */

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const DATA_DIR = process.env.VERCEL
  ? join(tmpdir(), "gsic-data")
  : resolve(process.cwd(), ".gsic-data");

export function readDurableJson<T>(filename: string, fallback: T): T {
  try {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "");
    const fullPath = join(DATA_DIR, safeName);
    if (!existsSync(fullPath)) return fallback;
    const raw = readFileSync(fullPath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeDurableJson<T>(filename: string, data: T): boolean {
  try {
    const safeName = filename.replace(/[^a-zA-Z0-9._-]/g, "");
    if (!existsSync(DATA_DIR)) {
      mkdirSync(DATA_DIR, { recursive: true });
    }
    const fullPath = join(DATA_DIR, safeName);
    const tmpPath = `${fullPath}.tmp.${process.pid}.${Date.now()}`;
    writeFileSync(tmpPath, JSON.stringify(data, null, 2), "utf8");
    renameSync(tmpPath, fullPath);
    return true;
  } catch {
    // Gracefully degrade on read-only serverless filesystems
    return false;
  }
}
