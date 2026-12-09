"""
gsic21 — the official GSIC-21 Python SDK (Iteration 19 · INDUSTRY)
===================================================================

Same chip, same determinism, Python or datacenter.

Pure standard library — zero dependencies, Python 3.9+.

    from gsic21 import assemble, Machine

    asm = assemble("LDI R1, 41\\nADDI R1, R1, 1\\nTXP R1\\nHALT 0")
    m = Machine()
    m.load(asm.image)
    m.run()
    print(m.drain_tx())          # [42]

Determinism contract (the CROSS-LANGUAGE TWIN PROOF): the TypeScript
golden Machine (src/lib/gsic/simulator.ts), this Python Machine and the C
Machine in sdks/c produce IDENTICAL images, cycles, EREG, TX bytes, exit
codes and register files for the same program — bit for bit, forever.

Scope, honestly: the SDK Machine implements the frozen AISC-1 base ISA
plus the PRAGATI-G1 built-in extension pack (CRC8 / SENS / PACK).
Chips with GSL-defined extensions run server-side over GSP-1
(gsic21.gsp.GspClient) or in the Foundry — the SDK drives them there.

Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
License : Apache-2.0 (Open source, free for all humanity)
"""

__version__ = "1.10.0"
SDK_TOOL = "gsic21-python/1.10.0"

from .isa import (MACHINE, INSTRUCTIONS, BY_MNEMONIC, BY_OPCODE, ISA_VERSION,
                  InstructionDef)
from .assembler import assemble, disassemble_word, AsmResult
from .machine import Machine, pragati_g1_extensions, crc8_update
from .gsaf import (
    verify_artifact_text,
    verify_artifact,
    verify_artifact_vectors,
    artifact_id_of,
    payload_hash_of,
    canonical_json,
)
from .gsp import GspClient, GspError

__all__ = [
    "MACHINE", "INSTRUCTIONS", "BY_MNEMONIC", "BY_OPCODE", "ISA_VERSION",
    "InstructionDef",
    "assemble", "disassemble_word", "AsmResult",
    "Machine", "pragati_g1_extensions", "crc8_update",
    "verify_artifact_text", "verify_artifact", "verify_artifact_vectors",
    "artifact_id_of", "payload_hash_of", "canonical_json",
    "GspClient", "GspError",
    "__version__", "SDK_TOOL",
]
