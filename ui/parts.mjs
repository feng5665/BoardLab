// SPDX-License-Identifier: MIT
import { finishes, turn, lead, contact } from './finish.mjs'
import { mount, legacyStack } from './modules.mjs'
import { logicPins } from './library.mjs'
import * as T from 'three'
import { RoundedBoxGeometry } from './RoundedBoxGeometry.js'
export const rad = (a) => (a * Math.PI) / 180
const silver = 0xb8c4cc,
  ink = 0x22282f,
  black = 0x10171e,
  ivory = 0xf7f8eb
export class Factory {
  constructor() {
    this.mat = new Map()
    this.geo = new Map()
    this.m = finishes(this)
  }
  material(c) {
    if (c === silver) return this.m.steel
    if (c?.isMaterial) return c
    if (!this.mat.has(c))
      this.mat.set(
        c,
        new T.MeshStandardMaterial({
          color: c,
          roughness: c === silver ? 0.29 : 0.52,
          metalness: c === silver ? 0.32 : 0.045,
        }),
      )
    return this.mat.get(c)
  }
  obj(g, geom, c, x, y, z) {
    let mesh = new T.Mesh(geom, this.material(c))
    mesh.position.set(x, y, z)
    g.add(mesh)
    return mesh
  }
  cached(k, fn) {
    if (!this.geo.has(k)) this.geo.set(k, fn())
    return this.geo.get(k)
  }
  box(g, x, y, z, w, h, d, c, r = 0) {
    let geo = this.cached('B' + [w, h, d, r], () =>
      r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(w, h, d),
    )
    return this.obj(g, geo, c, x, y, z)
  }
  cyl(g, x, y, z, r, h, c, top = r) {
    let geo = this.cached('C' + [r, h, top], () =>
      new T.CylinderGeometry(top, r, h, r > 2 ? 48 : 20).rotateX(Math.PI / 2),
    )
    return this.obj(g, geo, c, x, y, z)
  }
  label(g, text, x, y, z, w, h, color = '#e6ebf0', size = 90) {
    let canvas = document.createElement('canvas')
    canvas.width = 256
    canvas.height = 64
    let c = canvas.getContext('2d')
    c.scale(0.5, 0.5)
    c.fillStyle = color
    c.textAlign = 'center'
    c.textBaseline = 'middle'
    c.font = 'bold ' + size + 'px Consolas,Arial'
    c.fillText(text, 256, 68, 505)
    let m = new T.CanvasTexture(canvas)
    m.colorSpace = T.SRGBColorSpace
    m.anisotropy = 4
    let mat = new T.MeshBasicMaterial({ map: m, transparent: true, depthWrite: false })
    return this.obj(g, new T.PlaneGeometry(w, h), mat, x, y, z)
  }
  body(parent, p) {
    let g = new T.Group()
    parent.add(g)
    g.position.set(p.x, p.y, p.bottom ? -parent.userData.t : 0)
    g.rotation.z = rad(p.angle)
    if (p.bottom) g.rotateY(Math.PI)
    g.userData.ref = p.ref
    let box = (...a) => this.box(g, ...a),
      cyl = (...a) => this.cyl(g, ...a),
      label = (...a) => this.label(g, ...a)
    let [a, b] = p.pins,
      span = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 3
    let dynamic = { g, lights: [] }
    function lamp() {
      let m = new T.MeshStandardMaterial({
        color: 0x493234,
        emissive: 0xff2011,
        emissiveIntensity: 0,
        roughness: 0.35,
      })
      dynamic.lights.push(m)
      return m
    }
    let height = 1,
      w = 4,
      h = 3
    let m = this.m
    // Pin coordinates already include the footprint's rotation and bottom-side mirror.
    const along = (start, end) => {
      if (!start || !end) return
      const theta = Math.atan2(end.y - start.y, end.x - start.x)
      const mirror = p.bottom ? Math.PI : 0
      g.rotation.set(0, mirror, theta + mirror, 'ZYX')
    }
    if (Object.hasOwn(logicPins, p.shape)) {
      const count = logicPins[p.shape].split(' ').length, n = count / 2
      const dip = !!a?.hole
      const pitch = a && b && span > 0 ? span : dip ? 2.54 : 1.27
      const last = p.pins[count - 1]
      const rows = last ? Math.hypot(last.x - a.x, last.y - a.y) : dip ? 7.62 : 5.4
      along(a, b)
      w = pitch * n
      h = Math.max(1, rows - (dip ? 1.25 : 1.45))
      height = dip ? 4.2 : 1.65
      box(0, 0, height / 2 + 0.15, w, h, height - 0.3, ink, dip ? 0.36 : 0.16)
      for (const sign of [-1, 1])
        for (let j = 0; j < n; j++) {
          const x = (j - (n - 1) / 2) * pitch
          const width = Math.min(0.55, pitch * 0.46)
          box(x, sign * rows / 2, height / 4, width, 0.28, height / 2, silver)
          box(x, sign * (rows + h) / 4, height / 2, width, (rows - h) / 2 + 0.3, 0.2, silver)
          if (!dip) box(x, sign * rows / 2, 0.17, width, 0.88, 0.22, silver)
        }
      cyl((pitch - w) / 2, -h * 0.32, height + 0.01, Math.min(0.4, pitch / 4), 0.03, 0xb1bdc6)
      label(p.shape, 0, 0, height + 0.03, w * 0.8, h * 0.54)
      return Object.assign(dynamic, { w, h: rows, height })
    }
    if (p.shape === 'PORT' && /SOCKET|FEMALE/i.test(p.fp)) return mount(this, dynamic, p)
    if (['STM_A', 'STM_B', 'TFT'].includes(p.shape)) return mount(this, dynamic, p)
    if (p.shape === 'C' && /RADIAL/i.test(p.fp) && span < 3.5) {
      for (let k of [-1, 1]) cyl((k * span) / 2, 0, 0.55, 0.223, 1.1, m.tin)
      box(0, 0, 2.59, 4.42, 2.43, 3.95, 0xc28c4c, 0.79)
      label(p.value, 0, 0, 4.58, 2.91, 1.21, '#462e19')
      return Object.assign(dynamic, { w: 4.5, h: 2.6, height: 4.6 })
    }
    switch (p.shape) {
      case 'F103':
      case 'CATALOG': {
        const theta = rad(p.angle), c = Math.cos(theta), s = Math.sin(theta)
        const points = p.pins.map((q) => {
          const dx = q.x - p.x, dy = q.y - p.y
          return [(dx * c + dy * s) * (p.bottom ? -1 : 1), dy * c - dx * s]
        })
        const extent = (k) => Math.max(0, ...points.map((q) => q[k])) - Math.min(0, ...points.map((q) => q[k]))
        const module = /MCU_Module|RF_Module|WROOM|DEVKIT|MODULE|ARDUINO|GY-521|HC-SR/i.test(
          [p.profile?.id, p.model, p.fp, p.value].join(' '),
        )
        const width = extent(0), depth = extent(1)
        w = Math.max(2.6, width + (module ? 2.2 : -1))
        h = Math.max(2.2, depth + (module ? 2.2 : -1))
        height = module ? 3.5 : 1.35
        if (module && depth < 1) h = Math.max(8, w * 0.6)
        if (module && width < 1) w = Math.max(8, h * 0.6)
        box(0, 0, 0.8, w, h, 1.1, module ? 0x178780 : ink, 0.17)
        for (const [x, y] of points) {
          if (module) cyl(x, y, 1.38, 0.42, 0.12, m.gold)
          else {
            const side = Math.abs(x) / w > Math.abs(y) / h
            box(x, y, 0.24, side ? 1.18 : 0.27, side ? 0.27 : 1.18, 0.28, silver)
          }
        }
        if (module) {
          box(0, 0, 2.42, w * 0.72, h * 0.62, 2.1, silver, 0.24)
          for (let j = -2; j <= 2; j++)
            box(j * w / 8, h * 0.41, 1.39, w * 0.055, h * 0.08, 0.04, m.gold)
        } else if (points.length) {
          cyl(Math.sign(points[0][0]) * w * 0.36, Math.sign(points[0][1]) * h * 0.36, 1.36,
            Math.min(0.3, w / 15), 0.02, silver)
        }
        label(p.model || p.value || p.ref, 0, 0, height + 0.04, w * 0.69, Math.min(h / 3, w / 4),
          module ? '#27405a' : '#f6f8fb')
        break
      }
      case 'POT': {
        along(a, p.pins[2])
        w = 9.5
        h = 4.85
        height = 6.6
        for (const x of [-span, 0, span]) box(x, 0, 0.6, 0.46, 0.38, 1.2, silver)
        box(0, 0, 3.1, w, h, 5.5, 0x1b7ab8, 0.32)
        cyl(-2.55, 0, 5.94, 1.55, 0.24, 0x145285)
        cyl(-2.55, 0, 6.28, 1.23, 0.62, m.gold)
        box(-2.55, 0, 6.6, 2.3, 0.26, 0.03, 0x86561a).rotation.z = 0.6
        label(p.value, 1.65, 0, 5.87, 4.5, 1.7)
        break
      }
      case 'L': {
        along(a, b)
        w = Math.max(1, span + 0.5)
        h = Math.max(0.8, Math.min(w, (a?.h || 1) * 1.45))
        height = Math.min(h, 3.4)
        box(0, 0, height / 2 + 0.09, w * 0.91, h, height, 0x535f68, 0.12)
        for (let k of [-1, 1])
          box(k * span / 2, 0, height / 3, 0.45, h * 0.92, height * 0.65, silver)
        if (a?.hole) {
          for (let j = -4; j <= 4; j++)
            box(j * w * 0.078, 0, height / 2 + 0.1, w * 0.055, h + 0.15, height + 0.13, 0xb46631, 0.09)
        } else label(p.value, 0, 0, height + 0.11, w * 0.78, h * 0.52)
        break
      }
      case 'R':
      case 'SCHOTTKY':
      case 'ZENER':
      case 'D': {
        let d = p.shape !== 'R',
          smd = !a?.hole || !b
        if (d && a?.num === p.order[1]) along(b, a)
        else along(a, b)
        if (smd) {
          w = span + 1
          h = a?.h || 1
          box(0, 0, 0.45, w, h, 0.7, ink, 0.1)
          for (let k of [-1, 1]) box((k * span) / 2, 0, 0.44, 0.4, h + 0.05, 0.8, silver)
          if (d) box(span * 0.26, 0, 0.81, span * 0.13, h * 0.91, 0.04, ivory)
          if (!d && p.amount === 0) label('0', 0, 0, 0.81, span * 0.45, h * 0.78)
          break
        }
        let l = Math.min(span * 0.674, d ? 4.1 : 6.21),
          r = d ? 1 : Math.min(1.16, l * 0.237),
          z = r + 0.31
        w = span
        h = 2 * r
        height = z + r
        const band = (x, rad, len, col) => {
          let o = cyl(x, 0, z, rad, len, col)
          o.rotation.y = Math.PI / 2
          return o
        }
        for (let k of [-1, 1]) {
          let x = (k * span) / 2
          lead(
            this,
            g,
            [
              [x, 0, 0],
              [x, 0, z - 0.49],
              [x - 0.121 * k, 0, z - 0.157],
              [x - 0.408 * k, 0, z],
              [k * l * 0.39, 0, z],
            ],
            0.211,
          )
          band(k * l * 0.479, 0.69 * r, 0.14, m.nickel)
        }
        turn(
          this,
          g,
          0,
          0,
          z,
          [
            [0.42, -0.48],
            [0.83, -0.478],
            [0.976, -0.437],
            [1, -0.38],
            [1, -0.31],
            [0.922, -0.22],
            [0.922, 0.22],
            [1, 0.31],
            [1, 0.38],
            [0.976, 0.437],
            [0.83, 0.478],
            [0.42, 0.48],
          ].map(([a, b]) => [a * r, b * l]),
          d ? 0xb25023 : 0xbca579,
        ).rotation.y = Math.PI / 2
        if (d) band(l * 0.33, r + 0.016, l * 0.126, m.case)
        else if (p.amount === 0) band(0, r * 0.95, l * 0.12, black)
        else if (p.amount > 0 && Number.isFinite(p.amount)) {
          let palette = [
            0x181717, 0x713421, 0xa51e16, 0xdb5917, 0xe5b81c, 0x176344, 0x2656a6, 0x774088, 0x898587,
            0xeceada,
          ]
          let exponent = Math.floor(Math.log10(p.amount)) - 1,
            digits = Math.round(p.amount / 10 ** exponent)
          let colors = [
            palette[Math.floor(digits / 10)],
            palette[digits % 10],
            palette[exponent] || (exponent === -1 ? m.gold : m.steel),
            m.gold,
          ]
          ;[-0.346, -0.147, 0.042, 0.346].forEach((x, i) =>
            band(x * l, (Math.abs(x) > 0.28 ? 1.012 : 0.939) * r, l * 0.089, colors[i]),
          )
        }
        break
      }
      case 'C':
        if (p.amount >= 1e-6 && a?.hole) {
          w = h = 6.3
          height = 11.5
          cyl(0, 0, 0.52, 3, 1, black)
          cyl(0, 0, 6, 3.15, 10.8, 0x173b56)
          for (let i of [1.45, 1.85, 11.28]) cyl(0, 0, i, 3.2, 0.26, 0x0f293b)
          cyl(0, 0, 11.4, 2.8, 0.18, silver)
          for (let angle of [0, 120, 240]) {
            let o = box(0, 0, 11.5, 2.3, 0.1, 0.025, 0x718497)
            o.position.set(1.12 * Math.cos(rad(angle)), 1.12 * Math.sin(rad(angle)), 11.5)
            o.rotation.z = rad(angle)
          }
          let stripe = new T.CylinderGeometry(3.17, 3.17, 9.2, 12, 1, false, 1.21, 0.72)
          stripe.rotateX(Math.PI / 2)
          this.obj(g, stripe, 0xd2dcdf, 0, 0, 6.5)
          label('−', 2.1, 0, 11.54, 3.8, 1.6, '#263847')
        } else if (!a?.hole) {
          w = span + 1
          h = a?.h || 1
          box(0, 0, 0.5, w, h, 0.95, 0xc49f75, 0.1)
          for (let k of [-1, 1]) box((k * span) / 2, 0, 0.5, 0.35, h, 1, silver)
        } else {
          w = 5.5
          h = 3.35
          height = 5.5
          box(0, 0, 3, w, h, 5, 0xe99424, 1.15)
          label(
            p.amount === 1e-8 ? '103' : p.amount === 1e-7 ? '104' : p.value,
            0,
            0,
            5.53,
            5,
            1.5,
            '#643911',
          )
        }
        break
      case 'BCD':
      case 'TIMER': {
        let n = p.shape === 'BCD' ? 8 : 4
        w = n * 2.54
        h = 8.9
        height = 7.8
        box(0, 0, 2.1, w, 8.8, 3.8, black, 0.42)
        for (let k of [-1, 1]) {
          box(0, k * 3.73, 4.06, w, 1.75, 0.42, 0x3a3c40, 0.16)
          for (let j = 0; j < n; j++) {
            let x = (j - (n - 1) / 2) * 2.54
            box(x, k * 3.81, 4.22, 1.46, 1.38, 0.23, black, 0.08)
            box(x, k * 3.81, 5, 0.64, 0.32, 1.65, silver)
            box(x, k * 3.46, 5.87, 0.64, 1.04, 0.36, silver, 0.09)
          }
        }
        box(0, 0, 6.11, w - 0.53, 6.53, 3.27, ink, 0.45)
        cyl(-w / 2 + 0.72, 0, 7.75, 0.81, 0.035, black)
        cyl(-w / 2 + 1.45, -2, 7.76, 0.35, 0.04, 0x9a9c99)
        label(p.model || p.type, 0, 0.25, 7.78, w * 0.82, 2.5)
        label('●    ' + p.ref, 0, -1.48, 7.78, 6, 1.2, '#a3b0b1')
        break
      }
      case 'PNP':
      case 'NMOS':
      case 'PMOS':
      case 'NPN': {
        if (a && b && !a.hole && p.pins.length === 3) {
          along(a, b)
          w = 2.95
          h = 2.6
          height = 1.2
          box(0, 0.36, 0.73, w, 1.38, 0.97, ink, 0.12)
          for (const k of [-1, 0, 1]) {
            const side = k ? -1 : 1
            box(k * span / 2, 0.36 + side * 1.02, 0.21, 0.4, 0.86, 0.24, silver)
            box(k * span / 2, 0.36 + side * 0.73, 0.44, 0.4, 0.3, 0.5, silver)
          }
          label(p.shape, 0, 0.36, 1.23, 2.25, 0.9)
          break
        }
        w = 5.15
        h = 3.7
        height = 7.8
        for (let k of [-1, 0, 1]) {
          let o = box(k * 1.97, 0, 2, 0.45, 0.45, 4.3, silver)
          o.rotation.y = -0.32 * k
        }
        let s = new T.Shape()
        s.moveTo(-2.4, -1.35)
        s.lineTo(2.4, -1.35)
        s.bezierCurveTo(3, 3.55, -3, 3.55, -2.4, -1.35)
        this.obj(g, new T.ExtrudeGeometry(s, { depth: 4.8, bevelEnabled: false }), ink, 0, 0, 3)
        label(p.shape, 0, 0.05, 7.83, 4.8, 1.4)
        break
      }
      case 'SW': {
        w = h = 6
        height = 5.54
        box(0, 0, 1.442, 5.965, 5.965, 2.634, m.case, 0.225)
        box(0, 0, 2.65, 5.895, 5.89, 0.372, m.rim, 0.089)
        box(0, 0, 2.966, 6, 6, 0.298, m.steel, 0.113)
        for (let k of [-1, 1]) {
          box(0, k * 2.963, 2.35, 3.87, 0.19, 1.36, m.nickel, 0.072)
          box(0, k * 3.066, 2.19, 2.87, 0.036, 0.535, m.case)
          for (let t of [-1, 1]) {
            let x = k * 2.21,
              y = t * 2.21
            cyl(x, y, 3.124, 0.518, 0.049, m.nickel)
            cyl(x, y, 3.216, 0.424, 0.186, m.case, 0.373)
            cyl(x, y, 3.313, 0.216, 0.017, m.rim)
          }
          box((k * span) / 2, 0, 0.622, 0.287, 0.707, 1.331, m.tin, 0.049)
          box(
            k * (span / 4 + 1.37),
            0,
            1.193,
            Math.max(0.65, span / 2 - 2.67),
            0.697,
            0.274,
            m.steel,
            0.062,
          )
        }
        cyl(0, 0, 3.15, 2.112, 0.106, m.nickel)
        cyl(0, 0, 3.214, 1.944, 0.088, m.well)
        let cap = new T.Group()
        g.add(cap)
        this.cyl(cap, 0, 0, 3.678, 1.73, 1.051, m.rim)
        if (p.pins.length === 2) {
          this.box(cap, 0, 0, 4.815, 4.81, 4.81, 1.779, 0xc8c9c4, 0.486)
          this.label(cap, p.ref, 0, 0, 5.724, 5.9, 2.35, '#282e33', 96)
          height = 5.72
        } else this.cyl(cap, 0, 0, 4.658, 1.713, 1.166, m.case, 1.57)
        contact(this, g, 0.034, -0.098, 3.121, 4.93, 4.91, 0.135, 0.53)
        dynamic.cap = cap
        break
      }
      case 'SEG': {
        w = 12.65
        h = 19
        height = 8.55
        box(0, 0, 4.3, w, h, 8.4, ivory, 0.39)
        box(0, 0, 8.49, w - 0.35, h - 0.35, 0.15, 0x261e24, 0.12)
        for (let [x, y, rot] of [
          [0.46, 6.68, 0],
          [3.91, 3.39, 86],
          [3.43, -3.39, 86],
          [-0.46, -6.68, 0],
          [-3.91, -3.39, 86],
          [-3.43, 3.39, 86],
          [0, 0, 0],
        ]) {
          let s = new T.Shape()
          s.moveTo(-3.32, 0)
          s.lineTo(-2.52, 0.77)
          s.lineTo(2.52, 0.77)
          s.lineTo(3.32, 0)
          s.lineTo(2.52, -0.77)
          s.lineTo(-2.52, -0.77)
          let o = this.obj(
            g,
            new T.ExtrudeGeometry(s, { depth: 0.07, bevelEnabled: false }),
            lamp(),
            x,
            y,
            8.58,
          )
          o.rotation.z = rad(rot)
        }
        cyl(4.95, -6.75, 8.62, 0.78, 0.07, lamp())
        break
      }
      case 'BZ':
        w = h = 12
        height = 9.6
        cyl(0, 0, 4.86, 6, 9.4, ink)
        cyl(0, 0, 9.56, 5.75, 0.14, 0x343a41)
        cyl(0, 0, 9.65, 1.42, 0.11, black)
        cyl(0, 0, 9.72, 1, 0.05, 0x05080b)
        label('+', -3.35, 0, 9.74, 6, 2.2)
        break
      case 'AVR': {
        w = 35
        h = 7.2
        height = 4.9
        box(0, 0, 2.9, w, h, 3.9, ink, 0.48)
        for (let i = 0; i < 14; i++)
          for (let sign of [-1, 1]) box((i - 6.5) * 2.54, sign * 3.77, 1.2, 0.62, 0.56, 2.6, silver)
        label('ATmega328P', 0, 0, 4.91, 20, 3.4)
        cyl(-15.5, -2, 4.92, 0.63, 0.1, silver)
        break
      }
      case 'IMU':
      case 'LCD':
      case 'OLED': {
        let imu = p.shape === 'IMU',
          lcd = p.shape === 'LCD'
        w = imu ? 16 : lcd ? 51 : 27
        h = imu ? 12 : lcd ? 16 : 16
        height = 14.55
        g = legacyStack(this, dynamic, p.pins.length, h)
        box(0, 0, 3.1, w, h, 1.6, imu ? 0x1e87ad : 0x158479, 0.28)

        if (imu) {
          box(0, 0.5, 4.4, 4.2, 4.2, 1, ink, 0.2)
          label('MPU6050', 0, -3.5, 3.96, 12, 2.5)
          label('Y', -5, 1.7, 3.96, 1.8, 2.1)
        } else {
          box(0, -0.85, 4.5, w - 1.2, h - 4.26, 1.2, ink, 0.36)
          let canvas = document.createElement('canvas')
          canvas.width = 512
          canvas.height = lcd ? 128 : 256
          let map = new T.CanvasTexture(canvas)
          map.colorSpace = T.SRGBColorSpace
          dynamic.screen = { canvas, map }
          this.obj(
            g,
            new T.PlaneGeometry(w - 3, h - 5),
            new T.MeshBasicMaterial({ map }),
            0,
            -0.85,
            5.14,
          )
        }
        break
      }
      case 'PORT': {
        if (p.pins.length > 2) {
          w = p.pins.length * 2.54
          h = 2.54
          height = 7
          box(0, 0, 1.4, w, h, 2.6, ink, 0.2)
          p.pins.forEach((q, i) =>
            box((i - (p.pins.length - 1) / 2) * 2.54, 0, 3.5, 0.62, 0.62, 7, 0xd6a746),
          )
          break
        }
        if (span < 4) {
          w = 5.08
          h = 2.54
          height = 7
          box(0, 0, 1.53, w, h, 2.5, ink, 0.25)
          for (let x of [-span / 2, span / 2]) box(x, 0, 4, 0.65, 0.65, 6, 0xd6a746)
        } else {
          w = 10.16
          h = 8
          height = 12
          box(0, 0, 4.6, w, h, 8.96, 0x11916e, 0.4)
          for (let x of [-span / 2, span / 2]) {
            box(x, 0.68, 10.1, 5, 6.56, 3.76, 0x1caa81, 0.25)
            cyl(x, 0.5, 11.98, 1.91, 0.06, 0x105247)
            cyl(x, 0.5, 12.05, 1.55, 0.14, silver)
            box(x, 0.5, 12.15, 2.8, 0.4, 0.07, 0x4c585e).rotation.z = 0.5
            box(x, -4, 4.89, 3.58, 0.18, 4.33, 0x083a31, 0.08)
            box(x, -4.11, 4.9, 2.83, 0.15, 2.66, 0x323935)
          }
        }
        break
      }
      case 'LED': {
        let l = lamp()
        if (!a?.hole) {
          w = span + 1
          h = a?.h || 1
          box(0, 0, 0.62, w, h, 1.1, l, 0.19)
        } else {
          w = h = 5.6
          height = 9
          cyl(0, 0, 1.27, 2.8, 1, l)
          cyl(0, 0, 4.15, 2.46, 4.95, l)
          this.obj(g, new T.SphereGeometry(2.46, 32, 18), l, 0, 0, 6.52)
        }
        break
      }
      default:
        w = Math.max(3, span)
        box(0, 0, 1.2, w, 3, 2.3, 0xb4aaa0, 0.18)
        label(p.ref, 0, 0, 2.4, w, 1.4)
    }
    return Object.assign(dynamic, { w, h, height })
  }
}
