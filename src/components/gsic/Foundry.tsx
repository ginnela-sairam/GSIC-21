"use client";

/**
 * ============================================================================
 *  GSIC-21 · THE 4-WORKSPACE CLOUD-CHIP STUDIO (Iteration 27)
 * ============================================================================
 *  Replaces the legacy 25-tab monolith with 4 lazy-loaded (`next/dynamic`)
 *  workspaces that preserve state across switches:
 *    1. Core & OS Lab      — CodeMirror-grade syntax-highlighted editor,
 *                            64-bit/32-bit Registers/MMU/Disasm, responsive
 *                            PinBoard, UART Console, VCD Waveform Viewer,
 *                            and 64-bit Linux Kernel / POSIX / Formal Verify.
 *    2. Hyper-Fabric & AI  — GSL v2 Extension Editor & Virtual Fab, TEJAS-X /
 *                            WebGPU Spatial Runner, MANAS-X ONNX/GGUF AI
 *                            Studio, and OMKAR-X SoC Modeler.
 *    3. Cloud & Devices    — Live GSP-2 Cloud-Chip Console, QR Phone Primary/
 *                            Secondary Shell (/device), ESP32/RPi Bridge, and
 *                            SystemVerilog / TEJAS-2 / FPGA / Sky130 Export.
 *    4. Academy & Registry — Interactive 18-lab Academy, Federated Chip
 *                            Registry, and GSpec Contracts & Standards.
 * ============================================================================
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  Cloud,
  Cpu,
  Download,
  FileJson,
  GitFork,
  Hammer,
  Layers,
  Package,
  Pause,
  Play,
  QrCode,
  RotateCcw,
  ShieldCheck,
  SkipForward,
  Smartphone,
  Sparkles,
  Terminal,
  Upload,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";
import { useToast } from "@/hooks/use-toast";
import { CodeEditor } from "./CodeEditor";
import { PinBoard } from "./PinBoard";
import { UartConsole } from "./UartConsole";
import { VcdWaveformViewer } from "./VcdWaveformViewer";
import { Machine, type MachineSnapshot } from "@/lib/gsic/simulator";
import { assemble, disassembleWord, type AsmResult } from "@/lib/gsic/assembler";
import { PROGRAMS } from "@/lib/gsic/programs";
import type { ChipDefinition } from "@/lib/gsic/isa-spec";
import { CHIP_ENTRIES, getBuiltinChip, GSL_TEMPLATE } from "@/lib/gsic/chips";
import { compileGsl } from "@/lib/gsic/gsl";
import { buildGscript, GSCRIPT_SAMPLES, type GscriptBuildResult } from "@/lib/gsic/gscript";
import {
  certifyArtifact,
  fabricate,
  layoutDie,
  parseArtifact,
  serializeArtifact,
  type CertResult,
  type FabricateResult,
  type GafArtifact,
  type LintFinding,
  type VectorResult,
} from "@/lib/gsic/fabric";
import type { ProgramPayload } from "@/lib/gsic/registry";
import { cn } from "@/lib/utils";

/* ---- Lazy-loaded (`next/dynamic`) workspace panels for < 1.5s FCP ---- */
const DieMap = dynamic(() => import("./DieMap").then((m) => m.DieMap), { ssr: false });
const CloudChip = dynamic(() => import("./CloudChip").then((m) => m.CloudChip), { ssr: false });
const BridgePanel = dynamic(() => import("./BridgePanel").then((m) => m.BridgePanel), { ssr: false });
const TejasPanel = dynamic(() => import("./TejasPanel").then((m) => m.TejasPanel), { ssr: false });
const SystemPanel = dynamic(() => import("./SystemPanel").then((m) => m.SystemPanel), { ssr: false });
const ClusterPanel = dynamic(() => import("./ClusterPanel").then((m) => m.ClusterPanel), { ssr: false });
const RegistryPanel = dynamic(() => import("./RegistryPanel").then((m) => m.RegistryPanel), { ssr: false });
const SynthPanel = dynamic(() => import("./SynthPanel").then((m) => m.SynthPanel), { ssr: false });
const FabPanel = dynamic(() => import("./FabPanel").then((m) => m.FabPanel), { ssr: false });
const TensorPanel = dynamic(() => import("./TensorPanel").then((m) => m.TensorPanel), { ssr: false });
const NetPanel = dynamic(() => import("./NetPanel").then((m) => m.NetPanel), { ssr: false });
const ObservePanel = dynamic(() => import("./ObservePanel").then((m) => m.ObservePanel), { ssr: false });
const AcademyPanel = dynamic(() => import("./AcademyPanel").then((m) => m.AcademyPanel), { ssr: false });
const SpecPanel = dynamic(() => import("./SpecPanel").then((m) => m.SpecPanel), { ssr: false });
const StandardsPanel = dynamic(() => import("./StandardsPanel").then((m) => m.StandardsPanel), { ssr: false });
const OmkarPanel = dynamic(() => import("./OmkarPanel").then((m) => m.OmkarPanel), { ssr: false });
const TurboPanel = dynamic(() => import("./TurboPanel").then((m) => m.TurboPanel), { ssr: false });
const KernelPanel = dynamic(() => import("./KernelPanel").then((m) => m.KernelPanel), { ssr: false });
const MeshPanel = dynamic(() => import("./MeshPanel").then((m) => m.MeshPanel), { ssr: false });
const CortexPanel = dynamic(() => import("./CortexPanel").then((m) => m.CortexPanel), { ssr: false });
const SiliconPanel = dynamic(() => import("./SiliconPanel").then((m) => m.SiliconPanel), { ssr: false });
const PosixPanel = dynamic(() => import("./PosixPanel").then((m) => m.PosixPanel), { ssr: false });
const VishwaPanel = dynamic(() => import("./VishwaPanel").then((m) => m.VishwaPanel), { ssr: false });
const VerifyPanel = dynamic(() => import("./VerifyPanel").then((m) => m.VerifyPanel), { ssr: false });
const PowerPanel = dynamic(() => import("./PowerPanel").then((m) => m.PowerPanel), { ssr: false });
const SecPanel = dynamic(() => import("./SecPanel").then((m) => m.SecPanel), { ssr: false });
const PrimarySoCPanel = dynamic(() => import("./PrimarySoCPanel").then((m) => m.PrimarySoCPanel), { ssr: false });
const IndustrialScalePanel = dynamic(
  () => import("./IndustrialScalePanel").then((m) => m.IndustrialScalePanel),
  { ssr: false }
);

export type StudioWorkspaceId =
  | "core-os"
  | "fabric-ai"
  | "cloud-devices"
  | "academy-registry";

export const STUDIO_WORKSPACES: {
  id: StudioWorkspaceId;
  label: string;
  shortLabel: string;
  subtitle: string;
  icon: typeof Cpu;
}[] = [
  {
    id: "core-os",
    label: "1. Core & OS Lab",
    shortLabel: "Core & OS Lab",
    subtitle: "Editor · 64/32-bit Regs/MMU · PinBoard · UART · VCD Waveform",
    icon: Cpu,
  },
  {
    id: "fabric-ai",
    label: "2. Hyper-Fabric & AI",
    shortLabel: "Hyper-Fabric & AI",
    subtitle: "GSL v2 Virtual Fab · TEJAS-X WebGPU · MANAS-X AI · OMKAR-X SoC",
    icon: Sparkles,
  },
  {
    id: "cloud-devices",
    label: "3. Cloud & Devices",
    shortLabel: "Cloud & Devices",
    subtitle: "GSP-2 Cloud Console · QR Phone Shell · ESP32/RPi · SystemVerilog/Sky130",
    icon: Cloud,
  },
  {
    id: "academy-registry",
    label: "4. Academy & Registry",
    shortLabel: "Academy & Registry",
    subtitle: "18-Lab Interactive Academy · Federated Chip Registry · GSpec",
    icon: BookOpen,
  },
];

const SPEEDS = [
  { label: "1×", ips: 2 },
  { label: "8×", ips: 8 },
  { label: "64×", ips: 64 },
  { label: "512×", ips: 512 },
  { label: "4k×", ips: 4096 },
  { label: "32k×", ips: 32768 },
  { label: "256k×", ips: 262144 },
];

