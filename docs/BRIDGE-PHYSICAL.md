# BRIDGE — The Physical Bridge

**Iteration 6 "BRIDGE"** · GSIC-21 — Global System of Integrated Circuits, 21st Century
Authors: Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI · Apache-2.0

> *For the first time, the physical world and cloud silicon shake hands through
> a provable channel. Real sensors feed a chip that lives in the cloud; the
> chip answers to real actuators; and the journal notarizes every word the
> world ever said.*

## The moment the virtual touches the real

Iterations 1–5 built a complete world for a chip that lives in the cloud: an
ISA, languages, a virtual fab, a wire protocol with proofs, and a post-GPU
compute fabric. But its "physical world" was a row of toggles in a browser.
The founder's original dream — from the very first GISC-21 notes — was always
*CMIO*: cloud-mapped I/O, real signals crossing into cloud silicon.

Iteration 6 delivers it. **A gateway** — an ESP32, a Raspberry Pi, or the
built-in deterministic **Virtual Gateway** — exchanges GBP-1 frames with the
Foundry (over WebUSB/WebSerial in the browser, or stdio, or GSP-1 HTTPS
directly for headless agents). Sensors become journaled `pin` events. The
chip's outputs become real voltage.

```
pot on your desk ──▶ IN0..IN3 (4-bit sensor bank)
button            ──▶ IN4        motion sensor ──▶ IN5
overheat bit      ──▶ IN6
                                  │
                     the chip runs, journals, proves
                                  │
LED brightness ◀── OUT0..OUT3     relay ◀── OUT4
buzzer          ◀── OUT5          servo position ◀── OUT6..OUT9
```

## The three ideas that make it honest

### 1. One journal for both worlds

A physical sample enters the chip through the **same** journaled `pin` event a
browser toggle always used — sequence-numbered, folded into `worldHash`,
replayable. There is no "physical side channel". The `.gsj`/`.gbj` record of a
session covers virtual and real inputs identically. When Iteration 17's
time-travel arrives, scrubbing a recording of your desk will be as natural as
scrubbing a simulation.

### 2. Time never enters the machine

The hardest problem in bridging reality to deterministic silicon is *time*.
Real samples arrive whenever physics decides. The bridge's answer: **the
journal records what the world said, never when we asked.** Gateway `ms`
timestamps ride along as display metadata; only calibrated pin *values* are
journaled, in arrival order, deduplicated to genuine changes. Replay therefore
reproduces the machine bit-exactly — including its reaction to the real world —
on any conforming runtime, forever. (Determinism with wall-clock time inside
the machine would be a lie; this way it is a theorem.)

### 3. The Silicon Firewall

A cloud chip wired to actuators can physically hurt someone, so safety is
protocol, not advice. Enforced **in gateway firmware** (never only in the
browser) and re-validated host-side:

- **Boot-safe:** outputs LOW, PWM 0 — from power-up until explicitly configured.
- **Direction locks:** an input can never be written (`GBP-E02`).
- **Current budget:** per-pin classes + a gateway-wide budget (`GBP-E04`).
- **Rate limits:** 50 samples/s per pin, 400/s per gateway.
- **Watchdog:** 3 s of host silence → every output fails safe, a `WDT` frame
  is emitted, the bridge records the fault, and the gateway re-arms only when
  the host speaks again.

The servo on the reference device is modeled at **5 mA** because a GPIO
carries its *signal*, not its motor current — the firewall protects what you
honestly declare, and the descriptor makes declaration explicit.

## The Virtual Gateway — determinism, hardware or not

Not everyone owns an ESP32 on day one; GSIC-21 is free for all humanity, so
the bridge ships with **VGW-1**: a complete, seeded, deterministic reference
gateway. Its "physics" is an LCG-driven world — a hand slowly turning a
potentiometer, a drifting temperature, a button pressed now and then, sparse
PIR motion — with honest ±2-count ADC noise. Same seed → the same physical
world, forever; same world + same program → the same journal, same hashes.

This is not a mock: VGW-1 runs the full GBP-1 state machine (config,
sampling, safety, watchdog). The Foundry cannot tell it from real hardware —
which is exactly why switching to a real ESP32 changes *nothing* in your
workflow. Develop against the virtual world; deploy against the real one.

## The Physical Twin Proof

The proof that made GSP-1 famous, extended to reality:

1. Run the bridge. The world speaks; the journal grows; actuators move.
2. Press **PHYSICAL TWIN PROOF**. A fresh, identically-constructed machine
   re-executes the journal in your tab.
3. `LOCAL == REPLAY`: the same `stateHash`, the same `worldHash` — your chip's
   entire reaction to the real world, reproduced from the record.

Edit one bit of history — one pin value, one timestamp of truth — and the
hashes disagree. Reality, notarized. Export the session as `.gbj` (GBJ-1:
device + pin map + journal + result) and anyone, anywhere, can re-live the
exact physical session and verify your attestation.

## The two cloud paths

- **Browser path** — the Foundry's BRIDGE tab talks GBP-1 to a gateway over
  WebUSB/WebSerial, and drives the chip locally in the tab (or a CLOUD-tab
  session over GSP-1).
- **Headless path** — the Raspberry Pi gateway runs as a **GSP-1 direct
  agent**: `python3 gsic_gateway.py --gsp https://host/api/gsp/v1 …` creates
  its own session, POSTs changed pins, runs deterministic slices, reads output
  words, and drives its actuators. The chip lives in a datacenter; the world
  lives on your desk; nobody needs a browser.

## What shipped

| Piece | Where |
|---|---|
| GBP-1 protocol + Silicon Firewall + PinMap/calibration + VirtualGateway VGW-1 + BridgeSession + GBJ-1/proofs | `src/lib/gsic/bridge.ts` |
| WebUSB / WebSerial transports + wire adapter | `src/lib/gsic/webbridge.ts` |
| ESP32 gateway firmware (Arduino, zero deps) | `firmware/esp32-gsic-gateway/` |
| Raspberry Pi gateway (stdlib-only; GBP-1 relay + GSP-1 agent) | `firmware/raspberry-pi/` |
| Foundry BRIDGE tab: gateway picker, pin-map editor, live world board, actuator overrides, safety panel, journal, proof, .gbj export | `src/components/gsic/BridgePanel.tsx` |
| Program 11 · Physical Bridge Monitor | `src/lib/gsic/programs.ts` |
| Wire protocol spec | `docs/GBP-1-PROTOCOL.md` |
| Verification | `scripts/test-bridge.ts` (100 checks) · `scripts/test-rpi-gateway.ts` (live Python cross-check, 8 checks) |

**Verification total: 445/445** (237 iterations 1–4 + 107 TEJAS + 100 BRIDGE +
8 RPi wire) — plus the live browser run reproduced in
`download/gsic21-iteration6-*.png`.

## Honest limits

- The browser cannot silently attach to hardware: WebUSB/WebSerial always ask
  the user to pick the port. That prompt is the consent gate, by design.
- Raspberry Pi has no ADC; without an MCP3008 the AIN pins honestly report
  512 and the gateway says so. Never fake a signal.
- The ESP32 sketch is reference firmware for the reference wiring; industrial
  deployments bring their own isolation (optocouplers, drivers, fuses) — the
  firewall models what you declare.
- Real-world wall-clock *scheduling* of samples is not deterministic (it
  cannot be); what is deterministic — and proven — is the *effect* of the
  recorded samples on the machine.
