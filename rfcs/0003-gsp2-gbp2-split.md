# RFC 0003: `GSP-2` Binary Cloud Protocol, `GBP-2` HMAC Hardware Bridge & `GSIC-SPLIT`

- **RFC Number:** `0003`
- **Title:** `GSP-2 Binary Cloud Protocol, GBP-2 HMAC Hardware Bridge & GSIC-SPLIT`
- **Author(s):** `Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & GSIC Cloud/Device Working Group`
- **Working Group:** `wg-cloud-device`
- **Status:** `RATIFIED`
- **Target Spec ID(s):** `GSP-2`, `GBP-2`, `GEDGE-1`
- **Constitutional Invariants Touched:** `NONE`
- **License:** `Apache-2.0`

---

## 1. Summary

Defines the sub-20 ms binary streaming protocol (`GSP-2`), the cryptographically authenticated physical hardware bridge (`GBP-2`), and the **`GSIC-SPLIT` Primary/Secondary Execution Partitioner** allowing any smartphone, tablet, thin client, or microcontroller (`ESP32-S3`, `RP2040`, `STM32`, Linux SBC) to use a GSIC-21 Cloud Super-SoC either as its **Primary Cloud-OS Brain** or as its **Secondary AI & Sensor Coprocessor** with deterministic offline fail-safe guarantees.

## 2. Motivation & Problem Statement

Polling HTTP JSON endpoints introduces 80–300 ms latency and high serialization overhead, and unauthenticated GPIO bridges cannot be deployed safely in industrial or mobile environments. Furthermore, physical actuators and smartphone shells require an automatic local fail-safe if network connectivity degrades or drops.

## 3. Normative Specification

1. **`GSP-2` Binary Frame Format (`0x47 0x53 0x50 0x32` magic):**
   - Multiplexes `VIRTIO_GPU_DELTA`, `VIRTIO_INPUT_EVENT`, `VIRTIO_AUDIO_OPUS`, `MANAS_TENSOR_STREAM`, and `PIN_TELEM_SYNC` over persistent WebSockets, WebRTC DataChannels, or WebTransport (QUIC).
2. **`GBP-2` Authenticated Hardware Bridge Frame:**
   - Carries a monotonic 64-bit sequence counter (`seq`), timestamp, pin/bus payload (`GPIO`, `I2C`, `SPI`, `UART`, `PWM`, `ADC`, `CAN`), and a 16-byte truncated **HMAC-SHA256** tag (`verifyGbp2Frame`). Replay attempts (`seq <= lastSeq`) MUST be rejected immediately.
3. **Hardware Watchdog & SafeState Fail-Safe:**
   - Every bridged edge device configures a hardware watchdog timer (`timeoutMs`, default `50 ms`) and a deterministic `safePinMask`. If no valid `GBP-2` heartbeat arrives within `timeoutMs`, the edge firmware immediately latches `safePinMask` and switches to its cached local `AISC-1` fallback image.
4. **`GSIC-SPLIT` Dynamic Execution Partitioner:**
   - Evaluates task compute intensity, payload transfer bytes, link RTT (`rttMs`), and local battery state (`batteryPct`). Safety-critical reflexes (`< 2 ms` deadline) pin to local silicon; heavy LLM/vision/OS workloads offload to the Cloud Super-SoC when `T_transfer + T_cloud_exec < T_local_exec` and link health is green.

## 4. Standalone `gconf` Test Vectors

- `GCONF-BRIDGE-01`: `GBP-2` binary frame encoding, HMAC-SHA256 authentication, and replay rejection.
- `GCONF-BRIDGE-02`: Watchdog timeout trigger (`> 50 ms`) latching `safePinMask` and activating local `AISC-1` fallback.
- `GCONF-BRIDGE-03`: `GSIC-SPLIT` Primary Cloud-OS vs. Secondary `MANAS-X` Coprocessor partitioning under normal RTT (`12 ms`) and offline (`Infinity ms`) conditions.
