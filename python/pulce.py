#!/usr/bin/env python3
"""Pulce-16: Parma Ultra Light Computer for Education
Standalone Python 3 Assembler, Disassembler, and 16-bit Big-Endian CPU Simulator.
"""

from __future__ import annotations

import argparse
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

MEM_SIZE = 0x1000  # 4096 bytes (12-bit address space: 0x000..0xFFF)
ADDR_MASK = 0x0FFF
WORD_MASK = 0xFFFF

REG_SP = 0xE
REG_ACC = 0xF


def to_signed16(val: int) -> int:
    v = val & WORD_MASK
    return v - 0x10000 if v >= 0x8000 else v


def sext12(val: int) -> int:
    v = val & 0x0FFF
    return v - 0x1000 if v >= 0x0800 else v


def hex_str(val: int, width: int = 4) -> str:
    return f"{val & ((1 << (width * 4)) - 1):0{width}X}"


def is_valid_mov_reg(code: int) -> bool:
    return (0 <= code <= 7) or code in (REG_SP, REG_ACC)


def reg_name(code: int) -> str:
    if 0 <= code <= 7:
        return f"R{code}"
    if code == REG_SP:
        return "SP"
    if code == REG_ACC:
        return "ACC"
    return f"?{code:X}"


def parse_reg(token: str, *, allow_acc: bool = False, allow_sp: bool = False) -> Optional[int]:
    t = token.strip().upper()
    if re.fullmatch(r"R[0-7]", t):
        return int(t[1])
    if allow_acc and t == "ACC":
        return REG_ACC
    if allow_sp and t == "SP":
        return REG_SP
    return None


def disassemble(word: int) -> str:
    w = word & WORD_MASK
    op = (w >> 12) & 0xF
    sub = (w >> 8) & 0xF
    arg12 = w & 0x0FFF
    s = (w >> 4) & 0xF
    d = w & 0xF

    if op == 0x0:
        return {
            0x0000: "HALT",
            0x0100: "SKZ",
            0x0200: "SKN",
            0x0300: "SKP",
            0x0400: "RET",
        }.get(w, f".word 0x{w:04X}")
    if op == 0x1:
        return f"JMP 0x{arg12:03X}"
    if op == 0x2:
        return f"LDI {sext12(arg12)}"
    if op == 0x3:
        return f"ADDI {sext12(arg12)}"
    if op == 0x4:
        return f"LD 0x{arg12:03X}"
    if op == 0x5:
        return f"ST 0x{arg12:03X}"
    if op == 0x6:
        return f"CALL 0x{arg12:03X}"
    if op == 0x7:
        if s == 0x0:
            if sub == 0x0 and d <= 7:
                return f"LD [R{d}]"
            if sub == 0x1 and d <= 7:
                return f"ST [R{d}]"
            if sub == 0x2 and d <= 7:
                return f"LDB [R{d}]"
            if sub == 0x3 and d <= 7:
                return f"STB [R{d}]"
            if sub == 0x4 and is_valid_mov_reg(d):
                return f"POP {reg_name(d)}"
            if sub == 0x5 and is_valid_mov_reg(d):
                return f"PUSH {reg_name(d)}"
        return f".word 0x{w:04X}"
    if op == 0x8:
        if w == 0x8F00:
            return "NOT"
        if s == 0x0 and d <= 7:
            names = ["ADD", "SUB", "MUL", "DIV", "AND", "OR", "SHL", "SHR"]
            if sub < len(names):
                return f"{names[sub]} R{d}"
        return f".word 0x{w:04X}"
    if op == 0x9:
        if sub == 0x0 and is_valid_mov_reg(s) and is_valid_mov_reg(d):
            return f"MOV {reg_name(s)} {reg_name(d)}"
        return f".word 0x{w:04X}"
    return f".word 0x{w:04X}"


# ---------- Assembler ----------

class AssemblyError(Exception):
    def __init__(self, message: str, line: int) -> None:
        super().__init__(f"Line {line}: {message}")
        self.line = line
        self.detail = message


