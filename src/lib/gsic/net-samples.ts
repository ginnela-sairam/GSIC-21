/**
 * ============================================================================
 *  GSIC-21 · Network Templates (Iteration 16 "NET")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  Five nets, five stories — every pillar of GDN-1 is demonstrated:
 *
 *    ECHO-2       → DISCOVERY. Find a node by name hash, ask, be answered.
 *    RING-PIPE    → STORE-AND-FORWARD. A token circles four nodes forever,
 *                   +1 per hop — kicked off by the world through a gateway.
 *    SENSOR-MESH  → EDGE AGENTS. A seeded sensor streams onto pins, a chip
 *                   ships it across the net, an actuator drives pins a
 *                   monitor journals, and a gateway holds the world's door.
 *    FAULT-LINE   → FAULT INJECTION. One link starts CUT; datagrams drop,
 *                   counted, until the world restores the wire.
 *    FABRIC-8     → THE DESIGNER. A fat-tree emitted by the topology
 *                   designer — topology to silicon in one click.
 *
 *  Every node program is plain GASM on the frozen AISC-1 ISA. The GDN
 *  window is reached through ordinary LD/ST at the net's window base —
 *  no new opcodes, ever.
 * ============================================================================
 */

import { nodeNameHash } from "./net";
import { designTopology, emitNetSource, type EmitOptions } from "./topology";

/** The shareable print_dec subroutine (identical across the family). */
const PRINT_DEC = `
; ---- print_dec : writes R1 (unsigned) to the UART stream ----
; clobbers R2, R3, R5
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

/** 32-bit constant helper for GASM: LDI+LDIH pair building `reg`. */
function const32(reg: number, value: number): string {
  const v = value >>> 0;
  const lo = v & 0xffff;
  const hi = (v >>> 16) & 0xffff;
  return `LDI  R${reg}, 0x${lo.toString(16).toUpperCase()}\n  LDIH R${reg}, 0x${hi.toString(16).toUpperCase()}`;
}

/** Scan the network for a node by NAME HASH — discovery, never assumption.
 *  Leaves the peer's index in R3; R9 must hold the window base. */
function discovery(peer: string, failCode: number): string {
  return `  LDI  R3, 0
  ${const32(5, nodeNameHash(peer))}
  LD   R2, R9, 2         ; DNNOD — how many nodes are out there?
scan:
  ST   R9, 3, R3         ; DNSEL = i
  LD   R4, R9, 4         ; DNHSH — who is i?
  CMP  R4, R5
  JZ   found
  INC  R3
  CMP  R2, R3
  JNZ  scan
  HALT  ${failCode}                 ; '${peer}' is not on this net`;
}

export interface NetTemplate {
  id: string;
  name: string;
  title: string;
  blurb: string;
  tryIt: string;
  source: string;
}

/* ========================================================================== *
 *  ECHO-2 — discovery: two chips find each other, then talk
 * ========================================================================== */

const PING = `; PING — find the far node by NAME HASH, ask 41, print the answer.
; R9 = window base · R3 = scan index
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
${discovery("PONG", 1)}
found:
  ST   R9, 3, R3         ; DNSEL = the peer
  LDI  R6, 41
  ST   R9, 5, R6         ; DNPSH — arm 41
  ST   R9, 6, R10        ; DNSND — fly
wait:
  LD   R8, R9, 7         ; DNPND
  ANDI R8, R8, 1
  JNZ  wait              ; inbox empty — wait for the flight
  LD   R1, R9, 9         ; DNRP0 — the answer
  ST   R9, 14, R10       ; DNPOP
  CALL print_dec
  LDI  R7, 10            ; newline
  TXP  R7
  HALT 0
