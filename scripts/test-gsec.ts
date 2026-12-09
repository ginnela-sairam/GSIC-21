/**
 * ============================================================================
 *  GSIC-21 · Iteration 11 "SHIELD" Verification Suite
 * ============================================================================
 *  GSec — Language #8 — proven:
 *    A. Diagnostics — the full GS-E catalog, with line numbers
 *    B. Ed25519 — RFC 8032 vectors, node:crypto cross-check, the +19 curse
 *    C. Identity & signing — derivation, fingerprints, tamper detection
 *    D. Capabilities — the dark die, grants, pin/uart/mem enforcement
 *    E. Sandbox — allow-lists, budgets, static reachability (real AST)
 *    F. Verdicts & audit — SECURE / VIOLATIONS / REFUSED / POLICY-ERROR
 *    G. The signature gate — refuse to run what you cannot prove
 *    H. Auto-policy — least privilege, generated and verified
 *    I. Samples — the showcase policies, end to end
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import {
  compileGsec,
  runGsec,
  checkGsecPolicy,
  generatePolicyFor,
  xinsReachOf,
  gsecIdentityKeyPair,
  gsecSignMessage,
  gsecChipFingerprint,
  gsecChipManifest,
  GSEC_SAMPLES,
} from "../src/lib/gsic/gsec";
import { compileGsl } from "../src/lib/gsic/gsl";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { PROGRAMS } from "../src/lib/gsic/programs";
import {
  ed25519Keygen,
  ed25519Sign,
  ed25519Verify,
  sha512Hex,
  bytesToHex,
  hexToBytes,
} from "../src/lib/gsic/ed25519";
import { canonicalJson } from "../src/lib/gsic/fabric";

let failures = 0;
let passed = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

function expectCode(name: string, source: string, code: string, line?: number): void {
  const r = compileGsec(source);
  const hit = !r.ok && r.errors.some((e) => e.code === code && (line === undefined || e.line === line));
  check(name, hit,
    r.ok ? "compiled but should have failed" : `got ${r.errors.map((e) => `${e.code}@${e.line}`).join(",")}`);
}

const TINY = `policy "tiny"\nsubject gasm\n  HALT 0\nend`;

console.log("════════════════════════════════════════════════════════════════");
console.log("  GSIC-21 · ITERATION 11 “SHIELD” — GSEC VERIFICATION");
console.log("════════════════════════════════════════════════════════════════\n");

/* ========================================================================= *
 *  A · Diagnostics — the frozen GS-E catalog
 * ========================================================================= */
console.log("── A · Diagnostics ────────────────────────────────────────────");

