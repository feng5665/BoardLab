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
// STM32F103x8/xB, DS5319 LQFP pin definitions. Only these three packages are wired.
export const f103Pins = {
  C: package48,
  R: ('VB PC13 PC14 PC15 PD0 PD1 NRST PC0 PC1 PC2 PC3 VSSA VDDA PA0 PA1 PA2 ' +
      'PA3 VSS VDD PA4 PA5 PA6 PA7 PC4 PC5 PB0 PB1 PB2 PB10 PB11 VSS VDD ' +
      'PB12 PB13 PB14 PB15 PC6 PC7 PC8 PC9 PA8 PA9 PA10 PA11 PA12 PA13 VSS VDD ' +
      'PA14 PA15 PC10 PC11 PC12 PD2 PB3 PB4 PB5 PB6 PB7 BOOT0 PB8 PB9 VSS VDD').split(' '),
  V: ('PE2 PE3 PE4 PE5 PE6 VB PC13 PC14 PC15 VSS VDD OSC_IN OSC_OUT NRST PC0 PC1 PC2 PC3 ' +
      'VSSA VREF- VREF+ VDDA PA0 PA1 PA2 PA3 VSS VDD PA4 PA5 PA6 PA7 PC4 PC5 PB0 PB1 PB2 ' +
      'PE7 PE8 PE9 PE10 PE11 PE12 PE13 PE14 PE15 PB10 PB11 VSS VDD PB12 PB13 PB14 PB15 ' +
      'PD8 PD9 PD10 PD11 PD12 PD13 PD14 PD15 PC6 PC7 PC8 PC9 PA8 PA9 PA10 PA11 PA12 PA13 NC ' +
      'VSS VDD PA14 PA15 PC10 PC11 PC12 PD0 PD1 PD2 PD3 PD4 PD5 PD6 PD7 PB3 PB4 PB5 PB6 PB7 ' +
      'BOOT0 PB8 PB9 PE0 PE1 VSS VDD').split(' '),
}
export function modules(b, refs = []) {
  let parts = ['STM_A', 'STM_B', 'TFT'].map((t, i) =>
    b.parts.find((p) => p.type === t && (!refs[i] || refs[i] === p.ref)),
  )
  const chip = b.parts.find((p) => p.type === 'F103' && (!refs[0] || refs[0] === p.ref))
  if (chip) parts = [chip, null, parts[2]]
  const target = chip?.target || 'STM32F103C8'
  const signals = f103Pins[target.at(-2)]
  let keys = parts.map((p) => p?.order.map((n) => p.ref + '.' + n) || []),
    issues = []
  parts.forEach((p, j) => {
    if (chip && j < 2) {
      if (!j && (chip.problem || new Set(keys[0]).size !== signals.length)) issues.push(target + ' 引脚映射异常')
      return
    }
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
  return { parts, keys, issues, direct: !!chip, target, signals }
}
export function wiring(s, binding, pressed, cpu, display, backlight, status = {}) {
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
  const supply = binding.direct
    ? !binding.parts[0].problem && binding.signals.every((name, i) => {
        if (name === 'VDD' || name === 'VDDA') return same(v, a[i])
        if (name === 'VSS' || name === 'VSSA') return same(g, a[i])
        if (name === 'NRST') return !same(a[i], g)
        if (name === 'BOOT0') return !same(a[i], v)
        return true
      })
    : !same(a[16], g) && same(v, a[17]) && same(g, a[18]) && same(g, b[1]) && same(v, b[0])
  const run = cpu && power && supply
  let tft = display && power && same(t[0], v) && same(t[1], g)
  let links = 0,
    low = 0
  const gpio = new Map()
  for (let [j, row] of [a, b].entries())
    row.forEach((node, i) => {
      let name = binding.direct ? binding.signals[i] : pinout[j][i]
      if (/^P[A-E]\d+$/.test(name)) gpio.set(name, node)
    })
  // SPI1 uses the standard MOSI/SCK pins. Resolve the control lines from actual connectivity.
  let control = 0
  const src = [v, g, gpio.get('PA7'), gpio.get('PA5')]
  for (let i = 4; t.length && i < 8; i++) {
    let matches = [...gpio].filter(([name, q]) => name.startsWith('PA') && same(q, t[i]))
    if (matches.length === 1) {
      control |= Number(matches[0][0].slice(2)) << (4 * (i - 4))
      src.push(matches[0][1])
    } else src.push(undefined)
  }
  for (let i = 0; t.length && i < 8; i++)
    if (
      same(t[i], src[i]) &&
      (i < 2 || !src.some((q, j) => i !== j && same(q, t[i]))) &&
      (i !== 7 || backlight)
    )
      links |= 1 << i
  s.drives = new Map()
  const drive = (name, p, n, r) => {
    if (p != null) s.drives.set(name, { a: p, b: n, r })
  }
  if (run) {
    for (let [name, p] of gpio) {
      let bit = 1 << Number(name.slice(2))
      const letter = name[1]
      const value = letter === 'C' ? status.pcOut : status['p' + letter.toLowerCase()]
      if (status['out' + letter] & bit) drive(name, p, value & bit ? v : g, 35)
      else if (letter === 'B') {
        drive(name, p, v, 40000)
        if (same(p, g)) low |= bit
      } else if (status.outA == null && t.length && src.slice(2).includes(p))
        drive(name, p, (status.pa ?? status) & bit ? v : g, 35)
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
        ? binding.direct ? '检查 VDD、VDDA、VSS、VSSA、NRST 和 BOOT0' : '核心板未接通'
        : !t.length
          ? ''
          : !tft
            ? '屏幕未供电'
            : links !== 255
              ? '屏幕线路异常 · 0x' + links.toString(16)
              : '',
  }
}
