// SPDX-License-Identifier: MIT
import * as T from 'three'
import { joint, contact, turn } from './finish.mjs'
import { pinout } from './links.mjs'
const pitch = 2.54,
  seat = 8.51,
  bottom = seat + pitch,
  top = bottom + 1.6
function group(parent, x = 0, y = 0, z = 0, angle = 0) {
  let g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  g.rotation.z = angle
  return g
}
function tools(f, g) {
  return [(...a) => f.box(g, ...a), (...a) => f.cyl(g, ...a), (...a) => f.label(g, ...a)]
}
function panel(f, g, w, h, material, holes) {
  let s = new T.Shape()
  s.moveTo(-w / 2, -h / 2)
  s.lineTo(w / 2, -h / 2)
  s.lineTo(w / 2, h / 2)
  s.lineTo(-w / 2, h / 2)
  s.closePath()
  for (let [x, y, r] of holes) {
    let p = new T.Path()
    p.absarc(x, y, r, 0, 2 * Math.PI, true)
    s.holes.push(p)
  }
  f.obj(
    g,
    new T.ExtrudeGeometry(s, { depth: 1.6, bevelEnabled: false, curveSegments: 10 }),
    f.m.fr,
    0,
    0,
    -1.6,
  )
  for (let side of [1, -1]) {
    let o = f.obj(g, new T.ShapeGeometry(s, 10), material, 0, 0, side > 0 ? 0.003 : -1.603)
    o.material.side = T.DoubleSide
  }
}
function socket(f, g, n) {
  const [box] = tools(f, g),
    m = f.m
  let w = n * pitch + 0.51
  // Unbroken rails, square wells with bevelled lead-ins and paired contact springs.
  for (let k of [-1, 1]) box(0, k * 0.988, 4.32, w, 0.434, 8.38, m.case, 0.065)
  box(0, 0, 1.25, w, 1.59, 2.2, m.case, 0.045)
  for (let k of [-1, 1]) {
    box(0, 1.207 * k, 7.46, w - 0.13, 0.053, 0.18, m.rim, 0.019)
    for (let j = 0; j < n; j++) {
      let x = (j - (n - 1) / 2) * pitch
      box(x, k * 1.21, 1.17, 1.068, 0.044, 1.56, m.well, 0.019)
      box(x, k * 1.24, 1.14, 0.51, 0.041, 0.837, m.nickel)
      box(x, k * 1.265, 1.395, 0.438, 0.014, 0.208, m.case)
    }
  }
  for (let j = 0; j <= n; j++) {
    let k = j === 0 ? -1 : j === n ? 1 : 0
    box((j - n / 2) * pitch + 0.1275 * k, 0, 4.32, 1.01 + Math.abs(k) * 0.255, 1.62, 8.38, m.case, 0.045)
  }
  for (let j = 0; j < n; j++) {
    let x = (j - (n - 1) / 2) * pitch
    box(x, 0, 0.1, 1.39, 1.61, 0.2, m.rim, 0.035)
    box(x, 0, 2.5, 1.49, 1.52, 0.14, m.well)
    for (let k of [-1, 1]) {
      box(x + k * 0.56, 0, 5.19, 0.32, 1.47, 5.44, m.well)
      box(x, k * 0.61, 5.19, 0.85, 0.25, 5.44, m.well)
      box(x, k * 0.42, 5.21, 0.77, 0.135, 5.24, m.gold)
      box(x, k * 0.485, 7.895, 0.77, 0.13, 0.26, m.gold).rotation.x = -k * 0.49
      box(x + k * 0.608, 0, 8.056, 0.254, 1.52, 0.66, m.rim, 0.02).rotation.y = k * 0.43
      box(x, k * 0.63, 8.056, 1.24, 0.254, 0.66, m.rim, 0.02).rotation.x = -k * 0.43
    }
  }
}
function header(f, g, n) {
  let m = f.m,
    [box, cyl] = tools(f, g)
  for (let i = 0; i < n; i++) {
    let x = (i - (n - 1) / 2) * pitch
    box(x, 0, 8.17, 0.635, 0.635, 10.92, m.gold, 0.041)
    box(x, 0, 9.78, 2.53, 2.48, 2.54, m.rim, 0.17)
    box(x, -1.244, 9.78, 1.75, 0.026, 2.16, m.case)
    cyl(x, 0, top + 0.028, 0.888, 0.05, m.gold)
    joint(f, g, x, 0, top + 0.054, 0.832, 0.389, 0.68)
    box(x, 0, top + 0.837, 0.635, 0.635, 0.235, m.steel, 0.025)
  }
}
function chip(f, parent) {
  const g = group(parent, -3.4, 0, 0, Math.PI / 4),
    [box, cyl, label] = tools(f, g),
    m = f.m
  contact(f, g, 0.14, -0.19, 0.046, 7.55, 7.55, 0.106, 0.84)
  box(0, 0, 0.73, 7, 7, 1.25, m.epoxy, 0.135)
  box(0, 0, 0.681, 7.035, 7.035, 0.08, m.case, 0.03)
  for (let x of [-2.76, 2.76]) for (let y of [-2.76, 2.76]) cyl(x, y, 1.357, 0.334, 0.006, m.case)
  cyl(-2.76, 2.76, 1.365, 0.205, 0.012, m.nickel)
  label('STM32', 0, 1.45, 1.37, 5.2, 1.21, '#b4b4ac', 94)
  label('F103C8T6', 0, 0.18, 1.37, 5.25, 1, '#bebeb5', 84)
  label('ARM', 0, -1.42, 1.37, 3.05, 1.02, '#999d97', 86)
  for (let j = 0; j < 4; j++) {
    let side = group(g, 0, 0, 0, (j * Math.PI) / 2),
      [bar] = tools(f, side)
    for (let i = 0; i < 12; i++) {
      let y = (i - 5.5) * 0.5
      bar(4.21, y, 0.056, 1.24, 0.317, 0.102, m.tin, 0.047)
      bar(3.649, y, 0.688, 0.468, 0.223, 0.148, m.steel, 0.042)
      bar(3.887, y, 0.44, 0.16, 0.224, 0.594, m.steel, 0.045).rotation.y = -0.26
      bar(4.215, y, 0.17, 0.649, 0.226, 0.155, m.steel, 0.044)
    }
  }
}
function usb(f, parent) {
  let g = group(parent, 23.86, 0, 0),
    [box] = tools(f, g),
    m = f.m
  contact(f, g, -0.3, 0, 0.035, 5.9, 8.35, 0.095, 0.68)
  box(0, 0, 2.78, 6.27, 7.52, 0.21, m.steel, 0.074)
  box(0, 0, 0.16, 6.27, 6.15, 0.212, m.steel, 0.062)
  box(-2.98, 0, 1.44, 0.34, 6.92, 2.49, m.well)
  box(0.17, 0, 1.76, 5.85, 5.53, 0.53, m.case, 0.072)
  for (let k of [-1, 1]) {
    box(0, 3.638 * k, 1.81, 6.25, 0.232, 2.03, m.steel, 0.064)
    box(0, 3.321 * k, 0.516, 6.25, 0.222, 1.023, m.steel, 0.05).rotation.x = -k * 0.72
    box(-0.93, 3.86 * k, 0.17, 2.19, 0.89, 0.28, m.tin, 0.088)
    box(0.47, 1.86 * k, 2.893, 2.51, 0.867, 0.022, m.case)
    box(0.31, 1.86 * k, 2.912, 2.22, 0.63, 0.059, m.nickel, 0.026)
    box(2.26, 1.86 * k, 2.893, 0.36, 1.03, 0.02, m.rim)
    box(3.126, 3.674 * k, 1.81, 0.19, 0.31, 2.123, m.tin, 0.05)
  }
  for (let j = -2; j <= 2; j++) {
    box(0.42, 0.65 * j, 1.466, 4.74, 0.29, 0.093, m.gold)
    box(-3.52, 0.65 * j, 0.142, 1.06, 0.321, 0.254, m.tin, 0.052)
  }
}
function smd(f, g, x, y, ang = 0, type = 0, z = 0) {
  let [box] = tools(f, group(g, x, y, z, ang)),
    m = f.m
  box(0, 0, 0.346, 1.5, 0.809, 0.56, [m.ceramic, m.case, 0xf0edd6][type], 0.065)
  for (let k of [-1, 1]) {
    box(k * 0.706, 0, 0.36, 0.368, 0.84, 0.654, m.steel, 0.055)
    box(k * 0.92, 0, 0.16, 0.396, 0.964, 0.232, m.tin, 0.065)
  }
}
function blue(f, parent) {
  let g = group(parent, 0, 7.62, top),
    [box, cyl, label] = tools(f, g),
    m = f.m,
    holes = []
  for (let row of [0, 1])
    for (let j = 0; j < 20; j++) {
      let x = (j - 9.5) * pitch,
        k = row ? 1 : -1
      holes.push([x, k * 7.62, 0.52])
      let name = pinout[row][j]
        .replace(/^P/, '')
        .replace('NRST', 'R')
        .replace('V33', '3V3')
        .replace('V5', '5V')
        .replace('GND', 'G')
      label(name, x, k * 9.96, 0.034, 5.31, 1.79, '#f4f5e9', 88)
    }
  panel(f, g, 53, 23, m.blue, holes)
  chip(f, g)
  usb(f, g)
  for (let k of [-1, 1]) box(0, k * 8.94, 0.018, 51.84, 0.113, 0.019, 0xc9d6dc)
  for (let i = 0; i < 4; i++) {
    let y = (i - 1.5) * pitch
    box(-25, y, 1.52, 2.52, 2.515, 2.52, m.case, 0.152)
    box(-28.15, y, 1.57, 9.19, 0.635, 0.635, m.gold, 0.057)
    box(-23.31, y, 0.818, 0.635, 0.635, 1.639, m.gold, 0.073)
    joint(f, g, -23.31, y, 0.015, 0.872, 0.39, 0.571)
  }
  label('SWD', -24.19, 5.796, 0.045, 3.65, 1.04)
  // HC49-style oscillator with welded flange, ceramic load caps and second can.
  contact(f, g, -15.77, -2.02, 0.033, 11.6, 5, 0.117, 0.79)
  box(-15.94, -1.85, 0.29, 11.34, 4.82, 0.525, m.nickel, 0.24)
  box(-15.94, -1.85, 1.693, 10.64, 4.37, 2.93, m.steel, 1.405)
  label('8.000', -15.94, -1.85, 3.17, 6, 1.65, '#43484a')
  cyl(-16.25, 2.46, 1.23, 1.045, 6.18, m.steel).rotation.y = Math.PI / 2
  for (let y of [2, 2.88]) box(-12.05, y, 0.3, 2.58, 0.355, 0.41, m.tin, 0.082)
  for (let x of [-20.55, -17.92, -15.29, -12.66]) smd(f, g, x, 5.013, Math.PI / 2)
  for (let x of [-8.65, 0.98, 3.22]) for (let y of [-4.99, 4.99]) smd(f, g, x, y, 0, +(x > 1))
  for (let x of [14.07, 16.52]) for (let y of [-4.81, -3.47, 3.47, 4.81]) smd(f, g, x, y, 0, +(y < 0))
  for (let y of [-0.82, 0.82]) smd(f, g, 16.78, y, 0, 2)
  for (let y of [-5.51, 5.51]) smd(f, g, 19.71, y)
  for (let i = 0; i < 3; i++)
    for (let k of [-1, 1])
      if (i !== 1 || k === 1)
        box(11.79 + (i - 1) * 0.95, 3.43 + k * 1.213, 0.216, 0.414, 0.902, 0.37, m.tin, 0.09)
  box(11.79, 3.43, 0.634, 3.01, 1.746, 1.082, m.epoxy, 0.109)
  label('DE', 11.79, 3.43, 1.19, 1.59, 0.91, '#d3d2c8')
  // Reset and two 3-pin boot selectors.
  box(6.439, 3.25, 0.94, 4.77, 3.78, 1.79, m.case, 0.144)
  box(6.439, 3.25, 1.94, 4.82, 3.81, 0.276, m.steel, 0.085)
  for (let k of [-1, 1])
    for (let l of [-1, 1]) {
      cyl(6.44 + k * 1.882, 3.25 + l * 1.35, 2.143, 0.226, 0.17, m.rim)
      box(6.44 + k * 2.497, 3.25 + l, 0.254, 0.81, 0.583, 0.48, m.tin, 0.072)
    }
  cyl(6.44, 3.25, 2.483, 1.276, 1.092, 0xe3e2d7, 1.173)
  label('RESET', 6.44, 5.84, 0.035, 4.43, 1.036)
  for (let y of [-1.42, -3.96]) {
    for (let x of [5.86, 8.4, 10.94]) {
      box(x, y, 1.283, 2.523, 2.52, 2.54, m.case, 0.127)
      box(x, y, 3.586, 0.632, 0.632, 7.172, m.gold, 0.06)
    }
    box(7.13, y, 4.81, 4.88, 2.41, 4.49, 0xc59028, 0.131)
    for (let x of [5.86, 8.4]) {
      box(x, y, 7.082, 1.52, 1.27, 0.093, m.case)
      box(x, y, 7.16, 0.636, 0.636, 0.196, m.gold, 0.036)
    }
    for (let j = 0; j < 3; j++)
      box(7.13, y - 1.215, 5.29 + j * 0.487, 4.353, 0.123, 0.175, 0xb47c22, 0.055)
  }
  label('BOOT', 8.4, -5.89, 0.035, 4.024, 1.139)
}
function display(f, parent, d) {
  const g = group(parent, 0, -32.75, top),
    [box, cyl, label] = tools(f, g),
    m = f.m,
    holes = []
  for (let i = 0; i < 8; i++) holes.push([(i - 3.5) * pitch, 32.75, 0.533])
  for (let x of [-19.15, 19.15])
    for (let y of [-32.75, 32.75]) {
      holes.push([x, y, 1.62])
      let standoff = f.obj(
        g,
        new T.CylinderGeometry(2.299, 2.299, 8.85, 6).rotateX(Math.PI / 2),
        m.gold,
        x,
        y,
        -7.125,
      )
      for (let z of [-2.15, -12.1]) cyl(x, y, z, 2.18, 1.1, 0xe0ded4)
      cyl(x, y, 0.11, 2.184, 0.21, m.nickel)
      turn(
        f,
        g,
        x,
        y,
        0.21,
        [
          [2, 0],
          [2, 0.44],
          [1.85, 0.71],
          [1.46, 0.91],
          [1.04, 0.98],
          [0, 1],
        ],
        m.tin,
      )
      for (let a of [0.35, 1.921]) box(x, y, 1.201, 2.34, 0.433, 0.041, m.case).rotation.z = a
      cyl(x, y, -7.2, 1.326, 14.79, m.steel)
      cyl(x, y, -14.42, 2.185, 0.34, 0xd9d6c7)
      let head = turn(
        f,
        g,
        x,
        y,
        -14.59,
        [
          [2, 0],
          [2, 0.43],
          [1.8, 0.68],
          [1.39, 0.83],
          [0, 0.87],
        ],
        m.tin,
      )
      head.rotation.x = Math.PI
      for (let a of [0.35, 1.921]) box(x, y, -15.451, 2.34, 0.433, 0.042, m.case).rotation.z = a
    }
  panel(f, g, 43.3, 70.5, m.tft, holes)
  label('1', 10.92, 32.75, 0.041, 1.31, 1.82)
  label('2.4inch LCD Module', 0, -32.86, 0.043, 22, 2.286)
  box(0, -1.063, 0.546, 41.454, 57.955, 1.071, 0xe0e1d7, 0.197)
  box(0, -1.063, 1.117, 41.52, 57.946, 0.279, m.steel, 0.107)
  box(0, -1.07, 1.482, 41.133, 57.603, 0.56, m.case, 0.212)
  box(0, -1.38, 1.864, 40.648, 55.324, 0.389, m.glass, 0.166)
  for (let k of [-1, 1])
    for (let y of [-21, -5, 13, 21]) box(20.7 * k, y, 0.797, 0.275, 2.62, 1.216, m.steel, 0.078)
  box(0, -29.87, 0.15, 14.45, 2.4, 0.213, 0x975527, 0.086)
  let canvas = document.createElement('canvas')
  canvas.width = 240
  canvas.height = 320
  let map = new T.CanvasTexture(canvas)
  map.colorSpace = T.SRGBColorSpace
  map.magFilter = T.NearestFilter
  map.anisotropy = 4
  f.obj(g, new T.PlaneGeometry(36.72, 48.96), new T.MeshBasicMaterial({ map }), 0, -1.9, 2.071)
  let glass = new T.MeshStandardMaterial({
    color: 0x142833,
    roughness: 0.113,
    metalness: 0.43,
    envMapIntensity: 0.62,
    transparent: true,
    opacity: 0.065,
    depthWrite: false,
  })
  f.obj(g, new T.PlaneGeometry(39.81, 54.5), glass, 0, -1.38, 2.104).userData.skip = true
  d.tft = { map, canvas }
  // Shrouded rear connector opens toward the bottom edge.
  for (let z of [-1.997, -5.768]) box(0, -31.08, z, 14.77, 5.611, 0.655, 0xe8e2d4, 0.09)
  for (let x of [-7.05, 7.05]) box(x, -31.08, -3.82, 0.695, 5.611, 3.835, 0xe8e2d4, 0.09)
  box(0, -28.761, -3.824, 14.385, 0.971, 3.72, 0xc6bfb2)
  for (let i = 0; i < 8; i++) {
    let x = (i - 3.5) * 1.5
    box(x, -30.975, -3.879, 0.396, 3.689, 0.424, m.gold, 0.048)
    box(x, -27.62, -1.789, 0.61, 1.978, 0.35, m.tin, 0.067)
  }
  let rear = group(g, 0, 0, -1.61)
  rear.rotation.x = Math.PI
  for (let i = 0; i < 5; i++) smd(f, rear, -11 + i * 2.57, 24, 0, 1)
  contact(f, parent, 1.35, -34.4, 0.117, 45, 72, 0.093, 0.61)
}
export function legacyStack(f, d, n, h) {
  socket(f, d.g, n)
  let plug = (d.plug = group(d.g))
  header(f, plug, n)
  return group(plug, 0, 1.4 - h / 2, 8.75)
}
export function mount(f, d, p) {
  let g = d.g,
    n = p.pins.length,
    t = p.shape
  let order = p.order.map((n) => p.pins.find((q) => q.num === n)).filter(Boolean)
  if (order.length > 1) {
    let a = order[0],
      b = order.at(-1)
    g.rotation.z = Math.atan2(b.y - a.y, b.x - a.x) + (t === 'TFT' ? Math.PI : 0)
  }
  socket(f, g, n)
  if (t !== 'PORT') {
    let plug = (d.plug = group(g))
    header(f, plug, n)
    if (t === 'STM_A') {
      blue(f, plug)
      contact(f, plug, 0.92, 6.11, 0.108, 54, 24, 0.087, 0.52)
    }
    if (t === 'TFT') display(f, plug, d)
  }
  return Object.assign(d, { w: n * pitch + 0.51, h: 2.41, height: t === 'PORT' ? 8.51 : 15 })
}
