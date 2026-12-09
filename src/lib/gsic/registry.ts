/**
 * ============================================================================
 *  GSIC-21 · THE REGISTRY — Iteration 12 "REGISTRY"
 * ============================================================================
 *  The Docker-Hub-for-chips. A registry of GSIC artifacts — chips, boards,
 *  systems, kernels, programs — where every listing CARRIES ITS OWN PROOF.
 *
 *    publish ──► ADMIT BY PROOF ──► content-addressed entry (NAME@hash)
 *    install ──► RE-PROVE NOW     ──► the artifact runs, or it doesn't ship
 *
 *  THE FOUR BREAKTHROUGH CONTRACTS OF THE REGISTRY:
 *
 *  1. THE REGISTRY IS A FILE (GSR-1).  A registry serializes to one
 *     deterministic JSON bundle — commit it to a repo, attach it to an
 *     email, PR it into the main genome. "registry-as-repo" mirrors
 *     "chip-as-repo" (GAF-1) and "board-as-repo" (GSB-1).
 *
 *  2. TRUSTLESS LISTINGS.  The registry never trusts the publisher. Every
 *     entry is admitted by proof at publish time AND re-proven at install
 *     time: chips re-hash + re-compile + re-run their vectors (GAF-1),
 *     boards re-compile + re-admit embedded chips (GSB-1), systems
 *     validate + construct (GSIC-SYSTEM-1), kernels re-compile (GFlow),
 *     programs re-assemble (GASM). A tampered listing cannot install.
 *
 *  3. IDENTITY, LINEAGE, STARS — ALL DETERMINISTIC.  Entries are
 *     content-addressed (same artifact → same id, forever). Forks carry
 *     BOTH the artifact's own lineage AND the registry's forkOf chain.
 *     Stars are sorted unique identity strings. The whole registry folds
 *     into one stateHash — same registry, same hash, everywhere, forever.
 *
 *  4. SIGNATURES STACK (GSec interop).  A listing may carry a real
 *     Ed25519 signature. Chips sign the EXACT GSec chip manifest
 *     (GSIC-GSEC-SIGN-V1 — a GSec `verify` on the installed chip confirms
 *     it); other kinds sign the GSIC-GSR-SIGN-V1 payload digest. GAF-1
 *     integrity (what changed) and Ed25519 (who vouches) now stack at
 *     registry scale.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (free for all humanity)
 * ============================================================================
 */

import { assemble } from "./assembler";
import {
  builtinChipResolver,
  buildBoardArtifact,
  certifyBoardArtifact,
  type GsbArtifact,
} from "./cluster";
import { compileGnet } from "./gnet";
import { compileGFlow } from "./gflow";
import {
  gsecIdentityKeyPair,
  gsecSignMessage,
  GSEC_SIGN_DOMAIN,
} from "./gsec";
import {
  bytesToHex,
  ed25519Sign,
  ed25519Verify,
  hexToBytes,
} from "./ed25519";
import { validateProfile } from "./profiles";
import { CompositeMachine, type SystemProfileDef } from "./composite";
import {
  canonicalJson,
  certifyArtifact,
  fabricate,
  parseArtifact,
  type GafArtifact,
} from "./fabric";
import { compileGsl } from "./gsl";
import { sha256Hex, shortHash } from "./sha256";
import type { ChipDefinition } from "./isa-spec";

/* ========================================================================== *
 *  Constants · limits · the frozen diagnostic catalog
 * ========================================================================== */

export const GSR_FORMAT = "GSR-1";
export const REGISTRY_TOOL = "GSIC-21 REGISTRY 1.0";
export const GSR_SIGN_DOMAIN = "GSIC-GSR-SIGN-V1";

export const REGISTRY_LIMITS = {
  /** Maximum entries in one registry bundle. */
  maxEntries: 1024,
  /** Maximum serialized payload size per entry, bytes. */
  maxPayloadBytes: 512 * 1024,
  /** Maximum tags per entry. */
  maxTags: 8,
  /** Maximum stars per entry (deterministic DoS guard). */
  maxStars: 256,
} as const;

/** Frozen GSR-1 error catalog. Diagnostics are part of the spec. */
export const GR_ERRORS: Record<string, string> = {
  "GR-E01": "registry malformed — not a GSR-1 bundle",
  "GR-E02": "unknown artifact kind",
  "GR-E03": "payload failed admission by proof",
  "GR-E04": "entry not found",
  "GR-E05": "invalid name (1..32 chars: letters, digits, hyphen; must start alphanumeric)",
  "GR-E06": "invalid namespace (1..24 chars: letters, digits, hyphen; must start alphanumeric)",
  "GR-E07": "invalid tag (1..16 chars: lowercase letters, digits, hyphen)",
  "GR-E08": "invalid star identity (1..32 chars: letters, digits, hyphen, dot)",
  "GR-E09": "fork must preserve the artifact kind",
  "GR-E10": "fork rename failed — no declaration line found in source",
  "GR-E11": "entry signature failed verification",
  "GR-E12": "search query too long (max 64 chars)",
  "GR-E13": "registry limit exceeded",
  "GR-E14": "payload too large",
  "GR-E15": "registry verification failed — a listed entry no longer proves itself",
  "GR-E16": "merge conflict — same content id with conflicting metadata",
};

