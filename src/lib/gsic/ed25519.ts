/**
 * ============================================================================
 *  GSIC-21 · Audited Constant-Time Ed25519 + SHA-512 (RFC 8032 / FIPS 180-4)
 * ============================================================================
 *  Backed by audited constant-time @noble/curves/ed25519 and @noble/hashes/sha2.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { ed25519 } from "@noble/curves/ed25519.js";
import { sha512 as nobleSha512 } from "@noble/hashes/sha2.js";
import { utf8Bytes } from "./sha256";

/** Compute the 64-byte SHA-512 digest of `input`. */
export function sha512(input: Uint8Array | string): Uint8Array {
  const msg = typeof input === "string" ? utf8Bytes(input) : input;
  return new Uint8Array(nobleSha512(msg));
}

/** Lowercase 128-character hex SHA-512 digest. */
export function sha512Hex(input: Uint8Array | string): string {
  return bytesToHex(sha512(input));
}

export interface Ed25519KeyPair {
  /** 32-byte private seed (keep secret). */
  seed: Uint8Array;
  /** 32-byte compressed Edwards public key (safe to publish). */
  publicKey: Uint8Array;
}

/**
 * Derive an Ed25519 key pair from a 32-byte seed.
 * If `seed` is a string or not 32 bytes, it is hashed with SHA-512 and the
 * first 32 bytes are used as the RFC 8032 seed (deterministic key derivation
 * from a human phrase or key string).
 */
export function ed25519Keygen(seedInput: Uint8Array | string): Ed25519KeyPair {
  let seed: Uint8Array;
  if (typeof seedInput === "string") {
    seed = sha512(seedInput).subarray(0, 32);
  } else if (seedInput.length === 32) {
    seed = new Uint8Array(seedInput);
  } else {
    seed = sha512(seedInput).subarray(0, 32);
  }
  const publicKey = new Uint8Array(ed25519.getPublicKey(seed));
  return { seed, publicKey };
}

/**
 * Sign `message` with `keyPair` (or a 32-byte seed), returning the 64-byte
 * detached Ed25519 signature `R || S` using constant-time curve arithmetic.
 */
export function ed25519Sign(
  keyOrSeed: Ed25519KeyPair | Uint8Array | string,
  message: Uint8Array | string,
): Uint8Array {
  const kp =
    typeof keyOrSeed === "object" && "seed" in keyOrSeed
      ? keyOrSeed
      : ed25519Keygen(keyOrSeed);
  const msg = typeof message === "string" ? utf8Bytes(message) : message;
  return new Uint8Array(ed25519.sign(msg, kp.seed));
}

/**
 * Verify a 64-byte Ed25519 `signature` over `message` against the 32-byte
 * `publicKey` under strict RFC 8032 rules. Never throws on malformed input —
 * returns `false`.
 */
export function ed25519Verify(
  publicKey: Uint8Array,
  message: Uint8Array | string,
  signature: Uint8Array,
): boolean {
  if (!(publicKey instanceof Uint8Array) || publicKey.length !== 32) return false;
  if (!(signature instanceof Uint8Array) || signature.length !== 64) return false;
  const msg = typeof message === "string" ? utf8Bytes(message) : message;
  try {
    return ed25519.verify(signature, msg, publicKey, { zip215: false });
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------------- *
 *  3 · Hex helpers
 * ------------------------------------------------------------------------- */

const HEX = "0123456789abcdef";

export function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    out += HEX[(b >> 4) & 0xf] + HEX[b & 0xf];
  }
  return out;
}

export function hexToBytes(hex: string): Uint8Array | null {
  const clean = hex.trim().toLowerCase();
  if (clean.length % 2 !== 0) return null;
  if (!/^[0-9a-f]*$/.test(clean)) return null;
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function ed25519KeypairFromSeed(seedHexOrPhrase: string): {
  privateKeyHex: string;
  publicKeyHex: string;
  seed: Uint8Array;
  publicKey: Uint8Array;
} {
  const rawSeed = hexToBytes(seedHexOrPhrase);
  const kp = rawSeed && rawSeed.length === 32 ? ed25519Keygen(rawSeed) : ed25519Keygen(seedHexOrPhrase);
  return {
    privateKeyHex: bytesToHex(kp.seed),
    publicKeyHex: bytesToHex(kp.publicKey),
    seed: kp.seed,
    publicKey: kp.publicKey,
  };
}

export function ed25519SignHex(message: Uint8Array | string, privateKeyHex: string): string {
  const seed = hexToBytes(privateKeyHex);
  if (!seed || seed.length !== 32) {
    throw new Error("ed25519SignHex requires a 32-byte (64-hex-char) private seed");
  }
  return bytesToHex(ed25519Sign(seed, message));
}

export function ed25519VerifyHex(
  message: Uint8Array | string,
  signatureHex: string,
  publicKeyHex: string,
): boolean {
  const sig = hexToBytes(signatureHex);
  const pub = hexToBytes(publicKeyHex);
  if (!sig || !pub) return false;
  return ed25519Verify(pub, message, sig);
}
