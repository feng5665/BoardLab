// SPDX-License-Identifier: MIT
// Package pin > core board header > actual socket pad > conductive island.
export const pinout = [
  'VB PC13 PC14 PC15 PA0 PA1 PA2 PA3 PA4 PA5 PA6 PA7 PB0 PB1 PB10 PB11 NRST V33 GND GND'.split(' '),
  'V33 GND V5 PB9 PB8 PB7 PB6 PB5 PB4 PB3 PA15 PA12 PA11 PA10 PA9 PA8 PB15 PB14 PB13 PB12'.split(' '),
  'VCC GND DIN CLK CS DC RST BL'.split(' '),
]
export const package48 =
  'VB PC13 PC14 PC15 PD0 PD1 NRST VSSA VDDA PA0 PA1 PA2 PA3 PA4 PA5 PA6 PA7 PB0 PB1 PB2 PB10 PB11 VSS VDD PB12 PB13 PB14 PB15 PA8 PA9 PA10 PA11 PA12 PA13 VSS VDD PA14 PA15 PB3 PB4 PB5 PB6 PB7 BOOT0 PB8 PB9 VSS VDD'.split(
    ' ',
  )
export function modules(b, refs = []) {
  let parts = ['STM_A', 'STM_B', 'TFT'].map((t, i) =>
    b.parts.find((p) => p.type === t && (!refs[i] || refs[i] === p.ref)),
  )
  let keys = parts.map((p) => p?.order.map((n) => p.ref + '.' + n) || []),
    issues = []
  parts.forEach((p, j) => {
    if (j === 2 && !p) return
    if (
      !p ||
      p.problem ||
      p.pins.length !== pinout[j].length ||
      new Set(keys[j]).size !== pinout[j].length
    )
      return issues.push(['A 排母', 'B 排母', '彩屏排母'][j] + ' 缺失或脚序无效')
    if (
      p.pins.some((q) => q.hole < 0.95 || !q.plated) ||
      p.pins
        .slice(1)
        .some((q, i) => Math.abs(Math.hypot(q.x - p.pins[i].x, q.y - p.pins[i].y) - 2.54) > 0.07)
    )
      issues.push(p.ref + ' 孔径、镀孔或节距需核查')
  })
  if (
    parts[0] &&
    parts[1] &&
    Math.abs(Math.hypot(parts[0].x - parts[1].x, parts[0].y - parts[1].y) - 15.24) > 0.12
  )
    issues.push('核心板列距未通过')
  return { parts, keys, issues }
}
export function wiring(s, binding, pressed, cpu, display, backlight, pa = 0) {
  let [a, b, t] = binding.keys.map((list) => list.map((k) => s.pin[k])),
    g = s.g,
    v = s.v
  let groups = Array.from({ length: s.U.length }, (_, i) => i)
  function join(x, y) {
    if (x == null || y == null) return
    let k = groups[y]
    groups = groups.map((i) => (i === k ? groups[x] : i))
  }
  for (let [x, y] of [...s.bridges, ...s.res.filter((r) => r[2] <= 100)]) join(x, y)
  for (let sw of s.switches) if (pressed.has(sw.ref)) join(sw.a, sw.b)
  const same = (x, y) => x != null && y != null && groups[x] === groups[y]
  const power = s.volts >= 3 && s.volts <= 3.6 && !same(v, g)
  let run =
    cpu && power && !same(a[16], g) && same(v, a[17]) && same(g, a[18]) && same(g, b[1]) && same(v, b[0])
  let tft = display && power && same(t[0], v) && same(t[1], g)
  let links = 0,
    low = 0
  const gpio = new Map()
  for (let [j, row] of [a, b].entries())
    row.forEach((node, i) => {
      let name = pinout[j][i]
      if (/^P[AB]\d+$/.test(name)) gpio.set(name, node)
    })
  // SPI1 uses the standard MOSI/SCK pins. Resolve the control lines from actual connectivity.
  let control = 0
  const src = [v, g, gpio.get('PA7'), gpio.get('PA5')]
  for (let i = 4; i < 8; i++) {
    let matches = [...gpio].filter(([name, q]) => name.startsWith('PA') && same(q, t[i]))
    if (matches.length === 1) {
      control |= Number(matches[0][0].slice(2)) << (4 * (i - 4))
      src.push(matches[0][1])
    } else src.push(undefined)
  }
  for (let i = 0; i < 8; i++)
    if (
      same(t[i], src[i]) &&
      (i < 2 || !src.some((q, j) => i !== j && same(q, t[i]))) &&
      (i !== 7 || backlight)
    )
      links |= 1 << i
  s.drives = new Map()
  const drive = (p, n, r) => {
    if (p != null) s.drives.set(p, { a: p, b: n, r })
  }
  if (run) {
    for (let [name, p] of gpio) {
      let bit = 1 << Number(name.slice(2))
      if (name.startsWith('PB')) {
        drive(p, v, 40000)
        if (same(p, g)) low |= bit
      } else if (src.slice(2).includes(p)) drive(p, pa & bit ? v : g, 35)
    }
  }
  s.dirty = true
  return {
    control,
    low,
    links,
    run,
    tft,
    issue: !power
      ? '3.3 V 供电异常'
      : !run
        ? '核心板未接通'
        : !t.length
          ? ''
          : !tft
            ? '屏幕未供电'
            : links !== 255
              ? '屏幕线路异常 · 0x' + links.toString(16)
              : '',
  }
}
