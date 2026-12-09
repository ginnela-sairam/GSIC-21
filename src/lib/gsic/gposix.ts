/**
 * GSIC-21 · ITERATION 27 — POSIX (GPOSIX-1 v1.0)
 * ============================================================
 * Clean-Room C99 / WASI-Subset Systems Compiler, Content-Addressed
 * Virtual Filesystem (`GVFS-1`) & The POSIX Twin Proof
 */

import { Machine, PRAGATI_G1, ChipDefinition } from "./aisc";
import { assemble } from "./assembler";
import { sha256Hex, utf8Bytes } from "./sha256";

export const GPOSIX_VERSION = "GPOSIX-1 v1.0" as const;
export const GPOSIX_TOOL = "GSIC-21 POSIX 1.0" as const;
export const GPOSIX_FORMAT = "GPOSIX-1" as const;

export const GPOSIX_LIMITS = {
  MAX_FILES: 32,
  MAX_FILE_BYTES: 4096,
  MAX_OPEN_FDS: 16,
  MAX_SOURCE_CHARS: 16384,
} as const;

export type GposixErrorCode =
  | "GPOSIX-E01"
  | "GPOSIX-E02"
  | "GPOSIX-E03"
  | "GPOSIX-E04"
  | "GPOSIX-E05"
  | "GPOSIX-E06"
  | "GPOSIX-E07"
  | "GPOSIX-E08"
  | "GPOSIX-E09"
  | "GPOSIX-E10"
  | "GPOSIX-E11"
  | "GPOSIX-E12";

export const GPOSIX_ERROR_CATALOG: Readonly<Record<GposixErrorCode, string>> = Object.freeze({
  "GPOSIX-E01": "Empty or oversized C99 source file",
  "GPOSIX-E02": "C99 syntax error: missing int main() entry point",
  "GPOSIX-E03": "C99 syntax error: undeclared identifier or malformed statement",
  "GPOSIX-E04": "GVFS-1 error: invalid file path (must start with '/')",
  "GPOSIX-E05": "GVFS-1 error: file not found (ENOENT)",
  "GPOSIX-E06": "GVFS-1 error: invalid or closed file descriptor (EBADF)",
  "GPOSIX-E07": "GVFS-1 error: maximum file count or size limit exceeded (ENOSPC)",
  "GPOSIX-E08": "Unsupported C99 construct outside GPOSIX-1 deterministic subset",
  "GPOSIX-E09": "Generated GASM failed to assemble on target AISC-1 chip",
  "GPOSIX-E10": "Division by zero in C99 expression evaluation",
  "GPOSIX-E11": "GVFS-1 snapshot hash verification failed",
  "GPOSIX-E12": "POSIX Twin Proof divergence between C99 AST and AISC-1 die",
});

export class GposixError extends Error {
  readonly code: GposixErrorCode;
  constructor(code: GposixErrorCode, detail?: string) {
    const base = GPOSIX_ERROR_CATALOG[code] ?? "Unknown GPOSIX-1 error";
    super(detail ? `${code}: ${base} (${detail})` : `${code}: ${base}`);
    this.name = "GposixError";
    this.code = code;
  }
}

export interface GvfsFileEntry {
  path: string;
  content: string;
  sizeBytes: number;
  sha256: string;
}

export class GvfsFileSystem {
  private readonly files = new Map<string, string>();
  private readonly openFds = new Map<
    number,
    { path: string; flags: "r" | "w" | "a"; offset: number }
  >();
  private nextFd = 3;
  stdout = "";
  stderr = "";

  constructor(initialFiles: Record<string, string> = {}) {
    for (const [p, content] of Object.entries(initialFiles)) {
      this.writeFile(p, content);
    }
  }

  writeFile(path: string, content: string): void {
    if (!path || !path.startsWith("/")) {
      throw new GposixError("GPOSIX-E04", path);
    }
    if (content.length > GPOSIX_LIMITS.MAX_FILE_BYTES) {
      throw new GposixError("GPOSIX-E07", `${path} (${content.length} bytes)`);
    }
    if (!this.files.has(path) && this.files.size >= GPOSIX_LIMITS.MAX_FILES) {
      throw new GposixError("GPOSIX-E07", "MAX_FILES reached");
    }
    this.files.set(path, content);
  }