function bytesToText(bytes: number[]): string {
  let out = "";
  for (const b of bytes) {
    if (b === 10) out += "\n";
    else if (b === 13) out += "";
    else if (b === 9) out += "\t";
    else if (b >= 32 && b < 127) out += String.fromCharCode(b);
    else out += `\\x${b.toString(16).padStart(2, "0")}`;
  }
  return out;
}

function hex32(v: number): string {
  return (v >>> 0).toString(16).padStart(8, "0");
}

function StageChip({
  label,
  ok,
  detail,
}: {
  label: string;
  ok: boolean | null;
  detail?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-[10px]",
        ok === null && "border-zinc-800 bg-zinc-900 text-zinc-600",
        ok === true && "border-emerald-500/40 bg-emerald-500/10 text-emerald-300",
        ok === false && "border-red-500/50 bg-red-500/10 text-red-300"
      )}
    >
      {ok === true ? (
        <CheckCircle2 className="h-3 w-3" aria-hidden />
      ) : ok === false ? (
        <AlertTriangle className="h-3 w-3" aria-hidden />
      ) : (
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-zinc-700" />
      )}
      {label}
      {detail ? <span className="text-zinc-500">{detail}</span> : null}
    </span>
  );
}

const LINT_SEVERITY_STYLES: Record<string, string> = {
  error: "border-red-500/40 bg-red-500/10 text-red-300",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-300",
  info: "border-zinc-700 bg-zinc-800 text-zinc-400",
};

export interface FoundryProps {
  workspace?: StudioWorkspaceId;
  onWorkspaceChange?: (ws: StudioWorkspaceId) => void;
}

