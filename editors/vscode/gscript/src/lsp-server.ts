/**
 * ============================================================================
 *  GSIC-21 · Language Server Protocol (LSP) Engine (`editors/vscode`)
 * ============================================================================
 *  Provides real-time Diagnostics, Hover, Go-to-Definition, and One-Click
 *  Command Execution (`gsic21.run`, `gsic21.deploy`, `gsic21.twinProof`)
 *  across:
 *    - `.gsl`                (GSIC Silicon Language)
 *    - `.gasm`               (GSIC Assembly)
 *    - `.gscript`            (GScript — avoids `.gs` Google Apps Script collision)
 *    - `gsic.manifest.yaml`  (Cloud-Chip & Silicon Manifest)
 * ============================================================================
 */

import { INSTRUCTIONS, BY_MNEMONIC } from "../../../../src/lib/gsic/isa-spec";
import { assemble } from "../../../../src/lib/gsic/assembler";
import { compileGsl } from "../../../../src/lib/gsic/gsl";
import { compileGscript } from "../../../../src/lib/gsic/gscript";
import { runGsic21Cli } from "../../../../packages/cli/bin/gsic21";

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspDiagnostic {
  range: LspRange;
  severity: 1 | 2 | 3 | 4; // 1=Error, 2=Warning, 3=Information, 4=Hint
  code: string;
  source: "gsic21-lsp";
  message: string;
}

export interface LspHover {
  contents: {
    kind: "markdown";
    value: string;
  };
  range?: LspRange;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export type GsicDocumentKind = "gsl" | "gasm" | "gscript" | "manifest" | "unknown";

export function detectDocumentKind(uri: string): GsicDocumentKind {
  const lower = uri.toLowerCase();
  if (lower.endsWith(".gsl")) return "gsl";
  if (lower.endsWith(".gasm")) return "gasm";
  if (lower.endsWith(".gscript")) return "gscript";
  if (lower.endsWith("gsic.manifest.yaml") || lower.endsWith("gsic.manifest.yml")) return "manifest";
  return "unknown";
}

export function computeDiagnostics(uri: string, text: string): LspDiagnostic[] {
  const kind = detectDocumentKind(uri);
  const diags: LspDiagnostic[] = [];

  if (kind === "gasm") {
    const extMap = new Map<string, number>([
      ["CRC8", 0],
      ["SENS", 1],
      ["PACK", 2],
      ["MULH", 0],
      ["SQRT", 1],
      ["POPC", 2],
      ["CLZ", 3],
      ["BSWAP", 4],
    ]);
    const res = assemble(text, extMap);
    for (const err of res.errors) {
      const lineIdx = Math.max(0, (err.line ?? 1) - 1);
      diags.push({
        range: {
          start: { line: lineIdx, character: 0 },
          end: { line: lineIdx, character: 80 },
        },
        severity: 1,
        code: "GASM-ERR",
        source: "gsic21-lsp",
        message: err.message,
      });
    }
    return diags;
  }

  if (kind === "gsl") {
    const res = compileGsl(text);
    for (const err of res.errors) {
      const lineIdx = Math.max(0, (err.line ?? 1) - 1);
      diags.push({
        range: {
          start: { line: lineIdx, character: 0 },
          end: { line: lineIdx, character: 80 },
        },
        severity: 1,
        code: "GSL-ERR",
        source: "gsic21-lsp",
        message: err.message,
      });
    }
    return diags;
  }

  if (kind === "gscript") {
    const res = compileGscript(text);
    if (!res.ok) {
      for (const err of res.errors) {
        const lineIdx = Math.max(0, (err.line ?? 1) - 1);
        diags.push({
          range: {
            start: { line: lineIdx, character: 0 },
            end: { line: lineIdx, character: 80 },
          },
          severity: 1,
          code: err.code ?? "GSCRIPT-ERR",
          source: "gsic21-lsp",
          message: err.message,
        });
      }
    }
    return diags;
  }

  if (kind === "manifest") {
    const lines = text.split(/\r?\n/);
    const hasApiVersion = lines.some((l) => /^apiVersion:\s*gsic\.dev\//.test(l.trim()));
    const hasKind = lines.some((l) => /^kind:\s*ChipManifest/.test(l.trim()));
    if (!hasApiVersion) {
      diags.push({
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 40 } },
        severity: 1,
        code: "MANIFEST-E01",
        source: "gsic21-lsp",
        message: "Missing required 'apiVersion: gsic.dev/v2' in gsic.manifest.yaml",
      });
    }
    if (!hasKind) {
      diags.push({
        range: { start: { line: 0, character: 0 }, end: { line: 0, character: 40 } },
        severity: 1,
        code: "MANIFEST-E02",
        source: "gsic21-lsp",
        message: "Missing required 'kind: ChipManifest' in gsic.manifest.yaml",
      });
    }
    return diags;
  }

  return diags;
}

function normalizePosition(posOrLine: LspPosition | number, character?: number): LspPosition {
  if (typeof posOrLine === "number") {
    return { line: posOrLine, character: character ?? 0 };
  }
  return posOrLine;
}

function wordAtPosition(text: string, pos: LspPosition): { word: string; range: LspRange } | null {
  const lines = text.split(/\r?\n/);
  const line = lines[pos.line];
  if (line === undefined) return null;
  let start = pos.character;
  let end = pos.character;
  while (start > 0 && /[A-Za-z0-9_.]/.test(line[start - 1])) start--;
  while (end < line.length && /[A-Za-z0-9_.]/.test(line[end])) end++;
  const word = line.slice(start, end);
  if (!word) return null;
  return {
    word,
    range: {
      start: { line: pos.line, character: start },
      end: { line: pos.line, character: end },
    },
  };
}

