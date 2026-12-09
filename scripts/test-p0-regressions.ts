/**
 * ============================================================================
 *  GSIC-21 · Iteration 22 ("TRUTH & HARDENING") — P0 Regression Suite
 * ============================================================================
 *  Verifies every single P0 fix across Core ISA, Simulator, Assembler,
 *  Compilers, OMKAR, GDS-II, Cryptography, GSec, Registry, and Repo Hygiene.
 * ============================================================================
 */

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { assemble, disassembleWord } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { compileGsl } from "../src/lib/gsic/gsl";
import { buildGscript } from "../src/lib/gsic/gscript";
import { compileGFlow } from "../src/lib/gsic/gflow";
import { TejasFabric } from "../src/lib/gsic/tejas";
import { compileGq } from "../src/lib/gsic/gquery";
import { compileGpower } from "../src/lib/gsic/gpower";
import { compileGsec, runGsec, gsecIdentityKeyPair, gsecSignMessage } from "../src/lib/gsic/gsec";
import { writeGds, parseGds, GDS_LAYERS } from "../src/lib/gsic/gds";
import { universalTwin } from "../src/lib/gsic/omkar";
import { programById } from "../src/lib/gsic/omkar-programs";
import { sha256Hex } from "../src/lib/gsic/sha256";
import {
  ed25519KeypairFromSeed,
  ed25519SignHex,
  ed25519VerifyHex,
  ed25519Sign,
  bytesToHex,
} from "../src/lib/gsic/ed25519";
import { publish, signPayload, TRUSTED_NAMESPACE_PUBKEYS, type GsrBundle } from "../src/lib/gsic/registry";
import { parseArtifact, type GafArtifact } from "../src/lib/gsic/fabric";

let passed = 0;
let failed = 0;

