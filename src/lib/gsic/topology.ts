/**
 * ============================================================================
 *  GSIC-21 · Topology Designer (Iteration 16 "NET")
 * ============================================================================
 *  Project : GSIC-21 — Global System of Integrated Circuits, 21st Century
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 *
 *  THE DESIGNER: eight canonical interconnect families, one deterministic
 *  analysis engine, one emitter. Design a fabric on paper — get live silicon.
 *
 *      line · ring · star · mesh · torus · tree · fat-tree · full
 *
 *  Every generator is a PURE FUNCTION of its parameters: same kind, same
 *  node count, same geometry ⇒ the same links, in the same order, forever.
 *  The metrics engine (degree, diameter, average hops, bisection bandwidth,
 *  vertex cut) is exact — brute-force where the graph is small enough to
 *  afford the truth, and clearly labeled where it is not.
 *
 *  ROUTING: buildRoutes() is THE routing algorithm of the whole iteration —
 *  the same function the GDN-1 checker uses at compile time and the Network
 *  engine uses at run time. The designer's table and the running fabric can
 *  never disagree, because they are one code path.
 * ============================================================================
 */

/* ========================================================================== *
 *  Plans and metrics
 * ========================================================================== */

export type TopologyKind =
  | "line"
  | "ring"
  | "star"
  | "mesh"
  | "torus"
  | "tree"
  | "fat-tree"
  | "full";

export const TOPOLOGY_KINDS: TopologyKind[] = [
  "line",
  "ring",
  "star",
  "mesh",
  "torus",
  "tree",
  "fat-tree",
  "full",
];

export interface TopoLink {
  /** Node index of end A (always the lower index). */
  a: number;
  /** Node index of end B (always the higher index). */
  b: number;
  latency: number;
  bw: number;
}

export interface TopologyPlan {
  kind: TopologyKind;
  /** Deterministic node names: N1..Nn. */
  nodes: string[];
  links: TopoLink[];
  /** Mesh/torus geometry (present when meaningful). */
  rows?: number;
  cols?: number;
}

export interface TopologyMetrics {
  nodes: number;
  links: number;
  degreeMin: number;
  degreeMax: number;
  /** Average degree, 3 decimals — deterministic rounding. */
  degreeAvg: number;
  /** Longest shortest path, in hops. */
  diameter: number;
  /** Average shortest path over all ordered pairs, 3 decimals. */
  avgHops: number;
  /** Minimum number of links crossing a balanced bisection. */
  bisectionBw: number;
  /** True when the bisection is a heuristic split instead of exhaustive. */
  bisectionApprox: boolean;
  /** Minimum vertex count whose removal disconnects the graph. */
  vertexCut: number;
  /** False when vertexCut is a proven lower bound ("> value") only. */
  vertexCutExact: boolean;
  connected: boolean;
}

export interface RouteTable {
  /** next[src][dst] = first-hop node index, or -1 when unreachable. */
  next: number[][];
  /** hops[src][dst] = shortest-path length, or -1 when unreachable. */
  hops: number[][];
}

/* ========================================================================== *
 *  Generators — pure functions, deterministic order
 * ========================================================================== */

export interface DesignOptions {
  /** Node count (2..16 — the GDN-1 network bound). */
  nodes: number;
  /** Column count for mesh/torus (derived from a square when omitted). */
  cols?: number;
  /** Per-hop flight time in network ticks (1..8, default 1). */
  latency?: number;
  /** Datagrams a link may launch per tick per direction (1..8, default 2). */
  bw?: number;
}

