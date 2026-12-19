// SPDX-License-Identifier: MIT
// Geometry units throughout the application are mm. +Y points up.
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, join, basename, extname } from 'node:path'
import { unzipSync } from './zip.mjs'
import { gerber } from './gerber.mjs'
const mm = (x) => (+x || 0) * 0.0254,
  deg = (x) => (x * Math.PI) / 180
const ext = /\.(?:eprj3|epcb2|esch2|ecfg|epan2|gtl|gbl|gto|gbo|gko|drl|gbr|gm1)$/i
export function files(path) {
  let out = {},
    size = 0
  if (Buffer.isBuffer(path) || /\.zip$/i.test(path)) {
    let data = unzipSync(Buffer.isBuffer(path) ? path : readFileSync(path), {
      filter: (f) => {
        if (!ext.test(f.name)) return false
        if ((size += f.originalSize) > 200e6) throw Error('解压数据超过 200 MB')
        return true
      },
    })
    for (let [k, v] of Object.entries(data)) out[k.replaceAll('\\', '/')] = new TextDecoder().decode(v)
  } else {
    let folder = statSync(path).isDirectory() ? path : dirname(path)
    function walk(base, depth) {
      if (depth > 7) return
      for (let f of readdirSync(join(folder, base), { withFileTypes: true })) {
        if (f.isSymbolicLink() || f.name.startsWith('.')) continue
        let name = base + f.name,
          file = join(folder, name)
        if (f.isDirectory()) walk(name + '/', depth + 1)
        else if (ext.test(name)) {
          if ((size += statSync(file).size) > 200e6) throw Error('工程文件超过 200 MB')
          out[name] = readFileSync(file, 'utf8')
        }
      }
    }
    if (/\.epcb2$/i.test(path)) {
      if (statSync(path).size > 200e6) throw Error('PCB 超过 200 MB')
      out[basename(path)] = readFileSync(path, 'utf8')
    } else walk('', 0)
    if (/\.eprj3$/i.test(path))
      for (let n in out) if (/\.eprj3$/i.test(n) && n !== basename(path)) delete out[n]
  }
  return out
}
function parse(raw) {
  const docs = []
  let d
  for (let line of raw.split(/\r?\n/)) {
    let i = line.indexOf('||')
    if (i < 0) continue
    let h = JSON.parse(line.slice(0, i).replace(/^\uFEFF/, '')),
      s = line
        .slice(i + 2)
        .replace(/\|+\s*$/, '')
        .trim(),
      o = s ? JSON.parse(s) : null
    if (h.type === 'DOCHEAD') {
      if (!o) continue
      docs.push((d = { ...o, rows: new Map(), deletes: 0 }))
      continue
    }
    if (!d) continue
    const key = h.type + '|' + h.id,
      old = d.rows.get(key)
    if (old && old.ticket > h.ticket) continue
    if (!o || h.deleted || h.isDeleted) {
      d.deletes++
      o = null
    }
    d.rows.set(key, { ticket: h.ticket, data: o && { ...o, id: h.id, kind: h.type } })
  }
  for (let doc of docs) {
    doc.list = [...doc.rows.values()].map((x) => x.data).filter(Boolean)
    doc.all = (k) => doc.list.filter((x) => x.kind === k)
    doc.meta = doc.all('META').at(-1) || {}
  }
  return docs
}
function attrs(d) {
  const map = new Map()
  for (let a of d.all('ATTR')) {
    if (!map.has(a.parentId)) map.set(a.parentId, Object.create(null))
    map.get(a.parentId)[a.key] = a.value
  }
  return map
}
function json(s) {
  try {
    return JSON.parse(s)
  } catch {
    return {}
  }
}
function points(path) {
  let p = path || [],
    a = []
  if (p[0] === 'R') {
    let [, x, y, w, h] = p
    return [
      [x, y],
      [x + w, y],
      [x + w, y - h],
      [x, y - h],
      [x, y],
    ]
  }
  if (p[0] === 'CIRCLE')
    return Array.from({ length: 49 }, (_, i) => [
      p[1] + p[3] * Math.cos((i * Math.PI) / 24),
      p[2] + p[3] * Math.sin((i * Math.PI) / 24),
    ])
  for (let i = 0; i < p.length; ) {
    if (p[i] === 'ARC' && a.length) {
      let t = deg(p[i + 1]),
        [x, y] = a.at(-1),
        u = p[i + 2],
        v = p[i + 3],
        f = 0.5 / Math.tan(t / 2),
        cx = (x + u) / 2 - (v - y) * f,
        cy = (y + v) / 2 + (u - x) * f
      for (let n = 1; n <= 24; n++) {
        let b = (n * t) / 24
        a.push([
          cx + (x - cx) * Math.cos(b) - (y - cy) * Math.sin(b),
          cy + (y - cy) * Math.cos(b) + (x - cx) * Math.sin(b),
        ])
      }
      i += 4
    } else if (typeof p[i] === 'number' && typeof p[i + 1] === 'number') {
      a.push([p[i], p[i + 1]])
      i += 2
    } else i++
  }
  return a
}
export function boards(path) {
  const f = files(path),
    indices = Object.keys(f).filter((k) => /\.eprj3$/i.test(k))
  if (!indices.length && !Object.keys(f).some((k) => /\.epcb2$/i.test(k)))
    return [gerber(f, Buffer.isBuffer(path) ? 'Gerber ZIP' : basename(path))]
  const result = []
  for (const idx of indices.length ? indices : ['']) {
    let pr = idx
        ? JSON.parse(f[idx].replace(/^\uFEFF/, ''))
        : { name: Buffer.isBuffer(path) ? 'PCB ZIP' : basename(path) },
      base = idx.slice(0, idx.lastIndexOf('/') + 1)
    let packs = Object.entries(f)
      .filter(([k]) => k.startsWith(base) && /\.(epcb2|esch2|ecfg|epan2)$/i.test(k))
      .map(([k, v]) => parse(v))
    let docs = packs.flat(),
      by = (k) => docs.filter((d) => d.docType === k),
      profile = pr.profile || {}
    for (let pcb of by('PCB')) {
      if (Object.keys(profile.pcbs || {}).length && !profile.pcbs[pcb.uuid]) continue
      let own = packs.find((a) => a.includes(pcb)),
        lib = new Map([...docs, ...own].map((d) => [d.uuid, d]))
      let sch = by('SCH_PAGE').filter(
        (d) =>
          !profile.schematics?.[d.meta.schematic]?.board ||
          profile.schematics[d.meta.schematic].board === pcb.meta.board,
      )
      let refs = new Map(),
        notes = [],
        schNets = new Set(),
        nc = 0
      for (let page of sch) {
        let at = attrs(page)
        for (let a of page.all('ATTR')) {
          if (a.key === 'NET') schNets.add(a.value)
          if (a.key === 'NO_CONNECT' && a.value === 'yes') nc++
        }
        for (let c of page.all('COMPONENT')) {
          let a = at.get(c.id) || {}
          if (!a.Designator) continue
          if (refs.has(a.Designator)) notes.push('原理图重复位号 ' + a.Designator)
          refs.set(a.Designator, a)
        }
      }
      let b = {
        name: pr.name,
        title: pcb.meta.title,
        uuid: pcb.uuid,
        notes,
        parts: [],
        pads: [],
        lines: [],
        silk: [],
        layers: pcb.all('LAYER_PHYS'),
        pages: sch.map((d) => (profile.schematics?.[d.meta.schematic]?.name || '') + '/' + d.meta.title),
        panels: by('PANEL').map((d) => d.meta.title),
        deleted: pcb.deletes,
        nc,
        schCount: refs.size,
      }
      b.thick = mm(b.layers.reduce((s, r) => s + (r.thickness || 0), 0)) || 1.6
      if (!b.layers.length) notes.push('未提供叠层，板厚暂用 1.6 mm')
      const outline = pcb.all('POLY').find((p) => p.polyType === 'BOARD_OUTLINE' || p.layerId === 11)
      b.edge = points(outline?.path).map((p) => p.map(mm))
      b.radius = outline?.path?.[0] === 'R' ? mm(outline.path[6]) : 0
      let at = attrs(pcb),
        nets = new Map()
      for (let row of pcb.all('PAD_NET')) {
        let [, id, n, k] = json(row.id)
        nets.set(id + ':' + k, row.padNet)
        nets.set(id + '#' + n, row.padNet)
      }
      function primitives(doc, part) {
        let bot = part?.bottom,
          ang = part?.angle || 0,
          cos = Math.cos(deg(ang)),
          sin = Math.sin(deg(ang))
        function pos(x, y) {
          x = mm(x) * (bot ? -1 : 1)
          y = mm(y)
          return [(part?.ox || 0) + cos * x - sin * y, (part?.oy || 0) + sin * x + cos * y]
        }
        for (let r of doc.list) {
          let layer = bot ? { 1: 2, 2: 1, 3: 4, 4: 3 }[r.layerId] || r.layerId : r.layerId
          if (r.kind === 'PAD' || r.kind === 'VIA') {
            let [x, y] = pos(r.centerX, r.centerY),
              num = String(r.num || ''),
              pad = r.defaultPad || {},
              w = mm(pad.width || r.viaDiameter),
              hole = mm(r.hole?.width || r.holeDiameter)
            let net =
              (part ? (nets.get(part.id + ':' + r.id) ?? nets.get(part.id + '#' + num)) : r.netName) ||
              ''
            if (net === 'NC' && !pcb.all('LINE').some((x) => x.netName === 'NC')) net = ''
            let key = part ? part.ref + '.' + num : '@' + r.id
            let o = {
              key,
              x,
              y,
              w,
              h: mm(pad.height) || w,
              hole,
              layer,
              net,
              num,
              ref: part?.ref,
              rect: /RECT/.test(pad.padType),
              angle: ang + (r.padAngle || 0),
              plated: r.plated !== false,
              via: r.kind === 'VIA',
            }
            b.pads.push(o)
            if (part) part.pins.push(o)
          }
          if (r.kind === 'LINE' && [1, 2].includes(layer)) {
            let [x, y] = pos(r.startX, r.startY),
              [u, v] = pos(r.endX, r.endY)
            b.lines.push({ x, y, u, v, w: mm(r.width), net: r.netName, layer })
          }
          if ([3, 4].includes(layer)) {
            let props = { layer, w: mm(r.width || r.strokeWidth) || 0.13 }
            if (r.kind === 'STRING' || (r.kind === 'ATTR' && r.valueVisible && r.x != null)) {
              let [x, y] = pos(r.x, r.y)
              b.silk.push({
                ...props,
                x,
                y,
                text: r.text || r.value,
                size: mm(r.fontSize),
                angle: ang + (r.angle || 0),
                origin: r.origin,
              })
            }
            if (r.kind === 'POLY' || r.kind === 'LINE' || r.kind === 'FILL') {
              let paths =
                r.kind === 'LINE'
                  ? [[r.startX, r.startY, r.endX, r.endY]]
                  : Array.isArray(r.path?.[0])
                    ? r.path
                    : [r.path]
              for (let p of paths)
                b.silk.push({
                  ...props,
                  pts: points(p).map((pt) => pos(...pt)),
                  fill: r.kind === 'FILL',
                })
            }
          }
        }
      }
      primitives(pcb)
      for (let c of pcb.all('COMPONENT')) {
        let a = at.get(c.id) || {},
          ref = a.Designator || c.id,
          s = refs.get(ref) || {},
          dev = lib.get(a.Device || s.Device)?.meta || {},
          fields = { ...dev.attributes, ...s, ...c.attrs, ...a }
        let fp = lib.get(a.Footprint || fields.Footprint),
          model =
            fields['Manufacturer Part'] ||
            dev.title ||
            json(c.attrs?.DeviceName)?.name ||
            fields.Name ||
            ''
        let value =
          fields.Value ||
          fields.Resistance ||
          fields.Capacitance ||
          fields.Inductance ||
          fields['Zener Voltage'] ||
          (!fields.Name?.startsWith('=') && fields.Name) ||
          model
        let p = {
          id: c.id,
          ref,
          model,
          fp: fp?.meta.title || a.Footprint || '',
          value: String(value),
          ox: mm(c.x),
          oy: mm(c.y),
          bottom: c.layerId === 2,
          angle: c.angle || 0,
          pins: [],
          supplier: fields['Supplier Part'],
          source3d: fields['3D Model Title'],
        }
        if (!s.Designator) notes.push(ref + ' 没有对应原理图位号')
        if (!fp) notes.push(ref + ' 缺少封装')
        else primitives(fp, p)
        if (b.parts.some((q) => q.ref === ref)) notes.push('冲突 · 位号重复 ' + ref)
        p.pins.sort((a, b) => a.num.localeCompare(b.num, 'en', { numeric: true }))
        p.x = p.pins.length ? p.pins.reduce((s, q) => s + q.x, 0) / p.pins.length : p.ox
        p.y = p.pins.length ? p.pins.reduce((s, q) => s + q.y, 0) / p.pins.length : p.oy
        b.parts.push(p)
      }
      b.zones = []
      let borders = pcb.all('POUR')
      for (let fill of pcb.all('POURED')) {
        let border = borders.find((p) => p.id === json(fill.id)[1])
        if (!border || ![1, 2].includes(border.layerId)) continue
        for (let region of fill.pourFill || []) {
          let rings = region.path
            .map((p) => points(p).map(([x, y]) => [mm(10 * x), mm(10 * y)]))
            .filter((a) => a.length > 1)
          if (!rings.length) continue
          let props = { layer: border.layerId, net: border.netName }
          if (region.fill) b.zones.push({ ...props, rings })
          else
            for (let line of rings)
              for (let j = 1; j < line.length; j++)
                b.lines.push({
                  ...props,
                  x: line[j - 1][0],
                  y: line[j - 1][1],
                  u: line[j][0],
                  v: line[j][1],
                  w: mm(10 * region.strokeWidth),
                  spoke: true,
                })
        }
      }
      if (borders.length && !b.zones.length) b.notes.push('未找到可用的双面铺铜填充，检查重铺与内层')
      if (pcb.all('FILL').some((x) => [1, 2].includes(x.layerId)) || pcb.all('ARC').length)
        notes.push('存在铺铜、圆弧或填充，铜层检查仅含直线、焊盘和过孔')
      b.nets = [...new Set(b.pads.map((p) => p.net).filter(Boolean))].sort()
      b.schNets = [...schNets]
      if (schNets.size)
        for (let n of b.nets) if (!schNets.has(n)) notes.push('原理图未检出网络标签 ' + n)
      if (!b.edge.length) {
        b.edge = b.pads.map((p) => [p.x, p.y])
        b.bbox = true
        notes.push('无可解析板框，使用焊盘外包框')
      }
      if (!b.edge.length) throw Error('找不到板框和焊盘')
      Object.assign(b, bounds(b.edge))
      if (b.bbox) {
        b.w += 8
        b.h += 8
      }
      copper(b)
      result.push(b)
    }
  }
  if (!result.length) throw Error('未发现索引对应的 PCB，请同时提供 pcb、sch 目录')
  return result
}
export function bounds(edge) {
  let xs = edge.map((p) => p[0]),
    ys = edge.map((p) => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  return { w, h, cx: x + w / 2, cy: y + h / 2 }
}
// Independent of net names. Centerline capsules and circular pad approximations.
export function copper(b) {
  const a = [...b.pads, ...b.lines],
    parent = a.map((_, i) => i)
  function root(i) {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]]
    return i
  }
  function dist(x, y, l) {
    let u = (l.u ?? l.x) - l.x,
      v = (l.v ?? l.y) - l.y,
      t = Math.max(0, Math.min(1, ((x - l.x) * u + (y - l.y) * v) / (u * u + v * v || 1)))
    return Math.hypot(x - l.x - u * t, y - l.y - v * t)
  }
  const cross = (p, x, y) => (p.u - p.x) * (y - p.y) - (p.v - p.y) * (x - p.x)
  if (a.length > 8000) {
    b.notes.push('几何数量过大，未检查通断')
    return
  }
  for (let i = 0; i < a.length; i++)
    for (let j = 0; j < i; j++) {
      let p = a[i],
        q = a[j]
      if (p.layer !== q.layer && p.layer !== 12 && q.layer !== 12 && !p.via && !q.via) continue
      let r = (Math.min(p.w, p.h ?? p.w) + Math.min(q.w, q.h ?? q.w)) / 2 + 0.001
      if (
        dist(p.x, p.y, q) <= r ||
        dist(q.x, q.y, p) <= r ||
        (p.u != null && dist(p.u, p.v, q) <= r) ||
        (q.u != null && dist(q.u, q.v, p) <= r) ||
        (cross(p, q.x, q.y) * cross(p, q.u, q.v) < 0 && cross(q, p.x, p.y) * cross(q, p.u, p.v) < 0)
      )
        parent[root(i)] = root(j)
    }
  for (let z of b.zones || []) {
    // Even/odd fill with holes, including the spoke endpoints.
    function inside(x, y) {
      let hit = false
      for (let ring of z.rings)
        for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          let [x1, y1] = ring[i],
            [x2, y2] = ring[j]
          if (y1 > y !== y2 > y && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) hit = !hit
        }
      return hit
    }
    let prior = null
    a.forEach((q, i) => {
      if (q.layer !== z.layer && q.layer !== 12 && !q.via) return
      const contact = (x, y, r) =>
        inside(x, y) ||
        z.rings.some((ring) => {
          for (let j = 1; j < ring.length; j++) {
            let [a, b] = ring[j - 1],
              [c, d] = ring[j]
            if (
              x < Math.min(a, c) - r ||
              x > Math.max(a, c) + r ||
              y < Math.min(b, d) - r ||
              y > Math.max(b, d) + r
            )
              continue
            if (dist(x, y, { x: a, y: b, u: c, v: d }) <= r + 0.001) return true
          }
          return false
        })
      if (contact(q.x, q.y, q.w / 2) || (q.u != null && contact(q.u, q.v, q.w / 2))) {
        if (prior != null) parent[root(i)] = root(prior)
        prior = i
      }
    })
    z.touched = prior != null
  }
  let groups = {},
    names = new Map()
  a.forEach((p, i) => {
    p.island = root(i)
    if (p.net) {
      if (groups[p.island] && groups[p.island] !== p.net)
        b.notes.push('铜层疑似短接 ' + p.net + ' / ' + groups[p.island])
      groups[p.island] = p.net
      if (!names.has(p.net)) names.set(p.net, new Set())
      names.get(p.net).add(p.island)
    }
  })
  for (let [n, v] of names) if (v.size > 1) b.notes.push(n + ' 铜层分为 ' + v.size + ' 部分')
  b.islands = Object.keys(groups).length
}