${PRINT_DEC}`;

const PONG = `; PONG — answer whoever calls: payload + 1, reply-to-sender.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
loop:
  LD   R8, R9, 7         ; DNPND
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9         ; DNRP0 — the request
  LD   R2, R9, 8         ; DNSRC — who asked?
  ST   R9, 14, R10       ; DNPOP
  CMPI R2, -1            ; the world has no node index
  JZ   loop
  ST   R9, 3, R2         ; DNSEL = the asker
  ADDI R1, R1, 1
  ST   R9, 5, R1         ; DNPSH
  ST   R9, 6, R10        ; DNSND
  JMP  loop`;

export const NET_ECHO2 = `/*
 * ECHO-2 — two nodes, one question.
 * PING searches the network for a node named PONG — it never assumes the
 * index — then asks 41 over the GDN window. One link-latency later the
 * answer (42) flies home. Try renaming PONG in both places: discovery
 * still works. Try latency 3: the answer takes three ticks longer.
 */
net ECHO-2 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Two nodes find each other by name hash, then talk over one link."

    window 4000

    node PING { chip PRAGATI-G1  rate 4  program {
${PING}
    } }
    node PONG { chip PRAGATI-G1  rate 4  program {
${PONG}
    } }

    link { PING <-> PONG  latency 1  bw 2 }
}`;

/* ========================================================================== *
 *  RING-PIPE — store-and-forward: the token that never dies
 * ========================================================================== */

function relay(succ: string, seeder: boolean): string {
  const seedNote = seeder
    ? `  CMPI R2, -1            ; the world's kick has no sender
  JZ   seed`
    : `  CMPI R2, -1            ; a pure relay never hears the world
  JZ   loop`;
  return `; RELAY — pass the token to ${succ}, +1 per hop.${seeder ? " The world's kick starts it." : ""}
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
${discovery(succ, 9)}
found:
  ST   R9, 3, R3         ; DNSEL = ${succ}
loop:
  LD   R8, R9, 7
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9         ; DNRP0 — the token
  LD   R2, R9, 8         ; DNSRC — who passed it?
  ST   R9, 14, R10
${seedNote}
  ADDI R1, R1, 1         ; one more lap
  ST   R9, 5, R1
  ST   R9, 6, R10
  LDI  R7, 46            ; '.'
  TXP  R7
  JMP  loop
seed:
  LDI  R1, 1
  ST   R9, 5, R1
  ST   R9, 6, R10
  JMP  loop`;
}

export const NET_RINGPIPE = `/*
 * RING-PIPE — four relays, one token, forever.
 * A gateway agent holds the world's door at R1: inject a word and the
 * token starts. Each hop adds one — watch the payload grow as it circles,
 * one store-and-forward hop per link. Cut a link and the ring stalls;
 * restore it and the token resumes exactly where it stopped.
 */
net RING-PIPE {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "A token circles four nodes forever — +1 per store-and-forward hop."

    window 4000

    node R1 { chip PRAGATI-G1  rate 4  program {
${relay("R2", true)}
    } }
    node R2 { chip PRAGATI-G1  rate 4  program {
${relay("R3", false)}
    } }
    node R3 { chip PRAGATI-G1  rate 4  program {
${relay("R4", false)}
    } }
    node R4 { chip PRAGATI-G1  rate 4  program {
${relay("R1", false)}
    } }

    link { R1 <-> R2  latency 1  bw 1 }
    link { R2 <-> R3  latency 1  bw 1 }
    link { R3 <-> R4  latency 1  bw 1 }
    link { R4 <-> R1  latency 1  bw 1 }

    agent WORLD { kind gateway  attach R1 }
}`;

/* ========================================================================== *
 *  SENSOR-MESH — edge agents: sense, ship, act, watch, answer the world
 * ========================================================================== */

const SENSE = `; SENSE — stream the input pin bank onto the net, addressed to HUB.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
${discovery("HUB", 1)}
found:
  ST   R9, 3, R3         ; DNSEL = HUB
loop:
  PINRB R1               ; the whole input bank, one instruction
  ST   R9, 5, R1         ; DNPSH — the world as a word
  ST   R9, 6, R10        ; DNSND
  LDI  R11, 0
