# GBP-1 — The GSIC Bridge Protocol

**Specification v1.0** · Iteration 6 "BRIDGE"

*Real sensors feed cloud silicon; cloud silicon answers to real actuators.*

- **Project**: GSIC-21 — Global System of Integrated Circuits, 21st Century
- **Authors**: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
- **License**: Apache-2.0
- **Status**: Implemented (reference gateway `src/lib/gsic/bridge.ts` · WebUSB/WebSerial
  transports `src/lib/gsic/webbridge.ts` · ESP32 firmware `firmware/esp32-gsic-gateway/` ·
  Raspberry Pi gateway `firmware/raspberry-pi/` · verification `scripts/test-bridge.ts`)

---

## 1. Purpose

GSP-1 (Iteration 4) made chips runnable anywhere and provable everywhere — but the
"world inputs" were still virtual switches in a browser. GBP-1 is the last mile:
**the contract by which physical reality talks to a GSIC chip.**

A *gateway* is a small computer (ESP32, Raspberry Pi — or the deterministic
Virtual Gateway VGW-1 built into every Foundry) wired to real sensors and
actuators. It exchanges newline-delimited JSON frames with a host (the Foundry
over WebUSB/WebSerial, or any process over stdio) and maps physical GPIO to the
chip's virtual pins.

```
   ┌──────────────┐   GBP-1 frames, 115200 8N1    ┌──────────────────┐
   │  the host    │ ◀───────────────────────────▶ │  the gateway     │
   │ (Foundry /   │   newline JSON + FNV-1a-16    │ (ESP32 / RPi /   │
   │  any agent)  │                               │  VGW-1 virtual)  │
   └──────┬───────┘                               └───┬──────────┬───┘
          │ GSP-1 (cloud path, optional)              │          │
          ▼                                          ▼          ▼
     GSP runtime                                 sensors     actuators
```

Three properties are non-negotiable:

1. **One journal.** Physical samples enter the chip through the SAME journaled
   `pin` events GSP-1 defined. No side channel. Replay covers reality.
2. **Time never enters the machine.** `ms` timestamps ride along as display
   metadata. The journal records *what* the world said, never *when* the host
   happened to ask. That is why the Physical Twin Proof is bit-exact even
   though wall-clock timing decided only when events were appended.
3. **Safety in depth.** The Silicon Firewall is enforced in gateway firmware
   (boot-safe states, direction locks, current budgets, rate limits, watchdog)
   and re-validated host-side (`validatePinMap`). Neither side trusts the other.

## 2. Wire format

- Transport: any byte stream; reference 115200 8N1 USB-serial.
- One frame per line, `\n`-terminated, UTF-8 JSON object:
  `{"…payload fields…,"i":SEQ,"c":"CC"}`.
- `i` — frame sequence, a per-direction monotonic integer starting at 1.
- `c` — **FNV-1a-16 checksum**: FNV-1a-32 of the *canonical JSON* of the
  payload (all fields except `i` and `c`), folded to 16 bits, 4 hex digits.
  Canonical JSON = recursively key-sorted, no whitespace
  (same rule as GAF-1/GSP-1 artifacts).
- `v` — protocol version, always `1` for GBP-1.
- **Frame grammar constraint**: control frames are FLAT objects whose values
  are integers or escape-free strings. Only gateway→host frames may carry
  arrays (`READY`, `SAMPLE`). This keeps microcontroller parsers honest and
  tiny (the ESP32 firmware is zero-dependency).

Checksum reference (TypeScript, `src/lib/gsic/bridge.ts`):

```ts
function fnv1a16(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return (((h ^ (h >>> 16)) & 0xffff) >>> 0).toString(16).padStart(4, "0");
}
```

## 3. Frames

### 3.1 Host → gateway

