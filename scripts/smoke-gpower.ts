/** Quick GPower smoke — analyze the samples, print the reports. */
import { runGpower, GPOWER_SAMPLES } from "../src/lib/gsic/gpower";

for (const s of GPOWER_SAMPLES) {
  console.log(`\n=== ${s.name} ===`);
  const r = runGpower(s.code);
  console.log("compiled:", r.compiled, "ok:", r.ok);
  if (!r.compiled) { console.log(JSON.stringify(r.errors, null, 2)); continue; }
  console.log("subject:", r.subjectLabel, "on", r.chipName);
  console.log("totals:", JSON.stringify(r.totals));
  console.log("green:", r.green.cls, "→ potential", r.green.potentialCls, "| idle", r.green.idlePct + "%", "| certified:", r.green.certified, "-", r.green.note);
  for (const b of r.budgets) console.log(`  budget ${b.kind} <= ${b.limit}: ${b.pass ? "PASS" : "FAIL"} (actual ${b.actual}, margin ${b.margin})`);
  console.log("categories:", r.byCategory.map((c) => `${c.category.split(" ")[0]} ${c.nJ}nJ ${c.pctEnergy}%`).join(" · "));
  console.log("hot:", r.hot.slice(0, 3).map((h) => `@${h.addr}${h.gsLine ? "/gs" + h.gsLine : ""} x${h.count} ${h.text}`).join(" | "));
  for (const l of r.idle) {
    console.log(`  idle loop ${l.label ?? "@" + l.from}-${l.to}: ${l.iterations} iters, ${l.cycles} cycles, ${l.nJ} nJ → SLEEP ${l.sleepCycles} saves ${l.savedNJ} nJ (${l.savedPct}%)`);
  }
}
