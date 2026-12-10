# The systems/ Gallery — Any Chip Is a File

**GSIC-21 · Universal Chip Compatibility · format GSIC-SYSTEM-1**

Authors: **Ginnela Someswara Sai Ram Prasad (Sairam Ginnela)** & **gsic.tsc**
License: Apache-2.0.

Like `chips/` (the Iteration-3 gallery of certified chip artifacts), `systems/`
is a living gallery — but of **system classes**: whole SoCs described as open JSON.

| file | class | cores | fabric |
|---|---|---|---|
| `m3-class.json` | M3-class hybrid SoC (clean-room) | 4P + 4E | TEJAS 8×6 |
| `m5-class.json` | M5-class hybrid SoC (projected, clean-room) | 4P + 6E | TEJAS 8×8 |
| `gsic-one.json` | GSIC-native reference | 1P | TEJAS 8×4 |
| `mcu-class.json` | embedded MCU | 1E | — |

## Use one

- Foundry → **SYSTEM** tab → pick a card, or *Import your own chip class* and paste
  any file from this gallery (edit it — that's the point).
- Programmatically: `parseProfileJson(text)` → `new CompositeMachine(profile, kernels)`.

## Add yours

A system is a JSON file. Validate it, commit it, share it:

```bash
bun scripts/gen-systems.ts   # regenerates the built-ins from code
bun scripts/test-tejas.ts    # 107 checks incl. profile validation
```

Rules of the gallery: clean-room descriptions only — public microarchitecture
concepts, no proprietary RTL/microcode/ISA encodings — and every profile runs
deterministically or it does not ship.

A chip is a file. A system is a file. A repo is a fab. 🔥
