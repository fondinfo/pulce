// Curated Pulce-16 educational examples (bilingual labels)

export const EXAMPLES = [
  {
    id: 'slide-example',
    name: {
      it: 'Esempio slide: somma in RAM',
      en: 'Slide example: RAM addition',
    },
    code: `; Pulce-16 — Esempio dalle slide / Slide example
; Somma MEM[0x060] (0x000B = 11) + R1 (4) = 0x000F (15) -> MEM[0x062]

        .org 0x01C
        LDI 4           ; ACC <- 4
        MOV ACC R1      ; R1 <- 4

        .org 0x020
        LD 0x060        ; 4060: ACC <- MEM[0x060] (0x000B)
        ADD R1          ; 8001: ACC <- 0x000B + 0x0004 = 0x000F
        ST 0x062        ; 5062: MEM[0x062] <- 0x000F
        HALT            ; 0000

        .org 0x060
data:   .word 0x000B    ; 11
res:    .word 0x0000    ; risultato atteso / expected: 0x000F (15)
`,
  },
  {
    id: 'array-sum',
    name: {
      it: 'Somma di un array (indiretto)',
      en: 'Array sum (indirect addressing)',
    },
    code: `; Somma degli elementi di un array terminato da 0
; Sum of a zero-terminated 16-bit array

        LDI arr         ; R0 = puntatore all'array / array pointer
        MOV ACC R0
        LDI 0           ; R1 = somma parziale / running sum
        MOV ACC R1

loop:   LD [R0]         ; ACC <- MEM[R0]
        SKZ             ; se ACC == 0 salta il JMP / if 0 skip JMP
        JMP add_it
        JMP done

add_it: ADD R1          ; ACC <- ACC + R1
        MOV ACC R1      ; R1 <- nuova somma / updated sum
        MOV R0 ACC      ; R0 <- R0 + 2 (prossima parola / next word)
        ADDI 2
        MOV ACC R0
        JMP loop

done:   MOV R1 ACC      ; ACC <- risultato finale (150 = 0x0096)
        ST result
        HALT

        .org 0x060
arr:    .word 10, 20, 30, 40, 50, 0
result: .word 0
`,
  },
  {
    id: 'factorial-call',
    name: {
      it: 'Fattoriale con CALL / RET e stack',
      en: 'Factorial with CALL / RET & stack',
    },
    code: `; Calcola 5! = 120 (0x0078) usando una subroutine ricorsiva
; Computes 5! = 120 (0x0078) using a recursive subroutine
; Convenzione: argomento e risultato in ACC / arg & return in ACC

        LDI 5           ; n = 5
        CALL fact       ; ACC <- fact(5) = 120 (0x0078)
        ST result
        HALT

; fact(ACC = n) -> ACC = n!
fact:   PUSH R1         ; salva R1 sullo stack / save R1
        MOV ACC R1      ; R1 = n
        ADDI -1         ; ACC = n - 1
        SKP             ; se n - 1 > 0 (cioè n > 1), continua / if n > 1 recurse
        JMP base
        PUSH R1         ; salva n prima della chiamata / save n
        CALL fact       ; ACC = fact(n - 1)
        POP R1          ; ripristina n / restore n
        MUL R1          ; ACC = fact(n - 1) * n
        POP R1          ; ripristina R1 chiamante / restore caller's R1
        RET

base:   LDI 1           ; caso base: 0! = 1! = 1
        POP R1
        RET

        .org 0x080
result: .word 0         ; risultato atteso / expected: 0x0078 (120)
`,
  },
  {
    id: 'string-upper',
    name: {
      it: 'Stringa in maiuscolo (LDB / STB)',
      en: 'Uppercase string (LDB / STB)',
    },
    code: `; Converte in maiuscolo una stringa ASCII terminata da 0
; Converts a zero-terminated ASCII string to uppercase in place

        LDI text        ; R0 = puntatore al byte corrente / byte pointer
        MOV ACC R0
        LDI 'a'         ; R1 = 'a' (97)
        MOV ACC R1
        LDI 'z'         ; R2 = 'z' (122)
        MOV ACC R2

loop:   LDB [R0]        ; ACC <- byte corrente / current byte
        SKZ             ; fine stringa? / null terminator?
        JMP check
        HALT

check:  MOV ACC R3      ; R3 = carattere originale / original char
        SUB R1          ; ACC = ch - 'a'
        SKN             ; se ch < 'a', non convertire / skip if < 'a'
        JMP chk_hi
        JMP next

chk_hi: MOV R2 ACC      ; ACC = 'z'
        SUB R3          ; ACC = 'z' - ch
        SKN             ; se ch > 'z', non convertire / skip if > 'z'
        JMP to_up
        JMP next

to_up:  MOV R3 ACC
        ADDI -32        ; 'a'..'z' -> 'A'..'Z'
        STB [R0]        ; scrive il byte in RAM / store byte

next:   MOV R0 ACC      ; R0 <- R0 + 1
        ADDI 1
        MOV ACC R0
        JMP loop

        .org 0x080
text:   .asciiz "Pulce-16!"
`,
  },
];