def _strip_comment(line: str) -> str:
    in_single = False
    in_double = False
    i = 0
    while i < len(line):
        ch = line[i]
        if ch == "\\" and (in_single or in_double):
            i += 2
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        elif not in_single and not in_double:
            if ch in (";", "#"):
                return line[:i]
            if ch == "/" and i + 1 < len(line) and line[i + 1] == "/":
                return line[:i]
        i += 1
    return line


def _split_operands(s: str) -> List[str]:
    parts: List[str] = []
    cur: List[str] = []
    in_single = False
    in_double = False
    i = 0
    while i < len(s):
        ch = s[i]
        if ch == "\\" and (in_single or in_double) and i + 1 < len(s):
            cur.append(ch)
            cur.append(s[i + 1])
            i += 2
            continue
        if ch == "'" and not in_double:
            in_single = not in_single
        elif ch == '"' and not in_single:
            in_double = not in_double
        if ch == "," and not in_single and not in_double:
            parts.append("".join(cur).strip())
            cur = []
        else:
            cur.append(ch)
        i += 1
    tail = "".join(cur).strip()
    if tail:
        parts.append(tail)
    return parts


def _parse_string_literal(raw: str, line_no: int) -> List[int]:
    s = raw.strip()
    if len(s) < 2 or s[0] != '"' or s[-1] != '"':
        raise AssemblyError(f"Expected string literal, got '{raw}'", line_no)
    out: List[int] = []
    i = 1
    end = len(s) - 1
    escapes = {"n": 10, "r": 13, "t": 9, "0": 0, "\\": 92, '"': 34}
    while i < end:
        ch = s[i]
        if ch == "\\" and i + 1 < end:
            esc = s[i + 1]
            out.append(escapes.get(esc, ord(esc) & 0xFF))
            i += 2
        else:
            out.append(ord(ch) & 0xFF)
            i += 1
    return out


def _parse_numeric_literal(token: str) -> Optional[int]:
    t = token.strip()
    if re.fullmatch(r"[+-]?0[xX][0-9a-fA-F]+", t):
        neg = t.startswith("-")
        v = int(re.sub(r"^[+-]?0[xX]", "", t), 16)
        return -v if neg else v
    if re.fullmatch(r"[+-]?\$[0-9a-fA-F]+", t):
        neg = t.startswith("-")
        v = int(re.sub(r"^[+-]?\$", "", t), 16)
        return -v if neg else v
    if re.fullmatch(r"[+-]?[0-9][0-9a-fA-F]*[hH]", t):
        neg = t.startswith("-")
        v = int(re.sub(r"^[+-]?", "", t)[:-1], 16)
        return -v if neg else v
    if re.fullmatch(r"[+-]?0[bB][01_]+", t):
        neg = t.startswith("-")
        v = int(re.sub(r"^[+-]?0[bB]", "", t).replace("_", ""), 2)
        return -v if neg else v
    if re.fullmatch(r"[+-]?[0-9]+", t):
        return int(t, 10)
    if re.fullmatch(r"'(.|\\[nrt0'\\])'", t):
        inner = t[1:-1]
        escapes = {"\\n": 10, "\\r": 13, "\\t": 9, "\\0": 0, "\\'": 39, "\\\\": 92}
        return escapes.get(inner, ord(inner[0]))
    return None


def _resolve_value(token: str, symbols: Dict[str, int], line_no: int) -> int:
    lit = _parse_numeric_literal(token)
    if lit is not None:
        return lit
    key = token.strip()
    if key in symbols:
        return symbols[key]
    low = key.lower()
    for k, v in symbols.items():
        if k.lower() == low:
            return v
    raise AssemblyError(f"Undefined symbol or invalid number '{token}'", line_no)


@dataclass
class AssemblyResult:
    memory: bytearray
    written: bytearray
    symbols: Dict[str, int]
    line_map: Dict[int, int]
    listing: List[dict]
    entry_point: int


