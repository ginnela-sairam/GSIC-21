/**
 * GSIC-21 · Iteration 2 smoke test — GSL toolchain sanity before UI work.
 */
import { compileGsl } from "../src/lib/gsic/gsl";
import { getBuiltinChip } from "../src/lib/gsic/chips";
import { Machine } from "../src/lib/gsic/simulator";
import { assemble, disassembleWord } from "../src/lib/gsic/assembler";
import { GSL_TEMPLATE } from "../src/lib/gsic/chips";

/** Shared subroutine: print R1 as unsigned decimal on the UART stream. */
const PRINT_DEC = `
print_dec:
  LDI  R5, 10
  LDI  R2, 0
pd_loop:
  MOD  R3, R1, R5
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`;

let failures = 0;
function check(name: string, cond: boolean, detail?: string) {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
}

console.log("\n══ A. Compile the three built-in GSL chips ══");
for (const [id, src] of [["pragati-gsl", null], ["aryabhata", null], ["gagan", null]] as const) {
  void src;
  const chip = getBuiltinChip(id);
  check(`${id} compiles → ${chip.name}`, chip.name.length > 0);
  check(`${id} extensions bound`, chip.extensions.size > 0, `got ${chip.extensions.size}`);
}

console.log("\n══ B. Template compiles ══");
{
  const r = compileGsl(GSL_TEMPLATE);
  check("MYCHIP-1 compiles", r.ok && !!r.chip, r.errors[0]?.message);
  if (r.chip) {
    check("template has 3 extensions", r.chip.extensions.size === 3);
    check("template pins 4/4", r.chip.pinsInCount === 4 && r.chip.pinsOutCount === 4);
  }
}

console.log("\n══ C. PRAGATI-GSL twin is bit-exact vs PRAGATI-G1 ══");
{
  const prog = `
.org 0
  LDI  R2, 100
  XINS 1, R1, R0, R2
  CALL print_dec
  LDI  R7, ' '
  TXP  R7
  LDI  R8, 0
  LDI  R2, 'G'
  XINS 0, R8, R8, R2
  LDI  R2, 'S'
  XINS 0, R8, R8, R2
  LDI  R2, 'I'
  XINS 0, R8, R8, R2
  LDI  R2, 'C'
  XINS 0, R8, R8, R2
  MOV  R1, R8
  CALL print_dec
  LDI  R2, 0x1234
  LDI  R3, 0x5678
  XINS 2, R1, R2, R3
  HALT 0
${PRINT_DEC}`;
  const out = (chipId: string) => {
    const chip = getBuiltinChip(chipId);
    const r = assemble(prog);
    if (!r.ok) throw new Error("asm failed");
    const m = new Machine(chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100_000);
    return {
      tx: String.fromCharCode(...m.drainTx()),
      regs: Array.from(m.regs),
      mem: Array.from(m.mem.slice(0, 600)),
      cycle: m.cycle,
      ereg: m.ereg,
      state: m.state,
    };
  };
  const a = out("pragati");
  const b = out("pragati-gsl");
  check("TX identical", a.tx === b.tx, `${JSON.stringify(a.tx)} vs ${JSON.stringify(b.tx)}`);
  check("registers identical", JSON.stringify(a.regs) === JSON.stringify(b.regs));
  check("memory identical", JSON.stringify(a.mem) === JSON.stringify(b.mem));
  check("cycle identical", a.cycle === b.cycle, `${a.cycle} vs ${b.cycle}`);
  check("ereg identical", a.ereg === b.ereg, `${a.ereg} vs ${b.ereg}`);
}

