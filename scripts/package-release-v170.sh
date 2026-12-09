#!/bin/bash
# GSIC-21 · Build the Iteration 16 release zip (v1.7.0 NET)
# Full repo + the NET artifact kit (five showcase nets, topology designs,
# a notarized GSN-1 session, the GDN-1 spec) + release evidence.
set -euo pipefail

cd "$(cd "$(dirname "$0")/.." && pwd)"
STAGE=/tmp/GISC21_v1.7.0_NET
ZIP=download/GISC21_v1.7.0_NET_complete_stack.zip

rm -rf "$STAGE" "$ZIP"
mkdir -p "$STAGE"

# 1 · the repo (source of truth)
rsync -a --quiet \
  --exclude node_modules --exclude .next --exclude .git \
  --exclude tsconfig.tsbuildinfo --exclude dev.log --exclude tool-results \
  --exclude '.env' --exclude '.zscripts' --exclude 'download' \
  --exclude '.eda' --exclude 'skills' --exclude 'upload' --exclude 'examples' \
  ./ "$STAGE"/

# 2 · the NET artifact kit
mkdir -p "$STAGE/net-artifacts"
bun -e '
import { writeFileSync } from "node:fs";
import { compileNet, Network, recordNetSession, serializeNetSession, netTwinProof, GDN_VERSION } from "./src/lib/gsic/net";
import { builtinChipResolver } from "./src/lib/gsic/cluster";
import { NET_TEMPLATES, makeFabricNet } from "./src/lib/gsic/net-samples";
import { designTopology, emitNetSource } from "./src/lib/gsic/topology";

// the five showcase nets
for (const t of NET_TEMPLATES) {
  writeFileSync(`download/gsic-net/${t.name}.gdn`, t.source);
}
// designer outputs for every family
const families = ["line", "ring", "star", "mesh", "torus", "tree", "fat-tree", "full"] as const;
for (const kind of families) {
  const n = kind === "fat-tree" ? 8 : kind === "full" ? 5 : 6;
  const plan = designTopology(kind, { nodes: n, ...(kind === "mesh" || kind === "torus" ? { cols: 3 } : {}) });
  writeFileSync(`download/gsic-net/designer-${kind.replace("-", "")}-${n}.gdn`, emitNetSource(plan));
}
// a notarized session: SENSOR-MESH with the world in the journal
const r = compileNet(NET_TEMPLATES[2].source, builtinChipResolver)!;
const nw = new Network({ net: r.net });
nw.runTicks(30);
nw.inject("HUB", [170]);
nw.runTicks(60);
const art = recordNetSession(nw);
writeFileSync("download/gsic-net/SENSOR-MESH-session.gsn.json", serializeNetSession(art));
writeFileSync("download/gsic-net/README.md", `# GSIC NET artifact kit (Iteration 16 · ${GDN_VERSION})

- ECHO-2.gdn — discovery by name hash over one link (41 → 42)
- RING-PIPE.gdn — the token that never dies: 4 relays, +1 per hop, gateway kick
- SENSOR-MESH.gdn — the full agent loop: sensor → ship → hub → actuator → monitor
- FAULT-LINE.gdn — a link starts CUT; loss counted; restore journaled
- FABRIC-8 (as designer-fattree-8.gdn) — topology designer output, one click to silicon
- designer-*.gdn — every family emitted from the topology designer
- SENSOR-MESH-session.gsn.json — a notarized GSN-1 session (journal + attestation,
  self-verifying: recompile + replay reproduces the embedded hashes)

Compile and run in the Foundry NET tab, or verify the session:

  bun scripts/test-net.ts
`);
console.log("net artifacts written: session tick", art.result.tick, "hash", art.result.networkHash.slice(0, 12));
' >/dev/null
cp -r download/gsic-net/. "$STAGE/net-artifacts/"

# 3 · release notes
mkdir -p "$STAGE/release-evidence"
cat > "$STAGE/release-evidence/ITERATION-16-RELEASE-NOTES.md" <<'NOTES'
# GSIC-21 v1.7.0 — NET (Iteration 16)

## GDN-1 — the network becomes the machine
- Nets as text: nodes (chips + GASM programs), links with REAL flight time
  (latency 1..8 ticks/hop) and bandwidth (1..8 datagrams/tick/direction),
  store-and-forward routing through transit outboxes — the datagram hops, it
  never teleports. TTL 1..16, loopback, 4-word datagrams, the frozen
  GN-E01..E16 diagnostics catalog.
- The 16-word GDN window in every node: discovery by name hash (FNV-1a of the
  node name — scan, compare, never assume an index), reply-to-sender DNSRC
  with peek semantics, DNPND status bits, DNTTL clamping.
- Routing: ONE BFS algorithm (index tie-break) shared by the designer, the
  checker and the runtime — tables can never disagree. Manual `route`
  overrides are loop-proven at compile time.
- Fault injection: cut any link live (in-flight datagrams lost and counted),
  restore journaled; head-of-line blocking on saturated links is real
  store-and-forward behavior, kept and tested.
- EDGE AGENTS: seeded sensors (xorshift32 random / ramp / pulse streams onto
  owned input pins — the world cannot fight a sensor), monitors (every
  watched output-pin transition journaled), gateways (the world's door:
  journaled injects, tapped deliveries).
- THE TOPOLOGY DESIGNER: eight families (line, ring, star, mesh, torus, tree,
  fat-tree, full) with EXACT analysis — diameter, average hops, exhaustive
  bisection bandwidth, brute-force vertex cut (honestly flagged when a bound)
  — and one click from a designed topology to a compiled, running net.
- THE NET TWIN PROOF: the whole world journal (pins, injects, cuts, restores)
  re-executed on a fresh fabric — LOCAL == REPLAY. The network hash attests
  every machine, queue, flight and agent.
- GSN-1 sessions (.gsn.json): net source + journal + attestation; verification
  recompiles and replays — forge the hash, the journal or the source and it
  fails. The session proves itself on any runtime.
- Five showcase nets + the NET tab in the Foundry (designer, live fabric
  graph, link CUT/RESTORE, agents, fabric log, inject console, proof, export).
- docs/NET-GDN1.md; battery: 126/126 (scripts/test-net.ts).

## Totals
1445/1445 checks green (1319 legacy + 126 NET).
Toolchain (all free): yosys + iverilog + klayout (conda-forge) for the
SYNTH/FAB suites; everything else is pure TypeScript.
NOTES

# 4 · zip it
cd /tmp
zip -r -q "$OLDPWD/$ZIP" GISC21_v1.7.0_NET
cd "$OLDPWD"
echo "release zip: $ZIP ($(du -h "$ZIP" | cut -f1))"