def assemble(source: str) -> AssemblyResult:
    raw_lines = source.replace("\r\n", "\n").split("\n")
    symbols: Dict[str, int] = {}
    statements: List[dict] = []
    pc = 0

    for idx, raw in enumerate(raw_lines):
        line_no = idx + 1
        text = _strip_comment(raw).strip()
        if not text:
            continue

        while True:
            m = re.match(r"^([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(.*)$", text)
            if not m:
                break
            label = m.group(1)
            if label in symbols:
                raise AssemblyError(f"Duplicate label '{label}'", line_no)
            symbols[label] = pc
            text = m.group(2).strip()
        if not text:
            continue

        parts = text.split(None, 1)
        op = parts[0].upper()
        rest = parts[1].strip() if len(parts) > 1 else ""

        if op == ".ORG":
            val = _resolve_value(rest, symbols, line_no)
            if not (0 <= val < MEM_SIZE):
                raise AssemblyError(f".org address out of range (0x000..0xFFF): {val}", line_no)
            pc = val
            continue

        if op == ".EQU":
            eq_parts = _split_operands(rest) if "," in rest else rest.split()
            if len(eq_parts) != 2:
                raise AssemblyError(".equ expects NAME, VALUE", line_no)
            symbols[eq_parts[0].strip()] = _resolve_value(eq_parts[1], symbols, line_no)
            continue

        if op == ".WORD":
            if pc & 1:
                raise AssemblyError(f".word at odd address 0x{pc:03X}", line_no)
            ops = _split_operands(rest)
            if not ops:
                raise AssemblyError(".word requires at least one value", line_no)
            statements.append({"line_no": line_no, "addr": pc, "kind": "word", "ops": ops})
            pc += len(ops) * 2
            if pc > MEM_SIZE:
                raise AssemblyError("Memory overflow past 0xFFF", line_no)
            continue

        if op == ".BYTE":
            ops = _split_operands(rest)
            if not ops:
                raise AssemblyError(".byte requires at least one value", line_no)
            statements.append({"line_no": line_no, "addr": pc, "kind": "byte", "ops": ops})
            pc += len(ops)
            if pc > MEM_SIZE:
                raise AssemblyError("Memory overflow past 0xFFF", line_no)
            continue

        if op in (".ASCII", ".ASCIIZ"):
            b = _parse_string_literal(rest, line_no)
            if op == ".ASCIIZ":
                b.append(0)
            statements.append({"line_no": line_no, "addr": pc, "kind": "rawbytes", "bytes": b})
            pc += len(b)
            if pc > MEM_SIZE:
                raise AssemblyError("Memory overflow past 0xFFF", line_no)
            continue

        if op in (".SPACE", ".ZERO"):
            n = _resolve_value(rest, symbols, line_no)
            if n < 0 or pc + n > MEM_SIZE:
                raise AssemblyError(f"Invalid .space size: {n}", line_no)
            statements.append({"line_no": line_no, "addr": pc, "kind": "rawbytes", "bytes": [0] * n})
            pc += n
            continue

        if op == ".ALIGN":
            if pc & 1:
                statements.append({"line_no": line_no, "addr": pc, "kind": "rawbytes", "bytes": [0]})
                pc += 1
            continue

        if pc & 1:
            raise AssemblyError(f"Instruction '{op}' at odd address 0x{pc:03X} (use .align or .org)", line_no)
        if pc + 2 > MEM_SIZE:
            raise AssemblyError("Memory overflow past 0xFFF", line_no)
        statements.append({"line_no": line_no, "addr": pc, "kind": "instr", "op": op, "rest": rest})
        pc += 2

    memory = bytearray(MEM_SIZE)
    written = bytearray(MEM_SIZE)
    line_map: Dict[int, int] = {}
    listing: List[dict] = []
    entry_point: Optional[int] = None

    def write_byte(addr: int, b: int, line_no: int) -> None:
        if not (0 <= addr < MEM_SIZE):
            raise AssemblyError(f"Address out of bounds: 0x{addr:03X}", line_no)
        memory[addr] = b & 0xFF
        written[addr] = 1

    def write_word(addr: int, w: int, line_no: int) -> None:
        write_byte(addr, (w >> 8) & 0xFF, line_no)
        write_byte(addr + 1, w & 0xFF, line_no)

    for st in statements:
        ln = st["line_no"]
        addr = st["addr"]
        kind = st["kind"]
        if kind == "word":
            words = []
            a = addr
            for tok in st["ops"]:
                val = _resolve_value(tok, symbols, ln) & WORD_MASK
                write_word(a, val, ln)
                words.append(val)
                a += 2
            listing.append({"addr": addr, "words": words, "line_no": ln, "source": raw_lines[ln - 1]})
        elif kind == "byte":
            bs = []
            a = addr
            for tok in st["ops"]:
                val = _resolve_value(tok, symbols, ln) & 0xFF
                write_byte(a, val, ln)
                bs.append(val)
                a += 1
            listing.append({"addr": addr, "bytes": bs, "line_no": ln, "source": raw_lines[ln - 1]})
        elif kind == "rawbytes":
            a = addr
            for b in st["bytes"]:
                write_byte(a, b, ln)
                a += 1
            listing.append({"addr": addr, "bytes": st["bytes"], "line_no": ln, "source": raw_lines[ln - 1]})
        elif kind == "instr":
            word = _encode_instruction(st["op"], st["rest"], symbols, ln)
            write_word(addr, word, ln)
            line_map[addr] = ln
            if entry_point is None:
                entry_point = addr
            listing.append({"addr": addr, "words": [word], "line_no": ln, "source": raw_lines[ln - 1]})

    return AssemblyResult(
        memory=memory,
        written=written,
        symbols=symbols,
        line_map=line_map,
        listing=listing,
        entry_point=0 if entry_point is None else entry_point,
    )