pace:
  INC  R11               ; pace the stream — one ship per few ticks
  CMPI R11, 8
  JNZ  pace
  JMP  loop`;

const HUB = `; HUB — the network's eye AND its voice: print every datagram it receives,
; and forward the world's commands to the ACTUATOR.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
${discovery("ACT", 1)}
found:
  MOV  R6, R3           ; keep the ACT index safe — print_dec clobbers R3
loop:
  LD   R8, R9, 7
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9
  LD   R2, R9, 8         ; DNSRC — sensor, actuator, or the world (-1)?
  ST   R9, 14, R10
  CMPI R2, -1
  JZ   world
  CALL print_dec
  LDI  R7, 32            ; ' '
  TXP  R7
  JMP  loop
world:
  MOV  R4, R1           ; save the payload — print_dec divides R1 to dust
  LDI  R7, 91            ; '['
  TXP  R7
  CALL print_dec
  LDI  R7, 93            ; ']'
  TXP  R7
  ST   R9, 3, R6         ; DNSEL = ACT — the world speaks, the actuator acts
  ST   R9, 5, R4
  ST   R9, 6, R10
  JMP  loop
${PRINT_DEC}`;

const ACT = `; ACT — drive the output bank with whatever the network says.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
loop:
  LD   R8, R9, 7
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9         ; DNRP0 — the command word
  ST   R9, 14, R10
  PINWB R1               ; the whole output bank, one instruction
  JMP  loop`;

export const NET_SENSORMESH = `/*
 * SENSOR-MESH — life at the edge.
 * A seeded SENSOR agent streams deterministic values onto SENSE's pins;
 * SENSE ships the bank across the net to HUB; HUB prints everything, and
 * the world speaks back through its GATEWAY agent (inject a word — it
 * lands in HUB's inbox as [-1]). ACT drives its output bank with any
 * command it receives — and a MONITOR journals every pin transition.
 * Same seed, same world, same stream — forever.
 */
net SENSOR-MESH {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Sense on the edge, ship over the net, act on the far side, watch it all."

    window 4000

    node SENSE { chip PRAGATI-G1  rate 4  program {
${SENSE}
    } }
    node HUB   { chip PRAGATI-G1  rate 4  program {
${HUB}
    } }
    node ACT   { chip PRAGATI-G1  rate 4  program {
${ACT}
    } }

    link { SENSE <-> HUB  latency 1  bw 2 }
    link { HUB <-> ACT    latency 2  bw 1 }

    agent TEMP  { kind sensor   attach SENSE  seed 42  every 5  pins 0..7  mode random }
    agent WATCH { kind monitor  attach ACT    watch 0..7 }
    agent WORLD { kind gateway  attach HUB }
}`;

/* ========================================================================== *
 *  FAULT-LINE — fault injection: the cut wire, the counted loss
 * ========================================================================== */

const TALKER = `; A — count upward to C forever. If the wire is cut, the drops are counted.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
${discovery("C", 1)}
found:
  ST   R9, 3, R3         ; DNSEL = C
  LDI  R6, 0
loop:
  INC  R6
  ST   R9, 5, R6         ; 1, 2, 3 …
  ST   R9, 6, R10
  LDI  R11, 0
pace:
  INC  R11               ; one ship every few ticks
  CMPI R11, 12
  JNZ  pace
  JMP  loop`;

const IDLE = `; B — pure transit. The ROUTE phase forwards through B's outbox
; even while B's program idles: the network is the machine.
loop:
  JMP loop`;

const PRINTER = `; C — print whatever survives the journey.
start:
  LDI  R9, 4000
  LDI  R10, 1         ; the constant one — DNSND / DNPOP take registers
loop:
  LD   R8, R9, 7
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9
  ST   R9, 14, R10
  CALL print_dec
  LDI  R7, 32
  TXP  R7
  JMP  loop
${PRINT_DEC}`;

export const NET_FAULTLINE = `/*
 * FAULT-LINE — one wire, deliberately cut.
 * The B <-> C link starts DOWN: every datagram A posts to C is dropped at
 * B's far edge and counted (down drops in the fabric log). Restore the
 * link in the NET tab (or with the journal's restore event) and the
 * stream flows again — nothing was lost but the packets, and every one
 * of those is on the record.
 */
