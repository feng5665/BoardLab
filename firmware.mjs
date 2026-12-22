// SPDX-License-Identifier: MIT
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import fs from 'node:fs/promises'
import path from 'node:path'
import os from 'node:os'
import { randomUUID } from 'node:crypto'
import { decode } from './images.mjs'
const run = promisify(execFile),
  root = path.resolve(process.env.BOARDLAB_AVR_BIN || 'tools/avr/bin'),
  dude = path.resolve(process.env.BOARDLAB_AVRDUDE || 'tools/avrdude')
const artifacts = new Map(),
  jobs = new Map(),
  chip = 'atmega328p'
export const clocks = [1000000, 8000000, 16000000]
const store = async (data, ext, addr, dir, log, lines = {}) => {
  let obj = decode(data, ext, addr, chip),
    id = randomUUID()
  let file = path.join(dir, 'flash.bin')
  await fs.writeFile(file, Buffer.from(obj.image, 'base64'))
  artifacts.set(id, { ...obj, file, dir })
  if (artifacts.size > 100) artifacts.delete(artifacts.keys().next().value)
  return { ...obj, id, file, log, lines }
}
export async function compile(files, hz, dir) {
  if (!clocks.includes(hz) || !Array.isArray(files) || !files.length || files.length > 64)
    throw Error('检查时钟和源文件数量')
  let names = new Set(),
    units = []
  for (let { name, text } of files) {
    if (
      !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,80}\.(c|cpp|h|hpp)$/.test(name) ||
      /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name) ||
      names.has(name.toLowerCase())
    )
      throw Error('请使用无重名的英文 C/C++ 文件名')
    names.add(name.toLowerCase())
    if (typeof text !== 'string' || /\.incbin|#\s*include\s*["<](?:\.|[a-z]:|[\\/])/i.test(text))
      throw Error('禁止直接包含外部文件')
    await fs.writeFile(path.join(dir, name), text)
    if (/\.(c|cpp)$/.test(name)) units.push(name)
  }
  if (!units.length) throw Error('缺少 .c 或 .cpp')
  let log = ''
  const tool = async (name, ...args) => {
    log += 'avr-' + name + ' ' + args.join(' ') + '\n'
    try {
      let { stdout, stderr } = await run(path.join(root, 'avr-' + name + '.exe'), args, {
        cwd: dir,
        windowsHide: true,
        timeout: 25000,
        maxBuffer: 2e6,
        env: { ...process.env, TMP: dir, TEMP: dir, LANG: 'C' },
      })
      log += stderr
      return stdout
    } catch (e) {
      if (e.code === 'ENOENT') throw Error('请在「组件管理」安装 ARM 和 AVR 编译器')
      throw Error(log + (e.stderr || e.message).slice(0, 5000))
    }
  }
  await tool(
    units.some((f) => f.endsWith('cpp')) ? 'g++' : 'gcc',
    '-mmcu=' + chip,
    '-DF_CPU=' + hz + 'UL',
    '-Os',
    '-gdwarf-2',
    '-Wall',
    '-ffunction-sections',
    '-fdata-sections',
    '-Wl,--gc-sections',
    ...units,
    '-o',
    'main.elf',
  )
  await tool('objcopy', '-O', 'ihex', '-R', '.eeprom', 'main.elf', 'main.hex')
  log += await tool('size', 'main.elf')
  let lines = {},
    loc = ''
  for (let s of (await tool('objdump', '-dl', 'main.elf')).split('\n')) {
    let m = s.match(/([\w.-]+\.(?:c|cpp|h)):(\d+)/)
    if (m) loc = m[1] + ':' + m[2]
    let a = s.match(/^\s*([a-f\d]+):\s+[a-f\d]{2}/)
    if (a && loc) lines[parseInt(a[1], 16)] = loc
  }
  return store(await fs.readFile(path.join(dir, 'main.elf')), 'elf', 0, dir, log, lines)
}
export function plan({ port, baud, programmer, chip: target }, item, write) {
  if (
    target !== chip ||
    !['arduino', 'stk500v1'].includes(programmer) ||
    !/^COM[1-9]\d{0,2}$/.test(port) ||
    ![9600, 19200, 57600, 115200].includes(baud)
  )
    throw Error('请检查芯片、编程器、COM 口与波特率')
  if (!item || item.address !== 0 || item.bytes > 32256)
    throw Error('需要起址 0 且不超过 32256 字节的产物，请核对引导区')
  return [
    '-C',
    path.join(dude, 'etc/avrdude.conf'),
    '-p',
    'm328p',
    '-c',
    programmer,
    '-P',
    port,
    '-b',
    String(baud),
    '-D',
    ...(write ? ['-U', 'flash:w:flash.bin:r', '-U', 'flash:v:flash.bin:r'] : ['-n', '-v']),
  ]
}
export function signature(log) {
  const match = log.match(
    /(?:device )?signature\s*(?:=|:)?\s*(?:0x)?([\da-f]{2})\s*([\da-f]{2})\s*([\da-f]{2})/i,
  )
  if (!match || match.slice(1).join('').toLowerCase() !== '1e950f')
    throw Error('未确认 ATmega328P 签名 1E 95 0F，已停止\n' + log)
}
async function ports() {
  let r = await run(
    'powershell.exe',
    ['-NoProfile', '-Command', '[IO.Ports.SerialPort]::GetPortNames()'],
    { windowsHide: true, timeout: 7000 },
  )
  return r.stdout.trim().split(/\s+/).filter(Boolean)
}
export async function flash(opts, item, transport, connected) {
  let read = plan(opts, item, false),
    write = plan(opts, item, true)
  if (!connected.includes(opts.port)) throw Error('设备未连接 · ' + opts.port)
  let report = await transport(read)
  signature(report)
  if (opts.op === 'probe') return report
  if (opts.confirm !== '写入 ' + opts.port + ' ' + item.sha.slice(0, 8))
    throw Error('取消，确认文字不符')
  const check = await fs.readFile(item.file)
  if (!check.equals(Buffer.from(item.image, 'base64'))) throw Error('产物已改变')
  let output = await transport(write)
  if (!/verified|verifying.*flash[\s\S]*done/i.test(output)) throw Error('未找到校验完成记录\n' + output)
  return report + '\n' + output
}
export async function firmware(o) {
  if (o.op === 'ports') return ports()
  if (o.op === 'cancel') {
    jobs.get(o.id)?.abort()
    return {}
  }
  if (o.chip !== chip) throw Error('目标芯片不符')
  if (o.op === 'compile' || o.op === 'load') {
    let dir = await fs.mkdtemp(path.join(os.tmpdir(), 'BoardLab-'))
    if (o.op === 'compile') return compile(o.files, o.hz, dir)
    return store(
      Buffer.from(o.data, 'base64'),
      o.ext,
      o.address,
      dir,
      '已解析 ' + o.ext + ' · HEX/BIN 需自行确认目标架构',
    )
  }
  let item = artifacts.get(o.id)
  if (o.op === 'plan')
    return { log: [false, true].map((w) => 'avrdude ' + plan(o, item, w).join(' ')).join('\n') }
  if (!['probe', 'write'].includes(o.op) || jobs.size) throw Error('操作无效或设备忙')
  if (process.env.BOARDLAB_HARDWARE !== '1') throw Error('实体通信默认关闭，请查阅文档')
  let controller = new AbortController()
  jobs.set(o.id, controller)
  try {
    let transport = async (args) => {
      if (controller.signal.aborted) throw Error('已取消')
      try {
        let { stderr, stdout } = await run(path.join(dude, 'bin/avrdude.exe'), args, {
          signal: controller.signal,
          cwd: item.dir,
          timeout: 60000,
          windowsHide: true,
        })
        return stdout + stderr
      } catch (e) {
        throw Error(controller.signal.aborted ? '已取消，请检查板上固件完整性' : e.stderr || e.message)
      }
    }
    return { log: await flash(o, item, transport, await ports()) }
  } finally {
    jobs.delete(o.id)
  }
}
