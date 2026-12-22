// SPDX-License-Identifier: MIT
import fs from 'node:fs'
import path from 'node:path'
import { inflateSync, gzipSync } from 'node:zlib'
import { Worker, parentPort, workerData } from 'node:worker_threads'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./tools/catalog/', import.meta.url))
const normalize = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '')
function index(name) {
  const file = path.join(root, name + '.json')
  const pack = path.join(root, name + '.pack')
  if (!fs.existsSync(file) || !fs.existsSync(pack)) return new Map()
  try {
    const size = fs.statSync(pack).size
    const rows = Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')))
    if (rows.some(([,a]) => !Array.isArray(a) || !Number.isSafeInteger(a[0]) || a[0]<0 ||
        !Number.isSafeInteger(a[1]) || a[1]<=0 || a[0]+a[1]>size)) throw Error()
    return new Map(rows)
  } catch {
    console.warn('已跳过损坏的器件索引 '+name+'，请重新解压便携包')
    return new Map()
  }
}
function unpack(name, [offset, size], compressed = false) {
  const fd = fs.openSync(path.join(root, name + '.pack'), 'r')
  try {
    const buf = Buffer.alloc(size)
    if (fs.readSync(fd, buf, 0, size, offset) !== size) throw Error('模型库数据不完整')
    return compressed ? buf : inflateSync(buf, { maxOutputLength: 128 * 1024 * 1024 })
  } finally {
    fs.closeSync(fd)
  }
}
function localModels() {
  const models = new Map()
  function scan(dir, source, depth = 0) {
    if (!dir || !fs.existsSync(dir)) return
    let files
    try { files = fs.readdirSync(dir, { withFileTypes: true }) } catch { return }
    for (const f of files) {
      if (f.isSymbolicLink()) continue
      const file = path.join(dir, f.name)
      if (f.isDirectory() && depth < 3) scan(file, source + '/' + f.name, depth + 1)
      if (f.isFile() && /\.(stp|step|3ds)$/i.test(f.name)) models.set(source + ':' + f.name, file)
    }
  }
  const bases = [process.env.BOARDLAB_PROTEUS_DATA]
  for (const base of [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.ProgramData])
    if (base) for (const version of [8, 9])
      bases.push(path.join(base, 'Labcenter Electronics', 'Proteus ' + version + ' Professional', 'DATA'))
  const config = path.join(root, 'proteus.json')
  if (fs.existsSync(config)) {
    try {
      const { data } = JSON.parse(fs.readFileSync(config, 'utf8').replace(/^\uFEFF/, ''))
      if (typeof data === 'string') bases.push(data)
    } catch { console.warn('请检查 tools/catalog/proteus.json') }
  }
  for (const base of bases) if (base)
    for (const folder of ['MCAD', 'LIBRARY']) scan(path.join(base, folder), 'Proteus/' + folder)
  scan(path.join(root, '../models'), 'Local')
  return models
}