| Frame | Purpose |
|---|---|
| `{"t":"HELLO","v":1}` | Handshake. The gateway MUST answer `READY`. |
| `{"t":"DESCR","v":1}` | Request the descriptor without side effects (answered `DESCR`). |
| `{"t":"CFG","v":1,"p":GPIO,"type":"din\|ain\|dout\|pwm","mA"?}` | Configure one pin. Errors: `GBP-E01` unknown GPIO, `GBP-E02` type mismatch, `GBP-E04` current violation. |
| `{"t":"WRITE","v":1,"p":GPIO,"d":0\|1}` | Drive a configured `dout` pin. |
| `{"t":"PWM","v":1,"p":GPIO,"duty":0..255}` | Drive a configured `pwm` pin. |
| `{"t":"START","v":1,"ms":INTERVAL}` | Begin periodic sampling of configured inputs. Rate budgets enforced (`GBP-E04`). |
| `{"t":"STOP","v":1}` | Stop sampling. |
| `{"t":"PING","v":1}` | Feed the watchdog; answered `PONG`. |

### 3.2 Gateway → host

| Frame | Purpose |
|---|---|
| `{"t":"READY","v":1,"model":…,"firmware":…,"gatewayId":…,"gbp":1,"pins":[…]}` | The device descriptor: every physical pin, its type and current class. Virtual gateways also publish their `seed`. |
| `{"t":"DESCR",…}` | Same as READY, in reply to DESCR. |
| `{"t":"SAMPLE","v":1,"ms":GW_MS,"pins":[{"a":0..1023,"p":GPIO} \| {"d":0\|1,"p":GPIO}]}` | A batch of input readings. `ms` is gateway clock — display metadata only. |
| `{"t":"ACK","v":1,"what":"…"}` | Configuration/output accepted. |
| `{"t":"ERR","v":1,"code":"GBP-Exx","msg":"…"}` | Rejection with a stable code. |
| `{"t":"PONG","v":1,"ms":GW_MS}` | Watchdog food acknowledged. |
| `{"t":"WDT","v":1,"ms":GW_MS}` | The watchdog fired: outputs already failed safe. |

## 4. The Silicon Firewall (safety model)

| Rule | Default | Enforcement |
|---|---|---|
| Boot-safe | outputs LOW, duty 0 | firmware `setup()`; VirtualGateway constructor |
| Direction lock | a configured input can never be written | `GBP-E02` in firmware + gateway |
| Per-pin current | ≤ 40 mA | `GBP-E04` (CFG) + `SAFE-PIN-MA` (host validatePinMap) |
| Total current | ≤ 200 mA | `GBP-E04` (CFG) + `SAFE-TOTAL-MA` (host) |
| Rate per pin | ≤ 50 samples/s | `GBP-E04` (START) |
| Rate gateway-wide | ≤ 400 samples/s | `GBP-E04` (START) |
| PWM duty | 0..255 | `GBP-E03` |
| Watchdog | 3000 ms silent → fail safe + `WDT`; re-arms on any host frame | firmware loop + `VirtualGateway.tick` |

Current classes are part of the device descriptor (`pins[].currentMa`) — the
device knows its loads. A servo pin is honestly modeled at 5 mA *signal*
because its motor runs on its own rail. Model your loads honestly; the
firewall only protects what you declare.

## 5. Pin mapping & calibration (host side)

The host (Foundry BRIDGE tab) maps virtual chip pins ⇄ physical GPIO:

```ts
{ virtual: 0, physical: 34, type: "ain", mode: "level", bits: 4 }   // pot → IN0..IN3
{ virtual: 6, physical: 35, type: "ain", mode: "digital", threshold: 600 }  // overheat bit
{ virtual: 0, physical: 18, type: "pwm", bits: 4 }                  // LED bar ← OUT0..OUT3
{ virtual: 4, physical: 19, type: "dout" }                          // relay ← OUT4
```

- **din** → one virtual input pin (optional `invert`).
- **ain `digital`** → calibrated raw ≥ threshold → 1 (one pin).
- **ain `level` `bits=n`** → the reading scales to 2ⁿ and spreads over `n`
  consecutive virtual input pins **little-endian** (pin `v+b` carries bit `b`) —
  exactly the convention `PINRB` + `ANDI` reads (IN0 is the LSB).
- **dout** ← one output pin bit.
- **pwm `bits=n`** ← `n` consecutive output pins form the duty level
  (little-endian), full-scale mapped to 0..255.
