/**
 * ============================================================================
 *  GSIC-21 · GASM Assembler — assembles GASM source into AISC-1 machine words
 * ============================================================================
 *  GASM is Language #1 of the GSIC-21 language family.
 *  Two-pass assembler: pass 1 resolves labels & layout, pass 2 encodes.
 * ============================================================================
 */

import { BY_MNEMONIC, BY_OPCODE, MACHINE, type InstructionDef, type OperandKind } from "./isa-spec";

export interface AsmError {
  line: number;      // 1-based source line
  message: string;
  excerpt?: string;  // the offending text
}

export interface AsmWarning {
  line: number;
  message: string;
}

export interface AsmResult {
  ok: boolean;
  /** Flat image starting at entryAddr. */
  image: number[];
  /** Address where execution should begin. */
  entryAddr: number;
  /** Symbol table: label -> word address. */
  symbols: Record<string, number>;
  /** Word address -> 1-based source line (for the debugger). */
  lineByAddr: Record<number, number>;
  errors: AsmError[];
  warnings: AsmWarning[];
  /** Number of source lines assembled. */
  lineCount: number;
}

/* ----------------------------- Tokenizer -------------------------------- */

interface ParsedOperand {
  kind: OperandKind;
  /** Register number, when the operand is a register. */
  reg?: number;
  /** Numeric value, when the operand is a number / char. */
  value?: number;
  /** Label name, when the operand is a label. */
  label?: string;
  /** Raw text for error reporting. */
  text: string;
}

interface ParsedLine {
  line: number;        // 1-based
  label?: string;
  mnemonic?: string;   // directive or instruction
  operands: ParsedOperand[];
  raw: string;
}

const REGISTER_RE = /^[Rr]([0-9]|1[0-5])$/;

function parseNumber(tok: string): number | null {
  if (tok.length === 0) return null;
  // char literal 'A' or '\n'
  if (/^'\\?.'$/.test(tok) && tok.length >= 3) {
    const inner = tok.slice(1, -1);
    if (inner === "\\n") return 10;
    if (inner === "\\t") return 9;
    if (inner === "\\r") return 13;
    if (inner === "\\\\") return 92;
    if (inner === "\\0") return 0;
    return inner.charCodeAt(0);
  }
  const hexMatch = /^([+-])?0[xX]([0-9a-fA-F]+)$/.exec(tok);
  if (hexMatch) return (hexMatch[1] === "-" ? -1 : 1) * parseInt(hexMatch[2], 16);
  const binMatch = /^([+-])?0[bB]([01]+)$/.exec(tok);
  if (binMatch) return (binMatch[1] === "-" ? -1 : 1) * parseInt(binMatch[2], 2);
  if (/^[+-]?\d+$/.test(tok)) return parseInt(tok, 10);
  return null;
}

function stripComment(src: string): string {
  // ';' or '//' comments — respect both char literals ('...') and double-quoted string literals ("...")
  let out = "";
  let inChar = false;
  let inStr = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if ((inChar || inStr) && c === "\\" && i + 1 < src.length) {
      out += c + src[i + 1];
      i++;
      continue;
    }
    if (!inStr && c === "'") { inChar = !inChar; out += c; continue; }
    if (!inChar && c === '"') { inStr = !inStr; out += c; continue; }
    if (!inChar && !inStr && c === ";") break;
    if (!inChar && !inStr && c === "/" && src[i + 1] === "/") break;
    out += c;
  }
  return out;
}

/** Split operands on commas, respecting char literals and double-quoted strings. */
function splitOperands(s: string): string[] {
  const parts: string[] = [];
  let cur = "";
  let inChar = false;
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if ((inChar || inStr) && c === "\\" && i + 1 < s.length) {
      cur += c + s[i + 1];
      i++;
      continue;
    }
    if (!inStr && c === "'") { inChar = !inChar; cur += c; continue; }
    if (!inChar && c === '"') { inStr = !inStr; cur += c; continue; }
    if (c === "," && !inChar && !inStr) { parts.push(cur.trim()); cur = ""; continue; }
    cur += c;
  }
  if (cur.trim().length > 0) parts.push(cur.trim());
  return parts;
}