expectCode("A1 bad character → GS-E01", `${TINY}\nuart @`, "GS-E01", 5);
expectCode("A2 unterminated string → GS-E02", `policy "x\nsubject gasm\n  HALT 0\nend`, "GS-E02", 1);
expectCode("A3 malformed number → GS-E03", `${TINY}\nwindow 12x4`, "GS-E03", 5);
expectCode("A4 missing string → GS-E04", `policy 5\nsubject gasm\n  HALT 0\nend`, "GS-E04", 1);
expectCode("A5 unknown statement → GS-E05", `${TINY}\nfrobnicate 1`, "GS-E05", 5);
expectCode("A6 duplicate policy → GS-E06", `${TINY}\npolicy "again"`, "GS-E06", 5);
expectCode("A7 missing end → GS-E07", `policy "x"\nsubject gasm\n  HALT 0`, "GS-E07", 2);
expectCode("A8 pin without allow/deny → GS-E08", `${TINY}\npin out 0 maybe`, "GS-E08", 5);
expectCode("A11 no subject → GS-E11", `policy "x"\npin out 0 allow`, "GS-E11");
expectCode("A13 missing policy name → GS-E13", `subject gasm\n  HALT 0\nend`, "GS-E13");
expectCode("A14 inverted range → GS-E14", `${TINY}\npin out 5..3 allow`, "GS-E14", 5);
expectCode("A16 malformed signature → GS-E17", `${TINY}\nverify "abc"`, "GS-E17", 5);
expectCode("A17 pin nonsense kind → GS-E18", `${TINY}\npin sideways 1 allow`, "GS-E18", 5);
expectCode("A18 empty seed → GS-E19", `${TINY}\nidentity "a" seed ""`, "GS-E19", 5);
expectCode("A19 bad violation action → GS-E20", `${TINY}\non violation explode`, "GS-E20", 5);
expectCode("A20 window out of range → GS-E21", `${TINY}\nwindow 1`, "GS-E21", 5);
{
  const r = compileGsec(TINY);
  check("A21 the tiny policy compiles", r.ok, JSON.stringify(r.errors));
  const bad = compileGsec(`${TINY}\nuart @`);
  check("A22 diagnostics carry line numbers", !bad.ok && bad.errors[0].line === 5,
    JSON.stringify(bad.errors));
}
{
  // semantic diagnostics fire at the RUN stage as POLICY-ERROR verdicts
  const e09 = runGsec(`${TINY}\npin out 40 allow`);
  check("A9 pin index beyond chip → GS-E09 at run", e09.verdict === "POLICY-ERROR" && e09.errors.some((e) => e.code === "GS-E09"),
    JSON.stringify(e09.errors));
  const e10 = runGsec(`${TINY}\nsandbox xins\nxins allow NOPE`);
  check("A10 unknown extension → GS-E10 at run", e10.verdict === "POLICY-ERROR" && e10.errors.some((e) => e.code === "GS-E10"),
    JSON.stringify(e10.errors));
  const e12 = runGsec(`policy "x"\nsubject program "no-such"`);
  check("A12 unknown program → GS-E12 at run", e12.verdict === "POLICY-ERROR" && e12.errors.some((e) => e.code === "GS-E12"),
    JSON.stringify(e12.errors));
  const e16 = runGsec(`${TINY}\npin bank "zzz" allow`);
  check("A15 unknown bank → GS-E16 at run", e16.verdict === "POLICY-ERROR" && e16.errors.some((e) => e.code === "GS-E16"),
    JSON.stringify(e16.errors));
  const e15 = runGsec(`${TINY}\nidentity "a" seed "s"\nsign chip`);
  check("A23 sign chip runs (identity present)", e15.compiled && e15.signing !== null);
}

/* ========================================================================= *
 *  B · Ed25519 — the signature primitive
 * ========================================================================= */
console.log("\n── B · Ed25519 (RFC 8032) ─────────────────────────────────────");