def _encode_instruction(op: str, rest: str, symbols: Dict[str, int], line_no: int) -> int:
    def no_arg() -> None:
        if rest:
            raise AssemblyError(f"'{op}' takes no operands", line_no)

    def addr12(even_required: bool = True) -> int:
        if not rest:
            raise AssemblyError(f"'{op}' requires an address operand", line_no)
        val = _resolve_value(rest, symbols, line_no)
        if not (0 <= val <= 0xFFF):
            raise AssemblyError(f"Address out of 12-bit range (0x000..0xFFF): {val}", line_no)
        if even_required and (val & 1):
            raise AssemblyError(f"'{op}' requires an even word address, got 0x{val:03X}", line_no)
        return val & 0xFFF

    def imm12() -> int:
        if not rest:
            raise AssemblyError(f"'{op}' requires a 12-bit immediate operand", line_no)
        val = _resolve_value(rest, symbols, line_no)
        if not (-2048 <= val <= 4095):
            raise AssemblyError(f"Immediate out of 12-bit range (-2048..2047 or 0x000..0xFFF): {val}", line_no)
        return val & 0xFFF

    def reg_rr() -> int:
        r = parse_reg(rest)
        if r is None:
            raise AssemblyError(f"'{op}' expects register R0..R7, got '{rest}'", line_no)
        return r

    def indirect_rr() -> int:
        m = re.fullmatch(r"\[\s*([^\]]+)\s*\]", rest)
        if not m:
            raise AssemblyError(f"'{op}' expects indirect register [R0]..[R7], got '{rest}'", line_no)
        r = parse_reg(m.group(1))
        if r is None:
            raise AssemblyError(f"'{op}' expects [R0]..[R7], got '{rest}'", line_no)
        return r

    if op == "HALT":
        no_arg(); return 0x0000
    if op == "SKZ":
        no_arg(); return 0x0100
    if op == "SKN":
        no_arg(); return 0x0200
    if op == "SKP":
        no_arg(); return 0x0300
    if op == "RET":
        no_arg(); return 0x0400
    if op == "JMP":
        return 0x1000 | addr12(True)
    if op == "LDI":
        return 0x2000 | imm12()
    if op == "ADDI":
        return 0x3000 | imm12()
    if op == "LD":
        return (0x7000 | indirect_rr()) if rest.startswith("[") else (0x4000 | addr12(True))
    if op == "ST":
        return (0x7100 | indirect_rr()) if rest.startswith("[") else (0x5000 | addr12(True))
    if op == "CALL":
        return 0x6000 | addr12(True)
    if op == "LDB":
        return 0x7200 | indirect_rr()
    if op == "STB":
        return 0x7300 | indirect_rr()
    if op == "POP":
        d = parse_reg(rest, allow_acc=True, allow_sp=True)
        if d is None:
            raise AssemblyError(f"POP expects R0..R7, SP, or ACC, got '{rest}'", line_no)
        return 0x7400 | d
    if op == "PUSH":
        s = parse_reg(rest, allow_acc=True, allow_sp=True)
        if s is None:
            raise AssemblyError(f"PUSH expects R0..R7, SP, or ACC, got '{rest}'", line_no)
        return 0x7500 | s
    alu = {"ADD": 0, "SUB": 1, "MUL": 2, "DIV": 3, "AND": 4, "OR": 5, "SHL": 6, "SHR": 7}
    if op in alu:
        return 0x8000 | (alu[op] << 8) | reg_rr()
    if op == "NOT":
        no_arg(); return 0x8F00
    if op == "MOV":
        parts = _split_operands(rest) if "," in rest else rest.split()
        if len(parts) != 2:
            raise AssemblyError(f"MOV expects two registers (Rs Rd), got '{rest}'", line_no)
        s = parse_reg(parts[0], allow_acc=True, allow_sp=True)
        d = parse_reg(parts[1], allow_acc=True, allow_sp=True)
        if s is None or d is None:
            raise AssemblyError(f"Invalid register in MOV '{rest}' (allowed: R0..R7, SP, ACC)", line_no)
        return 0x9000 | (s << 4) | d
    raise AssemblyError(f"Unknown instruction '{op}'", line_no)


