/** Quick GNet smoke — thrown away once test-cluster.ts exists. */
import { compileGnet, formatGnet } from "../src/lib/gsic/gnet";
import { CHIP_ENTRIES, getBuiltinChip } from "../src/lib/gsic/chips";

const resolver = (ref: string) => {
  const entry = CHIP_ENTRIES.find((e) => e.label === ref || e.id === ref);
  return entry ? entry.make() : null;
};

const SRC = `board RING-3 {
    version "1.0.0"
    vendor "GSIC Community"
    desc "Three chips in a signal ring."

    socket A {
        chip PRAGATI-G1
        rate 8
        program {
            ; the pulse injector
start:
            LDI  R4, 0
loop:
            INC  R4
            CMPI R4, 6
            JZ   pulse
            PINR R1, 0
            PINW R1, 0
            JMP  loop
pulse:
            LDI  R1, 1
            PINW R1, 0
            LDI  R4, 0
            JMP  loop
        }
    }

    socket B {
        chip PRAGATI-G1
        rate 8
        program {
loop:
            PINR R1, 0
            PINW R1, 0
            JMP loop
        }
    }

    wire { A.OUT0 -> B.IN0 }
    wire { B.OUT0 -> A.IN0 }
    mailbox { base auto  sockets A, B }
}`;

const r = compileGnet(SRC, resolver);
console.log("ok:", r.ok);
console.log("errors:", r.errors);
console.log("warnings:", r.warnings);
if (r.board) {
  console.log("sockets:", r.board.sockets.map((s) => `${s.name}:${s.chip.name}@${s.rate}(${s.image.length}w)`));
  console.log("wires:", r.board.wires.map((w) => `${w.label} -> ${w.to.map((t) => t.sock + ".IN" + t.pin).join(",")}`));
  console.log("mailbox:", r.board.mailbox);
  console.log("owned:", [...r.board.ownedInputs.entries()]);
  console.log("lint:", r.board.lint);
  const rt = compileGnet(formatGnet(r.board), resolver);
  console.log("round-trip ok:", rt.ok, rt.errors);
  if (rt.board) {
    const strip = (b: typeof r.board) => ({
      wires: b.wires.map(({ label, from, to }) => ({ label, from, to })),
      buses: b.buses.map(({ name, width, drive, listens }) => ({ name, width, drive, listens })),
      mailbox: b.mailbox,
      socks: b.sockets.map((s) => [s.name, s.chipRef, s.rate, s.program]),
    });
    console.log("round-trip identical topology:", JSON.stringify(strip(rt.board)) === JSON.stringify(strip(r.board)));
  }
}

// error cases
const bad = [
  ["unknown chip", `board X { socket A { chip NOPE-9 rate 1 program { NOP } } }`],
  ["double-driven input", `board X {
    socket A { chip PRAGATI-G1 rate 1 program { NOP } }
    socket B { chip PRAGATI-G1 rate 1 program { NOP } }
    wire { A.OUT0 -> B.IN0 }
    wire { A.OUT1 -> B.IN0 }
  }`],
  ["bus width mismatch", `board X {
    socket A { chip PRAGATI-G1 rate 1 program { NOP } }
    socket B { chip PRAGATI-G1 rate 1 program { NOP } }
    bus D[4] { drive A.OUT[0..2]  listen B.IN[0..3] }
  }`],
  ["asm error line", `board X { socket A { chip PRAGATI-G1 rate 1 program {
    LDI R1, 5
    BADOP R1
  } } }`],
  ["mailbox too big", `board X {
    socket A { chip GAGAN-C1 rate 1 program { NOP } }
    mailbox { base 4090  sockets A }
  }`],
] as const;
for (const [name, src] of bad) {
  const rr = compileGnet(src, resolver);
  console.log(`[${name}] ok=${rr.ok} first=${rr.errors[0]?.line}:${rr.errors[0]?.message}`);
}
