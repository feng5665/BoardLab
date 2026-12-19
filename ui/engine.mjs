// SPDX-License-Identifier: MIT
// Backward Euler companion models + piecewise linear nodal analysis.
// Matrix factorization is reused while switch/diode/comparator states are stable.
import { logicPins } from './library.mjs'
export const patterns = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111]

// Resolve the same pin names shown in the mapping editor once, before stepping.
function logicPackage(type, x, ref, prior) {
  const names = logicPins[type].split(' ')
  const pin = Object.fromEntries(names.map((name, i) => [name, x[i + 1]]))
  const outputs = []
  for (let name of names) {
    if (!name.includes('Y')) continue
    const n = name[0]
    const state = prior?.outputs[outputs.length].state ?? -1
    if (name.startsWith('/Y')) {
      outputs.push({ y: pin[name], channel: Number(name.at(-1)), state })
      continue
    }
    outputs.push({
      y: pin[name], a: pin[n + 'A'], b: pin[n + 'B'] ?? pin.GND, oe: pin['/' + n + 'OE'], state,
    })
  }
  return { type, ref, pin, outputs }
}

// -1 disconnects the driver. Inputs sample the preceding solution, one step per stage.
function updateLogic(chip, U) {
  const { pin, type, outputs } = chip
  const g = U[pin.GND], v = U[pin.VCC] - g, mid = g + v / 2
  let changed = false, selected = -1
  if (type === '74HC138' && U[pin.G1] > mid && U[pin['/G2A']] <= mid && U[pin['/G2B']] <= mid)
    selected = (U[pin.A] > mid) | ((U[pin.B] > mid) << 1) | ((U[pin.C] > mid) << 2)
  for (const o of outputs) {
    let next = -1
    if (v >= 2 && type === '74HC138') next = +(o.channel !== selected)
    else if (v >= 2) {
      const a = U[o.a] > mid, b = U[o.b] > mid
      switch (type) {
        case '74HC00': next = +!(a && b); break
        case '74HC02': next = +!(a || b); break
        case '74HC04': next = +!a; break
        case '74HC08': next = +(a && b); break
        case '74HC14':
          next = +(U[o.a] - g < v * (o.state === 1 ? 0.65 : 0.35))
          break
        case '74HC32': next = +(a || b); break
        case '74HC86': next = a ^ b; break
        case '74HC125': next = U[o.oe] > mid ? -1 : +a; break
      }
    }
    if (next !== o.state) {
      o.state = next
      changed = true
    }
  }
  return changed
}