export function grError(code: keyof typeof GR_ERRORS, detail: string): Error {
  return new Error(`${code}: ${GR_ERRORS[code]} — ${detail}`);
}

/* ========================================================================== *
 *  Kinds · payloads · entries
 * ========================================================================== */

export type RegistryKind = "chip" | "board" | "system" | "kernel" | "program";

export const REGISTRY_KINDS: RegistryKind[] = ["chip", "board", "system", "kernel", "program"];

/** Kernel payload — GFlow source, self-describing. */
export interface KernelPayload {
  format: "GFLOW-1";
  name: string;
  desc: string;
  source: string;
}

/** Program payload — GASM source + the chip label it targets (if any). */
export interface ProgramPayload {
  format: "GASM-1";
  name: string;
  chip: string | null;
  source: string;
}

export type RegistryPayload = GafArtifact | GsbArtifact | Record<string, unknown> | KernelPayload | ProgramPayload;

export interface EntrySignature {
  /** The GSec identity name that signed. */
  identity: string;
  /** Hex Ed25519 public key. */
  pubkey: string;
  /** Hex Ed25519 signature. */
  sig: string;
  /** What was signed: "GSIC-GSEC-SIGN-V1" (chip manifest) or GSIC-GSR-SIGN-V1 (payload digest). */
  domain: string;
}

export interface RegistryEntry {
  /** Content-addressed id: NAME@hhhhhhhh — same artifact, same id, forever. */
  id: string;
  kind: RegistryKind;
  /** Package name (the artifact's own name). */
  name: string;
  /** Author namespace — "gsic", "community", your name. */
  namespace: string;
  /** Version ordinal within (namespace, name): 1, 2, 3… */
  version: number;
  desc: string;
  tags: string[];
  /** Registry lineage: the entry id this one was forked from. */
  forkOf: string | null;
  forkDepth: number;
  /** Sorted unique star identities. */
  stars: string[];
  signature: EntrySignature | null;
  /** The artifact itself, kind-specific. */
  payload: unknown;
  /** Global publish ordinal (append-only). */
  seq: number;
}

export interface GsrBundle {
  gsr: {
    format: string;
    tool: string;
    name: string;
    license: string;
    /** Number of published entries — the registry's revision counter. */
    revision: number;
  };
  entries: RegistryEntry[];
}

/* ========================================================================== *
 *  Validation helpers
 * ========================================================================== */

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,31}$/;
const NS_RE = /^[A-Za-z0-9][A-Za-z0-9-]{0,23}$/;
const TAG_RE = /^[a-z0-9][a-z0-9-]{0,15}$/;
const STAR_RE = /^[A-Za-z0-9][A-Za-z0-9.-]{0,31}$/;

function checkName(name: string): void {
  if (!NAME_RE.test(name)) throw grError("GR-E05", `'${name}'`);
}
function checkNamespace(ns: string): void {
  if (!NS_RE.test(ns)) throw grError("GR-E06", `'${ns}'`);
}
function checkTags(tags: string[]): void {
  for (const t of tags) if (!TAG_RE.test(t)) throw grError("GR-E07", `'${t}'`);
  if (tags.length > REGISTRY_LIMITS.maxTags) {
    throw grError("GR-E07", `${tags.length} tags (max ${REGISTRY_LIMITS.maxTags})`);
  }
}
function checkStarIdentity(identity: string): void {
  if (!STAR_RE.test(identity)) throw grError("GR-E08", `'${identity}'`);
}

/* ========================================================================== *
 *  Admission by proof — THE gate (publish AND install run this)
 * ========================================================================== */

export interface AdmitStats {
  chip?: { area: number; energyClass: string; extensions: number; vectors: number };
  board?: { sockets: number; wires: number; buses: number; admittedChips: number };
  system?: { cores: number; pCores: number; eCores: number; memWords: number; fabric: string | null };
  kernel?: { nodes: number; chains: number; firings: number; waves: number };
  program?: { instructions: number; chip: string | null };
}

export interface AdmitResult {
  ok: boolean;
  /** Content-addressed id for this payload. */
  id: string;
  /** Human-readable proof summary for the UI. */
  detail: string;
  stats: AdmitStats;
}

/** The kind-specific digest of a payload — what non-chip signatures cover. */
export function payloadDigestOf(kind: RegistryKind, payload: unknown): string {
  return sha256Hex(canonicalJson({ format: kind, payload }));
}

/**
 * ADMIT A PAYLOAD BY PROOF. Pure function: same payload → same verdict,
 * everywhere, forever. This is the registry's trust model — it runs at
 * publish time AND again at install time. A payload that cannot prove
 * itself never becomes a listing, and a listing that stops proving itself
 * cannot install.
 */
