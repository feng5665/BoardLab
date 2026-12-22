// SPDX-License-Identifier: MIT
import { audio } from './audio.mjs'
import os from 'node:os'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { boards } from './board.mjs'
import { Catalog, meshData } from './catalog.mjs'
import { startEsp, espSession } from './esp.mjs'
let catalog = new Catalog()
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const headless = process.argv.includes('--serve'), host = '127.0.0.1'
let port = Number(process.env.BOARDLAB_PORT) || 17831, url = 'http://' + host + ':' + port
const identity = 'BoardLab Desktop 3.2.0'
const paths = new Map()
function redact(text) {
  for (const dir of [os.tmpdir(), process.cwd(), os.homedir()]) {
    text = text.replaceAll(dir, '[local]').replaceAll(dir.replaceAll('\\', '/'), '[local]')
  }
  return text
}
let picking = false,
  busy = 0,
  seen = Date.now()
const extras = {
  arm: ['native/BoardCPU.exe','native/unicorn.dll'],
  toolchains: [path.join(process.env.BOARDLAB_ARM_BIN || 'tools/arm/bin','arm-none-eabi-gcc.exe'),
    path.join(process.env.BOARDLAB_AVR_BIN || 'tools/avr/bin','avr-gcc.exe')],
  esp: ['xtensa','riscv32'].map(a => 'tools/esp/'+a+'/qemu/bin/qemu-system-'+a+'.exe'),
  catalog: ['tools/catalog/models.pack','tools/catalog/models.json','tools/catalog/occt-import-js.wasm',
    'tools/catalog/occt-import-js.js','tools/catalog/lands.pack','tools/catalog/symbols.pack'],
}
let setup = {running:'',message:''}
function components() {
  const ready = Object.fromEntries(Object.entries(extras).map(([id,files]) => [id,files.every(f => fs.existsSync(f))]))
  return {...setup,ready,stats:catalog.stats}
}
function install(id) {
  if (!Object.hasOwn(extras,id) || setup.running) throw Error('请检查组件名称或等待当前安装结束')
  if (components().ready[id]) return
  setup = {running:id,message:'正在下载并校验组件，请保持联网…'}
  busy++
  execFile(process.execPath,['scripts/setup.mjs',id],{windowsHide:true, maxBuffer:16*1024*1024},(err) => {
    busy--
    let ok = !err && components().ready[id]
    if (ok && id==='catalog') {
      try { catalog=new Catalog() } catch { ok=false }
    }
    setup = {running:'',message:ok ? '已安装，可以使用该组件了。' :
      '安装未完成。请检查网络、磁盘空间和目录写入权限，重试或双击安装脚本查看详细原因。'}
  })
}
function browser() {
  const dirs = [process.env['ProgramFiles(x86)'],process.env.ProgramFiles,process.env.LOCALAPPDATA].filter(Boolean)
  const bin = dirs.flatMap((base) => ['Microsoft/Edge/Application/msedge.exe',
    'Google/Chrome/Application/chrome.exe'].map((p) => path.join(base,p))).find((p) => fs.existsSync(p))
  if (!bin) {
    // A managed PC may only have a system default browser.
    spawn(path.join(process.env.SystemRoot,'explorer.exe'),[url],{detached:true,stdio:'ignore'}).unref()
    return
  }
  spawn(
    bin,
    [
      '--app=' + url,
      '--disable-background-networking',
      '--no-first-run',
      '--user-data-dir=' + path.join(process.env.LOCALAPPDATA, 'BoardLab', 'DesktopProfile'),
      '--window-size=1500,960',
      '--force-light-mode',
    ],
    { detached: true, stdio: 'ignore' },
  ).unref()
}
const server = http.createServer(async (req, res) => {
  let u
  try {
    u = new URL(req.url, url)
  } catch {
    res.writeHead(400)
    return res.end()
  }
  let p = u.pathname
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; frame-ancestors 'none'",
  )
  if (req.headers.host !== host + ':' + port || (req.headers.origin && req.headers.origin !== url)) {
    res.writeHead(403)
    return res.end()
  }
  try {
    if (p === '/favicon.ico') {
      res.writeHead(204)
      return res.end()
    }
    if (p === '/ping') {
      seen = Date.now()
      return res.end(identity)
    }
    if (p === '/components') {
      if (req.headers['x-boardlab'] !== '1' || req.method !== 'POST' || req.headers.origin !== url)
        throw Error('仅限本机应用')
      if (u.searchParams.get('op') === 'install') install(u.searchParams.get('id'))
      res.setHeader('Content-Type','application/json;charset=utf-8')
      return res.end(JSON.stringify(components()))
    }
    if (p === '/catalog' || p === '/esp') {
      if (req.headers['x-boardlab'] !== '1' || req.method !== 'POST') throw Error('仅限本机应用')
      const op = u.searchParams.get('op'), id = u.searchParams.get('id') || ''
      res.setHeader('Content-Type', 'application/json;charset=utf-8')
      if (p === '/catalog') {
        if (op === 'mesh') {
          const data = await meshData(catalog, id)
          res.setHeader('Content-Encoding', 'gzip')
          return res.end(data)
        }
        if (op === 'pattern') return res.end(JSON.stringify(catalog.pattern(id)))
        const offset = Math.max(0, Number(u.searchParams.get('offset')) || 0)
        return res.end(JSON.stringify(op === 'profile' ? catalog.profile(id) :
          catalog.search(id, u.searchParams.get('kind'), offset)))
      }
      const chunks = []
      let length = 0
      for await (const chunk of req) {
        if ((length += chunk.length) > (op === 'start' ? 16777216 : 1024)) throw Error('ESP 数据过大')
        chunks.push(chunk)
      }
      const body = Buffer.concat(chunks)
      const result = op === 'start' ? await startEsp(id, body) : espSession(id, op, body)
      return res.end(JSON.stringify(result))
    }
    if (p === '/arm' || p === '/audio' || p === '/firmware') {
      if (req.headers['x-boardlab'] !== '1' || req.method !== 'POST') throw Error('仅限本地应用')
      let chunks = [],
        len = 0
      for await (let c of req) {
        if ((len += c.length) > 2e6) throw Error('请求过大')
        chunks.push(c)
      }
      let body = JSON.parse(Buffer.concat(chunks).toString())
      let result =
        p === '/arm'
          ? await (await import('./arm.mjs')).arm(body)
          : p === '/audio'
            ? await audio(body)
            : await (await import('./firmware.mjs')).firmware(body)
      res.setHeader('Content-Type', 'application/json;charset=utf-8')
      if (result.file) result.file = path.basename(result.file)
      if (result.log) result.log = redact(result.log)
      return res.end(JSON.stringify(result))
    }
    if (p === '/load') {
      if (req.headers['x-boardlab'] !== '1' || req.method !== 'POST') throw Error('仅允许本地应用读取')
      let key = u.searchParams.get('id')
      if (key === 'upload') {
        let bytes = 0,
          chunks = []
        for await (let chunk of req) {
          if ((bytes += chunk.length) > 60e6) throw Error('ZIP 超过 60 MB')
          chunks.push(chunk)
        }
        key = crypto.randomUUID()
        paths.set(key, Buffer.concat(chunks))
      }
      if (['file', 'folder', 'pcb'].includes(key)) {
        if (picking) return res.end('null')
        picking = true
        busy++
        try {
          const picker = path.resolve('BoardLab.exe')
          let { stdout } = fs.existsSync(picker)
            ? await promisify(execFile)(picker, ['--pick', key])
            : await promisify(execFile)(
            'powershell.exe',
            [
              '-NoProfile',
              '-STA',
              '-ExecutionPolicy',
              'Bypass',
              '-File',
              path.resolve('picker.ps1'),
              key,
            ],
            { windowsHide: true },
          )
          let f = Buffer.from(stdout.trim(), 'base64').toString('utf8')
          if (!f) return res.end('null')
          key = crypto.randomUUID()
          paths.set(key, f)
        } finally {
          picking = false
          busy--
        }
      }
      if (!paths.has(key)) throw Error('请重新选择本地工程')
      let data
      try {
        data = boards(paths.get(key))
        for (const board of data) catalog.enrich(board)
      } catch (e) {
        paths.delete(key)
        throw e
      }
      res.setHeader('Content-Type', 'application/json;charset=utf-8')
      return res.end(JSON.stringify({ key, boards: data }))
    }
    let f = p === '/' ? 'index.html' : p.slice(1)
    if (!/^[a-zA-Z0-9._-]+\.(html|m?js|css|svg)$/.test(f)) throw Error('请求路径无效')
    res.setHeader(
      'Content-Type',
      { '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml' }[path.extname(f)] ||
        'text/javascript',
    )
    res.end(fs.readFileSync(path.join('ui', f)))
  } catch (e) {
    res.writeHead(400)
    res.end(e.code === 'ENOENT' ? '找不到文件或依赖，请核对安装和配置' : redact(e.message))
  }
})
server.on('error', async (e) => {
  if (e.code === 'EADDRINUSE' && !headless) {
    try {
      const res = await fetch(url + '/ping', { redirect:'error', signal:AbortSignal.timeout(600) })
      if (await res.text() === identity) return browser()
    } catch {}
    if (!process.env.BOARDLAB_PORT && port < 17840) {
      url = 'http://' + host + ':' + (++port)
      server.listen(port,host)
      return
    }
  }
  throw e
})
server.listen(port, host, () => {
  console.log('BoardLab · ' + url)
  if (!headless) {
    browser()
    setInterval(() => {
      if (!busy && Date.now() - seen > 120000) process.exit()
    }, 20000).unref()
  }
})