function normOpts(kind: TopologyKind, opts: DesignOptions): Required<Pick<DesignOptions, "latency" | "bw">> & { nodes: number; cols: number } {
  if (!Number.isInteger(opts.nodes) || opts.nodes < 2 || opts.nodes > 16) {
    throw new RangeError(`designTopology(${kind}): nodes must be an integer 2..16 (got ${opts.nodes}).`);
  }
  const latency = opts.latency ?? 1;
  const bw = opts.bw ?? 2;
  if (!Number.isInteger(latency) || latency < 1 || latency > 8) {
    throw new RangeError(`designTopology(${kind}): latency must be 1..8 (got ${latency}).`);
  }
  if (!Number.isInteger(bw) || bw < 1 || bw > 8) {
    throw new RangeError(`designTopology(${kind}): bw must be 1..8 (got ${bw}).`);
  }
  let cols = opts.cols ?? Math.ceil(Math.sqrt(opts.nodes));
  if (kind === "mesh" || kind === "torus") {
    if (!Number.isInteger(cols) || cols < 1 || cols > opts.nodes) {
      throw new RangeError(`designTopology(${kind}): cols must be an integer 1..${opts.nodes} (got ${cols}).`);
    }
  } else {
    cols = Math.ceil(Math.sqrt(opts.nodes));
  }
  return { nodes: opts.nodes, cols, latency, bw };
}

