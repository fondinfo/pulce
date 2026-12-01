// Pulce-16: Parma Ultra Light Computer for Education
// Assembler, Disassembler, and 16-bit Big-Endian CPU Simulator

export const MEM_SIZE = 0x1000; // 4096 bytes (12-bit address space: 0x000..0xFFF)
export const ADDR_MASK = 0x0FFF;
export const WORD_MASK = 0xFFFF;

export const REG_SP = 0xE;
export const REG_ACC = 0xF;

export function toSigned16(val) {
  const v = val & WORD_MASK;
  return v >= 0x8000 ? v - 0x10000 : v;
}

export function sext12(val) {
  const v = val & 0x0FFF;
  return v >= 0x0800 ? v - 0x1000 : v;
}

export function hex(val, width = 4) {
  return (val >>> 0).toString(16).toUpperCase().padStart(width, '0');
}

export function regName(code) {
  if (code >= 0 && code <= 7) return `R${code}`;
  if (code === REG_SP) return 'SP';
  if (code === REG_ACC) return 'ACC';
  return `?${hex(code, 1)}`;
}

export function parseReg(token, { allowAcc = false, allowSp = false } = {}) {
  const t = token.trim().toUpperCase();
  if (/^R[0-7]$/.test(t)) return Number(t[1]);
  if (allowAcc && t === 'ACC') return REG_ACC;
  if (allowSp && t === 'SP') return REG_SP;
  return null;
}

export function disassemble(word) {
  const w = word & WORD_MASK;
  const op = (w >>> 12) & 0xF;
  const sub = (w >>> 8) & 0xF;
  const arg12 = w & 0x0FFF;
  const s = (w >>> 4) & 0xF;
  const d = w & 0xF;

  switch (op) {
    case 0x0:
      if (w === 0x0000) return 'HALT';
      if (w === 0x0100) return 'SKZ';
      if (w === 0x0200) return 'SKN';
      if (w === 0x0300) return 'SKP';
      if (w === 0x0400) return 'RET';
      return `.word 0x${hex(w, 4)}`;
    case 0x1:
      return `JMP 0x${hex(arg12, 3)}`;
    case 0x2:
      return `LDI ${sext12(arg12)}`;
    case 0x3:
      return `ADDI ${sext12(arg12)}`;
    case 0x4:
      return `LD 0x${hex(arg12, 3)}`;
    case 0x5:
      return `ST 0x${hex(arg12, 3)}`;
    case 0x6:
      if (sub === 0x0 && isValidMovReg(s) && isValidMovReg(d)) {
        return `MOV ${regName(s)} ${regName(d)}`;
      }
      return `.word 0x${hex(w, 4)}`;
    case 0x7:
      if (s === 0x0) {
        if (sub === 0x0 && d <= 7) return `LD [R${d}]`;
        if (sub === 0x1 && d <= 7) return `ST [R${d}]`;
        if (sub === 0x2 && d <= 7) return `LDB [R${d}]`;
        if (sub === 0x3 && d <= 7) return `STB [R${d}]`;
        if (sub === 0x4 && isValidMovReg(d)) return `POP ${regName(d)}`;
        if (sub === 0x5 && isValidMovReg(d)) return `PUSH ${regName(d)}`;
      }
      return `.word 0x${hex(w, 4)}`;
    case 0x8:
      if (w === 0x8F00) return 'NOT';
      if (s === 0x0 && d <= 7) {
        const names = ['ADD', 'SUB', 'MUL', 'DIV', 'AND', 'OR', 'SHL', 'SHR'];
        if (sub < names.length) return `${names[sub]} R${d}`;
      }
      return `.word 0x${hex(w, 4)}`;
    case 0x9:
      return `CALL 0x${hex(arg12, 3)}`;
    default:
      return `.word 0x${hex(w, 4)}`;
  }
}

function isValidMovReg(code) {
  return (code >= 0 && code <= 7) || code === REG_SP || code === REG_ACC;
}

