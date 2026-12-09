/**
 * ============================================================================
 *  GSIC-21 · Sample Programs for the PRAGATI-G1 reference chip
 * ============================================================================
 *  Seven programs, seven stories — every pillar of GSIC-21 is demonstrated:
 *    1. BLINKY        → virtual output pins (the "Hello World" of silicon)
 *    2. ADD2          → ALU + memory + UART decimal printing
 *    3. FIBO          → memory arrays + loops
 *    4. SENSOR GATE   → physical-world inputs in, decisions out
 *    5. UART ECHO     → interactive serial I/O
 *    6. AISC DEMO     → XINS: the instruction set that GROWS
 *    7. CYCLE PROOF   → deterministic time & energy accountability
 * ============================================================================
 */

export interface SampleProgram {
  id: string;
  name: string;
  blurb: string;
  /** What the user should try while it runs. */
  tryIt: string;
  code: string;
  /** Chip this program targets (auto-selects it in the Foundry). Default: PRAGATI-G1. */
  chip?: string;
}

/** Shared subroutine: print R1 as unsigned decimal on the UART stream. */
const PRINT_DEC = `
; ---- print_dec : writes R1 (unsigned) to the UART console ----
; clobbers R2, R3, R5
print_dec:
  LDI  R5, 10           ; divisor
  LDI  R2, 0            ; digit count
pd_loop:
  MOD  R3, R1, R5       ; next digit
  PSH  R3
  ADDI R2, R2, 1
  DIV  R1, R1, R5
  JNZ  pd_loop
pd_out:
  CMPI R2, 0            ; more digits on the stack?
  JZ   pd_done
  POP  R3
  ADDI R3, R3, 48       ; '0'
  TXP  R3
  DEC  R2
  JMP  pd_out
pd_done:
  RET
`;

