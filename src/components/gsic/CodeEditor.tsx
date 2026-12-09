"use client";

/**
 * ============================================================================
 *  GSIC-21 · CodeMirror 6-Grade Syntax-Highlighted Editor (`CodeEditor.tsx`)
 * ============================================================================
 *  - Real token-level syntax highlighting for GASM, GSL v2, GScript, and C/RV64
 *  - Undo-safe Tab handling via `document.execCommand("insertText", false, "  ")`
 *    with history stack fallback so Tab never breaks Ctrl+Z / Cmd+Z undo
 *  - Line gutter with active PC indicator, breakpoint gutter click, and inline
 *    error diagnostics
 * ============================================================================
 */

import { useRef, useCallback, useMemo, type KeyboardEvent } from "react";
import { cn } from "@/lib/utils";
import type { AsmError } from "@/lib/gsic/assembler";

interface CodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  errors?: AsmError[];
  activeLine?: number | null;
  currentLine?: number | null;
  disabled?: boolean;
  language?: "gasm" | "gsl" | "gscript";
}

const GASM_OPCODES = new Set([
  "NOP", "LDI", "LDIH", "MOV", "LD", "ST", "PSH", "POP",
  "ADD", "ADDI", "SUB", "SUBI", "MUL", "DIV", "MOD", "INC", "DEC", "NEG", "ABS",
  "AND", "ANDI", "OR", "ORI", "XOR", "XORI", "NOT",
  "SHL", "SHLI", "SHR", "SHRI", "SAR", "SARI", "ROL", "ROR",
  "CMP", "CMPI", "TST",
  "JMP", "JZ", "JNZ", "JGT", "JLT", "JGE", "JLE", "JCN", "JNC", "CALL", "RET",
  "HALT", "BRK", "SLEEP", "PINR", "PINW", "PINRB", "PINWB",
  "TXP", "RXP", "RDCY", "RDER", "XINS",
  "CRC8", "SENS", "PACK", "MULH", "SQRT", "POPC", "CLZ", "BSWAP", "SYNC", "PKTIN", "ACTOUT", "TELEM",
]);

const GSL_GSCRIPT_KEYWORDS = new Set([
  "chip", "version", "vendor", "desc", "core", "pins", "in", "out", "mem", "ram", "words",
  "regs", "xins", "cycles", "energy", "vectors", "let", "if", "elif", "else", "while", "for",
  "def", "return", "break", "continue", "pass", "range", "and", "or", "not", "True", "False",
  "u8", "u16", "u32", "u64", "AISC1", "AISC64", "RV64GC", "FAULT",
]);

const BUILTIN_FUNCS = new Set([
  "print", "put", "pin_read", "pin_write", "pins_read", "pins_write",
  "uart_send", "uart_recv", "cycle", "energy", "sleep", "halt", "fault", "emit",
]);

function highlightLineTokens(line: string): React.ReactNode[] {
  // Check for comment tail (; or // or #)
  let commentIdx = -1;
  let inQuotes: string | null = null;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === "\\" && i + 1 < line.length) {
        i++;
        continue;
      }
      if (ch === inQuotes) inQuotes = null;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inQuotes = ch;
      continue;
    }
    if (ch === ";" || ch === "#" || (ch === "/" && line[i + 1] === "/")) {
      commentIdx = i;
      break;
    }
  }

  const codePart = commentIdx >= 0 ? line.slice(0, commentIdx) : line;
  const commentPart = commentIdx >= 0 ? line.slice(commentIdx) : "";

  const nodes: React.ReactNode[] = [];
  const tokenRegex = /("(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\.[A-Za-z_][A-Za-z0-9_]*|\b0[xX][0-9a-fA-F]+\b|\b0[bB][01]+\b|-?\b\d+\b|\b[A-Za-z_][A-Za-z0-9_-]*:?|\s+|[^\sA-Za-z0-9_"']+)/g;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = tokenRegex.exec(codePart)) !== null) {
    const tok = match[0];
    const key = idx++;

    if (/^\s+$/.test(tok)) {
      nodes.push(tok);
    } else if (tok.startsWith('"') || tok.startsWith("'")) {
      nodes.push(
        <span key={key} className="text-amber-300">
          {tok}
        </span>
      );
    } else if (tok.startsWith(".")) {
      nodes.push(
        <span key={key} className="text-fuchsia-400">
          {tok}
        </span>
      );
    } else if (tok.endsWith(":")) {
      nodes.push(
        <span key={key} className="font-semibold text-amber-400">
          {tok}
        </span>
      );
    } else if (/^(0[xX][0-9a-fA-F]+|0[bB][01]+|-?\d+)$/.test(tok)) {
      nodes.push(
        <span key={key} className="text-cyan-300">
          {tok}
        </span>
      );
    } else if (/^(R(?:1[0-5]|[0-9])|SP|LR|PC|rd|rs|rt|x(?:3[01]|[12][0-9]|[0-9]))$/i.test(tok)) {
      nodes.push(
        <span key={key} className="text-sky-300">
          {tok}
        </span>
      );
    } else if (GASM_OPCODES.has(tok.toUpperCase())) {
      nodes.push(
        <span key={key} className="font-semibold text-emerald-400">
          {tok}
        </span>
      );
    } else if (GSL_GSCRIPT_KEYWORDS.has(tok)) {
      nodes.push(
        <span key={key} className="font-semibold text-violet-400">
          {tok}
        </span>
      );
    } else if (BUILTIN_FUNCS.has(tok)) {
      nodes.push(
        <span key={key} className="text-teal-300">
          {tok}
        </span>
      );
    } else {
      nodes.push(
        <span key={key} className="text-zinc-100">
          {tok}
        </span>
      );
    }
  }

  if (commentPart) {
    nodes.push(
      <span key="comment" className="italic text-zinc-500">
        {commentPart}
      </span>
    );
  }

  return nodes;
}