// ---------- Assembler ----------

export class AssemblyError extends Error {
  constructor(message, line) {
    super(`Line ${line}: ${message}`);
    this.name = 'AssemblyError';
    this.line = line;
    this.detail = message;
  }
}

function stripComment(line) {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '\\' && (inSingle || inDouble)) {
      i++;
      continue;
    }
    if (ch === "'" && !inDouble) {
      inSingle = !inSingle;
      continue;
    }
    if (ch === '"' && !inSingle) {
      inDouble = !inDouble;
      continue;
    }
    if (!inSingle && !inDouble) {
      if (ch === ';' || ch === '#') return line.slice(0, i);
      if (ch === '/' && line[i + 1] === '/') return line.slice(0, i);
    }
  }
  return line;
}

function splitOperands(str) {
  const parts = [];
  let cur = '';
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '\\' && (inSingle || inDouble) && i + 1 < str.length) {
      cur += ch + str[++i];
      continue;
    }
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    if (ch === ',' && !inSingle && !inDouble) {
      parts.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim().length > 0) parts.push(cur.trim());
  return parts;
}

function parseStringLiteral(raw, lineNo) {
  const s = raw.trim();
  if (s.length < 2 || s[0] !== '"' || s[s.length - 1] !== '"') {
    throw new AssemblyError(`Expected string literal, got '${raw}'`, lineNo);
  }
  const bytes = [];
  for (let i = 1; i < s.length - 1; i++) {
    let ch = s[i];
    if (ch === '\\' && i + 1 < s.length - 1) {
      const esc = s[++i];
      if (esc === 'n') bytes.push(10);
      else if (esc === 'r') bytes.push(13);
      else if (esc === 't') bytes.push(9);
      else if (esc === '0') bytes.push(0);
      else if (esc === '\\') bytes.push(92);
      else if (esc === '"') bytes.push(34);
      else bytes.push(esc.charCodeAt(0) & 0xFF);
    } else {
      bytes.push(ch.charCodeAt(0) & 0xFF);
    }
  }
  return bytes;
}

function parseNumericLiteral(token) {
  const t = token.trim();
  if (/^[+-]?0[xX][0-9a-fA-F]+$/.test(t)) {
    const neg = t.startsWith('-');
    const clean = t.replace(/^[+-]?0[xX]/, '');
    const v = parseInt(clean, 16);
    return neg ? -v : v;
  }
  if (/^[+-]?\$[0-9a-fA-F]+$/.test(t)) {
    const neg = t.startsWith('-');
    const clean = t.replace(/^[+-]?\$/, '');
    const v = parseInt(clean, 16);
    return neg ? -v : v;
  }
  if (/^[+-]?[0-9][0-9a-fA-F]*[hH]$/.test(t)) {
    const neg = t.startsWith('-');
    const clean = t.replace(/^[+-]?/, '').slice(0, -1);
    const v = parseInt(clean, 16);
    return neg ? -v : v;
  }
  if (/^[+-]?0[bB][01_]+$/.test(t)) {
    const neg = t.startsWith('-');
    const clean = t.replace(/^[+-]?0[bB]/, '').replace(/_/g, '');
    const v = parseInt(clean, 2);
    return neg ? -v : v;
  }
  if (/^[+-]?[0-9]+$/.test(t)) {
    return parseInt(t, 10);
  }
  if (/^'(.|\\[nrt0'\\])'$/.test(t)) {
    const inner = t.slice(1, -1);
    if (inner === '\\n') return 10;
    if (inner === '\\r') return 13;
    if (inner === '\\t') return 9;
    if (inner === '\\0') return 0;
    if (inner === "\\'") return 39;
    if (inner === '\\\\') return 92;
    return inner.charCodeAt(0);
  }
  return null;
}