function parseLine(raw: string, lineNo: number): ParsedLine | null {
  const noComment = stripComment(raw).trim();
  if (noComment.length === 0) return null;

  // leading label(s) must be stripped BEFORE bracket-operand normalization
  // so `loop: LD R1, [R3, 8]` normalizes cleanly.
  let label: string | undefined;
  let rest = noComment;
  const labelMatch = rest.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
  if (labelMatch) {
    label = labelMatch[1];
    rest = labelMatch[2].trim();
  }

  // normalize memory-operand syntaxes to comma form:
  //   Form A:  ST [R4, 8], R3   →  ST R4, 8, R3
  //   Form B:  LD R1, [R3, 8]   →  LD R1, R3, 8
  const memMatch = rest.match(/^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s*\[([^\]]+)\]\s*,\s*(.+)$/);
  if (memMatch) {
    rest = `${memMatch[1]} ${memMatch[2]}, ${memMatch[3]}`;
  } else {
    const memMatchB = rest.match(/^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s+(\S+)\s*,\s*\[([^\]]+)\]$/);
    if (memMatchB) {
      rest = `${memMatchB[1]} ${memMatchB[2]}, ${memMatchB[3]}`;
    }
  }

  rest = rest.trim();
  if (rest.length === 0) return { line: lineNo, label, operands: [], raw };

  const m = rest.match(/^(\.?[A-Za-z_][A-Za-z0-9_.]*)\s*(.*)$/);
  if (!m) return { line: lineNo, label, operands: [], raw };

  const mnemonic = m[1];
  const operandText = m[2].trim();
  const operands: ParsedOperand[] = [];
  for (const tok of splitOperands(operandText)) {
    if (tok.length === 0) continue;
    const reg = tok.match(REGISTER_RE);
    if (reg) { operands.push({ kind: "rd", reg: parseInt(reg[1], 10), text: tok }); continue; }
    const num = parseNumber(tok);
    if (num !== null) { operands.push({ kind: "imm", value: num, text: tok }); continue; }
    if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(tok)) { operands.push({ kind: "imm", label: tok, text: tok }); continue; }
    // string literal
    if (/^".*"$/.test(tok)) { operands.push({ kind: "imm", label: `__str:${tok}`, text: tok }); continue; }
    operands.push({ kind: "none", text: tok });
  }

  return { line: lineNo, label, mnemonic: mnemonic.toUpperCase(), operands, raw };
}

/* ------------------------------ Assembler -------------------------------- */

const DIRECTIVES = new Set([".ORG", ".WORD", ".STRING", ".SPACE", ".EQU"]);

/**
 * Assemble GASM source into an AISC-1 image.
 *
 * @param source GASM source text
 * @param extNames Optional chip extension table (name -> XINS slot) that
 *   enables SYMBOLIC extension assembly:  XINS MULH, R1, R2, R3.  Numeric
 *   slots (XINS 3, …) always work. The AISC story in one feature: the
 *   assembler knows which chip is in the socket.
 */