export function admitPayload(kind: RegistryKind, payload: unknown): AdmitResult {
  switch (kind) {
    case "chip": {
      /* .gsa text is not required — payload is the parsed artifact. */
      const a = payload as GafArtifact;
      if (!a || typeof a !== "object" || !a.integrity || !a.chip) {
        throw grError("GR-E03", "chip payload is not a GAF-1 artifact object");
      }
      /* Re-certify: re-hash the content, recompile the source, re-run vectors. */
      const cert = certifyArtifact(a);
      if (!cert.integrityOk) {
        throw grError(
          "GR-E03",
          `integrity failed — embedded ${cert.embeddedHash.slice(0, 12)}… but content hashes to ${cert.recomputedHash.slice(0, 12)}… (corrupted or forged)`,
        );
      }
      if (cert.compileError) {
        throw grError("GR-E03", `embedded source no longer compiles — ${cert.compileError}`);
      }
      if (!cert.certified) {
        const fails = cert.results.filter((v) => !v.pass);
        throw grError(
          "GR-E03",
          `self-certification failed — ${fails.length}/${cert.results.length} vectors fail on this machine`,
        );
      }
      return {
        ok: true,
        id: cert.artifactId,
        detail: `GAF-1 re-hashed · source recompiled · ${cert.results.length}/${cert.results.length} vectors re-run and PASSED`,
        stats: {
          chip: {
            area: a.resources.areaMM2,
            energyClass: a.resources.energyClass,
            extensions: a.resources.extensions,
            vectors: a.vectors.length,
          },
        },
      };
    }

    case "board": {
      const a = payload as GsbArtifact;
      if (!a || typeof a !== "object" || !a.integrity || !a.board) {
        throw grError("GR-E03", "board payload is not a GSB-1 artifact object");
      }
      const cert = certifyBoardArtifact(a);
      if (!cert.integrityOk) {
        throw grError(
          "GR-E03",
          `integrity failed — embedded ${a.integrity.payloadHash.slice(0, 12)}… but content hashes to ${cert.recomputedHash.slice(0, 12)}…`,
        );
      }
      if (cert.rejected.length > 0) {
        throw grError("GR-E03", `embedded chip rejected: ${cert.rejected[0].ref} — ${cert.rejected[0].reason}`);
      }
      if (!cert.compiles || !cert.checked) {
        const e = cert.compileErrors[0];
        throw grError("GR-E03", `GNet source does not compile${e ? ` — line ${e.line}: ${e.message}` : ""}`);
      }
      const b = a.board;
      return {
        ok: true,
        id: `${b.name}@${cert.recomputedHash.slice(0, 8)}`,
        detail: `GSB-1 re-hashed · GNet recompiled · ${cert.admitted.length} embedded chip${cert.admitted.length === 1 ? "" : "s"} admitted by proof`,
        stats: {
          board: {
            sockets: b.sockets.length,
            wires: b.wires?.length ?? 0,
            buses: b.buses?.length ?? 0,
            admittedChips: cert.admitted.length,
          },
        },
      };
    }

    case "system": {
      /* Payload is the GSIC-SYSTEM-1 profile object. */
      const p = payload as Record<string, unknown>;
      if (!p || typeof p !== "object") throw grError("GR-E03", "system payload is not an object");
      if (p.format !== "GSIC-SYSTEM-1") {
        throw grError("GR-E03", `format must be "GSIC-SYSTEM-1" (got '${String(p.format)}')`);
      }
      const errs = validateProfile(p as never);
      if (errs.length > 0) throw grError("GR-E03", `profile invalid — ${errs[0]}`);
      const digest = payloadDigestOf("system", p);
      /* THE SMOKE TEST: the profile must construct and tick as a real
       * composite machine. Structural failures throw; machine faults are
       * legitimate states, not proof failures. */
      let cores = 0, pCores = 0, eCores = 0, memWords = 0, fabric: string | null = null;
      try {
        const profile = p as unknown as SystemProfileDef;
        const cm = new CompositeMachine(profile);
        cm.run(4);
        const c = (p as { cores?: { kind?: string }[] }).cores ?? [];
        cores = c.length;
        pCores = c.filter((x) => x.kind === "P").length;
        eCores = c.filter((x) => x.kind === "E").length;
        memWords = Number((p as { memory?: { words?: number } }).memory?.words ?? 0);
        const f = (p as { fabric?: { rows?: number; cols?: number } | null }).fabric;
        fabric = f ? `${f.rows}×${f.cols} TEJAS` : null;
      } catch (e) {
        throw grError("GR-E03", `composite construction failed — ${(e as Error).message}`);
      }
      return {
        ok: true,
        id: `${String(p.id)}@${shortHash(digest)}`,
        detail: `GSIC-SYSTEM-1 validated · composite machine constructed · 4-tick smoke run PASSED`,
        stats: { system: { cores, pCores, eCores, memWords, fabric } },
      };
    }

    case "kernel": {
      const k = payload as KernelPayload;
      if (!k || k.format !== "GFLOW-1" || typeof k.source !== "string") {
        throw grError("GR-E03", "kernel payload is not a GFLOW-1 object");
      }
      const r = compileGFlow(k.source);
      if (!r.ok) {
        const e = r.errors[0];
        throw grError("GR-E03", `GFlow compile failed${e ? ` — line ${e.line}: ${e.message}` : ""}`);
      }
      const st = r.stats ?? { nodes: 0, chains: 0, firings: 0, waves: 0, peAssigns: 0, wbSlots: 0 };
      const digest = payloadDigestOf("kernel", k);
      return {
        ok: true,
        id: `${k.name}@${shortHash(digest)}`,
        detail: `GFlow recompiled · ${st.nodes} DFG nodes · ${st.chains} MACC chains · ${st.waves} deterministic waves`,
        stats: {
          kernel: {
            nodes: st.nodes,
            chains: st.chains,
            firings: st.firings,
            waves: st.waves,
          },
        },
      };
    }

    case "program": {
      const pr = payload as ProgramPayload;
      if (!pr || pr.format !== "GASM-1" || typeof pr.source !== "string") {
        throw grError("GR-E03", "program payload is not a GASM-1 object");
      }
      /* Resolve the target chip for symbolic XINS, if declared. */
      let chip: ChipDefinition | null = null;
      if (pr.chip) {
        chip = builtinChipResolver(pr.chip);
        if (!chip) throw grError("GR-E03", `target chip '${pr.chip}' does not resolve on this runtime`);
      }
      const extNames = chip ? new Map([...chip.extensions.values()].map((x) => [x.name, x.xcode])) : undefined;
      const r = assemble(pr.source, extNames);
      if (r.errors.length > 0) {
        const e = r.errors[0];
        throw grError("GR-E03", `assembly failed — line ${e.line}: ${e.message}`);
      }
      const digest = payloadDigestOf("program", pr);
      return {
        ok: true,
        id: `${pr.name}@${shortHash(digest)}`,
        detail: `GASM re-assembled · ${r.image.length} words · 0 errors · runs on ${pr.chip ?? "any AISC-1 chip"}`,
        stats: { program: { instructions: r.image.length, chip: pr.chip ?? null } },
      };
    }

    default:
      throw grError("GR-E02", `'${kind as string}'`);
  }
}

