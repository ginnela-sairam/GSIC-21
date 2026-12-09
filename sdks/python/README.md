# `gsic21` — Official GSIC-21 Python SDK

Pure-stdlib Python 3.9+ SDK for the **GSIC-21** Cloud-Chip & Real Silicon platform:
- **Assembler & Disassembler**: Full 60-instruction AISC-1 ISA + `XINS` custom silicon extensions.
- **Deterministic Golden Simulator (`Machine`)**: Bit-identical to the TypeScript, Rust, C99, and SystemVerilog RTL engines.
- **GAF-1 Artifact & Vector Verifier (`verify_artifact`, `verify_artifact_vectors`)**: Verifies canonical SHA-256 payload hashes AND executes embedded self-certification vectors.
- **Cloud-Chip Client (`GspClient`)**: Drives remote GSIC-21 cloud chips over HTTP/JSON (`GSP-1` / `GSP-2`).

## Install

```bash
pip install gsic21
# or from source:
pip install -e ./sdks/python
```

## 60-Second Quickstart

```python
import gsic21

asm = gsic21.assemble("LDI R1, 1975\nLDI R2, 2021\nADD R3, R1, R2\nHALT 0")
m = gsic21.Machine()
m.load(asm.image, asm.entry_addr)
m.run()
assert m.regs[3] == 3996
print(f"R3={m.regs[3]} cycles={m.cycle} energy={m.ereg}nJ")
```

## CLI

```bash
python3 -m gsic21 version
python3 -m gsic21 asm program.gasm
python3 -m gsic21 run program.gasm --json
python3 -m gsic21 verify chips/PRAGATI-GSL_b2fcc9c5.gsa
```

## License

Apache-2.0