export function assemble(
  source: string,
  extOrChip?: Map<string, number> | { extNames?: Map<string, number> }
): AsmResult {
  const extNames: Map<string, number> | undefined =
    extOrChip instanceof Map ? extOrChip : extOrChip?.extNames;
  const errors: AsmError[] = [];
  const warnings: AsmWarning[] = [];
  const symbols: Record<string, number> = {};
  const constants: Record<string, number> = {};
  const lineByAddr: Record<number, number> = {};

  const rawLines = source.split("\n");
  const parsed: ParsedLine[] = [];
  for (let i = 0; i < rawLines.length; i++) {
    const p = parseLine(rawLines[i], i + 1);
    if (p) parsed.push(p);
  }

  /* ---------------- Pass 1: layout & symbols ---------------- */
  type Slot =
    | { type: "instr"; line: number; def: InstructionDef; ops: ParsedOperand[]; addr: number }
    | { type: "word"; line: number; value: number | string; addr: number }
    | { type: "string"; line: number; text: string; addr: number }
    | { type: "space"; line: number; count: number; addr: number };

  let addr = 0;
  let minAddr = -1;
  const slots: Slot[] = [];
  const strings: Record<string, number> = {}; // string literal -> address

  function resolveConstOrNumber(op: ParsedOperand, line: number): number | null {
    if (op.label === undefined) return op.value ?? null;
    if (op.label.startsWith("__str:")) return null;
    if (constants[op.label] !== undefined) return constants[op.label];
    errors.push({ line, message: `Unknown symbol '${op.label}'.`, excerpt: op.text });
    return null;
  }

  for (const p of parsed) {
    if (p.label) {
      if (Object.prototype.hasOwnProperty.call(symbols, p.label)) {
        errors.push({ line: p.line, message: `Duplicate label '${p.label}'.`, excerpt: p.raw.trim() });
      } else {
        symbols[p.label] = -1;
      }
    }

    if (!p.mnemonic) {
      if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
      continue;
    }

    const mn = p.mnemonic;

    if (mn === ".ORG") {
      const v = p.operands[0] ? resolveConstOrNumber(p.operands[0], p.line) : null;
      if (v === null || v < 0 || v > MACHINE.memAddrMax || !Number.isInteger(v)) {
        errors.push({ line: p.line, message: ".org needs a word address between 0 and 16383." });
      } else {
        if (minAddr >= 0 && v < addr) {
          errors.push({ line: p.line, message: `.org ${v} overlaps previous section (next free address is ${addr}).` });
        } else {
          addr = v;
        }
      }
      if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
      continue;
    }

    if (mn === ".EQU") {
      const name = p.operands[0]?.text;
      const value = p.operands[1] ? resolveConstOrNumber(p.operands[1], p.line) : null;
      if (!name || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(name) || value === null) {
        errors.push({ line: p.line, message: ".equ needs a name and a numeric value:  .equ NAME, 42" });
      } else {
        constants[name] = value;
      }
      continue;
    }

    if (minAddr < 0) minAddr = addr;

    if (mn === ".WORD") {
      for (const op of p.operands) {
        const v = resolveConstOrNumber(op, p.line);
        if (v === null) continue;
        if (v < -2147483648 || v > 4294967295) {
          errors.push({ line: p.line, message: `.word value out of 32-bit range.`, excerpt: op.text });
          continue;
        }
        slots.push({ type: "word", line: p.line, value: v, addr });
        if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
        addr++;
      }
      if (p.operands.length === 0) errors.push({ line: p.line, message: ".word needs at least one value." });
      continue;
    }

    if (mn === ".STRING") {
      const raw = p.operands.map((o) => o.text).join(",");
      const m = raw.match(/^"(.*)"$/s);
      if (!m) {
        errors.push({ line: p.line, message: `.string needs a double-quoted string.` });
        continue;
      }
      const text = m[1].replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
      const key = `__str:"${m[1]}"`;
      strings[key] = addr;
      // pack 4 bytes per word, always null-terminated
      const bytes: number[] = [];
      for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i) & 0xff);
      bytes.push(0);
      while (bytes.length % 4 !== 0) bytes.push(0);
      slots.push({ type: "string", line: p.line, text: String.fromCharCode(...bytes), addr });
      if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
      addr += bytes.length / 4;
      continue;
    }

    if (mn === ".SPACE") {
      const v = p.operands[0] ? resolveConstOrNumber(p.operands[0], p.line) : null;
      if (v === null || v < 0 || !Number.isInteger(v)) {
        errors.push({ line: p.line, message: ".space needs a non-negative word count." });
      } else {
        slots.push({ type: "space", line: p.line, count: v, addr });
        if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
        addr += v;
      }
      continue;
    }

    if (DIRECTIVES.has(mn)) continue; // handled above

    /* ordinary instruction */
    const def = BY_MNEMONIC[mn];
    if (!def) {
      errors.push({ line: p.line, message: `Unknown instruction or directive '${mn}'.`, excerpt: p.raw.trim() });
      continue;
    }
    if (p.operands.length !== def.operands.length) {
      errors.push({
        line: p.line,
        message: `${def.mnemonic} expects ${def.operands.length} operand(s) (${signatureOf(def)}), got ${p.operands.length}.`,
        excerpt: p.raw.trim(),
      });
      continue;
    }
    if (p.label && symbols[p.label] === -1) symbols[p.label] = addr;
    slots.push({ type: "instr", line: p.line, def, ops: p.operands, addr });
    lineByAddr[addr] = p.line;
    addr++;

    if (addr > MACHINE.memAddrMax + 1) {
      errors.push({ line: p.line, message: `Program exceeds cloud-die memory (${MACHINE.memWords} words).` });
      break;
    }
  }

  // resolve label placeholders
  for (const [name, a] of Object.entries(symbols)) {
    if (a === -1) {
      // label defined on a line with no emitted content — point at current addr
      symbols[name] = addr;
    }
  }

  // string literals referenced but not yet placed: append at end
  function resolveOperandValue(op: ParsedOperand, line: number): number | null {
    if (op.label === undefined) return op.value ?? null;
    if (op.label.startsWith("__str:")) {
      const key = op.label;
      if (strings[key] === undefined) {
        // auto-append the string at the end of the program
        const raw = key.slice(6);
        const m = raw.match(/^"(.*)"$/s);
        if (!m) return null;
        const text = m[1].replace(/\\n/g, "\n").replace(/\\t/g, "\t").replace(/\\"/g, '"').replace(/\\\\/g, "\\");
        strings[key] = addr;
        const bytes: number[] = [];
        for (let i = 0; i < text.length; i++) bytes.push(text.charCodeAt(i) & 0xff);
        bytes.push(0);
        while (bytes.length % 4 !== 0) bytes.push(0);
        slots.push({ type: "string", line, text: String.fromCharCode(...bytes), addr });
        addr += bytes.length / 4;
      }
      return strings[key];
    }
    if (symbols[op.label] !== undefined) return symbols[op.label];
    if (constants[op.label] !== undefined) return constants[op.label];
    errors.push({ line, message: `Undefined symbol '${op.label}'.`, excerpt: op.text });
    return null;
  }

  /* ---------------- Pass 2: encode ---------------- */
  const image: number[] = [];
  const entryAddr = minAddr < 0 ? 0 : minAddr;

  function emit(a: number, word: number) {
    const idx = a - entryAddr;
    while (image.length <= idx) image.push(0);
    image[idx] = word >>> 0;
  }

  for (const slot of slots) {
    if (slot.type === "instr") {
      const word = encodeInstruction(slot.def, slot.ops, slot.line);
      if (word !== null) emit(slot.addr, word);
    } else if (slot.type === "word") {
      emit(slot.addr, typeof slot.value === "number" ? slot.value : 0);
    } else if (slot.type === "string") {
      const bytes: number[] = [];
      for (let i = 0; i < slot.text.length; i++) bytes.push(slot.text.charCodeAt(i) & 0xff);
      for (let i = 0; i < bytes.length; i += 4) {
        const w = ((bytes[i]) | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24)) >>> 0;
        emit(slot.addr + i / 4, w);
      }
    } else if (slot.type === "space") {
      for (let i = 0; i < slot.count; i++) emit(slot.addr + i, 0);
    }
  }

  function encodeInstruction(def: InstructionDef, ops: ParsedOperand[], line: number): number | null {
    const base = (def.opcode << 24) >>> 0;

    const regOf = (op: ParsedOperand): number => {
      if (op.reg === undefined) {
        errors.push({ line, message: `Expected a register (R0..R15), got '${op.text}'.` });
        return 0;
      }
      return op.reg;
    };

    const immOf = (op: ParsedOperand): number => {
      const v = resolveOperandValue(op, line);
      if (v === null) return 0;
      if (v < -32768 || v > 65535) {
        errors.push({ line, message: `Immediate '${op.text}' out of 16-bit range (-32768..65535). Use LDI + LDIH for 32-bit constants.`, excerpt: op.text });
        return 0;
      }
      return v & 0xffff;
    };

    const addrOf = (op: ParsedOperand): number => {
      const v = resolveOperandValue(op, line);
      if (v === null) return 0;
      if (v < 0 || v > MACHINE.memAddrMax) {
        errors.push({ line, message: `Address '${op.text}' outside 0..${MACHINE.memAddrMax}.`, excerpt: op.text });
        return 0;
      }
      return v;
    };

    const pinOf = (op: ParsedOperand): number => {
      const v = resolveOperandValue(op, line);
      if (v === null || v < 0 || v > 31) {
        errors.push({ line, message: `Pin index must be 0..31, got '${op.text}'.` });
        return 0;
      }
      return v;
    };

    const xcodeOf = (op: ParsedOperand): number => {
      // Symbolic extension name — resolved through the chip's table.
      if (op.label !== undefined && !op.label.startsWith("__str:")) {
        if (extNames && extNames.has(op.label)) {
          return extNames.get(op.label)!;
        }
        const bound = extNames && extNames.size > 0
          ? `This chip binds: ${[...extNames.keys()].join(", ")}.`
          : "The selected chip binds no named extensions.";
        errors.push({
          line,
          message: `Unknown extension '${op.label}'. ${bound}`,
          excerpt: op.text,
        });
        return 0;
      }
      const v = resolveOperandValue(op, line);
      if (v === null || v < 0 || v > 15) {
        errors.push({ line, message: `Extension opcode must be 0..15, got '${op.text}'.` });
        return 0;
      }
      return v;
    };

    switch (def.format) {
      case "R": {
        // operand roles map to rd/rs/rt bit fields by position in def.operands
        let rd = 0, rs = 0, rt = 0;
        def.operands.forEach((kind, i) => {
          const r = regOf(ops[i]);
          if (kind === "rd") rd = r;
          else if (kind === "rs") rs = r;
          else if (kind === "rt") rt = r;
        });
        return (base | (rd << 20) | (rs << 16) | (rt << 12)) >>> 0;
      }
      case "I": {
        // roles by declared order; ST stores its source register in the rd field
        let rd = 0, rs = 0, imm = 0;
        if (def.mnemonic === "ST") {
          // ST rs(base), imm(offset), rt(source)
          rs = regOf(ops[0]);
          imm = immOf(ops[1]);
          rd = regOf(ops[2]); // occupies rd field
        } else if (def.mnemonic === "CMPI") {
          rs = regOf(ops[0]);
          imm = immOf(ops[1]);
        } else if (def.operands.length === 2 && def.operands[1] === "imm") {
          rd = regOf(ops[0]);
          imm = immOf(ops[1]);
        } else if (def.operands.length === 2 && def.operands[1] === "pin") {
          if (def.operands[0] === "rd") rd = regOf(ops[0]);
          else rs = regOf(ops[0]);
          imm = pinOf(ops[1]);
        } else if (def.operands.length === 1) {
          imm = immOf(ops[0]);
        } else {
          // I-format 3-operand: rd, rs, imm
          rd = regOf(ops[0]);
          rs = regOf(ops[1]);
          imm = immOf(ops[2]);
        }
        return (base | (rd << 20) | (rs << 16) | imm) >>> 0;
      }
      case "B": {
        const target = addrOf(ops[0]);
        return (base | target) >>> 0;
      }
      case "X": {
        const x = xcodeOf(ops[0]);
        const rd = regOf(ops[1]);
        const rs = regOf(ops[2]);
        const rt = regOf(ops[3]);
        return (base | (x << 20) | (rd << 16) | (rs << 12) | (rt << 8)) >>> 0;
      }
      case "S":
      default:
        return base >>> 0;
    }
  }

  if (addr > MACHINE.memWords) {
    errors.push({ line: rawLines.length, message: `Program image (${addr} words) exceeds cloud-die memory (${MACHINE.memWords} words).` });
  }

  if (image.length === 0 && errors.length === 0) {
    warnings.push({ line: 1, message: "Program is empty." });
  }

  return {
    ok: errors.length === 0 && image.length > 0,
    image,
    entryAddr,
    symbols,
    lineByAddr,
    errors,
    warnings,
    lineCount: rawLines.length,
  };
}