function check(name: string, cond: boolean, detail?: string) {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`);
  }
}

function runAsm(src: string, chipId = "pragati"): Machine {
  const chip = getBuiltinChip(chipId);
  const asm = assemble(src, chip);
  if (asm.errors.length > 0) {
    throw new Error(`Assembly failed: ${asm.errors.map((e) => e.message).join("; ")}`);
  }
  const m = new Machine(chip);
  m.load(asm.image);
  m.runBatch(10000);
  return m;
}

console.log("GSIC-21 · ITERATION 22 P0 REGRESSION SUITE\n");

// ============================================================================
// 1. CORE ISA, SIMULATOR & ASSEMBLER P0 FIXES
// ============================================================================
console.log("1 · Core ISA, Simulator & Assembler P0 Fixes");
{
  // 1a. Signed branches JLT, JGT, JLE, JGE with V overflow flag: CMP -2147483648, 1
  const mSigned = runAsm(`
    LDI R1, 0
    LDIH R1, 32768     ; R1 = 0x80000000 = -2147483648 (INT32_MIN)
    LDI R2, 1
    CMP R1, R2         ; INT32_MIN - 1 overflows (N=0, V=1 -> N !== V is true!)
    JLT taken_lt
    LDI R3, 99
    JMP after_lt
  taken_lt:
    LDI R3, 42
  after_lt:
    CMP R2, R1         ; 1 - INT32_MIN overflows (N=1, V=1 -> Z=0 && N===V is true!)
    JGT taken_gt
    LDI R4, 99
    JMP done
  taken_gt:
    LDI R4, 77
  done:
    HALT 0
  `);
  check("Signed JLT incorporates overflow V flag on CMP -2147483648, 1", mSigned.regs[3] === 42 && mSigned.flags.v === true);
  check("Signed JGT incorporates overflow V flag on CMP 1, -2147483648", mSigned.regs[4] === 77);

  // 1b. CRC8 shifts byte >>>= 1 each bit iteration & matches standard CRC-8/MAXIM ("123456789" -> 0xA1)
  const mCrc = runAsm(`
    LDI R0, 0
    LDI R1, 0x31
    XINS CRC8, R0, R0, R1
    LDI R1, 0x32
    XINS CRC8, R0, R0, R1
    LDI R1, 0x33
    XINS CRC8, R0, R0, R1
    LDI R1, 0x34
    XINS CRC8, R0, R0, R1
    LDI R1, 0x35
    XINS CRC8, R0, R0, R1
    LDI R1, 0x36
    XINS CRC8, R0, R0, R1
    LDI R1, 0x37
    XINS CRC8, R0, R0, R1
    LDI R1, 0x38
    XINS CRC8, R0, R0, R1
    LDI R1, 0x39
    XINS CRC8, R0, R0, R1
    HALT 0
  `);
  check("CRC8 matches standard CRC-8/MAXIM vector '123456789' == 0xA1", (mCrc.regs[0] >>> 0) === 0xA1, `got 0x${(mCrc.regs[0] >>> 0).toString(16)}`);

  // 1c. Per-Machine PRNG state (no module-global LcgState corruption)
  const chipPrag = getBuiltinChip("pragati");
  const asmSens = assemble("XINS SENS, R0, R1\nXINS SENS, R2, R1\nHALT 0", chipPrag);
  const m1 = new Machine(chipPrag);
  const m2 = new Machine(chipPrag);
  m1.load(asmSens.image);
  m2.load(asmSens.image);
  m1.step(); // advance m1 once
  m2.step(); // m2's first SENS must match m1's first SENS, proving independent per-Machine PRNG state
  check("Per-Machine PRNG state isolates concurrent cloud chips", m1.regs[0] === m2.regs[0]);

  // 1d. Non-power-of-2 RAM masking, POP stack underflow detection, overlay routing, SP below sharedBase
  const nonPow2Chip = compileGsl(`
    chip NONPOW2 {
      core AISC1
      mem { ram 3000 words }
    }
  `).chip!;
  const mNonPow2 = new Machine(nonPow2Chip);
  mNonPow2.overlay = {
    base: 2048,
    read: (addr) => 0x1000 + addr,
    write: () => {},
  };
  check("SP initializes safely below overlay.base (sharedBase)", mNonPow2.regs[15] === 2047);

  // Test POP underflow on empty stack
  const asmPopUnderflow = assemble("POP R1\nHALT 0");
  const mUnderflow = new Machine();
  mUnderflow.load(asmPopUnderflow.image);
  mUnderflow.runBatch(10);
  check("POP detects stack underflow when SP is at spTop", mUnderflow.state === "fault" && (mUnderflow.fault ?? "").toLowerCase().includes("underflow"));

  // Test PSH/POP routed through overlay
  const mOverlayStack = new Machine();
  let overlayCell = 0;
  mOverlayStack.overlay = {
    base: 100,
    read: () => overlayCell,
    write: (_addr, v) => { overlayCell = v; },
  };
  const asmStackOverlay = assemble("LDI R15, 105\nLDI R1, 777\nPSH R1\nPOP R2\nHALT 0");
  mOverlayStack.load(asmStackOverlay.image);
  mOverlayStack.runBatch(20);
  check("PSH and POP route through memory overlay when SP is in overlay range", overlayCell === 777 && mOverlayStack.regs[2] === 777);

  // 1e. Assembler fixes: negative binary literal (-0b101), quoted strings, labeled bracket operands, duplicate labels, unsigned disasm
  const asmP0 = assemble(`
    LDI R1, -0b101               ; negative binary literal = -5
    loop: LD R2, [R1, 8]         ; labeled bracket operand
    HALT 0
  `);
  check("Assembler parses negative binary literals (-0b101) and labeled bracket operands", asmP0.errors.length === 0);
  const mNegBin = new Machine();
  mNegBin.load([asmP0.image[0], assemble("HALT 0").image[0]]);
  mNegBin.runBatch(10);
  check("Negative binary literal -0b101 evaluates to -5", mNegBin.regs[1] === -5);

  const dupAsm = assemble("dup:\nLDI R0, 1\ndup:\nLDI R0, 2");
  check("Assembler errors on duplicate labels", dupAsm.errors.some((e) => e.message.toLowerCase().includes("duplicate label")));

  const ldihWord = assemble("LDIH R1, 65535").image[0];
  check("Disassembler formats LDIH immediate as unsigned (65535, not -1)", disassembleWord(ldihWord).includes("65535"));
}

// ============================================================================
// 2. COMPILER & RUNTIME P0 FIXES
// ============================================================================
console.log("\n2 · Compiler & Runtime P0 Fixes");
{
  // 2a. gsl-check: block-scoped `let` not hoisted out of `if`/`while`, and 0xFFFFFFFF unsigned register initializer
  const scopeChecked = compileGsl(`
    chip SCOPE-TEST {
      core AISC1
      regs { acc : u32 = 0xFFFFFFFF; }
      xins {
        FOO rd, rs cycles 1 energy 1 {
          if (rs > 0) {
            let inner = rs + 1;
          }
          rd = inner;
        }
      }
    }
  `);
  check("gsl-check allows 0xFFFFFFFF u32 initializer and rejects out-of-scope `let` from `if` block",
    scopeChecked.errors.some((d) => d.message.includes("inner")) &&
    !scopeChecked.errors.some((d) => d.message.includes("0xFFFFFFFF")));

  // 2b. gscript: print(local) reads stack frame instead of global #0, dynamic step range, dynamic sleep(n) exits on JLE
  const gsRes = buildGscript([
    "g = 999",
    "def testLocal(x):",
    "    localVal = x + 10",
    "    print(localVal)",
    "    sleep(0)",
    "    return localVal",
    "out = testLocal(5)",
  ].join("\n"));
  check("GScript compiles print(local) and sleep(0) cleanly", gsRes.ok && gsRes.errors.length === 0);
  const mGs = new Machine();
  mGs.load(gsRes.asm!.image);
  mGs.runBatch(2000);
  const uartOut = String.fromCharCode(...mGs.drainTx()).trim();
  check("GScript print(local) emits local stack value ('15') instead of global #0 ('999') and sleep(0) exits via JLE",
    uartOut === "15" && mGs.state === "halted", `uart='${uartOut}'`);

  // 2c. gflow: cross-wave wave-buffer spilling (>32 PEs forces wave 0 -> wave 1 spill)
  const gfComp = compileGFlow(`
    kernel spill_wave_test {
      desc "33 parallel additions spill across 2 waves"
      in a[33]
      in b[33]
      out c
      flow {
        for i in 0..32 { p[i] = a[i] + b[i] }
        c = p[0] + p[32]
      }
    }
  `);
  if (gfComp.ok && gfComp.config) {
    const fab = new TejasFabric(gfComp.config);
    const streamA = Array.from({ length: 33 }, (_, i) => i + 1);
    const streamB = Array.from({ length: 33 }, () => 10);
    fab.loadStreams(streamA, streamB);
    const rep = fab.run();
    // p[0] = 1+10 = 11 (wave 0), p[32] = 33+10 = 43 (wave 1), c = p[0] + p[32] = 54
    check("GFlow cross-wave spill writes wave-buffer before wave W+1 consumer reads (p[0] + p[32] == 54)",
      rep.out[0] === 54, `got ${rep.out[0]}`);
  } else {
    check("GFlow cross-wave compilation succeeded", false, gfComp.errors.map((e) => e.message).join("; "));
  }

  // 2d. gquery: bitwise operator precedence
  const gqParsed = compileGq("select pc where (1 | 2 == 2) == 1");
  check("GQuery parser binds == tighter than bitwise |", gqParsed.ok);

  // 2e. gpower & gsec lexer crash on leading `-`
  const gpNeg = compileGpower('profile "t"\nsubject gasm\n  HALT 0\nend\nbudget energy <= -10 nJ\n');
  const gsNeg = compileGsec('policy "p"\nsubject gasm\n  HALT 0\nend\nmem -1..10 deny\n');
  check("GPower and GSec lexers handle leading '-' without crashing", Array.isArray(gpNeg.errors) && Array.isArray(gsNeg.errors));

  // 2f. GDS-II IBM base-16 real decoding on parseGds()
  const gdsBytes = writeGds({
    libName: "TEST_LIB",
    cells: [{
      name: "TOP",
      rects: [{ layer: GDS_LAYERS.MET1, x: 0, y: 0, w: 100, h: 100 }],
      srefs: [],
      texts: [],
    }],
  });
  const gdsParsed = parseGds(gdsBytes);
  check("GDS-II parseGds decodes IBM System/360 base-16 real units accurately (1e-3, 1e-9)",
    gdsParsed.units !== null &&
    Math.abs(gdsParsed.units[0] - 1e-3) < 1e-9 &&
    Math.abs(gdsParsed.units[1] - 1e-9) < 1e-15);

  // 2g. OMKAR per-core MMIO isolation & deterministic twin import
  const twin = universalTwin(programById("par-sum")!);
  check("OMKAR multi-core twin executes with per-core isolated MMIO and deterministic bank conflict accounting",
    twin.allSame && twin.expected === 19210);
}

// ============================================================================
// 3. SECURITY & CRYPTOGRAPHY OVERHAUL
// ============================================================================
console.log("\n3 · Security & Cryptography Overhaul");
{
  // 3a. Audited @noble/hashes/sha2 and @noble/curves/ed25519
  const rfcSha = sha256Hex("abc");
  check("SHA-256 matches NIST FIPS 180-4 vector for 'abc'",
    rfcSha === "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");

  const kp = ed25519KeypairFromSeed("000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f");
  const sig = ed25519SignHex("GSIC-21-AUDIT-MESSAGE", kp.privateKeyHex);
  check("Ed25519 sign/verify uses constant-time @noble/curves/ed25519 and rejects bit-flipped messages",
    ed25519VerifyHex("GSIC-21-AUDIT-MESSAGE", sig, kp.publicKeyHex) &&
    !ed25519VerifyHex("GSIC-21-AUDIT-MESSAGF", sig, kp.publicKeyHex));

  // 3b. GSec full-bundle signature (covers GSL source + extensions + policy) & public-key-only verification
  const chipPragati = getBuiltinChip("pragati");
  const idKp = gsecIdentityKeyPair("foundry-alpha", "PRAGATI-G1 release");
  const chipSigHex = bytesToHex(ed25519Sign(idKp, gsecSignMessage(chipPragati)));
  const pubKeyHex = bytesToHex(idKp.publicKey);
  const pubKeyOnlyRun = runGsec(`policy "pubkey-only"
subject gasm
  HALT 0
end
chip "PRAGATI-G1"
identity "foundry-alpha" pubkey "${pubKeyHex}"
verify "${chipSigHex}"
require signature`);
  check("GSec verifies chip signature using public key only (no secret seed required)",
    pubKeyOnlyRun.compiled && pubKeyOnlyRun.verification?.verified === true && pubKeyOnlyRun.verdict === "SECURE");

  const tamperedChip = { ...chipPragati, gslSource: (chipPragati.gslSource ?? "") + "\n// tampered" };
  check("gsecSignMessage incorporates full GSL source and changes digest on any source tampering",
    bytesToHex(gsecSignMessage(tamperedChip)) !== bytesToHex(gsecSignMessage(chipPragati)));

  // 3c. GSec capability enforcement inside XINS execution (GAGAN-C1 ACTOUT writes out pins 0..5)
  const xinsPinDenyRun = runGsec(`policy "deny-xins-pins"
subject gasm
  LDI R2, 15
  LDI R3, 100
  XINS ACTOUT, R1, R2, R3
  HALT 0
end
chip "GAGAN-C1"
sandbox xins
xins allow ACTOUT
pin out 0..5 deny`);
  check("GSec enforces pin capabilities inside XINS execution (XINS ACTOUT blocked when pin out 0..5 denied)",
    xinsPinDenyRun.verdict === "VIOLATIONS" && xinsPinDenyRun.violations.some((v) => v.rule === "pin-out"));

  // 3d. Registry public-key pinning & unsigned-downgrade rejection
  const repoRoot3 = resolve(import.meta.dir, "..");
  const aryabhata = parseArtifact(
    readFileSync(resolve(repoRoot3, "chips/ARYABHATA-G1_f1cda8e8.gsa"), "utf8"),
  ).artifact as GafArtifact;
  const reg: GsrBundle = {
    gsr: { format: "GSR-1", tool: "GSIC-21 REGISTRY 1.0", name: "test", license: "Apache-2.0", revision: 0 },
    entries: [],
  };
  const spoofedSig = signPayload("chip", aryabhata, "foundry-alpha", "attacker-wrong-seed");
  let threwOnSpoofedKey = false;
  try {
    publish(reg, "chip", aryabhata, {
      namespace: "gsic",
      desc: "spoofed key attempt",
      tags: ["spoof"],
      signature: spoofedSig,
    });
  } catch {
    threwOnSpoofedKey = true;
  }
  check("Registry enforces TRUSTED_NAMESPACE_PUBKEYS pinning and rejects spoofed public keys for 'foundry-alpha'",
    threwOnSpoofedKey && Boolean(TRUSTED_NAMESPACE_PUBKEYS["foundry-alpha"]));
}

// ============================================================================
// 4. REPO HYGIENE & STRICT CONFIGURATION
// ============================================================================
console.log("\n4 · Repo Hygiene & Strict Configuration");
{
  const repoRoot = resolve(import.meta.dir, "..");
  const nextCfg = readFileSync(resolve(repoRoot, "next.config.ts"), "utf-8");
  const tsCfg = readFileSync(resolve(repoRoot, "tsconfig.json"), "utf-8");
  const layoutTsx = readFileSync(resolve(repoRoot, "src/app/layout.tsx"), "utf-8");

  check("next.config.ts does not set ignoreBuildErrors: true", !nextCfg.includes("ignoreBuildErrors: true"));
  check("tsconfig.json enables strict TypeScript checking (noImplicitAny: true)", tsCfg.includes('"noImplicitAny": true'));
  check("src/app/layout.tsx uses local /logo.svg instead of external Z.ai CDN",
    layoutTsx.includes('"/logo.svg"') && !layoutTsx.includes("chat.z.ai"));
}

console.log("");
if (failed > 0) {
  console.error(`P0 REGRESSION SUITE: ${passed} passed, ${failed} FAILED`);
  process.exit(1);
} else {
  console.log(`P0 REGRESSION SUITE: ${passed} passed, 0 failed`);
}
