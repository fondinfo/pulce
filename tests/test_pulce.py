import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "python"))
import pulce


class TestPulce16(unittest.TestCase):
    def run_asm(self, src: str):
        res = pulce.assemble(src)
        cpu = pulce.PulceCPU()
        cpu.load_image(res.memory, res.entry_point)
        halted, _ = cpu.run(50000)
        self.assertTrue(halted, "Program did not halt")
        return cpu, res

    def test_slide_two_cycles(self):
        src = """
            .org 0x020
            LD 0x060
            ADD R1
            ST 0x062
            HALT
            .org 0x060
            .word 0x000B
        """
        res = pulce.assemble(src)
        cpu = pulce.PulceCPU()
        cpu.load_image(res.memory, 0x020)
        cpu.r[1] = 0x0004

        f1 = cpu.step_phase()
        self.assertEqual(f1["phase"], "FETCH")
        self.assertEqual((cpu.ar, cpu.dr, cpu.ir, cpu.pc), (0x020, 0x4060, 0x4060, 0x022))

        e1 = cpu.step_phase()
        self.assertEqual(e1["phase"], "EXEC")
        self.assertEqual((cpu.ar, cpu.dr, cpu.acc), (0x060, 0x000B, 0x000B))

        cpu.step()
        self.assertEqual(cpu.pc, 0x024)
        self.assertEqual(cpu.ir, 0x8001)
        self.assertEqual(cpu.ar, 0x022)
        self.assertEqual(cpu.dr, 0x8001)
        self.assertEqual(cpu.acc, 0x000F)
        self.assertEqual(cpu.r[1], 0x0004)

    def test_sign_extension(self):
        cpu, _ = self.run_asm("LDI -765\nHALT\n")
        self.assertEqual(cpu.acc, 0xFD03)
        self.assertEqual(pulce.to_signed16(cpu.acc), -765)

    def test_big_endian_bytes(self):
        cpu, _ = self.run_asm("""
            LDI 0x123
            MOV ACC R0
            LDI 0x060
            MOV ACC R1
            MOV R0 ACC
            ST [R1]
            LDB [R1]
            MOV ACC R2
            MOV R1 ACC
            ADDI 1
            MOV ACC R1
            LDB [R1]
            MOV ACC R3
            HALT
        """)
        self.assertEqual(cpu.r[2], 0x0001)
        self.assertEqual(cpu.r[3], 0x0023)

    def test_alu_and_shifts(self):
        cpu, _ = self.run_asm("""
            LDI -7
            MOV ACC R0
            LDI 2
            MOV ACC R1
            MOV R0 ACC
            DIV R1
            MOV ACC R2
            MOV R0 ACC
            SHR R1
            MOV ACC R3
            LDI 0x00F
            MOV ACC R4
            LDI 4
            MOV ACC R5
            MOV R4 ACC
            SHL R5
            NOT
            MOV ACC R6
            HALT
        """)
        self.assertEqual(pulce.to_signed16(cpu.r[2]), -3)
        self.assertEqual(pulce.to_signed16(cpu.r[3]), -2)
        self.assertEqual(cpu.r[6], 0xFF0F)

    def test_examples_files(self):
        ex_dir = Path(__file__).resolve().parent.parent / "examples"
        cpu1, _ = self.run_asm((ex_dir / "slide.asm").read_text(encoding="utf-8"))
        self.assertEqual(cpu1.read_word(0x062), 0x000F)

        cpu2, res2 = self.run_asm((ex_dir / "factorial.asm").read_text(encoding="utf-8"))
        self.assertEqual(cpu2.read_word(res2.symbols["result"]), 120)
        self.assertEqual(cpu2.sp, 0x000)

    def test_call_and_mov_opcodes(self):
        res = pulce.assemble("CALL 0x020\nMOV ACC R1\nHALT\n")
        self.assertEqual((res.memory[0] << 8) | res.memory[1], 0x6020)
        self.assertEqual((res.memory[2] << 8) | res.memory[3], 0x90F1)
        self.assertEqual(pulce.disassemble(0x6020), "CALL 0x020")
        self.assertEqual(pulce.disassemble(0x90F1), "MOV ACC R1")

    def test_errors(self):
        with self.assertRaises(pulce.CpuError):
            self.run_asm("LDI 5\nDIV R0\nHALT\n")  # R0 == 0
        with self.assertRaises(pulce.AssemblyError):
            pulce.assemble("JMP missing_label\n")


if __name__ == "__main__":
    unittest.main()