function signatureOf(def: InstructionDef): string {
  return def.operands.join(", ") || "no operands";
}

/* --------------------------- Disassembler -------------------------------- */

/** Best-effort decode of one machine word back to GASM text. */
export function disassembleWord(word: number, symbols?: Record<string, number>, extNames?: Map<string, number>): string {
  const op = (word >>> 24) & 0xff;
  const def = BY_OPCODE[op];
  if (!def) return `.word 0x${(word >>> 0).toString(16).padStart(8, "0")}   ; ???`;

  const rd = (word >>> 20) & 0xf;
  const rs = (word >>> 16) & 0xf;
  const rt = (word >>> 12) & 0xf;
  const immRaw = word & 0xffff;
  const simm = immRaw >= 0x8000 ? immRaw - 0x10000 : immRaw;

  const labelFor = (a: number) => {
    if (symbols) {
      const hit = Object.entries(symbols).find(([, v]) => v === a);
      if (hit) return hit[0];
    }
    return `0x${a.toString(16)}`;
  };

  switch (def.mnemonic) {
    case "LDI":
      return `LDI R${rd}, ${simm}`;
    case "LDIH":
      return `LDIH R${rd}, ${immRaw}`;
    case "SLEEP": case "HALT":
      return `${def.mnemonic} ${immRaw}`;
    case "MOV": case "NEG": case "ABS": case "NOT":
      return def.operands.length === 2 ? `${def.mnemonic} R${rd}, R${rs}` : `${def.mnemonic} R${rs}`;
    case "PSH":
      return `PSH R${rs}`;
    case "POP":
      return `POP R${rd}`;
    case "LD":
      return `LD R${rd}, [R${rs}, ${simm}]`;
    case "ST":
      return `ST [R${rs}, ${simm}], R${rd}`;
    case "ADD": case "SUB": case "MUL": case "DIV": case "MOD":
    case "AND": case "OR": case "XOR":
    case "SHL": case "SHR": case "SAR": case "ROL": case "ROR":
      return `${def.mnemonic} R${rd}, R${rs}, R${rt}`;
    case "ADDI": case "SUBI": case "ANDI": case "ORI": case "XORI":
    case "SHLI": case "SHRI": case "SARI":
      return `${def.mnemonic} R${rd}, R${rs}, ${simm}`;
    case "INC": case "DEC": case "RDCY": case "RDER": case "PINRB": case "PINWB":
    case "TXP": case "RXP":
      return `${def.mnemonic} R${def.operands[0] === "rs" ? rs : rd}`;
    case "CMP":
      return `CMP R${rs}, R${rt}`;
    case "CMPI":
      return `CMPI R${rs}, ${simm}`;
    case "TST":
      return `TST R${rs}, R${rt}`;
    case "JMP": case "JZ": case "JNZ": case "JGT": case "JLT": case "JGE": case "JLE":
    case "JCN": case "JNC": case "CALL":
      return `${def.mnemonic} ${labelFor(immRaw)}`;
    case "PINR":
      return `PINR R${rd}, ${immRaw}`;
    case "PINW":
      return `PINW R${rs}, ${immRaw}`;
    case "XINS": {
      const x = (word >>> 20) & 0xf;
      const xrd = (word >>> 16) & 0xf;
      const xrs = (word >>> 12) & 0xf;
      const xrt = (word >>> 8) & 0xf;
      const name = extNames ? [...extNames.entries()].find(([, slot]) => slot === x)?.[0] : undefined;
      return `XINS ${name ?? x}, R${xrd}, R${xrs}, R${xrt}`;
    }
    default:
      return def.mnemonic;
  }
}