export class Engine {
  constructor(
    b,
    {
      pos,
      neg,
      volts = 0,
      dt = 2e-6,
      threshold = 0.7,
      drop = 1.3,
      coil = 16,
      rout = 25,
      physical = false,
    } = {},
    edits = [],
    old = null,
  ) {
    Object.assign(this, { b, pos, neg, volts, dt, threshold, drop, coil, rout, physical, edits })
    this.time = old?.time || 0
    this.keys = new Set(old?.keys)
    this.power = old?.power || false
    this.ramp = old?.ramp || 0
    this.errors = 0
    this.current = 0
    this.index = new Map()
    this.pad = {}
    this.pin = {}
    this.caps = []
    this.diodes = []
    this.res = []
    this.switches = []
    this.ic = []
    this.logicChips = []
    this.trans = []
    this.coils = []
    this.pots = new Map()
    this.buzz = []
    this.light = []
    this.bridges = []
    const node = (s) => {
      if (!this.index.has(s)) this.index.set(s, this.index.size)
      return this.index.get(s)
    }
    const addr = (q) => (physical && q.island != null ? '#' + q.island : q.net || '@' + q.key)
    const supply = (n) => {
      let q = b.pads.find((q) => q.key === n || q.net === n)
      return q ? addr(q) : n
    }
    this.g = node(supply(neg))
    this.v = node(supply(pos))
    for (let q of b.pads)
      if (q.ref) {
        let a = (this.pad[q.key] = node(addr(q)))
        this.pin[q.key] = edits.some((e) => e.op === 'open' && e.a === q.key) ? node('!' + q.key) : a
      }
    for (let e of edits) if (e.op === 'short') this.bridges.push([this.pad[e.a], this.pad[e.b], 0.04])
    const resistor = (a, b, r) => {
      const branch = [a, b, r]
      this.res.push(branch)
      return branch
    }
    for (let p of b.parts) {
      if (p.problem) continue
      let ref = p.ref,
        x = [null, ...p.order.map((n) => this.pin[ref + '.' + n])]
      let [, a, c] = x,
        val = edits.filter((e) => e.op === 'value' && e.a === ref).at(-1)?.value ?? p.amount
      if (edits.filter((e) => e.op === 'flip' && e.a === ref).length % 2) [a, c] = [c, a]
      let prior = old?.ic.find((i) => i.ref === ref)
      let diode = (a, b, v, r, seg = -1) => {
        let d = { a, b, v, r, ref, seg, on: false, i: 0 }
        this.diodes.push(d)
        if (seg >= 0) this.light.push(d)
      }
      switch (p.type) {
        case 'AVR':
          if (p.avrVariant === 'TQFP32') {
            this.bridges.push([x[3], x[5], 0.04])
            resistor(x[4], x[6], 0.04)
          } else if (p.avrVariant === 'NANO') {
            resistor(x[3], x[27], 10000)
            resistor(x[3], x[28], 0.04)
            this.bridges.push([x[4], x[29], 0.04])
          } else if (p.avrVariant === 'UNO') {
            resistor(x[3], x[5], 10000)
            for (const [i,j] of [[2,5],[6,7],[6,29],[7,29],[13,31],[14,32]])
              this.bridges.push([x[i], x[j], 0.04])
          }
          break
        case 'R':
          resistor(a, c, val === 0 ? 0.04 : val)
          break
        case 'POT':
          this.pots.set(ref, { left: resistor(a, c, val), right: resistor(c, x[3], val), val })
          this.setWiper(ref, old?.pots.get(ref)?.percent ?? p.wiper ?? 50)
          break
        case 'C':
          this.caps.push({ ref, a, b: c, g: val / dt, u: old?.caps.find((i) => i.ref === ref)?.u || 0 })
          break
        case 'SW':
          if (x.length === 5) {
            resistor(a, c, 0.04)
            resistor(x[3], x[4], 0.04)
            c = x[4]
          }
          this.switches.push({ ref, a, b: c })
          break
        case 'D':
          diode(a, c, 0.535, 14)
          break
        case 'SCHOTTKY':
          diode(a, c, 0.24, 6)
          break
        case 'ZENER':
          diode(a, c, 0.6, 10)
          diode(c, a, val, 5)
          break
        case 'NPN':
        case 'PNP': {
          const sign = p.type === 'PNP' ? -1 : 1
          diode(sign > 0 ? c : a, sign > 0 ? a : c, 0.645, 55)
          this.trans.push({ control: c, source: a, drain: x[3], sign, mos: false, on: false })
          break
        }
        case 'NMOS':
        case 'PMOS': {
          const sign = p.type === 'PMOS' ? -1 : 1
          diode(sign > 0 ? c : x[3], sign > 0 ? x[3] : c, 0.62, 2)
          this.trans.push({ control: a, source: c, drain: x[3], sign, mos: true, on: false })
          break
        }
        case 'LED':
          diode(a, c, 1.82, 14, 0)
          break
        case 'SEG':
          resistor(x[3], x[8], 0.05)
          ;[7, 6, 4, 2, 1, 9, 10, 5].forEach((n, i) => diode(x[n], x[3], 1.82, 14, i))
          break
        case 'L':
        case 'BZ': {
          const buzzer = p.type === 'BZ'
          const z = (buzzer ? 0.002 : val) / dt
          const winding = {
            ref, a, b: c, z, r: z + (buzzer ? coil : 0.1),
            i: old?.coils.find((i) => i.ref === ref)?.i || 0,
          }
          this.coils.push(winding)
          if (buzzer) this.buzz.push(winding)
          break
        }
        case 'TIMER':
          resistor(x[8], x[1], 1700)
        case 'BCD':
          this.ic.push({ x, ref, type: p.type, code: prior?.code || 0, out: prior?.out || 0 })
          break
        default:
          if (Object.hasOwn(logicPins, p.type)) {
            const previous = old?.logicChips.find((q) => q.ref === ref && q.type === p.type)
            const chip = logicPackage(p.type, x, ref, previous)
            // A disconnected supply pin must float toward the other rail, not node zero.
            resistor(chip.pin.VCC, chip.pin.GND, 1e7)
            this.logicChips.push(chip)
          }
      }
    }
    this.n = this.index.size
    this.A = new Float64Array(this.n ** 2)
    this.U = new Float64Array(this.n)
    this.Y = new Float64Array(this.n)
    if (old) for (let [k, i] of this.index) this.U[i] = old.U[old.index.get(k)] || 0
    this.dirty = true
  }
  setWiper(ref, percent) {
    const pot = this.pots.get(ref)
    if (!pot || !Number.isFinite(percent)) return
    pot.percent = Math.min(100, Math.max(0, percent))
    const fraction = pot.percent / 100
    pot.left[2] = Math.max(0.04, pot.val * fraction)
    pot.right[2] = Math.max(0.04, pot.val * (1 - fraction))
    this.dirty = true
  }
  read(key, pad = false) {
    return this.U[(pad ? this.pad : this.pin)[key] ?? this.index.get(key)] ?? NaN
  }
  lamps(ref) {
    return this.light.filter((d) => d.ref === ref).map((d) => d.i)
  }
  display(ref) {
    let mask = this.lamps(ref)
      .slice(0, 7)
      .reduce((s, i, j) => s | (i > 0.00025 ? 1 << j : 0), 0)
    return !mask ? '-' : patterns.includes(mask) ? String(patterns.indexOf(mask)) : '?' + mask
  }
  logic() {
    let U = this.U
    for (const chip of this.logicChips) if (updateLogic(chip, U)) this.dirty = true
    for (let q of this.trans) {
      let on = q.sign * (U[q.control] - U[q.source]) > (q.mos ? 2 : 0.62)
      if (q.on !== on) {
        q.on = on
        this.dirty = true
      }
    }
    for (let i of this.ic) {
      let { x, type } = i,
        out = i.out
      if (type === 'BCD') {
        let g = U[x[8]],
          v = U[x[16]] - g,
          t = g + this.threshold * v
        if (v < 2) i.code = 0
        else if (U[x[5]] < t + 0.05)
          i.code = [7, 1, 2, 6].reduce((s, n, j) => s | ((U[x[n]] > t + 0.01 ? 1 : 0) << j), 0)
        out = v < 2 ? 0 : U[x[3]] < t ? 127 : U[x[4]] <= t ? 0 : patterns[i.code] || 0
      } else {
        let g = U[x[1]],
          v = U[x[8]] - g
        if (v < 2.9 || U[x[4]] - g < 0.7 || U[x[6]] - g > (2 * v) / 3) out = 0
        else if (v > 3 && U[x[2]] - g < v / 3) out = 1
      }
      if (out !== i.out) {
        this.dirty = true
        i.out = out
      }
    }
  }
  stamp(a, b, g) {
    let { A, n } = this
    if (a === undefined || b === undefined) throw Error('未映射的模型引脚')
    A[a * n + a] += g
    A[b * n + b] += g
    A[a * n + b] -= g
    A[b * n + a] -= g
  }
  factor() {
    let { n, A } = this
    A.fill(0)
    for (let a = 0; a < n; a++) A[a * n + a] = a === 0 ? 1e9 : 1e-10
    this.dc = new Float64Array(n)
    const branch = (a, b, r, drop = 0) => {
      this.stamp(a, b, 1 / r)
      this.dc[a] += drop / r
      this.dc[b] -= drop / r
    }
    if (this.drives) for (let { a, b, r } of this.drives.values()) branch(a, b, r)
    for (let [a, b, r] of this.res) branch(a, b, r)
    for (let [a, b, r] of this.bridges) branch(a, b, r)
    for (let s of this.switches) if (this.keys.has(s.ref)) branch(s.a, s.b, 0.15)
    for (let c of this.caps) this.stamp(c.a, c.b, c.g)
    for (let d of this.diodes) if (d.on) branch(d.a, d.b, d.r, d.v)
    for (let q of this.trans)
      if (q.on) branch(q.drain, q.source, q.mos ? 0.15 : 15, q.mos ? 0 : q.sign * 0.08)
    for (let b of this.coils) branch(b.a, b.b, b.r)
    for (const { pin, outputs } of this.logicChips)
      for (const o of outputs)
        if (o.state >= 0) branch(o.y, o.state ? pin.VCC : pin.GND, this.rout)
    for (let { x, out, type } of this.ic) {
      if (type === 'BCD') {
        let j = 0
        for (let k of [13, 12, 11, 10, 9, 15, 14]) {
          let hi = out & (1 << j++)
          branch(x[k], hi ? x[16] : x[8], this.rout, hi ? -1.02 : 0)
        }
      } else {
        branch(x[3], out ? x[8] : x[1], 12, out ? -this.drop : 0)
        if (!out) branch(x[7], x[1], 15)
      }
    }
    this.stamp(this.v, 0, this.power ? 2 : 0.1)
    // Symmetric LDLᵀ on a grounded positive conductance matrix.
    for (let k = 0; k < n; k++) {
      let z = k * n,
        diag = A[z + k]
      if (!(diag > 0)) throw Error('奇异矩阵，检查引脚和电源')
      for (let i = k + 1; i < n; i++) {
        let row = i * n,
          a = A[row + k]
        if (a === 0) continue
        let m = a / diag
        A[row + k] = m
        for (let j = k + 1; j <= i; j++) A[row + j] -= m * A[j * n + k] * A[z + k]
      }
    }
    this.dirty = false
  }
  solve() {
    if (this.dirty) this.factor()
    let { A, U, Y, n } = this
    Y.set(this.dc)
    Y[this.v] += this.ramp * 2
    for (let c of this.caps) {
      let y = c.g * c.u
      Y[c.a] += y
      Y[c.b] -= y
    }
    for (let b of this.coils) {
      let y = (b.z / b.r) * b.i
      Y[b.a] -= y
      Y[b.b] += y
    }
    for (let i = 0; i < n; i++) {
      let a = Y[i],
        k = i * n
      for (let j = 0; j < i; j++) a -= A[k + j] * Y[j]
      Y[i] = a
    }
    for (let i = n - 1; i >= 0; i--) {
      let a = Y[i] / A[i * n + i]
      for (let j = i + 1; j < n; j++) a -= A[j * n + i] * U[j]
      U[i] = a
    }
  }
  step(single = false) {
    const { U, dt } = this
    this.ramp = this.power ? Math.min(this.volts, this.ramp + (dt * this.volts) / 1e-4) : 0
    this.sampled =
      !this.mcu ||
      this.ramp !== this.oldRamp ||
      this.dirty ||
      this.caps.length ||
      this.coils.length ||
      this.logicChips.length ||
      this.ic.length ||
      this.trans.length
    this.oldRamp = this.ramp
    if (!this.sampled) {
      this.time += dt
      this.mcu.step(single)
      return
    }
    this.logic()
    let iter = 0
    do {
      this.solve()
      for (let d of this.diodes) {
        let diff = U[d.a] - U[d.b] - d.v
        d.i = Math.max(0, diff / d.r)
        if (d.on ? diff < -1e-8 : diff > 1e-8) {
          this.dirty = true
          d.on = !d.on
        }
      }
      if (++iter > 20) {
        this.errors++
        break
      }
    } while (this.dirty)
    if (!Number.isFinite(U[this.v])) throw Error('数值发散')
    for (let c of this.caps) c.u = U[c.a] - U[c.b]
    for (let b of this.coils) b.i = (U[b.a] - U[b.b] + b.z * b.i) / b.r
    this.current = this.power ? 2 * (this.ramp - U[this.v]) : 0
    this.time += dt
    this.mcu?.step(single)
  }
  controls(power, keys) {
    let key = [...keys].sort().join('|')
    if (power !== this.power || key !== this.lastKey) this.dirty = true
    this.power = power
    this.keys = new Set(keys)
    this.lastKey = key
  }
  run(ms, keys = [], power = true, onSample) {
    this.controls(power, keys)
    for (let j = 0, N = Math.round((ms * 0.001) / this.dt); j < N; j++) {
      this.step()
      if (onSample) onSample(this, j)
    }
    return this
  }
}
