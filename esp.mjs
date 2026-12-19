// SPDX-License-Identifier: MIT
import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

export const targets = new Map([
  ['esp32', ['xtensa', 0, 4096]],
  ['esp32s3', ['xtensa', 9, 0]],
  ['esp32c3', ['riscv32', 5, 0]],
])
const base = fileURLToPath(new URL('.', import.meta.url))
const sessions = new Map()
const mib = 1024 * 1024

export function validateFlash(target, bytes) {
  if (!targets.has(target)) throw Error('不支持的 ESP 目标')
  const [, chip, start] = targets.get(target)
  if (![2, 4, 8, 16].includes(bytes.length / mib))
    throw Error('需要 2、4、8 或 16 MiB 的完整 Flash 镜像，不能只用应用分区')
  if (bytes[start] !== 0xe9 || bytes.readUInt16LE(start + 12) !== chip)
    throw Error('引导镜像位置或芯片型号不匹配，请检查合并后的 Flash 文件')
}
export async function startEsp(target, bytes) {
  validateFlash(target, bytes)
  if (sessions.size >= 2) throw Error('请先停止已运行的 ESP 会话')
  const [arch] = targets.get(target)
  const root = path.join(base, 'tools', 'esp', arch, 'qemu')
  const exe = path.join(root, 'bin', 'qemu-system-' + arch + '.exe')
  if (!fs.existsSync(exe)) throw Error('请先运行 install-esp.cmd 安装 ESP 后端')
  const cache = path.join(base, '.cache')
  fs.mkdirSync(cache, { recursive: true })
  const cwd = fs.mkdtempSync(path.join(cache, 'esp-'))
  const flash = path.join(cwd, 'flash.bin')
  const cleanup = () => {
    fs.rmSync(flash, { force: true })
    fs.rmdirSync(cwd)
  }
  const token = randomUUID()
  try {
    fs.writeFileSync(flash, bytes)
    const child = spawn(exe, [
      '-L', path.join(root, 'share', 'qemu'), '-machine', target,
      '-drive', 'file=flash.bin,if=mtd,format=raw', '-display', 'none',
      '-serial', 'stdio', '-monitor', 'none', '-nic', 'none', '-no-reboot',
    ], { cwd, windowsHide: true })
    const s = { child, log: '', last: Date.now(), done: false }
    sessions.set(token, s)
    const append = (data) => { s.log = (s.log + data).slice(-16384) }
    child.stdout.on('data', append)
    child.stderr.on('data', append)
    child.stdin.on('error', () => {})
    child.on('error', () => { s.done = true })
    child.once('close', (code) => {
      s.done = true
      append('\n模拟器已退出 ' + (code ?? ''))
      try { cleanup() } catch { append('\n临时镜像清理失败') }
    })
    return { token }
  } catch (error) {
    cleanup()
    throw error
  }
}
export function espSession(token, op, data) {
  const s = sessions.get(token)
  if (!s) throw Error('ESP 会话不存在或已超时')
  s.last = Date.now()
  if (op === 'stop') {
    if (!s.done) s.child.kill()
    sessions.delete(token)
    return {}
  }
  if (op === 'send' && !s.done) s.child.stdin.write(data.subarray(0, 1024))
  return { log: s.log, done: s.done }
}
setInterval(() => {
  for (const [token, s] of sessions)
    if (Date.now() - s.last > 60000) espSession(token, 'stop')
}, 5000).unref()
process.once('exit', () => {
  for (const s of sessions.values()) if (!s.done) s.child.kill()
})
