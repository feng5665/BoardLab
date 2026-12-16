// SPDX-License-Identifier: MIT
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'
const exe = fileURLToPath(new URL('./BoardAudio.exe', import.meta.url))
let channel
function close(ch) {
  if (!ch) return
  if (channel === ch) channel = null
  clearTimeout(ch.timer)
  ch.proc.stdin.end()
}
function watch(ch) {
  clearTimeout(ch.timer)
  ch.timer = setTimeout(() => close(ch), 6000)
}
process.on('exit', () => channel?.proc.kill())
export async function audio({ op, id, token, frame }) {
  if (op === 'list') {
    let { stdout } = await promisify(execFile)(exe, [], { windowsHide: true, timeout: 5000 })
    return JSON.parse(stdout)
  }
  if (op === 'open') {
    if (!/^\{0\.0\.0\.\d+\}\.\{[a-f0-9-]+\}$/i.test(id)) throw Error('无可用端点')
    close(channel)
    let proc = spawn(exe, [id], { windowsHide: true }),
      ch = (channel = { proc, token })
    watch(ch)
    proc.stdin.on('error', () => close(ch))
    return new Promise((resolve, reject) => {
      let msg = ''
      proc.stdout.setEncoding('utf8')
      proc.stdout.on('data', (s) => {
        msg += s
        if (msg.includes('\n'))
          try {
            resolve(JSON.parse(msg))
          } catch (e) {
            reject(e)
          }
      })
      proc.once('error', reject)
      proc.once('exit', () => {
        if (channel === ch) channel = null
        reject(Error('输出中断，请重新试音'))
      })
    })
  }
  if (!channel || token !== channel.token) throw Error('输出已断开或其他窗口正在使用')
  if (op === 'stop') close(channel)
  else {
    watch(channel)
    if (frame) channel.proc.stdin.write(JSON.stringify(frame) + '\n')
  }
  return {}
}