/* ========================================================================== *
 *  Signatures — real Ed25519, GSec interop for chips
 * ========================================================================== */

/** The exact bytes an entry signature covers. */
export function entrySignMessage(kind: RegistryKind, payload: unknown, compileChip?: ChipDefinition): Uint8Array {
  if (kind === "chip" && compileChip) {
    /* EXACT GSec interop: the same manifest bytes `verify "hex"` checks. */
    return gsecSignMessage(compileChip);
  }
  return new TextEncoder().encode(`${GSR_SIGN_DOMAIN}\n${payloadDigestOf(kind, payload)}`);
}

/** Sign a payload with a GSec identity (deterministic key from name+seed). */
export function signPayload(
  kind: RegistryKind,
  payload: unknown,
  identity: string,
  seedMaterial: string,
  compileChip?: ChipDefinition,
): EntrySignature {
  const kp = gsecIdentityKeyPair(identity, seedMaterial);
  const msg = entrySignMessage(kind, payload, compileChip);
  const sig = ed25519Sign(kp, msg);
  return {
    identity,
    pubkey: bytesToHex(kp.publicKey),
    sig: bytesToHex(sig),
    domain: kind === "chip" && compileChip ? GSEC_SIGN_DOMAIN : GSR_SIGN_DOMAIN,
  };
}

/** Pinned Ed25519 public keys for official namespaces and signing identities. */
export const TRUSTED_NAMESPACE_PUBKEYS: Record<string, string> = {
  "foundry-alpha": "dc139995df40060041c3f1879c81cb8b350ccb598b46dee3264269501e39987b",
  "sairam": "a03a5dbadc1f3c5d6ecfa9dbe931ea952f9a5e5e6f5be4a403b1e56b579dad85",
};

export function pinNamespacePubkey(identityOrNamespace: string, pubkeyHex: string): void {
  TRUSTED_NAMESPACE_PUBKEYS[identityOrNamespace] = pubkeyHex.toLowerCase();
}

export function unpinNamespacePubkey(identityOrNamespace: string): void {
  delete TRUSTED_NAMESPACE_PUBKEYS[identityOrNamespace];
}

/** Verify an entry's signature. Returns ok=false on tamper or unpinned key mismatch (never throws). */
export function verifyEntrySignature(entry: RegistryEntry): { ok: boolean; detail: string } {
  if (!entry.signature) return { ok: false, detail: "unsigned" };
  const sig = entry.signature;
  const pinnedByIdentity = TRUSTED_NAMESPACE_PUBKEYS[sig.identity];
  if (pinnedByIdentity && sig.pubkey.toLowerCase() !== pinnedByIdentity.toLowerCase()) {
    return {
      ok: false,
      detail: `Ed25519 public key for identity '${sig.identity}' does not match pinned key`,
    };
  }
  const pinnedByNs = TRUSTED_NAMESPACE_PUBKEYS[`ns:${entry.namespace}`];
  if (pinnedByNs && sig.pubkey.toLowerCase() !== pinnedByNs.toLowerCase()) {
    return {
      ok: false,
      detail: `Ed25519 public key for namespace '${entry.namespace}' does not match pinned key`,
    };
  }
  const pubkey = hexToBytes(sig.pubkey);
  const sigBytes = hexToBytes(sig.sig);
  if (!pubkey || !sigBytes) return { ok: false, detail: "malformed hex in signature" };

  let msg: Uint8Array;
  if (sig.domain === GSEC_SIGN_DOMAIN && entry.kind === "chip") {
    /* Re-derive the chip from the payload, then verify the exact manifest. */
    const a = entry.payload as GafArtifact;
    const parsed = parseArtifact(JSON.stringify(a));
    if (!parsed.ok || !parsed.artifact) return { ok: false, detail: "payload is not a chip artifact" };
    const cert = certifyArtifact(parsed.artifact);
    if (cert.compileError || !cert.artifactId) {
      return { ok: false, detail: "cannot recompile chip to verify signature" };
    }
    /* certifyArtifact recompiles internally; rebuild the chip definition. */
    const chip = recompileChip(parsed.artifact);
    if (!chip) return { ok: false, detail: "cannot recompile chip to verify signature" };
    msg = gsecSignMessage(chip);
  } else {
    msg = new TextEncoder().encode(`${GSR_SIGN_DOMAIN}\n${payloadDigestOf(entry.kind, entry.payload)}`);
  }
  const ok = ed25519Verify(pubkey, msg, sigBytes);
  return {
    ok,
    detail: ok
      ? `Ed25519 signature verified for identity '${sig.identity}' (${sig.domain})`
      : `Ed25519 signature REJECTED for identity '${sig.identity}'`,
  };
}