export function computeHover(
  uri: string,
  text: string,
  posOrLine: LspPosition | number,
  character?: number
): LspHover | null {
  const pos = normalizePosition(posOrLine, character);
  const hit = wordAtPosition(text, pos);
  if (!hit) return null;
  const token = hit.word;
  const upper = token.toUpperCase();

  // Check AISC-1 ISA instruction table
  const ins = BY_MNEMONIC[upper] ?? INSTRUCTIONS.find((i) => i.mnemonic === upper);
  if (ins) {
    return {
      range: hit.range,
      contents: {
        kind: "markdown",
        value: [
          `### \`${ins.mnemonic}\` — AISC-1 Deterministic Instruction`,
          `- **Opcode**: \`0x${ins.opcode.toString(16).padStart(2, "0").toUpperCase()}\` · **Format**: \`${ins.format}\``,
          `- **Deterministic Latency**: \`${ins.cycles} cycle${ins.cycles === 1 ? "" : "s"}\``,
          `- **Silicon Energy Cost**: \`${ins.nanoJoules} nJ\``,
          `- **Summary**: ${ins.summary}`,
        ].join("\n"),
      },
    };
  }

  // Check GSL / GScript / Manifest keywords
  const GSL_DOCS: Record<string, string> = {
    chip: "**`chip <NAME>`** — Declares a self-certifying GSIC-21 custom silicon die in GSL.",
    xins: "**`xins { ... }`** — Declares custom application-specific instructions mapped to opcode `0x70` (`XINS`).",
    vectors: "**`vectors { ... }`** — Embedded self-certification test vectors verified at compile time and in `.gsa` artifacts.",
    pin_read: "**`pin_read(pin)`** — GScript intrinsic lowered to `PINR Rd, imm` (1 cycle, 1 nJ).",
    pin_write: "**`pin_write(pin, val)`** — GScript intrinsic lowered to `PINW Rs, imm` (1 cycle, 1 nJ).",
    cycle: "**`cycle()`** — Reads the deterministic architectural cycle counter (`RDCY`).",
    energy: "**`energy()`** — Reads the deterministic architectural energy accumulator (`RDER`, in nJ).",
    ChipManifest: "**`ChipManifest`** — Declarative cloud-chip & Sky130/FPGA target specification (`gsic.manifest.yaml`).",
  };

  if (GSL_DOCS[token]) {
    return {
      range: hit.range,
      contents: {
        kind: "markdown",
        value: GSL_DOCS[token],
      },
    };
  }

  return null;
}

export function computeDefinition(
  uri: string,
  text: string,
  posOrLine: LspPosition | number,
  character?: number
): LspLocation | null {
  const pos = normalizePosition(posOrLine, character);
  const hit = wordAtPosition(text, pos);
  if (!hit) return null;
  const symbol = hit.word;
  const lines = text.split(/\r?\n/);
  const kind = detectDocumentKind(uri);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (kind === "gasm") {
      // Label `symbol:` or `.equ symbol,`
      const labelMatch = new RegExp(`^\\s*(${symbol}):`).exec(line);
      if (labelMatch) {
        const col = line.indexOf(symbol);
        return {
          uri,
          range: {
            start: { line: i, character: col },
            end: { line: i, character: col + symbol.length },
          },
        };
      }
      const equMatch = new RegExp(`^\\s*\\.equ\\s+(${symbol})\\b`).exec(line);
      if (equMatch) {
        const col = line.indexOf(symbol);
        return {
          uri,
          range: {
            start: { line: i, character: col },
            end: { line: i, character: col + symbol.length },
          },
        };
      }
    } else if (kind === "gsl") {
      // Extension declaration `SYMBOL rd, ... cycles N energy M`
      const xinsMatch = new RegExp(`^\\s*(${symbol})\\s+r[dst]`).exec(line);
      if (xinsMatch) {
        const col = line.indexOf(symbol);
        return {
          uri,
          range: {
            start: { line: i, character: col },
            end: { line: i, character: col + symbol.length },
          },
        };
      }
    } else if (kind === "gscript") {
      // Function declaration `def symbol(`
      const defMatch = new RegExp(`^\\s*def\\s+(${symbol})\\s*\\(`).exec(line);
      if (defMatch) {
        const col = line.indexOf(symbol);
        return {
          uri,
          range: {
            start: { line: i, character: col },
            end: { line: i, character: col + symbol.length },
          },
        };
      }
    }
  }
  return null;
}

export function executeLspCommand(
  command: string,
  argsOrPayload: string[] | { uri?: string; text?: string } = []
): { ok: boolean; output: string } {
  const args = Array.isArray(argsOrPayload) ? argsOrPayload : [];
  if (command === "gsic21.run") {
    const res = runGsic21Cli(["run", ...args]);
    return { ok: res.exitCode === 0, output: res.stdout };
  }
  if (command === "gsic21.deploy") {
    const res = runGsic21Cli(["deploy", ...args]);
    return { ok: res.exitCode === 0, output: res.stdout };
  }
  if (command === "gsic21.twinProof") {
    const res = runGsic21Cli(["twin-proof", ...args]);
    return { ok: res.exitCode === 0, output: res.stdout };
  }
  return { ok: false, output: `Unknown LSP command: ${command}` };
}
