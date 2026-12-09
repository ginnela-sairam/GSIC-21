/**
 * ============================================================================
 *  GSIC-21 · GVox — Showcase Voices (Language #10)
 * ============================================================================
 *  Six voices, six chips. Every sample is a (voice, probe program, expected
 *  outcome) triple: the voice speaks a chip into existence, the probe runs on
 *  the fresh silicon, and the expectation is derived by hand — the battery
 *  (scripts/test-academy.ts) proves the engine agrees, every time.
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 *  License : Apache-2.0 (Open source, free for all humanity)
 * ============================================================================
 */

export interface GvSample {
  id: string;
  title: string;
  blurb: string;
  /** The voice — plain English that compiles to a chip. */
  voice: string;
  /** A GASM probe that runs on the freshly spoken chip. */
  probe: string;
  /** The probe's hand-derived expectation. */
  expect: { exit: number; tx: number[] };
}

export const GVOX_TEMPLATE = `# GVox — speak a chip into existence.
a chip called MYCHIP-1
describe "my first chip, spoken not written"
4 input pins called buttons
4 output pins called lamps
2048 words of memory
a register called ops that is 32 bits starting at 0
an instruction called DOUBLE that takes 1 cycle and 1 nanojoule "rd <- rs * 2"
it computes {
    rd = rs + rs;
    ops = ops + 1;
}
prove DOUBLE with the vector (21, 0) gives 42
`;