function makePlan(kind: TopologyKind, count: number, pairs: [number, number][], latency: number, bw: number, geom?: { rows: number; cols: number }): TopologyPlan {
  // Deduplicate undirected pairs, keep first-seen order, orient a < b.
  const seen = new Set<string>();
  const links: TopoLink[] = [];
  for (const [x, y] of pairs) {
    if (x === y) continue;
    const a = Math.min(x, y);
    const b = Math.max(x, y);
    const key = `${a}:${b}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push({ a, b, latency, bw });
  }
  const plan: TopologyPlan = {
    kind,
    nodes: Array.from({ length: count }, (_, i) => `N${i + 1}`),
    links,
  };
  if (geom) {
    plan.rows = geom.rows;
    plan.cols = geom.cols;
  }
  return plan;
}

/** Design a topology. Throws RangeError on invalid parameters. */
export function designTopology(kind: TopologyKind, opts: DesignOptions): TopologyPlan {
  const o = normOpts(kind, opts);
  const n = o.nodes;
  const L = o.latency;
  const B = o.bw;
  switch (kind) {
    case "line": {
      const pairs: [number, number][] = [];
      for (let i = 0; i + 1 < n; i++) pairs.push([i, i + 1]);
      return makePlan("line", n, pairs, L, B);
    }
    case "ring": {
      const pairs: [number, number][] = [];
      for (let i = 0; i + 1 < n; i++) pairs.push([i, i + 1]);
      if (n > 2) pairs.push([n - 1, 0]); // a 2-ring is a single link
      return makePlan("ring", n, pairs, L, B);
    }
    case "star": {
      const pairs: [number, number][] = [];
      for (let i = 1; i < n; i++) pairs.push([0, i]);
      return makePlan("star", n, pairs, L, B);
    }
    case "mesh":
    case "torus": {
      const cols = o.cols;
      const rows = Math.ceil(n / cols);
      const pairs: [number, number][] = [];
      const id = (r: number, c: number) => r * cols + c;
      const exists = (r: number, c: number) => {
        const v = id(r, c);
        return v < n;
      };
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (!exists(r, c)) continue;
          if (kind === "mesh") {
            if (c + 1 < cols && exists(r, c + 1)) pairs.push([id(r, c), id(r, c + 1)]);
            if (r + 1 < rows && exists(r + 1, c)) pairs.push([id(r, c), id(r + 1, c)]);
          } else {
            // torus: wrap in both axes — but never wrap to self or beyond the
            // actual node count (partial last rows stay honest, no ghost wires)
            const cr = id(r, (c + 1) % cols);
            if (cr !== id(r, c) && cr < n) pairs.push([id(r, c), cr]);
            const cd = id((r + 1) % rows, c);
            if (cd !== id(r, c) && cd < n) pairs.push([id(r, c), cd]);
          }
        }
      }
      return makePlan(kind, n, pairs, L, B, { rows, cols });
    }
    case "tree": {
      const pairs: [number, number][] = [];
      for (let i = 1; i < n; i++) pairs.push([(i - 1) >> 1, i]);
      return makePlan("tree", n, pairs, L, B);
    }
    case "fat-tree": {
      if (n < 6) {
        throw new RangeError(`designTopology(fat-tree): needs at least 6 nodes (2 core + 2 edge + 2 hosts); got ${n}.`);
      }
      // [ C0 C1 | E0 E1 | H0 H1 … ] — pods of two edge switches.
      const CORE0 = 0, CORE1 = 1, EDGE0 = 2, EDGE1 = 3;
      const pairs: [number, number][] = [
        [CORE0, EDGE0],
        [CORE0, EDGE1],
        [CORE1, EDGE0],
        [CORE1, EDGE1],
      ];
      for (let h = 4; h < n; h++) {
        pairs.push([h % 2 === 0 ? EDGE0 : EDGE1, h]);
      }
      return makePlan("fat-tree", n, pairs, L, B);
    }
    case "full": {
      if (n > 11) {
        throw new RangeError(`designTopology(full): fully-connected is capped at 11 nodes (55 links stay under the GDN-1 link budget); got ${n}.`);
      }
      const pairs: [number, number][] = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
      return makePlan("full", n, pairs, L, B);
    }
    default:
      throw new RangeError(`designTopology: unknown kind '${String(kind)}'.`);
  }
}

/* ========================================================================== *
 *  Analysis — exact, and honest about what is exact
 * ========================================================================== */

/** Breadth-first shortest paths from one source; ties broken by node index. */
function bfsFrom(adj: number[][], src: number): { dist: number[]; parent: number[] } {
  const n = adj.length;
  const dist = new Array<number>(n).fill(-1);
  const parent = new Array<number>(n).fill(-1);
  dist[src] = 0;
  const queue = [src];
  for (let head = 0; head < queue.length; head++) {
    const u = queue[head];
    for (const v of adj[u]) {
      if (dist[v] === -1) {
        dist[v] = dist[u] + 1;
        parent[v] = u;
        queue.push(v);
      }
    }
  }
  return { dist, parent };
}

function adjacency(nodeCount: number, links: { a: number; b: number }[]): number[][] {
  const adj: number[][] = Array.from({ length: nodeCount }, () => []);
  for (const l of links) {
    adj[l.a].push(l.b);
    adj[l.b].push(l.a);
  }
  // Ascending node index — the deterministic neighbor order.
  for (const a of adj) a.sort((x, y) => x - y);
  return adj;
}

function isConnected(nodeCount: number, links: { a: number; b: number }[]): boolean {
  if (nodeCount === 0) return true;
  const { dist } = bfsFrom(adjacency(nodeCount, links), 0);
  return dist.every((d) => d !== -1);
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** Is the graph complete? (K2 counts — a single link joins two nodes fully.) */
function isComplete(nodeCount: number, linkCount: number): boolean {
  return linkCount === (nodeCount * (nodeCount - 1)) / 2;
}

/**
 * Exact minimum vertex cut by brute force over removal sets of size 1..cap.
 * A removal "disconnects" when the surviving graph has ≥ 2 nodes in ≥ 2
 * components. Complete graphs never disconnect — their cut is n-1 by
 * definition and is reported exactly.
 */
function minVertexCut(nodeCount: number, adj: number[][]): { cut: number; exact: boolean } {
  if (nodeCount <= 1) return { cut: 0, exact: true };
  const linkCount = adj.reduce((a, l) => a + l.length, 0) / 2;
  if (isComplete(nodeCount, linkCount)) return { cut: nodeCount - 1, exact: true };
  const cap = Math.min(6, nodeCount - 2);
  const nodes = Array.from({ length: nodeCount }, (_, i) => i);
  // Enumerate removal sets by increasing size — first hit is the minimum.
  for (let size = 1; size <= cap; size++) {
    const removed: number[] = [];
    const rec = (start: number): boolean => {
      if (removed.length === size) {
        const gone = new Set(removed);
        const alive = nodes.filter((v) => !gone.has(v));
        if (alive.length < 2) return false; // not a disconnection by convention
        // Remap the surviving graph onto 0..alive.length-1 before the BFS.
        const pos = new Map(alive.map((v, i) => [v, i]));
        const sub: number[][] = alive.map((v) =>
          adj[v].filter((u) => !gone.has(u)).map((u) => pos.get(u)!),
        );
        const { dist } = bfsFrom(sub, 0);
        return dist.some((d) => d === -1);
      }
      for (let i = start; i < nodeCount; i++) {
        removed.push(i);
        if (rec(i + 1)) return true;
        removed.pop();
      }
      return false;
    };
    if (rec(0)) return { cut: size, exact: true };
  }
  return { cut: cap + 1, exact: false }; // proven lower bound only
}

/** Minimum links crossing a balanced bisection (exact for n ≤ 18). */
function bisection(nodeCount: number, links: { a: number; b: number }[]): { bw: number; approx: boolean } {
  if (nodeCount < 2) return { bw: 0, approx: false };
  if (nodeCount > 18) {
    // Deterministic heuristic: parity split. Flagged, never silent.
    let cross = 0;
    for (const l of links) if (l.a % 2 !== l.b % 2) cross++;
    return { bw: cross, approx: true };
  }
  const half = nodeCount >> 1;
  let best = Infinity;
  const side = new Array<boolean>(nodeCount).fill(false);
  const rec = (i: number, ones: number): void => {
    if (ones === half) {
      // Remaining nodes all go to the other side.
      for (let k = i; k < nodeCount; k++) side[k] = false;
      let cross = 0;
      for (const l of links) if (side[l.a] !== side[l.b]) cross++;
      if (cross < best) best = cross;
      return;
    }
    if (i === nodeCount) return;
    side[i] = true;
    rec(i + 1, ones + 1);
    side[i] = false;
    rec(i + 1, ones);
  };
  rec(0, 0);
  return { bw: best, approx: false };
}

export function analyzeTopology(plan: TopologyPlan): TopologyMetrics {
  const n = plan.nodes.length;
  const adj = adjacency(n, plan.links);
  const degree = adj.map((a) => a.length);
  const degreeMin = Math.min(...degree);
  const degreeMax = Math.max(...degree);
  const degreeAvg = round3(degree.reduce((a, b) => a + b, 0) / n);

  let diameter = 0;
  let hopSum = 0;
  let reachablePairs = 0;
  for (let s = 0; s < n; s++) {
    const { dist } = bfsFrom(adj, s);
    for (let d = 0; d < n; d++) {
      if (d === s) continue;
      if (dist[d] === -1) continue;
      reachablePairs++;
      hopSum += dist[d];
      if (dist[d] > diameter) diameter = dist[d];
    }
  }
  const connected = reachablePairs === n * (n - 1);
  const avgHops = reachablePairs > 0 ? round3(hopSum / reachablePairs) : 0;

  const bis = bisection(n, plan.links);
  const cut = minVertexCut(n, adj);

  return {
    nodes: n,
    links: plan.links.length,
    degreeMin,
    degreeMax,
    degreeAvg,
    diameter: connected ? diameter : -1,
    avgHops,
    bisectionBw: bis.bw,
    bisectionApprox: bis.approx,
    vertexCut: cut.cut,
    vertexCutExact: cut.exact,
    connected,
  };
}

/* ========================================================================== *
 *  Routing — THE one true table (designer + checker + runtime share this)
 * ========================================================================== */

/**
 * Deterministic shortest-path routing: BFS from every source, neighbors
 * visited in ascending node index, first path wins. next[src][src] = src
 * (self); unreachable = -1. Manual route overrides in GDN-1 REPLACE entries
 * of this table — the checker then re-validates loop-freedom on the merged
 * table, so a designer can bend paths but never break the network.
 */
export function buildRoutes(nodeCount: number, links: { a: number; b: number }[]): RouteTable {
  const adj = adjacency(nodeCount, links);
  const next: number[][] = [];
  const hops: number[][] = [];
  for (let s = 0; s < nodeCount; s++) {
    const { dist, parent } = bfsFrom(adj, s);
    const rowN = new Array<number>(nodeCount).fill(-1);
    const rowH = new Array<number>(nodeCount).fill(-1);
    rowN[s] = s;
    rowH[s] = 0;
    for (let d = 0; d < nodeCount; d++) {
      if (d === s || dist[d] === -1) continue;
      // Walk the parent chain back to the source; the hop after it is first.
      let v = d;
      while (parent[v] !== s && parent[v] !== -1) v = parent[v];
      if (parent[v] === s) {
        rowN[d] = v;
        rowH[d] = dist[d];
      }
    }
    next.push(rowN);
    hops.push(rowH);
  }
  return { next, hops };
}

/* ========================================================================== *
 *  Emission — the designer's output is a runnable GDN-1 net
 * ========================================================================== */

export interface EmitOptions {
  /** Chip reference for every node (default PRAGATI-G1). */
  chip?: string;
  /** Instructions retired per node per tick (default 4). */
  rate?: number;
  /** Node program (GASM). Default: the NET ECHO service program. */
  program?: string;
  /** Net name (default FABRIC-<KIND>-<N>). */
  name?: string;
}

/** The default node program: poll the window, answer any datagram +1. */
export const NET_ECHO_PROGRAM = `; NET ECHO — answer every datagram with payload+1
; R9 = window base · R1 = word 0 · R2 = sender
start:
  LDI  R9, __GDN_BASE__
  LDI  R10, 1         ; the constant one — window writes take registers
loop:
  LD   R8, R9, 7         ; DNPND — anything for me?
  ANDI R8, R8, 1
  JNZ  loop
  LD   R1, R9, 9         ; DNRP0 — the payload
  LD   R2, R9, 8         ; DNSRC — who sent it?
  ST   R9, 14, R10       ; DNPOP — done with it
  CMPI R2, -1            ; the world has no node index
  JZ   loop
  ST   R9, 3, R2         ; DNSEL = the sender
  ADDI R1, R1, 1         ; …+1
  ST   R9, 5, R1         ; DNPSH
  ST   R9, 6, R10        ; DNSND — fly home
  LDI  R7, 46            ; '.'
  TXP  R7
  JMP  loop`;

/** Emit a complete, runnable GDN-1 net source from a designed topology. */
export function emitNetSource(plan: TopologyPlan, opts: EmitOptions = {}): string {
  const m = analyzeTopology(plan);
  const chip = opts.chip ?? "PRAGATI-G1";
  const rate = opts.rate ?? 4;
  const name = opts.name ?? `FABRIC-${plan.kind.toUpperCase().replace("-", "")}-${plan.nodes.length}`;
  const program = (opts.program ?? NET_ECHO_PROGRAM).replace(/__GDN_BASE__/g, "4000");
  const head = `/*
 * ${name} — a ${plan.kind} fabric of ${plan.nodes.length} nodes
 * Designed in the Foundry NET tab — topology to silicon in one click.
 * diameter ${m.diameter} · avg hops ${m.avgHops} · bisection ${m.bisectionBw} · vertex cut ${m.vertexCut}${m.vertexCutExact ? "" : "+"}
 */
net ${name} {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "${plan.nodes.length}-node ${plan.kind} fabric — generated by the topology designer."
    window  4000`;
  const nodes = plan.nodes
    .map((nname) => `    node ${nname} { chip ${chip}  rate ${rate}  program {\n${program
      .split("\n")
      .map((l) => "        " + l)
      .join("\n")}\n    } }`)
    .join("\n");
  const links = plan.links
    .map((l) => `    link { ${plan.nodes[l.a]} <-> ${plan.nodes[l.b]}  latency ${l.latency}  bw ${l.bw} }`)
    .join("\n");
  return `${head}\n\n${nodes}\n\n${links}\n}`;
}