function resolveValue(token, symbols, lineNo) {
  const lit = parseNumericLiteral(token);
  if (lit !== null) return lit;
  const key = token.trim();
  if (Object.prototype.hasOwnProperty.call(symbols, key)) {
    return symbols[key];
  }
  // Case-insensitive fallback for labels
  const lower = key.toLowerCase();
  for (const [k, v] of Object.entries(symbols)) {
    if (k.toLowerCase() === lower) return v;
  }
  throw new AssemblyError(`Undefined symbol or invalid number '${token}'`, lineNo);
}

export function assemble(source) {
  const rawLines = source.replace(/\r\n/g, '\n').split('\n');
  const symbols = {};
  const statements = [];
  let pc = 0;

  // Pass 1: parse lines, collect labels & .equ constants, compute addresses
  for (let idx = 0; idx < rawLines.length; idx++) {
    const lineNo = idx + 1;
    let text = stripComment(rawLines[idx]).trim();
    if (!text) continue;

    // Extract one or more labels at the start of the line
    while (true) {
      const m = text.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$/);
      if (!m) break;
      const label = m[1];
      if (Object.prototype.hasOwnProperty.call(symbols, label)) {
        throw new AssemblyError(`Duplicate label '${label}'`, lineNo);
      }
      symbols[label] = pc;
      text = m[2].trim();
    }
    if (!text) continue;

    const firstSpace = text.search(/\s/);
    const opRaw = firstSpace === -1 ? text : text.slice(0, firstSpace);
    const rest = firstSpace === -1 ? '' : text.slice(firstSpace + 1).trim();
    const op = opRaw.toUpperCase();

    if (op === '.ORG') {
      const val = resolveValue(rest, symbols, lineNo);
      if (val < 0 || val >= MEM_SIZE) {
        throw new AssemblyError(`.org address out of range (0x000..0xFFF): ${val}`, lineNo);
      }
      pc = val;
      continue;
    }

    if (op === '.EQU') {
      const parts = rest.includes(',') ? splitOperands(rest) : rest.split(/\s+/);
      if (parts.length !== 2) {
        throw new AssemblyError(`.equ expects NAME, VALUE`, lineNo);
      }
      const name = parts[0].trim();
      const val = resolveValue(parts[1], symbols, lineNo);
      symbols[name] = val;
      continue;
    }

    if (op === '.WORD') {
      if (pc & 1) {
        throw new AssemblyError(`.word at odd address 0x${hex(pc, 3)}`, lineNo);
      }
      const ops = splitOperands(rest);
      if (ops.length === 0) throw new AssemblyError(`.word requires at least one value`, lineNo);
      statements.push({ lineNo, addr: pc, kind: 'word', ops });
      pc += ops.length * 2;
      if (pc > MEM_SIZE) throw new AssemblyError(`Memory overflow past 0xFFF`, lineNo);
      continue;
    }

    if (op === '.BYTE') {
      const ops = splitOperands(rest);
      if (ops.length === 0) throw new AssemblyError(`.byte requires at least one value`, lineNo);
      statements.push({ lineNo, addr: pc, kind: 'byte', ops });
      pc += ops.length;
      if (pc > MEM_SIZE) throw new AssemblyError(`Memory overflow past 0xFFF`, lineNo);
      continue;
    }

    if (op === '.ASCII' || op === '.ASCIIZ') {
      const bytes = parseStringLiteral(rest, lineNo);
      if (op === '.ASCIIZ') bytes.push(0);
      statements.push({ lineNo, addr: pc, kind: 'rawbytes', bytes });
      pc += bytes.length;
      if (pc > MEM_SIZE) throw new AssemblyError(`Memory overflow past 0xFFF`, lineNo);
      continue;
    }

    if (op === '.SPACE' || op === '.ZERO') {
      const n = resolveValue(rest, symbols, lineNo);
      if (n < 0 || pc + n > MEM_SIZE) {
        throw new AssemblyError(`Invalid .space size: ${n}`, lineNo);
      }
      statements.push({ lineNo, addr: pc, kind: 'rawbytes', bytes: new Array(n).fill(0) });
      pc += n;
      continue;
    }

    if (op === '.ALIGN') {
      if (pc & 1) {
        statements.push({ lineNo, addr: pc, kind: 'rawbytes', bytes: [0] });
        pc += 1;
      }
      continue;
    }

    // Machine instruction (always 2 bytes, even address)
    if (pc & 1) {
      throw new AssemblyError(`Instruction '${op}' at odd address 0x${hex(pc, 3)} (use .align or .org)`, lineNo);
    }
    if (pc + 2 > MEM_SIZE) {
      throw new AssemblyError(`Memory overflow past 0xFFF`, lineNo);
    }
    statements.push({ lineNo, addr: pc, kind: 'instr', op, rest });
    pc += 2;
  }

  // Pass 2: encode machine code
  const memory = new Uint8Array(MEM_SIZE);
  const written = new Uint8Array(MEM_SIZE);
  const lineMap = {}; // addr -> lineNo
  const listing = []; // { addr, words/bytes, lineNo, text }

  const writeByte = (addr, b, lineNo) => {
    if (addr < 0 || addr >= MEM_SIZE) {
      throw new AssemblyError(`Address out of bounds: 0x${hex(addr, 3)}`, lineNo);
    }
    memory[addr] = b & 0xFF;
    written[addr] = 1;
  };

  const writeWord = (addr, w, lineNo) => {
    writeByte(addr, (w >>> 8) & 0xFF, lineNo);
    writeByte(addr + 1, w & 0xFF, lineNo);
  };

  let entryPoint = null;

  for (const st of statements) {
    if (st.kind === 'word') {
      const words = [];
      let a = st.addr;
      for (const tok of st.ops) {
        const val = resolveValue(tok, symbols, st.lineNo) & WORD_MASK;
        writeWord(a, val, st.lineNo);
        words.push(val);
        a += 2;
      }
      listing.push({ addr: st.addr, words, lineNo: st.lineNo, source: rawLines[st.lineNo - 1] });
    } else if (st.kind === 'byte') {
      const bytes = [];
      let a = st.addr;
      for (const tok of st.ops) {
        const val = resolveValue(tok, symbols, st.lineNo) & 0xFF;
        writeByte(a, val, st.lineNo);
        bytes.push(val);
        a += 1;
      }
      listing.push({ addr: st.addr, bytes, lineNo: st.lineNo, source: rawLines[st.lineNo - 1] });
    } else if (st.kind === 'rawbytes') {
      let a = st.addr;
      for (const b of st.bytes) {
        writeByte(a++, b, st.lineNo);
      }
      listing.push({ addr: st.addr, bytes: st.bytes, lineNo: st.lineNo, source: rawLines[st.lineNo - 1] });
    } else if (st.kind === 'instr') {
      const word = encodeInstruction(st.op, st.rest, symbols, st.lineNo);
      writeWord(st.addr, word, st.lineNo);
      lineMap[st.addr] = st.lineNo;
      if (entryPoint === null) entryPoint = st.addr;
      listing.push({ addr: st.addr, words: [word], lineNo: st.lineNo, source: rawLines[st.lineNo - 1] });
    }
  }

  return {
    memory,
    written,
    symbols,
    lineMap,
    listing,
    entryPoint: entryPoint === null ? 0 : entryPoint,
  };
}