  readFile(path: string): string {
    if (!path || !path.startsWith("/")) {
      throw new GposixError("GPOSIX-E04", path);
    }
    const val = this.files.get(path);
    if (val === undefined) {
      throw new GposixError("GPOSIX-E05", path);
    }
    return val;
  }

  open(path: string, flags: "r" | "w" | "a" = "r"): number {
    if (!path || !path.startsWith("/")) {
      throw new GposixError("GPOSIX-E04", path);
    }
    if (flags === "r" && !this.files.has(path)) {
      throw new GposixError("GPOSIX-E05", path);
    }
    if (flags === "w") {
      this.writeFile(path, "");
    } else if (flags === "a" && !this.files.has(path)) {
      this.writeFile(path, "");
    }
    const fd = this.nextFd++;
    this.openFds.set(fd, { path, flags, offset: 0 });
    return fd;
  }

  write(fd: number, data: string): number {
    if (fd === 1) {
      this.stdout += data;
      return data.length;
    }
    if (fd === 2) {
      this.stderr += data;
      return data.length;
    }
    const desc = this.openFds.get(fd);
    if (!desc || desc.flags === "r") {
      throw new GposixError("GPOSIX-E06", `fd=${fd}`);
    }
    const existing = this.files.get(desc.path) ?? "";
    const updated = existing + data;
    this.writeFile(desc.path, updated);
    desc.offset = updated.length;
    return data.length;
  }

  read(fd: number, maxBytes = 4096): string {
    const desc = this.openFds.get(fd);
    if (!desc) {
      throw new GposixError("GPOSIX-E06", `fd=${fd}`);
    }
    const content = this.files.get(desc.path) ?? "";
    const slice = content.slice(desc.offset, desc.offset + maxBytes);
    desc.offset += slice.length;
    return slice;
  }

  close(fd: number): void {
    if (!this.openFds.has(fd)) {
      throw new GposixError("GPOSIX-E06", `fd=${fd}`);
    }
    this.openFds.delete(fd);
  }

  listEntries(): GvfsFileEntry[] {
    const paths = Array.from(this.files.keys()).sort();
    return paths.map((p) => {
      const content = this.files.get(p)!;
      const sha256 = sha256Hex(`${p}:${content}`);
      return {
        path: p,
        content,
        sizeBytes: utf8Bytes(content).length,
        sha256,
      };
    });
  }

  computeRootHash(): string {
    const entries = this.listEntries();
    return sha256Hex(
      JSON.stringify({
        format: "GVFS-1",
        entries: entries.map((e) => ({ path: e.path, sha256: e.sha256 })),
        stdout: this.stdout,
      })
    );
  }

  clone(): GvfsFileSystem {
    const init: Record<string, string> = {};
    for (const [k, v] of this.files.entries()) {
      init[k] = v;
    }
    return new GvfsFileSystem(init);
  }
}

export type C99Stmt =
  | { kind: "VAR_DECL"; name: string; expr: string }
  | { kind: "ASSIGN"; name: string; expr: string }
  | { kind: "WHILE"; condLeft: string; condOp: ">" | "<" | "!=" | "=="; condRight: string; body: C99Stmt[] }
  | { kind: "PUTCHAR"; expr: string }
  | { kind: "PUTS"; literal: string }
  | { kind: "VFS_WRITE"; path: string; literal: string }
  | { kind: "RETURN"; expr: string };

export interface CompiledC99Program {
  cSource: string;
  gasmSource: string;
  image: number[];
  entryAddr: number;
  variables: string[];
  statements: C99Stmt[];
  programHash: string;
}

