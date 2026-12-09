/**
 * ============================================================================
 *  GSIC-21 · Audited SHA-256 (FIPS 180-4 via @noble/hashes)
 * ============================================================================
 *  Backed by audited @noble/hashes/sha2 with zero module-global mutable state
 *  so concurrent executions never share a scratchpad.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { sha256 } from "@noble/hashes/sha2.js";

/** Encode a JS string as UTF-8 bytes without pulling in Node's `Buffer`. */
export function utf8Bytes(str: string): Uint8Array {
  if (typeof TextEncoder !== "undefined") {
    return new TextEncoder().encode(str);
  }
  const out: number[] = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const lo = str.charCodeAt(++i);
      const cp = 0x10000 + (((c & 0x3ff) << 10) | (lo & 0x3ff));
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(out);
}

/** Compute the 32-byte SHA-256 digest of `input`. */
export function sha256Bytes(input: Uint8Array | string): Uint8Array {
  const msg = typeof input === "string" ? utf8Bytes(input) : input;
  return new Uint8Array(sha256(msg));
}

const HEX = "0123456789abcdef";

/** Compute the lowercase 64-character hex SHA-256 digest of `input`. */
export function sha256Hex(input: Uint8Array | string): string {
  const bytes = sha256Bytes(input);
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += HEX[(b >> 4) & 0xf] + HEX[b & 0xf];
  }
  return out;
}

/** First 8 hex characters of a 64-character SHA-256 hex digest. */
export function shortHash(fullHex: string): string {
  return fullHex.slice(0, 8);
}