# ---------- CPU Simulator ----------

class CpuError(Exception):
    pass


class PulceCPU:
    def __init__(self) -> None:
        self.mem = bytearray(MEM_SIZE)
        self.reset()

    def reset(self, entry_point: int = 0) -> None:
        self.pc = entry_point & ADDR_MASK
        self.ir = 0
        self.ar = 0
        self.dr = 0
        self.acc = 0
        self.sp = 0
        self.r = [0] * 8
        self.halted = False
        self.phase = "FETCH"
        self.cycles = 0
        self.last_instr_addr: Optional[int] = None

    def load_image(self, memory: bytes | bytearray, entry_point: int = 0) -> None:
        if len(memory) != MEM_SIZE:
            raise ValueError(f"Expected {MEM_SIZE}-byte memory image, got {len(memory)}")
        self.mem[:] = memory
        self.reset(entry_point)

    def read_byte(self, addr: int) -> int:
        return self.mem[addr & ADDR_MASK]

    def write_byte(self, addr: int, val: int) -> None:
        self.mem[addr & ADDR_MASK] = val & 0xFF

    def read_word(self, addr: int) -> int:
        a = addr & ADDR_MASK
        if a & 1:
            raise CpuError(f"Unaligned word read at odd address 0x{a:03X}")
        return (self.mem[a] << 8) | self.mem[(a + 1) & ADDR_MASK]

    def write_word(self, addr: int, val: int) -> None:
        a = addr & ADDR_MASK
        if a & 1:
            raise CpuError(f"Unaligned word write at odd address 0x{a:03X}")
        self.mem[a] = (val >> 8) & 0xFF
        self.mem[(a + 1) & ADDR_MASK] = val & 0xFF

    def get_reg(self, code: int) -> int:
        if 0 <= code <= 7:
            return self.r[code]
        if code == REG_SP:
            return self.sp
        if code == REG_ACC:
            return self.acc
        raise CpuError(f"Invalid register code 0x{code:X}")

    def set_reg(self, code: int, val: int) -> None:
        if 0 <= code <= 7:
            self.r[code] = val & WORD_MASK
        elif code == REG_SP:
            self.sp = val & ADDR_MASK
        elif code == REG_ACC:
            self.acc = val & WORD_MASK
        else:
            raise CpuError(f"Invalid register code 0x{code:X}")

    def step_phase(self) -> dict:
        if self.halted:
            return {"phase": "HALTED", "ops": [], "addr": self.pc, "word": self.ir}

        if self.phase == "FETCH":
            addr = self.pc
            self.last_instr_addr = addr
            self.ar = addr
            self.dr = self.read_word(self.ar)
            self.ir = self.dr
            self.pc = (self.pc + 2) & ADDR_MASK
            self.phase = "EXEC"
            return {
                "phase": "FETCH",
                "addr": addr,
                "word": self.ir,
                "mnemonic": disassemble(self.ir),
                "ops": [
                    f"AR <- {self.ar:03X}",
                    f"DR <- {self.dr:04X}",
                    f"IR <- {self.ir:04X}",
                    f"PC <- {self.pc:03X}",
                ],
            }

        w = self.ir
        op = (w >> 12) & 0xF
        sub = (w >> 8) & 0xF
        arg12 = w & 0x0FFF
        s = (w >> 4) & 0xF
        d = w & 0xF
        ops: List[str] = []

        if op == 0x0:
            if w == 0x0000:
                self.halted = True
                ops.append("HALT")
            elif w == 0x0100:
                if self.acc == 0:
                    self.pc = (self.pc + 2) & ADDR_MASK
                    ops.append(f"ACC == 0 => PC <- {self.pc:03X}")
                else:
                    ops.append("ACC != 0 (no skip)")
            elif w == 0x0200:
                if to_signed16(self.acc) < 0:
                    self.pc = (self.pc + 2) & ADDR_MASK
                    ops.append(f"ACC < 0 => PC <- {self.pc:03X}")
                else:
                    ops.append("ACC >= 0 (no skip)")
            elif w == 0x0300:
                if to_signed16(self.acc) > 0:
                    self.pc = (self.pc + 2) & ADDR_MASK
                    ops.append(f"ACC > 0 => PC <- {self.pc:03X}")
                else:
                    ops.append("ACC <= 0 (no skip)")
            elif w == 0x0400:
                self.ar = self.sp
                self.dr = self.read_word(self.ar)
                self.pc = self.dr & ADDR_MASK
                self.sp = (self.sp + 2) & ADDR_MASK
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"PC <- {self.pc:03X}", f"SP <- {self.sp:03X}"])
            else:
                raise CpuError(f"Reserved instruction 0x{w:04X}")
        elif op == 0x1:
            if arg12 & 1:
                raise CpuError(f"Unaligned JMP target 0x{arg12:03X}")
            self.pc = arg12
            ops.append(f"PC <- {self.pc:03X}")
        elif op == 0x2:
            self.acc = sext12(arg12) & WORD_MASK
            ops.append(f"ACC <- {self.acc:04X}")
        elif op == 0x3:
            self.acc = (self.acc + sext12(arg12)) & WORD_MASK
            ops.append(f"ACC <- {self.acc:04X}")
        elif op == 0x4:
            self.ar = arg12
            self.dr = self.read_word(self.ar)
            self.acc = self.dr
            ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"ACC <- {self.acc:04X}"])
        elif op == 0x5:
            self.ar = arg12
            self.dr = self.acc
            self.write_word(self.ar, self.dr)
            ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"MEM[{self.ar:03X}] <- {self.dr:04X}"])
        elif op == 0x6:
            if arg12 & 1:
                raise CpuError(f"Unaligned CALL target 0x{arg12:03X}")
            self.sp = (self.sp - 2) & ADDR_MASK
            self.ar = self.sp
            self.dr = self.pc
            self.write_word(self.ar, self.dr)
            self.pc = arg12
            ops.extend([f"SP <- {self.sp:03X}", f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"MEM[{self.ar:03X}] <- {self.dr:04X}", f"PC <- {self.pc:03X}"])
        elif op == 0x7:
            if s != 0x0:
                raise CpuError(f"Reserved instruction 0x{w:04X}")
            if sub == 0x0 and d <= 7:
                self.ar = self.r[d] & ADDR_MASK
                self.dr = self.read_word(self.ar)
                self.acc = self.dr
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"ACC <- {self.acc:04X}"])
            elif sub == 0x1 and d <= 7:
                self.ar = self.r[d] & ADDR_MASK
                self.dr = self.acc
                self.write_word(self.ar, self.dr)
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"MEM[{self.ar:03X}] <- {self.dr:04X}"])
            elif sub == 0x2 and d <= 7:
                self.ar = self.r[d] & ADDR_MASK
                self.dr = self.read_byte(self.ar)
                self.acc = self.dr & 0xFF
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"ACC <- {self.acc:04X}"])
            elif sub == 0x3 and d <= 7:
                self.ar = self.r[d] & ADDR_MASK
                self.dr = self.acc & 0xFF
                self.write_byte(self.ar, self.dr)
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"MEM_B[{self.ar:03X}] <- {self.dr:02X}"])
            elif sub == 0x4 and is_valid_mov_reg(d):
                self.ar = self.sp
                self.dr = self.read_word(self.ar)
                self.sp = (self.sp + 2) & ADDR_MASK
                self.set_reg(d, self.dr)
                ops.extend([f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"{reg_name(d)} <- {self.get_reg(d):04X}", f"SP <- {self.sp:03X}"])
            elif sub == 0x5 and is_valid_mov_reg(d):
                val = self.get_reg(d)
                self.sp = (self.sp - 2) & ADDR_MASK
                self.ar = self.sp
                self.dr = val
                self.write_word(self.ar, self.dr)
                ops.extend([f"SP <- {self.sp:03X}", f"AR <- {self.ar:03X}", f"DR <- {self.dr:04X}", f"MEM[{self.ar:03X}] <- {self.dr:04X}"])
            else:
                raise CpuError(f"Reserved instruction 0x{w:04X}")
        elif op == 0x8:
            if w == 0x8F00:
                self.acc = (~self.acc) & WORD_MASK
                ops.append(f"ACC <- {self.acc:04X}")
            elif s == 0x0 and d <= 7:
                rv = self.r[d]
                if sub == 0x0:
                    self.acc = (self.acc + rv) & WORD_MASK
                elif sub == 0x1:
                    self.acc = (self.acc - rv) & WORD_MASK
                elif sub == 0x2:
                    self.acc = (to_signed16(self.acc) * to_signed16(rv)) & WORD_MASK
                elif sub == 0x3:
                    denom = to_signed16(rv)
                    if denom == 0:
                        raise CpuError(f"Division by zero (DIV R{d})")
                    # Truncate toward zero (matching JS Math.trunc / C integer division)
                    self.acc = int(to_signed16(self.acc) / denom) & WORD_MASK
                elif sub == 0x4:
                    self.acc = (self.acc & rv) & WORD_MASK
                elif sub == 0x5:
                    self.acc = (self.acc | rv) & WORD_MASK
                elif sub == 0x6:
                    self.acc = (self.acc << (rv & 0xF)) & WORD_MASK
                elif sub == 0x7:
                    self.acc = (to_signed16(self.acc) >> (rv & 0xF)) & WORD_MASK
                else:
                    raise CpuError(f"Reserved instruction 0x{w:04X}")
                ops.append(f"ACC <- {self.acc:04X}")
            else:
                raise CpuError(f"Reserved instruction 0x{w:04X}")
        elif op == 0x9:
            if sub != 0x0 or not is_valid_mov_reg(s) or not is_valid_mov_reg(d):
                raise CpuError(f"Reserved instruction 0x{w:04X}")
            self.set_reg(d, self.get_reg(s))
            ops.append(f"{reg_name(d)} <- {self.get_reg(d):04X}")
        else:
            raise CpuError(f"Reserved instruction 0x{w:04X}")

        self.phase = "FETCH"
        self.cycles += 1
        return {
            "phase": "EXEC",
            "addr": self.last_instr_addr,
            "word": w,
            "mnemonic": disassemble(w),
            "ops": ops,
        }

    def step(self) -> List[dict]:
        if self.halted:
            return []
        events: List[dict] = []
        if self.phase == "FETCH":
            events.append(self.step_phase())
        if not self.halted and self.phase == "EXEC":
            events.append(self.step_phase())
        return events

    def run(self, max_cycles: int = 100000, *, trace: bool = False) -> Tuple[bool, int]:
        count = 0
        while not self.halted and count < max_cycles:
            events = self.step()
            if trace:
                for ev in events:
                    print(f"[{ev['phase']:5s}] {ev['addr']:03X} ({ev['word']:04X} {ev['mnemonic']:12s}) -> {', '.join(ev['ops'])}")
            count += 1
        return self.halted, count

    def format_registers(self) -> str:
        top = (
            f"PC={self.pc:03X}  IR={self.ir:04X}  AR={self.ar:03X}  "
            f"DR={self.dr:04X}  ACC={self.acc:04X} ({to_signed16(self.acc)})  SP={self.sp:03X}"
        )
        regs = "  ".join(f"R{i}={self.r[i]:04X}" for i in range(8))
        return f"{top}\n{regs}"


