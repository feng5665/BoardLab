// SPDX-License-Identifier: MIT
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
