# GDN-1 — The GSIC Distributed Network

**Iteration 16 "NET" · GSIC-21 — Global System of Integrated Circuits, 21st Century**

> *The network becomes the machine.*

Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0

---

## 1. What GDN-1 is

Iteration 7 (CLUSTER) put **many chips on one board** — the GICP-1 virtual
backplane, 12 sockets, one mailbox window. Iteration 16 puts **many chips on
one network**:

- **GDN-1** — the GSIC Distributed Network protocol: nodes, links with real
  flight time and bandwidth, store-and-forward routing, TTL, fault injection,
  and a 16-word network window in every node.
- **Edge agents** — deterministic life at the edge of the fabric: seeded
  **sensors** that drive input pins, **monitors** that journal output-pin
  transitions, and **gateways** that hold the world's door.
- **The topology designer** — eight interconnect families (line, ring, star,
  mesh, torus, tree, fat-tree, full) with exact graph analysis, and one click
  from a designed topology to live silicon.

The AISC-1 ISA stays frozen. The GDN window is packaging — a memory overlay,
never an opcode. Same discipline as GICP-1, GSP-1 and GBP-1.

```
        ┌───────────────────────────────────────────────────────────┐
        │  node N1 (PRAGATI-G1)          node N2 (GAGAN-C1)         │
        │  node N3 … up to 16 nodes, every chip a first-class peer  │
        │                                                           │
        │  LINKS     latency 1..8 ticks per hop, bandwidth 1..8     │
        │            datagrams per tick per direction, CUT/RESTORE  │
        │  ROUTING   BFS shortest paths, index tie-break, manual    │
        │            `route` overrides, loop-checked at compile     │
        │  GDN       the 16-word window — discovery by name hash,   │
        │            4-word datagrams, TTL 1..16, loopback          │
        │  AGENTS    sensor · monitor · gateway — deterministic     │
        └───────────────────────────────────────────────────────────┘
```

## 2. The net source

One text file is one network. Node programs are plain GASM on each node's own
chip — identical to the socket programs of GNet boards.

```
net SENSOR-MESH {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Sense on the edge, ship over the net, act on the far side."

    window 4000                       // or `window auto` (default)

    node SENSE { chip PRAGATI-G1  rate 4  program { …GASM… } }
    node HUB   { chip PRAGATI-G1  rate 4  program { …GASM… } }
    node ACT   { chip PRAGATI-G1  rate 4  program { …GASM… } }

    link { SENSE <-> HUB  latency 1  bw 2 }
    link { HUB <-> ACT    latency 2  bw 1 }

    route { A to C via B }            // optional manual next-hop override

    agent TEMP  { kind sensor   attach SENSE  seed 42  every 5  pins 0..7  mode random }
    agent WATCH { kind monitor  attach ACT    watch 0..7 }
    agent WORLD { kind gateway  attach HUB }
}
```

**Limits** (part of the contract): 2..16 nodes, ≤ 64 links, ≤ 8 agents,
latency 1..8, bw 1..8, 4 payload words per datagram, TTL 1..16 (default 8),
inbox capacity 256 per node, ≤ 100 000 ticks per run.

## 3. The GDN window (16 words, in every node)

| Off | Name  | R/W | Meaning |
|----:|-------|-----|---------|
| 0 | `DNCTL` | RW | read = version `0x0100`; write 1 = reset TX/RX/post counters |
| 1 | `DNCLK` | RO | network tick counter (advances at tick end) |
| 2 | `DNNOD` | RO | number of nodes |
| 3 | `DNSEL` | WO | select destination node index (self = loopback) |
| 4 | `DNHSH` | RO | selected node's name hash — FNV-1a 32 of the NODE name |
| 5 | `DNPSH` | WO | push one payload word into the armed datagram (max 4) |
| 6 | `DNSND` | WO | commit the armed datagram (any value) |
| 7 | `DNPND` | RO | bit0 rxEmpty · bit1 dstValid · bit2 armed · bits16..31 rxPending |
| 8 | `DNSRC` | RO | sender of the HEAD datagram, latching to the last popped (-1 = none / the world) |
| 9-12 | `DNRP0..3` | RO | head datagram payload words (peek, no pop) |
| 13 | `DNRLN` | RO | head datagram word count |
| 14 | `DNPOP` | WO | pop the head datagram (write 1) |
| 15 | `DNTTL` | RW | max hops for this node's datagrams; clamps to 1..16 |

**Discovery** works exactly like GICP: scan `DNSEL` 0..DNNOD-1, read `DNHSH`,
compare with the FNV-1a hash of the name you are looking for. A program never
assumes an index — it finds its peers. **Reply-to-sender**: `DNSRC` names the
sender of the datagram you are looking at (peek semantics — it works before
AND after the pop).