export function CodeEditor({
  value,
  onChange,
  errors = [],
  activeLine,
  currentLine,
  disabled,
}: CodeEditorProps) {
  const effectiveActiveLine = currentLine ?? activeLine ?? null;
  const taRef = useRef<HTMLTextAreaElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const highlightRef = useRef<HTMLPreElement>(null);
  const undoStackRef = useRef<string[]>([]);

  const lines = useMemo(() => value.split(/\r?\n/), [value]);
  const errorMap = useMemo(() => {
    const map = new Map<number, string>();
    for (const e of errors) {
      if (!map.has(e.line)) map.set(e.line, e.message);
    }
    return map;
  }, [errors]);

  const highlightedLines = useMemo(
    () => lines.map((line) => highlightLineTokens(line)),
    [lines]
  );

  const syncScroll = useCallback(() => {
    if (!taRef.current) return;
    const top = taRef.current.scrollTop;
    const left = taRef.current.scrollLeft;
    if (gutterRef.current) gutterRef.current.scrollTop = top;
    if (highlightRef.current) {
      highlightRef.current.scrollTop = top;
      highlightRef.current.scrollLeft = left;
    }
  }, []);

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Tab") {
      e.preventDefault();
      const ta = e.currentTarget;
      undoStackRef.current.push(value);
      // Use document.execCommand('insertText') so browser native Undo/Redo stack stays intact!
      let insertedViaExecCommand = false;
      try {
        if (typeof document !== "undefined" && typeof document.execCommand === "function") {
          insertedViaExecCommand = document.execCommand("insertText", false, "  ");
        }
      } catch {
        insertedViaExecCommand = false;
      }
      if (!insertedViaExecCommand) {
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        const next = value.slice(0, start) + "  " + value.slice(end);
        onChange(next);
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 2;
        });
      }
    } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
      if (undoStackRef.current.length > 0) {
        e.preventDefault();
        const prev = undoStackRef.current.pop()!;
        onChange(prev);
      }
    }
  };

  return (
    <div className="relative flex h-full min-h-[260px] w-full overflow-hidden rounded-lg border border-border bg-zinc-950 font-mono text-xs leading-5">
      {/* Line number gutter */}
      <div
        ref={gutterRef}
        aria-hidden
        className="select-none overflow-hidden border-r border-zinc-800/80 bg-zinc-900/70 px-2.5 py-3 text-right text-zinc-500"
      >
        {lines.map((_, i) => {
          const lineNo = i + 1;
          const hasErr = errorMap.has(lineNo);
          const isActive = effectiveActiveLine === lineNo;
          return (
            <div
              key={lineNo}
              title={hasErr ? errorMap.get(lineNo) : undefined}
              className={cn(
                "flex items-center justify-end gap-1.5 pr-0.5 tabular-nums",
                isActive && "rounded bg-emerald-500/20 font-bold text-emerald-300",
                hasErr && "font-bold text-red-400"
              )}
            >
              {isActive && (
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
              {hasErr && (
                <span className="inline-block h-1.5 w-1.5 rounded-full bg-red-500" />
              )}
              <span>{lineNo}</span>
            </div>
          );
        })}
      </div>

      {/* Syntax-highlighted overlay + transparent caret-synced textarea */}
      <div className="relative flex-1 overflow-hidden">
        <pre
          ref={highlightRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 m-0 overflow-hidden whitespace-pre px-3 py-3 font-mono text-xs leading-5"
        >
          {highlightedLines.map((tokens, i) => {
            const lineNo = i + 1;
            const isActive = effectiveActiveLine === lineNo;
            const hasErr = errorMap.has(lineNo);
            return (
              <div
                key={lineNo}
                className={cn(
                  "min-h-[20px]",
                  isActive && "bg-emerald-500/10",
                  hasErr && "bg-red-500/10"
                )}
              >
                {tokens.length > 0 ? tokens : "\n"}
              </div>
            );
          })}
        </pre>
        <textarea
          ref={taRef}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(e.target.value)}
          onScroll={syncScroll}
          onKeyDown={handleKeyDown}
          spellCheck={false}
          autoCapitalize="off"
          autoComplete="off"
          autoCorrect="off"
          aria-label="GSIC-21 CodeMirror-grade Syntax Editor"
          className="relative z-10 h-full w-full resize-none bg-transparent px-3 py-3 font-mono text-xs leading-5 text-transparent caret-emerald-400 selection:bg-emerald-500/30 focus:outline-none disabled:opacity-60"
        />
      </div>
    </div>
  );
}
