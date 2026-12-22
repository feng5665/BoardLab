// SPDX-License-Identifier: MIT
// Optional tools run in a private, isolated interpreter. No PATH, registry or machine-wide changes.
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { unzipSync } from '../zip.mjs'

process.chdir(fileURLToPath(new URL('../',import.meta.url)))
const scripts = {
  arm:['scripts/build.py','arm'],
  toolchains:['scripts/build.py','toolchains'],
  esp:['scripts/catalog.py','--esp'],
  catalog:['scripts/catalog.py'],
  verify:['scripts/build.py','verify'],
}
const [name,...args]=process.argv.slice(2)
if (!Object.hasOwn(scripts,name) || args.some(a => !['--lite','--lands'].includes(a)))
  throw Error('Unknown component')
const version = '3.14.4'
const zip = 'python-'+version+'-embed-amd64.zip'
const digest = 'cda80a9b1e75c0f1b4f9872ca1b417f0d19bce32facc811aea9180e70fad5fb9'
const cache = path.resolve('.cache','setup')
const system = path.join(process.env.SystemRoot,'System32')
const file = path.join(cache,zip)
const valid = () => fs.existsSync(file) && createHash('sha256').update(fs.readFileSync(file)).digest('hex')===digest
fs.mkdirSync(cache,{recursive:true})
const tmp=fs.mkdtempSync(path.join(cache,'run-'))
try {
  if (!valid()) {
    console.log('Downloading the private installer runtime (12 MB)…')
    const part=path.join(tmp,zip)
    execFileSync(path.join(system,'curl.exe'),['-fSL','--proto','=https','--proto-redir','=https',
      '--retry','2','-o',part,'https://www.python.org/ftp/python/'+version+'/'+zip],{stdio:'inherit'})
    if (createHash('sha256').update(fs.readFileSync(part)).digest('hex')!==digest)
      throw Error('Installer download checksum mismatch')
    fs.renameSync(part,file)
  }
  // Extract a verified archive for each run. Do not execute a cached, editable interpreter.
  const files=unzipSync(fs.readFileSync(file))
  for (const [entry,data] of Object.entries(files)) {
    if (!/^[a-zA-Z0-9_.-]+$/.test(entry) || entry==='.' || entry==='..') throw Error('Invalid runtime entry')
    fs.writeFileSync(path.join(tmp,entry),data)
  }
  execFileSync(path.join(tmp,'python.exe'),['-I','-B',...scripts[name],...args],{
    stdio:'inherit', env:{...process.env,PATH:system+';'+process.env.SystemRoot,PYTHONUTF8:'1'},
  })
  console.log('Done. Restart BoardLab to use the updated components.')
} catch (e) {
  console.error(e.message)
  console.error('Check your connection, free disk space and write access to the BoardLab folder.')
  process.exitCode=1
} finally {
  fs.rmSync(tmp,{recursive:true,force:true})
}