console.log("\n══ D. ARYABHATA math pack ══");
{
  const chip = getBuiltinChip("aryabhata");
  const r = assemble(`
.org 0
  LDI  R2, 0x5678
  LDIH R2, 0x1234
  LDI  R3, 0xDEF0
  LDIH R3, 0x7ABC
  XINS MULH, R1, R2, R3
  HALT 0
`, chip.extNames);
  check("symbolic XINS MULH assembles", r.ok, r.errors[0]?.message);
  const m = new Machine(chip);
  m.load(r.image, r.entryAddr);
  m.runBatch(1000);
  const expected = Number((0x12345678n * 0x7abcdef0n) >> 32n);
  check(`MULH high word = ${expected}`, m.regs[1] === expected, `got ${m.regs[1]}`);
  check("ops counter = 1", m.snapshot().chipRegs.find((c) => c.name === "ops")?.value === 1);

  // SQRT
  const r2 = assemble(`
.org 0
  LDI  R2, 0x9400
  LDIH R2, 0x7735
  XINS SQRT, R1, R2, R0
  HALT 0
`, chip.extNames);
  const m2 = new Machine(chip);
  m2.load(r2.image, r2.entryAddr);
  m2.runBatch(1000);
  check("SQRT(2000000000) = 44721", m2.regs[1] === 44721, `got ${m2.regs[1]}`);

  // POPC / CLZ / BSWAP
  const r3 = assemble(`
.org 0
  LDI  R2, 0xFFFF
  XINS POPC, R1, R2, R0
  MOV  R9, R1
  LDI  R2, 1
  XINS CLZ, R1, R2, R0
  MOV  R10, R1
  LDI  R2, 0x5678
  LDIH R2, 0x1234
  XINS BSWAP, R1, R2, R0
  HALT 0
`, chip.extNames);
  const m3 = new Machine(chip);
  m3.load(r3.image, r3.entryAddr);
  m3.runBatch(1000);
  check("POPC(0xFFFFFFFF) = 32", m3.regs[9] === 32, `got ${m3.regs[9]}`);
  check("CLZ(1) = 31", m3.regs[10] === 31, `got ${m3.regs[10]}`);
  check("BSWAP(0x12345678) = 0x78563412", (m3.regs[1] >>> 0) === 0x78563412, `got ${(m3.regs[1] >>> 0).toString(16)}`);
}

console.log("\n══ E. GAGAN cloud-mapped I/O ══");
{
  const chip = getBuiltinChip("gagan");
  const r = assemble(`
.org 0
  XINS SYNC, R1, R0, R0
  LDI  R9, 0
  XINS PKTIN, R2, R9, R0
  LDI  R3, 50
  LDI  R4, 0x3F
  XINS ACTOUT, R0, R3, R4
  XINS TELEM, R5, R0, R0
  HALT 0
`, chip.extNames);
  check("GAGAN program assembles symbolically", r.ok, r.errors[0]?.message);
  const m = new Machine(chip);
  m.load(r.image, r.entryAddr);
  m.setPin(0, true);
  m.setPin(3, true);   // live nibble = 0b1001 = 9
  m.runBatch(1000);
  check("SYNC first phase = 0", m.regs[1] === 0, `got ${m.regs[1]}`);
  const frame = m.regs[2] >>> 0;
  check("PKTIN mark byte = 0xA0", (frame >>> 8) === 0xA0, `got ${(frame >>> 8).toString(16)}`);
  check("PKTIN live nibble = 9", ((frame >>> 4) & 0xF) === 9, `got ${((frame >>> 4) & 0xF)}`);
  check("ACTOUT drove all 6 actuators", (m.snapshot().pinsOut & 0x3F) === 0x3F, `pins = ${(m.snapshot().pinsOut & 0x3F).toString(2)}`);
  const telem = m.regs[5] >>> 0;
  check("TELEM packs pins in 16..23", ((telem >>> 16) & 0xFF) === 0x3F, `got ${((telem >>> 16) & 0xFF).toString(2)}`);
  const snap = m.snapshot();
  check("packets counter = 2", snap.chipRegs.find((c) => c.name === "packets")?.value === 2);
}

console.log("\n══ F. Symbolic assembly & disassembly ══");
{
  const chip = getBuiltinChip("aryabhata");
  const r = assemble(".org 0\n  XINS 3, R1, R2, R0\n  HALT 0\n", chip.extNames);
  check("numeric XINS still works", r.ok);
  const word = r.image[0];
  const text = disassembleWord(word, undefined, chip.extNames);
  check(`disassembler shows name: "${text}"`, text.includes("CLZ"), text);
  const bad = assemble(".org 0\n  XINS NOSUCH, R1, R2, R0\n  HALT 0\n", chip.extNames);
  check("unknown extension name errors", !bad.ok && /Unknown extension 'NOSUCH'/.test(bad.errors[0]?.message ?? ""));
  const prag = assemble(".org 0\n  XINS MULH, R1, R2, R0\n  HALT 0\n", getBuiltinChip("pragati").extNames);
  check("MULH on PRAGATI errors with guidance", !prag.ok && /This chip binds: CRC8, SENS, PACK/.test(prag.errors[0]?.message ?? ""), prag.errors[0]?.message);
}

