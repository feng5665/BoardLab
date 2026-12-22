// SPDX-License-Identifier: MIT
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID, createHash } from 'node:crypto'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createInterface } from 'node:readline'
const src = path.resolve('native/runtime'),
  base = 0x8000000,
  items = new Map(),
  cpus = new Map()
const hash = (x) => createHash('sha256').update(x).digest('hex')
function capacity(chip = 'STM32F103C8') {
  if (!/^STM32F103[CRV][8B]$/.test(chip)) throw Error('不支持此 STM32 固件目标')
  return chip.endsWith('B') ? 128 : 64
}
export function decodeArm(data, ext, address, chip) {
  let buf = Buffer.alloc(capacity(chip) * 1024, 255),
    seen = new Set(),
    last = 0
  function put(a, x) {
    let p = a - base
    if (!Number.isInteger(p) || p < 0 || p + x.length > buf.length) throw Error('Flash 越界 · ' + capacity(chip) + ' KiB')
    for (let b of x) {
      if (seen.has(p)) throw Error('镜像地址重叠')
      seen.add(p)
      buf[p++] = b
    }
    last = Math.max(last, p)
  }
  if (ext === 'elf') {
    if (
      data.length < 52 ||
      data.readUInt32BE() !== 0x7f454c46 ||
      data[4] !== 1 ||
      data[5] !== 1 ||
      data.readUInt16LE(18) !== 40 ||
      data.readUInt16LE(16) !== 2
    )
      throw Error('需要 ARM ELF32 LE 可执行文件')
    let off = data.readUInt32LE(28),
      n = data.readUInt16LE(44),
      size = data.readUInt16LE(42)
    if (size < 32 || off + size * n > data.length) throw Error('ELF 表越界')
    for (; n--; off += size) {
      let [kind, at, v, a, len, mem] = Array.from({ length: 6 }, (_, i) =>
        data.readUInt32LE(off + 4 * i),
      )
      if (kind !== 1) continue
      if (
        (len && at + len > data.length) ||
        mem < len ||
        !((v >= base && v + mem <= base + buf.length) || (v >= 0x20000000 && v + mem <= 0x20005000))
      )
        throw Error('ELF 段越界')
      if (len) put(a, data.subarray(at, at + len))
    }
  } else if (ext === 'hex') {
    let bank = 0,
      end = false
    for (let line of data.toString().trim().split(/\r?\n/)) {
      if (end || !/^:(?:[0-9a-f]{2}){5,}$/i.test(line)) throw Error('HEX 格式')
      let b = Buffer.from(line.slice(1), 'hex'),
        t = b[3],
        a = b.readUInt16BE(1)
      if (b[0] + 5 !== b.length || b.reduce((a, b) => a + b, 0) % 256) throw Error('HEX 校验失败')
      if (!t) put(bank + a, b.subarray(4, -1))
      else if (t === 4 && b[0] === 2) bank = b.readUInt16BE(4) * 65536
      else if (t === 1 && !b[0]) end = true
      else if (t !== 5 || b[0] !== 4) throw Error('HEX 记录不支持')
    }
    if (!end) throw Error('HEX 未结束')
  } else if (ext === 'bin') {
    if (address !== base) throw Error('BIN 必须明确指定 0x08000000')
    put(address, data)
  } else throw Error('请选择 ELF / HEX / BIN')
  let sp = buf.readUInt32LE(),
    pc = buf.readUInt32LE(4)
  if (
    sp <= 0x20000000 ||
    sp > 0x20005000 ||
    sp % 4 ||
    pc % 2 !== 1 ||
    pc < base + 9 ||
    !seen.has(pc - 1 - base)
  )
    throw Error('初始 MSP 或 Thumb 复位向量异常')
  return buf.subarray(0, last)
}
export function probe(opts, sha, backend) {
  if (!opts.chip || !['100', '400', '1000', '4000'].includes(String(opts.khz)))
    throw Error('芯片或速率不匹配')
  const kib = capacity(opts.chip)
  let cmd =
    'STM32_Programmer_CLI -c port=SWD freq=' + opts.khz + ' sn=<ST-LINK-SN> -w flash.bin 0x08000000 -v'
  if (opts.cancel) return '已取消'
  if (opts.op === 'plan') return '仅离线预览 · 严禁直接执行\n' + cmd + '\nSHA256 ' + sha
  if (!backend) throw Error('未指定探针，未连接实体目标')
  if (backend.id !== 0x410 || backend.kib !== kib || backend.sha !== sha) throw Error('模拟校验失败')
  return '模拟回读一致'
}
export async function arm(o) {
  if (['compile', 'load'].includes(o.op)) {
    const chip = o.chip ?? 'STM32F103C8', kib = capacity(chip)
    let dir = await fs.mkdtemp(path.join(os.tmpdir(), 'BoardLab-')),
      log = '',
      bin
    if (o.op === 'compile') {
      if (
        typeof o.code !== 'string' ||
        o.code.length > 120000 ||
        /\.incbin|#\s*include(?!\s*"boardlab\.h")/i.test(o.code)
      )
        throw Error('只支持包含 boardlab.h 的单个 C 文件')
      await fs.writeFile(path.join(dir, 'app.c'), o.code)
      for (let f of ['startup.c', 'boardlab.h'])
        await fs.copyFile(path.join(src, f), path.join(dir, f))
      const linker = await fs.readFile(path.join(src, 'flash.ld'), 'utf8')
      await fs.writeFile(path.join(dir, 'flash.ld'), linker.replace('LENGTH = 64K', 'LENGTH = ' + kib + 'K'))
      async function tool(name, ...args) {
        log += 'arm-none-eabi-' + name + ' ' + args.join(' ') + '\n'
        try {
          let r = await promisify(execFile)(
            path.resolve(
              process.env.BOARDLAB_ARM_BIN || 'tools/arm/bin',
              'arm-none-eabi-' + name + '.exe',
            ),
            args,
            {
              cwd: dir,
              windowsHide: true,
              timeout: 20000,
              maxBuffer: 1e6,
              env: { ...process.env, TEMP: dir, TMP: dir },
            },
          )
          log += r.stderr + r.stdout
        } catch (e) {
          if (e.code === 'ENOENT') throw Error('请在「组件管理」安装 ARM 和 AVR 编译器')
          throw Error(log + (e.stderr || e.message).slice(0, 3500))
        }
      }
      await tool(
        'gcc',
        '-mcpu=cortex-m3',
        '-mthumb',
        '-std=gnu11',
        '-Os',
        '-g',
        '-ffreestanding',
        '-nostdlib',
        '-Wl,--gc-sections',
        '-ffunction-sections',
        '-fdata-sections',
        '-T',
        'flash.ld',
        'startup.c',
        'app.c',
        '-o',
        'app.elf',
      )
      await tool('size', 'app.elf')
      await tool('objcopy', '-O', 'ihex', 'app.elf', 'app.hex')
      bin = decodeArm(await fs.readFile(path.join(dir, 'app.elf')), 'elf', undefined, chip)
    } else bin = decodeArm(Buffer.from(o.data, 'base64'), o.ext, o.address, chip)
    const id = randomUUID(),
      sha = hash(bin)
    await fs.writeFile(path.join(dir, 'flash.bin'), bin)
    items.set(id, { dir, sha, bin, chip, kib })
    if (items.size > 50) items.delete(items.keys().next().value)
    return { id, sha, chip, kib, size: bin.length, log: log + dir }
  }
  if (o.op === 'dispose') {
    cpus.get(o.token)?.kill()
    return {}
  }
  if (o.op === 'advance') {
    let c = cpus.get(o.token)
    if (!c || c.killed) throw Error('会话已结束，请重新烧录')
    const u = (v, n) => Math.min(n, Math.max(0, Number(v) || 0)) | 0
    c.last = Date.now()
    return new Promise((resolve, reject) => {
      if (c.queue.length > 3) return reject(Error('CPU 忙'))
      c.queue.push({ resolve, reject })
      c.stdin.write(
        [
          u(o.clocks, 24000000),
          u(o.low, 65535),
          u(o.links, 255),
          +!!o.run,
          +!!o.tft,
          +!!o.step,
          +!!o.reset,
          u(o.trace, 4096),
          u(o.control, 65535),
        ].join(' ') + '\n',
      )
    })
  }
  const item = items.get(o.id)
  if (!item) throw Error('请先编译或导入')
  if (o.chip && item.chip !== o.chip) throw Error('固件与当前芯片不匹配')
  if (o.op === 'plan') return { log: probe(o, item.sha) }
  if (o.op !== 'burn') throw Error('不允许实体操作')
  let image = await fs.readFile(path.join(item.dir, 'flash.bin'))
  if (!image.equals(item.bin)) throw Error('回读不一致')
  try {
    await fs.access('native/BoardCPU.exe')
    await fs.access('native/unicorn.dll')
  } catch {
    throw Error('请在「组件管理」安装 STM32F103 固件执行组件')
  }
  const c = spawn(path.resolve('native/BoardCPU.exe'), item.kib === 128 ? ['flash.bin', '128'] : ['flash.bin'], {
      cwd: item.dir,
      windowsHide: true,
    }),
    token = randomUUID()
  cpus.set(token, c)
  c.last = Date.now()
  c.queue = []
  let dead = () => {
    cpus.delete(token)
    for (let q of c.queue.splice(0)) q.reject(Error('Thumb 内核已退出'))
  }
  c.on('error', dead)
  c.on('exit', dead)
  c.stdin.on('error', dead)
  createInterface({ input: c.stdout }).on('line', (s) => {
    let q = c.queue.shift()
    if (!q) return
    try {
      let v = JSON.parse(s)
      v.uart = Buffer.from(v.uart, 'hex').toString()
      if (v.screen) v.screen = Buffer.from(v.screen, 'hex').toString('base64')
      q.resolve(v)
    } catch (e) {
      q.reject(e)
    }
  })
  let ack = await arm({ op: 'advance', token })
  return { token, sha: hash(image), regs: ack.regs }
}
setInterval(() => {
  for (let c of cpus.values()) if (Date.now() - c.last > 1800000) c.kill()
}, 60000).unref()
