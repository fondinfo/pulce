# <img src="logo.svg" alt="Pulce-16" width="36" align="absmiddle"> Pulce-16

**Pulce-16** (*Parma Ultra Light Computer for Education*) è un'architettura didattica a 16 bit basata su accumulatore, usata nel corso di *Fondamenti di Informatica* (Università di Parma).

- 🌐 **Web Simulator & Docs (GitHub Pages):** <https://fondinfo.github.io/pulce/>
- 📖 **Documentazione:** [Italiano](docs/it.md) · [English](docs/en.md)
- 🐍 **Python CLI:** [`python/pulce.py`](python/pulce.py)

## Caratteristiche / Features

- **16-bit word, 12-bit byte-addressed Big-Endian RAM** (4 KB: `0x000`–`0xFFF`).
- **Registri / Registers:** `PC`, `IR`, `AR`, `DR`, `ACC` (`F`), `R0`–`R7` (`0`–`7`), `SP` (`E`).
- **ISA completo / Full ISA:** blocco `0` (senza operandi), blocchi `1`–`6` (operando a 12 bit: `JMP`, `LDI`, `ADDI`, `LD`, `ST`, `CALL`), blocchi `7`–`9` (op-code esteso e registri: memoria indiretta word/byte, stack, ALU, `MOV`).
- **Simulatore web (JS puro):** zero dipendenze, esecuzione passo-passo per fase (*Fetch* / *Exec*) o per istruzione, vista registri, traccia micro-operazioni, memoria RAM editabile, interfaccia IT/EN.
- **Tool CLI in Python 3:** assembler, disassembler e simulatore da terminale senza dipendenze esterne.

## Utilizzo CLI Python / Python CLI Usage

```bash
# Esegue un programma con traccia Fetch/Exec e dump registri
python3 python/pulce.py run examples/slide.asm --trace --dump 0x060:0x064

# Assembla e mostra il listato in codice macchina
python3 python/pulce.py asm examples/slide.asm --listing

# Disassembla parole esadecimali
python3 python/pulce.py disasm 4060 8001 5062 0000
```

## Test / Testing

```bash
node tests/test_pulce.mjs
python3 -m unittest discover -s tests -v
```

## Pubblicazione su GitHub Pages

1. Crea il repository `fondinfo/pulce` su GitHub e fai push del branch `main`.
2. In **Settings → Pages**, imposta **Source: Deploy from a branch**, branch **`main`**, cartella **`/ (root)`**.
3. Il sito sarà disponibile su `https://fondinfo.github.io/pulce/`.
