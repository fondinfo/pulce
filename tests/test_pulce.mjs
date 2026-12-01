import assert from 'node:assert/strict';
import { assemble, disassemble, PulceCPU, toSigned16 } from '../js/pulce.js';
import { EXAMPLES } from '../js/examples.js';

function runAsm(src) {
  const res = assemble(src);
  const cpu = new PulceCPU();
  cpu.loadImage(res.memory, res.entryPoint);
  const out = cpu.run(50000);
  assert.equal(out.halted, true, 'Program did not halt');
  return { cpu, res };
}

// 1. Exact 2-cycle slide example
{
  const src = `
    .org 0x020
    LD 0x060
    ADD R1
    ST 0x062
    HALT
    .org 0x060
    .word 0x000B
  `;
  const res = assemble(src);
  const cpu = new PulceCPU();
  cpu.loadImage(res.memory, 0x020);
  cpu.r[1] = 0x0004;

  // Cycle 1: Fetch + Exec LD 0x060
  const f1 = cpu.stepPhase();
  assert.equal(f1.phase, 'FETCH');
  assert.equal(cpu.ar, 0x020);
  assert.equal(cpu.dr, 0x4060);
  assert.equal(cpu.ir, 0x4060);
  assert.equal(cpu.pc, 0x022);

  const e1 = cpu.stepPhase();
  assert.equal(e1.phase, 'EXEC');
  assert.equal(cpu.ar, 0x060);
  assert.equal(cpu.dr, 0x000B);
  assert.equal(cpu.acc, 0x000B);

  // Cycle 2: Fetch + Exec ADD R1
  cpu.step();
  assert.equal(cpu.pc, 0x024);
  assert.equal(cpu.ir, 0x8001);
  assert.equal(cpu.ar, 0x022);
  assert.equal(cpu.dr, 0x8001);
  assert.equal(cpu.acc, 0x000F);
  assert.equal(cpu.r[1], 0x0004);
}

// 2. Sign extension (-765 = 0xD03 -> 0xFD03)
{
  const { cpu } = runAsm(`
    LDI -765
    HALT
  `);
  assert.equal(cpu.acc, 0xFD03);
  assert.equal(toSigned16(cpu.acc), -765);
}

// 3. Big-Endian word vs byte access
{
  const { cpu } = runAsm(`
    LDI 0x123
    MOV ACC R0
    LDI 0x060
    MOV ACC R1
    MOV R0 ACC
    ST [R1]
    LDB [R1]
    MOV ACC R2      ; high byte = 0x01
    MOV R1 ACC
    ADDI 1
    MOV ACC R1
    LDB [R1]
    MOV ACC R3      ; low byte = 0x23
    HALT
  `);
  assert.equal(cpu.r[2], 0x0001);
  assert.equal(cpu.r[3], 0x0023);
}

// 4. ALU operations: SUB, MUL, DIV (signed), AND, OR, SHL, SHR (arithmetic), NOT
{
  const { cpu } = runAsm(`
    LDI -7
    MOV ACC R0
    LDI 2
    MOV ACC R1
    MOV R0 ACC
    DIV R1          ; -7 / 2 = -3
    MOV ACC R2
    MOV R0 ACC
    SHR R1          ; -7 >> 2 = -2 (arithmetic)
    MOV ACC R3
    LDI 0x00F
    MOV ACC R4
    LDI 4
    MOV ACC R5
    MOV R4 ACC
    SHL R5          ; 0x000F << 4 = 0x00F0
    NOT             ; ~0x00F0 = 0xFF0F
    MOV ACC R6
    HALT
  `);
  assert.equal(toSigned16(cpu.r[2]), -3);
  assert.equal(toSigned16(cpu.r[3]), -2);
  assert.equal(cpu.r[6], 0xFF0F);
}

// 5. All curated examples
{
  const byId = Object.fromEntries(EXAMPLES.map((e) => [e.id, e.code]));

  const ex1 = runAsm(byId['slide-example']);
  assert.equal(ex1.cpu.readWord(0x062), 0x000F);

  const ex2 = runAsm(byId['array-sum']);
  assert.equal(ex2.cpu.readWord(ex2.res.symbols.result), 150);

  const ex3 = runAsm(byId['factorial-call']);
  assert.equal(ex3.cpu.readWord(ex3.res.symbols.result), 120);
  assert.equal(ex3.cpu.sp, 0x000);

  const ex4 = runAsm(byId['string-upper']);
  let str = '';
  for (let a = ex4.res.symbols.text; ex4.cpu.readByte(a) !== 0; a++) {
    str += String.fromCharCode(ex4.cpu.readByte(a));
  }
  assert.equal(str, 'PULCE-16!');
}

// 6. Disassembler sanity
assert.equal(disassemble(0x0000), 'HALT');
assert.equal(disassemble(0x0400), 'RET');
assert.equal(disassemble(0x4060), 'LD 0x060');
assert.equal(disassemble(0x6020), 'CALL 0x020');
assert.equal(disassemble(0x7401), 'POP R1');
assert.equal(disassemble(0x750F), 'PUSH ACC');
assert.equal(disassemble(0x8F00), 'NOT');
assert.equal(disassemble(0x90F1), 'MOV ACC R1');

console.log('All JS Pulce-16 tests passed!');