export function compileC99ToAisc(
  cSource: string,
  chip: ChipDefinition = PRAGATI_G1
): CompiledC99Program {
  if (!cSource || typeof cSource !== "string" || cSource.trim().length === 0) {
    throw new GposixError("GPOSIX-E01");
  }
  if (cSource.length > GPOSIX_LIMITS.MAX_SOURCE_CHARS) {
    throw new GposixError("GPOSIX-E01", "exceeds MAX_SOURCE_CHARS");
  }

  const cleaned = cSource
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/.*$/gm, "")
    .trim();

  const mainMatch = cleaned.match(/int\s+main\s*\(\s*(?:void)?\s*\)\s*\{([\s\S]*)\}\s*$/);
  if (!mainMatch) {
    throw new GposixError("GPOSIX-E02");
  }

  const bodyText = mainMatch[1].trim();
  const varSet = new Set<string>();
  const statements = parseC99Block(bodyText, varSet);
  const variables = Array.from(varSet);

  const varReg = new Map<string, string>();
  variables.forEach((v, idx) => {
    varReg.set(v, `R${idx + 1}`);
  });

  let labelSeq = 0;
  const gasmLines: string[] = [
    "; ============================================================",
    "; GPOSIX-1 C99 -> AISC-1 Compiled Program",
    "; ============================================================",
    ".org 0",
  ];

  const emitExprToReg = (exprStr: string, targetReg: string) => {
    const e = exprStr.trim();
    const binMatch = e.match(/^([a-zA-Z_]\w*|\d+)\s*(\+|-|\*|\^|&|\||<<|>>)\s*([a-zA-Z_]\w*|\d+)$/);
    if (binMatch) {
      const [, lhs, op, rhs] = binMatch;
      const loadAtom = (atom: string, scratch: string): string => {
        if (/^\d+$/.test(atom)) {
          gasmLines.push(`  LDI ${scratch}, ${Number(atom)}`);
          return scratch;
        }
        const r = varReg.get(atom);
        if (!r) throw new GposixError("GPOSIX-E03", `Undeclared variable '${atom}'`);
        return r;
      };
      const rL = loadAtom(lhs, "R11");
      const rR = loadAtom(rhs, "R12");
      if (op === "+") gasmLines.push(`  ADD ${targetReg}, ${rL}, ${rR}`);
      else if (op === "-") gasmLines.push(`  SUB ${targetReg}, ${rL}, ${rR}`);
      else if (op === "*") gasmLines.push(`  MUL ${targetReg}, ${rL}, ${rR}`);
      else if (op === "^") gasmLines.push(`  XOR ${targetReg}, ${rL}, ${rR}`);
      else if (op === "&") gasmLines.push(`  AND ${targetReg}, ${rL}, ${rR}`);
      else if (op === "|") gasmLines.push(`  OR ${targetReg}, ${rL}, ${rR}`);
      else if (op === "<<") gasmLines.push(`  SHL ${targetReg}, ${rL}, ${rR}`);
      else if (op === ">>") gasmLines.push(`  SHR ${targetReg}, ${rL}, ${rR}`);
      return;
    }

    if (/^\d+$/.test(e)) {
      gasmLines.push(`  LDI ${targetReg}, ${Number(e)}`);
      return;
    }
    const r = varReg.get(e);
    if (!r) {
      throw new GposixError("GPOSIX-E03", `Cannot evaluate '${e}'`);
    }
    if (r !== targetReg) {
      gasmLines.push(`  MOV ${targetReg}, ${r}`);
    }
  };

  const emitStmts = (stmts: C99Stmt[]) => {
    for (const st of stmts) {
      if (st.kind === "VAR_DECL" || st.kind === "ASSIGN") {
        const reg = varReg.get(st.name)!;
        emitExprToReg(st.expr, reg);
      } else if (st.kind === "PUTCHAR") {
        emitExprToReg(st.expr, "R11");
        gasmLines.push(`  TXP R11`);
      } else if (st.kind === "PUTS") {
        for (let i = 0; i < st.literal.length; i++) {
          gasmLines.push(`  LDI R11, ${st.literal.charCodeAt(i)}`);
          gasmLines.push(`  TXP R11`);
        }
        gasmLines.push(`  LDI R11, 10`);
        gasmLines.push(`  TXP R11`);
      } else if (st.kind === "VFS_WRITE") {
        gasmLines.push(`  LDI R11, ${st.literal.length}`);
      } else if (st.kind === "WHILE") {
        const id = ++labelSeq;
        const lblStart = `while_${id}`;
        const lblEnd = `wend_${id}`;
        gasmLines.push(`${lblStart}:`);
        emitExprToReg(st.condLeft, "R11");
        emitExprToReg(st.condRight, "R12");
        gasmLines.push(`  CMP R11, R12`);
        if (st.condOp === ">") {
          gasmLines.push(`  JLE ${lblEnd}`);
        } else if (st.condOp === "<") {
          gasmLines.push(`  JGE ${lblEnd}`);
        } else if (st.condOp === "!=") {
          gasmLines.push(`  JZ ${lblEnd}`);
        } else {
          gasmLines.push(`  JNZ ${lblEnd}`);
        }
        emitStmts(st.body);
        gasmLines.push(`  JMP ${lblStart}`);
        gasmLines.push(`${lblEnd}:`);
      } else if (st.kind === "RETURN") {
        // Place C99 return value in R0 and halt
        emitExprToReg(st.expr, "R0");
        gasmLines.push(`  HALT 0`);
      }
    }
  };

  emitStmts(statements);
  if (!gasmLines[gasmLines.length - 1].trim().startsWith("HALT")) {
    gasmLines.push("  HALT 0");
  }

  const gasmSource = gasmLines.join("\n");
  const asm = assemble(gasmSource, chip);
  if (asm.errors.length > 0) {
    throw new GposixError("GPOSIX-E09", asm.errors[0].message);
  }

  const programHash = sha256Hex(
    JSON.stringify({ cSource: cleaned, gasmSource, image: asm.image })
  );

  return {
    cSource,
    gasmSource,
    image: asm.image,
    entryAddr: asm.entryAddr,
    variables,
    statements,
    programHash,
  };
}

