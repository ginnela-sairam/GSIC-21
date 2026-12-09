/**
 * ============================================================================
 *  GSIC-21 · Built-in Chip Library (Iteration 2 "LANGUAGE")
 * ============================================================================
 *  Every chip in this file — except the frozen PRAGATI-G1 — is written IN
 *  GSL, compiled by the same compiler every user gets in the Foundry.
 *  We eat our own silicon.
 *
 *    PRAGATI-G1     · the frozen Iteration-1 reference (TypeScript)
 *    PRAGATI-GSL    · the reference chip re-expressed in GSL — bit-exact twin
 *    ARYABHATA-G1   · mathematics accelerator (MULH SQRT POPC CLZ BSWAP)
 *    GAGAN-C1       · cloud-mapped I/O training chip — the founder's GISC-21
 *                     CMIO concepts (CLD.SYNC / CLD.PKT.LD / CLD.ACT.ST /
 *                     CLD.TELEM.SNAP from the original architecture notes),
 *                     alive today as GSL silicon
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0
 * ============================================================================
 */

import { pragatiG1, type ChipDefinition } from "./isa-spec";
import { compileGsl } from "./gsl";

/* -------------------------------------------------------------------------
 *  PRAGATI-GSL — the reference chip, re-expressed in its own language.
 *  Must remain BIT-EXACT with the TypeScript PRAGATI-G1 (proven by the
 *  verification suite). The LCG seed 0x2EC911A7 and the exact update rule
 *  are part of the contract.
 * ---------------------------------------------------------------------- */
export const GSL_SOURCE_PRAGATI = `/*
 * PRAGATI-GSL — the PRAGATI-G1 reference chip, written in GSL.
 * Bit-exact twin of the Iteration-1 TypeScript definition.
 */
chip PRAGATI-GSL {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "The reference chip, re-expressed in GSL itself — same three extensions (CRC8, SENS, PACK), same bit-exact behavior. Proof that GSL can describe its own reference silicon."

    core AISC1

    pins {
        in  world[32]     // IN0..IN31  — the world speaks
        out world[32]     // OUT0..OUT31 — the chip answers
    }

    mem { ram 16384 words }

    regs {
        sens_seed : u32 = 0x2EC911A7;   // deterministic sensor LCG state
    }

    xins {
        CRC8 rd, rs, rt cycles 1 energy 2
            "One-cycle CRC-8 (reflected, poly 0x8C): fold byte rt into running CRC rs."
        {
            let c = rs & 0xFF;
            let b = rt & 0xFF;
            let i = 0;
            while (i < 8) {
                let mix = (c ^ b) & 1;
                c = c >>> 1;
                if (mix != 0) { c = c ^ 0x8C; }
                b = b >>> 1;
                i = i + 1;
            }
            rd = c & 0xFF;
        }

        SENS rd, rs, rt cycles 2 energy 3
            "Deterministic synthetic sensor sample (LCG). rt selects the range; rt = 0 gives 0..1023."
        {
            sens_seed = sens_seed * 1664525 + 1013904223;
            let raw = sens_seed >>> 16;
            let span = rt == 0 ? 1024 : rt;
            rd = raw % span;
        }

        PACK rd, rs, rt cycles 1 energy 1
            "Pack two 16-bit halves into one 32-bit word."
        {
            rd = ((rs & 0xFFFF) << 16) | (rt & 0xFFFF);
        }
    }

    // self-certification — the proof this chip carries with it forever
    vectors {
        CRC8 (0x31, 0x47)  => 37;
        CRC8 (0, 0)        => 0;
        SENS (0, 100)      => 36;
        SENS (0, 0)        => 764;
        PACK (4660, 22136) => 305419896;
    }
}`;

/* -------------------------------------------------------------------------
 *  ARYABHATA-G1 — mathematics accelerator.
 *  Named for Āryabhaṭa (476–550 CE), who formalised the place-value system
 *  and the sine tables. "One more page than history."
 * ---------------------------------------------------------------------- */
