// SPDX-License-Identifier: MIT
import test from 'node:test'
import { Sound } from '../ui/sound.mjs'
import assert from 'node:assert/strict'
import { boards } from '../board.mjs'
import {
  presets, nextRef, conflict, origin, snap, landAt, placedBoard, encodeLayout, decodeLayout,
} from '../ui/layout.mjs'
import { zipSync, strToU8, unzipSync } from '../zip.mjs'
import { Engine } from '../ui/engine.mjs'
import { bind, suggestSupply, quantity, espTarget, fitFootprint, padRole, compatiblePins } from '../ui/library.mjs'
import { Trace, frequency } from '../ui/instruments.mjs'
import { decode } from '../images.mjs'
import { decodeArm } from '../arm.mjs'
import { Runtime } from '../ui/mcu.mjs'
import { edges } from '../ui/arm-panel.mjs'
import { device } from '../ui/devices.mjs'
import { wiring, modules, f103Pins } from '../ui/links.mjs'
import { validateFlash } from '../esp.mjs'
import { Catalog } from '../catalog.mjs'
import { randomUUID } from 'node:crypto'

function supplyPart(ref, ...nets) {
  return { ref, pins: nets.map((net, i) => ({ key: ref + '.' + (i + 1), net, x: 5 * i, y: 0 })) }
}
test('supply prefers the connector over other pads on the same nets and reads the DC range', () => {
  const parts = [supplyPart('S1', 'VCC', 'K1'), supplyPart('SP', 'BZ', 'GND'), supplyPart('P1', 'VCC', 'GND')]
  const silk = [{ text: 'DC 7.5-9V', x: 12, y: 5 }, { text: 'DC 12V', x: 100, y: 25 }]
  assert.deepEqual(suggestSupply({ parts, silk }), {
    pos: 'P1.1', neg: 'P1.2', volts: 9, source: '板上丝印 DC 7.5-9V',
  })
  assert.equal(suggestSupply({ parts, silk: [{ text: '16V', x: 2, y: 1 }] }).volts, undefined)
  assert.equal(suggestSupply({ parts: parts.slice(0, 2), silk }).pos, 'S1.1')
  assert.equal(suggestSupply({ parts: parts.slice(0, 2), silk }).volts, undefined)
})
test('supply uses net polarity, handles 3V3 and does not guess ambiguous rails or voltages', () => {
  const parts = [supplyPart('J1', '0V', '3V3')]
  assert.deepEqual(suggestSupply({ parts }), { pos: 'J1.2', neg: 'J1.1', volts: 3.3, source: '网络 3V3' })
  const silk = [{ text: 'DC 12V', x: 5, y: 6 }]
  assert.equal(suggestSupply({ parts, silk }).volts, undefined)
  const other = supplyPart('CN2', '+5V', '0V')
  assert.equal(suggestSupply({ parts: [other] }).volts, 5)
  const ambiguous = suggestSupply({ parts: [...parts, other], silk })
  assert.equal(ambiguous.pos, undefined)
  assert.equal(ambiguous.volts, undefined)
  assert.equal(suggestSupply({ parts: [supplyPart('P1', 'GND', 'SIG')] }).pos, undefined)
  assert.equal(suggestSupply({ parts: [supplyPart('P1', 'GND', '48V')] }).volts, undefined)
})

