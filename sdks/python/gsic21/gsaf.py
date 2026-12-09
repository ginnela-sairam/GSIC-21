"""
GAF-1 (.gsa) artifact verification — pure Python, zero dependencies.

Re-implements the canonical JSON serializer of src/lib/gsic/gsaf.ts byte for
byte (sorted object keys, array order preserved, compact separators), computes
SHA-256 over the payload (every top-level key except `integrity` and `lineage`),
verifies both `integrity.payloadHash` and `integrity.artifactId`
(`<NAME>@<first-8-hex>`), and executes the embedded self-certification
`vectors` against the deterministic XINS behavioral engine.
"""

import hashlib
import json
import math
from typing import Any, Dict, List, Optional, Tuple

from .isa import s32, u32
from .machine import crc8_update


def canonical_json(v: Any) -> str:
    """Deterministic JSON — sorted keys, no whitespace, UTF-8 safe."""
    if v is None or isinstance(v, (bool, int, str)):
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, float):
        if v == int(v):
            return str(int(v))
        return json.dumps(v, ensure_ascii=False)
    if isinstance(v, list):
        return "[" + ",".join(canonical_json(x) for x in v) + "]"
    if isinstance(v, dict):
        keys = sorted(v.keys())
        parts = [f"{json.dumps(k, ensure_ascii=False)}:{canonical_json(v[k])}"
                 for k in keys if v[k] is not None or k in v]
        return "{" + ",".join(parts) + "}"
    raise TypeError(f"cannot canonicalize {type(v)}")


def payload_hash_of(artifact: Dict[str, Any]) -> str:
    """SHA-256 hex of the canonical payload (everything except integrity & lineage)."""
    payload = {
        "format": artifact.get("gsa", {}).get("format", "GAF-1"),
        "chip": artifact["chip"],
        "source": artifact["source"],
        "vectors": artifact["vectors"],
        "resources": artifact["resources"],
        "lint": artifact["lint"],
    }
    canon = canonical_json(payload).encode("utf-8")
    return hashlib.sha256(canon).hexdigest()


def artifact_id_of(chip_name: str, payload_hash: str) -> str:
    return f"{chip_name}@{payload_hash[:8]}"


def _eval_vector_step(
    chip_name: str,
    ext_name: str,
    rs_val: int,
    rt_val: int,
    state: Dict[str, Any],
) -> Tuple[bool, int]:
    """Execute one XINS self-certification vector against the chip's behavioral state.

    Returns (faulted, rd_signed_or_unsigned).
    """
    rs_u = u32(rs_val)
    rt_u = u32(rt_val)
    rs_s = s32(rs_val)
    rt_s = s32(rt_val)
    up = ext_name.upper()

    if up == "CRC8":
        return False, crc8_update(rs_u & 0xFF, rt_u & 0xFF)

    if up == "SENS":
        seed = u32(state.get("sens_seed", 0x2EC911A7))
        seed = u32(seed * 1664525 + 1013904223)
        state["sens_seed"] = seed
        raw = seed >> 16
        span = 1024 if rt_u == 0 else rt_u
        return False, u32(raw % span)

    if up == "PACK":
        return False, u32(((rs_u & 0xFFFF) << 16) | (rt_u & 0xFFFF))

    if up == "MULH":
        a0 = rs_u & 0xFFFF
        a1 = (rs_u >> 16) & 0xFFFF
        b0 = rt_u & 0xFFFF
        b1 = (rt_u >> 16) & 0xFFFF
        p00 = u32(a0 * b0)
        p01 = u32(a0 * b1)
        p10 = u32(a1 * b0)
        p11 = u32(a1 * b1)
        mid = u32((p00 >> 16) + (p01 & 0xFFFF) + (p10 & 0xFFFF))
        rd = u32(p11 + (mid >> 16) + (p01 >> 16) + (p10 >> 16))
        state["ops"] = u32(state.get("ops", 0) + 1)
        return False, rd

    if up == "SQRT":
        if rs_s < 0:
            return True, 0
        if rs_s == 0:
            state["ops"] = u32(state.get("ops", 0) + 1)
            return False, 0
        g = int(math.isqrt(rs_s))
        state["ops"] = u32(state.get("ops", 0) + 1)
        return False, u32(g)

    if up == "POPC":
        v = rs_u
        n = 0
        while v != 0:
            n += v & 1
            v >>= 1
        state["ops"] = u32(state.get("ops", 0) + 1)
        return False, u32(n)

    if up == "CLZ":
        if rs_u == 0:
            n = 32
        else:
            n = 32 - rs_u.bit_length()
        state["ops"] = u32(state.get("ops", 0) + 1)
        return False, u32(n)

    if up == "BSWAP":
        rd = (
            ((rs_u & 0xFF) << 24)
            | ((rs_u & 0xFF00) << 8)
            | ((rs_u >> 8) & 0xFF00)
            | ((rs_u >> 24) & 0xFF)
        )
        state["ops"] = u32(state.get("ops", 0) + 1)
        return False, u32(rd)

    if up == "SYNC":
        now = u32(state.get("cycle", 0))
        cloud_time = u32(state.get("cloud_time", 0))
        edge_phase = u32(now - cloud_time)
        state["edge_phase"] = edge_phase
        state["cloud_time"] = now
        return False, edge_phase

    if up == "PKTIN":
        pkt_seed = u32(state.get("pkt_seed", 0x6D2B79F5))
        pkt_seed = u32(pkt_seed * 1664525 + 1013904223)
        state["pkt_seed"] = pkt_seed
        live = u32(state.get("pins_in", 0) & 0x0F)
        noise = (pkt_seed >> 24) & 0x0F
        mark = 0xA0 | (rs_u & 0x0F)
        rd = u32((mark << 8) | (live << 4) | noise)
        state["crc_ok"] = 1
        state["packets"] = u32(state.get("packets", 0) + 1)
        return False, rd

    if up == "ACTOUT":
        now = u32(state.get("cycle", 0))
        state["deadline"] = u32(now + rs_u)
        pins_out = u32(state.get("pins_out", 0))
        for i in range(6):
            bit = (rt_u >> i) & 1
            if bit:
                pins_out |= (1 << i)
            else:
                pins_out &= ~(1 << i) & 0xFFFFFFFF
        state["pins_out"] = pins_out
        state["packets"] = u32(state.get("packets", 0) + 1)
        return False, 0

    if up == "TELEM":
        pins_out = u32(state.get("pins_out", 0)) & 0xFF
        cyc = u32(state.get("cycle", 0)) & 0xFFFF
        rd = u32((pins_out << 16) | cyc)
        return False, rd

    # Fallback for custom arithmetic expressions if expect is explicitly provided
    return False, u32(0)