function encodeInstruction(op, rest, symbols, lineNo) {
  const noArg = () => {
    if (rest) throw new AssemblyError(`'${op}' takes no operands`, lineNo);
  };

  const addr12 = (evenRequired = true) => {
    if (!rest) throw new AssemblyError(`'${op}' requires an address operand`, lineNo);
    const val = resolveValue(rest, symbols, lineNo);
    if (val < 0 || val > 0xFFF) {
      throw new AssemblyError(`Address out of 12-bit range (0x000..0xFFF): ${val}`, lineNo);
    }
    if (evenRequired && (val & 1)) {
      throw new AssemblyError(`'${op}' requires an even word address, got 0x${hex(val, 3)}`, lineNo);
    }
    return val & 0xFFF;
  };

  const imm12 = () => {
    if (!rest) throw new AssemblyError(`'${op}' requires a 12-bit immediate operand`, lineNo);
    const val = resolveValue(rest, symbols, lineNo);
    if (val < -2048 || val > 4095) {
      throw new AssemblyError(`Immediate out of 12-bit range (-2048..2047 or 0x000..0xFFF): ${val}`, lineNo);
    }
    return val & 0xFFF;
  };

  const regRr = () => {
    const r = parseReg(rest);
    if (r === null) throw new AssemblyError(`'${op}' expects register R0..R7, got '${rest}'`, lineNo);
    return r;
  };

  const indirectRr = () => {
    const m = rest.match(/^\[\s*([^\]]+)\s*\]$/);
    if (!m) throw new AssemblyError(`'${op}' expects indirect register [R0]..[R7], got '${rest}'`, lineNo);
    const r = parseReg(m[1]);
    if (r === null) throw new AssemblyError(`'${op}' expects [R0]..[R7], got '${rest}'`, lineNo);
    return r;
  };

  switch (op) {
    case 'HALT': noArg(); return 0x0000;
    case 'SKZ': noArg(); return 0x0100;
    case 'SKN': noArg(); return 0x0200;
    case 'SKP': noArg(); return 0x0300;
    case 'RET': noArg(); return 0x0400;
    case 'JMP': return 0x1000 | addr12(true);
    case 'LDI': return 0x2000 | imm12();
    case 'ADDI': return 0x3000 | imm12();
    case 'LD':
      if (rest.startsWith('[')) return 0x7000 | indirectRr();
      return 0x4000 | addr12(true);
    case 'ST':
      if (rest.startsWith('[')) return 0x7100 | indirectRr();
      return 0x5000 | addr12(true);
    case 'MOV': {
      const parts = rest.includes(',') ? splitOperands(rest) : rest.split(/\s+/).filter(Boolean);
      if (parts.length !== 2) {
        throw new AssemblyError(`MOV expects two registers (Rs Rd), got '${rest}'`, lineNo);
      }
      const s = parseReg(parts[0], { allowAcc: true, allowSp: true });
      const d = parseReg(parts[1], { allowAcc: true, allowSp: true });
      if (s === null || d === null) {
        throw new AssemblyError(`Invalid register in MOV '${rest}' (allowed: R0..R7, SP, ACC)`, lineNo);
      }
      return 0x6000 | (s << 4) | d;
    }
    case 'LDB': return 0x7200 | indirectRr();
    case 'STB': return 0x7300 | indirectRr();
    case 'POP': {
      const d = parseReg(rest, { allowAcc: true, allowSp: true });
      if (d === null) throw new AssemblyError(`POP expects R0..R7, SP, or ACC, got '${rest}'`, lineNo);
      return 0x7400 | d;
    }
    case 'PUSH': {
      const s = parseReg(rest, { allowAcc: true, allowSp: true });
      if (s === null) throw new AssemblyError(`PUSH expects R0..R7, SP, or ACC, got '${rest}'`, lineNo);
      return 0x7500 | s;
    }
    case 'ADD': return 0x8000 | regRr();
    case 'SUB': return 0x8100 | regRr();
    case 'MUL': return 0x8200 | regRr();
    case 'DIV': return 0x8300 | regRr();
    case 'AND': return 0x8400 | regRr();
    case 'OR':  return 0x8500 | regRr();
    case 'SHL': return 0x8600 | regRr();
    case 'SHR': return 0x8700 | regRr();
    case 'NOT': noArg(); return 0x8F00;
    case 'CALL': return 0x9000 | addr12(true);
    default:
      throw new AssemblyError(`Unknown instruction '${op}'`, lineNo);
  }
}