/** Recompile a chip artifact's source into a live ChipDefinition. */
function recompileChip(a: GafArtifact): ChipDefinition | null {
  const parsed = parseArtifact(JSON.stringify(a));
  if (!parsed.ok || !parsed.artifact) return null;
  /* Lazy import avoided: compileGsl through the artifact's own source. */
  const r = compileGslFromArtifact(parsed.artifact);
  return r;
}

/* ========================================================================== *
 *  Operations — pure, deterministic, append-only
 * ========================================================================== */

export interface PublishMeta {
  namespace: string;
  desc?: string;
  tags?: string[];
  forkOf?: string | null;
  signature?: EntrySignature | null;
}

export interface PublishResult {
  registry: GsrBundle;
  id: string;
  /** True when this content was already listed (idempotent no-op). */
  existing: boolean;
  admit: AdmitResult;
}

/** PUBLISH: admit by proof, then append. Same content = same id = no-op. */
export function publish(reg: GsrBundle, kind: RegistryKind, payload: unknown, meta: PublishMeta): PublishResult {
  if (reg.entries.length >= REGISTRY_LIMITS.maxEntries) {
    throw grError("GR-E13", `${reg.entries.length} entries (max ${REGISTRY_LIMITS.maxEntries})`);
  }
  checkNamespace(meta.namespace);
  const tags = meta.tags ?? [];
  checkTags(tags);

  const size = JSON.stringify(payload ?? null).length;
  if (size > REGISTRY_LIMITS.maxPayloadBytes) {
    throw grError("GR-E14", `${size} bytes (max ${REGISTRY_LIMITS.maxPayloadBytes})`);
  }

  const admit = admitPayload(kind, payload);
  const name = payloadNameOf(kind, payload);
  checkName(name);

  /* Idempotent by content: the same artifact is already listed. */
  const existing = reg.entries.find((e) => e.id === admit.id);
  if (existing) {
    return { registry: reg, id: existing.id, existing: true, admit };
  }

  /* Reject unsigned downgrades when updating an already-signed (namespace, name) package. */
  const priorSigned = reg.entries.some(
    (e) => e.namespace === meta.namespace && e.name === name && e.signature !== null,
  );
  if (priorSigned && !meta.signature) {
    throw grError("GR-E11", `unsigned downgrade rejected for signed package '${meta.namespace}/${name}'`);
  }

  /* Version ordinal within the (namespace, name) package. */
  const version =
    reg.entries.filter((e) => e.namespace === meta.namespace && e.name === name).length + 1;

  /* Registry fork chain: the parent must exist and share the kind. */
  let forkDepth = 0;
  if (meta.forkOf) {
    const parent = reg.entries.find((e) => e.id === meta.forkOf);
    if (!parent) throw grError("GR-E04", `fork parent '${meta.forkOf}' not found`);
    if (parent.kind !== kind) throw grError("GR-E09", `parent is a ${parent.kind}, fork is a ${kind}`);
    forkDepth = parent.forkDepth + 1;
  }

  const entry: RegistryEntry = {
    id: admit.id,
    kind,
    name,
    namespace: meta.namespace,
    version,
    desc: meta.desc ?? defaultDescOf(kind, payload),
    tags: [...new Set(tags)].sort(),
    forkOf: meta.forkOf ?? null,
    forkDepth,
    stars: [],
    signature: meta.signature ?? null,
    payload,
    seq: reg.entries.length + 1,
  };

  if (entry.signature) {
    const sv = verifyEntrySignature(entry);
    if (!sv.ok) throw grError("GR-E11", sv.detail);
  }

  return {
    registry: {
      gsr: { ...reg.gsr, revision: reg.gsr.revision + 1 },
      entries: [...reg.entries, entry],
    },
    id: entry.id,
    existing: false,
    admit,
  };
}

/** STAR: idempotent per identity; stars stay sorted unique. */
export function star(reg: GsrBundle, id: string, identity: string): GsrBundle {
  checkStarIdentity(identity);
  const idx = reg.entries.findIndex((e) => e.id === id);
  if (idx < 0) throw grError("GR-E04", `'${id}'`);
  const entry = reg.entries[idx];
  if (entry.stars.includes(identity)) return reg;
  if (entry.stars.length >= REGISTRY_LIMITS.maxStars) {
    throw grError("GR-E13", `entry '${id}' already has ${entry.stars.length} stars`);
  }
  const next: RegistryEntry = { ...entry, stars: [...entry.stars, identity].sort() };
  const entries = [...reg.entries];
  entries[idx] = next;
  return { gsr: reg.gsr, entries };
}

