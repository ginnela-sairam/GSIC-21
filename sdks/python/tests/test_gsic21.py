import copy
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path

import gsic21
from gsic21.gsp import GspClient, GspError


class _MockGspHandler(BaseHTTPRequestHandler):
    def log_message(self, format, *args):
        pass

    def _send_json(self, obj, status=200):
        body = json.dumps(obj).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/api/gsp/v1":
            self._send_json({"ok": True, "protocol": "GSP-1", "version": "1.10.0"})
        elif self.path == "/api/gsp/v1/sessions/sess-test-1":
            self._send_json({
                "ok": True,
                "sessionId": "sess-test-1",
                "state": "halted",
                "cycle": 42,
                "ereg": 12.5,
            })
        elif self.path == "/api/gsp/v1/sessions/missing":
            self._send_json(
                {"ok": False, "error": {"code": "GSP-E04", "message": "session not found"}},
                status=404,
            )
        else:
            self._send_json(
                {"ok": False, "error": {"code": "GSP-E00", "message": "not found"}},
                status=404,
            )

    def do_POST(self):
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8") if length > 0 else "{}"
        body = json.loads(raw)
        if self.path == "/api/gsp/v1/sessions":
            self._send_json({"ok": True, "sessionId": "sess-test-1"})
        elif self.path.startswith("/api/gsp/v1/sessions/sess-test-1/"):
            op = self.path.rsplit("/", 1)[-1]
            self._send_json({
                "ok": True,
                "op": op,
                "sessionId": "sess-test-1",
                "state": "halted" if op == "run" else "running",
                "cycle": 42,
                "ereg": 12.5,
                "body": body,
            })
        else:
            self._send_json(
                {"ok": False, "error": {"code": "GSP-E99", "message": "simulated error"}},
                status=400,
            )


class TestGsic21PythonSdk(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), _MockGspHandler)
        cls.port = cls.server.server_address[1]
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()

    def test_gsp_client_lifecycle(self):
        client = GspClient(f"http://127.0.0.1:{self.port}")
        health = client.health()
        self.assertTrue(health["ok"])
        self.assertEqual(health["protocol"], "GSP-1")

        sess = client.create_session(artifact_id="PRAGATI-GSL@b2fcc9c5")
        sid = sess["sessionId"]
        self.assertEqual(sid, "sess-test-1")

        asm = gsic21.assemble("LDI R1, 7\nHALT 0")
        res_load = client.load(sid, asm.image, asm.entry_addr)
        self.assertTrue(res_load["ok"])

        res_pins = client.set_pins(sid, {0: True, 1: False})
        self.assertTrue(res_pins["ok"])

        res_rx = client.send_rx(sid, "HELLO")
        self.assertTrue(res_rx["ok"])

        res_clk = client.clock(sid, 1)
        self.assertTrue(res_clk["ok"])

        res_run = client.run(sid, 1000)
        self.assertEqual(res_run["state"], "halted")

        res_snap = client.snapshot(sid)
        self.assertEqual(res_snap["cycle"], 42)

        res_rst = client.reset(sid)
        self.assertTrue(res_rst["ok"])

    def test_gsp_client_errors(self):
        client = GspClient(f"http://127.0.0.1:{self.port}")
        with self.assertRaises(GspError) as ctx:
            client.get_session("missing")
        self.assertEqual(ctx.exception.code, "GSP-E04")

    def test_gaf1_vector_verification(self):
        chips_dir = Path(__file__).resolve().parents[3] / "chips"
        for name in ("PRAGATI-GSL_b2fcc9c5.gsa", "ARYABHATA-G1_f1cda8e8.gsa", "GAGAN-C1_33e8d994.gsa"):
            art = json.loads((chips_dir / name).read_text(encoding="utf-8"))
            ok, msg = gsic21.verify_artifact(art)
            self.assertTrue(ok, f"{name} failed: {msg}")
            self.assertIn("vectors verified", msg)

            # Corrupt a vector expectation and recalculate hash so ONLY vector verification fails
            bad = copy.deepcopy(art)
            bad["vectors"][0]["expect"] = 999999999
            bad["vectors"][0]["expectFault"] = False
            new_hash = gsic21.payload_hash_of(bad)
            bad["integrity"]["payloadHash"] = new_hash
            bad["integrity"]["artifactId"] = gsic21.artifact_id_of(bad["chip"]["name"], new_hash)
            ok_bad, msg_bad = gsic21.verify_artifact(bad)
            self.assertFalse(ok_bad)
            self.assertIn("vector verification failed", msg_bad)


if __name__ == "__main__":
    unittest.main()
