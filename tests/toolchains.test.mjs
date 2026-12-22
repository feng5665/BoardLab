// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import { arm } from '../arm.mjs'
import { firmware } from '../firmware.mjs'
import { Runtime } from '../ui/mcu.mjs'
import { Engine } from '../ui/engine.mjs'
import { join, dirname } from 'node:path'
import { existsSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import { setTimeout as delay } from 'node:timers/promises'
import { Catalog, meshData } from '../catalog.mjs'
import { footprint, placedBoard } from '../ui/layout.mjs'
import { bind } from '../ui/library.mjs'
import { f103Pins } from '../ui/links.mjs'
import { espSession, startEsp } from '../esp.mjs'

test('ARM GCC, virtual flash, register writes, UART, SPI and stepping', async () => {
  const code = [
    '#include "boardlab.h"',
    'int main(void) {',
    'MMIO32(RCC_BASE+24)=(1<<14)|(1<<12)|4|16;',
    'MMIO32(GPIOC_BASE+4)=0x200000;MMIO32(GPIOC_BASE+16)=8192;',
    'MMIO32(USART1_BASE+12)=0x2008;',
    'MMIO32(USART1_BASE+4)=65;',
    'MMIO32(GPIOA_BASE)=0xb0b00000;',
    'MMIO32(GPIOA_BASE+12)=0x50;',
    'MMIO32(SPI1_BASE)=68;',
    ...[17, 41, 58, 5, 44, 255, 255].flatMap((value, i) => [
      'MMIO32(GPIOA_BASE+12)=' + ([3, 5, 6].includes(i) ? 84 : 80) + ';',
      'MMIO32(SPI1_BASE+12)=' + value + ';',
    ]),
    'for(;;){}',
    '}',
  ].join('\n')
  const item = await arm({ op: 'compile', code })
  const { token, sha } = await arm({ op: 'burn', id: item.id })
  try {
    assert.equal(sha, item.sha)
    const run = { op: 'advance', token, links: 255, control: 0x6420, run: true, tft: true, trace: 8 }
    const step = await arm({ ...run, step: true, clocks: 1 })
    assert.ok(step.cycles > 0 && step.cycles < 5)
    const result = await arm({ ...run, clocks: 10000 })
    assert.equal(result.error, 0)
    assert.equal(result.outC, 8192)
    assert.equal(result.pcOut, 8192)
    assert.equal(result.uart, 'A')
    assert.equal(result.bytes, 7)
    assert.equal(result.pixels, 1)
    assert.equal(result.light, 1)
    assert.equal(result.trace.length, 7)
    const bin = readFileSync(join(item.log.split('\n').at(-1), 'flash.bin'))
    const loaded = await arm({
      op: 'load',
      ext: 'bin',
      address: 0x08000000,
      data: bin.toString('base64'),
    })
    assert.equal(loaded.sha, sha)
  } finally {
    await arm({ op: 'dispose', token })
  }
})

test('F103VB executes the reset handler from the upper 64 KiB of Flash', async () => {
  const chip = 'STM32F103VB'
  const bin = Buffer.alloc(0x10002)
  bin.writeUInt32LE(0x20005000)
  bin.writeUInt32LE(0x08010001, 4)
  bin.writeUInt16LE(0xe7fe, 0x10000)
  const item = await arm({ op: 'load', chip, ext: 'bin', address: 0x08000000, data: bin.toString('base64') })
  assert.equal(item.kib, 128)
  await assert.rejects(arm({ op: 'burn', id: item.id, chip: 'STM32F103C8' }))
  const { token } = await arm({ op: 'burn', id: item.id, chip })
  try {
    const r = await arm({ op: 'advance', token, run: true, clocks: 500 })
    assert.equal(r.error, 0)
    assert.equal(r.regs[15], 0x08010000)
    assert.ok(r.cycles >= 500)
  } finally { await arm({ op: 'dispose', token }) }
})

test('layout resolves MCU and module contacts and deduplicates thermal pads', (t) => {
  const c=new Catalog()
  assert.throws(() => c.pattern('fp/../missing'))
  if (!c.lands.size || !c.symbols.size) return t.skip('Optional land patterns not installed')
  for (const [query,count,type] of [
    ['STM32F103C8T6',48,'F103'],['ESP32-WROOM-32',39,'CATALOG'],['Arduino_Nano_v3.x',30,'AVR'],
  ]) {
    const {id}=c.search(query,'place').rows[0]
    const spec=footprint(id,c.pattern(id))
    const base={parts:[],pads:[],lines:[],notes:[],silk:[]}
    const part={spec,ref:'U1',value:spec.value,x:20,y:30,bottom:false,angle:90,nets:{}}
    const [p]=bind(placedBoard(base,[part])).parts
    assert.equal(p.pins.length,count)
    assert.equal(p.type,type)
    assert.ok(!p.problem && spec.w>0 && spec.h>0)
    const fp='fp/'+spec.fp
    assert.equal(footprint(fp,c.pattern(fp)).lands.length,spec.lands.length)
  }
})
test('installed catalog matches order codes, checks F103 pinouts and converts STEP', async (t) => {
  const c = new Catalog()
  assert.throws(() => c.readModel('../package.step'))
  if (!c.symbols.has('MCU_ST_STM32F1:STM32F103C8Tx')) return t.skip('Optional catalog not installed')
  for (const code of ['C8','CB','R8','RB','V8','VB']) {
    const name = 'STM32F103' + code + 'T6'
    const p = c.match({ model: name, pins: [] })
    assert.equal(c.search(name, 'mcu').rows[0].id, p.id)
    assert.deepEqual(Object.values(p.pins).map((s) => s === 'VBAT' ? 'VB' : s), f103Pins[code[0]])
  }
  const item = c.match({ model: 'ESP32-S3-WROOM-1-N8R8', pins: [] })
  assert.equal(item.pins[3], 'EN')
  if (!c.models.size) return
  const p = c.match({ model: 'ESP-WROOM-32', pins: [] })
  assert.ok(p.pads[1].length === 2 && p.model)
  if (c.models.get(p.model)) c.meshes.delete(p.model)
  const result = JSON.parse(gunzipSync(await meshData(c, p.model)))
  assert.ok(result.some((m) => m.indices.length > 3 && m.positions.every(Number.isFinite)))
})

for (const [target, chip, offset, entry] of [
  ['esp32', 0, 4096, 0x40090000], ['esp32s3', 9, 0, 0x40380000], ['esp32c3', 5, 0, 0x40380000],
]) test(target + ' boots a synthetic flash image through the installed backend', async (t) => {
  const arch = chip === 5 ? 'riscv32' : 'xtensa'
  if (!existsSync('tools/esp/' + arch + '/qemu/bin/qemu-system-' + arch + '.exe'))
    return t.skip('Optional ESP backend not installed')
  const bin = Buffer.alloc(4 * 1024 * 1024, 255), f = bin.subarray(offset)
  f.fill(0, 0, 48)
  f.set([233, 1, 2, 32])
  f[8] = 238
  f[12] = chip
  f[23] = 1
  f.writeUInt32LE(entry, 4)
  f.writeUInt32LE(entry, 24)
  f.writeUInt32LE(16, 28)
  // RISC-V writes 'B' to UART0 before looping. Xtensa loops at entry.
  const code = chip === 5 ? [0x600002b7,0x04200313,0x0062a023,0x0000006f] : [0xffff06]
  code.forEach((v,i) => f.writeUInt32LE(v, 32 + i*4))
  f[63] = f.subarray(32, 48).reduce((a,b) => a ^ b, 239)
  createHash('sha256').update(f.subarray(0,64)).digest().copy(f,64)
  const { token } = await startEsp(target, bin)
  try {
    const expected = 'entry 0x' + entry.toString(16)
    for (let i = 0; i < 80; i++) {
      await delay(100)
      const { log, done } = espSession(token, 'poll')
      assert.ok(!done, log)
      if (log.includes(expected) && (chip !== 5 || log.split(expected).at(-1).includes('B'))) return
    }
    assert.fail(espSession(token, 'poll').log)
  } finally { espSession(token, 'stop') }
})

test('AVR GCC and GPIO through the runtime', async () => {
  const chip = 'atmega328p'
  const item = await firmware({
    chip,
    op: 'compile',
    hz: 8000000,
    files: [{ name: 'main.c', text: '#include <avr/io.h>\nint main(void){DDRB=1;PORTB=1;for(;;){}}' }],
  })
  const hex = readFileSync(join(dirname(item.file), 'main.hex'))
  const parsed = await firmware({ op: 'load', chip, ext: 'hex', data: hex.toString('base64') })
  assert.equal(item.sha, parsed.sha)
  const part = { type: 'AVR', ref: 'U', order: Array.from({ length: 28 }, (_, i) => String(i + 1)) }
  const pads = part.order.map((n) => ({
    ref: 'U',
    key: 'U.' + n,
    net: ['1', '7', '20'].includes(n) ? 'V' : ['8', '22'].includes(n) ? 'G' : 'N' + n,
  }))
  const sim = new Engine({ parts: [part], pads }, { pos: 'V', neg: 'G', volts: 5 })
  const cpu = new Runtime(part, parsed)
  cpu.attach(sim)
  sim.run(1)
  assert.ok(cpu.cpu.cycles > 1000 && !cpu.failed && sim.read('U.14') > 4.5)
  for (const [avrVariant, count, power, ground, pb0] of [
    ['TQFP32', 32, [4,18,29], [5,21], 12],
    ['UNO', 32, [5], [29], 23],
    ['NANO', 30, [27], [4], 11],
  ]) {
    const p = { ...part, avrVariant, order: Array.from({length:count}, (_,i) => String(i + 1)) }
    const pads = p.order.map((n) => ({
      ref: 'U', key: 'U.' + n, net: power.includes(+n) ? 'V' : ground.includes(+n) ? 'G' : 'N' + n,
    }))
    const s = new Engine({parts: [p], pads}, {pos:'V', neg:'G', volts:5})
    const mcu = new Runtime(p, parsed)
    mcu.attach(s)
    s.run(1)
    assert.ok(mcu.cpu?.cycles > 1000 && !mcu.failed && s.read('U.' + pb0) > 4.5, avrVariant)
  }
})
