// SPDX-License-Identifier: MIT
import test from 'node:test'
import { Sound } from '../ui/sound.mjs'
import assert from 'node:assert/strict'
import { boards } from '../board.mjs'
import { zipSync, strToU8, unzipSync } from '../zip.mjs'
import { Engine } from '../ui/engine.mjs'
import { bind } from '../ui/library.mjs'
import { Trace, frequency } from '../ui/instruments.mjs'
import { decode } from '../images.mjs'
import { decodeArm } from '../arm.mjs'
import { Runtime } from '../ui/mcu.mjs'
import { edges } from '../ui/arm-panel.mjs'
import { device } from '../ui/devices.mjs'
import { wiring } from '../ui/links.mjs'
import { randomUUID } from 'node:crypto'

function makeDivider() {
  const rows = []
  const row = (type, id, value) =>
    rows.push(JSON.stringify({ type, id, ticket: 1 }) + '||' + JSON.stringify(value) + '|')
  const fp = randomUUID()
  row('DOCHEAD', 'fp', { docType: 'FOOTPRINT', uuid: fp })
  row('META', 'meta', { title: 'RES-AXIAL' })
  for (let i = 1; i <= 2; i++)
    row('PAD', 'pad' + i, {
      num: String(i),
      centerX: (i - 1) * 300,
      centerY: 0,
      layerId: 12,
      hole: { width: 35 },
      defaultPad: { width: 70 },
    })
  row('DOCHEAD', 'board', { docType: 'PCB', uuid: randomUUID() })
  row('META', 'meta', { title: 'Divider' })
  row('POLY', 'outline', { layerId: 11, path: ['R', 0, 900, 1800, 900] })
  for (let i = 0; i < 2; i++) {
    let id = 'component' + i
    row('COMPONENT', id, { x: 300 + i * 900, y: 450, attrs: { Footprint: fp, Value: '1k' } })
    row('ATTR', 'ref' + i, { key: 'Designator', value: 'R' + (10 + i), parentId: id })
    for (let k = 1; k <= 2; k++)
      row('PAD_NET', JSON.stringify(['pad', id, k, 'pad' + k]), { padNet: ['V', 'MID', 'G'][i + k - 1] })
  }
  row('LINE', 'wire', {
    startX: 600,
    startY: 450,
    endX: 1200,
    endY: 450,
    layerId: 1,
    width: 18,
    netName: 'MID',
  })
  return zipSync({
    'index.eprj3': strToU8(JSON.stringify({ name: 'Synthetic' })),
    'pcb/main.epcb2': strToU8(rows.join('\n')),
  })
}
const supply = { pos: 'R10.1', neg: 'R11.2', volts: 5 }
test('Pro ZIP, copper connectivity, measured divider and reversible faults', () => {
  const [b] = boards(Buffer.from(makeDivider()))
  assert.equal(b.parts.length, 2)
  assert.equal(b.pads[1].island, b.pads[2].island)
  const board = bind(b)
  for (const physical of [true, false]) {
    const read = (edits) => new Engine(board, { ...supply, physical }, edits).run(1).read('R10.2')
    assert.ok(Math.abs(read([]) - 2.5) < 0.01)
    assert.ok(read([{ op: 'open', a: 'R11.1' }]) > 4.9)
    assert.ok(read([{ op: 'short', a: 'R10.2', b: 'R11.2' }]) < 0.01)
    assert.ok(Math.abs(read([]) - 2.5) < 0.01)
  }
})
test('Gerber preview has no components', () => {
  const [b] = boards(
    Buffer.from(zipSync({ 'top.gtl': strToU8('%FSLAX25Y25*%MOMM*X100Y200D03*X500Y600D03*') })),
  )
  assert.ok(b.preview && b.parts.length === 0 && b.pads.length === 2)
})
test('scope and SPI edge timing', () => {
  const t = new Trace()
  for (let n = 0; n < 500; n++) t.add(n % 100 < 50 ? 0 : 3, 0, n / 100000, 0)
  assert.ok(Math.abs(frequency(t.latest(500)) - 1000) < 0.1)
  const a = edges([[0, 128, 0, 0, 4, 0, 255]])
  assert.equal(a.length, 16)
  assert.equal(a[0][3], 1)
  assert.equal(a.at(-1)[1], 4)
})
test('AVR binary import, flash verification and simulated CPU clock', () => {
  const chip = 'atmega328p',
    image = decode(Buffer.from([0, 0, 255, 207]), 'bin', 0, chip)
  const part = { type: 'AVR', ref: 'U', order: Array.from({ length: 28 }, (_, i) => String(i + 1)) }
  const pads = part.order.map((n) => ({
    ref: 'U',
    key: 'U.' + n,
    net: ['1', '7', '20'].includes(n) ? 'V' : ['8', '22'].includes(n) ? 'G' : 'N' + n,
  }))
  const sim = new Engine({ parts: [part], pads }, { pos: 'V', neg: 'G', volts: 5 })
  const runtime = new Runtime(part, image)
  runtime.attach(sim)
  sim.run(1)
  assert.ok(runtime.cpu.cycles > 1000 && !runtime.failed)
  assert.equal(runtime.cpu.pc, 1)
  assert.throws(() => decode(Buffer.from(':00000001FE'), 'hex', 0, chip))
})
test('ARM flash address validation', () => {
  const data = Buffer.alloc(10)
  data.writeUInt32LE(0x20001000)
  data.writeUInt32LE(0x08000009, 4)
  data.writeUInt16LE(0xe7fe, 8)
  assert.deepEqual(decodeArm(data, 'bin', 0x8000000), data)
  assert.throws(() => decodeArm(data, 'bin', 0))
})
test('TFT control roles follow connectivity, not a fixed header layout', () => {
  const keys = [20, 20, 8].map((n, j) => Array.from({ length: n }, (_, i) => j + '.' + i))
  const pin = Object.fromEntries(keys.flat().map((k, i) => [k, i]))
  const s = {
    pin,
    g: 18,
    v: 17,
    U: Array(48),
    volts: 3.3,
    switches: [],
    res: [],
    bridges: [
      [17, 20],
      [18, 21],
    ],
  }
  ;[17, 18, 11, 9, 4, 6, 8, 10].forEach((q, i) => s.bridges.push([40 + i, q]))
  const link = wiring(s, { keys }, new Set(), true, true, true)
  assert.ok(link.run && link.tft)
  assert.equal(link.links, 255)
  assert.equal(link.control, 0x6420)
})
test('OLED command and pixel memory', () => {
  const d = device('OLED')
  d.begin()
  d.write(0)
  d.write(175)
  d.begin()
  d.write(64)
  d.write(129)
  assert.ok(d.on)
  assert.equal(d.ram[0], 129)
})