net FAULT-LINE {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Three nodes, one cut wire — loss counted, restore journaled."

    window 4000

    node A { chip PRAGATI-G1  rate 4  program {
${TALKER}
    } }
    node B { chip PRAGATI-G1  rate 1  program {
${IDLE}
    } }
    node C { chip PRAGATI-G1  rate 4  program {
${PRINTER}
    } }

    link { A <-> B  latency 1  bw 2 }
    link { B <-> C  latency 1  bw 2  down }
}`;

/* ========================================================================== *
 *  FABRIC-8 — the designer's answer: topology to silicon in one click
 * ========================================================================== */

const FABRIC_EMIT_OPTS: EmitOptions = {
  chip: "PRAGATI-G1",
  rate: 4,
  name: "FABRIC-FATTREE-8",
};

/** Generated live from the designer — the same emitNetSource the UI calls. */
export function makeFabricNet(): string {
  const plan = designTopology("fat-tree", { nodes: 8, latency: 1, bw: 2 });
  return emitNetSource(plan, FABRIC_EMIT_OPTS);
}

export const NET_FABRIC8 = `/*
 * FABRIC-8 — the topology designer, embodied.
 * This exact source was generated by designTopology("fat-tree", {nodes: 8})
 * → emitNetSource(): 2 core switches, 2 edge switches, 4 hosts, and every
 * host runs the ECHO service. Any host can ask any host — the fat tree
 * forwards through its spine. Diameter 4, bisection 2, one click.
 */
${makeFabricNet().replace(/^\/\*[\s\S]*?\*\/\s*/, "")}`;

/* ========================================================================== *
 *  The catalog
 * ========================================================================== */

export const NET_TEMPLATES: NetTemplate[] = [
  {
    id: "echo2",
    name: "ECHO-2",
    title: "Discovery over the wire",
    blurb: "Two nodes find each other by name hash, then talk over one link.",
    tryIt: "Step the tick and watch 41 become 42 across the wire.",
    source: NET_ECHO2,
  },
  {
    id: "ringpipe",
    name: "RING-PIPE",
    title: "The token that never dies",
    blurb: "A gateway kick starts a token that circles four relays forever, +1 per hop.",
    tryIt: "Inject a word through the WORLD gateway, then run 64 ticks.",
    source: NET_RINGPIPE,
  },
  {
    id: "sensormesh",
    name: "SENSOR-MESH",
    title: "Life at the edge",
    blurb: "A seeded sensor streams onto pins; chips ship it; an actuator acts; a monitor journals.",
    tryIt: "Watch the WATCH monitor log every OUT transition on ACT.",
    source: NET_SENSORMESH,
  },
  {
    id: "faultline",
    name: "FAULT-LINE",
    title: "The cut wire",
    blurb: "One link starts DOWN — every dropped datagram is counted, restore is journaled.",
    tryIt: "Restore the B <-> C link in the fabric table and watch the stream resume.",
    source: NET_FAULTLINE,
  },
  {
    id: "fabric8",
    name: "FABRIC-8",
    title: "Designed, then silicon",
    blurb: "An 8-node fat-tree straight from the topology designer, ECHO on every host.",
    tryIt: "Run the twin proof — the designer's output is notarizable silicon.",
    source: NET_FABRIC8,
  },
];

export const NET_TEMPLATE_BLANK = `/*
 * Your network — chips, links, routes, agents. The fabric is yours.
 */
net MY-NET {
    version "1.0.0"
    vendor  "You"
    desc    "Describe the fabric. Compile. Run. Prove it."

    window 4000

    node A { chip PRAGATI-G1  rate 4  program {
        ; your GASM here
        HALT 0
    } }
    node B { chip PRAGATI-G1  rate 4  program {
        ; your GASM here
        HALT 0
    } }

    link { A <-> B  latency 1  bw 2 }
}`;
