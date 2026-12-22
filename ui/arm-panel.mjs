// SPDX-License-Identifier: MIT
import { modules, wiring, pinout } from './links.mjs'
const $ = (id) => document.getElementById(id),
  hex = (n) => '0x' + n.toString(16).toUpperCase(),
  txt = (id, s) => ($(id).textContent = s)
async function rpc(op, o = {}) {
  let res = await fetch('/arm', {
    method: 'POST',
    headers: { 'X-BoardLab': '1' },
    body: JSON.stringify({ ...o, op }),
  })
  if (!res.ok) throw Error(await res.text())
  return res.json()
}
export function edges(trace) {
  let rows = []
  for (let [cycle, val, dc, cs, div, mode, mask] of trace)
    for (let i = 0; i < 16; i++) {
      let t = cycle + (div / 2) * (i + 1),
        clk = mask & 8 ? (mode >> 1) ^ ((i + 1) & 1) : 0,
        mosi = mask & 4 ? (val >> (7 - (i >> 1))) & 1 : 0
      rows.push([t, t / 8, clk, mosi, cs, dc, hex(val), mode, 8000000 / div, mask])
    }
  return rows
}
export class ArmPanel {
  constructor(api) {
    Object.assign(this, api)
    this.cpu = this.display = this.bl = true
    this.holds = new Map()
    this.queue = Promise.resolve()
    this.debt = this.busy = 0
    $('play').innerHTML =
      '<div class="row"><strong>显示控制器</strong><i></i><small>ILI9341　240 × 320　RGB565</small></div><div id="glass"><canvas id="panel" width="240" height="320"></canvas></div><div id="chipstat"></div><button id="quick" class="primary">上电</button><small>点击彩屏放大　·　需先虚拟烧录</small><div class="row mount"><button id="unplug">拔下核心板</button><button id="unlcd">拔下屏幕</button><button id="light">关背光</button></div><small id="fit"></small>'
    $('armDock').innerHTML =
      '<div class="row"><strong id="armTarget"></strong><select id="socket"></select><button id="make">编译</button><button id="burn" class="primary">虚拟烧录</button><button id="runArm">运行</button><button id="pauseArm">暂停</button><button id="singleArm">单步</button><button id="resetArm">复位</button><button id="imageArm">导入镜像</button><button id="scopeArm">SPI</button><button id="realArm">实体预览</button><i></i><button id="exitArm">收起</button></div><div class="armSplit"><div><textarea id="codeArm" spellcheck="false"></textarea><div class="row"><button id="saveArm">保存 C</button><button id="loadArm">载入 C</button><button id="lineArm">错误行</button><button id="mapArm">排母映射</button><input id="armFile" hidden type="file"><small id="capArm"></small></div></div><pre id="outArm"></pre><pre id="regArm"></pre></div>'
    const click = (id, fn) =>
      ($(id).onclick = async () => {
        try {
          await fn()
        } catch (e) {
          this.fail(e)
        }
      })
    const updateMount = () => {
      txt('armTarget', this.binding.target)
      $('unplug').hidden = this.binding.direct
      $('mapArm').textContent = this.binding.direct ? '芯片引脚' : '排母映射'
    }
    for (let p of this.b.parts.filter((p) => ['STM_A', 'F103'].includes(p.type)))
      $('socket').add(new Option(p.ref + (p.type === 'F103' ? ' / LQFP' + p.order.length : ' / A'), p.ref))
    $('socket').value = this.binding.parts[0]?.ref || ''
    updateMount()
    $('socket').onchange = () => {
      this.power(false)
      if (this.token) rpc('dispose', { token: this.token }).catch(() => {})
      this.token = this.item = this.status = this.screen = null
      txt('capArm', '')
      txt('regArm', '')
      txt('outArm', '目标已切换，请重新编译或导入镜像。')
      this.binding = modules(this.b, [$('socket').value])
      this.cpu = true
      updateMount()
      this.attach(this.get().sim)
    }
    click('unplug', () => this.lift(false))
    click('unlcd', () => this.lift(true))
    click('light', () => {
      this.bl = !this.bl
      txt('light', this.bl ? '关背光' : '开背光')
      this.request(0)
    })
    click('quick', () => this.power(!this.get().power))
    click('panel', () => {
      let el = this.dialog('ILI9341 · 控制器显存')
      el.innerHTML =
        '<canvas id="largeTft" width="240" height="320" style="display:block;margin:auto;width:min(440px,50vh);image-rendering:pixelated"></canvas>'
      this.paintScreen()
    })
    click('make', async () => {
      txt('outArm', 'ARM GCC 编译中…')
      this.item = null
      this.item = await rpc('compile', { chip: this.binding.target, code: $('codeArm').value })
      this.report()
    })
    click('burn', () => this.burn())
    click('runArm', () => this.power(true))
    click('pauseArm', () => this.set(this.get().power, true))
    click('singleArm', () => this.single())
    click('resetArm', () => this.request(0, { reset: 1 }))
    click('exitArm', () => this.toggle())
    click('saveArm', () => this.download('app.c', $('codeArm').value))
    click('loadArm', () => this.pick(true))
    click('imageArm', () => this.pick(false))
    click('lineArm', () => {
      let line = +($('outArm').textContent.match(/app\.c:(\d+):/)?.[1] || 1),
        t = $('codeArm'),
        i =
          t.value
            .split('\n')
            .slice(0, line - 1)
            .join('\n').length + (line > 1 ? 1 : 0)
      t.focus()
      t.setSelectionRange(i, t.value.indexOf('\n', i) < 0 ? t.value.length : t.value.indexOf('\n', i))
      t.scrollTop = Math.max(0, line * 19 - 70)
    })
    click('scopeArm', () => this.analyze())
    click('realArm', () => {
      let el = this.dialog('实体烧录 · 仅生成离线命令')
      el.innerHTML =
        this.binding.target + '　ST-LINK / SWD　0x08000000　写后校验<br><select id="khz"><option>1000</option><option>4000</option><option>400</option><option>100</option></select> kHz　<button id="plan">预览</button> <button id="cancelArm">取消</button><pre id="cmdArm"></pre>'
      click('cancelArm', () => $('modal').close())
      click('plan', async () =>
        txt(
          'cmdArm',
          (await rpc('plan', { id: this.item?.id, chip: this.binding.target, khz: $('khz').value })).log,
        ),
      )
    })
    click('mapArm', () => {
      let el = this.dialog('封装与排母 · 在器件与模型中修改脚序')
      el.textContent = this.binding.keys
        .flatMap((row, j) =>
          row.map((pin, i) => {
            let role = this.binding.direct && !j ? this.binding.signals[i] : pinout[j][i],
              q = this.b.pads.find((p) => p.key === pin)
            return (
              pin +
              '   ' +
              role +
              '   LQFP' + this.binding.signals.length + ' ' +
              (this.binding.direct && !j ? i + 1 : this.binding.signals.indexOf(role) + 1 || '电源') +
              '   ' +
              q?.net
            )
          }),
        )
        .join('\n')
    })
    this.paintScreen()
    txt('outArm', '请载入 C 源码或导入镜像。执行需要安装 STM32 后端。')
    $('codeArm').oninput = () => {
      this.item = null
    }
  }
  report() {
    txt('capArm', this.item.size + ' B / ' + this.item.kib + ' KiB')
    txt('outArm', this.item.log + '\nSHA256 ' + this.item.sha)
  }
  fail(e) {
    if (this.dead) return
    txt('outArm', e.message)
    this.say(e.message.slice(-120))
  }
  pick(source) {
    let f = $('armFile')
    f.accept = source ? '.c' : '.elf,.hex,.bin'
    f.value = ''
    f.onchange = async () => {
      try {
        let a = f.files[0]
        if (!a) return
        if (source) {
          $('codeArm').value = await a.text()
          this.item = null
          return
        }
        if (a.size > 1e6) throw Error('镜像过大')
        let ext = a.name.split('.').pop().toLowerCase(),
          address = ext === 'bin' ? Number(prompt('请输入 BIN 地址 0x08000000')) : 0
        let data = ''
        for (let v of new Uint8Array(await a.arrayBuffer())) data += String.fromCharCode(v)
        this.item = await rpc('load', { chip: this.binding.target, data: btoa(data), ext, address })
        this.report()
      } catch (e) {
        this.fail(e)
      }
    }
    f.click()
  }
  attach(s) {
    this.sim = s
    let msg = this.binding.issues.join(' · ')
    txt('fit', msg || (this.binding.direct ? 'LQFP' + this.binding.signals.length + ' · 请接好全部电源与地' : '断电后插拔'))
    this.warning = msg
  }
  toggle() {
    $('armDock').hidden = !$('armDock').hidden
    $('debug').classList.toggle('active', !$('armDock').hidden)
  }
  async burn() {
    if (!this.item) throw Error('先编译或导入 STM32 镜像')
    const binding = this.binding
    let q = await rpc('burn', { id: this.item.id, chip: binding.target })
    if (this.dead || binding !== this.binding) {
      rpc('dispose', q)
      return
    }
    if (this.token) rpc('dispose', { token: this.token })
    this.token = q.token
    this.sha = q.sha
    this.status = null
    this.screen = null
    this.debt = 0
    this.power(false)
    txt('chipstat', this.binding.target + ' · Flash ' + q.sha.slice(0, 10))
    this.paintScreen()
    $('outArm').textContent += '\n虚拟 Flash 回读一致 · ' + q.sha
    this.say('虚拟烧录完成，点击运行')
  }
  power(p) {
    if (p && !this.token) {
      this.set(false, false)
      return this.say('请先导入固件并虚拟烧录')
    }
    if (p && !this.get().sim) return this.say('请设置正负电源')
    this.set(p, false)
    this.debt = 0
    this.origin = null
    if (!p) {
      this.holds.clear()
      this.request(0, { reset: 1 })
    }
    txt('quick', p ? '断电' : '上电')
  }
  lift(screen) {
    if (this.get().power) return this.say('请先断电')
    if (screen) this.display = !this.display
    else this.cpu = !this.cpu
    for (let [i, p] of this.binding.parts.entries()) {
      if (!p || screen !== (i === 2)) continue
      let obj = this.view.bodies[p.ref]?.plug
      if (!obj) continue
      obj.visible = screen ? this.display : this.cpu
      obj.traverse((q) => (q.userData.removed = !obj.visible))
      this.view.r.shadowMap.needsUpdate = true
      this.view.dirty = true
    }
    txt('unplug', this.cpu ? '拔下核心板' : '插回核心板')
    txt('unlcd', this.display ? '拔下屏幕' : '插回屏幕')
    this.request(0)
  }
  capture(ref, on) {
    if (on) this.holds.set(ref, (this.status?.cycles || 0) + 560000)
  }
  single() {
    if (!this.token || !this.sim) return this.say('请先接线并虚拟烧录')
    this.set(true, true)
    return this.request(1, { step: 1 })
  }
  tick(ms) {
    const { power, paused } = this.get()
    if (!this.token || !power || paused) {
      this.speed = 0
      this.origin = null
      return
    }
    this.debt = Math.min(180, this.debt + ms)
    if (this.busy || this.debt < 3) return
    let n = Math.min(this.debt, 65)
    this.debt -= n
    this.request(n)
  }
  request(ms, opts = {}) {
    if (!this.token || !this.sim || this.dead) return Promise.resolve()
    this.busy++
    let token = this.token
    this.queue = this.queue
      .then(async () => {
        if (this.dead || token !== this.token) return
        let { power, probes, trace } = this.get(),
          s = this.sim,
          pressed = new Set(this.keys)
        for (let [r, t] of this.holds)
          if (t > (this.status?.cycles || 0)) pressed.add(r)
          else this.holds.delete(r)
        let con = wiring(s, this.binding, pressed, this.cpu, this.display, this.bl, this.status || {})
        this.warning = this.binding.issues.join(' · ') || (power ? con.issue : '')
        let res = await rpc('advance', {
          token,
          clocks: Math.round(ms * 8000),
          ...con,
          run: power && con.run && !this.binding.issues.length,
          tft: power && con.tft,
          trace: 8,
          ...opts,
        })
        if (this.dead || token !== this.token) return
        this.status = res
        if (this.get().power !== power) return
        if (res.error) {
          this.set(power, true)
          this.warning = 'CPU 异常 ' + res.error + '  PC ' + hex(res.regs[15])
        }
        let now = performance.now()
        if (!this.origin || res.cycles < this.origin[1]) this.origin = [now, res.cycles]
        if (now - this.origin[0] >= 500) {
          this.speed = (res.cycles - this.origin[1]) / 8000 / (now - this.origin[0])
          this.origin = [now, res.cycles]
        }
        if (res.screen) this.screen = res.screen
        if (res.screen || this.lit !== res.light || !power) {
          this.lit = res.light
          this.paintScreen()
        }
        wiring(s, this.binding, pressed, this.cpu && power, this.display, this.bl, res)
        s.controls(power, pressed)
        for (let i = 0; i < (s.ramp === s.volts ? 2 : 65); i++) s.step()
        s.time = res.cycles / 8e6
        let fast = this.binding.keys[2]
        if (res.bytes !== this.lastBytes && res.trace.length) {
          for (let e of edges(res.trace)) {
            let v = probes.slice(2).map((k) => {
              let j = fast.findIndex(
                (q) =>
                  s.pin[k] === s.pin[q] ||
                  s.res.some(
                    ([u, v, r]) => r <= 100 && [u, v].includes(s.pin[k]) && [u, v].includes(s.pin[q]),
                  ),
              )
              return j >= 2 && j <= 5 ? s.volts * e[{ 2: 3, 3: 2, 4: 4, 5: 5 }[j]] : s.read(k)
            })
            trace.add(...v, e[0] / 8e6, 0)
          }
        } else trace.add(s.read(probes[2]), s.read(probes[3]), s.time, 0)
        this.lastBytes = res.bytes
        txt(
          'chipstat',
          power
            ? 'SPI1  ·  ' + res.bytes.toLocaleString() + ' B　/　' + res.pixels.toLocaleString() + ' px'
            : this.binding.target + '　·　虚拟 Flash 已就绪',
        )
        txt(
          'regArm',
          'PC  ' +
            hex(res.regs[15]) +
            '   SysTick  ' +
            res.irq +
            '\nGPIOA ' +
            hex(res.pa) +
            '  PB 输入 ' +
            hex(res.idr) +
            '\n' +
            res.regs.map((v, j) => 'R' + j + ' ' + hex(v)).join('  ') +
            '\nUART1 · 9600\n' +
            res.uart.slice(-300),
        )
        return res
      })
      .catch((e) => {
        this.set(false, true)
        this.fail(e)
      })
      .finally(() => this.busy--)
    return this.queue
  }
  paintScreen() {
    let c = $('panel'),
      g = c.getContext('2d'),
      lit = this.lit && this.screen && this.display && this.get().power
    if (!lit) {
      g.fillStyle = '#e8f0f3'
      g.fillRect(0, 0, 240, 320)
    } else {
      let data = atob(this.screen),
        im = g.createImageData(240, 320),
        d = im.data
      for (let i = 0, k = 0; i < data.length; i += 2, k += 4) {
        let v = data.charCodeAt(i) * 256 + data.charCodeAt(i + 1)
        d[k] = ((v >> 11) * 255) / 31
        d[k + 1] = (((v >> 5) & 63) * 255) / 63
        d[k + 2] = ((v & 31) * 255) / 31
        d[k + 3] = 255
      }
      g.putImageData(im, 0, 0)
    }
    let mon = this.view.bodies[this.binding.parts[2]?.ref]?.tft
    if (mon) {
      mon.canvas.getContext('2d').drawImage(c, 0, 0)
      mon.map.needsUpdate = true
      this.view.dirty = true
    }
    $('largeTft')?.getContext('2d').drawImage(c, 0, 0)
    $('glass').dataset.off = lit
      ? ''
      : !this.get().power
        ? '待上电'
        : !this.display
          ? '未安装屏幕'
          : !this.cpu
            ? '未安装核心板'
            : !this.bl
              ? '背光已关'
              : '等待显示指令'
  }
  async analyze() {
    this.set(this.get().power, true)
    let v = await this.request(0, { trace: 4096 })
    if (!v) return
    let el = this.dialog('SPI1 · 冻结采样 / 最近 4096 字节')
    el.innerHTML =
      '<div class="row"><select id="sf"><option>全部</option><option>命令</option><option>数据</option></select><button id="spiCSV">导出边沿 CSV</button></div><canvas id="wave" width="960" height="198"></canvas><input type="range" id="cursorArm" min="0"><pre id="bytesArm"></pre>'
    let list,
      slider = $('cursorArm')
    function update() {
      let offset = +slider.value,
        rows = list.slice(offset, offset + 8),
        pts = edges(rows),
        g = $('wave').getContext('2d')
      g.fillStyle = '#f3f8fa'
      g.fillRect(0, 0, 960, 198)
      g.font = '17px monospace'
      for (let [j, name] of ['SCK', 'MOSI', 'CS', 'DC'].entries()) {
        g.fillStyle = '#233e5b'
        g.fillText(name, 7, 32 + j * 46)
        g.strokeStyle = ['#007b80', '#cf7335', '#507bd3', '#9550ba'][j]
        g.lineWidth = 2
        g.beginPath()
        pts.forEach((p, i) => {
          let x = 65 + i * 6.9,
            y = 38 + j * 46
          g.lineTo(x, y - 24 * (pts[i - 1] || p)[j + 2])
          g.lineTo(x, y - 24 * p[j + 2])
          g.lineTo(x + 6.9, y - 24 * p[j + 2])
        })
        g.stroke()
      }
      txt(
        'bytesArm',
        rows
          .map(
            ([t, b, d, c, n, m, mask]) =>
              (t / 8).toFixed(3) +
              ' µs   ' +
              hex(b) +
              '   ' +
              (d ? 'DATA' : 'CMD') +
              '   CS ' +
              c +
              '   MODE ' +
              m +
              '   ' +
              8 / n +
              ' MHz   接线 ' +
              hex(mask),
          )
          .join('\n') || '尚未采到 SPI 事务',
      )
    }
    function filter() {
      let k = $('sf').selectedIndex
      list = v.trace.filter((r) => !k || r[2] === k - 1)
      slider.max = Math.max(0, list.length - 8)
      slider.value = slider.max
      update()
    }
    slider.oninput = update
    $('sf').onchange = filter
    filter()
    $('spiCSV').onclick = () =>
      this.download('spi.csv', ['cycle,us,SCK,MOSI,CS,DC,byte,mode,Hz,links', ...edges(list)].join('\n'))
  }
  destroy() {
    this.dead = true
    if (this.token) rpc('dispose', { token: this.token }).catch(() => {})
    $('armDock').hidden = true
    $('debug').classList.remove('active')
    $('play').replaceChildren()
  }
}