The window base is `window N` (explicit) or `auto` = `max(256, smallest die −
32)`. The stack grows below it; the program lives at the bottom of memory.

## 4. The network tick — the determinism contract (locked)

```
PHASE A · ARRIVE   flights burn one tick; arrivals land in flight order
                   (FIFO). Final hop → the destination inbox. Any other hop →
                   the transit node's outbox (store-and-forward: the datagram
                   HOPS, it never teleports).
PHASE B · AGENTS   in declaration order: sensors drive pins from seeded
                   streams, monitors diff output pins and journal transitions.
PHASE C · EXECUTE  every node, in DECLARATION ORDER, retires up to `rate`
                   instructions on its own real machine.
PHASE D · ROUTE    outboxes drain, node 0 first, FIFO within a node.
                   Per direction, per link, `bw` datagrams may enter flight
                   per tick — the rest wait (head-of-line blocking is real
                   store-and-forward behavior and is kept, documented).
                   TTL decrements per hop entered; a link that is DOWN drops
                   (counted); an unknown route drops (counted).
PHASE E · DRAIN    TX bytes move to the session log.
```

**Timing invariants:**

- A datagram posted in tick N over a latency-L link arrives at the far end in
  tick N+L. Multi-hop: one flight per hop plus the same-tick transit
  turnaround (arrive PHASE A, forward PHASE D of the same tick).
- Loopback (`DNSEL` self) arrives the next tick without touching any link.
- A datagram posted in tick N is readable by its destination program in tick
  N+L (arrival PHASE A precedes execution PHASE C).

**Ordering rules (all deterministic, all tested):**

1. Node execution: declaration order. 2. Outbox drain: FIFO per node, nodes
in declaration order (node 0 has link priority). 3. Link credit: consumed in
that same order. 4. Arrivals: flight insertion order. 5. Inbox: arrival
order. 6. Agents: declaration order. 7. Journal: `seq` order.

## 5. Routing

`buildRoutes()` is THE routing algorithm — one code path for the designer,
the GDN-1 checker and the Network runtime; their tables can never disagree.
BFS shortest paths from every source, neighbors relaxed in ascending node
index, first path wins.

Manual overrides: `route { FROM to DEST via NEXT }` — NEXT must be a wired
neighbor of FROM (GN-E08). The merged table is walked for every (src, dst)
pair; any path that fails to arrive within node-count hops is a loop and the
net refuses to run (GN-E09). The checker validates; the network cannot be
surprised.

## 6. Edge agents

| Kind | Declaration | Behavior |
|------|-------------|----------|
| `sensor` | `attach N  seed S  every T  pins A..B  mode M` | Every `T` ticks (when the pre-increment tick counter reads a multiple of T), drive the owned input pins with the next value of a seeded xorshift32 stream (`random`), a counter (`ramp`: 1,2,3… mask wrap) or an alternation (`pulse`: full, 0, full, 0…). The world cannot fight a sensor (GN-E13). Pin ownership is exclusive (GN-E12). |
| `monitor` | `attach N  watch A..B` | After every tick, diff the node's watched output pins and journal every transition to the session log (`{tick, node, pin, from, to}`). Pure observation — a monitor never touches the machine. |
| `gateway` | `attach N` | The world's door. `Network.inject(node, words)` lands a datagram straight in the node's inbox (src = -1, no link flown, journaled). Every datagram delivered to a gateway node is tapped to the session log. Injecting to a node without a gateway throws GN-E14. |

Agent state (stream position, emission count, last seen pins) is part of the
network attestation — same net + same journal ⇒ same agents, forever.

## 7. The journal and the NET Twin Proof

World inputs and run boundaries are journaled — nothing else:

```ts
type NetEvent =
  | { seq, op: "pin",    node, pin, value }   // world drives a node input
  | { seq, op: "rx",     node, bytes }        // world feeds UART bytes
  | { seq, op: "inject", node, words }        // world speaks through a gateway
  | { seq, op: "fail",   a, b }               // cut a link (in-flight lost)
  | { seq, op: "restore", a, b }              // mend a link
  | { seq, op: "run",    ticks }
  | { seq, op: "reset" };
```

The world hash folds every event (domain-separated seed
`sha256("GSIC-GDN1-WORLD")`). The **network hash** attests everything: every
node's full machine (registers, memory, pins, cycle, EREG, TX log), every GDN
register file (inboxes, outboxes, armed words, counters), every link state,
every flight, every agent state, the totals.

**THE NET TWIN PROOF** re-executes the journal on a fresh, identically
constructed Network and compares `worldHash`, `stateHash` and `tick`. If the
world inputs and the fabric's reaction are honestly recorded, they match.
Tamper with any byte of the journal and the proof fails — the worldHash
diverges even if behavior would not.