// ---------- CPU Simulator ----------

export class CpuError extends Error {
  constructor(message) {
    super(message);
    this.name = 'CpuError';
  }
}

export class PulceCPU {
  constructor() {
    this.mem = new Uint8Array(MEM_SIZE);
    this.reset();
  }

  reset(entryPoint = 0) {
    this.pc = entryPoint & ADDR_MASK;
    this.ir = 0;
    this.ar = 0;
    this.dr = 0;
    this.acc = 0;
    this.sp = 0; // Grows downward: first PUSH writes at 0xFFE
    this.r = new Uint16Array(8);
    this.halted = false;
    this.phase = 'FETCH'; // 'FETCH' or 'EXEC'
    this.cycles = 0;
    this.lastInstrAddr = null;
  }

  loadImage(memory, entryPoint = 0) {
    this.mem.set(memory);
    this.reset(entryPoint);
  }

  readByte(addr) {
    return this.mem[addr & ADDR_MASK];
  }

  writeByte(addr, val) {
    this.mem[addr & ADDR_MASK] = val & 0xFF;
  }

  readWord(addr) {
    const a = addr & ADDR_MASK;
    if (a & 1) {
      throw new CpuError(`Unaligned word read at odd address 0x${hex(a, 3)}`);
    }
    return (this.mem[a] << 8) | this.mem[(a + 1) & ADDR_MASK];
  }