export function Foundry({ workspace: controlledWs, onWorkspaceChange }: FoundryProps = {}) {
  const { toast } = useToast();

  /* ---- 4-Workspace state with lazy mounting + state preservation ---- */
  const [internalWs, setInternalWs] = useState<StudioWorkspaceId>("core-os");
  const activeWs = controlledWs ?? internalWs;
  const [mountedWs, setMountedWs] = useState<Record<StudioWorkspaceId, boolean>>({
    "core-os": true,
    "fabric-ai": false,
    "cloud-devices": false,
    "academy-registry": false,
  });

  const switchWorkspace = useCallback(
    (ws: StudioWorkspaceId) => {
      setMountedWs((prev) => (prev[ws] ? prev : { ...prev, [ws]: true }));
      if (onWorkspaceChange) onWorkspaceChange(ws);
      else setInternalWs(ws);
    },
    [onWorkspaceChange]
  );

  useEffect(() => {
    setMountedWs((prev) => (prev[activeWs] ? prev : { ...prev, [activeWs]: true }));
  }, [activeWs]);

  /* ---- Sub-tabs inside each of the 4 workspaces ---- */
  const [coreSubTab, setCoreSubTab] = useState<
    "disasm" | "memory" | "vcd" | "soc64" | "kernel" | "posix" | "verify"
  >("disasm");
  const [fabricSubTab, setFabricSubTab] = useState<
    "fab" | "tejas" | "manas" | "omkar"
  >("fab");
  const [cloudSubTab, setCloudSubTab] = useState<
    "cloud" | "bridge" | "silicon" | "cluster"
  >("cloud");
  const [academySubTab, setAcademySubTab] = useState<
    "academy" | "registry" | "specs"
  >("academy");

  /* ---- Core simulator & editor state ---- */
  const [sampleId, setSampleId] = useState(PROGRAMS[0].id);
  const [source, setSource] = useState(PROGRAMS[0].code);
  const [uartLog, setUartLog] = useState("");
  const [pinsInUI, setPinsInUI] = useState(0);
  const [running, setRunning] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(4);
  const [memBase, setMemBase] = useState(0);
  const [memFollow, setMemFollow] = useState(512);

  const [chipId, setChipId] = useState("pragati");
  const [machine, setMachine] = useState<Machine>(() => new Machine(getBuiltinChip("pragati")));
  const [myChip, setMyChip] = useState<ChipDefinition | null>(null);
  const [editorTab, setEditorTab] = useState<"gasm" | "gsl" | "gscript">("gasm");
  const [gslSource, setGslSource] = useState(GSL_TEMPLATE);
  const gslChipName = useMemo(() => {
    const m = /chip\s+([A-Za-z0-9_-]+)/.exec(gslSource);
    return m ? m[1] : "MYCHIP";
  }, [gslSource]);

  const [gsSource, setGsSource] = useState(GSCRIPT_SAMPLES[0].code);
  const [gsBuild, setGsBuild] = useState<GscriptBuildResult | null>(null);
  const [gsSampleId, setGsSampleId] = useState(GSCRIPT_SAMPLES[0].id);

  const [fabric, setFabric] = useState<FabricateResult | null>(() =>
    fabricate(GSL_TEMPLATE)
  );
  const [imported, setImported] = useState<{ artifact: GafArtifact; cert: CertResult } | null>(null);
  const [parentHash, setParentHash] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [asm, setAsm] = useState<AsmResult>(() => {
    const r = assemble(PROGRAMS[0].code, getBuiltinChip("pragati").extNames);
    if (r.ok) machine.load(r.image, r.entryAddr);
    return r;
  });
  const [snap, setSnap] = useState<MachineSnapshot | null>(() =>
    machine.state === "idle" ? null : machine.snapshot()
  );

  /* ---- Deep-link URL hash & query parameter routing (/#soc64, ?workspace=, ?sub=, ?autostart=1) ---- */
  useEffect(() => {
    if (typeof window === "undefined") return;
    const applyDeepLink = () => {
      const hash = window.location.hash.replace(/^#/, "").trim().toLowerCase();
      const params = new URLSearchParams(window.location.search);
      const wsParam = params.get("workspace")?.trim().toLowerCase();
      const subParam = (params.get("sub") ?? params.get("tab"))?.trim().toLowerCase();
      const target = subParam || hash;

      if (
        wsParam === "core-os" ||
        wsParam === "fabric-ai" ||
        wsParam === "cloud-devices" ||
        wsParam === "academy-registry"
      ) {
        switchWorkspace(wsParam);
      }

      if (target) {
        if (
          target === "disasm" ||
          target === "memory" ||
          target === "vcd" ||
          target === "soc64" ||
          target === "kernel" ||
          target === "posix" ||
          target === "verify"
        ) {
          switchWorkspace("core-os");
          setCoreSubTab(target);
        } else if (
          target === "fab" ||
          target === "tejas" ||
          target === "manas" ||
          target === "omkar"
        ) {
          switchWorkspace("fabric-ai");
          setFabricSubTab(target);
        } else if (
          target === "cloud" ||
          target === "bridge" ||
          target === "silicon" ||
          target === "cluster"
        ) {
          switchWorkspace("cloud-devices");
          setCloudSubTab(target);
        } else if (
          target === "academy" ||
          target === "registry" ||
          target === "specs"
        ) {
          switchWorkspace("academy-registry");
          setAcademySubTab(target);
        }
      }

      if (params.get("autostart") === "1") {
        setRunning(true);
      }
    };

    applyDeepLink();
    window.addEventListener("hashchange", applyDeepLink);
    window.addEventListener("popstate", applyDeepLink);
    return () => {
      window.removeEventListener("hashchange", applyDeepLink);
      window.removeEventListener("popstate", applyDeepLink);
    };
  }, [switchWorkspace]);

  const resolveChip = useCallback(
    (id: string): ChipDefinition => {
      if (id === "my-chip" && myChip) return myChip;
      return getBuiltinChip(id);
    },
    [myChip]
  );

  const activeSource = useCallback((): string => {
    if (editorTab !== "gscript") return source;
    const b = buildGscript(gsSource);
    setGsBuild(b);
    return b.ok ? b.gasm : source;
  }, [editorTab, source, gsSource]);

  const bootMachine = useCallback(
    (chip: ChipDefinition, id: string, src: string) => {
      const m = new Machine(chip);
      const r = assemble(src, chip.extNames);
      setChipId(id);
      setMachine(m);
      setAsm(r);
      setRunning(false);
      setUartLog("");
      setPinsInUI(0);
      setMemBase(0);
      if (r.ok) {
        m.load(r.image, r.entryAddr);
        setSnap(m.snapshot());
      } else {
        setSnap(null);
      }
    },
    []
  );

  const selectChip = useCallback(
    (id: string) => {
      bootMachine(resolveChip(id), id, activeSource());
    },
    [bootMachine, resolveChip, activeSource]
  );

  const [handoff, setHandoff] = useState<{ kind: string; text: string; token: number } | null>(null);
  const handoffToken = useRef(0);

  const installChipFromRegistry = useCallback(
    (art: GafArtifact) => {
      const cert = certifyArtifact(art);
      if (!cert.integrityOk) {
        toast({
          title: "INTEGRITY FAILED — artifact rejected",
          description: `Embedded hash ${art.integrity.payloadHash.slice(0, 12)}… but the content hashes to ${cert.recomputedHash.slice(0, 12)}…`,
          variant: "destructive",
        });
        return;
      }
      const rc = compileGsl(art.source);
      if (!rc.ok || !rc.chip) {
        toast({
          title: "Embedded source no longer compiles",
          description: cert.compileError ?? "Unknown error.",
          variant: "destructive",
        });
        return;
      }
      setImported({ artifact: art, cert });
      setFabric(null);
      setMyChip(rc.chip);
      setGslSource(art.source);
      setParentHash(art.integrity.payloadHash);
      bootMachine(rc.chip, "my-chip", source);
      switchWorkspace("core-os");
    },
    [bootMachine, source, toast, switchWorkspace]
  );

  const installProgramFromRegistry = useCallback(
    (payload: ProgramPayload) => {
      setSource(payload.source);
      if (payload.chip) {
        const chipEntry = CHIP_ENTRIES.find(
          (c) => c.id === payload.chip || c.label === payload.chip
        );
        if (chipEntry) selectChip(chipEntry.id);
      }
      switchWorkspace("core-os");
    },
    [selectChip, switchWorkspace]
  );

  const handoffTo = useCallback(
    (kind: string, text: string, ws: StudioWorkspaceId) => {
      handoffToken.current += 1;
      setHandoff({ kind, text, token: handoffToken.current });
      if (kind === "kernel") setFabricSubTab("tejas");
      if (kind === "board" || kind === "system") setCloudSubTab("cluster");
      switchWorkspace(ws);
    },
    [switchWorkspace]
  );

  const lastAssembledKey = useRef<string>("");

  const currentSourceKey =
    editorTab === "gscript"
      ? `gscript:${machine.chip.name}:${gsSource}`
      : `gasm:${machine.chip.name}:${source}`;

  const doAssemble = useCallback((): AsmResult => {
    if (editorTab === "gsl") {
      const fabRes = fabricate(gslSource, { parent: parentHash });
      setFabric(fabRes);
      if (fabRes.ok && fabRes.chip && fabRes.artifact) {
        setMyChip(fabRes.chip);
        setImported(null);
        const art = fabRes.artifact;
        toast({
          title: `Artifact ${art.integrity.artifactId} fabricated & socketed`,
          description: `${fabRes.chip.extensions.size} extensions · ${fabRes.vectorResults.length}/${fabRes.vectorResults.length} vectors certified · ${art.resources.areaMM2} mm² · energy class ${art.resources.energyClass}.`,
        });
        const r = assemble(source, fabRes.chip.extNames);
        lastAssembledKey.current = `gasm:${fabRes.chip.name}:${source}`;
        bootMachine(fabRes.chip, "my-chip", source);
        return r;
      }
    }
    if (editorTab === "gscript") {
      const b = buildGscript(gsSource);
      setGsBuild(b);
      const r: AsmResult = b.asm ?? {
        ok: false,
        image: [],
        entryAddr: 0,
        symbols: {},
        lineByAddr: {},
        errors: [{ line: 1, message: "GScript compilation failed." }],
        warnings: [],
        lineCount: 1,
      };
      setAsm(r);
      if (r.ok) {
        lastAssembledKey.current = `gscript:${machine.chip.name}:${gsSource}`;
        machine.load(r.image, r.entryAddr);
        setSnap(machine.snapshot());
        toast({
          title: "GScript compiled & assembled",
          description: `${r.image.length} machine words loaded @ 0x${r.entryAddr.toString(16)} on ${machine.chip.name}.`,
        });
      } else {
        const first = b.errors[0] ?? r.errors[0];
        toast({
          title: "GScript compilation failed",
          description: first ? `Line ${first.line}: ${first.message}` : "Unknown error.",
          variant: "destructive",
        });
      }
      return r;
    }
    const r = assemble(source, machine.chip.extNames);
    setAsm(r);
    if (r.ok) {
      lastAssembledKey.current = `gasm:${machine.chip.name}:${source}`;
      machine.load(r.image, r.entryAddr);
      setSnap(machine.snapshot());
      toast({
        title: `Assembled cleanly on ${machine.chip.name}`,
        description: `${r.image.length} words · ${Object.keys(r.symbols).length} symbols · entry @ 0x${r.entryAddr.toString(16)}.`,
      });
    } else {
      toast({
        title: "Assembly failed",
        description: r.errors[0]
          ? `Line ${r.errors[0].line}: ${r.errors[0].message}`
          : "Unknown error.",
        variant: "destructive",
      });
    }
    return r;
  }, [editorTab, gslSource, parentHash, bootMachine, gsSource, source, machine, toast]);

  const doReset = useCallback(() => {
    setRunning(false);
    setUartLog("");
    machine.load(asm?.ok ? asm.image : [], asm?.entryAddr ?? 0);
    for (let i = 0; i < machine.pinsInCount; i++) {
      machine.setPin(i, ((pinsInUI >>> i) & 1) === 1);
    }
    setSnap(machine.snapshot());
  }, [asm, machine, pinsInUI]);

  const doRun = useCallback(() => {
    let activeAsm = asm;
    const isDirty =
      lastAssembledKey.current !== "" && lastAssembledKey.current !== currentSourceKey;
    if (!activeAsm || !activeAsm.ok || isDirty) {
      const r = doAssemble();
      if (!r.ok) return;
      activeAsm = r;
    }
    if (machine.state === "breakpoint") machine.resumeFromBreakpoint();
    if (
      machine.state === "halted" ||
      machine.state === "fault" ||
      machine.state === "idle"
    ) {
      setUartLog("");
      machine.load(activeAsm.image, activeAsm.entryAddr);
      for (let i = 0; i < machine.pinsInCount; i++) {
        machine.setPin(i, ((pinsInUI >>> i) & 1) === 1);
      }
    }
    setRunning(true);
  }, [asm, currentSourceKey, doAssemble, machine, pinsInUI]);

  const doPause = useCallback(() => setRunning(false), []);

  const doStep = useCallback(() => {
    setRunning(false);
    if (machine.state === "breakpoint") machine.resumeFromBreakpoint();
    if (machine.state !== "running") return;
    machine.step();
    const bytes = machine.drainTx();
    if (bytes.length) setUartLog((p) => p + bytesToText(bytes));
    setSnap(machine.snapshot());
  }, [machine]);

  const selectSample = useCallback(
    (id: string) => {
      const p = PROGRAMS.find((x) => x.id === id);
      if (!p) return;
      setSampleId(id);
      setSource(p.code);
      const targetChipId = p.chip ?? "pragati";
      bootMachine(resolveChip(targetChipId), targetChipId, p.code);
    },
    [bootMachine, resolveChip]
  );

  const doFabricate = useCallback((): FabricateResult => {
    const r = fabricate(gslSource, { parent: parentHash });
    setFabric(r);
    if (r.ok && r.chip && r.artifact) {
      setMyChip(r.chip);
      setImported(null);
      const art = r.artifact;
      toast({
        title: `Artifact ${art.integrity.artifactId} fabricated`,
        description: `${r.chip.extensions.size} extensions · ${r.vectorResults.length}/${r.vectorResults.length} vectors certified · ${art.resources.areaMM2} mm² · energy class ${art.resources.energyClass} — now in the socket.`,
      });
      bootMachine(r.chip, "my-chip", source);
    } else if (r.stage === "parse") {
      const first = r.errors[0];
      toast({
        title: "GSL compilation failed",
        description: first ? `Line ${first.line}: ${first.message}` : "Unknown error.",
        variant: "destructive",
      });
    } else if (r.stage === "lint") {
      const first = r.lint.find((f) => f.severity === "error");
      toast({
        title: "Lint errors block fabrication",
        description: first ? `${first.code}: ${first.message}` : "See Virtual Fab.",
        variant: "destructive",
      });
    } else if (r.stage === "vectors") {
      const fails = r.vectorResults.filter((v) => !v.pass).length;
      toast({
        title: "Self-certification failed",
        description: `${fails}/${r.vectorResults.length} vectors failed.`,
        variant: "destructive",
      });
    }
    return r;
  }, [gslSource, parentHash, bootMachine, source, toast]);

  const doExport = useCallback(() => {
    const art = fabric?.artifact ?? imported?.artifact;
    if (!art) {
      toast({
        title: "Nothing to export yet",
        description: "Fabricate a chip in the GSL tab, or import an artifact first.",
        variant: "destructive",
      });
      return;
    }
    const text = serializeArtifact(art);
    const blob = new Blob([text], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${art.chip.name}_${art.integrity.payloadHash.slice(0, 8)}.gsa`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    toast({
      title: `Exported ${art.integrity.artifactId}`,
      description: "Signed .gsa cloud-GDS artifact downloaded.",
    });
  }, [fabric, imported, toast]);

  const doImportFile = useCallback(
    async (file: File) => {
      const text = await file.text();
      const parsed = parseArtifact(text);
      if (!parsed.ok || !parsed.artifact) {
        toast({
          title: "Not a GSIC artifact",
          description: parsed.error ?? "Unknown error.",
          variant: "destructive",
        });
        return;
      }
      const art = parsed.artifact;
      const cert = certifyArtifact(art);
      if (!cert.integrityOk) {
        toast({
          title: "INTEGRITY FAILED — artifact rejected",
          description: `Embedded hash ${art.integrity.payloadHash.slice(0, 12)}… mismatch.`,
          variant: "destructive",
        });
        return;
      }
      const rc = compileGsl(art.source);
      if (!rc.ok || !rc.chip) {
        toast({
          title: "Embedded source no longer compiles",
          description: cert.compileError ?? "Unknown error.",
          variant: "destructive",
        });
        return;
      }
      setImported({ artifact: art, cert });
      setFabric(null);
      setMyChip(rc.chip);
      setGslSource(art.source);
      setParentHash(art.integrity.payloadHash);
      bootMachine(rc.chip, "my-chip", source);
    },
    [bootMachine, source, toast]
  );

  const togglePin = useCallback(
    (pin: number) => {
      const next = (pinsInUI ^ (1 << pin)) >>> 0;
      setPinsInUI(next);
      machine.setPin(pin, ((next >>> pin) & 1) === 1);
      setSnap(machine.snapshot());
    },
    [pinsInUI, machine]
  );

  const sendUart = useCallback(
    (text: string) => {
      machine.feedRx(text);
    },
    [machine]
  );

  const sendNewline = useCallback(() => {
    machine.feedRx("\n");
  }, [machine]);

  useEffect(() => {
    if (!running) return;
    const ips = SPEEDS[speedIdx].ips;
    const t = setInterval(() => {
      if (machine.state !== "running") {
        setRunning(false);
        setSnap(machine.snapshot());
        return;
      }
      machine.runBatch(ips);
      const bytes = machine.drainTx();
      if (bytes.length) setUartLog((p) => p + bytesToText(bytes));
      setSnap(machine.snapshot());
    }, 50);
    return () => clearInterval(t);
  }, [running, speedIdx, machine]);

  const currentLine = useMemo(() => {
    if (!asm || !snap) return null;
    const asmLine = asm.lineByAddr[snap.pc] ?? null;
    if (asmLine === null) return null;
    if (editorTab === "gscript" && gsBuild?.ok) {
      return gsBuild.gsLineByAsmLine[asmLine] ?? null;
    }
    return asmLine;
  }, [asm, snap, editorTab, gsBuild]);

  const disasmRows = useMemo(() => {
    if (!snap) return [];
    const base = Math.max(0, Math.min(snap.pc - 3, machine.memWords - 12));
    const rows: { addr: number; word: number; text: string; isPc: boolean }[] = [];
    for (let i = 0; i < 12; i++) {
      const addr = base + i;
      const word = machine.mem[addr] >>> 0;
      rows.push({
        addr,
        word,
        text: disassembleWord(word, asm?.symbols, machine.chip.extNames),
        isPc: addr === snap.pc,
      });
    }
    return rows;
  }, [snap, asm, machine]);

  const memRows = useMemo(() => {
    const rows: { addr: number; words: number[] }[] = [];
    const base = Math.max(0, Math.min(memBase, machine.memWords - 16));
    for (let r = 0; r < 16; r++) {
      const addr = base + r * 4;
      rows.push({ addr, words: [0, 1, 2, 3].map((k) => machine.mem[addr + k] >>> 0) });
    }
    return rows;
  }, [memBase, snap, machine]);

  const extensionRows = useMemo(() => {
    return [...machine.chip.extensions.values()].sort((a, b) => a.xcode - b.xcode);
  }, [machine]);

  const art = fabric?.artifact ?? imported?.artifact ?? null;
  const artLint: LintFinding[] = fabric?.lint ?? art?.lint ?? [];
  const artVectors: VectorResult[] =
    fabric?.vectorResults ?? imported?.cert.results ?? [];
  const cert = imported?.cert ?? null;
  const dieLayout = useMemo(() => (art ? layoutDie(art) : null), [art]);
  const vectorPassCount = artVectors.filter((v) => v.pass).length;

  const machineState = snap?.state ?? "idle";
  const stateBadge = running
    ? machineState
    : machineState === "running"
      ? "ready"
      : machineState;
  const stateStyle: Record<string, string> = {
    running: "border-emerald-500/50 bg-emerald-500/10 text-emerald-300",
    ready: "border-zinc-600 bg-zinc-800 text-zinc-300",
    halted: "border-zinc-600 bg-zinc-800 text-zinc-300",
    fault: "border-red-500/50 bg-red-500/10 text-red-300",
    breakpoint: "border-amber-500/50 bg-amber-500/10 text-amber-300",
    idle: "border-zinc-700 bg-zinc-900 text-zinc-500",
  };

  const sample = PROGRAMS.find((p) => p.id === sampleId) ?? PROGRAMS[0];
  const chip = machine.chip;

  return (
    <section
      id="foundry"
      aria-label="GSIC-21 4-Workspace Cloud-Chip Studio"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          if (editorTab === "gsl") {
            doFabricate();
          } else {
            const r = doAssemble();
            if (r.ok) setRunning(true);
          }
        }
      }}
      className="space-y-4"
    >
      {/* ---- Top Execution & Workspace Switcher Bar ---- */}
      <Card className="border-border/80 bg-card/70 backdrop-blur">
        <CardContent className="space-y-3 pt-4">
          {/* 4 Primary Workspace Switcher Pills */}
          <div
            role="tablist"
            aria-label="Studio Workspaces"
            className="grid grid-cols-2 gap-2 lg:grid-cols-4"
          >
            {STUDIO_WORKSPACES.map((ws) => {
              const Icon = ws.icon;
              const isActive = activeWs === ws.id;
              return (
                <button
                  key={ws.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  data-workspace={ws.id}
                  onClick={() => switchWorkspace(ws.id)}
                  className={cn(
                    "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-all",
                    isActive
                      ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-200 shadow-sm"
                      : "border-border/70 bg-zinc-900/50 text-zinc-400 hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-200"
                  )}
                >
                  <span
                    className={cn(
                      "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border",
                      isActive
                        ? "border-emerald-500/50 bg-emerald-500/20 text-emerald-300"
                        : "border-zinc-800 bg-zinc-950 text-zinc-500"
                    )}
                  >
                    <Icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-mono text-xs font-bold">
                      {ws.label}
                    </span>
                    <span className="block truncate font-mono text-[10px] text-zinc-500">
                      {ws.subtitle}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          <Separator />

          {/* Persistent Socket & Execution Controls */}
          <div className="flex flex-wrap items-center gap-2">
            <Select value={chipId} onValueChange={selectChip}>
              <SelectTrigger
                className="w-full gap-1.5 border-emerald-500/30 font-mono text-xs sm:w-60 [&>span]:min-w-0 [&>span]:truncate"
                aria-label="Chip in the socket"
              >
                <Layers className="h-3.5 w-3.5 text-emerald-400" aria-hidden />
                <SelectValue placeholder="Chip">
                  {chipId === "my-chip"
                    ? `★ MY CHIP${myChip ? ` — ${myChip.name}` : ""}`
                    : `${CHIP_ENTRIES.find((e) => e.id === chipId)?.label ?? chip.name}`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {CHIP_ENTRIES.map((e) => (
                  <SelectItem key={e.id} value={e.id} className="font-mono text-xs">
                    <span className="text-emerald-300">{e.label}</span>
                    <span className="ml-1.5 text-zinc-500">— {e.note}</span>
                  </SelectItem>
                ))}
                <SelectItem
                  value="my-chip"
                  disabled={!myChip}
                  className="font-mono text-xs"
                >
                  <span className={myChip ? "text-amber-300" : "text-zinc-600"}>
                    ★ MY CHIP
                  </span>
                  <span className="ml-1.5 text-zinc-500">
                    {myChip ? `— ${myChip.name}` : "— fabricate in GSL"}
                  </span>
                </SelectItem>
              </SelectContent>
            </Select>

            <Select value={sampleId} onValueChange={selectSample}>
              <SelectTrigger
                className="w-full font-mono text-xs sm:w-52 [&>span]:min-w-0 [&>span]:truncate"
                aria-label="Sample program"
              >
                <SelectValue placeholder="Sample program">
                  {sample.name}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                {PROGRAMS.map((p) => (
                  <SelectItem key={p.id} value={p.id} className="font-mono text-xs">
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              onClick={doAssemble}
              variant="outline"
              size="sm"
              className="gap-1.5 border-emerald-500/40 font-mono text-xs text-emerald-300 hover:bg-emerald-500/10"
            >
              {editorTab === "gsl" ? (
                <Hammer className="h-4 w-4" aria-hidden />
              ) : editorTab === "gscript" ? (
                <Sparkles className="h-4 w-4" aria-hidden />
              ) : (
                <CheckCircle2 className="h-4 w-4" aria-hidden />
              )}
              {editorTab === "gsl"
                ? "Fabricate"
                : editorTab === "gscript"
                  ? "Compile"
                  : "Assemble"}
            </Button>

            {running ? (
              <Button
                onClick={doPause}
                size="sm"
                className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
              >
                <Pause className="h-4 w-4" aria-hidden />
                Pause
              </Button>
            ) : (
              <Button
                onClick={doRun}
                size="sm"
                className="gap-1.5 bg-emerald-500 font-mono text-xs text-zinc-950 hover:bg-emerald-400"
              >
                <Play className="h-4 w-4" aria-hidden />
                Run
              </Button>
            )}

            <Button
              onClick={doStep}
              variant="outline"
              size="sm"
              className="gap-1.5 border-border font-mono text-xs"
            >
              <SkipForward className="h-4 w-4" aria-hidden />
              Step
            </Button>

            <Button
              onClick={doReset}
              variant="outline"
              size="sm"
              className="gap-1.5 border-border font-mono text-xs"
            >
              <RotateCcw className="h-4 w-4" aria-hidden />
              Reset
            </Button>

            <div className="ml-auto flex flex-wrap items-center gap-2">
              <Badge
                variant="outline"
                className={cn("font-mono text-[11px]", stateStyle[stateBadge])}
              >
                {stateBadge.toUpperCase()}
                {snap?.exitCode !== null && snap?.exitCode !== undefined
                  ? ` · EXIT ${snap.exitCode}`
                  : ""}
              </Badge>
              <Badge variant="outline" className="border-border font-mono text-[11px] text-zinc-400">
                CYCLE {snap?.cycle ?? 0}
              </Badge>
              <Badge variant="outline" className="border-border font-mono text-[11px] text-amber-400/90">
                EREG {snap?.ereg ?? 0} nJ
              </Badge>
              <div className="flex items-center gap-1.5">
                <Zap className="h-3.5 w-3.5 text-amber-400" aria-hidden />
                <Select value={String(speedIdx)} onValueChange={(v) => setSpeedIdx(Number(v))}>
                  <SelectTrigger className="h-8 w-20 font-mono text-xs" aria-label="Clock speed">
                    <SelectValue>{SPEEDS[speedIdx]?.label ?? "4k×"}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {SPEEDS.map((s, i) => (
                      <SelectItem key={s.label} value={String(i)} className="font-mono text-xs">
                        {s.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* =====================================================================
          WORKSPACE 1: CORE & OS LAB (Editor + Registers/MMU/Disasm + Pins + UART + VCD)
         ===================================================================== */}
      {mountedWs["core-os"] && (
        <div
          className={cn("space-y-4", activeWs !== "core-os" && "hidden")}
          data-workspace-panel="core-os"
        >
          <div className="grid gap-4 lg:grid-cols-12">
            {/* CodeMirror 6-grade syntax-highlighted editor */}
            <Card className="lg:col-span-5">
              <CardHeader className="pb-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Tabs
                    value={editorTab}
                    onValueChange={(v) => setEditorTab(v as "gasm" | "gsl" | "gscript")}
                  >
                    <TabsList className="font-mono">
                      <TabsTrigger value="gasm" className="font-mono text-xs">
                        GASM PROGRAM
                      </TabsTrigger>
                      <TabsTrigger value="gscript" className="font-mono text-xs text-sky-300">
                        GSCRIPT
                      </TabsTrigger>
                      <TabsTrigger value="gsl" className="font-mono text-xs">
                        GSL CHIP
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>
                <CardDescription className="font-mono text-[11px]">
                  {editorTab === "gasm"
                    ? `${sample.name} — Ctrl/⌘+Enter assemble & run · Tab inserts 2 spaces cleanly`
                    : editorTab === "gscript"
                      ? "Ctrl/⌘+Enter → compile GScript → GASM → run"
                      : "Ctrl/⌘+Enter → fabricate signed .gsa cloud-GDS artifact"}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {editorTab === "gasm" ? (
                  <>
                    <div className="h-[26rem] lg:h-[32rem]">
                      <CodeEditor
                        value={source}
                        onChange={setSource}
                        language="gasm"
                        errors={asm?.errors ?? []}
                        currentLine={currentLine}
                      />
                    </div>
                    {asm && asm.errors.length > 0 && (
                      <div
                        role="alert"
                        className="max-h-32 space-y-1 overflow-y-auto rounded-md border border-red-500/30 bg-red-500/5 p-2"
                      >
                        {asm.errors.map((e, i) => (
                          <p key={i} className="font-mono text-[11px] text-red-300">
                            <AlertTriangle className="mr-1 inline h-3 w-3" aria-hidden />
                            line {e.line}: {e.message}
                          </p>
                        ))}
                      </div>
                    )}
                    {asm && asm.ok && (
                      <p className="font-mono text-[11px] text-emerald-500/80">
                        ✓ assembled · {asm.image.length} words · entry 0x
                        {asm.entryAddr.toString(16)} · {Object.keys(asm.symbols).length} symbols
                      </p>
                    )}
                  </>
                ) : editorTab === "gscript" ? (
                  <>
                    <div className="flex flex-wrap items-center gap-2">
                      <Select
                        value={gsSampleId}
                        onValueChange={(id) => {
                          const s = GSCRIPT_SAMPLES.find((x) => x.id === id);
                          if (!s) return;
                          setGsSampleId(id);
                          setGsSource(s.code);
                          setGsBuild(null);
                        }}
                      >
                        <SelectTrigger
                          className="w-full gap-1.5 font-mono text-xs sm:w-56 [&>span]:min-w-0 [&>span]:truncate"
                          aria-label="GScript sample"
                        >
                          <SelectValue placeholder="GScript sample" />
                        </SelectTrigger>
                        <SelectContent>
                          {GSCRIPT_SAMPLES.map((s) => (
                            <SelectItem key={s.id} value={s.id} className="font-mono text-xs">
                              <span className="text-sky-300">{s.name}</span>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Button
                        onClick={doAssemble}
                        size="sm"
                        className="gap-1.5 bg-sky-500 font-mono text-xs text-zinc-950 hover:bg-sky-400"
                      >
                        <Play className="h-4 w-4" aria-hidden />
                        Compile GScript
                      </Button>
                    </div>
                    <div className="h-[24rem] lg:h-[28rem]">
                      <CodeEditor
                        value={gsSource}
                        onChange={setGsSource}
                        language="gscript"
                        errors={gsBuild && !gsBuild.ok ? gsBuild.errors : []}
                        currentLine={currentLine}
                      />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="h-[26rem] lg:h-[30rem]">
                      <CodeEditor
                        value={gslSource}
                        onChange={setGslSource}
                        language="gsl"
                        errors={fabric?.errors ?? []}
                      />
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={doFabricate}
                        size="sm"
                        className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
                      >
                        <Hammer className="h-4 w-4" aria-hidden />
                        Fabricate Chip
                      </Button>
                      {(fabric?.artifact ?? imported?.artifact) && (
                        <span className="font-mono text-[11px] text-emerald-400/90">
                          ▣ {(fabric?.artifact ?? imported?.artifact)!.integrity.artifactId}
                        </span>
                      )}
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Right column: Register File + Core/OS Inspector (Disasm, Memory, VCD Waveform, 64-Bit SoC, Kernel, POSIX, Verify) */}
            <div className="space-y-4 lg:col-span-7">
              <Card>
                <CardHeader className="pb-3">
                  <CardTitle className="font-mono text-sm">REGISTER FILE &amp; FLAGS</CardTitle>
                  <CardDescription className="font-mono text-[11px]">
                    {chip.name} · AISC-1 / RV64GC-X compatible core
                    {chip.regs.length > 0 ? ` + ${chip.regs.length} chip registers` : ""}
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {Array.from({ length: 16 }, (_, i) => {
                      const v = snap?.regs[i] ?? 0;
                      return (
                        <div
                          key={i}
                          className={cn(
                            "rounded-md border px-2 py-1.5 font-mono",
                            i === 14 || i === 15
                              ? "border-amber-500/30 bg-amber-500/5"
                              : "border-border bg-zinc-900/60"
                          )}
                          title={
                            i === 14
                              ? "LR — link register"
                              : i === 15
                                ? "SP — stack pointer"
                                : `R${i}`
                          }
                        >
                          <div className="flex items-baseline justify-between">
                            <span className="text-[10px] text-zinc-500">R{i}</span>
                            <span className="text-[11px] tabular-nums text-zinc-400">{v}</span>
                          </div>
                          <div className="text-[13px] font-semibold tabular-nums text-emerald-300">
                            0x{hex32(v)}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                  <Separator />
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <div className="rounded-md border border-border bg-zinc-900/60 px-2 py-1.5 font-mono">
                      <div className="text-[10px] text-zinc-500">PC</div>
                      <div className="text-[13px] font-semibold tabular-nums text-emerald-300">
                        0x{(snap?.pc ?? 0).toString(16).padStart(4, "0")}
                      </div>
                    </div>
                    <div className="rounded-md border border-border bg-zinc-900/60 px-2 py-1.5 font-mono">
                      <div className="text-[10px] text-zinc-500">CYCLE</div>
                      <div className="text-[13px] font-semibold tabular-nums text-zinc-200">
                        {snap?.cycle ?? 0}
                      </div>
                    </div>
                    <div className="rounded-md border border-border bg-zinc-900/60 px-2 py-1.5 font-mono">
                      <div className="text-[10px] text-zinc-500">EREG (nJ)</div>
                      <div className="text-[13px] font-semibold tabular-nums text-amber-300">
                        {snap?.ereg ?? 0}
                      </div>
                    </div>
                    <div className="rounded-md border border-border bg-zinc-900/60 px-2 py-1.5 font-mono">
                      <div className="text-[10px] text-zinc-500">FLAGS</div>
                      <div className="flex gap-1 pt-0.5">
                        {(["z", "n", "c", "v"] as const).map((f) => (
                          <span
                            key={f}
                            className={cn(
                              "flex h-5 w-5 items-center justify-center rounded text-[10px] font-bold",
                              snap?.flags[f]
                                ? "bg-emerald-500/25 text-emerald-300"
                                : "bg-zinc-800 text-zinc-600"
                            )}
                          >
                            {f.toUpperCase()}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                  {snap?.fault && (
                    <p
                      role="alert"
                      className="rounded-md border border-red-500/40 bg-red-500/10 p-2 font-mono text-[11px] text-red-300"
                    >
                      ⚠ FAULT — {snap.fault}
                    </p>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="pt-4">
                  <Tabs
                    value={coreSubTab}
                    onValueChange={(v) => setCoreSubTab(v as typeof coreSubTab)}
                  >
                    <TabsList className="h-auto flex-wrap font-mono">
                      <TabsTrigger value="disasm" className="gap-1 font-mono text-xs">
                        <Terminal className="h-3.5 w-3.5" aria-hidden />
                        DISASSEMBLY
                      </TabsTrigger>
                      <TabsTrigger value="memory" className="gap-1 font-mono text-xs">
                        <Layers className="h-3.5 w-3.5" aria-hidden />
                        MEMORY &amp; MMU
                      </TabsTrigger>
                      <TabsTrigger value="vcd" className="gap-1 font-mono text-xs text-emerald-300">
                        <Activity className="h-3.5 w-3.5" aria-hidden />
                        VCD WAVEFORM
                      </TabsTrigger>
                      <TabsTrigger value="soc64" className="gap-1 font-mono text-xs text-sky-300">
                        <Cpu className="h-3.5 w-3.5" aria-hidden />
                        64-BIT RV64GC-X
                      </TabsTrigger>
                      <TabsTrigger value="kernel" className="gap-1 font-mono text-xs text-cyan-300">
                        <Zap className="h-3.5 w-3.5" aria-hidden />
                        LINUX KERNEL
                      </TabsTrigger>
                      <TabsTrigger value="posix" className="gap-1 font-mono text-xs text-teal-300">
                        <FileJson className="h-3.5 w-3.5" aria-hidden />
                        POSIX
                      </TabsTrigger>
                      <TabsTrigger value="verify" className="gap-1 font-mono text-xs text-lime-300">
                        <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                        VERIFY &amp; POWER
                      </TabsTrigger>
                    </TabsList>

                    <TabsContent value="disasm">
                      <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-zinc-950 font-mono text-[12px]">
                        {disasmRows.map((r) => (
                          <div
                            key={r.addr}
                            className={cn(
                              "flex items-center gap-3 px-3 py-1",
                              r.isPc && "bg-emerald-500/10"
                            )}
                          >
                            <span
                              className={cn(
                                "w-12 text-right tabular-nums",
                                r.isPc ? "text-emerald-400" : "text-zinc-600"
                              )}
                            >
                              {r.isPc ? "▶" : ""}0x{r.addr.toString(16).padStart(4, "0")}
                            </span>
                            <span className="w-20 tabular-nums text-zinc-600">
                              {hex32(r.word)}
                            </span>
                            <span
                              className={cn(
                                r.isPc ? "font-semibold text-emerald-200" : "text-zinc-300"
                              )}
                            >
                              {r.text}
                            </span>
                          </div>
                        ))}
                      </div>
                    </TabsContent>

                    <TabsContent value="memory">
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <Input
                            type="number"
                            min={0}
                            max={machine.memAddrMax}
                            value={memBase}
                            onChange={(e) => {
                              setMemFollow(null as unknown as number);
                              setMemBase(
                                Math.max(
                                  0,
                                  Math.min(
                                    Number(e.target.value) || 0,
                                    machine.memAddrMax - 63
                                  )
                                )
                              );
                            }}
                            className="w-28 font-mono text-xs"
                            aria-label="Memory base address"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-mono text-xs"
                            onClick={() => setMemBase((b) => Math.max(0, b - 64))}
                          >
                            ◀ 64
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-mono text-xs"
                            onClick={() =>
                              setMemBase((b) => Math.min(machine.memAddrMax - 63, b + 64))
                            }
                          >
                            64 ▶
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            className="font-mono text-xs text-emerald-300"
                            onClick={() => setMemBase(Math.max(0, (snap?.pc ?? 0) - 8))}
                          >
                            @PC
                          </Button>
                        </div>
                        <div className="max-h-72 overflow-y-auto rounded-md border border-border bg-zinc-950 font-mono text-[12px]">
                          {memRows.map((row) => (
                            <div key={row.addr} className="flex gap-3 px-3 py-1">
                              <span className="w-12 text-right tabular-nums text-zinc-600">
                                0x{row.addr.toString(16).padStart(4, "0")}
                              </span>
                              {row.words.map((w, k) => (
                                <span
                                  key={k}
                                  className={cn(
                                    "w-24 tabular-nums",
                                    w === 0 ? "text-zinc-700" : "text-amber-200/90"
                                  )}
                                >
                                  {hex32(w)}
                                </span>
                              ))}
                            </div>
                          ))}
                        </div>
                      </div>
                    </TabsContent>

                    <TabsContent value="vcd">
                      <VcdWaveformViewer
                        chip={machine.chip}
                        image={asm?.ok ? asm.image : []}
                        entryAddr={asm?.ok ? asm.entryAddr : 0}
                        programName={sample.name}
                      />
                    </TabsContent>

                    <TabsContent value="soc64">
                      <PrimarySoCPanel />
                    </TabsContent>

                    <TabsContent value="kernel">
                      <KernelPanel />
                    </TabsContent>

                    <TabsContent value="posix">
                      <PosixPanel />
                    </TabsContent>

                    <TabsContent value="verify">
                      <div className="space-y-4">
                        <VerifyPanel gasm={source} programName={sample.name} />
                        <PowerPanel gasm={source} programName={sample.name} />
                        <SecPanel gasm={source} programName={sample.name} />
                        <ObservePanel
                          gasm={source}
                          chip={machine.chip}
                          programName={sample.name}
                        />
                      </div>
                    </TabsContent>
                  </Tabs>
                </CardContent>
              </Card>
            </div>
          </div>

          {/* Responsive PinBoard (grid-cols-4 sm:grid-cols-8) + UART Console */}
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="font-mono text-sm">VIRTUAL PIN BOARD</CardTitle>
                <CardDescription className="font-mono text-[11px]">
                  {chip.banksIn.length + chip.banksOut.length > 0
                    ? `${chip.name} pin banks — responsive 4/8-col layout`
                    : "64 pins — wire them to physical devices in Cloud & Devices"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                <PinBoard
                  pinsIn={pinsInUI}
                  pinsOut={snap?.pinsOut ?? 0}
                  onToggle={togglePin}
                  banksIn={chip.banksIn}
                  banksOut={chip.banksOut}
                  countIn={chip.pinsInCount}
                  countOut={chip.pinsOutCount}
                />
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="pb-3">
                <CardTitle className="font-mono text-sm">SERIAL CONSOLE (UART)</CardTitle>
                <CardDescription className="font-mono text-[11px]">
                  TXP / RXP — real-time bidirectional serial console
                </CardDescription>
              </CardHeader>
              <CardContent className="h-full">
                <UartConsole log={uartLog} onSend={sendUart} onSendNewline={sendNewline} />
              </CardContent>
            </Card>
          </div>
        </div>
      )}

      {/* =====================================================================
          WORKSPACE 2: HYPER-FABRIC & AI (GSL v2 + TEJAS-X WebGPU + MANAS-X AI + OMKAR-X SoC)
         ===================================================================== */}
      {mountedWs["fabric-ai"] && (
        <div
          className={cn("space-y-4", activeWs !== "fabric-ai" && "hidden")}
          data-workspace-panel="fabric-ai"
        >
          <Card>
            <CardContent className="pt-4">
              <Tabs
                value={fabricSubTab}
                onValueChange={(v) => setFabricSubTab(v as typeof fabricSubTab)}
              >
                <TabsList className="h-auto flex-wrap font-mono">
                  <TabsTrigger value="fab" className="gap-1 font-mono text-xs">
                    <Hammer className="h-3.5 w-3.5" aria-hidden />
                    GSL v2 &amp; VIRTUAL FAB
                  </TabsTrigger>
                  <TabsTrigger value="tejas" className="gap-1 font-mono text-xs text-violet-300">
                    <Zap className="h-3.5 w-3.5" aria-hidden />
                    TEJAS-X / WEBGPU RUNNER
                  </TabsTrigger>
                  <TabsTrigger value="manas" className="gap-1 font-mono text-xs text-fuchsia-300">
                    <Sparkles className="h-3.5 w-3.5" aria-hidden />
                    MANAS-X ONNX/GGUF AI STUDIO
                  </TabsTrigger>
                  <TabsTrigger value="omkar" className="gap-1 font-mono text-xs text-rose-300">
                    <Cpu className="h-3.5 w-3.5" aria-hidden />
                    OMKAR-X SOC MODELER
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="fab" className="space-y-4 pt-3">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".gsa,.json,application/json"
                    className="hidden"
                    aria-label="Import a .gsa artifact"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void doImportFile(f);
                      e.target.value = "";
                    }}
                  />
                  <div className="grid gap-4 lg:grid-cols-12">
                    <div className="space-y-3 lg:col-span-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-zinc-200">
                          GSL v2 EXTENSION EDITOR ({gslChipName})
                        </span>
                        <div className="flex items-center gap-1.5">
                          <Button
                            onClick={doFabricate}
                            size="sm"
                            className="gap-1.5 bg-amber-500 font-mono text-xs text-zinc-950 hover:bg-amber-400"
                          >
                            <Hammer className="h-3.5 w-3.5" aria-hidden />
                            Fabricate .gsa
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={doExport}
                            className="gap-1 border-emerald-500/40 font-mono text-xs text-emerald-300"
                          >
                            <Download className="h-3.5 w-3.5" aria-hidden />
                            Export
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => fileInputRef.current?.click()}
                            className="gap-1 border-sky-500/40 font-mono text-xs text-sky-300"
                          >
                            <Upload className="h-3.5 w-3.5" aria-hidden />
                            Import
                          </Button>
                        </div>
                      </div>
                      <div className="h-[26rem]">
                        <CodeEditor
                          value={gslSource}
                          onChange={setGslSource}
                          language="gsl"
                          errors={fabric?.errors ?? []}
                        />
                      </div>
                    </div>

                    <div className="space-y-3 lg:col-span-7">
                      <div className="rounded-md border border-emerald-500/25 bg-emerald-500/5 p-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <Package className="h-4 w-4 text-emerald-400" aria-hidden />
                          <span className="font-mono text-sm font-bold text-emerald-200">
                            {chip.name}
                          </span>
                          <Badge
                            variant="outline"
                            className="border-emerald-500/40 font-mono text-[10px] text-emerald-300"
                          >
                            {chip.origin === "gsl" ? "GSL-COMPILED" : "BUILT-IN"}
                          </Badge>
                          <span className="font-mono text-[10px] text-zinc-500">
                            {extensionRows.length} XINS extensions
                          </span>
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-zinc-400">{chip.desc}</p>
                      </div>

                      {art ? (
                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <StageChip label="PARSE" ok={fabric ? fabric.stage !== "parse" : true} />
                            <StageChip
                              label="LINT"
                              ok={fabric ? fabric.stage !== "lint" : true}
                              detail={`${artLint.filter((f) => f.severity === "error").length}e`}
                            />
                            <StageChip
                              label="RESOURCES"
                              ok={true}
                              detail={`${art.resources.areaMM2} mm²`}
                            />
                            <StageChip
                              label="VECTORS"
                              ok={vectorPassCount === artVectors.length}
                              detail={`${vectorPassCount}/${artVectors.length}`}
                            />
                            <StageChip
                              label={cert ? "INTEGRITY" : "SIGN"}
                              ok={cert ? cert.integrityOk : true}
                            />
                          </div>
                          <div className="grid gap-3 md:grid-cols-2">
                            <div className="overflow-hidden rounded-md border border-border bg-zinc-950">
                              {dieLayout && <DieMap layout={dieLayout} />}
                            </div>
                            <div className="space-y-2">
                              <div className="grid grid-cols-2 gap-2">
                                <div className="rounded-md border border-border bg-zinc-900/60 px-2.5 py-2 font-mono">
                                  <div className="text-[10px] text-zinc-500">DIE AREA</div>
                                  <div className="text-[15px] font-bold text-emerald-300">
                                    {art.resources.areaMM2} mm²
                                  </div>
                                </div>
                                <div className="rounded-md border border-amber-500/25 bg-amber-500/5 px-2.5 py-2 font-mono">
                                  <div className="text-[10px] text-amber-500/80">ENERGY CLASS</div>
                                  <div className="text-[15px] font-bold text-amber-200">
                                    {art.resources.energyClass}
                                  </div>
                                </div>
                              </div>
                              <div className="max-h-40 overflow-y-auto rounded-md border border-border bg-zinc-950">
                                {artLint.map((f, i) => (
                                  <div
                                    key={i}
                                    className="flex items-start gap-2 border-b border-border/30 px-3 py-1.5 last:border-b-0"
                                  >
                                    <span
                                      className={cn(
                                        "shrink-0 rounded border px-1 py-0.5 font-mono text-[9px] font-bold uppercase",
                                        LINT_SEVERITY_STYLES[f.severity]
                                      )}
                                    >
                                      {f.severity}
                                    </span>
                                    <span className="font-mono text-[11px] text-zinc-300">
                                      {f.message}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          </div>
                          <details className="rounded-md border border-border bg-zinc-950">
                            <summary className="cursor-pointer px-3 py-1.5 font-mono text-[10px] uppercase tracking-widest text-zinc-500">
                              <FileJson className="mr-1.5 inline h-3 w-3" aria-hidden />
                              Artifact JSON · GAF-1 ({art.integrity.artifactId})
                            </summary>
                            <pre className="max-h-48 overflow-auto px-3 pb-3 font-mono text-[10px] text-zinc-400">
                              {serializeArtifact(art)}
                            </pre>
                          </details>
                        </div>
                      ) : (
                        <div className="rounded-md border border-dashed border-zinc-700 bg-zinc-950/50 p-6 text-center">
                          <Hammer className="mx-auto h-6 w-6 text-amber-400" aria-hidden />
                          <p className="mt-2 font-mono text-xs text-zinc-300">
                            Click &ldquo;Fabricate .gsa&rdquo; to compile GSL v2 extensions, run
                            self-certifying vectors, and generate a content-addressed die artifact.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                </TabsContent>

                <TabsContent value="tejas" className="pt-3">
                  <TejasPanel
                    key={`tejas-${handoff?.kind === "kernel" ? handoff.token : 0}`}
                    inject={handoff?.kind === "kernel" ? { text: handoff.text } : null}
                  />
                </TabsContent>

                <TabsContent value="manas" className="space-y-4 pt-3">
                  <CortexPanel />
                  <TensorPanel />
                </TabsContent>

                <TabsContent value="omkar" className="space-y-4 pt-3">
                  <OmkarPanel />
                  <TurboPanel gasm={source} chip={machine.chip} programName={sample.name} />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>
      )}

      {/* =====================================================================
          WORKSPACE 3: CLOUD & DEVICES (GSP-2 Cloud + QR Phone Shell + ESP32/RPi + SystemVerilog/FPGA/Sky130)
         ===================================================================== */}
      {mountedWs["cloud-devices"] && (
        <div
          className={cn("space-y-4", activeWs !== "cloud-devices" && "hidden")}
          data-workspace-panel="cloud-devices"
        >
          <Card>
            <CardContent className="pt-4">
              <Tabs
                value={cloudSubTab}
                onValueChange={(v) => setCloudSubTab(v as typeof cloudSubTab)}
              >
                <TabsList className="h-auto flex-wrap font-mono">
                  <TabsTrigger value="cloud" className="gap-1 font-mono text-xs text-emerald-300">
                    <Cloud className="h-3.5 w-3.5" aria-hidden />
                    GSP-2 CLOUD &amp; QR PHONE SHELL
                  </TabsTrigger>
                  <TabsTrigger value="bridge" className="gap-1 font-mono text-xs text-cyan-300">
                    <Smartphone className="h-3.5 w-3.5" aria-hidden />
                    ESP32 / RPI BRIDGE
                  </TabsTrigger>
                  <TabsTrigger value="silicon" className="gap-1 font-mono text-xs text-orange-300">
                    <Package className="h-3.5 w-3.5" aria-hidden />
                    SYSTEMVERILOG / FPGA / SKY130
                  </TabsTrigger>
                  <TabsTrigger value="cluster" className="gap-1 font-mono text-xs text-amber-300">
                    <Layers className="h-3.5 w-3.5" aria-hidden />
                    CLUSTER &amp; MESH
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="cloud" className="space-y-4 pt-3">
                  {/* QR Phone Primary/Secondary Shell Quick Banner */}
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-cyan-500/30 bg-cyan-500/5 p-3">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-lg border border-cyan-500/40 bg-cyan-500/10">
                        <QrCode className="h-5 w-5 text-cyan-300" aria-hidden />
                      </span>
                      <div>
                        <p className="font-mono text-xs font-bold text-cyan-200">
                          QR PHONE PRIMARY / SECONDARY DEVICE SHELL (GSIC-SPLIT &amp; GBP-2)
                        </p>
                        <p className="font-mono text-[11px] text-zinc-400">
                          Pair any smartphone, tablet, or thin client as a 60 fps Primary Cloud-OS
                          screen or Secondary MANAS-X AI &amp; sensor coprocessor.
                        </p>
                      </div>
                    </div>
                    <Button
                      asChild
                      size="sm"
                      className="bg-cyan-500 font-mono text-xs font-bold text-zinc-950 hover:bg-cyan-400"
                    >
                      <Link href="/device">
                        <Smartphone className="mr-1.5 h-4 w-4" aria-hidden />
                        Launch Phone Shell (/device)
                      </Link>
                    </Button>
                  </div>

                  <IndustrialScalePanel chipName={machine.chip.name} />

                  <CloudChip
                    gasm={source}
                    programName={sample.name}
                    artifactText={art ? serializeArtifact(art) : null}
                    artifactId={art?.integrity.artifactId ?? null}
                  />
                </TabsContent>

                <TabsContent value="bridge" className="pt-3">
                  <BridgePanel
                    gasm={source}
                    programName={sample.name}
                    makeMachine={() => {
                      const chipDef = machine.chip;
                      const r = assemble(source, chipDef.extNames);
                      if (!r.ok) {
                        throw new Error(
                          `Program does not assemble on ${chipDef.name}: ${r.errors[0]?.message ?? "unknown error"}`
                        );
                      }
                      const m = new Machine(chipDef);
                      m.load(r.image, r.entryAddr);
                      return m;
                    }}
                  />
                </TabsContent>

                <TabsContent value="silicon" className="space-y-4 pt-3">
                  <SynthPanel gslSource={gslSource} onLoadSample={setGslSource} />
                  <FabPanel chipName={gslChipName} />
                  <SiliconPanel />
                </TabsContent>

                <TabsContent value="cluster" className="space-y-4 pt-3">
                  <ClusterPanel
                    myChip={myChip}
                    key={`cluster-${handoff?.kind === "board" ? handoff.token : 0}`}
                    inject={handoff?.kind === "board" ? { text: handoff.text } : null}
                  />
                  <SystemPanel
                    key={`system-${handoff?.kind === "system" ? handoff.token : 0}`}
                    inject={handoff?.kind === "system" ? { text: handoff.text } : null}
                  />
                  <MeshPanel />
                  <NetPanel />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>
      )}

      {/* =====================================================================
          WORKSPACE 4: ACADEMY & REGISTRY (18-Lab Academy + Federated Chip Registry + GSpec)
         ===================================================================== */}
      {mountedWs["academy-registry"] && (
        <div
          className={cn("space-y-4", activeWs !== "academy-registry" && "hidden")}
          data-workspace-panel="academy-registry"
        >
          <Card>
            <CardContent className="pt-4">
              <Tabs
                value={academySubTab}
                onValueChange={(v) => setAcademySubTab(v as typeof academySubTab)}
              >
                <TabsList className="h-auto flex-wrap font-mono">
                  <TabsTrigger value="academy" className="gap-1 font-mono text-xs text-lime-200">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden />
                    18-LAB INTERACTIVE ACADEMY
                  </TabsTrigger>
                  <TabsTrigger value="registry" className="gap-1 font-mono text-xs text-indigo-300">
                    <GitFork className="h-3.5 w-3.5" aria-hidden />
                    FEDERATED CHIP REGISTRY
                  </TabsTrigger>
                  <TabsTrigger value="specs" className="gap-1 font-mono text-xs text-amber-200">
                    <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
                    GSPEC CONTRACTS &amp; STANDARDS
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="academy" className="pt-3">
                  <AcademyPanel />
                </TabsContent>

                <TabsContent value="registry" className="pt-3">
                  <RegistryPanel
                    gslSource={gslSource}
                    gasm={source}
                    programName={sample.name}
                    onInstallChip={installChipFromRegistry}
                    onInstallProgram={installProgramFromRegistry}
                    onInstallBoard={(src) => handoffTo("board", src, "cloud-devices")}
                    onInstallSystem={(json) => handoffTo("system", json, "cloud-devices")}
                    onInstallKernel={(src) => handoffTo("kernel", src, "fabric-ai")}
                  />
                </TabsContent>

                <TabsContent value="specs" className="space-y-4 pt-3">
                  <SpecPanel />
                  <StandardsPanel />
                  <VishwaPanel />
                </TabsContent>
              </Tabs>
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
