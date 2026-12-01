# Pulce-16 Architecture

**Pulce-16** (*Parma Ultra Light Computer for Education*) is a 16-bit accumulator-based educational CPU architecture.

## Key Specifications

- **Word width:** 16 bits (4 hexadecimal digits), signed two's complement integers (`-32768 .. +32767`).
- **Address space:** 12-bit addresses (3 hex digits, `000` to `FFF`, 4 KB), byte-addressed in **Big-Endian** order (each 16-bit word occupies 2 consecutive bytes at an even address: high byte at the even address, low byte at the odd address).
- **Program Counter (`PC`):** on each *fetch* phase, the CPU loads the 16-bit word pointed to by `PC` into `IR` (`AR ← PC`, `DR ← MEM[AR]`, `IR ← DR`) and increments `PC` by 2 (`PC ← PC + 2`). Conditional *skip* instructions increment `PC` by 2 more bytes when the condition is true; `JMP` and `CALL` overwrite `PC` with the target address.
- **Registers:**
  - `PC` (*Program Counter*, 12-bit)
  - `IR` (*Instruction Register*, 16-bit)
  - `AR` (*Address Register*, 12-bit)
  - `DR` (*Data Register*, 16-bit)
  - `ACC` (*Accumulator*, 16-bit, register code `F`)
  - `R0`–`R7` (8 general-purpose 16-bit registers, codes `0`–`7`; `Rr` refers to one of these registers)
  - `SP` (*Stack Pointer*, 12-bit, code `E`, stack extension; grows toward lower addresses; starts at `000` mod 4096 so the first `PUSH` writes at `FFE`)
  - In `MOV Rs Rd`, `PUSH Rs`, and `POP Rd`, `Rs` and `Rd` may be `R0`–`R7`, `SP` (`E`), or `ACC` (`F`).
- **Instruction format:**
  - Most significant 4 bits: *op-code* (first hex digit).
  - **Block 0:** zero-operand instructions (`0000`–`0400`).
  - **Blocks 1–5 and 9:** 12-bit operand (`xxx` address or `vvv` sign-extended immediate `sext`).
  - **Blocks 6–8:** extended op-code (second hex digit) + register codes (`sd` or `0r`). When `Rr` holds an address, its low 12 bits are used (even address for words, any address for single bytes).

## Instruction Set

| Hex | Mnemonic | Operation and description |
| :--- | :--- | :--- |
| `0000` | `HALT` | `EXIT` — Terminate program execution |
| `0100` | `SKZ` | if `ACC == 0`, `PC ← PC + 2` — Skip next instruction if `ACC` is zero |
| `0200` | `SKN` | if `ACC < 0`, `PC ← PC + 2` — Skip next instruction if `ACC` is negative (signed) |
| `0300` | `SKP` | if `ACC > 0`, `PC ← PC + 2` — Skip next instruction if `ACC` is positive (signed) |
| `1xxx` | `JMP xxx` | `PC ← xxx` — Unconditional jump to address `xxx` |
| `2vvv` | `LDI vvv` | `ACC ← sext(vvv)` — Load sign-extended 12-bit immediate `vvv` into `ACC` |
| `3vvv` | `ADDI vvv` | `ACC ← ACC + sext(vvv)` — Add sign-extended 12-bit immediate `vvv` to `ACC` |
| `4xxx` | `LD xxx` | `ACC ← MEM[xxx]` — Load 16-bit word from RAM at `xxx` into `ACC` |
| `5xxx` | `ST xxx` | `MEM[xxx] ← ACC` — Store `ACC` into RAM at address `xxx` |
| `60sd` | `MOV Rs Rd` | `Rd ← Rs` — Copy register `Rs` into `Rd` |
| `700r` | `LD [Rr]` | `ACC ← MEM[Rr]` — Indirect word load from RAM at address in `Rr` |
| `710r` | `ST [Rr]` | `MEM[Rr] ← ACC` — Indirect word store to RAM at address in `Rr` |
| `720r` | `LDB [Rr]` | `ACC ← zext(MEM_B[Rr])` — Load byte at `Rr` into `ACC[7:0]`, zeroing bits 8..15 |
| `730r` | `STB [Rr]` | `MEM_B[Rr] ← ACC[7:0]` — Store low 8 bits of `ACC` to byte at `Rr` |
| `800r` | `ADD Rr` | `ACC ← ACC + Rr` — Integer addition |
| `810r` | `SUB Rr` | `ACC ← ACC - Rr` — Integer subtraction |
| `820r` | `MUL Rr` | `ACC ← ACC * Rr` — 16-bit signed integer multiplication |
| `830r` | `DIV Rr` | `ACC ← ACC / Rr` — Signed integer division (truncated toward zero) |
| `840r` | `AND Rr` | `ACC ← ACC & Rr` — Bitwise AND |
| `850r` | `OR Rr` | `ACC ← ACC \| Rr` — Bitwise OR |
| `860r` | `SHL Rr` | `ACC ← ACC << Rr` — Shift left (uses low 4 bits of `Rr`) |
| `870r` | `SHR Rr` | `ACC ← ACC >> Rr` — Arithmetic shift right preserving sign (`Rr` as in `SHL`) |
| `8F00` | `NOT` | `ACC ← ~ACC` — Bitwise complement of `ACC` |

### Stack & Subroutine Extension

| Hex | Mnemonic | Operation and description |
| :--- | :--- | :--- |
| `0400` | `RET` | `PC ← MEM[SP]; SP ← SP + 2` — Return from subroutine |
| `740d` | `POP Rd` | `Rd ← MEM[SP]; SP ← SP + 2` — Pop word from stack into `Rd` |
| `750s` | `PUSH Rs` | `SP ← SP - 2; MEM[SP] ← Rs` — Push word from `Rs` onto stack |
| `9xxx` | `CALL xxx` | `SP ← SP - 2; MEM[SP] ← PC; PC ← xxx` — Call subroutine at `xxx` |

All other opcodes are reserved.