export const GSL_SOURCE_ARYABHATA = `/*
 * ARYABHATA-G1 — the mathematics accelerator.
 * Five custom instructions no base ISA has:
 *   X0 MULH   high 32 bits of a 64-bit product
 *   X1 SQRT   integer square root (Newton's method)
 *   X2 POPC   population count
 *   X3 CLZ    count leading zeros
 *   X4 BSWAP  byte swap
 */
chip ARYABHATA-G1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Mathematics accelerator — named for Aryabhata (476-550 CE). High-word multiply, integer square root and bit tricks, each as one instruction."

    core AISC1

    pins {
        in  operands[4]    // IN0..IN3
        out flags[4]       // OUT0..OUT3
    }

    mem { ram 8192 words }

    regs {
        ops : u32 = 0;     // counts extension calls (CSR-style state)
    }

    xins {
        MULH rd, rs, rt cycles 4 energy 4
            "High 32 bits of the 64-bit product rs x rt (16-bit limb method)."
        {
            let a0 = rs & 0xFFFF;
            let a1 = (rs >>> 16) & 0xFFFF;
            let b0 = rt & 0xFFFF;
            let b1 = (rt >>> 16) & 0xFFFF;
            let p00 = a0 * b0;
            let p01 = a0 * b1;
            let p10 = a1 * b0;
            let p11 = a1 * b1;
            let mid = (p00 >>> 16) + (p01 & 0xFFFF) + (p10 & 0xFFFF);
            rd = p11 + (mid >>> 16) + (p01 >>> 16) + (p10 >>> 16);
            ops = ops + 1;
        }

        SQRT rd, rs cycles 16 energy 9
            "Integer square root of rs (0..2^31-1). Negative input faults."
        {
            if (rs < 0) {
                fault("SQRT of a negative operand");
            }
            if (rs == 0) {
                rd = 0;
            } else {
                let g = rs;
                let i = 0;
                while (i < 24) {
                    g = (g + rs / g) >>> 1;      // Newton's iteration
                    i = i + 1;
                }
                while (g > 0 && rs / g < g) {     // settle the +/-1 wobble
                    g = g - 1;
                }
                rd = g;
            }
            ops = ops + 1;
        }

        POPC rd, rs cycles 1 energy 1
            "Population count — how many bits of rs are set."
        {
            let v = rs;
            let n = 0;
            while (v != 0) {
                n = n + (v & 1);
                v = v >>> 1;
            }
            rd = n;
            ops = ops + 1;
        }

        CLZ rd, rs cycles 1 energy 1
            "Count leading zeros of rs (32 for zero)."
        {
            let n = 0;
            let i = 0;
            while (i < 32) {
                if (((rs >>> (31 - i)) & 1) == 1) {
                    i = 32;                       // found the highest set bit
                } else {
                    n = n + 1;
                    i = i + 1;
                }
            }
            rd = n;
            ops = ops + 1;
        }

        BSWAP rd, rs cycles 1 energy 1
            "Reverse the four bytes of rs (big-endian <-> little-endian)."
        {
            rd = ((rs & 0xFF) << 24) | ((rs & 0xFF00) << 8)
               | ((rs >>> 8) & 0xFF00) | ((rs >>> 24) & 0xFF);
            ops = ops + 1;
        }
    }

    // self-certification — verified math, deterministic faults
    vectors {
        MULH (123, 456)          => 0;
        MULH (2147483647, 2147483647) => 1073741823;
        SQRT (2000000000, 0)     => 44721;
        SQRT (0, 0)              => 0;
        POPC (-1, 0)             => 32;
        CLZ  (1, 0)              => 31;
        BSWAP (305419896, 0)     => 2018915346;
        SQRT (-1, 0)             => FAULT;
    }
}`;

/* -------------------------------------------------------------------------
 *  GAGAN-C1 — cloud-mapped I/O training chip.
 *  From the founder's GISC-21 architecture notes (the Gemini conversation):
 *  the CMIO extension concepts — CLD.SYNC, CLD.PKT.LD, CLD.ACT.ST,
 *  CLD.TELEM.SNAP — modelled today as deterministic GSL silicon. The real
 *  network bridge arrives in Iterations 4 (GSP-1) and 5 (BRIDGE).
 * ---------------------------------------------------------------------- */
