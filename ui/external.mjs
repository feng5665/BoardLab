// SPDX-License-Identifier: MIT
import * as T from 'three'
import { GLTFLoader } from './GLTFLoader.js'
import { fitFootprint } from './library.mjs'
const meshCache = new Map()
export async function localRequest(route, op, id, body, extra = {}) {
  const query = new URLSearchParams({ op, id, ...extra })
  const res = await fetch('/' + route + '?' + query, {
    method: 'POST', body, headers: { 'X-BoardLab': '1' }, keepalive: op === 'stop',
  })
  if (!res.ok) throw Error(await res.text())
  return res.json()
}
export function orientCad(model, pose = {}) {
  const { cadAngle = 0, cadTilt = 0, cadRoll = 0, cadX = 0, cadY = 0, cadZ = 0 } = pose
  const fit = fitFootprint(pose)
  const deg = Math.PI / 180
  model.scale.setScalar(pose.cadScale > 0 && pose.cadScale <= 1000 ? pose.cadScale : 1)
  model.position.set(0, 0, 0)
  model.rotation.set(cadTilt * deg, cadRoll * deg, (cadAngle + (fit?.angle || 0)) * deg, 'ZYX')
  const bounds = new T.Box3().setFromObject(model)
  const center = bounds.getCenter(new T.Vector3())
  if (bounds.isEmpty() || !Number.isFinite(center.length())) throw Error('模型没有可用几何')
  model.position.set((fit?.x ?? -center.x) + cadX, (fit?.y ?? -center.y) + cadY,
    (fit ? 0 : -bounds.min.z) + cadZ)
  return model
}
export async function loadCad(id, pose) {
  if (!meshCache.has(id)) {
    if (meshCache.size >= 6) meshCache.delete(meshCache.keys().next().value)
    meshCache.set(id, localRequest('catalog', 'mesh', id).catch((e) => {
      meshCache.delete(id)
      throw e
    }))
  }
  const data = await meshCache.get(id)
  const model = new T.Group()
  for (const item of data) {
    if (!item.positions.length || !item.indices.length) continue
    let geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.Float32BufferAttribute(item.positions, 3))
    geo.setIndex(item.indices)
    const colors = new Float32Array(item.positions.length)
    const base = item.color || [0.35, 0.45, 0.52]
    for (let i = 0; i < colors.length; i += 3) colors.set(base, i)
    for (const [start, end, rgb] of item.faces || [])
      for (let i = start * 3; i < (end + 1) * 3; i++) colors.set(rgb, item.indices[i] * 3)
    geo.setAttribute('color', new T.BufferAttribute(colors, 3))
    geo.computeVertexNormals()
    const mesh = new T.Mesh(geo, new T.MeshStandardMaterial({
      vertexColors: true, side: T.DoubleSide, roughness: 0.55, metalness: 0.12, flatShading: /\.3ds$/i.test(id),
    }))
    mesh.castShadow = mesh.receiveShadow = true
    model.add(mesh)
  }
  return orientCad(model, pose)
}
export async function parseGLB(base64, width, angle) {
  if (!(width > 0 && width <= 500)) throw Error('请指定模型宽度 0 至 500 mm')
  const manager = new T.LoadingManager()
  manager.setURLModifier((s) => {
    if (!/^(blob:|data:)/.test(s)) throw Error('GLB 必须自含资源')
    return s
  })
  const bytes = Uint8Array.from(atob(base64), (s) => s.charCodeAt(0))
  if (String.fromCharCode(...bytes.slice(0, 4)) !== 'glTF') throw Error('无效 GLB')
  let asset = await new GLTFLoader(manager).parseAsync(bytes.buffer, '')
  let shape = new T.Group()
  shape.add(asset.scene)
  shape.rotation.x = Math.PI / 2
  let bounds = new T.Box3().setFromObject(shape),
    size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3())
  if (!(size.x > 0)) throw Error('模型无几何体')
  let k = width / size.x
  shape.scale.setScalar(k)
  shape.position.set(-center.x * k, -center.y * k, -bounds.min.z * k)
  let wrap = new T.Group()
  wrap.rotation.z = (angle * Math.PI) / 180
  wrap.add(shape)
  return wrap
}
