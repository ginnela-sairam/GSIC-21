/** Quick GTest smoke — compile + run the samples, print the shape of results. */
import { runGtest, GTEST_SAMPLES } from "../src/lib/gsic/gtest";

for (const s of GTEST_SAMPLES) {
  console.log(`\n=== ${s.name} ===`);
  const r = runGtest(s.code);
  console.log("compiled:", r.compiled, "ok:", r.ok);
  if (!r.compiled) console.log("errors:", JSON.stringify(r.errors, null, 2));
  for (const t of r.tests) {
    console.log(` ${t.pass ? "PASS" : "FAIL"} [${t.kind}] ${t.name} cases=${t.ran} failedAt=${t.failedAt} cycle=${t.cycle} nJ=${t.energy} state=${t.state}`);
    if (t.runtimeError) console.log("   runtime:", t.runtimeError);
    for (const o of t.outcomes) {
      if (!o.pass) console.log(`   line ${o.line}: ${o.text} — ${o.detail}`);
    }
  }
  if (r.compiled) {
    console.log("coverage:", JSON.stringify({
      mnemonics: `${r.coverage.mnemonicKinds}/${r.coverage.isaTotal}`,
      words: `${r.coverage.wordsExecuted}/${r.coverage.wordsTotal}`,
      asmLines: `${r.coverage.asmLinesCovered}/${r.coverage.asmLinesTotal}`,
      gs: r.coverage.gs ? `${r.coverage.gs.covered}/${r.coverage.gs.total} missing=${r.coverage.gs.missing}` : null,
    }));
    console.log("determinism:", r.determinism?.proven, "-", r.determinism?.detail);
    console.log("top:", r.coverage.byMnemonic.slice(0, 3).map((m) => `${m.mnemonic}(${m.count})`).join(" "));
  }
}

// negative: a deliberately failing expect
console.log("\n=== failing case ===");
const bad = runGtest(`subject gasm
  LDI R1, 5
  HALT 0
end

test "five"
  run
  expect R1 == 6
  expect cycles <= 3
end
`);
console.log("ok:", bad.ok, "failed:", bad.totals.failed);
for (const o of bad.tests[0].outcomes) console.log(" ", o.pass ? "✓" : "✗", o.text, "—", o.detail);
