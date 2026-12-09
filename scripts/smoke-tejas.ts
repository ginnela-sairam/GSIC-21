/**
 * GSIC-21 · Iteration 5 smoke test — GFlow → TEJAS fabric → benchmarks.
 * (Full verification suite comes later; this is the early wiring check.)
 */
import { compileGFlow, GFLOW_KERNELS } from "../src/lib/gsic/gflow";
import { TejasFabric, tejasAttestation } from "../src/lib/gsic/tejas";
import { runAllBenchmarks } from "../src/lib/gsic/bench";

let failures = 0;
const check = (name: string, cond: boolean, detail?: string) => {
  if (cond) console.log(`  ✓ ${name}`);
  else { failures++; console.error(`  ✗ ${name}${detail ? " — " + detail : ""}`); }
};

console.log("== GFlow compile checks ==");
for (const k of GFLOW_KERNELS) {
  const r = compileGFlow(k.code);
  check(
    `compile ${k.id}`,
    r.ok && !!r.config,
    r.ok ? undefined : `line ${r.errors[0]?.line}: ${r.errors[0]?.message}`,
  );
  if (r.ok && r.config) {
    console.log(
      `    ${k.id}: ${r.config.waves.length} waves, ` +
      `${r.stats?.peAssigns} PE-assigns, ${r.stats?.firings} firings, ` +
      `${r.stats?.chains} chains, ${r.stats?.wbSlots} wb slots`,
    );
    const maxPes = Math.max(...r.config.waves.map((w) => w.pes.length));
    check(`  ${k.id} fits 4x8 grid (max ${maxPes} PE/wave)`, maxPes <= 32);
  }
}

console.log("\n== Fabric determinism (dot8) ==");
{
  const src = GFLOW_KERNELS.find((k) => k.id === "dot8")!.code;
  const r = compileGFlow(src);
  if (r.ok && r.config) {
    const a = [3, -1, 4, -1, 5, -9, 2, 6];
    const b = [2, 7, 1, -8, 2, 8, -4, 5];
    const f1 = new TejasFabric(r.config);
    f1.loadStreams(a, b);
    const rep1 = f1.run();
    const f2 = new TejasFabric(r.config);
    f2.loadStreams(a, b);
    const rep2 = f2.run();
    let exp = 0;
    for (let i = 0; i < 8; i++) exp += a[i] * b[i];
    check(`dot8 KAT (expect ${exp})`, rep1.out[0] === exp, `got ${rep1.out[0]}`);
    check("dot8 determinism", tejasAttestation(rep1) === tejasAttestation(rep2));
    console.log(
      `    dot8: compute ${rep1.computeCycles}c, dma ${rep1.dmaCycles}c, ` +
      `total ${rep1.cycles}c, ${rep1.energy}nJ, waves ${rep1.waveStats.map((w) => w.latency).join("+")}`,
    );
  }
}

console.log("\n== Benchmarks (GPU end-card table) ==");
for (const b of runAllBenchmarks()) {
  check(`${b.id} KAT`, b.katPass, b.error ?? "outputs mismatch");
  check(`${b.id} determinism`, b.determinismPass);
  console.log(
    `    ${b.id}: scalar ${b.scalarCycles}c/${b.scalarEnergy}nJ vs ` +
    `fabric ${b.fabricCycles}c (compute ${b.fabricComputeCycles} + dma ${b.fabricDmaCycles})/${b.fabricEnergy}nJ` +
    ` → speedup ×${b.speedup.toFixed(1)} (compute ×${b.computeSpeedup.toFixed(1)}), energy ×${b.energyRatio.toFixed(1)}`,
  );
  check(`${b.id} speedup > 1`, b.speedup > 1);
}

console.log(failures === 0 ? "\nALL SMOKE CHECKS PASSED" : `\n${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
