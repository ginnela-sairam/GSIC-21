/** Quick GScript smoke — thrown away once test-gscript.ts exists. */
import { buildGscript, GSCRIPT_SAMPLES } from "../src/lib/gsic/gscript";
import { Machine } from "../src/lib/gsic/simulator";
import { pragatiG1 } from "../src/lib/gsic/isa-spec";

function run(source: string, maxCycles = 200000): { out: string; exit: number | null; state: string; fault: string | null; cycle: number; ereg: number } {
  const b = buildGscript(source);
  if (!b.ok || !b.asm?.ok) {
    const asmErrs = b.asm ? b.asm.errors.map((e) => `${e.line}:${e.message}`) : [];
    return { out: `COMPILE FAIL: ${JSON.stringify(b.errors)} ASM: ${JSON.stringify(asmErrs)}`, exit: null, state: "compile", fault: null, cycle: 0, ereg: 0 };
  }
  const m = new Machine(pragatiG1());
  m.load(b.asm.image, b.asm.entryAddr);
  let out = "";
  const t0 = Date.now();
  while (m.state === "running" && m.cycle < maxCycles && Date.now() - t0 < 10000) {
    m.runBatch(5000);
    out += String.fromCharCode(...m.drainTx());
  }
  return {
    out,
    exit: m.exitCode,
    state: m.state,
    fault: m.fault,
    cycle: m.cycle,
    ereg: m.ereg,
  };
}

// 1. hello sample
const hello = GSCRIPT_SAMPLES[0];
console.log("=== hello ===");
const r1 = run(hello.code);
console.log(r1.out);
console.log("state:", r1.state, "exit:", r1.exit, "cycle:", r1.cycle);

// 2. fib sample
console.log("=== fib ===");
const r2 = run(GSCRIPT_SAMPLES[1].code);
console.log(r2.out);
console.log("state:", r2.state, "exit:", r2.exit, "cycle:", r2.cycle);

// 3. sieve sample
console.log("=== sieve ===");
const r3 = run(GSCRIPT_SAMPLES[2].code);
console.log(r3.out);
console.log("state:", r3.state, "exit:", r3.exit, "cycle:", r3.cycle);

// 4. determinism
console.log("=== determinism ===");
const r4 = run(GSCRIPT_SAMPLES[6].code);
console.log(r4.out);
console.log("state:", r4.state, "exit:", r4.exit, "cycle:", r4.cycle);

// 5. semantics probes
console.log("=== semantics ===");
const r5 = run(`
print(-7 // 2, -7 % 2, 7 // -2, 7 % -2)
print(-5 >> 1, -5 << 1, ~5, not 0, not 3, 1 and 2, 0 or 7)
print(2 ** 10, 3 ** 0, 2 ** -3, 10 ** 9)
print(min(-3, 4), max(-3, 4), abs(-9), abs(9))
print(0x7FFFFFFF + 1)
x = 5
x += 3
x *= 2
print(x)
`);
console.log(r5.out);
console.log("state:", r5.state, "exit:", r5.exit);

// 6. array oob
console.log("=== oob ===");
const r6 = run(`
array t[4] = 10, 20, 30, 40
print(t[0], t[3])
i = 0
while i < 4:
    print(t[i])
    i += 1
print(t[99])
`);
console.log(r6.out);
console.log("state:", r6.state, "exit:", r6.exit);

// 7. blinky a bit (no sleep wait — just check it runs)
console.log("=== blinky (1000 cycles) ===");
const r7 = run(GSCRIPT_SAMPLES[4].code, 2000);
console.log("state:", r7.state, "cycle:", r7.cycle, "ereg:", r7.ereg);

// 8. show generated GASM of hello
console.log("=== generated GASM (hello) ===");
const b = buildGscript(hello.code);
if (b.ok) console.log(b.gasm);
