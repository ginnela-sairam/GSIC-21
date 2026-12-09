# GICP-1 — The GSIC Inter-Chip Protocol

**Iteration 7 "CLUSTER" · GNet (Language #4) · the Virtual Backplane**

*Project*: GSIC-21 — Global System of Integrated Circuits, 21st century
*Authors*: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
*License*: Apache-2.0 (open source, free for all humanity)
*Status*: Shipped — implementation: `src/lib/gsic/gnet.ts` + `src/lib/gsic/cluster.ts`,
verified by `scripts/test-cluster.ts` (119 checks)

---

## 1. What GICP-1 is

GSP-1 made a single chip a cloud service. GBP-1 bridged that chip to the physical
world. **GICP-1 makes chips find each other**: mount several chips on one
*virtual backplane*, wire their pins together, share buses, and let them talk
through word-sized mailboxes — with discovery, reply-to-sender, and a proof that
the whole cluster is deterministic.

Three primitives, one contract:

| Primitive | What it is | Determinism |
|---|---|---|
| **Wire** | one output pin → N input pins (level) | settles once per tick |
| **Bus** | a named width-W net: one driver range → N listener ranges | settles once per tick |
| **Mailbox** | a 16-word GICP window per socket: word datagrams + discovery | delivered once per tick, socket order |

And one artifact: **GSB-1** — *a board is a file*. Content-addressed, signed,
optionally carrying a recorded session. Import one anywhere: it re-hashes,
re-compiles, re-assembles, and admits every embedded chip artifact by proof
before a single tick runs.

---

## 2. GNet — Language #4 (the topology language)

GNet describes boards the way GSL describes chips. Pipeline:
`source → lexer → parser → semantic checker → CheckedBoard`.

```
board RING-3 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Three chips in a signal ring."

    socket A {
        chip PRAGATI-G1          ; or a quoted artifact id: chip "MYCHIP@ab12cd34"
        rate 8                   ; instructions retired per board tick (default 1)
        program {                ; raw GASM — assembled on this socket's own chip
            ; anything GASM allows, verbatim
            PINR R1, 0
            PINW R1, 0
            JMP loop
        }
    }

    wire { A.OUT0 -> B.IN0, C.IN0 }      ; one driver, many receivers

    bus SENSE[4] {                       ; one driver range, many listener ranges
        drive  G.OUT[0..3]
        listen CPU.IN[0..3]
        listen M.IN[0..3]
    }

    mailbox { base auto  sockets A, B }  ; base auto = min die − 32
}
```

**Lexical rules**

- Comments: `//`, `/* … */` and `;` (GASM habits welcome).
- Socket names: `UPPER_SNAKE` (`A`, `CPU`, `SENSOR_2`).
- Pin references: `SOCK.OUTk` / `SOCK.INk`; ranges `SOCK.OUT[a..b]` in buses.
- Numbers: decimal or `0x` hex.
- The `program { … }` block is lifted out **before** lexing (GASM's `; : '`
  characters never reach the GNet lexer) and is preserved verbatim; the first
  `}` after the opening brace closes it (GASM contains no braces, ever).

**Semantic checks (the board must pass all of them)**

- sockets: unique names, known chips, `rate` in 1..4096, program assembles on
  the socket's own chip (diagnostics carry real GASM line numbers);
- wires: driver is an OUT pin, receivers are IN pins, every input pin is driven
  by **at most one net** — *one pin, one driver*;
- buses: width 1..32, drive/listen ranges match the width, exactly one drive,
  at least one listen;
- mailbox: the 16-word window fits the **smallest** participating die,
  `base ≥ 64`, sockets exist and are unique;
- lint (non-blocking): island sockets, program images reaching the window.

**Round-trip**: `formatGnet ∘ compileGnet` is a fixpoint — the composer can
rewrite the source canonically without changing the board.

---

## 3. The board clock — the determinism contract

A `Backplane` executes **ticks**. One tick, four phases, always in this order:

```
PHASE A · SETTLE   every net samples its driver's output pins (stable since
                    the previous tick) and drives the receivers' input pins.
PHASE B · EXECUTE  every socket, in DECLARATION ORDER, retires up to its
                    `rate` instructions on its own real AISC-1 machine.
PHASE C · DELIVER  GICP outboxes drain into inboxes: socket 0's words first,
                    FIFO within a socket.
