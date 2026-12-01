; Pulce-16 — Esempio dalle slide / Slide example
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
