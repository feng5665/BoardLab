// SPDX-License-Identifier: MIT
import { Runtime } from './mcu.mjs'
import { defaults, drawDisplay, pose } from './devices.mjs'
import { avr328, hex } from './chips.mjs'
import { padRole } from './library.mjs'
const $ = (id) => document.getElementById(id),
  text = (id, value) => {
    if ($(id).textContent !== value) $(id).textContent = value
  }
const opts = (id, items) =>
  $(id).replaceChildren(...items.map(([value, name]) => new Option(name, value)))
const rpc = async (op, data = {}) => {
  let r = await fetch('/firmware', {
    method: 'POST',
    headers: { 'X-BoardLab': '1' },
    body: JSON.stringify({ op, chip: avr328.id, ...data }),
  })
  if (!r.ok) throw Error(await r.text())
  return r.json()
}
const markup = `
<div class="row">
<select id="targetChip" title="当前目标"></select>
<button class="switch active" data-panel="code">编译与调试</button>
<button class="switch" data-panel="wiring">接线与外设</button>
<button class="switch" data-panel="logic">逻辑分析</button>
<button class="switch" data-panel="physical">实体烧录</button>
<i></i><span id="runstate"></span>
<button id="runCPU" class="primary">运行</button><button id="singleCPU">步进指令</button><button id="resetCPU">复位</button>
<button id="expandDock">展开</button><button id="closeDock">收起</button>
</div>
<section id="code">
<div><div class="row"><select id="files"></select><button id="addSrc">源码</button><button id="addDir">目录</button><button id="saveSrc">保存</button>
<input id="srcfile" type="file" multiple accept=".c,.cpp,.h,.hpp" hidden><input id="folderfile" type="file" webkitdirectory multiple hidden></div>
<textarea spellcheck="false" id="source" aria-label="AVR 源码"></textarea>
<div class="row"><select id="clock"><option value="8000000">8 MHz</option><option value="1000000">1 MHz</option><option value="16000000">16 MHz</option></select><button id="compile">编译</button><button id="loadImage">导入镜像</button><input type="file" id="imageFile" accept=".hex,.elf,.bin" hidden><button id="program" class="primary">虚拟烧录</button></div></div>
<div><strong>构建输出</strong>　<span id="statusline">尚未编译</span><pre id="buildLog"></pre><small id="buildHint">ELF / HEX / BIN · 导入不自动写入。仅支持平铺 C/C++ 工程，忽略脚本。</small>
<div class="row"><button id="saveBin">保存 BIN</button><button id="jump">错误行</button><button id="pcLine">当前行</button></div></div>
<div><div class="row"><strong>CPU</strong><input id="breakAt" placeholder="字节地址" class="mini"><button id="breakSet">设断点</button><button id="breakOff">清除</button></div><pre id="core"></pre>
<div class="row">UART <i></i><input class="mini" id="rx" placeholder="输入 RX"><button id="sendRX">发送</button><button id="clearSerial" class="link">清空</button></div><pre id="uart"></pre></div>
</section>
<section id="wiring" hidden><div><div class="row"><strong>器件绑定</strong><select id="device"></select><button id="remap">调整脚序</button></div>
<div class="row">7 位地址<input class="mini" id="address"><button id="setAddress">应用</button><button id="editChip">MCU 引脚</button></div>
<pre id="pinmap"></pre><small>在「器件与模型」中绑定 AVR 或 I²C 外设，核对脚序后保存。</small></div>
<div><div class="row"><strong>显示缓冲</strong><select id="displayRef"></select><i></i><span id="screenState"></span></div><canvas id="monitor" width="512" height="256"></canvas></div>
<div><strong>传感器输入</strong>
<div class="row"><label>LM75B °C<input type="number" class="mini" id="temperature" min="-55" max="125" step="0.125" value="25"></label>
<label>BH1750 lx<input type="number" class="mini" id="lux" min="0" max="65535" value="300"></label></div>
<strong>MPU6050 · 绕 Y 轴</strong>
<div class="row"><select id="motion"><option value="hold">静止倾斜</option><option value="spin">匀速旋转</option><option value="track">1 Hz 正弦轨迹</option></select><button id="homeMotion">回零</button></div>
<label>角度 °<input type="range" id="tilt" min="-180" max="180" value="0"></label>
<label>角速 °/s<input type="range" id="rate" min="-240" max="240" value="45"></label>
<label>附加 X / g<input type="range" id="acc" min="-1" max="1" step=".01" value="0"></label>
<pre id="motionText"></pre><small id="diagnosis"></small></div></section>
<section id="logic" hidden><div><div class="row"><strong>数字引脚</strong><select id="window"><option value=".0003">300 µs</option><option value=".003">3 ms</option><option value=".06">60 ms</option><option value=".2">200 ms</option></select><select id="pinChoice"></select><button id="freezeBus">暂停</button><button id="exportBus">导出 CSV</button><span id="buscursor"></span></div>
<canvas id="analyzer" width="1300" height="310"></canvas><input id="scrollBus" type="range" style="width:100%;max-width:none" min="0" max="1000" value="1000" title="暂停后拖动浏览历史"></div>
<div><div class="row"><strong>总线记录</strong><select id="filter"><option value="">全部</option><option>I²C</option><option>UART</option><option>NACK</option></select><button id="clearEvents">清空</button><span id="eventCount"></span></div><pre id="events"></pre><small>记录最近 5000 条事务与 48000 个边沿。引脚名对应 MCU 复用功能。</small></div></section>
<section id="physical" hidden><div><strong>实体设备 · ATmega328P</strong>
<label>编程器<select id="programmer"><option value="arduino">Arduino 串口引导</option><option value="stk500v1">STK500v1 串口</option></select></label>
<label>串口<input id="port" list="ports" placeholder="COM 口"><datalist id="ports"></datalist><button id="scan">刷新</button></label>
<label>波特率<select id="baud"><option>115200</option><option>57600</option><option>19200</option><option>9600</option></select></label>
<div class="row"><button id="dry">预览命令</button><button id="probe">仅读签名</button><button id="cancel">取消</button></div></div>
<div><strong>AVRDUDE · Flash 起址 0</strong><pre id="hwlog"></pre></div>
<div><strong>写入并校验</strong><small id="hwfile"></small><p>需自行确认实物芯片、引导区、供电和串口。读签名可能触发复位。写入可能覆盖原程序。禁用自动整片擦除，禁止写入熔丝。</p>
<button class="risk" id="write">确认目标并写入…</button><small>实物写入尚未验证。仅在签名为 1E 95 0F 时继续。</small></div></section>`
export class Workbench {
  constructor(api) {
    this.api = api
    this.panel = 'code'
    this.cursor = 0.75
    this.files = []
    this.hz = 8e6
    $('dock').innerHTML = markup
    const action = (id, fn) =>
      ($(id).onclick = async () => {
        try {
          await fn()
        } catch (e) {
          api.say(e.message.slice(0, 90))
        }
      })
    action('debug', () => this.open($('dock').hidden))
    action('closeDock', () => this.open(false))
    action('expandDock', () => text('expandDock', $('dock').classList.toggle('tall') ? '缩小' : '展开'))
    action('monitor', () => $('expandDock').click())
    for (let el of document.querySelectorAll('[data-panel]'))
      el.onclick = () => {
        this.panel = el.dataset.panel
        for (let other of document.querySelectorAll('[data-panel]')) {
          let on = this.panel === other.dataset.panel
          other.classList.toggle('active', on)
          $(other.dataset.panel).hidden = !on
        }

        this.paint(true)
      }
    opts(
      'pinChoice',
      avr328.pins.filter((n) => n.startsWith('P')).map((n) => [n, n]),
    )
    $('pinChoice').value = 'PB0'
    $('targetChip').onchange = () => this.pick($('targetChip').value)
    $('files').onchange = () => this.showFile()
    $('source').oninput = () => {
      if (this.file) this.file.text = $('source').value
      this.invalidate()
    }
    this.edit([{ name: 'main.c', text: '' }])
    action('addSrc', () => $('srcfile').click())
    action('addDir', () => $('folderfile').click())
    action('saveSrc', () => api.download(this.file.name, this.file.text))
    for (let el of [$('srcfile'), $('folderfile')])
      el.onchange = async () => {
        let files = [...el.files].filter((f) => /\.(c|cpp|hpp|h)$/.test(f.name))
        el.value = ''
        if (!files.length || files.length > 64 || files.reduce((a, f) => a + f.size, 0) > 1e6)
          return api.say('请选择 1–64 个 C/C++ 文件，合计限 1 MB')
        this.edit(await Promise.all(files.map(async (f) => ({ name: f.name, text: await f.text() }))))
      }
    $('clock').onchange = () => {
      this.hz = +$('clock').value
      this.invalidate()
      api.say('新时钟在下次虚拟烧录时生效')
    }
    action('compile', () => this.build('compile', { files: this.files, hz: this.hz }))
    action('loadImage', () => $('imageFile').click())
    $('imageFile').onchange = async () => {
      let f = $('imageFile').files[0]
      $('imageFile').value = ''
      if (!f || f.size > 1e6) return api.say('镜像限 1 MB')
      let ext = f.name.split('.').pop().toLowerCase(),
        address = 0
      if (ext === 'bin') {
        let a = prompt('BIN 装载字节地址，同时作为虚拟入口。非零地址只支持已重定位代码。', '0x0000')
        if (!a?.trim()) return
        address = Number(a)
      }
      if (ext !== 'elf' && !confirm('此格式不含架构信息。确认这是 ATmega328P 固件？')) return
      let bytes = new Uint8Array(await f.arrayBuffer()),
        s = ''
      for (let i = 0; i < bytes.length; i += 16384)
        s += String.fromCharCode(...bytes.subarray(i, i + 16384))
      await this.build('load', { ext, address, data: btoa(s) })
    }
    action('saveBin', () => {
      if (this.result)
        api.download(
          'boardlab.bin',
          Uint8Array.from(atob(this.result.image), (c) => c.charCodeAt(0)).slice(this.result.address),
        )
    })
    action('jump', () => this.jump($('buildLog').textContent.match(/([\w.-]+\.(?:cpp|c|h)):(\d+)/)))
    action('pcLine', () => this.jump(this.position()?.match(/(.+):(\d+)/)))
    action('program', () => {
      if (!this.result) return api.say('先编译或导入镜像')
      if (!this.target) return api.say('请先在器件与模型中绑定 AVR，按 PDIP28 顺序映射')
      if (!api.getSim()) return api.powerSettings()
      api.stop()
      api.resetTrace()
      this.images[this.target.ref] = { image: this.result, hz: this.hz }
      this.attach(api.getSim())
      text('buildHint', '已回读校验 ' + this.result.bytes + ' B · Flash ' + this.result.sha.slice(0, 8))
      api.say('虚拟 Flash 回读校验通过')
    })
    action('runCPU', () => {
      if (!this.m?.flash) return api.say('目标缺少固件，请先虚拟烧录')
      if (this.m.failed) return api.say('请复位或更换固件')
      if (this.m.sim.power && !api.getPaused()) api.pause()
      else {
        this.m.halt = ''
        api.run()
      }
    })
    action('singleCPU', () => {
      if (!this.m?.flash || this.m.failed) return api.say('请先烧录有效固件')
      this.m.halt = ''
      api.single()
    })
    action('resetCPU', () => {
      this.m?.reset()
      api.resetTrace()
      this.paint(true)
    })
    action('breakSet', () => {
      let a = $('breakAt').value
      if (!this.m || !a.trim() || !Number.isInteger(+a) || +a % 2 || +a < 0 || +a >= 32768)
        return api.say('请输入有效偶数字节地址')
      this.m.breakpoint = +a
      api.say('已设断点 ' + hex(+a))
    })
    action('breakOff', () => {
      if (this.m) this.m.breakpoint = null
      $('breakAt').value = ''
    })
    action('sendRX', () => {
      if (!this.m?.cpu) throw Error('请先运行固件')
      this.m.receive($('rx').value)
      $('rx').value = ''
    })
    action('clearSerial', () => {
      if (this.m) this.m.serial = ''
    })
    action('clearEvents', () => {
      if (this.m) {
        this.m.edges = []
        this.m.events = []
        this.m.last = {}
      }
    })
    action('editChip', () => {
      if (this.target) api.select(this.target.ref)
    })
    action('remap', () => api.select($('device').value))
    $('device').onchange = () => this.mapping()
    action('setAddress', () => {
      let id = $('device').value,
        a = $('address').value
      if (!$('address').disabled && Number.isInteger(+a) && +a > 0 && +a < 128) {
        this.settings[id] = +a
        localStorage.setItem(this.key, JSON.stringify(this.settings))
        if (this.m) {
          this.m.attach(this.m.sim)
          this.m.selected = null
        }
        this.mapping()
        api.say('已设置 ' + id + ' · ' + hex(+a))
      } else api.say('请选择 I²C 模块并填写有效 7 位地址')
    })
    for (let id of ['tilt', 'acc', 'rate', 'motion', 'temperature', 'lux']) $(id).oninput = () => this.input()
    action('homeMotion', () => {
      $('motion').value = 'hold'
      $('tilt').value = $('acc').value = 0
      this.input()
    })
    action('freezeBus', () => $('pause').click())
    $('analyzer').onpointermove = (e) => {
      this.cursor = Math.max(0, Math.min(1, (e.offsetX / $('analyzer').clientWidth - 0.1) / 0.9))
      this.paint(true)
    }
    action('exportBus', () => {
      if (!this.m) return
      let rows = [...this.m.edges, ...this.m.events].sort((a, b) => a[0] - b[0])
      api.download('logic.csv', ['time_s,channel,value', ...rows.map((r) => r.join(','))].join('\r\n'))
    })
    action('scan', async () => {
      let ports = await rpc('ports')
      opts(
        'ports',
        ports.map((x) => [x, x]),
      )
      $('port').value = ''
      $('port').placeholder = ports.length ? '选择串口' : '无设备'
      text(
        'hwlog',
        ports.length
          ? '已枚举 ' + ports.join('、') + '，请选择目标。'
          : '无已连接串口。可填写预期 COM 口，或直接预览 COM999 离线命令。',
      )
    })
    for (let [id, op] of [
      ['dry', 'plan'],
      ['probe', 'probe'],
      ['write', 'write'],
      ['cancel', 'cancel'],
    ])
      action(id, () => this.physical(op))
  }
  open(show) {
    $('dock').hidden = !show
    $('debug').classList.toggle('active', show)
    if (show) this.paint(true)
  }
  board(b) {
    this.boardData = b
    this.images = {}
    this.m = null
    this.invalidate()
    this.key = 'boardlab.public.twi:' + b.uuid
    try { this.settings = JSON.parse(localStorage.getItem(this.key) || '{}') || {} }
    catch { this.settings = {} }
    let chips = b.parts.filter((p) => p.type === 'AVR' && !p.problem)
    this.target = chips[0]
    opts(
      'targetChip',
      chips.length ? chips.map((p) => [p.ref, p.ref + ' · ATmega328P']) : [['', '未绑定 MCU']],
    )
    opts(
      'device',
      b.parts
        .filter((p) => defaults[p.type] || p.type === 'AVR')
        .map((p) => [p.ref, p.ref + ' · ' + p.type]),
    )
    opts(
      'displayRef',
      b.parts
        .filter((p) => ['LCD', 'OLED'].includes(p.type))
        .map((p) => [p.ref, p.ref + ' · ' + p.type]),
    )
    this.mapping()
    $('scrollBus').value = 1000
    $('dock').classList.remove('tall')
    text('expandDock', '展开')
    this.open(!!chips.length)
    if (this.panel === 'physical') document.querySelector('[data-panel=code]').click()
  }
  mapping() {
    let p = this.boardData.parts.find((p) => p.ref === $('device').value)
    $('address').disabled = $('setAddress').disabled = !defaults[p?.type]
    $('address').value = defaults[p?.type] ? hex(this.settings[p.ref] ?? defaults[p.type]) : ''
    text(
      'pinmap',
      !p
        ? '无已绑定器件。请在器件与模型中选择映射。'
        : p.order
            .map((n, i) => {
              let key = p.type === 'AVR' || p.portNames ? padRole(p, n) : ['VCC', 'GND', 'SCL', 'SDA', 'RESET'][i]
              return (
                p.ref +
                '.' +
                n +
                '   ' +
                (key || '—') +
                ' ' +
                (avr328.mux[key] || '') +
                ' → ' +
                (p.pins.find((q) => q.num === n)?.net || 'NC')
              )
            })
            .join('\n'),
    )
  }
  pick(ref) {
    if (!this.boardData.parts.some((p) => p.ref === ref && !p.problem && p.type === 'AVR')) return
    if (ref !== this.target?.ref) {
      this.api.stop()
      this.target = this.boardData.parts.find((p) => p.ref === ref)
      this.attach(this.api.getSim())
    }
    $('targetChip').value = ref
    $('device').value = ref
    this.mapping()
    this.open(true)
  }
  attach(sim, keep = false) {
    if (!sim || !this.target) {
      this.m = null
      return
    }
    let rec = this.images[this.target.ref]
    if (!keep || !this.m)
      this.m = new Runtime(this.target, rec?.image, rec?.hz || this.hz, this.settings)
    this.m.attach(sim)
    if (!keep) this.input()
  }
  input() {
    if (this.m)
      this.m.motion = {
        temperature: +$('temperature').value,
        lux: +$('lux').value,
        angle: +$('tilt').value,
        rate: +$('rate').value,
        acc: +$('acc').value,
        mode: $('motion').value,
        at: this.m.sim.time,
      }
  }
  invalidate() {
    this.seq = (this.seq || 0) + 1
    this.result = null
    text('statusline', '待构建')
    text('hwfile', '无产物')
    $('program').disabled = $('saveBin').disabled = true
  }
  edit(files) {
    this.files = files
    opts(
      'files',
      files.map((f, i) => [i, f.name]),
    )
    this.showFile()
    this.invalidate()
    text(
      'buildLog',
      '目标 ATmega328P · 32 KiB Flash / 2 KiB SRAM\n已接入 GPIO、Timer 0/1/2、UART0、TWI、ADC、EEPROM。其他 MCU、SPI、看门狗未接入。',
    )
  }
  showFile() {
    this.file = this.files[+$('files').value]
    $('source').value = this.file?.text || ''
  }
  async build(op, args) {
    this.invalidate()
    let seq = this.seq
    text('statusline', '处理中…')
    text('buildLog', '正在处理，请稍候')
    try {
      let r = await rpc(op, args)
      if (seq !== this.seq) return
      this.result = r
      text('statusline', r.bytes + ' B · ' + hex(r.address))
      text('buildLog', r.file + '\nSHA256 ' + r.sha + '\n' + r.log)
      text('hwfile', r.bytes + ' B · ' + r.sha.slice(0, 16) + ' · ' + r.file)
      text('buildHint', '构建产物已就绪，尚未写入。')
      $('program').disabled = $('saveBin').disabled = false
    } catch (e) {
      if (seq === this.seq) {
        text('statusline', '失败')
        text('buildLog', e.message)
        $('buildLog').scrollTop = $('buildLog').scrollHeight
        $('jump').click()
      }
    }
  }
  position() {
    return this.m?.lines[this.m?.cpu?.pc * 2]
  }
  jump(m) {
    if (!m) return this.api.say('暂无匹配的源码行')
    let i = this.files.findIndex((f) => f.name === m[1])
    if (i < 0) return
    $('files').value = i
    this.showFile()
    let a = this.file.text.split('\n'),
      n = +m[2] - 1,
      start = a.slice(0, n).reduce((s, x) => s + x.length + 1, 0)
    $('source').focus()
    $('source').setSelectionRange(start, start + (a[n]?.length || 0))
    $('source').scrollTop = Math.max(0, n - 3) * 19
  }
  async physical(op) {
    if (op === 'cancel') {
      if (this.busy) await rpc('cancel', { id: this.busy })
      return
    }
    if (this.busy || !this.result) return this.api.say('请先准备产物，或等待当前操作结束')
    let args = {
      id: this.result.id,
      programmer: $('programmer').value,
      port: $('port').value,
      baud: +$('baud').value,
    }
    if (!args.port && op === 'plan') args.port = 'COM999'
    if (op === 'write') {
      let expected = '写入 ' + args.port + ' ' + this.result.sha.slice(0, 8)
      args.confirm = prompt(
        '即将写入 ATmega328P · ' +
          args.programmer +
          ' · ' +
          args.baud +
          ' · ' +
          this.result.bytes +
          ' B。可能覆盖原程序。确认实物后逐字输入「' +
          expected +
          '」',
      )
      if (args.confirm !== expected) return text('hwlog', '已取消，未写入')
    }
    this.busy = args.id
    text('hwlog', '处理中…')
    try {
      text('hwlog', (await rpc(op, args)).log)
    } catch (e) {
      text('hwlog', e.message)
    } finally {
      this.busy = null
    }
  }
  paint(force = false) {
    if ($('dock').hidden || (!force && !window.manualFrames && performance.now() - this.lastUpdate < 75))
      return
    this.lastUpdate = performance.now()
    let m = this.m,
      c = m?.cpu,
      paused = this.api.getPaused()
    text(
      'runstate',
      m?.halt || (!this.target ? '请绑定 AVR' : !m ? '设置电源' : paused && c ? '已暂停' : m.status),
    )
    text('runCPU', m?.sim.power && !paused ? '暂停' : '运行')
    if (this.panel === 'code') {
      text(
        'core',
        c
          ? [
              'PC ' + hex(c.pc * 2) + ' · ' + (this.position() || '无行号') + ' · ' + c.cycles + ' cyc',
              ...['B', 'C', 'D'].map(
                (l) =>
                  'P' +
                  l +
                  ' ' +
                  c.data[m.ports[l].portConfig.PIN].toString(2).padStart(8, '0') +
                  ' DDR ' +
                  hex(c.data[m.ports[l].portConfig.DDR]),
              ),
              'SP ' + hex(c.SP) + ' · SREG ' + hex(c.data[95]),
              ...Array.from(
                { length: 4 },
                (_, j) =>
                  'R' +
                  j * 8 +
                  '  ' +
                  Array.from(c.data.slice(8 * j, 8 * j + 8), (x) => hex(x).slice(2)).join(' '),
              ),
            ].join('\n')
          : m?.flash
            ? 'Flash 校验通过 ' + m.sha.slice(0, 12) + ' · ' + m.hz / 1e6 + ' MHz\n点击运行或步进指令'
            : '点选板上 MCU 完成模型映射。\n编译 → 虚拟烧录 → 运行',
      )
      text('uart', m?.serial || '等待 TX 数据')
      $('uart').scrollTop = $('uart').scrollHeight
    } else if (this.panel === 'wiring') {
      let d = m?.devices.find((d) => d.ref === $('displayRef').value),
        canvas = $('monitor')
      if (canvas.height !== (d?.type === 'LCD' ? 128 : 256))
        canvas.height = d?.type === 'LCD' ? 128 : 256
      drawDisplay(canvas, d?.model)
      text('screenState', !d?.live ? '未供电' : d.model?.on ? '已开屏' : '屏幕关闭')
      let p = pose(m?.motion || {}, m?.sim.time || 0)
      text(
        'motionText',
        p.angle.toFixed(1) +
          '°  ·  ' +
          p.rate.toFixed(1) +
          ' °/s\nX ' +
          p.x.toFixed(3) +
          ' g   Z ' +
          p.z.toFixed(3) +
          ' g',
      )
      text(
        'diagnosis',
        m?.alerts.size ? [...m.alerts].join(' · ') : '姿态输入由固件经 I²C 读取。点显示区放大。',
      )
    } else if (this.panel === 'logic') this.logic(m, paused)
  }
  logic(m, paused) {
    text('freezeBus', paused ? '继续' : '暂停')
    let filter = $('filter').value,
      ev = (m?.events || []).filter(
        (x) => !filter || x[1] === filter || (filter === 'NACK' && x[2].includes('NACK')),
      )
    let end = (m?.sim.time || 0) * ($('scrollBus').value / 1000),
      span = +$('window').value,
      start = Math.max(0, end - span)
    let rows = ev.filter((x) => x[0] <= end)
    let list = rows
      .slice(-180)
      .map(([t, b, v]) => (t * 1e3).toFixed(4) + ' ms  ' + b + '  ' + v)
      .join('\n')
    if (list !== this.lastLog) {
      this.lastLog = list
      text('events', list)
      $('events').scrollTop = $('events').scrollHeight
    }
    text('eventCount', ev.length + ' 条')
    let a = $('analyzer'),
      c = a.getContext('2d'),
      w = a.width,
      h = a.height,
      x = (t) => 130 + ((t - start) / span) * (w - 130)
    c.fillStyle = '#f7fbfd'
    c.fillRect(0, 0, w, h)
    c.font = '22px Consolas'
    for (let i = 0; i <= 10; i++) {
      c.fillStyle = '#dfe9ef'
      c.fillRect(130 + i * 117, 0, 2, h)
    }
    ;['PC5', 'PC4', 'PD1', $('pinChoice').value, 'PD2'].forEach((name, j) => {
      let y = 53 + j * 60,
        last = 0,
        px = 130
      c.fillStyle = '#365062'
      c.fillText(['SCL', 'SDA', 'TXD', name, 'PD2'][j], 20, y - 10)
      c.beginPath()
      c.strokeStyle = ['#2675be', '#078675', '#a95f04', '#804bb5', '#02786e'][j]
      c.lineWidth = 3
      for (let [t, n, v] of m?.edges || []) {
        if (n !== name) continue
        if (t < start) {
          last = v
          continue
        }
        if (t > start + span) break
        c.moveTo(px, y - last * 36)
        px = x(t)
        c.lineTo(px, y - last * 36)
        last = v
        c.lineTo(px, y - last * 36)
      }
      c.moveTo(px, y - last * 36)
      c.lineTo(w, y - last * 36)
      c.stroke()
    })
    c.fillStyle = '#c75c46'
    c.fillRect(130 + this.cursor * (w - 130), 0, 2, h)
    text('buscursor', ((start + span * this.cursor) * 1e3).toFixed(4) + ' ms')
  }
}
