"use client";

/**
 * ============================================================================
 *  GSIC-21 · ACADEMY PANEL — Iteration 18 "ACADEMY"
 * ============================================================================
 *  Silicon for every student, live in the browser:
 *    · COURSES — three course packs, eighteen lessons, every lab graded by
 *      running real silicon (deterministic, forever)
 *    · THE VOICE STUDIO — GVox (Language #10): speak a chip into existence,
 *      then run a probe on the fresh die
 *    · EDUCATOR — classroom codes, GAC-1 course pack export/import with
 *      self-certification, and the gradebook (CSV export)
 *
 *  Authors : Ginnela Someswara Sai Ram Prasad (Sairam Ginnela) & Z.AI
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { GraduationCap, BookOpen, FlaskConical, Mic, ShieldCheck, Users, Award, Download, Upload } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import {
  ACADEMY_VERSION, COURSES, classroomCode, courseCompletion, freshProgress, gradebookCsv,
  gradeLab, packCourse, parsePack, parseStudentExport, recordProgress, serializePack,
  transcriptText, verifyCourse,
  type Course, type CourseProgress, type GradeResult, type Lab, type StudentRecord,
} from "@/lib/gsic/academy";
import { speakChip } from "@/lib/gsic/gvox";
import { assemble } from "@/lib/gsic/assembler";
import { Machine } from "@/lib/gsic/simulator";
import { GVOX_SAMPLES, GVOX_TEMPLATE } from "@/lib/gsic/gvox-samples";

const LS_PROGRESS = "gsic-academy-progress-v1";
const LS_STUDENT = "gsic-academy-student";

type Mode = "student" | "educator";

function loadProgressMap(): Record<string, CourseProgress> {
  try {
    const raw = localStorage.getItem(LS_PROGRESS);
    return raw ? (JSON.parse(raw) as Record<string, CourseProgress>) : {};
  } catch {
    return {};
  }
}

function LabEditor({ lab, onGraded }: { lab: Lab; onGraded: (r: GradeResult) => void }) {
  const { toast } = useToast();
  const [code, setCode] = useState(lab.starter);
  const [result, setResult] = useState<GradeResult | null>(null);
  const [hint, setHint] = useState(false);

  const doGrade = useCallback(() => {
    const r = gradeLab(lab, code);
    setResult(r);
    onGraded(r);
    if (r.ok) {
      toast({ title: `Lab passed — ${lab.title}`, description: `labHash ${r.labHash.slice(0, 12)}… · same work, same grade, forever.` });
    } else {
      toast({
        title: `Lab scored ${Math.round(r.score * 100)}% — ${lab.title}`,
        description: r.compileError ? r.compileError : "Check the failing criteria below and try again.",
        variant: "destructive",
      });
    }
  }, [lab, code, onGraded, toast]);

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <FlaskConical className="h-3.5 w-3.5 text-lime-300" />
        <span className="font-mono text-[11px] font-semibold text-lime-300">LAB · {lab.title}</span>
        <span className="font-mono text-[10px] text-muted-foreground">{lab.kind.toUpperCase()}{lab.chipId ? ` · ${lab.chipId}` : ""}</span>
        <span className="ml-auto flex items-center gap-1">
          <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" onClick={() => setHint((h) => !h)}>
            {hint ? "hide hint" : "hint"}
          </Button>
          <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" onClick={() => { setCode(lab.starter); setResult(null); }}>
            reset
          </Button>
          <Button size="sm" className="h-6 px-3 font-mono text-[10px]" onClick={doGrade}>GRADE</Button>
        </span>
      </div>
      <div className="font-mono text-[10px] text-zinc-400">{lab.brief}</div>
      {hint && (
        <div className="rounded border border-amber-500/30 bg-amber-500/5 p-2 font-mono text-[10px] text-amber-200">
          hint — {lab.hint}
        </div>
      )}
      <textarea
        value={code}
        onChange={(e) => setCode(e.target.value)}
        spellCheck={false}
        rows={Math.min(18, Math.max(8, code.split("\n").length + 1))}
        className="w-full resize-y rounded border border-border bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-200 outline-none focus:border-lime-500"
      />
      {result && (
        <div className="space-y-1">
          {result.compileError && (
            <div className="rounded border border-rose-500/40 bg-rose-500/5 p-2 font-mono text-[10px] text-rose-300">
              {result.compileError}
            </div>
          )}
          {result.criteria.map((c, i) => (
            <div key={i} className={`flex items-center gap-2 rounded border p-1.5 font-mono text-[10px] ${c.pass ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300" : "border-rose-500/30 bg-rose-500/5 text-rose-300"}`}>
              <span>{c.pass ? "✓" : "✗"}</span>
              <span className="flex-1">{c.label}</span>
              <span className="text-zinc-500">{c.detail}</span>
            </div>
          ))}
          <div className="flex items-center gap-2 font-mono text-[10px] text-muted-foreground">
            <Badge variant="outline" className={result.ok ? "text-emerald-300" : "text-amber-300"}>
              score {Math.round(result.score * 100)}%
            </Badge>
            {result.assembled && <span>{result.cycles} cycles · {result.energy} nJ</span>}
            <span className="ml-auto">labHash {result.labHash.slice(0, 12)}…</span>
          </div>
        </div>
      )}
    </div>
  );
}

function VoiceStudio() {
  const { toast } = useToast();
  const [voice, setVoice] = useState(GVOX_TEMPLATE);
  const [sampleIdx, setSampleIdx] = useState(-1);
  const [spoken, setSpoken] = useState<ReturnType<typeof speakChip> | null>(() => speakChip(GVOX_TEMPLATE));
  const [probeRun, setProbeRun] = useState<{ exit: number | null; tx: number[]; state: string } | null>(null);

  const doSpeak = useCallback(() => {
    const r = speakChip(voice);
    setSpoken(r);
    setProbeRun(null);
    if (r.ok && r.chip) {
      toast({
        title: `${r.intent!.name} exists — spoken into silicon`,
        description: `voice ${r.hash!.slice(0, 12)}… · ${r.chip.banksIn.reduce((a, b) => a + b.count, 0)} in / ${r.chip.banksOut.reduce((a, b) => a + b.count, 0)} out pins · ${r.chip.extensions.size} custom instructions`,
      });
    } else {
      toast({
        title: "GVox could not compile voice",
        description: r.errors[0]?.message ?? r.gslErrors[0]?.message ?? "Check syntax below.",
        variant: "destructive",
      });
    }
  }, [voice, toast]);

  const doProbe = useCallback(() => {
    if (!spoken?.ok || !spoken.chip) return;
    const probeSrc = sampleIdx >= 0 ? GVOX_SAMPLES[sampleIdx].probe : ".org 0\n  LDI R0, 42\n  TXP R0\n  HALT 0\n";
    const asm = assemble(probeSrc, spoken.chip.extNames);
    if (!asm.ok) { toast({ title: "Probe does not assemble", variant: "destructive" }); return; }
    const m = new Machine(spoken.chip);
    m.load(asm.image, asm.entryAddr);
    m.runBatch(1_000_000);
    setProbeRun({ exit: m.exitCode, tx: m.tx, state: m.state });
    toast({ title: `Probe ran on ${spoken.chip.name}`, description: `${m.state} · exit ${m.exitCode ?? 0} · ${m.cycle} cycles` });
  }, [spoken, sampleIdx, toast]);

  return (
    <div className="rounded-md border border-border p-3">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <Mic className="h-4 w-4 text-fuchsia-300" />
        <span className="font-mono text-xs font-semibold text-fuchsia-300">THE VOICE STUDIO</span>
        <span className="font-mono text-[10px] text-muted-foreground">GVox · Language #10 — speak a chip into existence</span>
        <select
          className="rounded border border-border bg-zinc-950 px-1 py-0.5 font-mono text-[10px] text-zinc-300"
          value={sampleIdx}
          onChange={(e) => {
            const i = Number(e.target.value);
            setSampleIdx(i);
            if (i >= 0) setVoice(GVOX_SAMPLES[i].voice);
          }}
        >
          <option value={-1}>— a voice, or a sample —</option>
          {GVOX_SAMPLES.map((s, i) => <option key={s.id} value={i}>{s.title}</option>)}
        </select>
        <span className="ml-auto">
          <Button size="sm" className="h-6 px-3 font-mono text-[10px]" onClick={doSpeak}>
            <Mic className="mr-1 h-3 w-3" /> SPEAK IT
          </Button>
        </span>
      </div>
      <textarea
        value={voice}
        onChange={(e) => setVoice(e.target.value)}
        spellCheck={false}
        rows={Math.min(16, Math.max(8, voice.split("\n").length + 1))}
        className="w-full resize-y rounded border border-border bg-zinc-950 p-2 font-mono text-[11px] leading-relaxed text-zinc-200 outline-none focus:border-fuchsia-500"
      />
      {spoken && !spoken.ok && (
        <div className="mt-2 space-y-0.5 rounded border border-rose-500/40 bg-rose-500/5 p-2 font-mono text-[10px] text-rose-300">
          {spoken.errors.map((e, i) => <div key={i}>{e.code} (line {e.line}): {e.message}</div>)}
          {spoken.gslErrors.map((e, i) => <div key={`g${i}`}>GSL line {e.line}: {e.message}</div>)}
        </div>
      )}
      {spoken?.ok && spoken.intent && (
        <div className="mt-2 space-y-2">
          <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
            <Badge variant="outline" className="text-fuchsia-300">{spoken.intent.name}</Badge>
            <Badge variant="outline" className="text-zinc-300">v{spoken.intent.version}</Badge>
            <Badge variant="outline" className="text-sky-300">{spoken.intent.memWords} words</Badge>
            <Badge variant="outline" className="text-emerald-300">{spoken.intent.xins.length} instruction{spoken.intent.xins.length === 1 ? "" : "s"}</Badge>
            <Badge variant="outline" className="text-amber-300">{spoken.intent.vectors.length} vector{spoken.intent.vectors.length === 1 ? "" : "s"}</Badge>
            <Badge variant="outline" className="text-zinc-400">voice {spoken.hash!.slice(0, 12)}…</Badge>
            <Button size="sm" variant="outline" className="ml-auto h-6 px-2 font-mono text-[10px]" onClick={doProbe}>
              RUN PROBE
            </Button>
          </div>
          {probeRun && (
            <div className="flex items-center gap-2 rounded border border-emerald-500/30 bg-emerald-500/5 p-2 font-mono text-[10px] text-emerald-300">
              probe on fresh silicon — {probeRun.state} · exit {probeRun.exit} · UART [{probeRun.tx.join(", ")}]
            </div>
          )}
          <details className="rounded border border-border bg-zinc-950">
            <summary className="cursor-pointer p-2 font-mono text-[10px] text-zinc-400">
              the scaffolded GSL — your voice, written down (deterministic)
            </summary>
            <pre className="max-h-72 overflow-auto border-t border-border p-2 font-mono text-[10px] leading-relaxed text-zinc-300">{spoken.gsl}</pre>
          </details>
        </div>
      )}
      {sampleIdx >= 0 && (
        <div className="mt-2 rounded border border-border bg-zinc-950 p-2 font-mono text-[10px] text-zinc-400">
          <span className="text-fuchsia-300">{GVOX_SAMPLES[sampleIdx].title}</span> — {GVOX_SAMPLES[sampleIdx].blurb}
        </div>
      )}
    </div>
  );
}

function StudentView() {
  const { toast } = useToast();
  const [courseIdx, setCourseIdx] = useState(0);
  const [lessonIdx, setLessonIdx] = useState(0);
  const [progressMap, setProgressMap] = useState<Record<string, CourseProgress>>({});
  const [student, setStudent] = useState("");

  useEffect(() => {
    setProgressMap(loadProgressMap());
    try {
      setStudent(localStorage.getItem(LS_STUDENT) ?? "");
    } catch {
      setStudent("");
    }
  }, []);

  const course: Course = COURSES[courseIdx];
  const progress = useMemo(
    () => progressMap[course.id] ?? freshProgress(course),
    [progressMap, course]
  );
  const lesson = course.lessons[lessonIdx];

  const onGraded = useCallback((r: GradeResult) => {
    setProgressMap((prev) => {
      const cur = prev[course.id] ?? freshProgress(course);
      const next = recordProgress(course, cur, lesson.id, r);
      const map = { ...prev, [course.id]: next };
      try { localStorage.setItem(LS_PROGRESS, JSON.stringify(map)); } catch { /* private mode */ }
      return map;
    });
  }, [course, lesson]);

  const exportProgress = useCallback(() => {
    const payload = JSON.stringify({ student: student || "student", progress, academy: ACADEMY_VERSION }, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${(student || "student").replace(/\W+/g, "_")}_${course.code}_progress.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: "Progress exported", description: "Send this file to your educator — it carries your transcript hash." });
  }, [student, progress, course]);

  const pct = Math.round(courseCompletion(progress) * 100);

  return (
    <div className="space-y-3">
      {/* course picker */}
      <div className="flex flex-wrap items-center gap-2">
        <BookOpen className="h-4 w-4 text-cyan-300" />
        <span className="font-mono text-xs font-semibold text-cyan-300">COURSES</span>
        {COURSES.map((c, i) => {
          const p = progressMap[c.id];
          const done = p ? Math.round(courseCompletion(p) * 100) : 0;
          return (
            <Button
              key={c.id}
              size="sm"
              variant={i === courseIdx ? "default" : "outline"}
              className="h-6 px-2 font-mono text-[10px]"
              onClick={() => { setCourseIdx(i); setLessonIdx(0); }}
            >
              {c.code}{p ? ` · ${done}%` : ""}
            </Button>
          );
        })}
        <span className="ml-auto flex items-center gap-2">
          <input
            value={student}
            onChange={(e) => {
              setStudent(e.target.value);
              try { localStorage.setItem(LS_STUDENT, e.target.value); } catch { /* private/iframe storage */ }
            }}
            placeholder="your name (for the transcript)"
            className="w-44 rounded border border-border bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-200 outline-none focus:border-cyan-500"
          />
          <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" onClick={exportProgress}>
            <Download className="mr-1 h-3 w-3" /> export progress
          </Button>
        </span>
      </div>

      <div className="rounded-md border border-border p-3">
        <div className="mb-1 flex flex-wrap items-baseline gap-2">
          <span className="font-mono text-sm font-semibold text-zinc-100">{course.title}</span>
          <span className="font-mono text-[10px] text-muted-foreground">{course.level} · CC BY-SA 4.0</span>
          <span className="ml-auto font-mono text-[10px]">
            <Badge variant="outline" className={pct === 100 ? "text-emerald-300" : "text-cyan-300"}>{pct}% complete</Badge>
          </span>
        </div>
        <div className="mb-3 font-mono text-[10px] text-zinc-400">{course.blurb}</div>

        <div className="grid gap-3 md:grid-cols-[220px_1fr]">
          {/* lesson list */}
          <div className="space-y-1">
            {course.lessons.map((l, i) => {
              const p = progress.lessons.find((x) => x.lessonId === l.id);
              return (
                <button
                  key={l.id}
                  onClick={() => setLessonIdx(i)}
                  className={`w-full rounded border p-2 text-left font-mono text-[10px] transition-colors ${i === lessonIdx ? "border-cyan-500/50 bg-cyan-500/5" : "border-border hover:border-cyan-500/30"}`}
                >
                  <div className="flex items-center gap-1.5">
                    <span className={p?.passed ? "text-emerald-300" : p?.attempted ? "text-amber-300" : "text-zinc-600"}>
                      {p?.passed ? "✓" : p?.attempted ? "◐" : "○"}
                    </span>
                    <span className="text-zinc-400">{l.id}</span>
                  </div>
                  <div className="text-zinc-200">{l.title}</div>
                  <div className="text-zinc-600">{l.language}</div>
                </button>
              );
            })}
          </div>

          {/* lesson detail */}
          <div className="space-y-3">
            <div className="space-y-2 rounded border border-border bg-zinc-950 p-3">
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs font-semibold text-zinc-100">{lesson.title}</span>
                <Badge variant="outline" className="font-mono text-[9px] text-cyan-300">{lesson.language}</Badge>
              </div>
              {lesson.reading.map((para, i) => (
                <p key={i} className="text-[11px] leading-relaxed text-zinc-300">{para}</p>
              ))}
            </div>
            <div className="rounded border border-border p-3">
              <LabEditor key={`${course.id}:${lesson.id}`} lab={lesson.lab} onGraded={onGraded} />
            </div>
          </div>
        </div>
      </div>

      {/* transcript */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center gap-2">
          <Award className="h-4 w-4 text-amber-300" />
          <span className="font-mono text-xs font-semibold text-amber-300">TRANSCRIPT — {course.code}</span>
          <span className="font-mono text-[10px] text-muted-foreground">same completed work, same transcript, forever</span>
        </div>
        <pre className="overflow-auto rounded border border-border bg-zinc-950 p-2 font-mono text-[10px] leading-relaxed text-zinc-300">
          {transcriptText(course, progress)}
        </pre>
      </div>
    </div>
  );
}