const RFC = [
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

for (const [i, v] of RFC.entries()) {
  const kp = ed25519Keygen(hexToBytes(v.seed)!);
  const msg = hexToBytes(v.msg)!;
  const sig = ed25519Sign(kp, msg);
  check(`B${i * 4 + 1} RFC vector ${i + 1} public key`, bytesToHex(kp.publicKey) === v.pub, bytesToHex(kp.publicKey));
  check(`B${i * 4 + 2} RFC vector ${i + 1} deterministic signature`, bytesToHex(sig) === v.sig, bytesToHex(sig));
  check(`B${i * 4 + 3} RFC vector ${i + 1} signature verifies`, ed25519Verify(kp.publicKey, msg, sig));
  const flipped = new Uint8Array(sig); flipped[0] ^= 1;
  check(`B${i * 4 + 4} RFC vector ${i + 1} tampered signature rejected`, !ed25519Verify(kp.publicKey, msg, flipped));
}

check("B13 SHA-512 FIPS vector (abc)",
  sha512Hex("abc") === "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f");
check("B14 SHA-512 empty message",
  sha512Hex("") === "cf83e1357eefb8bdf1542850d66d8007d620e4050b5715dc83f4a921d36ce9ce47d0d13c5d85f2b0ff8318d2877eec2f63b931bd47417a81a538327af927da3e");
{
  // The +19 curse regression: vector 3 was the one that exposed truncated
  // BigInt %. If canonicalization ever breaks, this is the check that dies.
  const kp = ed25519Keygen(hexToBytes(RFC[2].seed)!);
  check("B15 the +19 curse regression (vector 3 pub)", bytesToHex(kp.publicKey) === RFC[2].pub);
  const msg = new TextEncoder().encode("regression");
  const sig = ed25519Sign(kp, msg);
  check("B16 sign/verify round-trip on a fresh message", ed25519Verify(kp.publicKey, msg, sig));
  check("B17 wrong message rejected", !ed25519Verify(kp.publicKey, new TextEncoder().encode("regressionX"), sig));
}
{
  // node:crypto cross-check (CI-grade ground truth)
  const node = await import("node:crypto");
  let all = true;
  for (let i = 0; i < 5; i++) {
    const seed = Buffer.alloc(32, i + 1);
    const kp = ed25519Keygen(new Uint8Array(seed));
    const der = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
    const priv = node.createPrivateKey({ key: der, format: "der", type: "pkcs8" });
    const raw = node.createPublicKey(priv).export({ format: "der", type: "spki" }).subarray(-32);
    if (Buffer.from(kp.publicKey).toString("hex") !== raw.toString("hex")) all = false;
  }
  check("B18 five node:crypto public-key cross-checks", all);
}

/* ========================================================================= *
 *  C · Identity & signing
 * ========================================================================= */
console.log("\n── C · Identity & signing ─────────────────────────────────────");

{
  const a = gsecIdentityKeyPair("foundry-alpha", "GAGAN-C1 release — GSIC-21 Iteration 11");
  const b = gsecIdentityKeyPair("foundry-alpha", "GAGAN-C1 release — GSIC-21 Iteration 11");
  const c = gsecIdentityKeyPair("foundry-beta", "GAGAN-C1 release — GSIC-21 Iteration 11");
  check("C1 identity derivation is deterministic", bytesToHex(a.publicKey) === bytesToHex(b.publicKey));
  check("C2 the identity NAME participates in derivation", bytesToHex(a.publicKey) !== bytesToHex(c.publicKey));
  check("C3 the known foundry-alpha public key", bytesToHex(a.publicKey) === "dc139995df40060041c3f1879c81cb8b350ccb598b46dee3264269501e39987b");
}
{
  const gagan = getBuiltinChip("gagan");
  const pragati = getBuiltinChip("pragati");
  const fa = gsecChipFingerprint(gagan);
  check("C4 chip fingerprint is a stable content hash", fa === gsecChipFingerprint(getBuiltinChip("gagan")) && /^[0-9a-f]{64}$/.test(fa), fa);
  check("C5 different chips, different fingerprints", fa !== gsecChipFingerprint(pragati));
  const manifest = gsecChipManifest(gagan) as { xins: { name: string; cycles: number }[] };
  check("C6 the manifest carries the extension pack", manifest.xins.length === 4 && manifest.xins[0].name === "SYNC");
}
{
  const r = runGsec(GSEC_SAMPLES[1].code);
  check("C7 the embedded sample signature verifies", r.compiled && r.verification?.verified === true,
    JSON.stringify(r.errors) + " " + JSON.stringify(r.verification));
  check("C8 the sample verifies by public key without private seed", r.signing === null && r.verification?.verified === true,
    `${JSON.stringify(r.signing)} vs ${r.verification?.signatureHex?.slice(0, 16)}`);
  // mutate one hex character of the verify line
  const sigLine = GSEC_SAMPLES[1].code.match(/verify "([0-9a-f]{128})"/)![1];
  const flippedSig = sigLine.slice(0, -1) + (sigLine.endsWith("0") ? "1" : "0");
  const tampered = GSEC_SAMPLES[1].code.replace(sigLine, flippedSig);
  const t = runGsec(tampered);
  check("C9 one flipped hex character kills the signature", t.compiled && t.verification?.verified === false);
  check("C10 …and the gate refuses to run", t.verdict === "REFUSED" && t.run.cycles === 0);
}
{
  // sign a DIFFERENT chip with the same identity — the signature must not verify
  const gagan = getBuiltinChip("gagan");
  const kp = gsecIdentityKeyPair("foundry-alpha", "GAGAN-C1 release — GSIC-21 Iteration 11");
  const sigForPragati = ed25519Sign(kp, gsecSignMessage(getBuiltinChip("pragati")));
  const forged = `policy "forged"
subject gasm
  HALT 0
end
chip "GAGAN-C1"

identity "foundry-alpha" seed "GAGAN-C1 release — GSIC-21 Iteration 11"
verify "${bytesToHex(sigForPragati)}"
require signature`;
  const r = runGsec(forged);
  check("C11 a signature for ANOTHER chip does not verify here", r.compiled && r.verification?.verified === false);
  check("C12 …and the forged release refuses to run", r.verdict === "REFUSED");
}

/* ========================================================================= *
 *  D · Capabilities — the die starts dark
 * ========================================================================= */
console.log("\n── D · Capabilities ───────────────────────────────────────────");

{
  const r = runGsec(TINY);
  check("D1 the die starts dark (0 pins granted)", r.compiled && r.capabilities.inAllowed === 0 && r.capabilities.outAllowed === 0,
    JSON.stringify(r.capabilities));
  check("D2 …and a program that touches nothing runs SECURE", r.ok && r.verdict === "SECURE");
}
{
  const r = runGsec(`${TINY}\npin out 0 allow\npin in 3..5 allow`);
  check("D3 pin grants land", r.compiled && r.capabilities.outAllowed === 1 && r.capabilities.inAllowed === 3,
    JSON.stringify(r.capabilities));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 1\n  PINW R1, 5\n  HALT 0\nend\npin out 0 allow`);
  check("D4 ungranted PINW faults", r.verdict === "VIOLATIONS" && r.violations.length === 1);
  const v = r.violations[0];
  check("D5 the violation is precise (pin, pc, rule)", v?.rule === "pin-out" && v?.mnemonic === "PINW" && v?.pc === 1,
    JSON.stringify(v));
  check("D6 the fault text names the law", (r.run.fault ?? "").includes("not granted"), r.run.fault ?? "");
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 1\n  PINW R1, 5\n  PINW R1, 0\n  HALT 0\nend\npin out 0 allow\non violation halt`);
  check("D7 'on violation halt' stops SAFELY (exit 253)", r.verdict === "VIOLATIONS" && r.run.halted && r.run.exitCode === 253,
    JSON.stringify(r.run));
  check("D8 …and the violation is still recorded", r.violations.length === 1 && r.violations[0].action === "halt");
  check("D9 the safe-halt is in the audit", r.audit.some((a) => a.kind === "safe-halt"));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  PINRB R1\n  HALT 0\nend\npin in 0..2 allow`);
  check("D10 PINRB needs EVERY input pin granted", r.verdict === "VIOLATIONS" && r.violations[0].rule === "pin-in",
    JSON.stringify(r.violations));
  const ok = runGsec(`policy "v"\nsubject gasm\n  PINRB R1\n  HALT 0\nend\npin in 0..31 allow`);
  check("D11 PINRB with the full bank granted runs", ok.verdict === "SECURE");
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  PINW R2, 0\n  HALT 0\nend\npin bank "world" allow`);
  check("D12 a bank grant opens the whole bank", r.compiled && r.capabilities.outAllowed === 32,
    String(r.capabilities.outAllowed));
}
{
  // GAGAN banks: sensors[4] + ctrl[2] in, actuators[6] + status[2] out
  const r = runGsec(`policy "v"\nsubject gasm\n  HALT 0\nend\nchip "GAGAN-C1"\npin bank "actuators" allow`);
  check("D13 named banks grant exactly their range", r.compiled && r.capabilities.outAllowed === 6 && r.capabilities.inAllowed === 0,
    JSON.stringify(r.capabilities));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 65\n  TXP R1\n  HALT 0\nend`);
  check("D14 the UART is dark by default", r.verdict === "VIOLATIONS" && r.violations[0].rule === "uart");
  const ok = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 65\n  TXP R1\n  HALT 0\nend\nuart allow`);
  check("D15 'uart allow' lets the chip speak (1 TX byte)", ok.verdict === "SECURE" && ok.run.txBytes === 1,
    JSON.stringify(ok.run));
  const rx = runGsec(`policy "v"\nsubject gasm\n  RXP R1\n  HALT 0\nend`);
  check("D16 RXP is serial access too", rx.verdict === "VIOLATIONS" && rx.violations[0].mnemonic === "RXP");
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 100\n  LDI R2, 55\n  ST [R1, 0], R2\n  HALT 0\nend\nmem 90..110 deny`);
  check("D17 a store into a denied region faults", r.verdict === "VIOLATIONS" && r.violations[0].rule === "mem" && r.violations[0].mnemonic === "ST",
    JSON.stringify(r.violations));
  const ld = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 100\n  LD R2, [R1, 0]\n  HALT 0\nend\nmem 90..110 deny`);
  check("D18 a load from a denied region faults", ld.violations[0]?.mnemonic === "LD");
  const ok = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 200\n  LDI R2, 55\n  ST [R1, 0], R2\n  LD R3, [R1, 0]\n  HALT 0\nend\nmem 90..110 deny`);
  check("D19 memory outside the denial is untouched policy-wise", ok.verdict === "SECURE", JSON.stringify(ok.violations));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R2, 7\n  PSH R2\n  HALT 0\nend\nmem 16000..16383 deny`);
  check("D20 stack pushes into a denied region fault (PSH)", r.verdict === "VIOLATIONS" && r.violations[0].mnemonic === "PSH",
    JSON.stringify(r.violations));
  const pop = runGsec(`policy "v"\nsubject gasm\n  LDI R15, 100\n  POP R3\n  HALT 0\nend\nmem 0..16000 deny`);
  check("D21 stack pops from a denied region fault (POP)", pop.violations[0]?.mnemonic === "POP", JSON.stringify(pop.violations));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 1\n  PINW R1, 0\n  HALT 0\nend\npin out 0 allow\npin out 0 deny`);
  check("D22 later rules override earlier ones (law applies in order)", r.verdict === "VIOLATIONS");
}

/* ========================================================================= *
 *  E · Sandbox — the living ISA behind bars
 * ========================================================================= */
console.log("\n── E · Sandbox ────────────────────────────────────────────────");

{
  const gagan = getBuiltinChip("gagan");
  const sync = gagan.extensions.get(gagan.extNames.get("SYNC")!)!;
  const pktin = gagan.extensions.get(gagan.extNames.get("PKTIN")!)!;
  const actout = gagan.extensions.get(gagan.extNames.get("ACTOUT")!)!;
  const telem = gagan.extensions.get(gagan.extNames.get("TELEM")!)!;
  check("E1 SYNC reaches nothing but registers", !xinsReachOf(gagan, sync).readsPinsIn && !xinsReachOf(gagan, sync).writesMem);
  check("E2 PKTIN reads input pins (real AST reach)", xinsReachOf(gagan, pktin).readsPinsIn === true);
  check("E3 ACTOUT writes output pins (real AST reach)", xinsReachOf(gagan, actout).writesPinsOut === true);
  check("E4 TELEM reads output pins", xinsReachOf(gagan, telem).readsPinsOut === true);
  const pragati = getBuiltinChip("pragati");
  const crc8 = pragati.extensions.get(0)!;
  check("E5 TypeScript-behavior extensions reach nothing (by construction)", !xinsReachOf(pragati, crc8).readsMem && !xinsReachOf(pragati, crc8).writesPinsOut);
}
{
  const r = runGsec(GSEC_SAMPLES[2].code);
  check("E6 the sandbox sample runs SECURE", r.ok && r.verdict === "SECURE", JSON.stringify(r.errors));
  check("E7 sandbox detail: 3 allowed, 1 denied", r.sandbox.allowed.length === 3 && r.sandbox.denied.length === 1 && r.sandbox.denied[0].name === "TELEM",
    JSON.stringify(r.sandbox));
  check("E8 allowed extensions carry their declared cost", r.sandbox.allowed[0].name === "SYNC" && r.sandbox.allowed[0].cycles === 2);
  check("E9 the audit records the sandbox configuration", r.audit.some((a) => a.kind === "sandbox" && a.detail.includes("3 of 4")));
}
{
  const denied = GSEC_SAMPLES[2].code.replace("xins allow SYNC, PKTIN, ACTOUT", "xins allow SYNC, ACTOUT");
  const r = runGsec(denied);
  check("E10 an unallowed extension faults mid-run", r.verdict === "VIOLATIONS" && r.violations[0].rule === "xins-allow" && r.violations[0].mnemonic === "XINS",
    JSON.stringify(r.violations));
  check("E11 the violation names the extension", (r.violations[0]?.detail ?? "").includes("PKTIN"));
}
{
  // budgets: SQRT declares 16 cycles / 9 nJ — budgets of 4 / 5 are unsatisfiable
  const cycles = runGsec(`policy "b"\nsubject gasm\n  HALT 0\nend\nchip "ARYABHATA-G1"\nsandbox xins\nxins allow SQRT\nxins budget cycles <= 4`);
  check("E12 a declared budget over-run is a static policy error", cycles.verdict === "POLICY-ERROR" && cycles.errors.some((e) => e.code === "GS-E21" && e.message.includes("SQRT")),
    JSON.stringify(cycles.errors));
  const energy = runGsec(`policy "b"\nsubject gasm\n  HALT 0\nend\nchip "ARYABHATA-G1"\nsandbox xins\nxins allow SQRT\nxins budget energy <= 5`);
  check("E13 energy budgets are checked too (SQRT: 9 nJ > 5)", energy.errors.some((e) => e.code === "GS-E21" && e.message.includes("9 nJ")),
    JSON.stringify(energy.errors));
}
{
  // surface conflicts on a synthetic GSL chip with a memory-touching extension
  const gsl = `chip TESTSEC-1 {
    version "1.0.0"
    vendor "gsic test"
    desc "A synthetic chip for sandbox reachability proofs."
    core AISC1
    pins { in a[2]  out b[2] }
    mem { ram 256 words }
    regs { n : u32 = 0; }
    xins {
        TOUCHMEM rd, rs cycles 2 energy 2
            "rd <- ++MEM[rs] — this extension touches memory."
        {
            mem[rs] = mem[rs] + 1;
            rd = mem[rs];
        }
        PURE rd, rs cycles 1 energy 1
            "rd <- rs + 1 — pure register math."
        {
            rd = rs + 1;
            n = n + 1;
        }
    }
    vectors {
        PURE (1, 0) => 2;
    }
}`;
  const chip = compileGsl(gsl);
  check("E14 the synthetic test chip compiles", chip.ok && !!chip.chip, JSON.stringify(chip.errors));
  if (chip.ok && chip.chip) {
    const touch = chip.chip.extensions.get(chip.chip.extNames.get("TOUCHMEM")!)!;
    const pure = chip.chip.extensions.get(chip.chip.extNames.get("PURE")!)!;
    check("E15 TOUCHMEM's reach proves memory access", xinsReachOf(chip.chip, touch).readsMem && xinsReachOf(chip.chip, touch).writesMem);
    check("E16 PURE's reach proves purity", !xinsReachOf(chip.chip, pure).readsMem && !xinsReachOf(chip.chip, pure).writesPinsOut);

    const conflict = compileGsec(`policy "c"\nsubject gasm\n  HALT 0\nend\nsandbox xins\nxins allow TOUCHMEM, PURE\nxins mem deny`);
    const errs = checkGsecPolicy(conflict.file!, chip.chip);
    check("E17 'xins mem deny' + TOUCHMEM → GS-E15 conflict", errs.some((e) => e.code === "GS-E15" && e.message.includes("TOUCHMEM")),
      JSON.stringify(errs));
    const clean = compileGsec(`policy "c"\nsubject gasm\n  HALT 0\nend\nsandbox xins\nxins allow PURE\nxins mem deny`);
    const errs2 = checkGsecPolicy(clean.file!, chip.chip);
    check("E18 PURE under 'xins mem deny' is fine", !errs2.some((e) => e.code === "GS-E15"), JSON.stringify(errs2));
    const pins = compileGsec(`policy "c"\nsubject gasm\n  HALT 0\nend\nchip "GAGAN-C1"\nsandbox xins\nxins allow PKTIN\nxins pins deny`);
    const errs3 = checkGsecPolicy(pins.file!, getBuiltinChip("gagan"));
    check("E19 PKTIN under 'xins pins deny' → GS-E15 conflict", errs3.some((e) => e.code === "GS-E15" && e.message.includes("PKTIN")),
      JSON.stringify(errs3));
  }
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  XINS SYNC, R1, R0, R0\n  HALT 0\nend\nchip "GAGAN-C1"`);
  check("E20 without a sandbox, extensions run free (AISC by design)", r.verdict === "SECURE", JSON.stringify(r.errors));
}