  writeWord(addr, val) {
    const a = addr & ADDR_MASK;
    if (a & 1) {
      throw new CpuError(`Unaligned word write at odd address 0x${hex(a, 3)}`);
    }
    this.mem[a] = (val >>> 8) & 0xFF;
    this.mem[(a + 1) & ADDR_MASK] = val & 0xFF;
  }

  getReg(code) {
    if (code >= 0 && code <= 7) return this.r[code];
    if (code === REG_SP) return this.sp;
    if (code === REG_ACC) return this.acc;
    throw new CpuError(`Invalid register code 0x${hex(code, 1)}`);
  }

  setReg(code, val) {
    if (code >= 0 && code <= 7) this.r[code] = val & WORD_MASK;
    else if (code === REG_SP) this.sp = val & ADDR_MASK;
    else if (code === REG_ACC) this.acc = val & WORD_MASK;
    else throw new CpuError(`Invalid register code 0x${hex(code, 1)}`);
  }

  snapshot() {
    return {
      pc: this.pc,
      ir: this.ir,
      ar: this.ar,
      dr: this.dr,
      acc: this.acc,
      sp: this.sp,
      r: Array.from(this.r),
      halted: this.halted,
      phase: this.phase,
      cycles: this.cycles,
    };
  }

  stepPhase() {
    if (this.halted) return { phase: 'HALTED', ops: [], addr: this.pc, word: this.ir };

    if (this.phase === 'FETCH') {
      const addr = this.pc;
      this.lastInstrAddr = addr;
      this.ar = addr;
      this.dr = this.readWord(this.ar);
      this.ir = this.dr;
      this.pc = (this.pc + 2) & ADDR_MASK;
      this.phase = 'EXEC';
      return {
        phase: 'FETCH',
        addr,
        word: this.ir,
        mnemonic: disassemble(this.ir),
        ops: [
          `AR ← ${hex(this.ar, 3)}`,
          `DR ← ${hex(this.dr, 4)}`,
          `IR ← ${hex(this.ir, 4)}`,
          `PC ← ${hex(this.pc, 3)}`,
        ],
      };
    }

    // EXEC phase
    const w = this.ir;
    const op = (w >>> 12) & 0xF;
    const sub = (w >>> 8) & 0xF;
    const arg12 = w & 0x0FFF;
    const s = (w >>> 4) & 0xF;
    const d = w & 0xF;
    const ops = [];

    switch (op) {
      case 0x0:
        if (w === 0x0000) {
          this.halted = true;
          ops.push('HALT');
        } else if (w === 0x0100) {
          if (this.acc === 0) {
            this.pc = (this.pc + 2) & ADDR_MASK;
            ops.push(`ACC == 0 ⇒ PC ← ${hex(this.pc, 3)}`);
          } else {
            ops.push('ACC ≠ 0 (no skip)');
          }
        } else if (w === 0x0200) {
          if (toSigned16(this.acc) < 0) {
            this.pc = (this.pc + 2) & ADDR_MASK;
            ops.push(`ACC < 0 ⇒ PC ← ${hex(this.pc, 3)}`);
          } else {
            ops.push('ACC ≥ 0 (no skip)');
          }
        } else if (w === 0x0300) {
          if (toSigned16(this.acc) > 0) {
            this.pc = (this.pc + 2) & ADDR_MASK;
            ops.push(`ACC > 0 ⇒ PC ← ${hex(this.pc, 3)}`);
          } else {
            ops.push('ACC ≤ 0 (no skip)');
          }
        } else if (w === 0x0400) {
          this.ar = this.sp;
          this.dr = this.readWord(this.ar);
          this.pc = this.dr & ADDR_MASK;
          this.sp = (this.sp + 2) & ADDR_MASK;
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `PC ← ${hex(this.pc, 3)}`, `SP ← ${hex(this.sp, 3)}`);
        } else {
          throw new CpuError(`Reserved instruction 0x${hex(w, 4)} at 0x${hex(this.lastInstrAddr ?? 0, 3)}`);
        }
        break;

      case 0x1: // JMP xxx
        if (arg12 & 1) throw new CpuError(`Unaligned JMP target 0x${hex(arg12, 3)}`);
        this.pc = arg12;
        ops.push(`PC ← ${hex(this.pc, 3)}`);
        break;

      case 0x2: // LDI vvv
        this.acc = sext12(arg12) & WORD_MASK;
        ops.push(`ACC ← ${hex(this.acc, 4)}`);
        break;

      case 0x3: // ADDI vvv
        this.acc = (this.acc + sext12(arg12)) & WORD_MASK;
        ops.push(`ACC ← ${hex(this.acc, 4)}`);
        break;

      case 0x4: // LD xxx
        this.ar = arg12;
        this.dr = this.readWord(this.ar);
        this.acc = this.dr;
        ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `ACC ← ${hex(this.acc, 4)}`);
        break;