- Analog calibration: `value = clamp(round(raw × gain + offset), 0, 1023)`.
- Host-side validation (`validatePinMap`) re-checks EVERYTHING the firmware
  checks, plus map-level rules (duplicate GPIO/virtual pins, ranges, modes)
  with stable diagnostic codes (`MAP-GPIO`, `MAP-DUP-PHY`, `MAP-DUP-VIRT`,
  `MAP-MODE`, `MAP-THRESH`, `MAP-BITS`, `MAP-VIRT`, `MAP-VIRT-RANGE`,
  `SAFE-PIN-MA`, `SAFE-TOTAL-MA`, …).

## 6. Determinism contract

1. **Dedup:** the bridge journals only *changed* virtual bits — the journal
   stays minimal, and the first sample establishes the world's baseline.
2. **Cadence independence:** sampling happens on the gateway's own clock
   (inside the firmware's loop / the VirtualGateway's 10 ms substeps), so host
   pump cadence can never change what the world said.
3. **Outputs are derived, never journaled** — same philosophy as GSP-1. The
   actuator stream is a *result* of the machine state, replayable from it.
4. **Physical Twin Proof:** re-apply the journal to a fresh, identically
   constructed machine → `stateHash`/`worldHash` must equal the live values.
   Tamper with one bit of history and they diverge.
5. **GBJ-1 export** (`.gbj`): device + pin map + journal + result — the
   shareable record of a physical session (see `docs/BRIDGE-PHYSICAL.md`).

## 7. Error catalog

| Code | Meaning |
|---|---|
| `GBP-E01` | Unknown or unconfigured pin |
| `GBP-E02` | Direction/type violation (e.g. writing an input) |
| `GBP-E03` | Bad value (level not 0/1, duty out of range) |
| `GBP-E04` | Safety violation (current or rate budget) |
| `GBP-E05` | Watchdog expiry (informational, with `WDT`) |
| `GBP-E06` | Malformed frame (not JSON / no type / bad shape) |
| `GBP-E07` | Checksum mismatch |
| `GBP-E08` | Unsupported protocol version |

## 8. Conformance (what a gateway must guarantee)

1. Answer `HELLO` with a truthful `READY` descriptor.
2. Enforce the Silicon Firewall **in device firmware** — never only in the host.
3. Emit `SAMPLE` batches on the gateway's own clock, `ms` monotonic.
4. Fail outputs safe on watchdog expiry AND on re-configuration that changes
   direction; emit `WDT` loudly; re-arm on the next host frame.
5. Verify every inbound frame's checksum and version; reject with the right code.
6. Never invent samples: a configured-but-unwired analog pin reports its honest
   reading (the RPi gateway reports 512 and says so if no ADC is present).

## 9. Reference implementations

| Implementation | Where | Notes |
|---|---|---|
| Virtual Gateway VGW-1 | `src/lib/gsic/bridge.ts` | Deterministic seeded world (pot, temp, button, PIR, LED, relay, buzzer, servo); the same protocol, zero hardware |
| Web Serial / WebUSB | `src/lib/gsic/webbridge.ts` | `SerialGateway`, `UsbGateway`, `WireBridgeGateway` — the Foundry's real-hardware path |
| ESP32 firmware | `firmware/esp32-gsic-gateway/` | Arduino, zero libraries, LEDC PWM, ADC 12→10 bit |
| Raspberry Pi gateway | `firmware/raspberry-pi/gsic_gateway.py` | stdlib-only; GBP-1 stdio relay **and** GSP-1 direct cloud agent (`--gsp`) |

Cross-implementation proof: `bun scripts/test-rpi-gateway.ts` pipes
TypeScript-encoded frames into the live Python process and decodes its replies —
8/8 checks, byte-identical. `bun scripts/test-bridge.ts` runs 100 architectural
checks including firmware wire-format compatibility.

---

*GBP-1 seeds: Iteration 12 REGISTRY (gateway profiles as artifacts),
Iteration 16 NET (multi-gateway fleets), Iteration 17 OBSERVE (time-travel over
physical journals), Iteration 20 STANDARD (this document is the embryo).*
