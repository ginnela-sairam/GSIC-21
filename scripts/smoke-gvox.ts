/** quick GVox smoke test */
import { parseVox, scaffoldVox, narrateVox, voiceHash, speakChip, canonicalIntent } from "../src/lib/gsic/gvox";
import { GVOX_SAMPLES } from "../src/lib/gsic/gvox-samples";
import { assemble } from "../src/lib/gsic/assembler";
import { Machine } from "../src/lib/gsic/simulator";

let bad = 0;

// 1. every sample speaks into existence + probe runs + expectations hold
for (const s of GVOX_SAMPLES) {
  const r = speakChip(s.voice);
  if (!r.ok || !r.chip) {
    console.log(`✗ ${s.id}: speak failed`, r.errors, r.gslErrors);
    bad++;
    continue;
  }
  const asm = assemble(s.probe, r.chip.extNames);
  if (!asm.ok) {
    console.log(`✗ ${s.id}: probe does not assemble:`, asm.errors?.[0]?.message);
    bad++;
    continue;
  }
  const m = new Machine(r.chip);
  m.load(asm.image, asm.entryAddr);
  const run = m.runBatch(100_000);
  const ok = run.exitCode === s.expect.exit && JSON.stringify(m.tx) === JSON.stringify(s.expect.tx);
  console.log(`${ok ? "✓" : "✗"} ${s.id}: exit=${run.exitCode} tx=[${m.tx}] hash=${voiceHash(r.intent!).slice(0, 10)}`);
  if (!ok) bad++;

  // 2. narrator twin proof
  const voice2 = narrateVox(r.intent!);
  const p2 = parseVox(voice2);
  if (!p2.ok || !p2.intent) {
    console.log(`✗ ${s.id}: narrator roundtrip parse failed`, p2.errors);
    bad++;
  } else if (canonicalIntent(p2.intent) !== canonicalIntent(r.intent!)) {
    console.log(`✗ ${s.id}: narrator roundtrip intent differs`);
    console.log("A:", canonicalIntent(r.intent!));
    console.log("B:", canonicalIntent(p2.intent));
    bad++;
  }
}

// 3. determinism: same voice, same hash, same GSL
const a = speakChip(GVOX_SAMPLES[0].voice);
const b = speakChip(GVOX_SAMPLES[0].voice);
console.log(a.hash === b.hash && a.gsl === b.gsl ? "✓ determinism" : "✗ determinism");

// 4. error paths
const e1 = parseVox("8 input pins called leds\n");
console.log(e1.errors[0]?.code === "GV-E01" ? "✓ GV-E01" : `✗ GV-E01 got ${e1.errors[0]?.code}`);
const e2 = parseVox("a chip called lowercase\n");
console.log(e2.errors[0]?.code === "GV-E02" ? "✓ GV-E02" : `✗ GV-E02 got ${e2.errors[0]?.code}`);
const e3 = parseVox("a chip called FOO-1\nsomething wonderful\n");
console.log(e3.errors[0]?.code === "GV-E04" ? "✓ GV-E04" : `✗ GV-E04 got ${e3.errors[0]?.code}`);
const e4 = parseVox("a chip called FOO-1\n100 words of memory\n");
console.log(e4.errors[0]?.code === "GV-E07" ? "✓ GV-E07" : `✗ GV-E07 got ${e4.errors[0]?.code}`);

console.log(bad === 0 ? "ALL GOOD" : `${bad} FAILURES`);
