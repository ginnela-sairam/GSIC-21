# GSIC-SPLIT & GBP-2 Native Device Bridge Specification (v26.0)

**Project:** GSIC-21 — Global System of Integrated Circuits, 21st Century  
**Authors:** Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI  
**License:** Apache-2.0

## 1. Overview

`GSIC-SPLIT` allows any smartphone ($50 entry phone or flagship), tablet, thin-client terminal, AR glasses, robot, or industrial controller to pair with a **GSIC-21 Cloud Super-SoC** in `< 5 seconds` via QR code and operate in two hardware-accelerated modes:

1. **Primary Cloud-OS Mode (`virtio-gpu` + `virtio-input` + `virtio-audio`)**:
   - The cloud chip (`RV64GC-X` / `AISC-64` with `Sv39` MMU + `TEJAS-X` spatial engine) acts as the device's **Primary Brain**.
   - Streams a 60 fps H.264 / AV1 desktop or mobile OS framebuffer over WebRTC / WebCodecs (GSP-2 channel `0x02`) and 48 kHz stereo audio (channel `0x03`).
   - Receives low-latency multi-touch, keyboard, and gamepad events packed as 8-byte `virtio_input_event` structs inside **GBP-2 ChaCha20-Poly1305 AEAD** binary frames.

2. **Secondary AI & Sensor Coprocessor Mode (`MANAS-X` NPU DMA)**:
   - The cloud chip acts as a **Whole Secondary Co-Processor** mapped into the phone or robot's sensor bus.
   - Streams live camera frames (`RGB888`/`NV12`), microphone audio (`16 kHz / 48 kHz PCM`), and 6-DOF IMU + Dual-Band GPS telemetry directly to the cloud chip's `MANAS-X` NPU (`0x4000_0000`).
   - Returns real-time object detection, Whisper speech transcription/translation, LLM coprocessor reasoning, 6-DOF SLAM pose, and LRA 170 Hz haptic actuator waveforms.

3. **Local Shell & Offline Failsafe (IndexedDB / OPFS + NVS Reflex Rules)**:
   - Transparently caches active app state locally.
   - If cellular or Wi-Fi drops, local safety loops and UI continue uninterrupted while queuing inputs in an HMAC-signed **Offline Delta Journal**, then resynchronize deterministically on reconnect with bit-exact `worldHash` verification.

## 2. GBP-2 Authenticated Binary Frame Header (24 Bytes + Payload + 32-Byte Tag)

| Offset | Size | Field | Description |
| :--- | :--- | :--- | :--- |
| `0..3` | 4 B | `magic` | `0x47425032` (`"GBP2"`, Big-Endian) |
| `4` | 1 B | `version` | `0x02` (`GBP_V2`) |
| `5` | 1 B | `flags` | `0x01` = HMAC-SHA256, `0x02` = ChaCha20-Poly1305 AEAD, `0x04` = Urgent |
| `6` | 1 B | `opcode` | `0x01` HELLO .. `0x0F` REARM .. `0x13` FAILSAFE |
| `7` | 1 B | `reserved` | `0x00` |
| `8..15` | 8 B | `seq` | Monotonic `uint64` sequence number (replay rejected with `GBP-E09` if `seq <= lastSeq`) |
| `16..19` | 4 B | `nonceMs` | Timestamp / AEAD nonce salt (`uint32` BE) |
| `20..23` | 4 B | `payloadLen` | Payload length in bytes (`uint32` BE) |
| `24..24+N` | N B | `payload` | ChaCha20 ciphertext (`flags & 0x02`) or canonical UTF-8 JSON (`flags & 0x01`) |
| `24+N..56+N` | 32 B | `authTag` | 32-byte constant-time verified cryptographic authentication tag |
