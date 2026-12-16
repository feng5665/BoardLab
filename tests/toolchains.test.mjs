// SPDX-License-Identifier: MIT
import test from 'node:test'
import assert from 'node:assert/strict'
import { arm } from '../arm.mjs'
import { firmware } from '../firmware.mjs'
import { Runtime } from '../ui/mcu.mjs'
import { Engine } from '../ui/engine.mjs'
import { join, dirname } from 'node:path'
import { readFileSync } from 'node:fs'

test('ARM GCC, virtual flash, register writes, UART, SPI and stepping', async () => {
  const code = [
    '#include "boardlab.h"',
    'int main(void) {',
    'MMIO32(RCC_BASE+24)=(1<<14)|(1<<12)|4;',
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
})