## 8. GSN-1 — the session artifact (`.gsn.json`)

A recorded run: format block, the **complete net source**, the full journal,
and the result attestation (tick, worldHash, networkHash, totals, per-node
digests). `verifyNetSession()` recompiles the embedded source, replays the
journal on a fresh network, and compares attestations — **the session proves
itself on any conforming runtime**. Forge the result hash, the journal, or
the source, and verification fails.

## 9. The topology designer

Eight families, pure functions of their parameters:

| Kind | Nodes | Links | Notes |
|------|-------|-------|-------|
| `line` | 2..16 | n−1 | diameter n−1, vertex cut 1 |
| `ring` | 2..16 | n (n=2: 1) | cut 2; a 2-ring is a single link |
| `star` | 2..16 | n−1 | hub N1, cut 1 |
| `mesh` | 2..16, `cols` | grid | row-clipped, honest partial rows |
| `torus` | 2..16, `cols` | wrapped grid | no ghost wires into partial rows |
| `tree` | 2..16 | n−1 | complete binary |
| `fat-tree` | 6..16 | 4 + hosts | 2 core + 2 edge + pods of hosts |
| `full` | 2..11 | n(n−1)/2 | capped by the 64-link budget |

**Analysis is exact and says so:** diameter and average hops by BFS; bisection
bandwidth by exhaustive balanced partition (n ≤ 16 — always exact here, and
flagged `approx` if ever heuristic); minimum vertex cut by brute force over
removal sets (complete graphs report n−1 exactly; a proven-lower-bound is
flagged, never silently guessed).

`emitNetSource(plan)` turns a design into a complete, runnable GDN-1 net with
an ECHO service on every node — **topology to silicon in one click** (the
FABRIC-8 template in the Foundry is exactly this output for an 8-node
fat-tree).

## 10. Diagnostics — the frozen catalog

| Code | Meaning |
|------|---------|
| GN-E01 | unknown node reference (link / route / agent) |
| GN-E02 | node name invalid or duplicated |
| GN-E03 | node count out of range (2..16) |
| GN-E04 | node missing chip/program, or program failed to assemble |
| GN-E05 | link latency/bw out of range |
| GN-E06 | duplicate link, self-link, or link budget exceeded |
| GN-E07 | network disconnected — a net is ONE fabric |
| GN-E08 | route references unknown nodes, aims at the source, or `via` is not a wired neighbor |
| GN-E09 | manual routes form a loop (walked and proven at compile) |
| GN-E10 | node rate out of range |
| GN-E11 | agent kind/attach/seed/every/mode/watch invalid |
| GN-E12 | agent pin conflicts or agent budget exceeded |
| GN-E13 | the world cannot fight a sensor (runtime) |
| GN-E14 | inject to a node without a gateway (runtime) |
| GN-E15 | unknown node/link at runtime |
| GN-E16 | run budget / bad ticks / bad pin / RX batch cap (runtime) |

Lint (never blocks): `GDN-W01` link starts CUT, `GDN-W02` unwired island
node, `GDN-I01` high aggregate retire rate.

## 11. The showcase nets (Foundry NET tab)

| Net | Story |
|-----|-------|
| **ECHO-2** | Discovery by name hash over one link; PING asks 41, PONG answers 42. |
| **RING-PIPE** | The world kicks a token through a gateway; four relays pass it forever, +1 per hop. |
| **SENSOR-MESH** | The full agent loop: sensor → SENSE ships it → HUB prints and forwards world commands → ACT drives its output bank → the monitor journals every transition. |
| **FAULT-LINE** | One link starts CUT — every dropped datagram counted; restore is journaled and the stream resumes. |
| **FABRIC-8** | The designer's output: an 8-node fat-tree with ECHO on every host, straight from `designTopology` → `emitNetSource`. |

## 12. Verification

`scripts/test-net.ts` — **126 checks, 10 sections**: designer families and
exact metrics (A), the routing table (B), compilation and every diagnostic
code (C), engine semantics — phases, latency, store-and-forward, bandwidth
head-of-line blocking, TTL, loopback, discovery, multi-word datagrams, DNPND
bit composition, TTL clamping, chunking independence (D), fault injection (E),
edge agents (F), the journal and the twin proof with tamper detection (G),
GSN-1 sessions with forgery detection (H), the five showcase nets end to end
(I), and designer-output-to-live-silicon for all eight families (J).

**Full battery after Iteration 16: 1445 checks green (1319 legacy + 126 NET),
zero failures.**

---

*Determinism is sacred. Same net, same journal, same world — same fabric,
forever. Anywhere.*