export interface SearchResultRow {
  id: string;
  score: number;
  why: string[];
}

/** SEARCH: deterministic ranking — stars first, then name, tags, desc. */
export function search(
  reg: GsrBundle,
  opts: { q?: string; kind?: RegistryKind; tag?: string; namespace?: string } = {},
): { rows: SearchResultRow[]; total: number } {
  const q = (opts.q ?? "").trim();
  if (q.length > 64) throw grError("GR-E12", `${q.length} chars`);
  const tokens = q ? q.toLowerCase().split(/\s+/).filter(Boolean) : [];

  const rows: SearchResultRow[] = [];
  for (const e of reg.entries) {
    if (opts.kind && e.kind !== opts.kind) continue;
    if (opts.tag && !e.tags.includes(opts.tag)) continue;
    if (opts.namespace && e.namespace !== opts.namespace) continue;

    const nameL = e.name.toLowerCase();
    const descL = e.desc.toLowerCase();
    const nsL = e.namespace.toLowerCase();
    const fields = [nameL, descL, nsL, e.kind, ...e.tags.map((t) => t)];

    /* Every token must match somewhere (AND); a token matching nothing excludes. */
    if (tokens.length > 0) {
      const all = tokens.every((t) => fields.some((f) => f.includes(t)));
      if (!all) continue;
    }

    let score = e.stars.length * 100;
    const why: string[] = [];
    if (e.stars.length > 0) why.push(`★ ${e.stars.length}`);
    for (const t of tokens) {
      if (nameL === t) { score += 50; why.push("exact name"); }
      else if (nameL.startsWith(t)) { score += 20; why.push("name prefix"); }
      else if (nameL.includes(t)) { score += 10; why.push("name match"); }
      if (e.tags.some((x) => x === t)) { score += 15; why.push("tag"); }
      if (nsL.includes(t)) { score += 8; why.push("namespace"); }
      if (descL.includes(t)) { score += 2; why.push("description"); }
    }
    if (e.signature) { score += 5; why.push("signed"); }
    rows.push({ id: e.id, score, why });
  }

  rows.sort((a, b) => (b.score - a.score) || cmpId(a.id, b.id));
  return { rows, total: reg.entries.length };
}

export interface InstallResult {
  entry: RegistryEntry;
  admit: AdmitResult;
  signature: { ok: boolean; detail: string };
}

/** INSTALL: re-prove NOW. The registry trusts nothing — not even itself. */
export function install(reg: GsrBundle, id: string): InstallResult {
  const entry = reg.entries.find((e) => e.id === id);
  if (!entry) throw grError("GR-E04", `'${id}'`);
  const admit = admitPayload(entry.kind, entry.payload); /* throws GR-E03 if tampered */
  const signature = entry.signature ? verifyEntrySignature(entry) : { ok: false, detail: "unsigned" };
  if (entry.signature && !signature.ok) throw grError("GR-E11", signature.detail);
  return { entry, admit, signature };
}

export interface VerifyRow {
  id: string;
  ok: boolean;
  detail: string;
}

export interface VerifyResult {
  ok: boolean;
  rows: VerifyRow[];
  stateHash: string;
  entryCount: number;
}

/** VERIFY THE WHOLE REGISTRY: every entry re-proves itself, signatures and all. */
export function verifyRegistry(reg: GsrBundle): VerifyResult {
  const rows: VerifyRow[] = [];
  for (const e of reg.entries) {
    try {
      admitPayload(e.kind, e.payload);
      if (e.signature) {
        const s = verifyEntrySignature(e);
        if (!s.ok) throw grError("GR-E11", s.detail);
        rows.push({ id: e.id, ok: true, detail: s.detail });
      } else {
        rows.push({ id: e.id, ok: true, detail: "admitted by proof" });
      }
    } catch (err) {
      rows.push({ id: e.id, ok: false, detail: (err as Error).message });
    }
  }
  return {
    ok: rows.every((r) => r.ok),
    rows,
    stateHash: registryStateHash(reg),
    entryCount: reg.entries.length,
  };
}

/* ========================================================================== *
 *  FORK — a real re-fabrication with double lineage
 * ========================================================================== */

export interface ForkResult {
  registry: GsrBundle;
  id: string;
  payload: unknown;
  admit: AdmitResult;
}

/**
 * FORK an entry under a new namespace/name. The fork is REAL: chips are
 * re-fabricated from renamed GSL (GAF-1 lineage.parent records the original
 * artifact hash), boards are rebuilt from renamed GNet, kernels/programs
 * re-declare their names, systems get new ids — and the registry records
 * forkOf (the entry id) on top. Double lineage: artifact + registry.
 */
