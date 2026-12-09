# GSIC-21 · Gateway Firmware — The Physical Bridge

**Iteration 6 "BRIDGE"** · Project GSIC-21 — Global System of Integrated Circuits, 21st Century
Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0

> The moment the virtual touches the real. Real sensors feed cloud silicon;
> cloud silicon answers to real actuators. **The journal notarizes reality.**

```
   ┌──────────────┐  WebUSB/WebSerial 115200 8N1   ┌──────────────────┐
   │  the Foundry │ ◀───── GBP-1 JSON lines ─────▶ │  the gateway     │
   │  (browser)   │        (GBP-1 v1)              │  ESP32 / RPi     │
   └──────┬───────┘                                 └───┬──────────┬───┘
          │ GSP-1 over HTTPS (optional cloud path)     │          │
          ▼                                          ▼          ▼
   ┌──────────────┐                            real sensors   real actuators
   │ GSP runtime  │                            (pot, PIR,     (LED, relay,
   │ (datacenter) │                             button, temp)  buzzer, servo)
   └──────────────┘
```

## Contents

| Path | What it is |
|---|---|
| `esp32-gsic-gateway/gsic-gateway.ino` | Arduino sketch for any ESP32 dev board — GBP-1 over USB serial, ADC sampling, LEDC PWM, watchdog, full Silicon Firewall |
| `raspberry-pi/gsic_gateway.py` | Zero-dependency Python 3 gateway — GBP-1 stdio relay **and** GSP-1 direct cloud agent mode |

Both speak **GBP-1 v1** — the same line protocol as the built-in Virtual
Gateway (`src/lib/gsic/bridge.ts`). Verified byte-identical:
`bun scripts/test-rpi-gateway.ts` pipes TypeScript-encoded frames into the
real Python process and decodes its replies (8/8 checks).

## Topology A — browser ⇄ gateway (WebUSB/WebSerial)

1. Flash/burn the firmware (below).
2. Open the Foundry → **BRIDGE** tab.
3. Pick **Web Serial** (Chrome/Edge 89+, Opera 75+) or **WebUSB**.
4. Click connect, choose the port (the browser asks your permission — that
   prompt is the human consent gate; no page can silently touch hardware).
5. The handshake runs: `HELLO` → `READY` (device descriptor), the Foundry
   validates your pin map against the **Silicon Firewall**, configures pins,
   starts sampling. Physical world in, physical world out.

## Topology B — gateway ⇄ cloud (GSP-1 direct, headless)

The Raspberry Pi gateway can own a GSP-1 session itself and run 24/7:

```bash
python3 gsic_gateway.py --gsp  https://your-host/api/gsp/v1 \
                         --builtin pragati \
                         --program program.gasm
```

It samples real GPIO, POSTs changed pins (`/sessions/{id}/pins` — journaled
world inputs), runs the chip in deterministic slices (`/run`), reads the
output word (`GET /sessions/{id}`), and drives the relay/buzzer on change.
The chip lives in the datacenter; the world lives on your desk.

## Reference wiring

### ESP32 (`esp32-gsic-gateway`)

```
                       3V3 ──┬──[10k pulldown]──┐
                             │                  │
   potentiometer (10k)    ┌──┴──┐            ┌──┴──┐
   ────────────────────── │wiper│            │ BTN │── 3V3 (pressed)
                          └──┬──┘            └──┬──┘
                             │                  │
ESP32:  GPIO34 (POT, ADC1_CH6)        GPIO25 (BTN, input+pulldown)

   PIR module OUT ── GPIO26 (PIR)      LED ──[220R]── GPIO18 (LEDC ch0)
   Relay module IN ── GPIO19           Buzzer(+) ── GPIO21
   Servo signal ── GPIO22 (LEDC ch1 @50 Hz)   Servo power ← external 5 V rail
   TEMP sensor (analog) ── GPIO35 (ADC1_CH7)
```

Notes:
- GPIO 34/35 are **input-only** ADC pins — exactly what AIN wants.
- The servo's motor is powered from its own 5 V rail; GPIO22 carries only
  the position signal (that is why its current class is 5 mA).
- Common ground between the ESP32, sensors, actuators and servo rail.

### Raspberry Pi (`gsic_gateway.py`)

```
   BCM 17 (BTN, din)     button to 3V3, 10k pulldown to GND
   BCM 27 (PIR, din)     PIR module OUT
   BCM 18 (LED, pwm)     LED + 220R
   BCM 23 (RELAY, dout)  relay module IN
   BCM 24 (BUZZ, dout)   piezo buzzer
   BCM 25 (SERVO, pwm)   servo signal (motor on its own 5 V rail)
   MCP3008 on SPI0       ch0 → "POT" (ain), ch1 → "TEMP" (ain)  [optional]
```

The Pi has no built-in ADC: wire an MCP3008 (about the price of a chai) or
run without it — AIN pins then honestly report 512 and the gateway says so.

## Flashing

**ESP32** (Arduino IDE 2.x, zero library dependencies):
1. Install ESP32 board support (Boards Manager → "esp32 by Espressif").
2. Open `esp32-gsic-gateway/gsic-gateway.ino`, select your board, Upload.
3. On boards with a native USB (S2/S3/C3), USB CDC on boot must be enabled
   (Tools → USB CDC On Boot → Enabled). Classic dev boards use the on-board
   USB-serial bridge — nothing to change.

**Raspberry Pi** (Raspberry Pi OS Bookworm+):
```bash
sudo raspi-config        # enable SPI if you wire an MCP3008
python3 firmware/raspberry-pi/gsic_gateway.py          # GBP-1 stdio relay
```
GPIO uses `/sys/class/gpio`; on Bookworm you may need
`sudo apt install raspi-gpio` and a udev rule, or run via `sudo` — the
gateway prints a clear error if export fails.

## The Silicon Firewall (safety model)

A cloud chip may never physically hurt you. Both firmwares enforce — in
device firmware, not in the browser — the same rules as
`src/lib/gsic/bridge.ts`:

1. **Boot-safe.** Every driving pin powers up LOW; PWM duty 0. Outputs move
   only after an explicit CFG.
2. **Direction lock.** A configured input can never be written (`GBP-E02`).
3. **Current budget.** Per-pin current class (default cap 40 mA) and a
   gateway-wide budget (200 mA): configurations that exceed it are rejected
   (`GBP-E04`). The servo pin is modeled as a 5 mA *signal* because its
   motor is on its own rail — model your loads honestly.
4. **Rate limits.** Max 50 samples/s per pin, 400/s per gateway (`GBP-E04`).
5. **Watchdog.** No host frame for 3 s → every output fails to its safe
   state, a `WDT` frame is emitted, the bridge records the fault, and the
   gateway re-arms only when the host speaks again.
6. **Determinism discipline.** The `ms` timestamps ride along as display
   metadata only — they never enter the machine. Only *what* the world said
   is journaled, never *when* the host happened to ask. That is why the
   Physical Twin Proof replays bit-exactly.

## The proof

- The **journal** records every physical sample that reached the chip
  (sequence-numbered, folded into `worldHash`).
- `.gbj` (GBJ-1) exports the device + pin map + journal — the shareable
  record of a physical session.
- The **Physical Twin Proof** re-executes the journal on a fresh machine and
  compares attestations: `LOCAL == REMOTE == REPLAY`, world included.

Change one bit of history after the fact and the hashes disagree — reality,
notarized.
