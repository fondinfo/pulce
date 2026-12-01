; Calcola 5! = 120 (0x0078) usando una subroutine ricorsiva
; Computes 5! = 120 (0x0078) using a recursive subroutine

        LDI 5
        CALL fact
        ST result
        HALT

fact:   PUSH R1
        MOV ACC R1
        ADDI -1
        SKP
        JMP base
        PUSH R1
        CALL fact
        POP R1
        MUL R1
        POP R1
        RET

base:   LDI 1
        POP R1
        RET

        .org 0x080
result: .word 0