/* ========================================================================= *
 *  F · Verdicts & audit
 * ========================================================================= */
console.log("\n── F · Verdicts & audit ───────────────────────────────────────");

{
  const r = runGsec(TINY);
  check("F1 clean run → SECURE", r.verdict === "SECURE" && r.ok);
  check("F2 audit starts with the policy event", r.audit[0]?.kind === "policy" && r.audit[0]?.detail.includes("tiny"));
  check("F3 audit ends with the verdict", r.audit[r.audit.length - 1]?.kind === "verdict");
  check("F4 audit sequence numbers are dense", r.audit.every((a, i) => a.seq === i));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  LDI R1, 1\n  PINW R1, 5\n  HALT 0\nend`);
  check("F5 violation run → VIOLATIONS verdict, ok=false", r.verdict === "VIOLATIONS" && !r.ok);
  check("F6 the violation carries cycle and action", r.violations[0]?.cycle === 1 && r.violations[0]?.action === "fault",
    JSON.stringify(r.violations));
  check("F7 the machine faulted with the GSEC reason", r.run.fault?.startsWith("GSEC:") === true, r.run.fault ?? "");
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  HALT 0\nend\nrequire signature`);
  check("F8 'require signature' with nothing signed → REFUSED", r.verdict === "REFUSED" && !r.ok);
  check("F9 refused runs spend ZERO cycles", r.run.cycles === 0 && r.run.instr === 0 && !r.run.executed);
  check("F10 the refusal is audited", r.audit.some((a) => a.kind === "verdict" && a.detail.includes("REFUSED")));
}
{
  const r = runGsec(`policy "v"\nsubject gasm\n  FROB R1\n  HALT 0\nend`);
  check("F11 a broken subject → POLICY-ERROR (GS-E12)", r.verdict === "POLICY-ERROR" && r.errors[0]?.code === "GS-E12");
}
{
  const a = runGsec(GSEC_SAMPLES[2].code);
  const b = runGsec(GSEC_SAMPLES[2].code);
  check("F12 determinism: identical verdicts", a.verdict === b.verdict);
  check("F13 determinism: identical audit", JSON.stringify(a.audit) === JSON.stringify(b.audit));
  check("F14 determinism: identical violations + run", JSON.stringify(a.violations) === JSON.stringify(b.violations) && a.run.cycles === b.run.cycles);
  check("F15 determinism: identical signature", a.signing?.signatureHex === b.signing?.signatureHex);
}