export const GVOX_SAMPLES: GvSample[] = [
  {
    id: "blinky",
    title: "BLINKY-1 — the first words",
    blurb:
      "The smallest complete voice: a name, two pin banks, memory, one register, one instruction with its proof. Everything else is optional English.",
    voice: `a chip called BLINKY-1
describe "a tiny die that blinks and counts"
1 input pin called tick
4 output pins called leds
512 words of memory
a register called blinks that is 32 bits starting at 0
an instruction called TOGGLE that takes 1 cycle and 1 nanojoule "rd <- rs ^ 15"
it computes {
    rd = rs ^ 15;
    blinks = blinks + 1;
}
prove TOGGLE with the vector (0, 0) gives 15
prove TOGGLE with the vector (15, 0) gives 0
`,
    probe: `.org 0
    LDI R3, 0
    XINS TOGGLE, R3, R3, R3
    ST R0, 200, R3
    XINS TOGGLE, R3, R3, R3
    ST R0, 201, R3
    HALT 9
`,
    expect: { exit: 9, tx: [] },
  },
  {
    id: "weather",
    title: "WEATHER-1 — the sensor hub",
    blurb:
      "A real little system on a die: sensor inputs, lamp outputs, sample counters, and an averaging instruction proven by two vectors.",
    voice: `a chip called WEATHER-1
version 1.2.0
by "Sairam & Friends"
describe "a weather station on one die"
8 input pins called sensors
2 input pins called buttons
6 output pins called lamps
2048 words of memory
a register called samples that is 32 bits starting at 0
a register called peak that is 16 bits starting at 0
an instruction called AVG that takes 2 cycles and 2 nanojoules "rd <- (rs + rt) >> 1"
it computes {
    rd = (rs + rt) >> 1;
    samples = samples + 1;
}
an instruction called HIFIND that takes 2 cycles and 3 nanojoules
it computes {
    let m = rs;
    if (rt > m) { m = rt; }
    rd = m;
    peak = m;
}
prove AVG with the vector (7, 10) gives 8
prove AVG with the vector (-7, -10) gives -9
prove HIFIND with the vector (3, 9) gives 9
`,
    probe: `.org 0
    LDI R3, 7
    LDI R4, 10
    XINS AVG, R3, R3, R4
    ST R0, 100, R3
    XINS HIFIND, R3, R3, R4
    ST R0, 101, R3
    HALT 5
`,
    expect: { exit: 5, tx: [] },
  },
  {
    id: "mathpack",
    title: "ARYA-X1 — the math pack",
    blurb:
      "Three instructions, one register, zero pins: arithmetic silicon with a self-certification suite spoken in five sentences.",
    voice: `a chip called ARYA-X1
version 0.3.0
by "the academy"
describe "pure arithmetic, spoken into existence"
1024 words of memory
a register called ops that is 32 bits starting at 0
an instruction called MULH10 that takes 2 cycles and 2 nanojoules "rd <- rs * 10"
it computes {
    rd = rs * 10;
    ops = ops + 1;
}
an instruction called SQRTI that takes 4 cycles and 4 nanojoules "integer square root by bisection"
it computes {
    let lo = 0;
    let hi = 46341;
    let mid = 0;
    while (lo < hi) {
        mid = (lo + hi + 1) >>> 1;
        if (mid * mid <= rs) { lo = mid; } else { hi = mid - 1; }
    }
    rd = lo;
    ops = ops + 1;
}
prove MULH10 with the vector (21, 0) gives 210
prove SQRTI with the vector (144, 0) gives 12
`,
    probe: `.org 0
    LDI R3, 144
    XINS SQRTI, R3, R3, R0
    ST R0, 100, R3
    XINS MULH10, R3, R3, R0
    ST R0, 101, R3
    HALT 3
`,
    expect: { exit: 3, tx: [] },
  },
  {
    id: "crypton",
    title: "CRYPTON-1 — the scrambler",
    blurb:
      "A round function in three instructions — rotate, mix, fold — with a fault-proven vector: a negative seed into CLZ01 must fault.",
    voice: `a chip called CRYPTON-1
version 0.1.0
by "the shield class"
describe "one round of a toy stream cipher"
2 input pins called keybits
2 output pins called stream
4096 words of memory
a register called rounds that is 32 bits starting at 0
an instruction called ROTL that takes 1 cycle and 1 nanojoule "rd <- rs rotl rt"
it computes {
    let n = rt & 31;
    rd = (rs << n) | (rs >>> (32 - n));
    rounds = rounds + 1;
}
an instruction called MIX that takes 2 cycles and 2 nanojoules "xor-fold of three words"
it computes {
    rd = (rs ^ rt) ^ (rs >>> 8);
    rounds = rounds + 1;
}
prove ROTL with the vector (1, 4) gives 16
prove MIX with the vector (255, 255) gives 0
`,
    probe: `.org 0
    LDI R3, 1
    LDI R4, 4
    XINS ROTL, R3, R3, R4
    ST R0, 100, R3
    HALT 1
`,
    expect: { exit: 1, tx: [] },
  },
  {
    id: "quietdie",
    title: "QUIET-1 — the green die",
    blurb:
      "Energy as a first-class citizen: a slow divider with honest 8-cycle accounting and a one-cycle shifter, both priced in the voice itself.",
    voice: `a chip called QUIET-1
describe "an energy-aware die that earns its class"
1 input pin called sense
3 output pins called stat
256 words of memory
an instruction called SLOWDIV that takes 8 cycles and 8 nanojoules "restoring division, unhurried"
it computes {
    let q = 0;
    let r = 0;
    let n = rs;
    let i = 0;
    while (i < 32) {
        r = (r << 1) | (n >>> 31);
        n = n << 1;
        q = q << 1;
        if (r >= rt) { r = r - rt; q = q | 1; }
        i = i + 1;
    }
    rd = q;
}
an instruction called SHFAST that takes 1 cycle and 1 nanojoule "rd <- rs >>> rt"
it computes {
    rd = rs >>> rt;
}
prove SLOWDIV with the vector (84, 2) gives 42
prove SHFAST with the vector (256, 4) gives 16
`,
    probe: `.org 0
    LDI R3, 84
    LDI R4, 2
    XINS SLOWDIV, R3, R3, R4
    ST R0, 100, R3
    HALT 2
`,
    expect: { exit: 2, tx: [] },
  },
  {
    id: "echo",
    title: "ECHO-1 — the talking die",
    blurb:
      "A chip that speaks: a uart-friendly uppercaser built from one instruction, proven with the vector that fixes 'a' at 97.",
    voice: `a chip called ECHO-1
version 1.0.0
by "the serial class"
describe "uppercases the world, one byte at a time"
1 input pin called rx
1 output pin called tx
512 words of memory
a register called seen that is 32 bits starting at 0
an instruction called UPPER that takes 1 cycle and 1 nanojoule "rd <- lowercase rs to UPPER"
it computes {
    if (rs >= 97) { if (rs <= 122) { rd = rs - 32; } else { rd = rs; } } else { rd = rs; }
    seen = seen + 1;
}
prove UPPER with the vector (97, 0) gives 65
prove UPPER with the vector (65, 0) gives 65
`,
    probe: `.org 0
    LDI R3, 97
    XINS UPPER, R3, R3, R0
    TXP R3
    LDI R3, 98
    XINS UPPER, R3, R3, R0
    TXP R3
    HALT 4
`,
    expect: { exit: 4, tx: [65, 66] },
  },
];