export const GSL_SOURCE_GAGAN = `/*
 * GAGAN-C1 — cloud-mapped I/O training chip.
 * "Gagan" = the sky. The founder's CMIO concepts as GSL silicon:
 *   X0 SYNC    (CLD.SYNC)      align the cloud clock, report phase delta
 *   X1 PKTIN   (CLD.PKT.LD)    burst-load a framed sensor packet
 *   X2 ACTOUT  (CLD.ACT.ST)    drive actuators with a cycle deadline
 *   X3 TELEM   (CLD.TELEM.SNAP) pack a live telemetry snapshot word
 * Real network transport arrives in Iterations 4-5 (GSP-1 + BRIDGE).
 */
chip GAGAN-C1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "Cloud-mapped I/O training chip — the founder's GISC-21 CMIO concepts (time sync, framed packets, deadline actuation, telemetry snapshots) as deterministic cloud silicon."

    core AISC1

    pins {
        in  sensors[4]     // IN0..IN3   physical sensor bank
        in  ctrl[2]        // IN4..IN5   operator controls
        out actuators[6]   // OUT0..OUT5  actuator bank
        out status[2]      // OUT6..OUT7  status LEDs
    }

    mem { ram 4096 words }

    regs {
        cloud_time : u32 = 0;          // cloud-side synchronized clock (cycles)
        edge_phase : u32 = 0;          // measured edge<->cloud phase delta
        deadline   : u32 = 0;          // actuation deadline of the last ACTOUT
        packets    : u32 = 0;          // packets exchanged
        crc_ok     : u8  = 0;          // last packet integrity verdict
        pkt_seed   : u32 = 0x6D2B79F5; // deterministic telemetry source
    }

    xins {
        SYNC rd cycles 2 energy 2
            "CLD.SYNC — align cloud_time with the machine cycle counter; rd receives the phase delta."
        {
            let now = cycle;
            edge_phase = now - cloud_time;
            cloud_time = now;
            rd = edge_phase;
        }

        PKTIN rd, rs cycles 3 energy 3
            "CLD.PKT.LD — burst-load a framed sensor packet: mark byte from slot rs, live IN0..IN3 nibble, 4-bit deterministic telemetry."
        {
            pkt_seed = pkt_seed * 1664525 + 1013904223;
            let live = pin_in[0] | (pin_in[1] << 1) | (pin_in[2] << 2) | (pin_in[3] << 3);
            let noise = (pkt_seed >>> 24) & 0x0F;
            let mark = 0xA0 | (rs & 0x0F);
            rd = (mark << 8) | (live << 4) | noise;
            crc_ok = 1;
            packets = packets + 1;
        }

        ACTOUT rs, rt cycles 2 energy 2
            "CLD.ACT.ST — drive the 6-bit actuator bank from pattern rt with deadline rs cycles from now."
        {
            deadline = cycle + rs;
            let i = 0;
            while (i < 6) {
                pin_out[i] = (rt >>> i) & 1;
                i = i + 1;
            }
            packets = packets + 1;
        }

        TELEM rd cycles 1 energy 1
            "CLD.TELEM.SNAP — pack a live snapshot: output pins in bits 16..23, cycle counter in bits 0..15."
        {
            let pins = 0;
            let i = 0;
            while (i < 8) {
                pins = pins | (pin_out[i] << i);
                i = i + 1;
            }
            rd = (pins << 16) | (cycle & 0xFFFF);
        }
    }

    // self-certification — the founder's CMIO ops, proven on every import
    vectors {
        SYNC   (0, 0)   => 0;
        PKTIN  (5, 0)   => 42243;
        PKTIN  (0, 0)   => 40963;
        TELEM  (0, 0)   => 0;
        ACTOUT (100, 42) => 0;
    }
}`;

/* -------------------------------------------------------------------------
 *  The GSL editor's default template — what every new user starts from.
 * ---------------------------------------------------------------------- */
