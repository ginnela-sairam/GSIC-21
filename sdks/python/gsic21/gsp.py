"""
GSP-1 client — drive remote GSIC chips over the GSIC Socket Protocol.

Pure urllib (no requests dependency). Mirrors the browser/Node GspClient
(src/lib/gsic/gsp-client.ts): create a session from a GAF-1 artifact,
load a program, run it, feed the world (pins, UART), read state hashes.

    from gsic21.gsp import GspClient

    c = GspClient("http://localhost:3000")
    art = open("chips/PRAGATI-GSL_b2fcc9c5.gsa").read()
    s = c.create_session(artifact_json=art)
    c.load(s["sessionId"], image)
    c.run(session_id, max_instr=100000)
    print(c.snapshot(session_id))

Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
License : Apache-2.0
"""

import json
import urllib.error
import urllib.request
from typing import Any, Dict, List, Optional

GSP_PROTOCOL = "GSP-1"


class GspError(Exception):
    """One of the 14 GSP-1 error codes, raised from a REST error body."""

    def __init__(self, code: str, message: str, status: int = 0):
        super().__init__(f"[{code}] {message}")
        self.code = code
        self.message = message
        self.status = status


class GspClient:
    """Minimal, dependency-free GSP-1 REST client."""

    def __init__(self, base_url: str = "http://localhost:3000", timeout: float = 30.0):
        self.base = base_url.rstrip("/")
        self.timeout = timeout

    # ------------------------------ core ------------------------------

    def _request(self, method: str, path: str, body: Optional[Dict[str, Any]] = None) -> Any:
        url = f"{self.base}{path}"
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(url, data=data, method=method)
        req.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                text = resp.read().decode("utf-8")
                return json.loads(text) if text else None
        except urllib.error.HTTPError as e:
            detail = e.read().decode("utf-8", "replace")
            try:
                j = json.loads(detail)
                raise GspError(j.get("error", {}).get("code", "GSP-E00"),
                               j.get("error", {}).get("message", detail), e.code) from None
            except json.JSONDecodeError:
                raise GspError("GSP-E00", f"HTTP {e.code}: {detail[:200]}", e.code) from None
        except urllib.error.URLError as e:
            raise GspError("GSP-E00", f"cannot reach {url}: {e.reason}") from None

    # ---------------------------- endpoints ---------------------------

    def health(self) -> Dict[str, Any]:
        return self._request("GET", "/api/gsp/v1")

    def list_registry(self) -> Dict[str, Any]:
        """The read-only seed genome served over GSP-1."""
        return self._request("GET", "/api/gsp/v1/registry")

    def create_session(self, artifact_json: Optional[str] = None,
                       artifact_id: Optional[str] = None,
                       world_hash: Optional[str] = None) -> Dict[str, Any]:
        body: Dict[str, Any] = {}
        if artifact_json:
            body["artifact"] = json.loads(artifact_json) if isinstance(artifact_json, str) else artifact_json
        if artifact_id:
            body["artifactId"] = artifact_id
        if world_hash:
            body["worldHash"] = world_hash
        return self._request("POST", "/api/gsp/v1/sessions", body)

    def get_session(self, session_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/api/gsp/v1/sessions/{session_id}")

    def load(self, session_id: str, image: List[int], entry_addr: int = 0) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/load",
                             {"image": image, "entryAddr": entry_addr})

    def run(self, session_id: str, max_instr: int = 1_000_000) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/run",
                             {"maxInstr": max_instr})

    def reset(self, session_id: str) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/reset", {})

    def clock(self, session_id: str, steps: int = 1) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/clock", {"steps": steps})

    def snapshot(self, session_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/api/gsp/v1/sessions/{session_id}")

    def tx(self, session_id: str) -> List[int]:
        r = self._request("GET", f"/api/gsp/v1/sessions/{session_id}/tx")
        return r.get("bytes", r) if isinstance(r, dict) else r

    def send_rx(self, session_id: str, data) -> Dict[str, Any]:
        if isinstance(data, str):
            data = [ord(c) & 0xFF for c in data]
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/rx", {"bytes": data})

    def set_pins(self, session_id: str, pins: Dict[int, bool]) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/pins", {"pins": pins})

    def journal(self, session_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/api/gsp/v1/sessions/{session_id}/journal")

    def replay(self, session_id: str) -> Dict[str, Any]:
        return self._request("POST", f"/api/gsp/v1/sessions/{session_id}/replay", {})

    def export_session(self, session_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/api/gsp/v1/sessions/{session_id}/export")

    def delete_session(self, session_id: str) -> Dict[str, Any]:
        return self._request("DELETE", f"/api/gsp/v1/sessions/{session_id}")
