/** Quick RFC 8032 §7.1 vector check for ed25519.ts (run with bun). */
import { ed25519Keygen, ed25519Sign, ed25519Verify, sha512Hex, bytesToHex, hexToBytes } from "../src/lib/gsic/ed25519";

const vectors = [
  {
    seed: "9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60",
    pub: "d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a",
    msg: "",
    sig: "e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b",
  },
  {
    seed: "4ccd089b28ff96da9db6c346ec114e0f5b8a319f35aba624da8cf6ed4fb8a6fb",
    pub: "3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c",
    msg: "72",
    sig: "92a009a9f0d4cab8720e820b5f642540a2b27b5416503f8fb3762223ebdb69da085ac1e43e15996e458f3613d0f11d8c387b2eaeb4302aeeb00d291612bb0c00",
  },
  {
    seed: "c5aa8df43f9f837bedb7442f31dcb7b166d38535076f094b85ce3a2e0b4458f7",
    pub: "fc51cd8e6218a1a38da47ed00230f0580816ed13ba3303ac5deb911548908025",
    msg: "af82",
    sig: "6291d657deec24024827e69c3abe01a30ce548a284743a445e3680d7db5ac3ac18ff9b538d16f290ae67f760984dc6594a7c15e9716ed28dc027beceea1ec40a",
  },
];

let fail = 0;
for (const [i, v] of vectors.entries()) {
  const seed = hexToBytes(v.seed)!;
  const kp = ed25519Keygen(seed);
  const pub = bytesToHex(kp.publicKey);
  const msg = hexToBytes(v.msg)!;
  const sig = bytesToHex(ed25519Sign(kp, msg));
  const ok = ed25519Verify(kp.publicKey, msg, hexToBytes(v.sig)!);
  const ok2 = ed25519Verify(kp.publicKey, msg, hexToBytes(sig)!);
  const tampered = ed25519Verify(kp.publicKey, new Uint8Array([1, ...msg]), hexToBytes(v.sig)!);
  console.log(`vector ${i + 1}: pub ${pub === v.pub ? "OK" : "FAIL " + pub} · sig ${sig === v.sig ? "OK" : "FAIL " + sig} · verify-rfc ${ok ? "OK" : "FAIL"} · verify-self ${ok2 ? "OK" : "FAIL"} · tamper-reject ${!tampered ? "OK" : "FAIL"}`);
  if (pub !== v.pub || sig !== v.sig || !ok || !ok2 || tampered) fail++;
}

// SHA-512 sanity: vector "abc" (FIPS 180-4)
const abc = sha512Hex("abc");
const want = "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f";
console.log("sha512(abc):", abc === want ? "OK" : "FAIL " + abc);
if (abc !== want) fail++;

// determinism: sign twice, identical bytes
const kp = ed25519Keygen(hexToBytes(vectors[0].seed)!);
const s1 = bytesToHex(ed25519Sign(kp, new TextEncoder().encode("GSIC-21")));
const s2 = bytesToHex(ed25519Sign(kp, new TextEncoder().encode("GSIC-21")));
console.log("determinism:", s1 === s2 ? "OK" : "FAIL");
if (s1 !== s2) fail++;

console.log(fail === 0 ? "ALL ED25519 CHECKS PASSED" : `${fail} FAILURES`);
process.exit(fail === 0 ? 0 : 1);