export const GSL_TEMPLATE = `/* ─────────────────────────────────────────────────────────
   MYCHIP-1 — your first GSIC chip, in GSL.
   Edit anything, press COMPILE CHIP, then pick ★ MY CHIP
   in the Foundry toolbar and run any GASM program on it.
   ───────────────────────────────────────────────────────── */

chip MYCHIP-1 {
    version "0.1.0"
    vendor  "you"
    desc    "My first cloud chip — three custom instructions of my own."

    core AISC1

    pins {
        in  buttons[4]     // IN0..IN3
        out lamps[4]       // OUT0..OUT3
    }

    mem { ram 4096 words }

    regs {
        ops : u32 = 0;      // counts extension calls
    }

    xins {
        // slot 0 — double a value in one instruction
        DOUBLE rd, rs cycles 1 energy 1 "rd <- rs * 2" {
            rd = rs + rs;
            ops = ops + 1;
        }

        // slot 1 — swap the 16-bit halves of a word
        SWAPHL rd, rs cycles 1 energy 1 "rd <- (rs << 16) | (rs >>> 16)" {
            rd = (rs << 16) | (rs >>> 16);
            ops = ops + 1;
        }

        // slot 2 — rounded average of two values
        AVG rd, rs, rt cycles 2 energy 2 "rd <- (rs + rt + 1) >>> 1" {
            rd = (rs + rt + 1) >>> 1;
            ops = ops + 1;
        }
    }

    // self-certification — your proof, carried with your chip forever.
    // When someone imports your artifact anywhere, these run again.
    vectors {
        DOUBLE (21, 0)        => 42;
        SWAPHL (305419896, 0) => 1450709556;
        AVG    (3, 4)         => 4;
    }
}`;

/* -------------------------------------------------------------------------
 *  The registry the Foundry picks from.
 * ---------------------------------------------------------------------- */

export interface ChipEntry {
  id: string;
  /** Short label for the picker. */
  label: string;
  /** One-line note for the picker. */
  note: string;
  make: () => ChipDefinition;
}

function compileOrThrow(source: string): ChipDefinition {
  const r = compileGsl(source);
  if (!r.ok || !r.chip) {
    const first = r.errors[0];
    throw new Error(
      `Built-in GSL chip failed to compile (this is a bug): ${first ? `line ${first.line}: ${first.message}` : "unknown error"}`
    );
  }
  return r.chip;
}

const memo = new Map<string, ChipDefinition>();

function memoizedCompile(key: string, source: string): () => ChipDefinition {
  return () => {
    let chip = memo.get(key);
    if (!chip) {
      chip = compileOrThrow(source);
      memo.set(key, chip);
    }
    return chip;
  };
}

/* -------------------------------------------------------------------------
 *  MANAS-T1 — the AI accelerator extension pack (Iteration 15 "TENSOR").
 *  "Manas" = the mind. Four tensor micro-instructions, all pure int32:
 *    X0 QMUL   exact Q16.16 multiply (16-bit limb method, sign-corrected)
 *    X1 QMAC   saturating Q16.16 multiply-accumulate — the MAC unit
 *    X2 TACT   activation unit: RELU / TANH / SIGMOID (frozen polynomials)
 *    X3 QRAND  deterministic uniform [-0.5, 0.5) — weight initialisation
 *  Bit-exact twin of src/lib/gsic/tensor.ts — proven by the test suite.
 * ---------------------------------------------------------------------- */

/** Emit the GSL statement block computing OUT = qmul(A, B) (int32 limbs). */
function gslQmulBlock(a: string, b: string, out: string, p: string): string {
  return `            let ${p}a0 = ${a} & 0xFFFF;  let ${p}a1 = ${a} >>> 16;
            let ${p}b0 = ${b} & 0xFFFF;  let ${p}b1 = ${b} >>> 16;
            let ${p}p00 = ${p}a0 * ${p}b0;  let ${p}p01 = ${p}a0 * ${p}b1;
            let ${p}p10 = ${p}a1 * ${p}b0;  let ${p}p11 = ${p}a1 * ${p}b1;
            let ${p}cy = 0;
            if (((${p}p01 & 0xFFFF) + (${p}p10 & 0xFFFF)) >= 65536) { ${p}cy = 1; }
            let ${p}sLo = (${p}p01 + ${p}p10) & 0xFFFF;
            let ${p}sHi = (${p}p01 >>> 16) + (${p}p10 >>> 16) + ${p}cy;
            let ${p}t = (${p}p11 << 16) + (${p}sHi << 16) + ${p}sLo + (${p}p00 >>> 16);
            // (shifts bind looser than + in C precedence — parens above are load-bearing)
            let ${p}na = 0;  let ${p}nb = 0;
            if (${a} < 0) { ${p}na = 1; }
            if (${b} < 0) { ${p}nb = 1; }
            let ${p}corr = (${p}na * (${b} & 0xFFFF) + ${p}nb * (${a} & 0xFFFF)) & 0xFFFF;
            let ${out} = ${p}t - (${p}corr << 16);`;
}