export function fork(
  reg: GsrBundle,
  id: string,
  opts: { namespace: string; newName?: string; signature?: EntrySignature | null },
): ForkResult {
  const entry = reg.entries.find((e) => e.id === id);
  if (!entry) throw grError("GR-E04", `'${id}'`);
  checkNamespace(opts.namespace);

  let payload: unknown;
  let metaDesc = entry.desc;

  switch (entry.kind) {
    case "chip": {
      const a = entry.payload as GafArtifact;
      const newName = opts.newName ?? a.chip.name;
      checkName(newName);
      const src = renameDecl(a.source, "chip", newName);
      /* Re-fabricate with GAF-1 lineage: parent = the original payload hash. */
      const fab = fabricateRenamed(src, a.integrity.payloadHash);
      payload = fab.artifact;
      metaDesc = `Fork of ${a.chip.name} — ${entry.desc}`;
      break;
    }
    case "board": {
      const a = entry.payload as GsbArtifact;
      const newName = opts.newName ?? a.board.name;
      checkName(newName);
      const src = renameDecl(a.source, "board", newName);
      const rebuilt = rebuildBoard(src, a);
      payload = rebuilt;
      metaDesc = `Fork of ${a.board.name} — ${entry.desc}`;
      break;
    }
    case "kernel": {
      const k = entry.payload as KernelPayload;
      const newName = opts.newName ?? k.name;
      checkName(newName);
      const source = renameDecl(k.source, "kernel", newName);
      payload = { format: "GFLOW-1" as const, name: newName, desc: `Fork of ${k.name} — ${k.desc}`, source };
      metaDesc = `Fork of ${k.name} — ${k.desc}`;
      break;
    }
    case "program": {
      const p = entry.payload as ProgramPayload;
      const newName = opts.newName ?? p.name;
      checkName(newName);
      payload = { format: "GASM-1" as const, name: newName, chip: p.chip, source: p.source };
      metaDesc = `Fork of ${p.name} — ${entry.desc}`;
      break;
    }
    case "system": {
      const p = { ...(entry.payload as Record<string, unknown>) };
      const newName = opts.newName ?? String(p.name ?? "system");
      checkName(newName);
      p.id = newName.toLowerCase();
      p.name = newName;
      if (typeof p.desc === "string" && !p.desc.startsWith("Fork of")) {
        p.desc = `Fork of ${String((entry.payload as Record<string, unknown>).name)} — ${p.desc}`;
      }
      payload = p;
      metaDesc = `Fork of ${entry.name} — ${entry.desc}`;
      break;
    }
  }

  const pub = publish(reg, entry.kind, payload, {
    namespace: opts.namespace,
    desc: metaDesc,
    tags: entry.tags,
    forkOf: entry.id,
    signature: opts.signature ?? null,
  });
  return { registry: pub.registry, id: pub.id, payload, admit: pub.admit };
}

/* ========================================================================== *
 *  The state hash — one digest over the whole genome
 * ========================================================================== */

/** Fold one entry's metadata into the digest payload (content excluded —
 *  content is already proven by admission; this hash covers the LISTING). */
function entryDigestOf(e: RegistryEntry): unknown {
  return {
    id: e.id,
    kind: e.kind,
    name: e.name,
    namespace: e.namespace,
    version: e.version,
    desc: e.desc,
    tags: e.tags,
    forkOf: e.forkOf,
    forkDepth: e.forkDepth,
    stars: e.stars,
    seq: e.seq,
    signature: e.signature
      ? sha256Hex(canonicalJson(e.signature))
      : null,
  };
}

/** Codepoint comparison — locale-independent, matches Python/JSON sort.
 *  (localeCompare is ICU collation: case-insensitive, punctuation-folded —
 *  a deterministic hash must NEVER depend on the host's locale.) */
function cmpId(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Same registry → same hash, forever. The GSP-1 stateHash philosophy at
 *  ecosystem scale. */
export function registryStateHash(reg: GsrBundle): string {
  const payload = {
    format: GSR_FORMAT,
    name: reg.gsr.name,
    revision: reg.gsr.revision,
    entries: [...reg.entries].sort((a, b) => cmpId(a.id, b.id)).map(entryDigestOf),
  };
  return sha256Hex(canonicalJson(payload));
}

/* ========================================================================== *
 *  Serialization · parsing · merge (registry-as-repo)
 * ========================================================================== */

export function serializeRegistry(reg: GsrBundle): string {
  return JSON.stringify(reg, null, 2) + "\n";
}

export interface ParsedRegistry {
  ok: boolean;
  registry?: GsrBundle;
  error?: string;
}

/** Parse a GSR-1 bundle. Structural only — proofs run separately. */
export function parseRegistry(text: string): ParsedRegistry {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Not valid JSON — a .gsr registry must be a GSR-1 bundle." };
  }
  if (typeof raw !== "object" || raw === null) return { ok: false, error: "Registry must be a JSON object." };
  const r = raw as Partial<GsrBundle> & Record<string, unknown>;
  if (!r.gsr || typeof r.gsr !== "object" || r.gsr.format !== GSR_FORMAT) {
    return { ok: false, error: `Missing gsr.format "${GSR_FORMAT}" — this is not a GSIC registry.` };
  }
  if (!Array.isArray(r.entries)) return { ok: false, error: "Missing entries array." };
  if (r.entries.length > REGISTRY_LIMITS.maxEntries) {
    return { ok: false, error: `Too many entries (${r.entries.length} > ${REGISTRY_LIMITS.maxEntries}).` };
  }
  for (const e of r.entries) {
    const en = e as Partial<RegistryEntry>;
    if (!en.id || !en.kind || !en.name || !en.namespace) {
      return { ok: false, error: `Entry ${String(en.seq ?? "?")} is missing id/kind/name/namespace.` };
    }
    if (!REGISTRY_KINDS.includes(en.kind as RegistryKind)) {
      return { ok: false, error: `Entry '${en.id}' has unknown kind '${en.kind}'.` };
    }
  }
  return {
    ok: true,
    registry: {
      gsr: {
        format: GSR_FORMAT,
        tool: String(r.gsr.tool ?? REGISTRY_TOOL),
        name: String(r.gsr.name ?? "registry"),
        license: String(r.gsr.license ?? "Apache-2.0"),
        revision: Number(r.gsr.revision ?? r.entries.length),
      },
      entries: r.entries as RegistryEntry[],
    },
  };
}