export const PROGRAMS: SampleProgram[] = [
  {
    id: "blinky",
    name: "01 · Blinky",
    blurb: "The Hello-World of silicon. OUT0 blinks forever — watch the LED on the Pin Board.",
    tryIt: "Press RUN, then watch OUT0 glow on the Pin Board. Try slowing the clock to 1× to see each toggle.",
    code: `; ============================================================
;  GSIC-21 · BLINKY — the "Hello World" of silicon
;  The chip drives virtual output pin OUT0 forever.
; ============================================================
.org 0
start:
  LDI  R1, 0            ; pin state = LOW
loop:
  PINW R1, 0            ; OUT0 <- R1 bit0
  CALL delay
  XORI R1, R1, 1        ; toggle
  JMP  loop

; ---- delay : burn some deterministic cycles ----
delay:
  LDI  R3, 150
d1:
  LDI  R4, 150
d2:
  DEC  R4
  JNZ  d2
  DEC  R3
  JNZ  d1
  RET
`,
  },
  {
    id: "add2",
    name: "02 · Add Two Numbers",
    blurb: "Computes 1975 + 2021, stores the sum at word 512, and prints it on the UART console.",
    tryIt: "Run it, read the console (expect 3996), then open the Memory viewer at address 512.",
    code: `; ============================================================
;  GSIC-21 · ADD TWO NUMBERS
;  1975 + 2021 -> MEM[512], printed to the UART console.
; ============================================================
.org 0
  LDI  R1, 1975
  LDI  R2, 2021
  ADD  R3, R1, R2       ; the sum
  LDI  R4, 512
  ST   [R4, 0], R3      ; MEM[512] = sum
  MOV  R1, R3
  CALL print_dec
  LDI  R7, 10           ; newline
  TXP  R7
  HALT 0
${PRINT_DEC}`,
  },
  {
    id: "fibo",
    name: "03 · Fibonacci",
    blurb: "Computes the first 12 Fibonacci numbers into memory (word 512+), then prints them.",
    tryIt: "Run it and read the Fibonacci sequence in the console; inspect words 512..523 in Memory.",
    code: `; ============================================================
;  GSIC-21 · FIBONACCI
;  First 12 Fibonacci numbers stored at MEM[512..523],
;  then printed space-separated to the console.
; ============================================================
.org 0
  LDI  R1, 0            ; F(0)
  LDI  R2, 1            ; F(1)
  LDI  R3, 512          ; base address
  LDI  R4, 12           ; how many
floop:
  ST   [R3, 0], R1      ; store F(n)
  ADD  R6, R1, R2       ; next = a + b
  MOV  R1, R2           ; a = b
  MOV  R2, R6           ; b = next
  ADDI R3, R3, 1
  DEC  R4
  JNZ  floop

  ; print them back
  LDI  R9, 512          ; pointer (R9 survives print_dec)
  LDI  R4, 12
ploop:
  LD   R1, [R9, 0]
  CALL print_dec
  LDI  R7, 32           ; space
  TXP  R7
  ADDI R9, R9, 1
  DEC  R4
  JNZ  ploop
  LDI  R7, 10
  TXP  R7
  HALT 0
${PRINT_DEC}`,
  },
  {
    id: "sensor",
    name: "04 · Sensor Gate",
    blurb: "The physical-world story: toggle IN0–IN3 as a 4-bit sensor; above threshold, the OUT7 alarm fires.",
    tryIt: "Run it, then toggle the IN0..IN3 switches on the Pin Board — the alarm LED OUT7 reacts live, readings print to the console.",
    code: `; ============================================================
;  GSIC-21 · SENSOR GATE — physical world in, decision out
;  IN0..IN3 form a 4-bit sensor reading (0..15).
;  Reading > threshold -> OUT7 alarm lights up.
; ============================================================
.org 0
  LDI  R0, 0            ; constant zero
  LDI  R8, 1            ; constant one
  LDI  R10, 255         ; last reading (sentinel; R10 survives print_dec)
  LDI  R6, 8            ; threshold
loop:
  PINRB R1              ; read all 32 input pins
  ANDI R1, R1, 15       ; keep IN0..IN3 (the sensor)
  CMP  R1, R10
  JZ   skip_print       ; print only when the reading changes
  MOV  R10, R1
  CALL print_dec
  LDI  R7, 32           ; space
  TXP  R7
skip_print:
  CMP  R1, R6
  JGT  alarm_on
  PINW R0, 7            ; alarm OFF
  SLEEP 5               ; idle at 10% energy
  JMP  loop
alarm_on:
  PINW R8, 7            ; alarm ON
  SLEEP 5
  JMP  loop
${PRINT_DEC}`,
  },
  {
    id: "echo",
    name: "05 · UART Echo",
    blurb: "Interactive serial: type into the console and the chip echoes every byte back to you.",
    tryIt: "Run it, click into the UART console, and type — the chip echoes your characters live.",
    code: `; ============================================================
;  GSIC-21 · UART ECHO — the chip listens and answers
;  Polls the RX stream; every received byte is echoed on TX.
; ============================================================
.org 0
loop:
  RXP  R1               ; try to receive one byte
  JZ   loop             ; Z=1 -> stream empty, poll again
  TXP  R1               ; echo it back
  JMP  loop
`,
  },
  {
    id: "aisc",
    name: "06 · AISC Extension Demo",
    blurb: "The instruction set that GROWS: uses XINS to call chip-defined CRC8, SENS and PACK instructions.",
    tryIt: "Run it. Then imagine replacing CRC8 with YOUR OWN extension — that is what Iteration 2 (GSL) unlocks.",
    code: `; ============================================================
;  GSIC-21 · AISC EXTENSION DEMO — beyond CISC and RISC
;  The base ISA is frozen. The chip's instruction set GROWS
;  through XINS. PRAGATI-G1 binds:
;     X0 CRC8  — hardware checksum in one instruction
;     X1 SENS  — synthetic environmental sensor
;     X2 PACK  — pack two 16-bit halves into one word
; ============================================================
.org 0
  ; 1) SENS — a synthetic sensor reading in 0..99
  LDI  R2, 100
  XINS 1, R1, R0, R2    ; R1 <- sensor(0..99)
  CALL print_dec
  LDI  R7, ' '
  TXP  R7

  ; 2) CRC8 — checksum the message "GSIC" in four instructions
  LDI  R8, 0            ; crc = 0
  LDI  R2, 'G'
  XINS 0, R8, R8, R2    ; crc = crc8(crc, 'G')
  LDI  R2, 'S'
  XINS 0, R8, R8, R2
  LDI  R2, 'I'
  XINS 0, R8, R8, R2
  LDI  R2, 'C'
  XINS 0, R8, R8, R2
  MOV  R1, R8
  CALL print_dec        ; the checksum
  LDI  R7, ' '
  TXP  R7

  ; 3) PACK — 0x1234 and 0x5678 become 0x12345678
  LDI  R2, 0x1234
  LDI  R3, 0x5678
  XINS 2, R1, R2, R3
  LDI  R4, 0x400
  ST   [R4, 0], R1      ; see it in the Memory viewer at 0x400
  HALT 0
${PRINT_DEC}`,
  },
  {
    id: "cycles",
    name: "07 · Determinism Proof",
    blurb: "Accountability by design: proves the exact cycle count and energy of a fixed loop — same answer, every run, forever.",
    tryIt: "Run it several times: the console always prints the same cycle count (202) for a 100-iteration loop, plus the energy used.",
    code: `; ============================================================
;  GSIC-21 · DETERMINISM PROOF
;  CYCLE and EREG are architectural registers. The same
;  program ALWAYS costs the same time and energy. Run this
;  a hundred times — the answer never changes.
; ============================================================
.org 0
  RDCY R1               ; marker A
  LDI  R3, 100
l:
  DEC  R3
  JNZ  l                ; 100 iterations x 2 cycles
  RDCY R2               ; marker B
  SUB  R4, R2, R1       ; elapsed cycles
  MOV  R1, R4
  CALL print_dec        ; prints 202
  LDI  R7, 10
  TXP  R7

  RDER R5               ; energy so far, in nano-joules
  MOV  R1, R5
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  HALT 0
${PRINT_DEC}`,
  },
  {
    id: "mathpack",
    name: "08 · Math Pack (ARYABHATA)",
    blurb: "Runs on ARYABHATA-G1 — GSL-defined silicon: 64-bit multiply high word, integer square root, popcount, leading zeros, byte swap. Five instructions no base ISA has.",
    tryIt: "Watch the chip picker jump to ARYABHATA-G1. Then open the EXTENSIONS tab — five custom instructions, all written in GSL. Try editing them in the GSL tab and recompiling your own variant!",
    chip: "aryabhata",
    code: `; ============================================================
;  GSIC-21 · MATH PACK — running on ARYABHATA-G1
;  Every XINS below is a GSL-defined custom instruction:
;    X0 MULH  — high 32 bits of a 64-bit product
;    X1 SQRT  — integer square root (Newton's method)
;    X2 POPC  — population count
;    X3 CLZ   — count leading zeros
;    X4 BSWAP — byte swap
;  The same program cannot even ASSEMBLE on PRAGATI-G1 —
;  chips are real, instruction sets are chip-defined. AISC.
; ============================================================
.org 0
  ; --- MULH: high word of 0x12345678 x 0x7ABCDEF0 ---
  LDI  R2, 0x5678
  LDIH R2, 0x1234       ; R2 = 0x12345678
  LDI  R3, 0xDEF0
  LDIH R3, 0x7ABC       ; R3 = 0x7ABCDEF0
  XINS MULH, R9, R2, R3
  MOV  R1, R9
  CALL print_dec
  LDI  R7, ' '
  TXP  R7

  ; --- SQRT: isqrt(2,000,000,000) = 44721 ---
  LDI  R2, 0x9400
  LDIH R2, 0x7735       ; R2 = 2000000000
  XINS SQRT, R9, R2, R0
  MOV  R1, R9
  CALL print_dec
  LDI  R7, ' '
  TXP  R7

  ; --- POPC: 32 bits set ---
  LDI  R2, 0xFFFF       ; R2 = 0xFFFFFFFF (-1)
  XINS POPC, R9, R2, R0
  MOV  R1, R9
  CALL print_dec
  LDI  R7, ' '
  TXP  R7

  ; --- CLZ: leading zeros of 1 = 31 ---
  LDI  R2, 1
  XINS CLZ, R9, R2, R0
  MOV  R1, R9
  CALL print_dec
  LDI  R7, ' '
  TXP  R7

  ; --- BSWAP: 0x12345678 -> 0x78563412 ---
  LDI  R2, 0x5678
  LDIH R2, 0x1234
  XINS BSWAP, R9, R2, R0
  MOV  R1, R9
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  HALT 0
${PRINT_DEC}`,
  },
  {
    id: "cloudio",
    name: "09 · Cloud I/O (GAGAN)",
    blurb: "Runs on GAGAN-C1 — the founder's GISC-21 CMIO concepts as living silicon: clock sync, framed sensor packets, deadline actuation, telemetry snapshots.",
    tryIt: "Toggle the IN0–IN3 sensor bank on the Pin Board while it runs: readings print live, and above threshold 8 all six actuators (OUT0–OUT5) fire. That is CLD.SYNC / CLD.PKT.LD / CLD.ACT.ST in action.",
    chip: "gagan",
    code: `; ============================================================
;  GSIC-21 · CLOUD-MAPPED I/O — running on GAGAN-C1
;  From the founder's GISC-21 architecture notes (CMIO):
;    X0 SYNC   ~ CLD.SYNC       align the cloud clock
;    X1 PKTIN  ~ CLD.PKT.LD     framed sensor packets
;    X2 ACTOUT ~ CLD.ACT.ST     actuate with a deadline
;    X3 TELEM  ~ CLD.TELEM.SNAP telemetry snapshots
;  IN0..IN3 are the sensor bank. Live > 8 fires the
;  actuator bank OUT0..OUT5 (pattern 0b111111).
;  Real network transport arrives in Iterations 4-5.
; ============================================================
.org 0
  LDI  R8, 8                 ; alarm threshold
  XINS SYNC, R1, R0, R0      ; first sync: phase delta 0
loop:
  XINS PKTIN, R1, R9, R0     ; framed packet (slot R9 = 0)
  MOV  R10, R1
  SHRI R10, R10, 4           ; live sensor nibble
  ANDI R10, R10, 15
  CMP  R10, R11              ; changed since last print?
  JZ   actuate
  MOV  R11, R10
  MOV  R1, R10
  CALL print_dec             ; print the reading
  LDI  R7, ' '
  TXP  R7
actuate:
  CMP  R10, R8               ; R8 = threshold 8
  JLE  calm
  LDI  R2, 100               ; deadline: 100 cycles out
  LDI  R3, 0x3F              ; pattern: all 6 actuators ON
  XINS ACTOUT, R0, R2, R3
  JMP  telem
calm:
  LDI  R2, 100
  LDI  R3, 0
  XINS ACTOUT, R0, R2, R3
telem:
  XINS TELEM, R12, R0, R0    ; snapshot: pins<<16 | cycle
  SLEEP 5                    ; idle at 10% energy
  JMP  loop
${PRINT_DEC}`,
  },
  {
    id: "heartbeat",
    name: "10 · Cloud Heartbeat",
    blurb: "Built for GSP-1 (Iteration 4): a remote session heartbeat. Prints beat number + exact CYCLE + EREG energy, then blinks OUT0 — watch it run in a datacenter from the Foundry's CLOUD tab, live over SSE.",
    tryIt: "Open the CLOUD tab, create a session with this program and a live clock, and watch beats stream in over SSE. Then hit PROVE THE TWIN — the same journal replays bit-exactly in your browser and on the server.",
    code: `; ============================================================
;  GSIC-21 · CLOUD HEARTBEAT — a chip that runs far away
;  Every beat prints: beat# cycle energy — deterministic time
;  and energy accountability, streamed over GSP-1 (SSE).
;  OUT0 toggles each beat: a datacenter LED in your browser.
; ============================================================
.org 0
  LDI  R10, 0            ; beat counter (R9/R10+ survive print_dec)
  LDI  R11, 0            ; output pattern
loop:
  ADDI R10, R10, 1
  MOV  R1, R10
  CALL print_dec         ; beat number
  LDI  R7, ' '
  TXP  R7
  RDCY R1                ; exact deterministic cycle
  CALL print_dec
  LDI  R7, ' '
  TXP  R7
  RDER R1                ; energy consumed, nJ
  CALL print_dec
  LDI  R7, 10
  TXP  R7
  XORI R11, R11, 1       ; toggle OUT0
  PINWB R11              ; the cloud LED blinks
  SLEEP 400              ; pace the heartbeat
  JMP  loop
${PRINT_DEC}`,
  },
  {
    id: "bridge",
    name: "11 · Physical Bridge Monitor",
    blurb: "Built for BRIDGE (Iteration 6): the real world in, the real world out. A potentiometer drives the IN0–IN3 sensor bank (a true 4-bit analog sensor), BTN mutes, PIR and an overheat bit watch the room — and the chip answers with LED brightness (PWM), a relay, a buzzer and a servo position. Runs on real ESP32/Raspberry Pi gateways or the built-in Virtual Gateway.",
    tryIt: "Open the BRIDGE tab, pick the Virtual Gateway, keep this pin map, and hit START BRIDGE. Turn the simulated pot with the knob control — the LED bar, relay, buzzer and servo answer live. Then press PHYSICAL TWIN PROOF: the real world's journal replays bit-exactly.",
    code: `; ============================================================
;  GSIC-21 · PHYSICAL BRIDGE MONITOR (Iteration 6)
;  The moment the virtual touches the real.
;    IN0..IN3   sensor bank  <- potentiometer (4-bit level)
;    IN4        mute button  <- BTN
;    IN5        motion       <- PIR
;    IN6        overheat bit <- TEMP (threshold)
;    OUT0..OUT3 LED bar      -> PWM brightness (16 levels)
;    OUT4       RELAY        -> sensor above 8
;    OUT5       BUZZER       -> motion detected
;    OUT6..OUT9 SERVO        -> position follows sensor
;  The chip neither knows nor cares that its world is real —
;  determinism holds either way.
; ============================================================
.org 0
  LDI  R9, 255           ; last printed reading (sentinel)
loop:
  PINRB R1               ; all 32 input pins
  MOV  R10, R1
  ANDI R10, R10, 15      ; v  = sensor bank 0..15
  SHRI R11, R1, 5
  ANDI R11, R11, 1       ; PIR (IN5)
  SHRI R12, R1, 4
  ANDI R12, R12, 1       ; BTN (IN4)
  CMP  R10, R9
  JZ   compute
  MOV  R9, R10
  MOV  R1, R10
  CALL print_dec         ; log the reading on the serial console
  LDI  R7, ' '
  TXP  R7
compute:
  CMPI R12, 1
  JZ   muted             ; button held: everything off
  MOV  R2, R10           ; LED bar = v
  LDI  R3, 8
  CMP  R10, R3
  JGT  hot
  JMP  buzz
hot:
  ORI  R2, R2, 16        ; RELAY ON when v > 8
buzz:
  SHLI R4, R11, 5        ; BUZZER = motion (OUT5)
  OR   R2, R2, R4
  SHLI R4, R10, 6        ; SERVO position = v (OUT6..OUT9)
  OR   R2, R2, R4
  PINWB R2               ; answer the physical world
  SLEEP 60
  JMP  loop
muted:
  LDI  R2, 0
  PINWB R2               ; all actuators safe
  SLEEP 60
  JMP  loop
${PRINT_DEC}`,
  },
];