import { coilSignal } from '../ui/instruments.mjs'
test('LCD four-bit bus and buzzer signal', () => {
  const d = device('LCD')
  const nib = (v) => {
    d.write(v | 4)
    d.write(v)
  }
  nib(32)
  nib(0)
  nib(192)
  nib(65)
  nib(17)
  assert.ok(d.on && d.text[0].startsWith('A'))
  const signal = coilSignal(
    Array.from({ length: 400 }, (_, i) => [0, 0, i / 100000, Math.sin((i * Math.PI) / 50) * 0.01]),
  )
  assert.ok(Math.abs(signal.hz - 1000) < 1 && signal.wave.length === 100)
})

import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

test('folder, project index and standalone PCB produce equivalent geometry', () => {
  const root = mkdtempSync(join(tmpdir(), 'boardlab-test-'))
  try {
    mkdirSync(join(root, 'pcb'))
    const data = unzipSync(makeDivider())
    for (const name of ['index.eprj3', 'pcb/main.epcb2']) writeFileSync(join(root, name), data[name])
    for (const path of [root, join(root, 'index.eprj3'), join(root, 'pcb/main.epcb2')]) {
      const [board] = boards(path)
      assert.equal(board.parts.length, 2)
      assert.equal(board.pads.length, 4)
      assert.equal(board.nets.length, 3)
    }
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

function audioFixture(t, choice = '') {
  const sink = { replaceChildren() {} }
  const route = {}
  globalThis.document = { getElementById: (id) => (id === 'sink' ? sink : route) }
  globalThis.Option = class {
    constructor(name, value) { this.value = value }
  }
  t.after(() => {
    delete globalThis.document
    delete globalThis.Option
  })
  const calls = []
  const list = {
    system: 'one',
    devices: ['one', 'two'].map((id) => ({ id, name: id, volume: 0.5, mute: false })),
  }
  const sound = Object.assign(Object.create(Sound.prototype), {
    choice, level: 0.08, enabled: false,
    async rpc(op, body) {
      calls.push(op)
      if (op === 'open') return { actual: body.id }
      if (op === 'list') {
        if (this.offline) throw Error('temporary')
        return list
      }
    },
  })
  return { sound, calls, route, list }
}

test('设备列表暂时不可用时保留播放连接，重试成功后清除提示', async (t) => {
  const { sound, calls, route } = audioFixture(t, 'one')
  assert.ok(await sound.enable())
  sound.offline = true
  await sound.refresh()
  assert.ok(sound.ready)
  assert.match(route.textContent, /正在重试/)
  sound.offline = false
  await sound.refresh()
  assert.match(route.textContent, /已连接/)
  assert.deepEqual(calls, ['list', 'open', 'list', 'list'])
})

test('并发查询只发一次，默认设备改变时跟随系统模式停止播放', async (t) => {
  const { sound, list, calls } = audioFixture(t)
  await Promise.all([sound.refresh(), sound.enable()])
  assert.ok(sound.ready)
  assert.deepEqual(calls, ['list', 'open'])
  list.system = 'two'
  await sound.refresh()
  assert.equal(sound.ready, false)
  assert.equal(calls.at(-1), 'stop')
})

test('固定输出可以用上次验证的设备重连，设备移除后停止', async (t) => {
  const { sound, list, calls } = audioFixture(t, 'one')
  await sound.refresh()
  sound.offline = true
  assert.ok(await sound.enable())
  sound.offline = false
  list.system = 'two'
  await sound.refresh()
  assert.equal(sound.actual, 'one')
  list.devices = list.devices.slice(1)
  await sound.refresh()
  assert.equal(sound.ready, false)
  assert.equal(calls.at(-1), 'stop')
})

test('读取默认设备失败时不自动切换到缓存的输出', async (t) => {
  const { sound, calls } = audioFixture(t)
  await sound.refresh()
  sound.offline = true
  assert.equal(await sound.enable(), false)
  assert.deepEqual(calls, ['list', 'list'])
})