/* ========================================================================= *
 *  G · The signature gate
 * ========================================================================= */
console.log("\n── G · The signature gate ─────────────────────────────────────");

{
  const base = `policy "g"\nsubject gasm\n  XINS SYNC, R1, R0, R0\n  HALT 0\nend\nchip "GAGAN-C1"\nidentity "foundry-alpha" seed "GAGAN-C1 release — GSIC-21 Iteration 11"\npin bank "sensors" allow`;
  const r = runGsec(`${base}\nsign chip\nrequire signature`);
  check("G1 sign + require (no verify line) runs — freshly signed is verified", r.verdict === "SECURE" && r.signatureVerified === true,
    JSON.stringify(r.errors));
  check("G2 the run reports the chip id and signature", r.signing?.chipId === `GAGAN-C1@${gsecChipFingerprint(getBuiltinChip("gagan")).slice(0, 8)}`,
    r.signing?.chipId);
  const bad = runGsec(`${base}\nsign chip\nverify "${"0".repeat(128)}"\nrequire signature`);
  check("G3 an all-zero signature is rejected", bad.verdict === "REFUSED" && bad.verification?.verified === false);
  const unsigned = runGsec(`${base}\nrequire signature`);
  check("G4 require without any signature → REFUSED", unsigned.verdict === "REFUSED");
  const noGate = runGsec(`${base}\nverify "${"0".repeat(128)}"`);
  check("G5 without the gate, a bad signature only warns (analysis mode)", noGate.verdict === "SECURE" && noGate.audit.some((a) => a.kind === "rejected"));
}

