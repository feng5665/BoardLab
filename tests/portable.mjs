// SPDX-License-Identifier: MIT
// Run with the extracted portable node.exe, never with a developer catalog or global PATH.
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { gunzipSync } from 'node:zlib'

const app = (name) => import(pathToFileURL(path.resolve(name)))
assert.equal(path.dirname(process.execPath),process.cwd())
process.env.PATH=''
for (const key of Object.keys(process.env)) if (/^BOARDLAB_|^ProgramFiles|^ProgramData/i.test(key)) delete process.env[key]
const { Catalog, meshData } = await app('catalog.mjs')
const { presets, footprint, placedBoard, encodeLayout, decodeLayout } = await app('ui/layout.mjs')
const { bind } = await app('ui/library.mjs')
const c = new Catalog()
assert.equal(c.files.size,0)
assert.equal(c.stats.indexed,22848)
assert.equal(c.lands.size,15038)
assert.equal(c.meshes.size,755)
assert.equal(c.models.size,c.meshes.size)
assert.ok(presets.size>=29)
assert.ok(!fs.existsSync('tools/catalog/proteus.json') && !fs.existsSync('native/BoardCPU.exe'))
const base = {uuid:'portable',parts:[],pads:[],lines:[],notes:[],silk:[],edge:[[0,0],[80,0],[80,50],[0,50]],cx:40,cy:25,w:80,h:50}
const resolve = (id) => footprint(id,c.pattern(id))
const items = ['STM32F103C8T6','ESP32-WROOM-32'].map((query,i) => {
  const spec=resolve(c.search(query,'place').rows[0].id)
  assert.ok(c.meshes.has(spec.profile.model))
  return {spec,x:20+40*i,y:25,angle:0,ref:'U'+(i+1),value:query,bottom:false,nets:{}}
})
const result=await decodeLayout(base,encodeLayout(base,items),resolve)
const board=bind(placedBoard(base,result))
assert.deepEqual(board.parts.map(p => p.pins.length),[48,39])
for (const p of board.parts) {
  assert.ok(!p.problem && p.cad)
  const data=JSON.parse(gunzipSync(await meshData(c,p.cad)))
  assert.ok(data.some(m => m.positions.length && m.indices.length))
}
for (const id of c.meshes.keys()) {
  const data=gunzipSync(await meshData(c,id))
  assert.equal(data[0],91)
}
console.log('Portable offline check passed:',c.placeable.length,'entries and',c.meshes.size,'models')