console.log("\n══ G. GSL fault & budget safety ══");
{
  // division by zero inside an extension
  const divZero = compileGsl(`
chip TEST-DZ {
    core AISC1
    xins {
        BADDIV rd, rs, rt cycles 1 energy 1 { rd = rs / rt; }
    }
}`);
  check("div-zero chip compiles", divZero.ok && !!divZero.chip);
  if (divZero.chip) {
    const r = assemble(".org 0\n  LDI R2, 5\n  LDI R3, 0\n  XINS BADDIV, R1, R2, R3\n  HALT 0\n", divZero.chip.extNames);
    const m = new Machine(divZero.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("division by zero faults", m.state === "fault" && /Division by zero/.test(m.fault ?? ""), m.fault ?? "");
  }

  // infinite loop protection
  const loopy = compileGsl(`
chip TEST-LOOP {
    core AISC1
    xins {
        SPIN rd, rs, rt cycles 1 energy 1 { while (1) { } rd = 1; }
    }
}`);
  check("loopy chip compiles", loopy.ok && !!loopy.chip);
  if (loopy.chip) {
    const r = assemble(".org 0\n  XINS SPIN, R1, R0, R0\n  HALT 0\n", loopy.chip.extNames);
    const m = new Machine(loopy.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("budget guard faults on infinite loop", m.state === "fault" && /budget/.test(m.fault ?? ""), m.fault ?? "");
  }

  // mem out of bounds inside an extension
  const oob = compileGsl(`
chip TEST-OOB {
    core AISC1
    mem { ram 256 words }
    xins {
        WILD rd, rs, rt cycles 1 energy 1 { mem[1000] = rs; }
    }
}`);
  if (oob.chip) {
    const r = assemble(".org 0\n  LDI R2, 7\n  XINS WILD, R1, R2, R0\n  HALT 0\n", oob.chip.extNames);
    const m = new Machine(oob.chip);
    m.load(r.image, r.entryAddr);
    m.runBatch(100);
    check("GSL mem OOB faults precisely", m.state === "fault" && /out of range 0..255/.test(m.fault ?? ""), m.fault ?? "");
  }
}

console.log("\n══ H. Semantic checker rejects bad chips ══");
{
  const bad1 = compileGsl(`chip BAD1 { core RISCV }`);
  check("rejects non-AISC1 core", !bad1.ok && /core AISC1/i.test(bad1.errors[0]?.message ?? ""), bad1.errors[0]?.message);
  const bad2 = compileGsl(`chip TESTCHIP { core AISC1 regs { rd : u32 = 0; } }`);
  check("rejects reserved reg name", !bad2.ok && /reserved/.test(bad2.errors[0]?.message ?? ""), bad2.errors[0]?.message);
  const bad3 = compileGsl(`chip TESTCHIP { core AISC1 xins { FOO rd, rs cycles 1 energy 1 { rs = 5; } } }`);
  check("rejects write to rs", !bad3.ok && /Cannot assign to 'rs'/.test(bad3.errors[0]?.message ?? ""), bad3.errors[0]?.message);
  const bad4 = compileGsl(`chip TESTCHIP { core AISC1 xins { FOO rd cycles 1 energy 1 { rd = zzz + 1; } } }`);
  check("rejects unknown name", !bad4.ok && /Unknown name 'zzz'/.test(bad4.errors[0]?.message ?? ""), bad4.errors[0]?.message);
  const bad5 = compileGsl(`chip TESTCHIP { core AISC1 pins { in a[40] } }`);
  check("rejects >32 pin bank", !bad5.ok && /1\.\.32/.test(bad5.errors[0]?.message ?? ""), bad5.errors[0]?.message);
  const bad6 = compileGsl(`chip TESTCHIP { core AISC1 regs { acc : u8 = 300; } }`);
  check("rejects init overflow", !bad6.ok && /does not fit u8/.test(bad6.errors[0]?.message ?? ""), bad6.errors[0]?.message);
}

console.log("\n══════════════════════════════════════");
if (failures === 0) {
  console.log("✅ ALL GSL SMOKE CHECKS PASSED");
} else {
  console.error(`❌ ${failures} CHECK(S) FAILED`);
  process.exit(1);
}
