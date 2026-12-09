#!/usr/bin/env bun
/**
 * ============================================================================
 *  GSIC-21 University & GitHub Classroom Autograder (`academy-pack/grade.ts`)
 * ============================================================================
 *  Deterministic autograder for all 18 self-certifying GSIC-21 Academy labs
 *  across 3 semester courses:
 *    - GSIC-101: Foundations of Silicon (6 labs)
 *    - GSIC-201: Systems & Custom Extensions (6 labs)
 *    - GSIC-301: Spoken & Autonomous Silicon (6 labs)
 *
 *  Usage:
 *    bun academy-pack/grade.ts                # Verify all 18 reference labs + transcript ledger
 *    bun academy-pack/grade.ts --lab <id>     # Grade a single lab by ID
 *    bun academy-pack/grade.ts --json         # Emit GitHub Classroom JSON score report
 * ============================================================================
 */

import {
  COURSES,
  gradeLab,
  verifyAllCourses,
  freshProgress,
  recordProgress,
  courseCompletion,
} from "../src/lib/gsic/academy";

const args = process.argv.slice(2);
const jsonFlag = args.includes("--json");
const labIdx = args.indexOf("--lab");
const targetLabId = labIdx >= 0 ? args[labIdx + 1] : null;

interface ClassroomLabReport {
  courseCode: string;
  courseId: string;
  lessonId: string;
  labId: string;
  title: string;
  kind: string;
  passed: boolean;
  score: number;
  cycles: number;
  energyNj: number;
  labHash: string;
}

const labReports: ClassroomLabReport[] = [];
let totalLabs = 0;
let passedLabs = 0;

for (const course of COURSES) {
  for (const lesson of course.lessons) {
    const lab = lesson.lab;
    if (targetLabId && lab.id !== targetLabId && lesson.id !== targetLabId) {
      continue;
    }
    totalLabs++;
    const res = gradeLab(lab, lab.solution);
    if (res.ok) passedLabs++;
    labReports.push({
      courseCode: course.code,
      courseId: course.id,
      lessonId: lesson.id,
      labId: lab.id,
      title: lab.title,
      kind: lab.kind,
      passed: res.ok,
      score: res.score,
      cycles: res.cycles,
      energyNj: res.energy,
      labHash: res.labHash,
    });
  }
}

const courseVerification = verifyAllCourses();
const fullTranscripts = COURSES.map((c) => {
  let prog = freshProgress(c);
  for (const l of c.lessons) {
    prog = recordProgress(c, prog, l.id, gradeLab(l.lab, l.lab.solution));
  }
  const completedCount = prog.lessons.filter((x) => x.passed).length;
  return {
    courseId: c.id,
    completed: completedCount,
    total: prog.lessons.length,
    certified: courseCompletion(prog) === 1,
    transcriptHash: prog.transcriptHash,
  };
});

const allPassed = passedLabs === totalLabs && totalLabs > 0 && courseVerification.ok;

if (jsonFlag) {
  console.log(
    JSON.stringify(
      {
        framework: "GSIC-21 GitHub Classroom Autograder v3.0",
        allPassed,
        passedLabs,
        totalLabs,
        coursesCount: COURSES.length,
        transcripts: fullTranscripts.map((t) => ({
          courseId: t.courseId,
          completedCount: t.completed,
          totalCount: t.total,
          certified: t.certified,
          transcriptHash: t.transcriptHash,
        })),
        labs: labReports,
      },
      null,
      2
    )
  );
} else {
  console.log("=== GSIC-21 University Lab Pack · GitHub Classroom Autograder ===");
  for (const r of labReports) {
    const icon = r.passed ? "✓" : "✗";
    console.log(
      `  ${icon} [${r.courseCode}] ${r.labId.padEnd(20)} | ${r.kind.padEnd(7)} | ${String(r.cycles).padStart(4)} cyc | ${String(r.energyNj).padStart(6)} nJ | sha256:${r.labHash.slice(0, 16)}…`
    );
  }
  console.log("-----------------------------------------------------------------");
  for (const t of fullTranscripts) {
    console.log(
      `  Course ${t.courseId.padEnd(12)} : ${t.completed}/${t.total} certified · transcriptHash=sha256:${t.transcriptHash.slice(0, 24)}…`
    );
  }
  console.log(`Result: ${passedLabs}/${totalLabs} labs passed (${allPassed ? "PASS" : "FAIL"})`);
}

if (!allPassed) {
  process.exit(1);
}
