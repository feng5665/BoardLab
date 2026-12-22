// SPDX-License-Identifier: MIT
import { tent, batch, contact, joint } from './finish.mjs'
import { drawDisplay } from './devices.mjs'
import * as T from 'three'
import { Factory, rad } from './parts.mjs'

export class Viewer {
  constructor(el, act) {
    this.el = el
    this.act = act
    this.r = new T.WebGLRenderer({
      antialias: true,
      stencil: true,
      alpha: true,
      preserveDrawingBuffer: true,
    })
    this.r.setPixelRatio(Math.min(devicePixelRatio, 2))
    el.append(this.r.domElement)
    this.tent = tent(this.r)
    Object.assign(this.r.shadowMap, { enabled: true, type: T.PCFShadowMap, autoUpdate: false })
    this.camera = new T.OrthographicCamera(-1, 1, 1, -1, 0.1, 3000)
    this.ray = new T.Raycaster()
    new ResizeObserver(() => this.resize()).observe(el)
    this.events()
  }
  load(board) {
    if (this.scene) {
      this.scene.traverse((o) => {
        o.shadow?.dispose()
        o.geometry?.dispose()
        o.material?.map?.dispose()
        o.material?.bumpMap?.dispose()
        o.material?.dispose()
      })
    }
    this.b = board
    this.f = new Factory()
    this.bodies = {}
    this.targets = []
    this.selected = ''
    this.net = ''
    let f = this.f,
      s = (this.scene = new T.Scene()),
      b = this.b,
      t = b.thick
    s.environment = this.tent.texture
    s.environmentIntensity = 0.55
    for (let m of Object.values(f.m)) m.envMap = this.tent.texture
    s.add(new T.HemisphereLight(0xf8faff, 0xe7edf2, 0.51))
    for (let [x, y, z, k] of [
      [-31, 43, 100, 1.75],
      [60, -60, 35, 0.45],
      [-40, 60, -90, 1.86],
    ]) {
      let l = new T.DirectionalLight(0xfffaf4, k)
      l.position.set(x, y, z)
      s.add(l)
      if (z === 100) {
        let half = Math.max(90, Math.hypot(b.w, b.h) * 0.53)
        l.position
          .set(x, y, z)
          .normalize()
          .multiplyScalar(half * 2)
        l.castShadow = true
        l.shadow.mapSize.set(2048, 2048)
        Object.assign(l.shadow.camera, {
          left: -half,
          right: half,
          bottom: -half,
          top: half,
          near: 1,
          far: half * 4,
        })
        l.shadow.camera.updateProjectionMatrix()
        Object.assign(l.shadow, { normalBias: 0.073, bias: -0.00024, radius: 5.35, intensity: 0.65 })
      }
    }
    let g = (this.base = new T.Group())
    s.add(g)
    g.position.set(-b.cx, -b.cy, 0)
    let assembly = (this.assembly = new T.Group())
    g.add(assembly)
    assembly.userData.t = t
    let shape = new T.Shape(),
      x = b.cx - b.w / 2,
      y = b.cy - b.h / 2,
      u = x + b.w,
      v = y + b.h,
      r = b.radius || 0
    if (b.edge.length >= 3 && !b.bbox && !r) {
      shape.moveTo(...b.edge[0])
      b.edge.slice(1).forEach((p) => shape.lineTo(...p))
    } else if (r) {
      shape.moveTo(x + r, y)
      shape.lineTo(u - r, y)
      shape.absarc(u - r, y + r, r, -Math.PI / 2, 0)
      shape.lineTo(u, v - r)
      shape.absarc(u - r, v - r, r, 0, Math.PI / 2)
      shape.lineTo(x + r, v)
      shape.absarc(x + r, v - r, r, Math.PI / 2, Math.PI)
      shape.lineTo(x, y + r)
      shape.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5)
    } else {
      shape.moveTo(x + r, y)
      shape.lineTo(u - r, y)
      shape.quadraticCurveTo(u, y, u, y + r)
      shape.lineTo(u, v - r)
      shape.quadraticCurveTo(u, v, u - r, v)
      shape.lineTo(x + r, v)
      shape.quadraticCurveTo(x, v, x, v - r)
      shape.lineTo(x, y + r)
      shape.quadraticCurveTo(x, y, x + r, y)
    }
    this.pinPositions = []
    let holes = new Set()
    for (let q of b.pads) {
      let { x, y, hole: h, w } = q,
        key = x.toFixed(4) + ',' + y.toFixed(4)
      if (h && !holes.has(key)) {
        holes.add(key)
        let path = new T.Path()
        path.absarc(x, y, h / 2, 0, Math.PI * 2, true)
        shape.holes.push(path)
        if (q.plated) {
          let m = f.m.copper
          m.side = T.DoubleSide
          f.obj(
            g,
            new T.CylinderGeometry(h / 2 - 0.006, h / 2 - 0.006, t + 0.084, 28, 1, true).rotateX(
              Math.PI / 2,
            ),
            m,
            x,
            y,
            -t / 2,
          )
        }
      }
      for (let d of [1, -1]) {
        if (!h && q.layer === (d > 0 ? 2 : 1)) continue
        if (!q.plated && h) continue
        let z = d > 0 ? 0.049 : -t - 0.049
        let geo
        if (q.rect) {
          let pad = new T.Shape()
          pad.moveTo(-w / 2, -q.h / 2)
          pad.lineTo(w / 2, -q.h / 2)
          pad.lineTo(w / 2, q.h / 2)
          pad.lineTo(-w / 2, q.h / 2)
          if (h) {
            let cut = new T.Path()
            cut.absarc(0, 0, h / 2, 0, Math.PI * 2, true)
            pad.holes.push(cut)
          }
          geo = new T.ShapeGeometry(pad)
        } else
          geo = f.cached(
            'pad' + [h, w],
            () => new T.RingGeometry(h / 2, Math.max(h / 2 + 0.01, w / 2), 28),
          )
        let pad = f.obj(g, geo, q.via ? f.m.via : f.m.gold, x, y, z)
        pad.rotation.z = rad(q.angle || 0)
        pad.material.side = T.DoubleSide
        pad.userData.pad = q
        this.targets.push(pad)
        if (q.ref) this.pinPositions.push({ q, point: new T.Vector3(x - b.cx, y - b.cy, z), d })
      }
      if (q.ref && h && q.plated) {
        let part = b.parts.find((p) => p.ref === q.ref),
          bot = part?.bottom
        let sq =
            /SOCKET|FEMALE/.test(part?.fp) ||
            ['IMU', 'OLED', 'LCD', 'STM_A', 'STM_B', 'TFT'].includes(part?.shape),
          sw = part?.shape === 'SW'
        let r = sq ? 0.319 : sw ? 0.292 : Math.min(0.236, h * 0.29),
          depth = sq ? 1.04 : sw ? 1.24 : 1.45
        let z = bot ? (depth - t - 0.24) / 2 : (0.24 - t - depth) / 2,
          len = t + depth + 0.24
        let pin =
          sq || sw
            ? f.box(assembly, x, y, z, sw ? 0.287 : r * 2, sw ? 0.707 : r * 2, len, f.m.steel, 0.036)
            : f.cyl(assembly, x, y, z, r, len, f.m.steel)
        pin.rotation.z = rad(part?.angle || 0)
        pin.userData.pad = q
        this.targets.push(pin)
        let bead = joint(
          f,
          assembly,
          x,
          y,
          bot ? 0.051 : -t - 0.051,
          w * 0.462,
          sq ? 0.373 : r,
          0.72 + 0.094 * Math.sin(x * 19 + y * 61),
          bot ? 1 : -1,
        )
        bead.userData.pad = q
        this.targets.push(bead)
      }
    }
    let core = new T.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false, curveSegments: 7 })
    this.core = f.obj(g, core, f.m.mask, 0, 0, -t)
    let wall = core.groups.find((o) => o.materialIndex === 1)
    if (wall) {
      let rim = core.clone()
      rim.setDrawRange(wall.start, wall.count)
      core.setDrawRange(0, wall.start)
      f.obj(g, rim, f.m.fr, 0, 0, -t)
    }
    this.fills = []
    for (let zone of b.zones || []) {
      let poly = new T.Shape(zone.rings[0].map(([x, y]) => new T.Vector2(x, y)))
      for (let h of zone.rings.slice(1))
        poly.holes.push(new T.Path(h.map(([x, y]) => new T.Vector2(x, y))))
      let mesh = f.obj(
        g,
        new T.ShapeGeometry(poly),
        f.m.plane,
        0,
        0,
        zone.layer === 2 ? -t - 0.009 : 0.009,
      )
      mesh.material.side = T.DoubleSide
      this.fills.push(mesh)
    }
    this.traces = []
    let byNet = new Map()
    for (let l of b.lines) {
      let z = l.layer === 1 ? 0.02 : -t - 0.02,
        len = Math.hypot(l.u - l.x, l.v - l.y)
      if (!byNet.has(l.net)) {
        let set = new T.Group()
        g.add(set)
        byNet.set(l.net, set)
        this.traces.push({ l, set, mat: f.m.trace })
      }
      let set = byNet.get(l.net)
      let mesh = f.box(set, (l.x + l.u) / 2, (l.y + l.v) / 2, z, len, l.w, 0.034, f.m.trace, 0.016)
      mesh.rotation.z = Math.atan2(l.v - l.y, l.u - l.x)
      for (let [a, b] of [
        [l.x, l.y],
        [l.u, l.v],
      ])
        f.cyl(set, a, b, z, l.w / 2, 0.033, f.m.trace)
    }
    for (let set of byNet.values()) batch(set)
    for (let p of b.parts) {
      let obj = f.body(assembly, p)
      batch(obj.g)
      this.bodies[p.ref] = obj
      if ((p.glb || p.cad) && !obj.cap && !obj.lights.length && !obj.screen && !obj.plug)
        this.custom(obj, p, b)
      obj.g.traverse((o) => {
        if (o.isMesh && !o.userData.skip && !(obj.cap && o.material.map)) {
          o.userData.ref = p.ref
          this.targets.push(o)
        }
      })
    }
    this.decals = () => {
      for (let side of [1, -1]) {
        let canvas = document.createElement('canvas'),
          k = Math.min(36, 4096 / Math.max(b.w, b.h))
        canvas.width = b.w * k
        canvas.height = b.h * k
        let c = canvas.getContext('2d')
        c.scale(k, -k)
        c.translate(-x, -v)
        c.lineJoin = c.lineCap = 'round'
        c.strokeStyle = c.fillStyle = '#163d49'
        for (let l of b.silk.filter((l) => l.layer === (side > 0 ? 3 : 4))) {
          c.lineWidth = l.w
          if (l.pts?.length) {
            c.beginPath()
            for (let p of l.pts) c.lineTo(...p)
            l.fill ? c.fill() : c.stroke()
          }
          if (l.text) {
            c.save()
            c.translate(l.x, l.y)
            c.rotate(rad(l.angle || 0))
            c.scale(side, -1)
            c.textAlign = l.origin?.includes('LEFT')
              ? 'left'
              : l.origin?.includes('RIGHT')
                ? 'right'
                : 'center'
            c.textBaseline = l.origin?.includes('BOTTOM') ? 'bottom' : 'middle'
            c.font = 'bold ' + l.size * 1.14 + 'px Arial, Microsoft YaHei'
            c.fillText(l.text, 0, 0)
            c.restore()
          }
        }
        let tex = new T.CanvasTexture(canvas)
        tex.colorSpace = T.SRGBColorSpace
        tex.anisotropy = 8
        f.obj(
          g,
          new T.PlaneGeometry(b.w, b.h),
          new T.MeshBasicMaterial({
            map: tex,
            transparent: true,
            side: side > 0 ? T.FrontSide : T.BackSide,
            depthWrite: false,
          }),
          b.cx,
          b.cy,
          side > 0 ? 0.065 : -t - 0.065,
        )
      }
    }
    // Textures upload lazily. Each decal owns a separate backing surface.
    this.decals()
    this.shadowPlanes = []
    for (let p of b.parts) {
      let { w, h } = this.bodies[p.ref]
      let obj = this.bodies[p.ref]
      let mesh = contact(
        f,
        assembly,
        p.x + 0.24,
        p.y - 0.32,
        p.bottom ? -t - 0.09 : 0.09,
        w + 0.55,
        h + 0.49,
        0.162,
        0.624,
      )
      mesh.rotation.z = obj.g.rotation.z
      if (p.bottom) mesh.rotation.x = Math.PI
      this.shadowPlanes.push(mesh)
    }
    // Stencil clips blurred contact footprints at the substrate edge and drills.
    Object.assign(this.core.material, {
      stencilWrite: true,
      stencilRef: 1,
      stencilZPass: T.ReplaceStencilOp,
    })
    this.core.renderOrder = -1
    g.traverse((o) => {
      if (!o.isMesh) return
      if (o.userData.skip && o.material.map && Math.abs(o.position.z) < 0.15) {
        Object.assign(o.material, {
          stencilWrite: true,
          stencilRef: 1,
          stencilFunc: T.EqualStencilFunc,
          stencilWriteMask: 0,
        })
      }
      if (o.material.isMeshStandardMaterial && !o.userData.skip) o.receiveShadow = true
    })
    assembly.traverse((o) => {
      if (o.isMesh && !o.material.transparent && !o.material.map && !o.userData.pad) o.castShadow = true
    })
    this.r.shadowMap.needsUpdate = true
    this.markers = new T.Group()
    g.add(this.markers)
    this.ring = f.obj(
      g,
      new T.RingGeometry(0.93, 1, 64),
      new T.MeshBasicMaterial({
        color: 0xffc22b,
        side: T.DoubleSide,
        depthTest: false,
        transparent: true,
      }),
      0,
      0,
      0,
    )
    this.ring.renderOrder = 4
    this.ring.visible = false
    this.view('home', true)
    this.resize()
  }
  async custom(o, p, b) {
    try {
      const { parseGLB, loadCad } = await import('./external.mjs')
      let model = p.glb ? await parseGLB(p.glb, p.glbw, p.glba) :
        await loadCad(p.cad, p)
      if (b !== this.b) return
      this.targets = this.targets.filter((m) => m.userData.ref !== p.ref)
      o.g.clear()
      if (!p.glb) {
        o.g.rotation.set(0, p.bottom ? Math.PI : 0, rad(p.angle), 'ZYX')
        const size = new T.Box3().setFromObject(model).getSize(new T.Vector3())
        Object.assign(o, { w: size.x, h: size.y, height: size.z })
      }
      o.g.add(model)
      model.traverse((m) => {
        if (m.isMesh) {
          m.userData.ref = p.ref
          this.targets.push(m)
        }
      })
      this.r.shadowMap.needsUpdate = true
      if (this.selected === p.ref) this.select(this.selected, this.net)
      this.dirty = true
    } catch (err) {
      if (b !== this.b) return
      b.notes.push(p.ref + ' 三维模型未能加载，沿用参数外形')
      this.act.error(err.message)
    }
  }
  view(kind, instant = false) {
    if (['chip', 'screen', 'joint', 'rear', 'buttons'].includes(kind)) {
      let target =
        kind === 'joint'
          ? this.b.pads.find((q) => q.hole)
          : this.b.parts.find(
              (p) => p.shape === { chip: 'STM_A', screen: 'TFT', rear: 'TFT', buttons: 'SW' }[kind],
            )
      if (!target) return this.act.error('未找到对应器件或焊点')
      let { x, y } = target,
        z = kind === 'joint' ? -this.b.thick : target.height || 5
      let yaw = kind === 'joint' ? Math.PI : 0.16,
        pitch = kind === 'rear' ? 1.42 : 0.42
      let zoom = Math.min(
        5,
        Math.max(
          1,
          Math.min(this.b.w, this.b.h) /
            { chip: 50, screen: 65, rear: 48, buttons: 16, joint: 12 }[kind],
        ),
      )
      let X = x - this.b.cx,
        Y = y - this.b.cy
      this.tween = null
      this.ax = yaw
      this.ay = pitch
      this.zoom = zoom
      this.panX = X * Math.cos(yaw) - z * Math.sin(yaw)
      this.panY = Y * Math.cos(pitch) + (X * Math.sin(yaw) + z * Math.cos(yaw)) * Math.sin(pitch)
      this.resize()
      return
    }
    let [a, b] =
      kind === 'back'
        ? [Math.PI, 0]
        : kind === 'front'
          ? [0, 0]
          : kind === 'side'
            ? [0.46, 1.07]
            : [-0.13, 0.45]
    this.zoom = 1
    this.panX = this.panY = 0
    if (instant) {
      this.ax = a
      this.ay = b
      this.tween = null
    } else this.tween = { a, b, x: this.ax, y: this.ay, time: performance.now() }
    this.resize()
  }
  resize() {
    if (!this.b) return
    let w = this.el.clientWidth || 1,
      h = this.el.clientHeight || 1
    this.r.setSize(w, h)
    this.scale = Math.min(w / (this.b.w * 1.17), h / (this.b.h * 1.22 + 5)) * this.zoom
    let hw = w / 2 / this.scale,
      hh = h / 2 / this.scale
    Object.assign(this.camera, { left: -hw, right: hw, top: hh, bottom: -hh })
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }
  modes(bare, ghost) {
    this.r.shadowMap.needsUpdate = true
    this.assembly.visible = !bare
    this.fills.forEach((o) => (o.visible = !ghost))
    this.shadowPlanes.forEach((o) => (o.visible = !ghost))
    this.core.material.transparent = ghost
    this.core.material.opacity = ghost ? 0.37 : 1
    this.core.material.depthWrite = !ghost
    this.assembly.traverse((o) => {
      if (o.material && !o.material.map && !o.userData.skip) {
        o.material.transparent = ghost
        o.material.opacity = ghost ? 0.32 : 1
        o.material.depthWrite = !ghost
      }
    })
    this.dirty = true
  }
  select(ref, net) {
    this.selected = ref
    this.net = net
    let p = this.b.parts.find((p) => p.ref === ref)
    this.ring.visible = !!p
    if (p) {
      let o = this.bodies[ref]
      this.ring.rotation.z = rad(p.angle)
      this.ring.scale.set(o.w * 0.6 + 0.65, o.h * 0.6 + 0.65, 1)
      this.ring.position.set(p.x, p.y, p.bottom ? -this.b.thick - 0.18 : 0.18)
    }
    for (let { l, set, mat } of this.traces) {
      let col = net && net === l.net ? this.f.material(0xffbe18) : mat
      for (let o of set.children) o.material = col
    }
    this.dirty = true
  }
  mark(probes) {
    this.markers.clear()
    for (let [i, k] of probes.entries()) {
      let q = this.b.pads.find((q) => q.key === k)
      if (!q) continue
      for (let d of [1, -1]) {
        let o = this.f.obj(
          this.markers,
          this.f.cached('ring', () => new T.RingGeometry(1, 1.39, 24)),
          this.f.material([0xff4534, 0x323640, 0x00e4f4, 0xffb845][i]),
          q.x,
          q.y,
          d > 0 ? 0.25 : -this.b.thick - 0.25,
        )
        o.material.side = T.DoubleSide
      }
    }
    this.dirty = true
  }
  render(sim, pressed, now = performance.now()) {
    if (!this.b) return
    if (this.tween) {
      let { a, b, x, y, time } = this.tween,
        t = Math.min(1, Math.max(0, (now - time) / 650)),
        f = t * t * (3 - 2 * t)
      this.ax = x + (a - x) * f
      this.ay = y + (b - y) * f
      this.dirty = true
      if (t >= 1) this.tween = null
    }
    for (let [ref, o] of Object.entries(this.bodies)) {
      if (o.screen) {
        let d = sim?.mcu?.devices.find((d) => d.ref === ref)?.model
        if (o.screen.change !== d?.rev || o.screen.model !== d || !o.screen.ready) {
          drawDisplay(o.screen.canvas, d)
          o.screen.map.needsUpdate = true
          this.dirty = true
          Object.assign(o.screen, { ready: true, change: d?.rev, model: d })
        }
      }
      if (o.cap) {
        let z = pressed.has(ref) ? 0.33 * -1 : 0
        if (o.cap.position.z !== z) {
          this.r.shadowMap.needsUpdate = true
          let diff = z - o.cap.position.z
          o.cap.position.z += Math.abs(diff) < 0.012 ? diff : diff * 0.49
          this.dirty = true
        }
      }
      if (o.lights.length) {
        let arr = sim?.lamps(ref) || []
        o.lights.forEach((m, i) => {
          let current = Math.min(1, Math.max(0, Math.round((arr[i] || 0) * 10000) / 100))
          if (current !== m.userData.level) {
            m.userData.level = current
            m.emissiveIntensity = current * 2.1
            m.color.set(current > 0.025 ? 0xff3517 : 0x3d292b)
            this.dirty = true
          }
        })
      }
    }
    if (!this.dirty) return
    let c = this.camera,
      rot = new T.Euler(this.ay, this.ax, 0, 'YXZ')
    c.quaternion.setFromEuler(rot)
    c.position.set(this.panX, this.panY, 550).applyQuaternion(c.quaternion)
    c.updateMatrixWorld()
    this.r.render(this.scene, c)
    this.dirty = false
  }
  project(x, y, z) {
    let p = new T.Vector3(x - this.b.cx, y - this.b.cy, z).project(this.camera),
      r = this.el.getBoundingClientRect()
    return [r.x + ((p.x + 1) * r.width) / 2, r.y + ((1 - p.y) * r.height) / 2]
  }
  hit(e) {
    let r = this.el.getBoundingClientRect()
    this.ray.setFromCamera(
      { x: ((e.clientX - r.x) / r.width) * 2 - 1, y: 1 - ((e.clientY - r.y) / r.height) * 2 },
      this.camera,
    )
    let probe = this.act.mode()
    if (probe) {
      let min = Infinity,
        nearest
      for (let { point, q, d } of this.pinPositions) {
        if (d * this.camera.position.z < 0) continue
        let [x, y] = this.project(q.x, q.y, point.z),
          dist = Math.hypot(e.clientX - x, e.clientY - y)
        if (dist < min && dist < Math.max(9, q.w * this.scale * 0.68)) {
          nearest = q
          min = dist
        }
      }
      if (nearest) return { pad: nearest, ref: nearest.ref }
    }
    let hit = this.ray
      .intersectObjects(this.targets, false)
      .find(
        (o) => (this.assembly.visible || o.object.parent === this.base) && !o.object.userData.removed,
      )
    let info = hit?.object.userData || {}
    return {
      ref: info.ref || info.pad?.ref,
      pad: info.pad,
      button: !!info.ref && hit.object.parent === this.bodies[info.ref]?.cap,
    }
  }
  events() {
    let el = this.r.domElement,
      drag = null,
      keys = new Map()
    el.oncontextmenu = (e) => e.preventDefault()
    el.onwheel = (e) => {
      e.preventDefault()
      let old = this.scale,
        r = el.getBoundingClientRect()
      this.zoom = Math.max(0.38, Math.min(7, this.zoom * Math.exp(-e.deltaY * 0.001)))
      this.resize()
      this.panX += (e.clientX - r.left - r.width / 2) * (1 / old - 1 / this.scale)
      this.panY -= (e.clientY - r.top - r.height / 2) * (1 / old - 1 / this.scale)
    }
    el.onpointerdown = (e) => {
      if (!this.b) return
      el.setPointerCapture(e.pointerId)
      let hit = this.hit(e)
      if (e.button === 0 && this.act.mode() && hit.pad) {
        this.act.measure(hit.pad)
        return
      }
      if (e.button === 0 && this.assembly.visible && !this.act.mode() && hit.button) {
        keys.set(e.pointerId, hit.ref)
        this.act.press(hit.ref, true)
        return
      }
      drag = { x: e.clientX, y: e.clientY, hit, pan: e.button !== 0 || e.shiftKey, moved: 0 }
    }
    el.onpointermove = (e) => {
      if (!this.b) return
      if (!drag) {
        if (!keys.size) {
          let h = this.hit(e)
          el.style.cursor = h.ref ? 'pointer' : 'grab'
          this.act.hover(h)
        }
        return
      }
      let dx = e.clientX - drag.x,
        dy = e.clientY - drag.y
      drag.x = e.clientX
      drag.y = e.clientY
      drag.moved += Math.hypot(dx, dy)
      this.tween = null
      if (drag.pan) {
        this.panX -= dx / this.scale
        this.panY += dy / this.scale
      } else {
        this.ax -= dx * 0.008
        this.ay = Math.min(1.53, Math.max(-1.53, this.ay - dy * 0.008))
      }
      this.dirty = true
    }
    el.onpointerup =
      el.onpointercancel =
      el.onlostpointercapture =
        (e) => {
          if (keys.has(e.pointerId)) {
            this.act.press(keys.get(e.pointerId), false)
            keys.delete(e.pointerId)
          }
          if (drag && drag.moved < 4 && !drag.pan && e.type === 'pointerup') this.act.pick(drag.hit)
          drag = null
        }
  }
}