/* ========================================================================= *
 *  H · Auto-policy — least privilege, generated
 * ========================================================================= */
console.log("\n── H · Auto-policy ────────────────────────────────────────────");

{
  const blinky = PROGRAMS.find((p) => p.id === "blinky")!;
  const policy = generatePolicyFor(blinky.code, "blinky");
  check("H1 blinky's auto-policy grants exactly OUT0", policy.includes("pin out 0 allow") && !policy.includes("pin in"),
    policy);
  const r = runGsec(policy);
  check("H2 the generated blinky policy runs SECURE", r.ok && r.verdict === "SECURE", JSON.stringify(r.errors));
  check("H3 …with 1/32 output pins granted", r.capabilities.outAllowed === 1);
}
{
  const add2 = PROGRAMS.find((p) => p.id === "add2")!;
  const policy = generatePolicyFor(add2.code, "add2");
  check("H4 add2's auto-policy grants the UART", policy.includes("uart allow"));
  const r = runGsec(policy);
  check("H5 the generated add2 policy runs SECURE", r.ok, JSON.stringify(r.errors));
  check("H6 …and the chip still speaks (TX bytes > 0)", r.run.txBytes > 0, JSON.stringify(r.run));
}
{
  const aisc = PROGRAMS.find((p) => p.id === "aisc")!;
  const policy = generatePolicyFor(aisc.code, "aisc");
  check("H7 the AISC demo's auto-policy sandboxes its extensions", policy.includes("sandbox xins"), policy);
  const r = runGsec(policy);
  check("H8 the generated sandbox policy runs SECURE", r.ok, JSON.stringify(r.errors));
}
{
  const broken = generatePolicyFor("FROB R1\n", "broken");
  check("H9 unassemblable input degrades gracefully", broken.includes("failed to assemble"), broken);
}

