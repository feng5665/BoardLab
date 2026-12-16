// SPDX-License-Identifier: MIT
import * as T from 'three'
import { mergeGeometries } from './BufferGeometryUtils.js'
// Analytic photographic tent in linear radiance. Fixed in world space.
export function tent(renderer) {
  const w = 512,
    h = 256,
    data = new Float32Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    let a = ((i % w) / w - 0.5) * Math.PI * 2,
      b = (Math.floor(i / w) / h - 0.5) * Math.PI
    let x = Math.cos(a) * Math.cos(b),
      y = Math.sin(b),
      z = Math.sin(a) * Math.cos(b)
    let lum = 0.045 + 0.23 * Math.max(y, 0) + 0.08 * Math.abs(z)
    if (y > 0.58 && Math.abs(x) < 0.63) lum = 2.4
    if (x < -0.5 && Math.abs(y - 0.17) < 0.24) lum = 4.6
    if (x > 0.52 && Math.abs(y + 0.22) < 0.09) lum = 3.2
    if (y < -0.48 && Math.abs(z) > 0.46) lum = 0.98
    if (Math.abs(z) > 0.86 && x > -0.45 && x < -0.18) lum = 1.4
    data.set([lum * 0.96, lum, lum * 1.055, 1], 4 * i)
  }
  let t = new T.DataTexture(data, w, h, T.RGBAFormat, T.FloatType)
  t.mapping = T.EquirectangularReflectionMapping
  t.needsUpdate = true
  let gen = new T.PMREMGenerator(renderer),
    map = gen.fromEquirectangular(t)
  gen.dispose()
  t.dispose()
  return map
}
export function finishes(f) {
  let mat = (color, roughness, metalness = 0, envMapIntensity = 0.65) =>
    new T.MeshStandardMaterial({ color, roughness, metalness, envMapIntensity })
  let m = {
    tin: mat(0xcccecd, 0.258, 0.92, 0.82),
    steel: mat(0xa8adae, 0.41, 0.89, 0.645),
    nickel: mat(0x969996, 0.39, 0.8),
    gold: mat(0xe5b258, 0.275, 0.86, 1.08),
    copper: mat(0xb87139, 0.36, 0.75),
    case: mat(0x23262a, 0.65),
    epoxy: mat(0x303234, 0.74),
    well: mat(0x0c0d0e, 0.86),
    rim: mat(0x393b3d, 0.48),
    ceramic: mat(0xb79370, 0.63),
    glass: mat(0x1a2228, 0.21, 0.22, 0.35),
    fr: mat(0xc4b384, 0.78),
    blue: mat(0x0b4284, 0.55),
    tft: mat(0x0b5270, 0.54),
    mask: mat(0x9ddac7, 0.55),
    plane: mat(0x6cbda9, 0.496),
    trace: mat(0x298773, 0.49),
    via: mat(0x266b8d, 0.42, 0.25),
  }
  // Deterministic, mipmapped surface grain. Coordinates in mm on the Shape/Extrude surfaces.
  let buffer = new Uint8Array(256 * 256),
    seed = 711
  for (let i = 0; i < buffer.length; i++) {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    buffer[i] = 118 + (seed >>> 28) + Math.round(2 * Math.cos(i * 1.57))
  }
  let grain = new T.DataTexture(buffer, 256, 256, T.RedFormat)
  grain.wrapS = grain.wrapT = T.RepeatWrapping
  grain.repeat.set(0.08, 0.08)
  grain.minFilter = T.LinearMipMapLinearFilter
  grain.magFilter = T.LinearFilter
  grain.generateMipmaps = true
  grain.needsUpdate = true
  for (let key of ['plane', 'mask', 'tft', 'blue'])
    Object.assign(m[key], { bumpMap: grain, bumpScale: 0.049 })
  for (let key of ['plane', 'mask', 'blue', 'tft', 'trace']) {
    m[key].envMapIntensity = 0.26
  }
  // Soft shoulder for highlights on reflective metal only. Preserve GRAM RGB.
  for (let key of ['steel', 'nickel', 'tin', 'gold']) {
    m[key].onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `
    vec3 excess=max(outgoingLight-vec3(0.46),vec3(0.0));
    outgoingLight-=excess*excess/(excess+vec3(0.53));
    #include <opaque_fragment>`,
      )
    }
  }
  return m
}
// Only static meshes with the same parent, material and picking role are combined.
export function batch(g) {
  let sets = new Map()
  for (let o of g.children) {
    if (o.isGroup) {
      batch(o)
      continue
    }
    if (!o.isMesh || o.material.map || o.material.transparent || o.userData.pad || o.userData.skip)
      continue
    if (!sets.has(o.material)) sets.set(o.material, [])
    sets.get(o.material).push(o)
  }
  for (let [m, items] of sets) {
    if (items.length < 3) continue
    let geo = mergeGeometries(
      items.map((o) => {
        o.updateMatrix()
        let a = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone()
        return a.applyMatrix4(o.matrix)
      }),
    )
    if (geo) {
      g.remove(...items)
      g.add(new T.Mesh(geo, m))
    }
  }
}
export function contact(f, g, x, y, z, w, h, blur = 0.18, opacity = 0.55) {
  let key = 'contact' + blur
  if (!f.geo.has(key)) {
    let c = document.createElement('canvas')
    c.width = c.height = 256
    let p = c.getContext('2d')
    p.filter = 'blur(' + blur * 124 + 'px)'
    p.fillStyle = '#061124'
    p.fillRect(64, 64, 128, 128)
    f.geo.set(key, new T.CanvasTexture(c))
  }
  let m = new T.MeshBasicMaterial({ map: f.geo.get(key), transparent: true, opacity, depthWrite: false })
  let o = f.obj(
    g,
    f.cached('shade', () => new T.PlaneGeometry(2, 2)),
    m,
    x,
    y,
    z,
  )
  o.scale.set(w, h, 1)
  o.userData.skip = true
  return o
}
export function turn(f, g, x, y, z, profile, mat, n = 28) {
  let geo = f.cached('turn' + n + ':' + profile, () =>
    new T.LatheGeometry(
      profile.map(([r, h]) => new T.Vector2(r, h)),
      n,
    ).rotateX(Math.PI / 2),
  )
  return f.obj(g, geo, mat, x, y, z)
}
export function joint(f, g, x, y, z, r, pin, depth, side = 1) {
  let o = turn(
    f,
    g,
    x,
    y,
    z,
    [
      [r * 0.98, 0],
      [r, 0.04],
      [r * 0.97, 0.1],
      [r * 0.83, 0.18],
      [r * 0.67, 0.26],
      [pin * 1.19, depth * 0.59],
      [pin * 1.06, depth * 0.85],
      [pin, depth],
      [0, depth],
    ],
    f.m.tin,
  )
  if (side < 0) o.rotation.x = Math.PI
  return o
}
export function lead(f, g, points, r = 0.19) {
  let curve = new T.CatmullRomCurve3(points.map((p) => new T.Vector3(...p)))
  return f.obj(g, new T.TubeGeometry(curve, 16, r, 10, false), f.m.tin, 0, 0, 0)
}