const _QMUL_BODY = gslQmulBlock("rs", "rt", "prod", "q1_");
const _QMAC_BODY = gslQmulBlock("rs", "rt", "prod", "q2_");
const _TACT_Q1 = gslQmulBlock("aa", "aa", "tt", "t1_");
const _TACT_Q2 = gslQmulBlock("tt", "tt", "tt2", "t2_");
const _TACT_Q3 = gslQmulBlock("cb", "tt", "gbt", "t3_");
const _TACT_Q4 = gslQmulBlock("cc", "tt2", "gct", "t4_");
const _TACT_Q5 = gslQmulBlock("aa", "gg", "prod5", "t5_");

export const GSL_SOURCE_MANAS = `/*
 * MANAS-T1 — the AI accelerator extension pack.
 * "Manas" = the mind (Sanskrit). Neural networks on PURE INTEGERS:
 * Q16.16 fixed point, exact multiplies, frozen activations — the same
 * bits in the browser, on the chip, in Verilog. Forever.
 *
 *   X0 QMUL   rd <- qmul16(rs, rt)            exact Q16.16 product
 *   X1 QMAC   rd <- sat(rd + qmul16(rs, rt))  the saturating MAC unit
 *   X2 TACT   rd <- act[rt&3](rs)             RELU=0 TANH=1 SIGMOID=2
 *   X3 QRAND  rd <- uniform[-0.5, 0.5)        deterministic weight init
 */
chip MANAS-T1 {
    version "1.0.0"
    vendor  "GSIC Community"
    desc    "The tensor mind — AI accelerator extension pack. Q16.16 fixed-point multiply, saturating MAC, frozen polynomial activations (tanh/sigmoid/relu) and a deterministic uniform generator: neural inference and training as four instructions, all pure integers, all bit-exact with the MANAS-1 golden model."

    core AISC1

    pins {
        in  host[8]      // IN0..IN7   host / sensor side-channel
        out class[3]     // OUT0..OUT2 one-hot classification answer
        out status[5]    // OUT3..OUT7 run / trained / fault flags
    }

    mem { ram 16384 words }

    regs {
        prng : u32 = 0x6D2B79F5;   // frozen QRAND sequence state (== TS initSeeded)
    }

    xins {
        QMUL rd, rs, rt cycles 2 energy 2
            "Exact Q16.16 multiply: rd <- floor((rs·rt)/2^16) over the full signed 64-bit product, int32 limbs only — bit-exact with the golden model (BigInt-proven)."
        {
${_QMUL_BODY}
            rd = prod;
        }

        QMAC rd, rs, rt cycles 2 energy 2
            "Saturating Q16.16 multiply-accumulate: rd <- sat(rd + qmul16(rs, rt)). The MAC unit of every MANAS network — overflow clamps, never wraps."
        {
${_QMAC_BODY}
            let sum = rd + prod;
            if (rd >= 0 && prod >= 0 && sum < 0) { rd = 2147483647; }
            else {
                if (rd < 0 && prod < 0 && sum >= 0) { rd = -2147483648; }
                else { rd = sum; }
            }
        }

        TACT rd, rs, rt cycles 3 energy 3
            "Activation unit: rd <- act[rt&3](rs). 0=RELU (exact), 1=TANH, 2=SIGMOID. Piecewise-quadratic in x^2, coefficients frozen at build time — no lookup tables, the chip is self-contained (tanh max error 0.0028)."
        {
            let f = rt & 3;
            if (f == 0) {
                rd = rs > 0 ? rs : 0;
            } else {
                let xx = rs;
                if (f == 2) { xx = rs >> 1; }        // sigmoid folds to tanh(x/2)
                let aa = xx < 0 ? 0 - xx : xx;
                let yy = 0;
                if (aa >= 245760) {
                    yy = 65536;                       // |x| >= 3.75 clamps to 1
                } else {
                    // segment select — monotone tightening, 7 segments
                    let sgm = 6;
                    if (aa < 216269) { sgm = 5; }
                    if (aa < 176947) { sgm = 4; }
                    if (aa < 137626) { sgm = 3; }
                    if (aa < 98304)  { sgm = 2; }
                    if (aa < 62259)  { sgm = 1; }
                    if (aa < 32768)  { sgm = 0; }
                    // frozen coefficients g(t) = A + B·t + C·t^2
                    let ca = 34460;  let cb = -1817;  let cc = 43;
                    if (sgm == 5) { ca = 39856;  cb = -2839;  cc = 92; }
                    if (sgm == 4) { ca = 47455;  cb = -4967;  cc = 242; }
                    if (sgm == 3) { ca = 56023;  cb = -8942;  cc = 707; }
                    if (sgm == 2) { ca = 62769;  cb = -14930; cc = 2061; }
                    if (sgm == 1) { ca = 65260;  cb = -20021; cc = 4746; }
                    if (sgm == 0) { ca = 65535;  cb = -21757; cc = 7648; }
                    // g(t) with t = aa^2 — five exact Q16.16 multiplies
${_TACT_Q1}
${_TACT_Q2}
${_TACT_Q3}
${_TACT_Q4}
                    let gg = ca + gbt + gct;
${_TACT_Q5}
                    yy = prod5;
                }
                if (xx < 0) { yy = 0 - yy; }
                if (f == 2) { yy = 32768 + (yy >> 1); }   // 0.5 + 0.5·tanh
                rd = yy;
            }
        }

        QRAND rd, rs, rt cycles 2 energy 2
            "Deterministic uniform in [-0.5, 0.5) Q16.16 — the frozen LCG. The exact initSeeded() sequence of the golden model: on-chip weight initialisation is bit-reproducible."
        {
            prng = prng * 1664525 + 1013904223;
            rd = ((prng >>> 16) & 0xFFFF) - 32768;
        }
    }

    // self-certification — the silicon proves itself on every import
    vectors {
        QMUL  (131072, 196608)   => 393216;
        QMUL  (1, -1)            => -1;
        QMUL  (-65536, 65536)    => -65536;
        QMUL  (12345, -6789)     => -1279;
        QMUL  (2147483647, 3)    => 98303;
        QMAC  (131072, 196608)   => 393216;
        QMAC  (2147483647, 65536) => 2147483647;
        QMAC  (-65536, -65536)  => 65536;
        TACT  (0, 0)             => 0;
        TACT  (-65536, 0)        => 0;
        TACT  (65536, 0)         => 65536;
        TACT  (65536, 1)         => 49900;
        TACT  (-131072, 1)       => -63134;
        TACT  (0, 1)             => 0;
        TACT  (98304, 1)         => 59223;
        TACT  (65536, 2)         => 47905;
        TACT  (-131072, 2)       => 7818;
        QRAND (0, 0)             => -31960;
    }
}`;