function EducatorView() {
  const { toast } = useToast();
  const [educator, setEducator] = useState("");
  const [term, setTerm] = useState("");
  const [packText, setPackText] = useState("");
  const [packVerify, setPackVerify] = useState<string | null>(null);
  const [records, setRecords] = useState<StudentRecord[]>([]);

  const code = educator && term ? classroomCode(educator, term) : null;

  const doExportPack = useCallback((c: Course) => {
    const pack = serializePack(packCourse(c));
    const blob = new Blob([pack], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${c.id}.gac.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast({ title: `${c.code} packed`, description: "GAC-1 · content-hashed · every solution re-proves on install." });
  }, []);

  const doImportPack = useCallback(() => {
    const v = parsePack(packText);
    if (!v.ok) {
      setPackVerify(`REFUSED — ${v.error}`);
      toast({ title: "Pack refused", description: v.error?.slice(0, 80), variant: "destructive" });
      return;
    }
    setPackVerify(`INSTALLED — ${v.artifact!.course.code} · ${v.artifact!.course.lessons.length} lessons · pack ${v.artifact!.packHash.slice(0, 12)}… · every solution verified`);
    toast({ title: `${v.artifact!.course.code} installed`, description: "hash verified · all reference solutions re-run and pass." });
  }, [packText]);

  const doImportStudent = useCallback((text: string) => {
    const rec = parseStudentExport(text);
    if (!rec) { toast({ title: "Not a student progress export", variant: "destructive" }); return; }
    setRecords((prev) => [...prev.filter((r) => r.student !== rec.student), rec]);
  }, []);

  const doCsv = useCallback(() => {
    if (records.length === 0) return;
    const course = COURSES.find((c) => c.id === records[0].courseId) ?? COURSES[0];
    const csv = gradebookCsv(course, records);
    const blob = new Blob([csv], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gradebook_${course.code}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }, [records]);

  return (
    <div className="space-y-3">
      {/* classroom */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center gap-2">
          <Users className="h-4 w-4 text-violet-300" />
          <span className="font-mono text-xs font-semibold text-violet-300">CLASSROOM</span>
          <span className="font-mono text-[10px] text-muted-foreground">deterministic class code — same educator + term, same code, forever</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input value={educator} onChange={(e) => setEducator(e.target.value)} placeholder="educator name" className="w-40 rounded border border-border bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-200 outline-none focus:border-violet-500" />
          <input value={term} onChange={(e) => setTerm(e.target.value)} placeholder="term (e.g. 2027-spring)" className="w-40 rounded border border-border bg-zinc-950 px-2 py-1 font-mono text-[10px] text-zinc-200 outline-none focus:border-violet-500" />
          {code && <Badge variant="outline" className="font-mono text-[11px] text-violet-300">{code}</Badge>}
        </div>
      </div>

      {/* course packs */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-emerald-300" />
          <span className="font-mono text-xs font-semibold text-emerald-300">COURSE PACKS · GAC-1</span>
          <span className="font-mono text-[10px] text-muted-foreground">a course is a file — hash-verified, self-certifying on install</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {COURSES.map((c) => {
            const v = verifyCourse(c);
            return (
              <Button key={c.id} size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" onClick={() => doExportPack(c)}>
                <Download className="mr-1 h-3 w-3" /> {c.code} {v.ok ? "(✓ self-certifies)" : "(✗)"}
              </Button>
            );
          })}
        </div>
        <div className="mt-2 space-y-2">
          <textarea
            value={packText}
            onChange={(e) => setPackText(e.target.value)}
            placeholder="paste a .gac.json pack to import…"
            spellCheck={false}
            rows={4}
            className="w-full resize-y rounded border border-border bg-zinc-950 p-2 font-mono text-[10px] text-zinc-200 outline-none focus:border-emerald-500"
          />
          <Button size="sm" className="h-6 px-3 font-mono text-[10px]" disabled={!packText.trim()} onClick={doImportPack}>
            <Upload className="mr-1 h-3 w-3" /> IMPORT + VERIFY PACK
          </Button>
          {packVerify && (
            <div className={`rounded border p-2 font-mono text-[10px] ${packVerify.startsWith("INSTALLED") ? "border-emerald-500/30 bg-emerald-500/5 text-emerald-300" : "border-rose-500/40 bg-rose-500/5 text-rose-300"}`}>
              {packVerify}
            </div>
          )}
        </div>
      </div>

      {/* gradebook */}
      <div className="rounded-md border border-border p-3">
        <div className="mb-2 flex items-center gap-2">
          <GraduationCap className="h-4 w-4 text-cyan-300" />
          <span className="font-mono text-xs font-semibold text-cyan-300">GRADEBOOK</span>
          <span className="font-mono text-[10px] text-muted-foreground">import each student&apos;s exported progress file</span>
          <span className="ml-auto">
            <Button size="sm" variant="outline" className="h-6 px-2 font-mono text-[10px]" disabled={records.length === 0} onClick={doCsv}>
              <Download className="mr-1 h-3 w-3" /> CSV
            </Button>
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer rounded border border-border px-2 py-1 font-mono text-[10px] text-zinc-300 hover:border-cyan-500/40">
            + add student export
            <input
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const reader = new FileReader();
                reader.onload = () => doImportStudent(String(reader.result));
                reader.readAsText(f);
                e.target.value = "";
              }}
            />
          </label>
          {records.length > 0 && (
            <span className="font-mono text-[10px] text-muted-foreground">{records.length} record{records.length === 1 ? "" : "s"}</span>
          )}
        </div>
        {records.length > 0 && (
          <div className="mt-2 max-h-48 overflow-auto rounded border border-border">
            <table className="w-full font-mono text-[10px]">
              <thead className="sticky top-0 bg-zinc-900 text-cyan-300">
                <tr>
                  <th className="px-2 py-1 text-left">student</th>
                  {(COURSES.find((c) => c.id === records[0].courseId) ?? COURSES[0]).lessons.map((l) => (
                    <th key={l.id} className="px-2 py-1 text-left">{l.id}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {records.map((r) => {
                  const course = COURSES.find((c) => c.id === r.courseId) ?? COURSES[0];
                  return (
                    <tr key={r.student} className="border-t border-border/50">
                      <td className="px-2 py-0.5 text-zinc-300">{r.student}</td>
                      {course.lessons.map((l) => (
                        <td key={l.id} className={`px-2 py-0.5 ${r.passed[l.id] ? "text-emerald-300" : "text-zinc-600"}`}>
                          {r.passed[l.id] ? "PASS" : "—"}
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export function AcademyPanel() {
  const [mode, setMode] = useState<Mode>("student");
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <GraduationCap className="h-4 w-4 text-cyan-200" />
        <span className="font-mono text-xs font-semibold text-cyan-200">THE ACADEMY</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {ACADEMY_VERSION} — 3 courses · 18 labs · every grade earned on real silicon, deterministically
        </span>
        <span className="ml-auto flex items-center gap-1">
          <Button size="sm" variant={mode === "student" ? "default" : "outline"} className="h-6 px-2 font-mono text-[10px]" onClick={() => setMode("student")}>STUDENT</Button>
          <Button size="sm" variant={mode === "educator" ? "default" : "outline"} className="h-6 px-2 font-mono text-[10px]" onClick={() => setMode("educator")}>EDUCATOR</Button>
        </span>
      </div>
      {mode === "student" ? (
        <>
          <StudentView />
          <VoiceStudio />
        </>
      ) : (
        <EducatorView />
      )}
    </div>
  );
}