// Keep the connector designators from the Espressif DevKitC header tables.
// A carrier footprint numbered 1..N must provide its own physical pin order.
function header(first, left, right) {
  const pins = {}
  for (const [ref, names] of [[first, left], ['J3', right]])
    names.split(' ').forEach((name, i) => { pins[ref + '.' + (i + 1)] = name })
  return { pins }
}
function extraParts() {
  const entries = new Map([
    ['MCU_Module:ESP32-DevKitC-V4', header('J2',
      '3V3 EN IO36/VP IO39/VN IO34 IO35 IO32 IO33 IO25 IO26 IO27 IO14 IO12 GND IO13 IO9 IO10 IO11 5V',
      'GND IO23 IO22 IO1/TX IO3/RX IO21 GND IO19 IO18 IO5 IO17 IO16 IO4 IO0 IO2 IO15 IO8 IO7 IO6')],
    ['MCU_Module:ESP32-S3-DevKitC-1', header('J1',
      '3V3 3V3 EN IO4 IO5 IO6 IO7 IO15 IO16 IO17 IO18 IO8 IO3 IO46 IO9 IO10 IO11 IO12 IO13 IO14 5V GND',
      'GND IO43/TX IO44/RX IO1 IO2 IO42 IO41 IO40 IO39 IO38 IO37 IO36 IO35 IO0 IO45 IO48 IO47 IO21 IO20 IO19 GND GND')],
  ])
  const file = path.join(root, 'local.json')
  if (fs.existsSync(file)) {
    try {
      for (const [name, item] of Object.entries(JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')))) {
        const pins = item?.pins
        if (!name || name.includes(':') || !pins || typeof pins !== 'object' || Array.isArray(pins) ||
            !Object.keys(pins).length || Object.values(pins).some((v) => typeof v !== 'string')) continue
        entries.set('Local_Module:' + name, { pins, model: item.model })
      }
    } catch { console.warn('请检查 tools/catalog/local.json') }
  }
  return entries
}
export class Catalog {
  constructor() {
    this.symbols = index('symbols')
    this.footprints = index('footprints')
    this.lands = index('lands')
    this.meshes = index('meshes')
    this.models = index('models')
    for (const id of this.meshes.keys()) if (!this.models.has(id)) this.models.set(id,null)
    this.files = localModels()
    this.byFile = new Map()
    for (const id of this.files.keys()) {
      const key = normalize(path.parse(id.split(':')[1]).name)
      this.byFile.set(key, this.byFile.has(key) ? null : id)
    }
    this.extras = extraParts()
    for (const [id, entry] of this.extras) {
      if (!this.files.has(entry.model) && !this.models.has(entry.model)) entry.model = ''
      this.symbols.set(id, [0, 0, '', Object.keys(entry.pins).length])
    }
    this.matches = new Map()
    this.rows = []
    for (const [id, [, , fp, count]] of this.symbols) {
      const [group, name] = id.split(':')
      this.rows.push({ id, name, group, count, fp, model: this.extras.get(id)?.model || this.modelFor(fp) })
      let aliases = [normalize(name)]
      if (/^STM32.+[a-z]$/.test(name)) aliases.push(normalize(name.slice(0, -1)))
      for (const alias of aliases) {
        if (!this.matches.has(alias)) this.matches.set(alias, [])
        this.matches.get(alias).push(id)
      }
    }
    for (const id of [...this.models.keys(), ...this.files.keys()]) {
      const [group, name] = id.split(':')
      this.rows.push({ id, group, name, model: id })
    }
    this.placeable = this.rows.filter((r) => r.count && this.lands.has(r.fp))
    for (const [fp, [,,, count]] of this.lands) {
      const [group, name] = fp.split(':')
      this.placeable.push({ id: 'fp/' + fp, group, name, fp, count, model: this.modelFor(fp) })
    }
    this.stats = {
      lands: this.lands.size,
      symbols: this.symbols.size, indexed: this.symbols.size - this.extras.size,
      footprints: this.footprints.size, models: this.models.size, local: this.files.size,
      proteus: [...this.files.keys()].filter((k) => k.startsWith('Proteus/')).length,
      mcu: this.rows.filter((r) => r.count && r.group.startsWith('MCU_')).length,
      stm: this.rows.filter((r) => r.count && r.name.startsWith('STM32')).length,
      esp: this.rows.filter((r) => r.count && r.name.startsWith('ESP32')).length,
    }
  }
  modelFor(fp) {
    const model = this.footprints.get(fp)?.[2] || fp
    return this.models.has(model) ? model : ''
  }
  search(query = '', kind = 'all', offset = 0) {
    const q = normalize(query)
    const alias = q && this.match({ model: query, pins: [] })?.id
    const rows = (kind === 'place' ? this.placeable : this.rows).filter((r) => {
      if (kind === 'all' && !r.count && this.symbols.get(r.id)?.[2] === r.id) return false
      if (kind === 'pins' && !r.count) return false
      if (kind === 'mcu' && (!r.count || !/^(MCU_|RF_Module|Local_Module)/.test(r.group))) return false
      if (kind === 'models' && r.count) return false
      if (kind === 'proteus' && !r.group.startsWith('Proteus/')) return false
      return !q || r.id === alias || normalize(r.id).includes(q)
    })
    if (q) {
      const score = (r) => r.id === alias ? -1 : normalize(r.name) === q ? 0 : normalize(r.name).startsWith(q) ? 1 : 2
      rows.sort((a, b) => score(a) - score(b))
    }
    return { stats: this.stats, total: rows.length, rows: rows.slice(offset, offset + 48) }
  }
  pattern(id) {
    const symbol = !id.startsWith('fp/')
    const fp = symbol ? this.symbols.get(id)?.[2] : id.slice(3)
    if (!this.lands.has(fp)) throw Error('未找到封装，请运行 install-catalog.cmd --lands 后重启')
    const pattern = JSON.parse(unpack('lands', this.lands.get(fp)))
    const profile = symbol ? this.profile(id) : {
      id: 'Footprint:' + fp.split(':')[1], fp, model: this.modelFor(fp),
      pins: Object.fromEntries(pattern.pads.map(([num]) => [num, ''])),
    }
    if (profile.model && !profile.pads && this.footprints.has(fp))
      profile.pads = JSON.parse(unpack('footprints', this.footprints.get(fp)))
    return { profile, ...pattern }
  }
  profile(id) {
    if (this.extras.has(id)) return { id, ...this.extras.get(id) }
    const item = this.symbols.get(id)
    if (!item) throw Error('本机未安装此器件资料')
    const fp = item[2]
    const model = this.modelFor(fp)
    const pads = model && this.footprints.has(fp) ? JSON.parse(unpack('footprints', this.footprints.get(fp))) : undefined
    return { id, fp, model, pads, pins: JSON.parse(unpack('symbols', item)) }
  }
  match(p) {
    for (const text of [p.model, p.value, p.source3d, p.fp]) {
      if (!text || typeof text !== 'string') continue
      let key = normalize(text)
      if (key.length < 4) continue
      if (/^STM32/.test(key)) key = key.replace(/([TURYKVL])\d(?:TR)?$/, '$1')
      if (/^ESP32/.test(key)) key = key.replace(/(?:N|H)\d+(?:R\d+)?$/, '')
      if (/^ATMEGA328P[AMP]U$/.test(key)) key = key.slice(0, -1)
      if (/^ARDUINONANO(V3|V30)?$/.test(key)) key = 'ARDUINONANOV3X'
      if (key === 'ESP32WROOM' || key === 'ESPWROOM32') key = 'ESP32WROOM32'
      if (key === 'ESP32DEVKITC') key = 'ESP32DEVKITCV4'
      if (key === '24LC02B') key = '24LC02'
      if (key === 'ARDUINOUNO') key = 'ARDUINOUNOR3'
      if (key === 'ESP32') continue
      const ids = this.matches.get(key)
      if (!ids) continue
      const exact = ids.filter((id) => this.symbols.get(id)[3] === p.pins.length)
      const id = exact.length === 1 ? exact[0] : ids.length === 1 ? ids[0] : null
      if (id) return this.profile(id)
    }
  }
  enrich(board) {
    for (const p of board.parts) {
      const profile = this.match(p)
      if (profile) p.profile = profile
      if (profile?.model) continue
      for (const name of [p.source3d, p.fp]) {
        if (typeof name !== 'string') continue
        const key = normalize(name.replace(/\.(?:step|stp|3ds)$/i, ''))
        if (key.length >= 4 && this.byFile.get(key)) {
          p.localCad = this.byFile.get(key)
          break
        }
      }
    }
  }
  readModel(id) {
    if (this.models.get(id)) return unpack('models', this.models.get(id))
    const file = this.files.get(id)
    if (!file || !fs.lstatSync(file).isFile()) throw Error('未找到本机三维模型')
    if (fs.statSync(file).size > 64 * 1024 * 1024) throw Error('三维文件超过 64 MiB')
    return fs.readFileSync(file)
  }
}

// Legacy 3DS triangle objects. Texture references and external resources are ignored.
function triangles3ds(b) {
  const parts = []
  function chunks(at, end, target, depth) {
    if (depth > 12) throw Error('3DS 层数过多')
    while (at + 6 <= end) {
      const tag = b.readUInt16LE(at), stop = at + b.readUInt32LE(at + 2)
      at += 6
      if (stop > end || stop < at) throw Error('3DS 区块损坏')
      if (tag === 0x4000) {
        const zero = b.indexOf(0, at)
        if (zero < at || zero >= stop) throw Error('无效物件')
        const part = {}
        chunks(zero + 1, stop, part, depth + 1)
        if (part.positions?.length && part.indices?.length) parts.push(part)
      } else if ([0x4d4d, 0x3d3d, 0x4100].includes(tag)) chunks(at, stop, target, depth + 1)
      else if (target && [0x4110, 0x4120].includes(tag)) {
        const n = b.readUInt16LE(at), vertices = tag === 0x4110
        if (at + 2 + n * (vertices ? 12 : 8) > stop) throw Error('3DS 网格损坏')
        target[vertices ? 'positions' : 'indices'] = Array.from({ length: n * 3 }, (_, j) =>
          vertices ? b.readFloatLE(at + 2 + j * 4) : b.readUInt16LE(at + 2 + j * 2 + 2 * Math.floor(j / 3)))
      }
      at = stop
    }
  }
  chunks(0, b.length, null, 0)
  return parts
}
let occt
export async function convertModel(id, bytes, folder = root) {
  if (/\.3ds$/i.test(id)) return triangles3ds(bytes)
  if (!fs.existsSync(path.join(folder, 'occt-import-js.js'))) throw Error('外部 STEP 转换需要双击 install-catalog.cmd，内置模型可离线使用')
  occt ??= await createRequire(import.meta.url)(path.join(folder, 'occt-import-js.js'))()
  const result = occt.ReadStepFile(bytes, {
    linearUnit: 'millimeter', linearDeflectionType: 'absolute_value', linearDeflection: 0.05,
    angularDeflection: 0.5,
  })
  if (!result.success) throw Error('STEP 转换失败')
  return result.meshes.map((m) => ({
    positions: m.attributes.position.array, indices: m.index.array, color: m.color,
    faces: m.brep_faces.filter((f) => f.color).map((f) => [f.first, f.last, f.color]),
  }))
}
if (workerData?.boardlabModel) {
  const meshes = await convertModel(workerData.boardlabModel, Buffer.from(workerData.bytes))
  if (!meshes.length || meshes.reduce((n, m) => n + m.indices.length, 0) > 3000000)
    throw Error('模型为空或超过一百万个三角面')
  parentPort.postMessage(gzipSync(JSON.stringify(meshes), { level: 1 }))
}

// Serial conversion keeps large STEP imports off the HTTP loop and bounds peak memory.
let queue = Promise.resolve()
const pending = new Map()
export function meshData(catalog, id) {
  if (catalog.meshes.has(id)) return Promise.resolve(unpack('meshes',catalog.meshes.get(id),true))
  if (pending.has(id)) return pending.get(id)
  if (pending.size >= 64) throw Error('三维转换队列已满')
  const job = queue.then(() => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      workerData: { boardlabModel: id, bytes: catalog.readModel(id) }, execArgv: [],
    })
    const timer = setTimeout(() => {
      reject(Error('三维转换超时'))
      worker.terminate()
    }, 60000)
    worker.once('message', resolve)
    worker.once('error', reject)
    worker.once('exit', () => {
      clearTimeout(timer)
      reject(Error('三维转换已停止'))
    })
  }))
  pending.set(id, job)
  queue = job.catch(() => {}).finally(() => pending.delete(id))
  return job
}
