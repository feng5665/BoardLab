// SPDX-License-Identifier: MIT
import { bounds, copper } from './board.mjs'
// RS-274X subset. Recover geometry only. No attempt at recovering a netlist.
export function gerber(files, name) {
  let b = {
    name,
    title: 'Gerber',
    preview: true,
    parts: [],
    nets: [],
    lines: [],
    silk: [],
    pads: [],
    pages: [],
    panels: [],
    edge: [],
    thick: 1.6,
    notes: [
      '仅几何预览 · 缺少封装、位号、原理图和电源映射，不能运行。板厚假定 1.6 mm。',
      '支持标准圆/矩形闪光、线段及公制钻孔。宏、负片、区域和圆弧仅近似。',
    ],
  }
  let flash = new Map(),
    key = (x, y) => x.toFixed(2) + '/' + y.toFixed(2)
  for (let [n, s] of Object.entries(files)) {
    let layer = /\.gtl$|toplayer/i.test(n)
      ? 1
      : /\.gbl$|bottomlayer/i.test(n)
        ? 2
        : /\.gto$|topsilk/i.test(n)
          ? 3
          : /\.gbo$|bottomsilk/i.test(n)
            ? 4
            : /\.(gko|gm1)$|outline/i.test(n)
              ? 11
              : 0
    if (!layer) continue
    let scale = /%MOIN/i.test(s) ? 25.4 : 1,
      div = 10 ** Number(s.match(/FS\w*?X\d(\d)/)?.[1] || 5),
      aps = {},
      ap = {},
      x = 0,
      y = 0
    for (let l of s.split('*')) {
      l = l.replaceAll('%', '').trim()
      let m = l.match(/^ADD(\d+)([CRO]),([\d.]+)(?:X([\d.]+))?/)
      if (m) {
        aps[+m[1]] = { w: +m[3] * scale, h: +(m[4] || m[3]) * scale, rect: m[2] === 'R' }
        continue
      }
      if ((m = l.match(/^(?:G54)?D(\d+)$/))) {
        ap = aps[+m[1]] || {}
        continue
      }
      if (!/[XY]/.test(l) || !l.match(/D0[123]$/)) continue
      let u = x,
        v = y
      if ((m = l.match(/X(-?\d+)/))) x = (+m[1] * scale) / div
      if ((m = l.match(/Y(-?\d+)/))) y = (+m[1] * scale) / div
      if (layer === 11) {
        b.edge.push([x, y])
        if (/G0[23]/.test(l)) b.radius = Math.abs(u - x)
        continue
      }
      if (l.endsWith('03') && layer <= 2) {
        let k = key(x, y)
        if (!flash.has(k)) flash.set(k, { x, y, layer, w: 0.8, h: 0.8, ...ap, hole: 0, key: k })
        else flash.get(k).layer = 12
      }
      if (l.endsWith('01')) {
        if (layer <= 2) b.lines.push({ layer, x, y, u, v, w: ap.w || 0.18 })
        else
          b.silk.push({
            layer,
            pts: [
              [u, v],
              [x, y],
            ],
            w: ap.w || 0.12,
          })
      }
    }
  }
  for (let [n, s] of Object.entries(files))
    if (/\.drl$/i.test(n)) {
      let tools = {},
        d = 0
      for (let l of s.split(/\r?\n/)) {
        let m = l.match(/^T(\d+)(?:C([\d.]+))?/)
        if (m) {
          if (m[2]) tools[m[1]] = +m[2]
          d = tools[m[1]]
          continue
        }
        if ((m = l.match(/^X([-\d.]+)Y([-\d.]+)/))) {
          let x = +m[1],
            y = +m[2],
            k = key(x, y)
          let p = flash.get(k) || [...flash.values()].find((p) => Math.hypot(x - p.x, y - p.y) < 0.015)
          if (!p) flash.set(k, (p = { key: k, x, y, layer: 12, w: d, h: d }))
          p.hole = d
          p.plated = !/NON_PLATED/.test(s)
        }
      }
    }
  b.pads = [...flash.values()]
  if (!b.edge.length) b.edge = [...b.pads, ...b.lines].map((p) => [p.x, p.y])
  if (!b.edge.length) throw Error('未识别到电路板，请选择完整工程或标准 Gerber ZIP')
  Object.assign(b, bounds(b.edge))
  b.bbox = true
  copper(b)
  return b
}