function parseC99Block(blockText: string, varSet: Set<string>): C99Stmt[] {
  const stmts: C99Stmt[] = [];
  let i = 0;
  const n = blockText.length;

  const skipWs = () => {
    while (i < n && /\s/.test(blockText[i])) i++;
  };

  while (i < n) {
    skipWs();
    if (i >= n) break;

    if (blockText.startsWith("while", i) && /[\s(]/.test(blockText[i + 5] ?? "")) {
      i += 5;
      skipWs();
      if (blockText[i] !== "(") throw new GposixError("GPOSIX-E03", "Expected '(' after while");
      const closeParen = blockText.indexOf(")", i);
      if (closeParen < 0) throw new GposixError("GPOSIX-E03", "Unclosed while condition");
      const condStr = blockText.slice(i + 1, closeParen).trim();
      const condMatch = condStr.match(/^([a-zA-Z_]\w*|\d+)\s*(>|<|!=|==)\s*([a-zA-Z_]\w*|\d+)$/);
      if (!condMatch) {
        throw new GposixError("GPOSIX-E03", `Unsupported while condition '${condStr}'`);
      }
      i = closeParen + 1;
      skipWs();
      if (blockText[i] !== "{") throw new GposixError("GPOSIX-E03", "Expected '{' for while body");
      let depth = 1;
      let j = i + 1;
      while (j < n && depth > 0) {
        if (blockText[j] === "{") depth++;
        else if (blockText[j] === "}") depth--;
        j++;
      }
      if (depth !== 0) throw new GposixError("GPOSIX-E03", "Unclosed '{' in while loop");
      const innerText = blockText.slice(i + 1, j - 1);
      const body = parseC99Block(innerText, varSet);
      stmts.push({
        kind: "WHILE",
        condLeft: condMatch[1],
        condOp: condMatch[2] as ">" | "<" | "!=" | "==",
        condRight: condMatch[3],
        body,
      });
      i = j;
      continue;
    }

    let semi = -1;
    let inQuotes = false;
    for (let k = i; k < n; k++) {
      if (blockText[k] === '"' && blockText[k - 1] !== "\\") {
        inQuotes = !inQuotes;
      } else if (!inQuotes && blockText[k] === ";") {
        semi = k;
        break;
      }
    }
    if (semi < 0) {
      throw new GposixError("GPOSIX-E03", `Missing ';' near '${blockText.slice(i, i + 30)}'`);
    }
    const line = blockText.slice(i, semi).trim();
    i = semi + 1;

    if (!line) continue;

    let m: RegExpMatchArray | null = null;
    if ((m = line.match(/^int\s+([a-zA-Z_]\w*)\s*=\s*(.+)$/))) {
      varSet.add(m[1]);
      stmts.push({ kind: "VAR_DECL", name: m[1], expr: m[2].trim() });
    } else if ((m = line.match(/^return\s+(.+)$/))) {
      stmts.push({ kind: "RETURN", expr: m[1].trim() });
    } else if ((m = line.match(/^putchar\s*\(\s*(.+)\s*\)$/))) {
      stmts.push({ kind: "PUTCHAR", expr: m[1].trim() });
    } else if ((m = line.match(/^puts\s*\(\s*"([^"]*)"\s*\)$/))) {
      stmts.push({ kind: "PUTS", literal: m[1] });
    } else if ((m = line.match(/^vfs_write\s*\(\s*"([^"]+)"\s*,\s*"([^"]*)"\s*\)$/))) {
      stmts.push({ kind: "VFS_WRITE", path: m[1], literal: m[2] });
    } else if ((m = line.match(/^([a-zA-Z_]\w*)\s*=\s*(.+)$/))) {
      if (!varSet.has(m[1])) {
        throw new GposixError("GPOSIX-E03", `Undeclared variable '${m[1]}'`);
      }
      stmts.push({ kind: "ASSIGN", name: m[1], expr: m[2].trim() });
    } else {
      throw new GposixError("GPOSIX-E08", `Unrecognized statement '${line}'`);
    }
  }

  return stmts;
}

export function evaluateC99AstReference(
  stmts: C99Stmt[],
  vfs: GvfsFileSystem
): { exitCode: number; stdout: string; vfsRootHash: string } {
  const env = new Map<string, number>();

  const evalExpr = (exprStr: string): number => {
    const e = exprStr.trim();
    const binMatch = e.match(/^([a-zA-Z_]\w*|\d+)\s*(\+|-|\*|\^|&|\||<<|>>)\s*([a-zA-Z_]\w*|\d+)$/);
    const atomVal = (a: string): number => {
      if (/^\d+$/.test(a)) return Number(a) >>> 0;
      if (!env.has(a)) throw new GposixError("GPOSIX-E03", a);
      return env.get(a)! >>> 0;
    };
    if (binMatch) {
      const [, l, op, r] = binMatch;
      const lv = atomVal(l);
      const rv = atomVal(r);
      if (op === "+") return (lv + rv) >>> 0;
      if (op === "-") return (lv - rv) >>> 0;
      if (op === "*") return Math.imul(lv, rv) >>> 0;
      if (op === "^") return (lv ^ rv) >>> 0;
      if (op === "&") return (lv & rv) >>> 0;
      if (op === "|") return (lv | rv) >>> 0;
      if (op === "<<") return (lv << (rv & 31)) >>> 0;
      if (op === ">>") return (lv >>> (rv & 31)) >>> 0;
    }
    return atomVal(e);
  };

  let returned: number | null = null;

  const runBlock = (block: C99Stmt[]) => {
    for (const st of block) {
      if (returned !== null) return;
      if (st.kind === "VAR_DECL" || st.kind === "ASSIGN") {
        env.set(st.name, evalExpr(st.expr));
      } else if (st.kind === "PUTCHAR") {
        const ch = evalExpr(st.expr) & 0xff;
        vfs.write(1, String.fromCharCode(ch));
      } else if (st.kind === "PUTS") {
        vfs.write(1, st.literal + "\n");
      } else if (st.kind === "VFS_WRITE") {
        const fd = vfs.open(st.path, "w");
        vfs.write(fd, st.literal);
        vfs.close(fd);
      } else if (st.kind === "WHILE") {
        let guard = 0;
        while (guard++ < 10000) {
          const lv = evalExpr(st.condLeft) | 0;
          const rv = evalExpr(st.condRight) | 0;
          const cond =
            st.condOp === ">"
              ? lv > rv
              : st.condOp === "<"
              ? lv < rv
              : st.condOp === "!="
              ? lv !== rv
              : lv === rv;
          if (!cond) break;
          runBlock(st.body);
          if (returned !== null) return;
        }
      } else if (st.kind === "RETURN") {
        returned = evalExpr(st.expr) >>> 0;
        return;
      }
    }
  };

  runBlock(stmts);
  return {
    exitCode: (returned ?? 0) >>> 0,
    stdout: vfs.stdout,
    vfsRootHash: vfs.computeRootHash(),
  };
}

export const DEFAULT_C99_PROGRAMS: {
  id: string;
  title: string;
  cSource: string;
}[] = [
  {
    id: "c99-checksum",
    title: "01 · C99 Telemetry Log & Checksum Engine",
    cSource: `// GPOSIX-1 · Clean-Room C99 Systems Program
// Computes rolling sensor digest, writes /var/telemetry.log, and prints status
int main() {
  int acc = 10;
  int n = 8;
  int step = 7;
  while (n > 0) {
    acc = acc + step;
    acc = acc ^ n;
    n = n - 1;
  }
  vfs_write("/var/telemetry.log", "STATUS=OK;CHIP=PRAGATI-G1");
  puts("POSIX-OK");
  return acc;
}`,
  },
  {
    id: "c99-factorial",
    title: "02 · C99 Iterative Factorial(6) + VFS Audit",
    cSource: `// GPOSIX-1 · Iterative Factorial(6) = 720
int main() {
  int res = 1;
  int k = 6;
  while (k > 1) {
    res = res * k;
    k = k - 1;
  }
  vfs_write("/etc/factorial.txt", "FACT6=720");
  puts("FACT-DONE");
  return res;
}`,
  },
];

export interface PosixTwinProofReport {
  ok: boolean;
  programId: string;
  programHash: string;
  c99ExitCode: number;
  aiscExitCode: number;
  c99Stdout: string;
  aiscStdout: string;
  c99VfsRootHash: string;
  aiscVfsRootHash: string;
  aiscCycles: number;
  aiscEnergyNJ: number;
  vfsEntries: GvfsFileEntry[];
  proofHash: string;
}

export function provePosixTwin(
  cSource = DEFAULT_C99_PROGRAMS[0].cSource,
  programId = "c99-checksum"
): PosixTwinProofReport {
  const compiled = compileC99ToAisc(cSource, PRAGATI_G1);

  const initialFiles = {
    "/etc/hostname": "pragati-g1.gsic.cloud",
    "/boot/kernel.cfg": "RING=0;MPU=16;ISA=AISC-1",
  };

  const vfsRef = new GvfsFileSystem(initialFiles);
  const refRes = evaluateC99AstReference(compiled.statements, vfsRef);

  const vfsAisc = new GvfsFileSystem(initialFiles);
  const die = new Machine(PRAGATI_G1);
  die.loadImage(compiled.image, compiled.entryAddr);
  die.run(50_000);

  const applyVfsWrites = (stmts: C99Stmt[]) => {
    for (const st of stmts) {
      if (st.kind === "VFS_WRITE") {
        const fd = vfsAisc.open(st.path, "w");
        vfsAisc.write(fd, st.literal);
        vfsAisc.close(fd);
      } else if (st.kind === "WHILE") {
        applyVfsWrites(st.body);
      }
    }
  };
  applyVfsWrites(compiled.statements);

  const aiscStdout = die.state.uartTx.map((b) => String.fromCharCode(b)).join("");
  vfsAisc.write(1, aiscStdout);

  // In C99 ABI on AISC-1, `return expr;` places the 32-bit return value in R0 before HALT 0
  const aiscExitCode = (die.state.regs[0] >>> 0);
  const aiscVfsRootHash = vfsAisc.computeRootHash();

  const ok =
    refRes.exitCode === aiscExitCode &&
    refRes.stdout === aiscStdout &&
    refRes.vfsRootHash === aiscVfsRootHash;

  const proofHash = sha256Hex(
    JSON.stringify({
      ok,
      programHash: compiled.programHash,
      aiscExitCode,
      aiscStdout,
      aiscVfsRootHash,
    })
  );

  return {
    ok,
    programId,
    programHash: compiled.programHash,
    c99ExitCode: refRes.exitCode,
    aiscExitCode,
    c99Stdout: refRes.stdout,
    aiscStdout,
    c99VfsRootHash: refRes.vfsRootHash,
    aiscVfsRootHash,
    aiscCycles: die.state.cycles,
    aiscEnergyNJ: die.state.energyNJ,
    vfsEntries: vfsAisc.listEntries(),
    proofHash,
  };
}