/* ========================================================================= *
 *  I · Samples — end to end
 * ========================================================================= */
console.log("\n── I · Samples ────────────────────────────────────────────────");

{
  for (const s of [GSEC_SAMPLES[0], GSEC_SAMPLES[2]]) {
    const r = runGsec(s.code);
    check(`I·${s.id} sample runs SECURE`, r.ok && r.verdict === "SECURE",
      r.compiled ? JSON.stringify(r.errors) + r.verdict : JSON.stringify(r.errors));
  }
  const r1 = runGsec(GSEC_SAMPLES[0].code);
  check("I2 least-privilege blinky is windowed but clean", r1.run.windowed && r1.violations.length === 0 && r1.run.cycles >= 8000);
  check("I3 blinky's capability card shows 1/32 out, 0/32 in", r1.capabilities.outAllowed === 1 && r1.capabilities.inAllowed === 0);
  const r2 = runGsec(GSEC_SAMPLES[1].code);
  check("I4 the signed GAGAN sample verifies AND runs", r2.verdict === "SECURE" && r2.verification?.verified === true && r2.run.executed);
  const r3 = runGsec(GSEC_SAMPLES[2].code);
  check("I5 the sandbox sample grants the sensor and actuator banks", r3.capabilities.outAllowed === 6 && r3.capabilities.inAllowed === 4);
  check("I6 PKTIN's reach is visible in the sandbox card", r3.sandbox.allowed.some((x) => x.name === "PKTIN" && x.reach.readsPinsIn));
  const r4 = runGsec(GSEC_SAMPLES[3].code);
  check("I7 the violation sample faults at the PINW", r4.verdict === "VIOLATIONS" && r4.violations[0]?.mnemonic === "PINW" && r4.violations[0]?.pc === 1);
  check("I8 the sample's audit names the offending instruction", r4.audit.some((a) => a.kind === "violation" && a.detail.includes("PINW")));
}

/* ========================================================================= *
 *  Summary
 * ========================================================================= */
console.log("\n════════════════════════════════════════════════════════════════");
console.log(`  GSEC: ${passed} passed, ${failures} failed`);
console.log("════════════════════════════════════════════════════════════════");
if (failures > 0) process.exit(1);