/**
 * MERGE two registries (the PR flow): replay the incoming entries through
 * publish (idempotent by content id) and re-apply stars. Deterministic —
 * same inputs, same merged stateHash, forever. Version ordinals renumber
 * by merge order; content ids never change.
 */
export function mergeRegistries(base: GsrBundle, incoming: GsrBundle): { registry: GsrBundle; added: number; merged: number } {
  let reg = base;
  let added = 0;
  let merged = 0;
  const ordered = [...incoming.entries].sort((a, b) => a.seq - b.seq);
  for (const e of ordered) {
    const before = reg.entries.length;
    const pub = publish(reg, e.kind, e.payload, {
      namespace: e.namespace,
      desc: e.desc,
      tags: e.tags,
      forkOf: e.forkOf,
      signature: e.signature,
    });
    reg = pub.registry;
    if (pub.existing) merged++; else if (reg.entries.length > before) added++;
    /* Conflict check: same content id but different listing metadata. */
    const live = reg.entries.find((x) => x.id === e.id)!;
    if (live !== e && (live.desc !== e.desc || JSON.stringify(live.tags) !== JSON.stringify(e.tags))) {
      /* Deterministic merge: keep the lexicographically smaller desc. */
      if (e.desc < live.desc) {
        const idx = reg.entries.findIndex((x) => x.id === e.id);
        const entries = [...reg.entries];
        entries[idx] = { ...live, desc: e.desc, tags: e.tags };
        reg = { gsr: reg.gsr, entries };
      }
    }
    for (const s of e.stars) reg = star(reg, e.id, s);
  }
  return { registry: reg, added, merged };
}

/* ========================================================================== *
 *  Kind-specific helpers (kept local; the public API stays small)
 * ========================================================================== */

function payloadNameOf(kind: RegistryKind, payload: unknown): string {
  switch (kind) {
    case "chip": return (payload as GafArtifact).chip.name;
    case "board": return (payload as GsbArtifact).board.name;
    case "system": return String((payload as Record<string, unknown>).id ?? "");
    case "kernel": return (payload as KernelPayload).name;
    case "program": return (payload as ProgramPayload).name;
  }
}

function defaultDescOf(kind: RegistryKind, payload: unknown): string {
  switch (kind) {
    case "chip": return (payload as GafArtifact).chip.desc;
    case "board": return (payload as GsbArtifact).board.desc ?? "A GSIC board.";
    case "system": return String((payload as Record<string, unknown>).desc ?? "A GSIC system profile.");
    case "kernel": return (payload as KernelPayload).desc;
    case "program": return `A GASM program (${(payload as ProgramPayload).chip ?? "any chip"}).`;
  }
}

/** Rename the first `chip|board|kernel NAME` declaration line in source. */
export function renameDecl(source: string, kw: "chip" | "board" | "kernel", newName: string): string {
  const re = new RegExp(`^(\\s*${kw}\\s+)[A-Za-z0-9_-]+`, "m");
  if (!re.test(source)) {
    throw grError("GR-E10", `no '${kw} NAME' declaration line found`);
  }
  return source.replace(re, `$1${newName}`);
}

/* ========================================================================== *
 *  Internal helpers that reach into the toolchain (no cycles: registry is
 *  a leaf over fabric/cluster/gsl — nothing imports registry from below)
 * ========================================================================== */

function fabricateRenamed(source: string, parentHash: string) {
  const r = fabricate(source, { parent: parentHash });
  if (!r.ok || !r.artifact) {
    const why =
      r.errors[0] ? `line ${r.errors[0].line}: ${r.errors[0].message}` :
      r.vectorResults.some((v) => !v.pass) ? "a vector stopped passing after rename" :
      "unknown fabrication failure";
    throw grError("GR-E03", `fork re-fabrication failed — ${why}`);
  }
  return r;
}

function compileGslFromArtifact(a: GafArtifact): ChipDefinition | null {
  const r = compileGsl(a.source);
  return r.ok && r.chip ? r.chip : null;
}

function rebuildBoard(source: string, original: GsbArtifact): GsbArtifact {
  const cert = certifyBoardArtifact(original);
  const resolver = cert.resolver ?? builtinChipResolver;
  const compile = compileGnet(source, resolver);
  if (!compile.ok || !compile.board) {
    const e = compile.errors[0];
    throw grError("GR-E03", `fork board recompile failed${e ? ` — line ${e.line}: ${e.message}` : ""}`);
  }
  return buildBoardArtifact(compile.board, {
    source,
    chips: original.chips,
    parent: original.integrity.artifactId,
  });
}

export * from "./federated-registry";