      case 0x5: // ST xxx
        this.ar = arg12;
        this.dr = this.acc;
        this.writeWord(this.ar, this.dr);
        ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `MEM[${hex(this.ar, 3)}] ← ${hex(this.dr, 4)}`);
        break;

      case 0x6: // MOV Rs Rd
        if (sub !== 0x0 || !isValidMovReg(s) || !isValidMovReg(d)) {
          throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
        }
        this.setReg(d, this.getReg(s));
        ops.push(`${regName(d)} ← ${hex(this.getReg(d), d === REG_SP ? 3 : 4)}`);
        break;

      case 0x7:
        if (s !== 0x0) throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
        if (sub === 0x0 && d <= 7) { // LD [Rr]
          this.ar = this.r[d] & ADDR_MASK;
          this.dr = this.readWord(this.ar);
          this.acc = this.dr;
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `ACC ← ${hex(this.acc, 4)}`);
        } else if (sub === 0x1 && d <= 7) { // ST [Rr]
          this.ar = this.r[d] & ADDR_MASK;
          this.dr = this.acc;
          this.writeWord(this.ar, this.dr);
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `MEM[${hex(this.ar, 3)}] ← ${hex(this.dr, 4)}`);
        } else if (sub === 0x2 && d <= 7) { // LDB [Rr]
          this.ar = this.r[d] & ADDR_MASK;
          this.dr = this.readByte(this.ar);
          this.acc = this.dr & 0xFF;
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `ACC ← ${hex(this.acc, 4)}`);
        } else if (sub === 0x3 && d <= 7) { // STB [Rr]
          this.ar = this.r[d] & ADDR_MASK;
          this.dr = this.acc & 0xFF;
          this.writeByte(this.ar, this.dr);
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `MEM_B[${hex(this.ar, 3)}] ← ${hex(this.dr, 2)}`);
        } else if (sub === 0x4 && isValidMovReg(d)) { // POP Rd
          this.ar = this.sp;
          this.dr = this.readWord(this.ar);
          this.sp = (this.sp + 2) & ADDR_MASK;
          this.setReg(d, this.dr);
          ops.push(`AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `${regName(d)} ← ${hex(this.getReg(d), d === REG_SP ? 3 : 4)}`, `SP ← ${hex(this.sp, 3)}`);
        } else if (sub === 0x5 && isValidMovReg(d)) { // PUSH Rs
          const val = this.getReg(d);
          this.sp = (this.sp - 2) & ADDR_MASK;
          this.ar = this.sp;
          this.dr = val;
          this.writeWord(this.ar, this.dr);
          ops.push(`SP ← ${hex(this.sp, 3)}`, `AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `MEM[${hex(this.ar, 3)}] ← ${hex(this.dr, 4)}`);
        } else {
          throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
        }
        break;

      case 0x8:
        if (w === 0x8F00) {
          this.acc = (~this.acc) & WORD_MASK;
          ops.push(`ACC ← ${hex(this.acc, 4)}`);
        } else if (s === 0x0 && d <= 7) {
          const rv = this.r[d];
          switch (sub) {
            case 0x0: this.acc = (this.acc + rv) & WORD_MASK; break;
            case 0x1: this.acc = (this.acc - rv) & WORD_MASK; break;
            case 0x2: this.acc = Math.imul(toSigned16(this.acc), toSigned16(rv)) & WORD_MASK; break;
            case 0x3: {
              const denom = toSigned16(rv);
              if (denom === 0) throw new CpuError(`Division by zero (DIV R${d})`);
              this.acc = Math.trunc(toSigned16(this.acc) / denom) & WORD_MASK;
              break;
            }
            case 0x4: this.acc = (this.acc & rv) & WORD_MASK; break;
            case 0x5: this.acc = (this.acc | rv) & WORD_MASK; break;
            case 0x6: this.acc = (this.acc << (rv & 0xF)) & WORD_MASK; break;
            case 0x7: this.acc = (toSigned16(this.acc) >> (rv & 0xF)) & WORD_MASK; break;
            default:
              throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
          }
          ops.push(`ACC ← ${hex(this.acc, 4)}`);
        } else {
          throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
        }
        break;

      case 0x9: // CALL xxx
        if (arg12 & 1) throw new CpuError(`Unaligned CALL target 0x${hex(arg12, 3)}`);
        this.sp = (this.sp - 2) & ADDR_MASK;
        this.ar = this.sp;
        this.dr = this.pc;
        this.writeWord(this.ar, this.dr);
        this.pc = arg12;
        ops.push(`SP ← ${hex(this.sp, 3)}`, `AR ← ${hex(this.ar, 3)}`, `DR ← ${hex(this.dr, 4)}`, `MEM[${hex(this.ar, 3)}] ← ${hex(this.dr, 4)}`, `PC ← ${hex(this.pc, 3)}`);
        break;

      default:
        throw new CpuError(`Reserved instruction 0x${hex(w, 4)}`);
    }

    this.phase = 'FETCH';
    this.cycles += 1;
    return {
      phase: 'EXEC',
      addr: this.lastInstrAddr,
      word: w,
      mnemonic: disassemble(w),
      ops,
    };
  }

  step() {
    if (this.halted) return [];
    const events = [];
    if (this.phase === 'FETCH') {
      events.push(this.stepPhase());
    }
    if (!this.halted && this.phase === 'EXEC') {
      events.push(this.stepPhase());
    }
    return events;
  }

  run(maxCycles = 100000) {
    let count = 0;
    while (!this.halted && count < maxCycles) {
      this.step();
      count++;
    }
    return { halted: this.halted, cycles: count };
  }
}
