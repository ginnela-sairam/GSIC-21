import { OmkMachine, OMKAR_M3_CLASS, describeGraph } from "../src/lib/gsic/omkar";
import { parSumSource } from "../src/lib/gsic/omkar-programs";
const g = OMKAR_M3_CLASS;
const m = new OmkMachine(g);
const info = describeGraph(g);
const src = parSumSource(info);
for (let i = 0; i < m.cores.length; i++) m.loadSource(i, src);
for (let t = 0; t < 15000; t++) m.tickOnce();
for (const c of m.cores) {
  console.log(c.def.id, c.machine.state, "pc", c.machine.pc, "cyc", c.machine.cycle, "exit", c.machine.exitCode, "fault", c.machine.fault, "regs", Array.from(c.machine.regs.slice(0, 12)).join(","), "mb", c.mailbox.length, "sent", c.sent, "tx", c.machine.drainTx());
}
// disassemble a bit of core 1 around pc
import { disassembleWord } from "../src/lib/gsic/assembler";
console.log("core0 mem@14400..14440", Array.from(m.cores[0].machine.mem.slice(14304, 14340)).join(","));
