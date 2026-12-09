/**
 * Verify the int32-only Q16.16 multiply algorithm (GSL-portable)
 * against a BigInt ground truth over adversarial + random vectors.
 */
const Q = 16;
const ONE = 1 << Q; // 65536

/** Candidate algorithm: only int32 ops, exactly expressible in GSL. */
function qmulI32(a: number, b: number): number {
  const a0 = a & 0xffff, a1 = a >>> 16;      // unsigned halves
  const b0 = b & 0xffff, b1 = b >>> 16;
  const p00 = ((a0 * b0) >>> 0);             // Math.imul wraps; reinterpret unsigned
  const p01 = ((a0 * b1) >>> 0);
  const p10 = ((a1 * b0) >>> 0);
  const p11 = ((a1 * b1) >>> 0);
  // s = p01 + p10, split into low 16 bits + high carry (both int32-safe)
  const c = (p01 & 0xffff) + (p10 & 0xffff) >= 65536 ? 1 : 0;
  const sLo = (p01 + p10) & 0xffff;
  const sHi = ((p01 / 65536) | 0) + ((p10 / 65536) | 0) + c;  // GSL '/' already truncates
  // floor(unsignedProduct/2^16) mod 2^32 (wrapping adds = modular arithmetic)
  const t = (((p11 << 16) + (sHi << 16) + sLo + ((p00 / 65536) | 0)) | 0);
  // sign correction: only the sign flags and the LOW 16 bits of the operands matter
  const na = a < 0 ? 1 : 0, nb = b < 0 ? 1 : 0;
  const corr = (na * (b & 0xffff) + nb * (a & 0xffff)) & 0xffff;
  return (t - (corr << 16)) | 0;
}

/** BigInt ground truth: floor((a*b)/2^16) as int32. */
function qmulBig(a: number, b: number): number {
  const A = BigInt(a >>> 0) - (a < 0 ? 1n << 32n : 0n);
  const B = BigInt(b >>> 0) - (b < 0 ? 1n << 32n : 0n);
  const prod = A * B;
  const shifted = prod >> 16n;
  // wrap to int32
  const m = 1n << 32n;
  let r = ((shifted % m) + m) % m;
  if (r >= 1n << 31n) r -= m;
  return Number(r);
}

let seed = 0x12345678;
function rnd(): number {
  seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
  return seed | 0;
}

let fails = 0, total = 0;
function chk(a: number, b: number) {
  total++;
  const x = qmulI32(a, b), y = qmulBig(a, b);
  if (x !== y) { fails++; if (fails < 12) console.log(`MISMATCH a=${a} b=${b}: i32=${x} big=${y}`); }
}

// Adversarial corners
const corners = [0, 1, -1, 2, -2, 65535, 65536, -65536, 65537, 0x7fffffff, -0x80000000, 0x80000000 | 0, 0xffff, -65535, 131072, -131073, 32768, -32769];
for (const a of corners) for (const b of corners) chk(a, b);
// Q-domain values (typical NN ranges)
for (let i = 0; i < 200000; i++) {
  const a = (rnd() % (8 * ONE)) | 0;   // ±8.0 in Q16.16
  const b = (rnd() % (8 * ONE)) | 0;
  chk(a, b);
}
// Full-range random
for (let i = 0; i < 200000; i++) chk(rnd(), rnd());

// Sanity: known products
const t1 = qmulI32(2 * ONE, 3 * ONE) === 6 * ONE;
const t2 = qmulI32(-2 * ONE, 3 * ONE) === -6 * ONE;
const t3 = qmulI32(ONE >> 1, ONE) === ONE >> 1; // 0.5 * 1.0 = 0.5
const t4 = qmulI32(3, 3) === 0;                 // 3/65536 * 3/65536 ≈ 0 (floor)
console.log(`known-value checks: ${t1} ${t2} ${t3} ${t4}`);
console.log(`total=${total} fails=${fails}`);
console.log(fails === 0 && t1 && t2 && t3 && t4 ? "QMUL ALGORITHM: EXACT ✅" : "QMUL ALGORITHM: BROKEN ❌");
export {};