export const CHIP_ENTRIES: ChipEntry[] = [
  {
    id: "pragati",
    label: "PRAGATI-G1",
    note: "Reference chip — frozen TypeScript definition (Iteration 1)",
    make: () => pragatiG1(),
  },
  {
    id: "pragati-gsl",
    label: "PRAGATI-GSL",
    note: "The reference chip re-expressed in GSL — bit-exact twin",
    make: memoizedCompile("pragati-gsl", GSL_SOURCE_PRAGATI),
  },
  {
    id: "aryabhata",
    label: "ARYABHATA-G1",
    note: "Math accelerator: MULH · SQRT · POPC · CLZ · BSWAP",
    make: memoizedCompile("aryabhata", GSL_SOURCE_ARYABHATA),
  },
  {
    id: "gagan",
    label: "GAGAN-C1",
    note: "Cloud-mapped I/O: SYNC · PKTIN · ACTOUT · TELEM",
    make: memoizedCompile("gagan", GSL_SOURCE_GAGAN),
  },
  {
    id: "manas",
    label: "MANAS-T1",
    note: "Tensor mind: QMUL · QMAC · TACT · QRAND (Iteration 15)",
    make: memoizedCompile("manas", GSL_SOURCE_MANAS),
  },
];

export function getBuiltinChip(id: string): ChipDefinition {
  const entry = CHIP_ENTRIES.find((e) => e.id === id);
  if (!entry) return pragatiG1();
  return entry.make();
}