def verify_artifact_vectors(art: Dict[str, Any]) -> Tuple[bool, str]:
    """Execute all embedded self-certification vectors in a GAF-1 artifact."""
    vectors: List[Dict[str, Any]] = art.get("vectors") or []
    chip = art.get("chip") or {}
    chip_name = chip.get("name", "UNKNOWN")
    regs_decl = chip.get("regs") or []
    xins_decl = chip.get("xins") or []
    valid_slots = {x.get("name"): x.get("slot") for x in xins_decl}

    for idx, vec in enumerate(vectors):
        state: Dict[str, Any] = {"cycle": 0, "pins_in": 0, "pins_out": 0}
        for r in regs_decl:
            rname = r.get("name")
            if rname:
                state[rname] = u32(int(r.get("init", 0)))

        ext_name = vec.get("ext", "")
        slot = vec.get("slot")
        if ext_name not in valid_slots:
            return False, f"vector #{idx} references unknown extension '{ext_name}'"
        if slot != valid_slots[ext_name]:
            return False, f"vector #{idx} ({ext_name}): slot mismatch ({slot} != {valid_slots[ext_name]})"

        rs = int(vec.get("rs", 0))
        rt = int(vec.get("rt", 0))
        expect_fault = bool(vec.get("expectFault", False))
        expect_val = vec.get("expect")

        faulted, got = _eval_vector_step(chip_name, ext_name, rs, rt, state)
        if expect_fault:
            if not faulted:
                return False, f"vector #{idx} ({ext_name}): expected FAULT, got {got}"
        else:
            if faulted:
                return False, f"vector #{idx} ({ext_name}): unexpected FAULT"
            if expect_val is not None:
                want_u = u32(int(expect_val))
                if u32(got) != want_u:
                    return False, f"vector #{idx} ({ext_name}): expected {want_u}, got {u32(got)}"

    return True, f"{len(vectors)} self-certification vectors verified"


def verify_artifact(art: Dict[str, Any], run_vectors: bool = True) -> Tuple[bool, str]:
    """Verify a parsed GAF-1 artifact dict (hash, artifactId, and embedded vectors).

    Returns (ok, message).
    """
    try:
        if art.get("gsa", {}).get("format") != "GAF-1":
            return False, f"not a GAF-1 artifact (format={art.get('gsa', {}).get('format')!r})"
        integ = art.get("integrity") or {}
        if integ.get("algorithm") != "gsic-sha256-v1":
            return False, f"unsupported integrity algorithm {integ.get('algorithm')!r}"
        want_hash = integ.get("payloadHash", "")
        got_hash = payload_hash_of(art)
        if got_hash != want_hash:
            return False, f"payloadHash mismatch: artifact says {want_hash[:16]}…, computed {got_hash[:16]}…"
        chip_name = art.get("chip", {}).get("name", "")
        want_id = integ.get("artifactId", "")
        got_id = artifact_id_of(chip_name, got_hash)
        if got_id != want_id:
            return False, f"artifactId mismatch: artifact says {want_id!r}, computed {got_id!r}"
        if run_vectors:
            v_ok, v_msg = verify_artifact_vectors(art)
            if not v_ok:
                return False, f"vector verification failed: {v_msg}"
            return True, f"{got_id} OK ({got_hash[:16]}… · {v_msg})"
        return True, f"{got_id} OK ({got_hash[:16]}…)"
    except KeyError as e:
        return False, f"malformed artifact: missing field {e}"


def verify_artifact_text(text: str, run_vectors: bool = True) -> Tuple[bool, Optional[str], Dict[str, Any]]:
    try:
        art = json.loads(text)
    except json.JSONDecodeError as e:
        return False, f"not valid JSON: {e}", {}
    if not isinstance(art, dict):
        return False, "root must be a JSON object", {}
    ok, msg = verify_artifact(art, run_vectors=run_vectors)
    if not ok:
        return False, msg, {}
    integ = art.get("integrity") or {}
    return True, None, {
        "status": "OK",
        "artifact_id": integ.get("artifactId", ""),
        "artifactId": integ.get("artifactId", ""),
        "payload_hash": integ.get("payloadHash", ""),
        "payloadHash": integ.get("payloadHash", ""),
        "chip": art.get("chip", {}).get("name", ""),
        "vectors": len(art.get("vectors") or []),
        "message": msg,
    }


