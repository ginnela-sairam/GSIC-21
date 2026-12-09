"""
The gsic21 command line — same silicon law, straight from a shell or CI.

    python3 -m gsic21 asm   program.gasm [--json]
    python3 -m gsic21 run   program.gasm [--json] [--feed TEXT] [--pin N:on]
    python3 -m gsic21 verify chip.gsa
    python3 -m gsic21 version

The --json output shape is FROZEN (the cross-language twin contract):
    { "tool", "ok", "image": ["%08x"...], "entry", "state", "exit",
      "cycles", "ereg", "retired", "tx", "regs", "pinsOut" }

Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
License : Apache-2.0
"""

import argparse
import json
import sys
from typing import List, Optional

from . import __version__, SDK_TOOL
from .assembler import assemble
from .machine import Machine
from .gsaf import verify_artifact_text


def _run_json(asm_source: str, feed: Optional[str], pins: List[str]) -> dict:
    m = Machine()
    asm = assemble(asm_source, m.ext_names)
    if not asm.ok:
        return {
            "tool": SDK_TOOL,
            "ok": False,
            "errors": [f"line {e.line}: {e.message}" for e in asm.errors],
        }
    m.load(asm.image, asm.entry_addr)
    if feed:
        m.feed_rx(feed)
    for spec in pins:
        try:
            idx, _, val = spec.partition(":")
            m.set_pin(int(idx), (val or "on").lower() in ("on", "1", "true"))
        except ValueError:
            return {"tool": SDK_TOOL, "ok": False, "errors": [f"bad --pin '{spec}' (want N:on|off)"]}
    summary = m.run()
    snap = m.snapshot()
    return {
        "tool": SDK_TOOL,
        "ok": True,
        "image": [f"{w & 0xFFFFFFFF:08x}" for w in asm.image],
        "entry": asm.entry_addr,
        "state": summary["state"],
        "exit": summary["exit"],
        "cycles": snap["cycle"],
        "ereg": snap["ereg"],
        "retired": snap["instr_retired"],
        "tx": "".join(chr(b) for b in m.drain_tx()),
        "regs": snap["regs"],
        "pinsOut": snap["pins_out"],
        "fault": snap["fault"],
    }


def main(argv=None) -> int:
    ap = argparse.ArgumentParser(prog="gsic21", description="GSIC-21 Python SDK — same chip, same determinism.")
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_asm = sub.add_parser("asm", help="assemble GASM to a word image")
    p_asm.add_argument("file", help="GASM source file")
    p_asm.add_argument("--json", action="store_true", help="machine-readable output")

    p_run = sub.add_parser("run", help="assemble + run on the golden machine")
    p_run.add_argument("file", help="GASM source file")
    p_run.add_argument("--json", action="store_true", help="machine-readable output (FROZEN shape)")
    p_run.add_argument("--feed", default=None, help="feed TEXT into RX before the run")
    p_run.add_argument("--pin", action="append", default=[], metavar="N:on|off", help="set an input pin")

    p_ver = sub.add_parser("verify", help="verify a GAF-1 chip artifact (.gsa)")
    p_ver.add_argument("file", help=".gsa artifact file")

    sub.add_parser("version", help="print the SDK version")

    args = ap.parse_args(argv)

    if args.cmd == "version":
        print(f"gsic21-python {__version__} · AISC-1 v1.0 PRAGATI · Apache-2.0")
        return 0

    if args.cmd == "asm":
        src = open(args.file, encoding="utf-8").read()
        m = Machine()
        asm = assemble(src, m.ext_names)
        if not asm.ok:
            for e in asm.errors:
                print(f"error: line {e.line}: {e.message}", file=sys.stderr)
            return 1
        if args.json:
            print(json.dumps({"tool": SDK_TOOL, "ok": True,
                              "image": [f"{w & 0xFFFFFFFF:08x}" for w in asm.image],
                              "entry": asm.entry_addr}))
        else:
            for i, w in enumerate(asm.image):
                print(f"{asm.entry_addr + i:04x}: {w & 0xFFFFFFFF:08x}")
        return 0

    if args.cmd == "run":
        src = open(args.file, encoding="utf-8").read()
        out = _run_json(src, args.feed, args.pin)
        if not out["ok"]:
            for e in out.get("errors", []):
                print(f"error: {e}", file=sys.stderr)
            return 1
        if args.json:
            print(json.dumps(out))
        else:
            print(f"state  : {out['state']}" + (f" (exit {out['exit']})" if out["exit"] is not None else ""))
            print(f"cycles : {out['cycles']}   energy: {out['ereg']} nJ   retired: {out['retired']}")
            print(f"uart   : {out['tx']!r}")
            print(f"regs   : {out['regs']}")
        return 0

    if args.cmd == "verify":
        text = open(args.file, encoding="utf-8").read()
        ok, err, report = verify_artifact_text(text)
        if not ok:
            print(f"VERIFY FAIL: {err}", file=sys.stderr)
            return 1
        print(json.dumps({"tool": SDK_TOOL, "ok": True, **report}, indent=2))
        return 0

    return 2


if __name__ == "__main__":
    sys.exit(main())
