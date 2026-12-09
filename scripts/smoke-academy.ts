/** Academy curriculum verification: solutions pass, starters don't. */
import { COURSES, verifyAllCourses, gradeLab } from "../src/lib/gsic/academy";

const v = verifyAllCourses();
for (const c of v.perCourse) {
  console.log(`\n=== ${c.id} ${c.ok ? "OK" : "FAIL"} ===`);
  for (const lab of c.v.labs) {
    if (!lab.passed) console.log(`  ✗ SOLUTION FAILS: ${lab.lessonId} — ${lab.failures.join("; ")}`);
    else console.log(`  ✓ solution passes: ${lab.lessonId}`);
  }
  for (const s of c.v.starterHonest) {
    if (s.triviallyPasses) console.log(`  ✗ STARTER IS A FREE PASS: ${s.lessonId}`);
  }
}
// extra: show detailed criteria for any failing solution
for (const course of COURSES) {
  for (const l of course.lessons) {
    const g = gradeLab(l.lab, l.lab.solution);
    if (!g.ok) {
      console.log(`\n--- ${l.id} (${l.lab.kind}) ---`);
      console.log(g.compileError ?? "");
      for (const c of g.criteria) console.log(`  ${c.pass ? "✓" : "✗"} ${c.label} — ${c.detail}`);
    }
  }
}
console.log(v.ok ? "\nALL COURSES SELF-CERTIFY" : "\nCOURSES FAIL SELF-CERTIFICATION");
