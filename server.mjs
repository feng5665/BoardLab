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
const catalog = new Catalog()
process.chdir(path.dirname(fileURLToPath(import.meta.url)))
const headless = process.argv.includes('--serve'),
  port = Number(process.env.BOARDLAB_PORT) || 17831,
  host = '127.0.0.1',
  url = 'http://' + host + ':' + port
const identity = 'BoardLab Desktop'
const paths = new Map()
function redact(text) {
  for (const dir of [os.tmpdir(), process.cwd(), os.homedir()]) {
    text = text.replaceAll(dir, '[local]').replaceAll(dir.replaceAll('\\', '/'), '[local]')
  }
  return text
}
let busy = 0,
  seen = Date.now()
function browser() {
  let bin = [
    process.env['ProgramFiles(x86)'] + '/Microsoft/Edge/Application/msedge.exe',
    process.env.ProgramFiles + '/Google/Chrome/Application/chrome.exe',
  ].find((p) => fs.existsSync(p))
  if (!bin) throw Error('请安装 Edge 或 Chrome 并重试')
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
        busy++
        try {
          let { stdout } = await promisify(execFile)(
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
  if (
    e.code === 'EADDRINUSE' &&
    !headless &&
    (await (await fetch(url + '/ping', { redirect: 'error' })).text()) === identity
  ) {
    browser()
    return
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
