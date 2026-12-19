// SPDX-License-Identifier: MIT
import * as A from './avr.mjs'
import { device, defaults, pose } from './devices.mjs'
import { avr328, hex } from './chips.mjs'
import { avrNumbers } from './library.mjs'
export class Runtime {
  constructor(part, image, hz = 8e6, settings = {}) {
    this.part = part
    this.hz = hz
    this.settings = settings
    this.motion = {}
    this.lines = image?.lines || {}
    this.events = []
    this.edges = []
    this.serial = ''
    this.last = {}
    this.alerts = new Set()
    if (image) {
      this.flash = new Uint16Array(avr328.flash / 2).fill(65535)
      let bytes = Uint8Array.from(atob(image.image), (c) => c.charCodeAt(0)),
        dest = new Uint8Array(this.flash.buffer)
      if (
        !bytes.length ||
        bytes.length > dest.length ||
        image.chip !== avr328.id ||
        image.address % 2 ||
        image.address >= bytes.length
      )
        throw Error('镜像与芯片不匹配')
      dest.set(bytes)
      if (!bytes.every((v, i) => v === dest[i])) throw Error('Flash 回读不一致')
      this.entry = image.address / 2
      this.verified = bytes.length
      this.sha = image.sha
    }
    this.status = this.flash ? '已校验 · 等待供电' : '未烧录固件'
  }
  attach(sim) {
    this.selected = null
    this.sim = sim
    sim.mcu = this
    sim.drives = new Map()
    sim.dirty = true
    this.alerts.clear()
    const pins = (p) => p.order.map((n) => sim.pin[p.ref + '.' + n])
    let arr = avrNumbers(this.part).map((n) => n == null ? null : sim.pin[this.part.ref + '.' + n])
    this.pins = Object.fromEntries(avr328.pins.map((s, i) => [s, arr[i]]))
    let old = this.devices || []
    this.devices = sim.b.parts
      .filter((p) => defaults[p.type] && !p.problem)
      .map((p) => {
        let [v, g, scl, sda, extra] = pins(p)
        let prev = old.find((x) => x.ref === p.ref)
        return {
          ref: p.ref,
          type: p.type,
          v,
          g,
          scl,
          sda,
          rst: p.type === 'OLED' ? extra : null,
          wp: p.type === 'EEPROM02' ? extra : null,
          address: this.settings[p.ref] ?? defaults[p.type],
          model: prev?.model,
          memory: prev?.memory,
          live: prev?.live,
        }
      })
    this.resample = true
    if (this.cpu) {
      this.syncPorts()
      for (let [name, v] of Object.entries(this.bus))
        this.drive(name, name.startsWith('PC') && v ? 2 : v)
    }
  }
  reset() {
    this.cpu = null
    this.halt = ''
    this.failed = false
    this.bus = {}
    this.selected = null
    this.sim.drives.clear()
    this.sim.dirty = true
    this.resample = true
    this.status = this.flash ? '等待复位释放' : '未烧录固件'
  }
  boot() {
    let cpu = (this.cpu = new A.CPU(this.flash, avr328.sram))
    cpu.pc = this.entry
    this.base = this.sim.time
    this.budget = 0
    this.bus = {}
    this.status = '执行中'
    this.ports = {}
    for (let letter of 'BCD') {
      let port = (this.ports[letter] = new A.AVRIOPort(cpu, A['port' + letter + 'Config']))
      port.addListener(() => this.syncPort(letter))
    }
    for (let n of [0, 1, 2]) new A.AVRTimer(cpu, A['timer' + n + 'Config'])
    this.adc = new A.AVRADC(cpu, A.adcConfig)
    this.eeprom ??= new A.EEPROMMemoryBackend(1024)
    new A.AVREEPROM(cpu, this.eeprom, A.eepromConfig)
    this.rxQueue = []
    this.uart = new A.AVRUSART(cpu, A.usart0Config, this.hz)
    this.uart.onByteTransmit = (v) => {
      if (this.uart.txEnable) this.tx(v)
    }
    this.uart.onRxComplete = () => this.receive()
    this.twi = new A.AVRTWI(cpu, A.twiConfig, this.hz)
    for (let [reg, label] of [
      [0x4c, 'SPI'],
      [0x60, 'WDT'],
    ]) {
      cpu.writeHooks[reg] = (v) => {
        if (v) this.alerts.add(label + ' 未接入，数据无效')
        cpu.data[reg] = v
        return true
      }
    }
    this.i2c()
    this.syncPorts()
    this.inputs()
    this.log('CPU', 'RESET')
  }
  get time() {
    return this.cpu ? this.base + this.cpu.cycles / this.hz : this.sim.time
  }
  log(bus, data) {
    this.events.push([this.time, bus, data])
    if (this.events.length > 5000) this.events.splice(0, 500)
  }
  edge(name, v) {
    if (this.last[name] === v) return
    this.last[name] = v
    this.edges.push([this.time, name, v])
    if (this.edges.length > 48000) this.edges.splice(0, 4000)
  }
  drive(name, state) {
    let s = this.sim,
      p = this.pins,
      old = s.drives.get(name)
    if (p[name] == null || old?.state === state || (state === 2 && !old)) return
    if (state === 2) s.drives.delete(name)
    else s.drives.set(name, { state, a: p[name], b: state ? p.VCC : p.GND, r: state === 3 ? 30000 : 25 })
    s.dirty = true
  }
  syncPort(l) {
    for (let i = 0; i < (l === 'C' ? 6 : 8); i++) {
      let name = 'P' + l + i,
        state = this.ports[l].pinState(i)
      if (this.bus[name] != null) continue
      this.drive(name, state)
      if (state < 2) this.edge(name, state)
    }
  }
  syncPorts() {
    for (let l of 'BCD') this.syncPort(l)
  }
  inputs() {
    let U = this.sim.U,
      p = this.pins,
      g = U[p.GND],
      v = U[p.VCC] - g
    this.adc.avcc = U[p.AVCC] - g
    this.adc.aref = U[p.AREF] - g
    for (let i = 0; i < 6; i++) this.adc.channelValues[i] = U[p['PC' + i]] - g
    for (let l of 'BCD')
      for (let i = 0; i < (l === 'C' ? 6 : 8); i++) {
        let name = 'P' + l + i,
          val = U[p[name]] - g,
          port = this.ports[l]
        if (p[name] != null && port.pinState(i) >= 2 && this.bus[name] == null) {
          if (val < 0.3 * v || val > 0.6 * v) {
            let bit = val > 0.6 * v
            port.setPin(i, bit)
            this.edge(name, +bit)
          }
        }
      }
    for (let [k, d] of this.sim.drives)
      if (d.r === 25 && Math.abs(U[d.a] - U[d.b]) > 1) this.alerts.add(k + ' 输出争用 / 短路')
  }
  override(name, v, od = false) {
    this.bus[name] = v
    this.drive(name, od && v ? 2 : v)
    this.edge(name, v)
  }
  receive(str = '') {
    if (!this.uart?.rxEnable || !this.cpu) {
      if (str) throw Error('固件尚未启用 UART 接收')
      return
    }
    this.rxQueue.push(...new TextEncoder().encode(str.slice(0, 128)))
    if (!this.rxQueue.length) return
    let v = this.rxQueue[0]
    if (this.uart.writeByte(v)) {
      this.rxQueue.shift()
      this.log('UART', 'RX ' + hex(v))
      let period = Math.max(1, Math.round(this.hz / this.uart.baudRate))
      this.override('PD0', 0)
      for (let j = 0; j <= 8; j++)
        this.cpu.addClockEvent(() => this.override('PD0', j === 8 ? 1 : (v >> j) & 1), period * (j + 1))
    }
  }
  tx(v) {
    let cpu = this.cpu,
      period = Math.max(1, Math.round(this.hz / this.uart.baudRate))
    this.serial = (this.serial + String.fromCharCode(v)).slice(-4096)
    this.log('UART', hex(v) + ' ' + (v >= 32 ? String.fromCharCode(v) : '') + ' @' + this.uart.baudRate)
    this.override('PD1', 0)
    for (let i = 0; i <= 8; i++)
      cpu.addClockEvent(() => this.override('PD1', i === 8 ? 1 : (v >> i) & 1), period * (i + 1))
  }
  updateDevices() {
    let { U } = this.sim
    for (let d of this.devices) {
      let v = U[d.v] - U[d.g],
        ok =
          (d.g === this.sim.g ||
            this.sim.bridges.some(([a, b]) => [a, b].includes(d.g) && [a, b].includes(this.sim.g))) &&
          v >= 2.4 &&
          v <= 5.5 &&
          Math.abs(U[d.g]) < 0.3 &&
          (d.rst == null || U[d.rst] > v * 0.6)
      if (ok !== d.live) {
        d.live = ok
        d.model = ok ? device(d.type) : null
        if (ok && d.type === 'EEPROM02') {
          d.memory ??= d.model.bytes
          d.model.bytes = d.memory
        }
        if (!ok && this.selected === d) this.selected = null
      }
      if (ok && d.wp != null) d.model.protected = U[d.wp] - U[d.g] > v * 0.6
    }
  }
  connect(addr, write) {
    let s = this.sim,
      p = this.pins
    const linked = (a, b) =>
      a === b || s.bridges.some(([x, y]) => (x === a && y === b) || (x === b && y === a))
    let matches = this.devices.filter(
      (d) => d.live && d.address === addr && linked(d.scl, p.PC5) && linked(d.sda, p.PC4),
    )
    let bad = linked(p.PC4, p.PC5)
    for (let key of ['PC4', 'PC5']) {
      if (
        !s.res.some(
          ([a, b, r]) =>
            r <= 50000 &&
            ((linked(a, p[key]) && linked(b, p.VCC)) || (linked(b, p[key]) && linked(a, p.VCC))),
        )
      ) {
        this.alerts.add(key + ' 缺少外部上拉')
        bad = true
      }
      if (
        s.bridges.some(
          ([a, b]) => [a, b].includes(p[key]) && ([a, b].includes(p.GND) || [a, b].includes(p.VCC)),
        )
      )
        bad = true
    }
    if (bad) this.alerts.add('总线未释放或接线异常')
    if (matches.length > 1) this.alerts.add(hex(addr) + ' 地址冲突')
    let d = (this.selected = bad || matches.length !== 1 ? null : matches[0])
    if (d && !write && d.type === 'OLED') this.selected = null
    this.writing = write
    this.selected?.model.begin(write, this.motion, this.time)
    return !!this.selected
  }
  i2c() {
    const t = this.twi,
      cpu = this.cpu,
      sda = (v) => this.override('PC4', v, true),
      scl = (v) => this.override('PC5', v, true)
    const half = () => Math.max(2, Math.round(this.hz / t.sclFrequency / 2))
    const delay = (f, k = 1) => cpu.addClockEvent(f, half() * k)
    const byte = (v, ack, desc, done) => {
      let n = 0
      const bit = () => {
        scl(0)
        if (n === 9) {
          sda(1)
          this.log('I²C', desc + ' ' + (ack ? 'ACK' : 'NACK'))
          done()
          return
        }
        sda(n === 8 ? +!ack : (v >> (7 - n)) & 1)
        n++
        delay(() => {
          scl(1)
          delay(bit)
        })
      }
      bit()
    }
    t.eventHandler = {
      start: (repeat) => {
        sda(1)
        scl(1)
        delay(() => {
          sda(0)
          this.log('I²C', repeat ? 'Sr' : 'START')
          delay(() => {
            scl(0)
            t.completeStart()
          })
        })
      },
      stop: () => {
        scl(0)
        sda(0)
        delay(() => {
          scl(1)
          delay(() => {
            sda(1)
            this.log('I²C', 'STOP')
            this.selected = null
            t.completeStop()
          })
        })
      },
      connectToSlave: (a, w) => {
        let ack = this.connect(a, w)
        byte(a * 2 + !w, ack, hex(a) + (w ? ' W' : ' R'), () => t.completeConnect(ack))
      },
      writeByte: (v) => {
        let d = this.selected
        byte(v, !!d, 'W ' + hex(v), () => {
          if (d && d === this.selected && d.model) {
            d.model.write(v)
            d.model.rev = (d.model.rev || 0) + 1
          }
          t.completeWrite(!!d && d === this.selected)
        })
      },
      readByte: (ack) => {
        let v = this.selected?.model?.read() ?? 255
        byte(v, ack, 'R ' + hex(v), () => t.completeRead(v))
      },
    }
  }
  step(single = false) {
    let s = this.sim,
      p = this.pins,
      U = s.U
    if (s.sampled || this.resample) {
      this.updateDevices()
      if (this.cpu) this.inputs()
      this.resample = false
    }
    if (!this.flash) return
    const v = U[p.VCC] - U[p.GND]
    const grounded = (n) => n === s.g || s.bridges.some(([a,b]) =>
      (a === n && b === s.g) || (a === s.g && b === n))
    let reason = !s.power
      ? '断电'
      : v < (this.hz > 1e7 ? 4.5 : 2.7) || v > 5.5 || U[p.AVCC] < 2.7 || !grounded(p.GND) || !grounded(p.GND2)
        ? '供电 / 地线异常'
        : U[p.RESET] < v * 0.6
          ? '复位有效'
          : ''
    if (reason) {
      if (this.cpu) this.reset()
      this.status = reason
      return
    }
    if (!this.cpu) this.boot()
    if (this.halt) return
    let c = this.cpu
    this.budget = single ? c.cycles + 1 : this.budget + s.dt * this.hz
    try {
      while (c.cycles < this.budget) {
        if (!single && this.breakpoint === 2 * c.pc && this.skip !== c.pc) {
          this.skip = c.pc
          this.halt = '命中断点'
          this.budget = c.cycles
          break
        }
        this.skip = null
        A.avrInstruction(c)
        c.tick()
        if (single) {
          this.budget = c.cycles
          this.sim.time = this.base + c.cycles / this.hz
          break
        }
      }
    } catch (e) {
      this.halt = e.message + ' · PC ' + hex(c.pc * 2)
      this.failed = true
    }
  }
}