PHASE D · DRAIN    each machine's TX bytes move to the session log.
```

Consequences (all test-enforced):

- **Wires are one-tick shift registers.** `receiver.IN(t) = driver.OUT(t−1)`.
  There is no in-tick racing: a net is a registered latch.
- **A mailbox word posted in tick N is readable in tick N+1** — a registered
  FIFO crossing a clock domain, honestly modelled.
- **Sockets execute in declaration order** — the board's instruction schedule
  is a pure function of its source text.
- **The ISA stays frozen.** The mailbox is a memory overlay (Iteration 5's
  packaging pattern), reached by ordinary `LD`/`ST`. No new opcodes, ever.
- **Stacks are re-anchored.** A mailbox socket's SP grows from just below the
  window — the board owns the top of that die, exactly like a real SoC's
  peripheral map.

**Same board + same cluster journal ⇒ same tick, same nets, same mailboxes,
same stateHash — on any conforming runtime, forever.**

---

## 4. The GICP mailbox register file

Sixteen words are reserved at `base` in every participating socket's address
space. Offsets from `base`:

| # | Name | R/W | Meaning |
|---|------|-----|---------|
| 0 | `ICCTL` | RW | read → `0x0100` (GICP-1 v1.0); write 1 → reset this socket's counters |
| 1 | `ICCLK` | RO | board tick counter |
| 2 | `ICNPE` | RO | number of sockets on the board |
| 3 | `ICSEL` | WO | select the peer for the next `ICTX` (default: self) |
| 4 | `ICDSC` | RO | selected peer descriptor: `(pinsIn << 16) \| (pinsOut << 8) \| xinsCount` |
| 5 | `ICNMH` | RO | selected peer **name hash** — FNV-1a 32 of the chip name |
| 6 | `ICTX` | WO | post one word to the selected peer's inbox |
| 7 | `ICRX` | RO | pop one word from MY inbox (0 when empty — check `ICSTAT`) |
| 8 | `ICSTAT` | RO | bit 0 rxEmpty · bit 1 peerValid · bits 16..31 rxPending (capped) |
| 9 | `ICSRC` | RO | socket index of the sender of the last popped word (−1 = none) |
| 10 | `ICTXC` | RO | words this socket posted since the last counter reset |
| 11 | `ICRXC` | RO | words delivered to this socket since the last counter reset |

**The discovery dance** — how a chip finds a partner without knowing which
socket it sits in:

```
LD   R2, R9, ICNPE        ; how many sockets?
LDI  R3, 0                ; i = 0
LDI  R5, <hash lo>        ; the partner's name hash…
LDIH R5, <hash hi>        ; …a constant the driver was compiled with
scan:
ST   R9, ICSEL, R3        ; look at socket i
LD   R4, R9, ICNMH        ; "who are you?"
CMP  R4, R5
JZ   found
INC  R3
CMP  R2, R3
JNZ  scan
HALT 1                    ; the partner is not on this board
found:                    ; R3 = the partner's socket index
```

**Reply-to-sender** — the service pattern:

```
LD   R2, R9, ICSRC        ; who asked me?
ST   R9, ICSEL, R2        ; aim the answer
ST   R9, ICTX, R3         ; …and send it
```

Reference name hashes (FNV-1a 32, stable forever):

| Chip | `peerNameHash` |
|---|---|
| PRAGATI-G1 | `0x3724DCC0` |
| PRAGATI-GSL | `0x5EBD94FE` |
| ARYABHATA-G1 | `0x9614EF8D` |
| GAGAN-C1 | `0xAFA5DDAC` |

Words aimed at a socket without a mailbox are counted as **dropped** (never
silently lost, never delivered).

---

## 5. The cluster journal & the Cluster Twin Proof

A journal event is a **world input or a run boundary, nothing else** — results
are derived, never stored (the GSP-1 contract, lifted to cluster scale):

```ts
type ClusterEvent =
  | { seq, op: "pin",  sock, pin, value }   ; world → one socket's EDGE pin
  | { seq, op: "rx",   sock, bytes }        ; world → one socket's RX stream
  | { seq, op: "run",  ticks }              ; a journaled run of N ticks
  | { seq, op: "reset" };                   ; board power cycle
