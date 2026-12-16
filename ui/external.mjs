// SPDX-License-Identifier: MIT
import * as T from 'three'
import { GLTFLoader } from './GLTFLoader.js'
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
