// SPDX-License-Identifier: MIT
// Build only from the reviewed KiCad packs. Never enumerate local CAD or Proteus files.
import fs from 'node:fs'
import path from 'node:path'
import { availableParallelism } from 'node:os'
import { gzipSync, inflateSync } from 'node:zlib'
import { Worker, isMainThread, workerData } from 'node:worker_threads'
import { convertModel } from '../catalog.mjs'

const folder = path.resolve(process.argv[2])
const index = (name) => JSON.parse(fs.readFileSync(path.join(folder,name+'.json'),'utf8'))
const models = index('models')
if (!isMainThread) {
  const fd = fs.openSync(path.join(folder,'models.pack'),'r')
  for (const id of workerData) {
    const [offset,size] = models[id]
    const raw = Buffer.alloc(size)
    if (fs.readSync(fd,raw,0,size,offset)!==size) throw Error('Incomplete STEP pack')
    const data = await convertModel(id,inflateSync(raw),folder)
    if (!data.length || data.reduce((n,m) => n+m.indices.length,0)>3000000) throw Error('Invalid mesh '+id)
    const json = JSON.stringify(data, (_,v) => typeof v==='number' ? Math.round(v*100000)/100000 : v)
    fs.writeFileSync(path.join(folder,encodeURIComponent(id)+'.gz'),gzipSync(json,{level:6}))
  }
  fs.closeSync(fd)
} else {
  const footprints = index('footprints')
  const ids = [...new Set(Object.values(index('symbols')).map(([,,fp]) =>
    footprints[fp]?.[2] || fp).filter(id => Object.hasOwn(models,id)))].sort()
  for (const id of ['RF_Module:ESP32-WROOM-32','Package_QFP:LQFP-48_7x7mm_P0.5mm'])
    if (!ids.includes(id)) throw Error('Missing '+id)
  const jobs = Math.max(1,Math.min(5,availableParallelism()-1))
  console.log('Preparing',ids.length,'offline meshes with',jobs,'workers')
  await Promise.all(Array.from({length:jobs},(_,i) => new Promise((resolve,reject) => {
    const worker = new Worker(new URL(import.meta.url), {
      argv:[folder],workerData:ids.filter((_,j) => j%jobs===i),
    })
    worker.on('error',reject)
    worker.on('exit',code => code ? reject(Error('Mesh worker exited '+code)) : resolve())
  })))
  const pack=fs.openSync(path.join(folder,'meshes.pack'),'w')
  const meta={}
  let offset=0
  for (const id of ids) {
    const file=path.join(folder,encodeURIComponent(id)+'.gz')
    const buf=fs.readFileSync(file)
    meta[id]=[offset,buf.length]
    fs.writeFileSync(pack,buf)
    fs.unlinkSync(file)
    offset+=buf.length
  }
  fs.closeSync(pack)
  fs.writeFileSync(path.join(folder,'meshes.json'),JSON.stringify(meta))
  console.log('Packed',offset,'bytes')
}
