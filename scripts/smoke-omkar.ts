import {
  OMKAR_CLASSES, universalTwin, runProgram, describeGraph, chipHashOf, parseGraphJson, serializeGraph,
  graphFromProfile, OmkMachine,
} from "../src/lib/gsic/omkar";
import { OMKAR_PROGRAMS, parSumSource, parSumExpected, sieveSource } from "../src/lib/gsic/omkar-programs";
import { SYSTEM_PROFILES } from "../src/lib/gsic/profiles";

console.log("classes:", OMKAR_CLASSES.map((c) => `${c.id}:${chipHashOf(c).slice(0, 8)}`).join(" "));
for (const p of OMKAR_PROGRAMS) {
  const t0 = Date.now();
  const rep = universalTwin(p);
  console.log(`\n${p.id}: supported ${rep.supported} same ${rep.same} allSame=${rep.allSame} expected=${rep.expected} (${Date.now() - t0} ms)`);
  for (const r of rep.rows) {
    console.log(`  ${r.classId.padEnd(10)} ${r.verdict.padEnd(10)} ticks=${String(r.ticks).padStart(6)} E=${String(r.energy).padStart(9)} idle=${String(r.idleEnergy).padStart(8)} cores=${r.coreCount} ${r.resultHash} ${r.note}`);
  }
}
console.log("\nsample par-sum source:\n", parSumSource(describeGraph(OMKAR_CLASSES[0])).slice(0, 600));