```

- **Edge pins.** An input pin driven by a net is *owned by the net*. The world
  may only journal pins no net claims — *the world cannot fight a wire*
  (`GIC-E02`).
- **worldHash** — SHA-256 rolling fold over canonical journal events, seeded
  `sha256("GSIC-GICP1-WORLD")` (domain-separated from GSP-1 and GBP-1).
- **stateHash** — SHA-256 over every socket's full machine attestation (the
  GSP-1 `stateHashOf`, including all TX bytes), plus the net values, the
  mailboxes (selectors, counters, inboxes), and the board tick.
- **Every tick is on the record.** `tick()` journals `{run, 1}`;
  `runTicks(n)` journals `{run, n}`. Chunking changes the journal's *shape*
  (hence the worldHash) but never the machine states (hence the stateHash) —
  exactly like GSP-1.
- **THE CLUSTER TWIN PROOF** — `replayCluster(board, resolver, journal)`
  rebuilds a fresh Backplane and re-applies the journal with identical guards,
  phases and delivery order. `LOCAL == REPLAY` at cluster scale. Flip one
  journaled bit and the attestations diverge — tamper-evident by construction.

---

## 6. GSB-1 — a board is a file

```jsonc
{
  "gsb":       { "format": "GSB-1", "tool": "GSIC-21 BOARD 1.0", "authors": [...], "license": "Apache-2.0", "created": "…" },
  "board":     { "name": "DISCOVERY-1", "sockets": [...], "wires": [...], "buses": [...], "mailbox": {...} },
  "source":    "<the GNet source — the board, as written>",
  "chips":     { "MYCHIP@ab12cd34": "<embedded .gsa artifact JSON>" },
  "resources": { "sockets": 3, "wires": 0, "buses": 0, "netBits": 0, "mailboxSockets": 3, "programWords": 214, "totalRate": 88, "maxRate": 32 },
  "lint":      [...],
  "lineage":   { "parent": null, "note": "Fork lineage — outside the content hash." },
  "integrity": { "algorithm": "gsic-sha256-v1", "payloadHash": "…", "artifactId": "DISCOVERY-1@1a2b3c4d" },
  "session":   { "journal": [...], "result": { "tick": 60, "worldHash": "…", "stateHash": "…", "perSocket": [...] } }
}
```

- **Content-addressed**: `NAME@hash8` over the canonical payload
  (board + source + chips + resources + lint). Same board, same ID, forever.
- **Admission by proof** (the third use of the GSP-1 gate): import → re-hash →
  admit every embedded chip artifact (re-hash, re-compile, vectors re-run) →
  re-compile the GNet source → re-assemble every program. ANY failure rejects.
- **Sessions**: a board exported after a run carries the journal and the
  result — anyone can re-live and verify the run via replay.
- **Forkable**: `lineage.parent` records the board this one was edited from.

---

## 7. Error catalogs

**GNet diagnostics** (compile-time, with line numbers): unknown chip · socket
name not UPPER_SNAKE · duplicate socket · missing program · rate out of range ·
wire driver/receiver direction · pin past chip geometry · input driven twice ·
bus width mismatch · bus without drive · bus without listeners · mailbox window
doesn't fit · mailbox socket twice · program assembly error · unknown board
section · unknown socket reference · unterminated string · mailbox base too low.

**GIC runtime errors**: `GIC-E01` unknown socket · `GIC-E02` the world cannot
fight a wire · `GIC-E03` pin index out of range · `GIC-E04` RX batch too large ·
`GIC-E05` artifact/board rejected (integrity / admission) · `GIC-E06` tick
budget exceeded · `GIC-E07` board source does not compile · `GIC-E08` internal
misuse.

**Lint findings**: `GNT-W01` island socket · `GNT-W02` program image reaches
into the mailbox window · `GNT-I01` single-socket board · `GNT-I02` high
aggregate rate.

---

## 8. Limits (part of the contract)

| Limit | Value |
|---|---|
| Sockets per board | 12 |
| GICP window per socket | 16 words |
| Rate per socket | 1..4096 instructions/tick |
| Bus width | 1..32 bits |
| RX batch per journal event | 1024 bytes |
| Ticks per `runTicks` call | 200 000 |

---

## 9. Conformance

A conforming GICP-1 runtime must:

1. execute ticks in the four-phase order of §3, sockets in declaration order;
2. deliver mailbox words in socket order, FIFO within a socket, with exactly
   one tick of flight;
3. answer the mailbox registers of §4 with the documented encodings, including
   the FNV-1a-32 name hashes;
4. refuse to journal world inputs on net-owned pins;
5. reproduce, from a board and its journal, the identical worldHash, stateHash
   and tick count (the Cluster Twin Proof);
6. admit GSB-1 boards by proof — integrity, embedded artifacts, source
   re-compilation — before any session runs.

The reference runtime (`src/lib/gsic/cluster.ts`) is pure TypeScript with zero
dependencies: the same module powers the Foundry CLUSTER tab, the verification
suite, and the browser-side twin proof.

---

## 10. Where it goes next

- **Iteration 16 · NET** will speak GICP across the wire: gateway fleets and
  edge agents (Raspberry Pi class) forming distributed clusters — the journal
  discipline defined here is what will keep them provable.
- **Iteration 12 · REGISTRY** will make `boards/` publishable and forkable the
  way `chips/` already is.

*Free forever. For all humanity.*
