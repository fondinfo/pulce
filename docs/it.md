# Architettura Pulce-16

**Pulce-16** (*Parma Ultra Light Computer for Education*) è un'architettura didattica a 16 bit basata su accumulatore.

## Specifiche principali

- **Larghezza di parola:** 16 bit (4 cifre esadecimali), interi con segno in complemento a due (`-32768 .. +32767`).
- **Spazio di indirizzamento:** indirizzi a 12 bit (3 cifre esadecimali, da `000` a `FFF`, 4 KB), memoria indirizzata al byte in ordine **Big-Endian** (ogni parola occupa 2 byte consecutivi agli indirizzi pari: byte alto all'indirizzo pari, byte basso al dispari).
- **Program Counter (`PC`):** a ogni fase di *fetch*, la CPU legge la parola a 16 bit puntata da `PC` nel registro `IR` (`AR ← PC`, `DR ← MEM[AR]`, `IR ← DR`) e incrementa `PC` di 2 (`PC ← PC + 2`). Le istruzioni di salto condizionato (*skip*) incrementano `PC` di ulteriori 2 byte se la condizione è vera; `JMP` e `CALL` sovrascrivono `PC` con l'indirizzo di destinazione.
- **Registri:**
  - `PC` (*Program Counter*, 12 bit)
  - `IR` (*Instruction Register*, 16 bit)
  - `AR` (*Address Register*, 12 bit)
  - `DR` (*Data Register*, 16 bit)
  - `ACC` (*Accumulatore*, 16 bit, codice `F`)
  - `R0`–`R7` (8 registri generali a 16 bit, codici `0`–`7`; `Rr` nei mnemonici indica uno di questi registri)
  - `SP` (*Stack Pointer*, 12 bit, codice `E`, estensione stack; cresce verso gli indirizzi bassi; parte da `000` mod 4096 così il primo `PUSH` scrive a `FFE`)
  - Nei mnemonici `MOV Rs Rd`, `PUSH Rs` e `POP Rd`, `Rs` e `Rd` possono indicare `R0`–`R7`, `SP` (`E`) o `ACC` (`F`).
- **Formato istruzione:**
  - 4 bit più significativi: *op-code* (prima cifra hex).
  - **Blocco 0:** istruzioni senza operandi (`0000`–`0400`).
  - **Blocchi 1–5 e 9:** 12 bit di operando (`xxx` indirizzo o `vvv` immediato con estensione di segno `sext`).
  - **Blocchi 6–8:** op-code esteso (seconda cifra hex) + codici registro (`sd` oppure `0r`). Se `Rr` contiene un indirizzo, si usano i 12 bit meno significativi (indirizzo pari per le parole, qualsiasi per i singoli byte).

## Set di istruzioni

| Hex | Mnemonico | Operazione e descrizione |
| :--- | :--- | :--- |
| `0000` | `HALT` | `EXIT` — Termina l'esecuzione del programma |
| `0100` | `SKZ` | se `ACC == 0`, `PC ← PC + 2` — Salta l'istruzione successiva se `ACC` vale zero |
| `0200` | `SKN` | se `ACC < 0`, `PC ← PC + 2` — Salta l'istruzione successiva se `ACC` è negativo (con segno) |
| `0300` | `SKP` | se `ACC > 0`, `PC ← PC + 2` — Salta l'istruzione successiva se `ACC` è positivo (con segno) |
| `1xxx` | `JMP xxx` | `PC ← xxx` — Salto incondizionato all'indirizzo `xxx` |
| `2vvv` | `LDI vvv` | `ACC ← sext(vvv)` — Carica la costante immediata `vvv` in `ACC` |
| `3vvv` | `ADDI vvv` | `ACC ← ACC + sext(vvv)` — Somma ad `ACC` la costante immediata `vvv` |
| `4xxx` | `LD xxx` | `ACC ← MEM[xxx]` — Carica in `ACC` la parola in RAM all'indirizzo `xxx` |
| `5xxx` | `ST xxx` | `MEM[xxx] ← ACC` — Salva `ACC` in RAM all'indirizzo `xxx` |
| `60sd` | `MOV Rs Rd` | `Rd ← Rs` — Copia il contenuto di `Rs` in `Rd` |
| `700r` | `LD [Rr]` | `ACC ← MEM[Rr]` — Carica in `ACC` la parola in RAM all'indirizzo puntato da `Rr` |
| `710r` | `ST [Rr]` | `MEM[Rr] ← ACC` — Salva `ACC` in RAM all'indirizzo puntato da `Rr` |
| `720r` | `LDB [Rr]` | `ACC ← zext(MEM_B[Rr])` — Carica il byte puntato da `Rr` nei bit 0..7 di `ACC`, azzerando i bit 8..15 |
| `730r` | `STB [Rr]` | `MEM_B[Rr] ← ACC[7:0]` — Salva gli 8 bit bassi di `ACC` nel byte puntato da `Rr` |
| `800r` | `ADD Rr` | `ACC ← ACC + Rr` — Somma `Rr` ad `ACC` |
| `810r` | `SUB Rr` | `ACC ← ACC - Rr` — Sottrae `Rr` da `ACC` |
| `820r` | `MUL Rr` | `ACC ← ACC * Rr` — Moltiplicazione intera a 16 bit tra `ACC` e `Rr` |
| `830r` | `DIV Rr` | `ACC ← ACC / Rr` — Divisione intera (quoziente con segno troncato verso zero) tra `ACC` e `Rr` |
| `840r` | `AND Rr` | `ACC ← ACC & Rr` — AND bit a bit tra `ACC` e `Rr` |
| `850r` | `OR Rr` | `ACC ← ACC \| Rr` — OR bit a bit tra `ACC` e `Rr` |
| `860r` | `SHL Rr` | `ACC ← ACC << Rr` — Shift a sinistra di `ACC` (usa i 4 bit bassi di `Rr`) |
| `870r` | `SHR Rr` | `ACC ← ACC >> Rr` — Shift aritmetico a destra di `ACC`, mantenendo il segno (`Rr` come in `SHL`) |
| `8F00` | `NOT` | `ACC ← ~ACC` — Complemento bit a bit di `ACC` |

### Estensione Stack e Subroutine

| Hex | Mnemonico | Operazione e descrizione |
| :--- | :--- | :--- |
| `0400` | `RET` | `PC ← MEM[SP]; SP ← SP + 2` — Ritorno da subroutine |
| `740d` | `POP Rd` | `Rd ← MEM[SP]; SP ← SP + 2` — Estrae parola dallo stack in `Rd` |
| `750s` | `PUSH Rs` | `SP ← SP - 2; MEM[SP] ← Rs` — Salva parola sullo stack da `Rs` |
| `9xxx` | `CALL xxx` | `SP ← SP - 2; MEM[SP] ← PC; PC ← xxx` — Chiamata a subroutine |

Tutti gli altri codici sono riservati.