# ---------- CLI ----------

def _parse_range(spec: str) -> Tuple[int, int]:
    if ":" in spec:
        a_s, b_s = spec.split(":", 1)
        a = int(a_s, 0) & 0xFFE
        b = int(b_s, 0) & 0xFFE
        return a, max(a + 2, b)
    a = int(spec, 0) & 0xFFE
    return a, min(MEM_SIZE, a + 16)


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(prog="pulce", description="Pulce-16 Assembler, Disassembler & Simulator")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p_asm = sub.add_parser("asm", help="Assemble a Pulce-16 source file")
    p_asm.add_argument("source", type=Path, help="Input .asm file")
    p_asm.add_argument("-o", "--output", type=Path, help="Output binary image (4096 bytes)")
    p_asm.add_argument("--listing", action="store_true", help="Print assembled machine-code listing")

    p_run = sub.add_parser("run", help="Assemble and run a Pulce-16 program")
    p_run.add_argument("source", type=Path, help="Input .asm file")
    p_run.add_argument("--trace", action="store_true", help="Print Fetch/Exec micro-operation trace")
    p_run.add_argument("--max-cycles", type=int, default=100000, help="Maximum CPU cycles (default: 100000)")
    p_run.add_argument("--dump", action="append", default=[], help="Dump RAM range START:END (hex, e.g. 0x060:0x068)")

    p_dis = sub.add_parser("disasm", help="Disassemble 16-bit hex words")
    p_dis.add_argument("words", nargs="+", help="Hex words (e.g. 4060 8001 5062 0000)")

    args = parser.parse_args(argv)

    try:
        if args.cmd == "disasm":
            for tok in args.words:
                w = int(tok, 16) & WORD_MASK
                print(f"{w:04X}  {disassemble(w)}")
            return 0

        src_text = args.source.read_text(encoding="utf-8")
        res = assemble(src_text)

        if args.cmd == "asm":
            if args.output:
                args.output.write_bytes(res.memory)
            if args.listing or not args.output:
                for item in res.listing:
                    if "words" in item:
                        a = item["addr"]
                        for w in item["words"]:
                            text = disassemble(w) if a in res.line_map else f".word 0x{w:04X}"
                            print(f"{a:03X}: {w:04X}  {text}")
                            a += 2
                    elif "bytes" in item:
                        b_hex = " ".join(f"{b:02X}" for b in item["bytes"])
                        print(f"{item['addr']:03X}: {b_hex}")
            return 0

        if args.cmd == "run":
            cpu = PulceCPU()
            cpu.load_image(res.memory, res.entry_point)
            halted, cycles = cpu.run(args.max_cycles, trace=args.trace)
            status = "HALTED" if halted else f"STOPPED (limit {args.max_cycles})"
            print(f"Status: {status} after {cycles} cycles")
            print(cpu.format_registers())
            for spec in args.dump:
                start, end = _parse_range(spec)
                print(f"RAM 0x{start:03X}..0x{end:03X}:")
                for a in range(start, min(end, MEM_SIZE), 2):
                    w = cpu.read_word(a)
                    print(f"  {a:03X}: {w:04X} ({to_signed16(w):6d})  {disassemble(w)}")
            return 0
    except (AssemblyError, CpuError, OSError, ValueError) as exc:
        print(f"Error: {exc}", file=sys.stderr)
        return 1

    return 0


if __name__ == "__main__":
    raise SystemExit(main())
