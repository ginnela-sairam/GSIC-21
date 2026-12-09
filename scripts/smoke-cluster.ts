/** Quick cluster smoke — compile + run the 3 templates, dump behavior. */
import { compileGnet } from "../src/lib/gsic/gnet";
import {
  Backplane,
  builtinChipResolver,
  clusterTwinProof,
  peerNameHash,
} from "../src/lib/gsic/cluster";
import { BOARD_TEMPLATES } from "../src/lib/gsic/boards";

function txt(bytes: number[]): string {
  let out = "";
  for (const b of bytes) out += b >= 32 && b < 127 ? String.fromCharCode(b) : `\n[${b}]\n`;
  return out;
}

for (const t of BOARD_TEMPLATES) {
  console.log("\n════════ " + t.name + " ════════");
  const r = compileGnet(t.source, builtinChipResolver);
  if (!r.ok || !r.board) {
    console.log("COMPILE FAIL:", r.errors);
    continue;
  }
  console.log("compiled:", r.board.sockets.map((s) => `${s.name}=${s.chip.name}@${s.rate}`));
  console.log("wires:", r.board.wires.map((w) => `${w.label}->${w.to.map((x) => x.sock + ".IN" + x.pin).join(",")}`));
  console.log("buses:", r.board.buses.map((b) => `${b.name}[${b.width}] drive=${b.drive.sock} listens=${b.listens.map((l) => l.sock).join("+")}`));
  console.log("mailbox:", r.board.mailbox);
  console.log("lint:", r.board.lint.map((l) => l.code + ":" + l.message));

  const bp = new Backplane({ board: r.board, resolver: builtinChipResolver });
  if (t.id === "ring3") {
    const a: number[] = [], b: number[] = [], c: number[] = [];
    for (let i = 0; i < 24; i++) {
      bp.tick();
      a.push(bp.machines[0].pinsOut & 1);
      b.push(bp.machines[1].pinsOut & 1);
      c.push(bp.machines[2].pinsOut & 1);
    }
    console.log("A:", a.join(""));
    console.log("B:", b.join(""));
    console.log("C:", c.join(""));
    let shift = true;
    for (let i = 1; i < 24; i++) if (b[i] !== a[i - 1]) shift = false;
    console.log("B is A delayed by one tick:", shift);
    const pulses = b.filter((x) => x === 1).length;
    console.log("pulses seen at B:", pulses);
  } else if (t.id === "discovery1") {
    bp.runTicks(60);
    console.log("CPU state:", bp.machines[0].state, "exit:", bp.machines[0].exitCode);
    console.log("CPU uart:", JSON.stringify(txt(bp.txAccum[0])));
    console.log("IO uart:", JSON.stringify(txt(bp.txAccum[1])));
    console.log("MATH uart:", JSON.stringify(txt(bp.txAccum[2])));
    const mb = bp.snapshot();
    console.log("mailboxes:", mb.sockets.map((s) => `${s.name}{tx:${s.mailbox?.tx} rx:${s.mailbox?.rx} pend:${s.mailbox?.pending} lastSrc:${s.mailbox?.lastSrc} dropped:${s.mailbox?.dropped}}`));
  } else {
    bp.runTicks(40);
    console.log("CPU state:", bp.machines[1].state, "exit:", bp.machines[1].exitCode);
    console.log("CPU uart:", JSON.stringify(txt(bp.txAccum[1])));
    console.log("G uart:", JSON.stringify(txt(bp.txAccum[0])));
    console.log("M uart:", JSON.stringify(txt(bp.txAccum[2])));
    console.log("M lamp OUT0:", bp.machines[2].pinsOut & 1);
    console.log("bus SENSE value:", bp.netValues().find((n) => n.label === "SENSE")?.value);
  }
  const proof = clusterTwinProof(bp);
  console.log("twin proof:", proof.match, "events:", proof.eventsReplayed, "tick:", proof.live.tick);
  if (!proof.match) {
    console.log("live:", proof.live, "\nreplay:", proof.replay);
  }
}

console.log("\npeerNameHash(GAGAN-C1) =", peerNameHash("GAGAN-C1").toString(16));
