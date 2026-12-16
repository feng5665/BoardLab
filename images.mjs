// SPDX-License-Identifier: MIT
// Flash byte addresses throughout. Intel HEX and BIN lack architecture metadata.
import { createHash } from 'node:crypto'
export function decode(data, ext, address, chip) {
  if (chip !== 'atmega328p') throw Error('仅支持 ATmega328P')
  let mem = Buffer.alloc(32768, 255),
    written = new Set(),
    end = 0,
    first = Infinity
  function put(pos, bytes) {
    if (!Number.isSafeInteger(pos) || pos < 0 || pos + bytes.length > mem.length)
      throw Error('Flash 地址超出 32 KiB')
    for (let v of bytes) {
      if (written.has(pos)) throw Error('镜像地址重叠')
      first = Math.min(first, pos)
      written.add(pos)
      mem[pos++] = v
    }
    end = Math.max(end, pos)
  }
  if (ext === 'elf') {
    if (
      data.length < 52 ||
      data.readUInt32BE() != 0x7f454c46 ||
      data[4] !== 1 ||
      data[5] !== 1 ||
      data.readUInt16LE(16) !== 2 ||
      data.readUInt16LE(18) !== 83 ||
      (data.readUInt32LE(36) & 127) !== 5 ||
      data.readUInt32LE(24) !== 0
    )
      throw Error('需要入口 0 的 AVR5 ELF32 可执行文件')
    let off = data.readUInt32LE(28),
      size = data.readUInt16LE(42),
      count = data.readUInt16LE(44)
    if (size < 32 || off + size * count > data.length) throw Error('ELF 表越界')
    for (let i = 0; i < count; i++, off += size) {
      let [kind, at, va, pa, len, ram] = Array.from({ length: 6 }, (_, j) =>
        data.readUInt32LE(off + 4 * j),
      )
      if (kind !== 1) continue
      if (va >= 0x800000 && (va < 0x800100 || va + ram > 0x800900))
        throw Error('SRAM 越界或含非 Flash 段')
      if (!len) continue
      if (at + len > data.length || len > ram) throw Error('ELF 段越界')
      put(pa, data.subarray(at, at + len))
    }
  } else if (ext === 'hex') {
    let base = 0,
      eof = false
    for (let line of data.toString().trim().split(/\r?\n/)) {
      if (eof || !/^:(?:[0-9a-f]{2}){5,}$/i.test(line)) throw Error('HEX 记录格式错误')
      let b = Buffer.from(line.slice(1), 'hex'),
        n = b[0],
        type = b[3],
        a = b.readUInt16BE(1)
      if (b.length !== n + 5 || b.reduce((x, y) => x + y, 0) & 255) throw Error('HEX 长度或校验和错误')
      if (type === 0) put(base + a, b.subarray(4, 4 + n))
      else if (type === 1 && !n && !a) eof = true
      else if ((type === 4 || type === 2) && n === 2 && !a)
        base = b.readUInt16BE(4) * (type === 4 ? 65536 : 16)
      else if (!([3, 5].includes(type) && n === 4 && !a && b.readUInt32BE(4) === 0))
        throw Error('不支持的 HEX 记录或入口')
    }
    if (!eof) throw Error('HEX 无结束记录')
  } else if (ext === 'bin') {
    if (!Number.isInteger(address) || address % 2) throw Error('请填写偶数字节起址')
    put(address, data)
  } else throw Error('只接受 ELF、HEX、BIN')
  if (
    !written.size ||
    !written.has(first + 1) ||
    mem.readUInt16LE(first) === 65535 ||
    first % 2 ||
    (ext !== 'bin' && first !== 0)
  )
    throw Error('缺少有效入口或程序为空')
  let image = mem.subarray(0, end)
  return {
    chip,
    address: first,
    bytes: end - first,
    image: image.toString('base64'),
    sha: createHash('sha256').update(image).digest('hex'),
  }
}