function blankBoard(segments = false) {
  const rows = []
  function add(type, value) {
    rows.push(JSON.stringify({ type, id: String(rows.length), ticket: 1 })+'||'+JSON.stringify(value)+'|')
  }
  add('DOCHEAD', { docType: 'PCB', uuid: randomUUID() })
  add('META', { title: 'Empty' })
  if (segments) {
    for (const [startX,startY,endX,endY] of [
      [-500,2000,2500,2000],[-500,0,2500,0],[2500,0,2500,2000],[-500,2000,-500,0],
    ]) add('LINE', {layerId:11,startX,startY,endX,endY})
  } else add('POLY', {layerId:11,path:['R',-500,2000,3000,2000]})
  return boards(Buffer.from(zipSync({'pcb/main.epcb2': strToU8(rows.join('\n'))})))[0]
}
function resistor(ref,x,y) {
  return {spec:presets.get('std/R'),ref,value:'1k',x,y,angle:0,bottom:false,nets:{}}
}
test('empty Pro PCB, offset outline, reversible placement and logical divider', () => {
  const base = blankBoard()
  assert.deepEqual(blankBoard(true).edge,base.edge)
  assert.deepEqual(origin(base).map(n => +n.toFixed(3)),[-12.7,0])
  assert.deepEqual(snap(base,-2.8,19.9,0.5),{x:-2.7,y:20})
  const a = resistor('R1',0,10), b = resistor('R2',0,20)
  a.nets = {1:'V',2:'MID'}
  b.nets = {1:'MID',2:'G'}
  const result = placedBoard(base,[a,b])
  assert.equal(nextRef(result,[],'R'),'R3')
  assert.equal(base.pads.length+base.parts.length,0)
  assert.equal(placedBoard(base,[]),base)
  assert.notEqual(result.pads[1].island,result.pads[2].island)
  const sim = new Engine(bind(result),{pos:'R1.1',neg:'R2.2',volts:5})
  assert.ok(Math.abs(sim.run(0.4).read('R1.2')-2.5)<0.01)
  assert.match(conflict(result,[],resistor('R3',0,10)),/原板/)
})
test('layout mirroring, clearances, cut-in and mounting holes', () => {
  const base=blankBoard(), a=resistor('R1',10,12)
  const b={...a,ref:'R2',bottom:true,angle:90}
  const q=landAt(b,b.spec.lands[0])
  assert.deepEqual([q.x,q.y,q.layer],[10,17.08,12])
  assert.match(conflict(base,[a],b),/重叠/)
  a.spec=b.spec=presets.get('std/R0805')
  assert.equal(conflict(base,[a],b),'')
  assert.equal(landAt(b,b.spec.lands[0]).layer,2)
  assert.match(conflict(base,[a],{...b,bottom:false}),/重叠/)
  assert.match(conflict(base,[a],{...b,ref:a.ref}),/位号/)
  assert.match(conflict(base,[],{...a,y:0}),/板框/)
  assert.match(conflict({...base,radius:5},[],{...a,x:-11,y:1}),/板框/)
  assert.match(conflict({...base,pads:[{x:10,y:12,hole:3}]},[],a),/孔位/)
  const edge=[[0,0],[20,0],[20,20],[10.2,20],[10.2,10],[9.8,10],[9.8,20],[0,20]]
  assert.match(conflict({...base,edge},[],a),/板边/)
})
test('layout round trip and rejected imports', async () => {
  const base=blankBoard(), a=resistor('R1',10,10)
  a.nets[2]='GND'
  const text=encodeLayout(base,[a])
  const restore=(s) => decodeLayout(base,s,id => presets.get(id))
  assert.equal(encodeLayout(base,await restore(text)),text)
  await assert.rejects(restore(encodeLayout(blankBoard(),[a])),/不匹配/)
  await assert.rejects(restore(encodeLayout(base,[a,a])),/位号/)
  for (const invalid of [{angle:45},{nets:{3:'GND'}},{ref:'!'}, {x:1e6},{spec:{id:'missing'}}])
    await assert.rejects(restore(encodeLayout(base,[{...a,...invalid}])))
})
function makeDivider(fpName = 'RES-AXIAL', values = { Value: '1k' }) {
  const rows = []
  const row = (type, id, value) =>
    rows.push(JSON.stringify({ type, id, ticket: 1 }) + '||' + JSON.stringify(value) + '|')
  const fp = randomUUID()
  row('DOCHEAD', 'fp', { docType: 'FOOTPRINT', uuid: fp })
  row('META', 'meta', { title: fpName })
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
    row('COMPONENT', id, { x: 300 + i * 900, y: 450, attrs: { Footprint: fp, ...values } })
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
function circuit(rows, lib) {
  const parts = rows.map(([ref, model, nets, value = model, fp = '', nums]) => ({
    ref, model, fp, value,
    pins: nets.map((net, i) => {
      const num = nums?.[i] ?? String(i + 1)
      return { num, ref, net, key: ref + '.' + num }
    }),
  }))
  return bind({ uuid: 'test', parts, pads: parts.flatMap((p) => p.pins), notes: [] }, lib)
}
const dc = { pos: 'V', neg: 'G', volts: 5 }
function simulate(rows, edits = [], lib) {
  const b = circuit(rows, lib)
  assert.deepEqual(b.notes, [])
  const sim = new Engine(b, dc, edits).run(0.4)
  assert.equal(sim.errors, 0)
  return sim
}
function near(actual, expected, delta = 0.01) {
  assert.ok(Math.abs(actual - expected) < delta, actual + ' differs from ' + expected)
}

test('Pro inductance attributes, units and zero-ohm links', () => {
  const [raw] = boards(Buffer.from(makeDivider('IND-SMD', { Inductance: '4u7H' })))
  const part = bind(raw).parts[0]
  assert.equal(part.type, 'L')
  near(part.amount, 4.7e-6, 1e-14)
  near(quantity('10 µH', 'L'), 1e-5, 1e-14)
  assert.ok(Number.isNaN(quantity('10uF', 'L')))
  assert.ok(Number.isNaN(quantity('10mH', 'R')))
  assert.equal(quantity('4K7Ω', 'R'), 4700)
  assert.equal(quantity('1N4733A-TR', 'ZENER'), 5.1)
  assert.equal(quantity('1N4761A', 'ZENER'), 75)
  assert.equal(quantity('BZX55C6V8', 'ZENER'), 6.8)
  assert.ok(Number.isNaN(quantity('1N4762A', 'ZENER')))
  const rows = [['R1', '0R', ['V', 'OUT']], ['R2', '1k', ['OUT', 'G']]]
  near(simulate(rows).read('OUT'), 5)
  near(simulate(rows, [{ op: 'value', a: 'R2', value: 0 }]).read('OUT'), 5 * 0.04 / 0.58)
})

test('pin validation and explicit mapping override automatic BJT and diode orders', () => {
  const rows = [
    ['Q1', 'MMBT3906', ['B', 'E', 'C'], 'PNP', 'SOT-23'],
    ['D1', 'SS14', ['G', 'V'], 'SS14', 'SMA', ['K', 'A']],
    ['U1', '74HC138D', Array(14).fill('G')],
    ['L1', '0H', ['V', 'G']],
    ['D2', 'ZENER', ['V', 'G']],
    ['U2', '74HC140', Array(14).fill('G')],
  ]
  const { parts } = circuit(rows)
  assert.deepEqual(parts[0].order, ['2', '1', '3'])
  assert.deepEqual(parts[1].order, ['A', 'K'])
  assert.match(parts[2].problem, /16/)
  assert.match(parts[3].problem, /参数/)
  assert.match(parts[4].problem, /稳压/)
  assert.equal(parts[5].type, 'UNKNOWN')
  const lib = {
    [parts[0].signature]: { order: ['1', '2', '3'] },
    [parts[1].instance]: { order: ['K', 'K'] },
  }
  const mapped = circuit(rows, lib)
  assert.deepEqual(mapped.parts[0].order, ['1', '2', '3'])
  assert.match(mapped.parts[1].problem, /不同/)
  const numbers = Array.from({ length: 14 }, (_, j) => String(j + 2))
  const odd = [['U1', '74HC04', Array(14).fill('G'), '', 'DIP', numbers]]
  const u = circuit(odd).parts[0]
  assert.match(u.problem, /手动映射/)
  assert.deepEqual(circuit(odd, { [u.instance]: { order: numbers } }).notes, [])
})

test('inductor current follows RL response, preserves storage and decays without audio', () => {
  const board = circuit([['L1', '100mH', ['V', 'M']], ['R1', '100', ['M', 'G']]])
  const s = new Engine(board, dc)
  s.ramp = dc.volts
  s.run(1)
  const i = s.coils[0].i
  near(i, 5 / 100.6 * (1 - Math.exp(-1.006)), 0.00005)
  assert.equal(s.buzz.length, 0)
  const changed = new Engine(board, dc, [{ op: 'value', a: 'L1', value: 0.2 }], s)
  assert.equal(changed.coils[0].i, i)
  changed.run(1, [], false)
  near(changed.coils[0].i, i * Math.exp(-0.5505), 0.00005)
})

test('potentiometer live adjustment, load and saved instance position', () => {
  const rows = [['RV1', '3296W', ['G', 'M', 'V'], '10k']]
  const s = simulate(rows)
  near(s.read('M'), 2.5)
  for (const pct of [0, 25, 75, 100]) {
    s.setWiper('RV1', pct)
    near(s.run(0.01).read('M'), pct / 20)
  }
  const lib = { [s.b.parts[0].instance]: { wiper: 25 } }
  near(simulate(rows, [], lib).read('M'), 1.25)
  near(simulate([...rows, ['R1', '5k', ['M', 'G']]]).read('M'), 5 / 3)
})

test('Schottky forward drop, Zener reverse knee, flipping and value faults', () => {
  const r = ['R1', '1k', ['V', 'M']]
  const schottky = [r, ['D1', 'SS14', ['M', 'G']]]
  const flip = [{ op: 'flip', a: 'D1' }]
  near(simulate(schottky).read('M'), 0.268)
  near(simulate(schottky, flip).read('M'), 5)
  const zener = [r, ['D1', 'BZT52C3V3', ['M', 'G']]]
  near(simulate(zener).read('M'), 3.308)
  near(simulate(zener, flip).read('M'), 0.644)
  near(simulate(zener, [{ op: 'value', a: 'D1', value: quantity('2V7', 'ZENER') }]).read('M'), 2.711)
})

test('high-side and low-side switches, including intrinsic MOS diodes', () => {
  for (const [name, high, mos] of [
    ['2N3904', false, false], ['2N3906', true, false], ['2N7002', false, true], ['AO3401A', true, true],
  ]) {
    const source = high ? 'V' : 'G', load = high ? 'G' : 'V'
    for (const on of [false, true]) {
      const s = simulate([
        ['R1', '1k', [load, 'OUT']], ['R2', '10k', [on ? load : source, 'IN']],
        ['Q1', name, mos ? ['IN', source, 'OUT'] : [source, 'IN', 'OUT']],
      ])
      near(s.read('OUT'), high === on ? 5 : 0, 0.2)
    }
    if (mos) {
      const s = simulate([['R1', '1k', [source, 'D']], ['Q1', name, [load, load, 'D']]])
      near(Math.abs(s.read('D') - s.read(load)), 0.63)
    }
  }
})

test('74HC binary gates use all four physical channels and correct truth tables', () => {
  for (const [code, expected] of [
    ['00', '1110'], ['02', '1000'], ['08', '0001'], ['32', '0111'], ['86', '0110'],
  ]) {
    const nets = code === '02'
      ? 'Y0 G G Y1 G V G V G Y2 V V Y3 V'
      : 'G G Y0 G V Y1 G Y2 V G Y3 V V V'
    const s = simulate([['U1', 'SN74HC' + code + 'DR', nets.split(' ')]])
    for (let j = 0; j < 4; j++) near(s.read('Y' + j), Number(expected[j]) * 5)
  }
})

test('74HC04 cascades, 74HC14 retains Schmitt state inside hysteresis band', () => {
  const pins = 'M A A B B C G D C E D F E V'.split(' ')
  for (const type of ['74HC04', '74HC14']) {
    const s = simulate([['U1', type, pins], ['RV1', '10k', ['G', 'M', 'V']]])
    for (const pct of [20, 55, 80, 45]) {
      s.setWiper('RV1', pct)
      s.run(0.04)
      const high = type === '74HC14' ? pct === 20 || pct === 55 : pct < 50
      for (const [j, key] of [...'ABCDEF'].entries()) near(s.read(key), high === (j % 2 === 0) ? 5 : 0)
      const rebuilt = new Engine(s.b, dc, [{ op: 'value', a: 'RV1', value: 20000 }], s)
      rebuilt.run(0.04)
      near(rebuilt.read('M'), pct / 20)
      near(rebuilt.read('A'), high ? 5 : 0)
    }
  }
})

test('74HC125 disabled and unpowered channels release the bus', () => {
  const rows = [
    ['U1', '74HC125', 'G V A G G B G C V V D G V V'.split(' ')],
    ['R1', '10k', ['A', 'G']], ['R2', '10k', ['B', 'V']],
    ['R3', '10k', ['C', 'G']], ['R4', '10k', ['D', 'V']],
  ]
  const s = simulate(rows)
  near(s.read('A'), 5, 0.02)
  near(s.read('B'), 0, 0.02)
  near(s.read('C'), 0)
  near(s.read('D'), 5)
  for (const a of ['U1.14', 'U1.7']) {
    const unpowered = simulate(rows, [{ op: 'open', a }])
    near(unpowered.read('A'), 0)
    near(unpowered.read('B'), 5)
  }
})

test('74HC138 decodes all addresses and observes all three enable pins', () => {
  for (let code = 0; code < 8; code++)
    for (const enable of ['GGV', 'VGV', 'GVV', 'GGG']) {
      const abc = [1, 2, 4].map((bit) => code & bit ? 'V' : 'G')
      const nets = [...abc, ...enable, ...'Y7 G Y6 Y5 Y4 Y3 Y2 Y1 Y0 V'.split(' ')]
      const s = simulate([['U1', '74HC138', nets]])
      for (let j = 0; j < 8; j++)
        near(s.read('Y' + j), enable === 'GGV' && j === code ? 0 : 5)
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
  const extended = Buffer.concat([data, Buffer.alloc(65536)])
  assert.throws(() => decodeArm(extended, 'bin', 0x8000000, 'STM32F103R8'))
  assert.deepEqual(decodeArm(extended, 'bin', 0x8000000, 'STM32F103RB'), extended)
  assert.throws(() => decodeArm(data, 'bin', 0x8000000, 'STM32F407VG'))
})
test('direct F103 packages observe all supply pins, reset, boot mode and GPIO', () => {
  for (const code of ['C8','CB','R8','RB','V8','VB']) {
    const roles = f103Pins[code[0]], model = 'STM32F103' + code
    const nets = roles.map((r) => /^VDD/.test(r) ? 'V' : /^VSS/.test(r) ? 'G' : r)
    const board = circuit([['U1', model + 'T6', nets]])
    const binding = modules(board)
    assert.equal(binding.target, model)
    assert.ok(binding.direct && !binding.issues.length)
    const status = { outA: 1, pa: 1, outB: 2, pb: 2, outC: 8192, pcOut: 8192, outE: 4, pe: 4 }
    const connect = (s) => wiring(s, binding, new Set(), true, true, true, status)
    const supply = { ...dc, volts: 3.3 }
    const sim = new Engine(board, supply)
    assert.equal(connect(sim).run, true)
    sim.run(0.3)
    for (const role of ['PA0', 'PB1', 'PC13', ...(code[0] === 'V' ? ['PE2'] : [])])
      near(sim.read('U1.' + (roles.indexOf(role) + 1)), 3.3)
    const pad = (name) => 'U1.' + (roles.indexOf(name) + 1)
    for (const fault of [
      { op: 'open', a: pad('VDDA') }, { op: 'open', a: pad('VSS') },
      { op: 'short', a: pad('NRST'), b: pad('VSS') },
      { op: 'short', a: pad('BOOT0'), b: pad('VDD') },
    ]) assert.equal(connect(new Engine(board, supply, [fault])).run, false)
  }
  for (const model of ['STM32F407VGT6', 'STM32F103VET6', 'STM32F103CBU6', 'ESP32-C6'])
    assert.equal(circuit([['U', model, Array(48).fill('')]]).parts[0].type, 'CATALOG')
})
test('catalog binding respects pad numbers, local coordinates and package orientation', () => {
  const profile = { id: 'RF_Module:ESP32-WROOM-test', model: 'body', pins: { 1: 'EN', 2: 'RX', 3: 'GND' },
    pads: { 1: [1, 2], 2: [5, 2] } }
  const p = { profile, cad: 'body', x: 2, y: 4, pins: [{ num: '1', x: 2, y: 2 }, { num: '2', x: 2, y: 6 }] }
  assert.ok(compatiblePins(p, profile))
  assert.equal(compatiblePins(p, { ...profile, id: 'MCU_Module:ESP32-DevKitC-V4' }), false)
  assert.equal(compatiblePins({ pins: [p.pins[0]] }, profile), false)
  const fit = fitFootprint(p)
  assert.equal(fit.angle, 90)
  near(fit.x, 2)
  near(fit.y, -3)
  p.pins[0].y += 3
  assert.equal(fitFootprint(p), undefined)
  const raw = circuit([['U', 'generic', Array(48).fill('')]]).parts[0]
  const pins = Object.fromEntries(raw.pins.map(({num}) => [num, 'pin' + num]))
  const part = circuit([['U', 'generic', Array(48).fill('')]],
    { [raw.instance]: { profile: { id: 'MCU_ST_STM32F1:STM32F103C8Tx', pins } } }).parts[0]
  assert.equal(padRole(part, '2'), 'PC13')
})
test('AVR package, UNO and Nano map physical D13 and TWI pins', () => {
  for (const [id, count, pb5, scl] of [['ATmega328P-A',32,17,28],['Arduino_UNO_R3',32,28,14],['Arduino_Nano_v3.x',30,16,24]]) {
    const rows = [['U', 'unknown', Array(count).fill('')]]
    const key = circuit(rows).parts[0].instance
    const p = circuit(rows, { [key]: { profile: { id: 'MCU_Module:' + id, pins: {} } } }).parts[0]
    assert.equal(p.type, 'AVR')
    assert.equal(padRole(p, String(pb5)), 'PB5')
    assert.equal(padRole(p, String(scl)), 'PC5')
  }
})
test('AVR TWI selects powered LM75B, GY-30, 24LC02B and GY-521 and honors write protection', () => {
  const chip = Array.from({length:28}, (_,i) => 'u'+i)
  for (const n of [1,7,20]) chip[n-1] = 'V'
  for (const n of [8,22]) chip[n-1] = 'G'
  chip[26] = 'D'
  chip[27] = 'C'
  const b = circuit([
    ['U', 'ATmega328P', chip], ['R1','4k7',['V','C']], ['R2','4k7',['V','D']],
    ['U1','LM75B',['D','C','','G','G','G','G','V']],
    ['U2','GY-30',['V','C','D','G','G']],
    ['U3','24LC02B',['G','G','G','G','D','C','V','V']],
    ['U4','GY-521',['V','G','C','D','','','','']],
  ])
  assert.deepEqual(b.notes, [])
  const sim = new Engine(b, { ...dc, volts:3.3 })
  const runtime = new Runtime(b.parts[0])
  runtime.attach(sim)
  runtime.motion = { temperature: -10.125, lux: 500 }
  sim.run(0.3)
  const start = (addr, write) => {
    assert.ok(runtime.connect(addr, write), String(addr))
    return runtime.selected.model
  }
  const value = (d) => d.read() * 256 + d.read()
  assert.equal(value(start(0x48, false)), 0xf5e0)
  start(0x23, true).write(16)
  assert.equal(value(start(0x23, false)), 600)
  start(0x68, true).write(117)
  assert.equal(start(0x68, false).read(), 104)
  let mem = start(0x50, true)
  mem.write(7)
  mem.write(42)
  assert.equal(mem.bytes[7], 255)
  assert.equal(runtime.connect(0x51, false), false)
  mem = device('EEPROM02')
  mem.begin(true)
  for (const v of [7, 42, 43]) mem.write(v)
  assert.equal(mem.bytes[0], 43)
  mem.begin(true)
  mem.write(7)
  mem.begin(false)
  assert.equal(mem.read(), 42)
  assert.equal(mem.read(), 255)
})
test('ESP flash sizes, boot offsets and chip IDs must agree', () => {
  const bin = Buffer.alloc(2 * 1024 * 1024, 255)
  bin[0] = 233
  bin.writeUInt16LE(5, 12)
  assert.equal(espTarget({model:'ESP32-S3-WROOM-1'}), 'esp32s3')
  assert.equal(espTarget({model:'ESP32-C6'}), '')
  validateFlash('esp32c3', bin)
  assert.throws(() => validateFlash('esp32s3', bin))
  assert.throws(() => validateFlash('esp32', bin))
  assert.throws(() => validateFlash('esp32c3', bin.subarray(0, 1024)))
  assert.throws(() => validateFlash('esp32c6', bin))
  bin[4096] = 233
  bin.writeUInt16LE(0, 4108)
  validateFlash('esp32', bin)
})
test('DevKit connector labels require explicit mapping on sequentially numbered boards', () => {
  const c = new Catalog()
  const profile = c.profile('MCU_Module:ESP32-S3-DevKitC-1')
  const rows = [['U1','ESP32-S3-DevKitC-1', Array(44).fill('')]]
  const p = circuit(rows).parts[0]
  assert.ok(circuit(rows, { [p.instance]: { profile } }).parts[0].problem)
  const order = [...p.order.slice(0,22), ...p.order.slice(22).reverse()]
  const mapped = circuit(rows, { [p.instance]: { profile, order } }).parts[0]
  assert.equal(mapped.problem, undefined)
  assert.equal(padRole(mapped, '43'), 'IO43/TX')
  assert.equal(padRole(mapped, '42'), 'IO44/RX')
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
