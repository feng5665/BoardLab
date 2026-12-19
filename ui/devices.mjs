// SPDX-License-Identifier: MIT
export const defaults = { OLED: 0x3c, LCD: 0x27, IMU: 0x68, LM75B: 0x48, BH1750: 0x23, EEPROM02: 0x50 }
export function pose(input, t) {
  let { angle = 0, rate = 0, acc = 0, mode = 'hold', at = 0 } = input
  let s = t - at
  if (mode === 'track') {
    angle = 60 * Math.sin(s * 2 * Math.PI)
    rate = 120 * Math.PI * Math.cos(s * 2 * Math.PI)
  } else if (mode === 'spin') angle += s * rate
  else rate = 0
  let r = (angle * Math.PI) / 180
  return { angle, rate, x: -Math.sin(r) + acc, z: Math.cos(r) }
}
class Motion {
  constructor() {
    this.r = new Uint8Array(128)
    this.r[107] = 64
    this.r[117] = 104
    this.ptr = 0
  }
  begin(write, input, t) {
    this.setting = write
    if (write || this.r[107] & 64) return
    let p = (this.pose = pose(input, t)),
      a = 16384 >> ((this.r[28] >> 3) & 3),
      g = [131, 65.5, 32.8, 16.4][(this.r[27] >> 3) & 3]
    ;[a * p.x, 0, a * p.z, 0, 0, g * p.rate, 0].forEach((v, j) =>
      new DataView(this.r.buffer).setInt16(59 + 2 * j, Math.min(32767, Math.max(-32768, Math.round(v)))),
    )
  }
  write(v) {
    if (this.setting) {
      this.setting = false
      this.ptr = v
    } else {
      if (this.ptr !== 117) this.r[this.ptr] = v
      this.ptr++
    }
  }
  read() {
    return this.r[this.ptr++] ?? 255
  }
}
class SSD1306 {
  constructor() {
    this.ram = new Uint8Array(1024)
    this.on = false
    this.inverse = false
    this.col = this.page = this.left = this.top = 0
    this.right = 127
    this.bottom = 7
    this.mode = 2
    this.args = []
    this.need = 0
  }
  begin() {
    this.control = true
  }
  write(v) {
    if (this.control) {
      this.control = false
      this.modeByte = v
      return
    }
    this.control = !!(this.modeByte & 128)
    if (this.modeByte & 64) {
      this.ram[this.page * 128 + this.col] = v
      if (this.mode === 1) {
        if (++this.page > this.bottom) {
          this.page = this.top
          if (++this.col > this.right) this.col = this.left
        }
      } else if (++this.col > this.right) {
        this.col = this.left
        if (this.mode === 0 && ++this.page > this.bottom) this.page = this.top
      }
    } else if (this.need) {
      this.args.push(v)
      if (--this.need) return
      let [a, b] = this.args
      if (this.cmd === 32) this.mode = a & 3
      if (this.cmd === 33) {
        this.left = this.col = a & 127
        this.right = b & 127
      }
      if (this.cmd === 34) {
        this.top = this.page = a & 7
        this.bottom = b & 7
      }
    } else if (v === 174 || v === 175) this.on = !!(v & 1)
    else if (v === 166 || v === 167) this.inverse = !!(v & 1)
    else if (v === 164 || v === 165) this.all = !!(v & 1)
    else if ((v & 248) === 176) this.page = v & 7
    else if (v < 16) this.col = (this.col & 112) | v
    else if (v < 32) this.col = ((v & 7) << 4) | (this.col & 15)
    else {
      this.cmd = v
      this.args = []
      this.need = [33, 34].includes(v)
        ? 2
        : [32, 129, 141, 168, 211, 213, 217, 218, 219].includes(v)
          ? 1
          : 0
    }
  }
}
class LCD1602 {
  constructor() {
    this.on = false
    this.p = 0
    this.ddram = new Uint8Array(128).fill(32)
    this.pos = 0
    this.hi = null
    this.four = false
  }
  begin() {}
  read() {
    return this.p
  }
  write(v) {
    let before = this.p
    this.p = v
    if (!(before & 4) || v & 6) return
    if (!this.four) {
      if ((v & 240) === 32) this.four = true
      return
    }
    if (this.hi === null) {
      this.hi = v & 240
      return
    }
    let byte = this.hi | (v >> 4)
    this.hi = null
    if (v & 1) {
      this.ddram[this.pos] = byte
      this.pos = (this.pos + (this.dec ? -1 : 1)) & 127
    } else if (byte & 128) this.pos = byte & 127
    else if (byte === 1) {
      this.ddram.fill(32)
      this.pos = 0
    } else if (byte === 2) this.pos = 0
    else if ((byte & 248) === 8) this.on = !!(byte & 4)
    else if ((byte & 252) === 4) this.dec = !(byte & 2)
  }
  get text() {
    return [0, 64].map((i) => String.fromCharCode(...this.ddram.slice(i, i + 16)))
  }
}
class LM75B {
  reg = [0, 0, 75 << 8, 80 << 8]
  ptr = 0
  begin(write, { temperature = 25 } = {}) {
    this.setting = write
    this.low = false
    if (!(this.reg[1] & 1))
      this.reg[0] = Math.round(Math.min(125, Math.max(-55, temperature)) * 8) << 5
  }
  write(v) {
    if (this.setting) {
      this.ptr = v & 3
      this.setting = false
    } else if (this.ptr === 1) this.reg[1] = v & 31
    else if (this.ptr) {
      if (this.low) this.reg[this.ptr] = this.high | (v & 128)
      else this.high = v << 8
      this.low = !this.low
    }
  }
  read() {
    if (this.ptr === 1) return this.reg[1]
    this.low = !this.low
    return (this.reg[this.ptr] >> (this.low ? 8 : 0)) & 255
  }
}
class BH1750 {
  value = 0
  mt = 69
  begin(write, { lux = 300 } = {}) {
    this.low = false
    if (write || !this.mode) return
    const scale = (this.mode & 3) === 1 ? 2 : 1
    this.value = Math.min(65535, Math.max(0, Math.round(lux * 1.2 * scale * this.mt / 69)))
    if (this.mode & 32) this.power = this.mode = 0
  }
  write(v) {
    if (v === 0) this.power = this.mode = 0
    else if (v === 1) this.power = 1
    else if (v === 7 && this.power) this.value = 0
    else if ((v & 248) === 64) this.mt = ((v & 7) << 5) | (this.mt & 31)
    else if ((v & 224) === 96) this.mt = (this.mt & 224) | (v & 31)
    else if ([16, 17, 19, 32, 33, 35].includes(v)) this.power = this.mode = v
  }
  read() {
    this.low = !this.low
    return (this.value >> (this.low ? 8 : 0)) & 255
  }
}
class EEPROM02 {
  bytes = new Uint8Array(256).fill(255)
  ptr = 0
  begin(write) {
    this.setting = write
  }
  write(v) {
    if (this.setting) {
      this.setting = false
      this.ptr = v
    } else {
      if (!this.protected) this.bytes[this.ptr] = v
      this.ptr = (this.ptr & 248) | ((this.ptr + 1) & 7)
    }
  }
  read() {
    const value = this.bytes[this.ptr]
    this.ptr = (this.ptr + 1) & 255
    return value
  }
}
export function device(type) {
  return new { IMU: Motion, OLED: SSD1306, LCD: LCD1602, LM75B, BH1750, EEPROM02 }[type]()
}
export function drawDisplay(canvas, model) {
  let c = canvas.getContext('2d'),
    w = canvas.width,
    h = canvas.height
  c.fillStyle = model?.ddram ? '#deefd8' : '#ebf8fc'
  c.fillRect(0, 0, w, h)
  if (!model?.on) return
  c.fillStyle = '#064c64'
  if (model.ram) {
    let dx = w / 128,
      dy = h / 64
    for (let i = 0; i < 1024; i++)
      for (let bit = 0; bit < 8; bit++)
        if (!!(model.all || model.ram[i] & (1 << bit)) !== model.inverse)
          c.fillRect((i % 128) * dx, ((i >> 7) * 8 + bit) * dy, dx, dy)
  } else {
    c.font = 'bold ' + Math.floor(w / 11) + 'px Consolas,monospace'
    c.textBaseline = 'middle'
    model.text.forEach((s, j) => c.fillText(s, w * 0.05, h * (0.27 + j * 0.47), w * 0.9))
  }
}
