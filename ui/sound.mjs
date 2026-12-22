// SPDX-License-Identifier: MIT
const $ = (id) => document.getElementById(id)
export class Sound {
  constructor() {
    this.enabled = this.pending = false
    this.level = 0.08
    this.error = ''
    try { this.choice = localStorage.boardlabPublicSink || '' } catch { this.choice = '' }
    this.token = crypto.randomUUID()
    $('sink').onfocus = () => this.refresh()
    setInterval(() => {
      if (this.enabled && !this.pending) this.refresh()
    }, 2600)
    $('sink').onchange = () => {
      this.mute()
      this.listWarning = this.error = ''
      this.choice = $('sink').value
      try { localStorage.boardlabPublicSink = this.choice } catch {}
      this.status()
      $('sink').blur()
    }
    addEventListener('pagehide', () => this.mute())
  }
  async rpc(op, body = {}) {
    const response = await fetch('/audio', {
      method: 'POST',
      headers: { 'X-BoardLab': '1' },
      body: JSON.stringify({ token: this.token, op, ...body }),
      keepalive: op === 'stop',
      signal: AbortSignal.timeout(4500),
    })
    if (!response.ok) throw Error(await response.text())
    let value = await response.json()
    if (value.error) throw Error(value.error)
    return value
  }
  status() {
    const id = this.actual || this.choice || this.list?.system,
      d = this.list?.devices.find((x) => x.id === id)
    $('route').textContent =
      this.error || this.listWarning ||
      (!d
        ? '设备离线 · 请重新选择'
        : (this.actual ? 'WASAPI 已连接 · ' : '待启用 · ') +
          d.name.split(' (')[0] +
          (d.mute ? ' · 系统静音' : ' · 系统 ' + Math.round(d.volume * 100) + '%'))
    $('route').title = this.actual
      ? d?.name +
        ' / ' +
        this.actual +
        ' / ' +
        this.rate +
        ' Hz / ' +
        this.channels +
        ' 声道 / PID ' +
        this.pid
      : '连接状态不代表实物声压'
  }
  async devices() {
    // Focus and enable can overlap. Only run one Windows device query at a time.
    if (this.query) return this.query
    this.query = this.rpc('list').then((list) => {
      if (!Array.isArray(list?.devices)) throw Error('无法读取输出设备')
      const names = JSON.stringify(list.devices.map((d) => [d.id, d.name]))
      if (this.names !== names) {
        const options = [new Option('跟随系统', ''), ...list.devices.map((d) => new Option(d.name, d.id))]
        if (!options.some((o) => o.value === this.choice))
          options.push(new Option('上次设备已离线', this.choice))
        $('sink').replaceChildren(...options)
        $('sink').value = this.choice
        this.names = names
      }
      this.listWarning = ''
      this.list = list
      return list
    }).finally(() => { this.query = null })
    return this.query
  }
  async refresh() {
    if (this.refreshing || this.pending) return
    this.refreshing = true
    try {
      const list = await this.devices()
      if (
        this.actual &&
        (!list.devices.some((d) => d.id === this.actual) ||
          (!this.choice && this.actual !== list.system))
      ) {
        this.mute()
        this.error = '路由已变 · 已静音，请重新试音'
      }
    } catch {
      // The playback process and the list query are independent.
      this.listWarning = this.actual ? '设备刷新失败 · 正在重试' : '设备刷新失败 · 点击试音重试'
    } finally {
      this.refreshing = false
      this.status()
    }
  }
  get ready() {
    return !!this.actual && this.enabled && this.level > 0
  }
  async enable() {
    this.pending = true
    this.error = ''
    $('sink').disabled = true
    try {
      try {
        await this.devices()
      } catch {
        // A pinned endpoint can still be opened directly. Never guess a default.
        if (!this.choice || !this.list?.devices.some(d => d.id === this.choice))
          throw Error('设备读取失败 · 请再点试音')
        this.listWarning = '设备刷新失败 · 正在重试'
      }
      let id = this.choice || this.list.system
      if (!this.list.devices.some((d) => d.id === id)) throw Error('设备离线，请重新选择')
      this.token = crypto.randomUUID()
      let result = await this.rpc('open', { id })
      if (result.actual !== id) throw Error('端点不符')
      Object.assign(this, result)
      this.enabled = true
      this.last = 0
      return true
    } catch (e) {
      this.mute()
      this.error = e.message
      return false
    } finally {
      this.pending = false
      $('sink').disabled = false
      this.status()
    }
  }
  setLevel(n) {
    this.level = n
  }
  mute() {
    if (this.actual) this.rpc('stop').catch(() => {})
    this.listWarning = ''
    this.actual = null
    this.pid = null
    this.enabled = false
    this.preview = 0
    this.status()
  }
  test() {
    this.preview = performance.now() + 460
    this.send({ test: true, level: this.level })
  }
  send(frame) {
    let token = this.token
    this.rpc('frame', { frame }).catch((e) => {
      if (this.actual && token === this.token) {
        this.mute()
        this.error = '音频中断 · 请重新试音'
        this.status()
      }
    })
  }
  update(signal, level) {
    this.level = level
    let t = performance.now()
    if (this.preview < t) this.preview = 0
    if (!this.ready) return
    if (t - this.last > (signal ? 35 : 1100) || !!signal !== this.driving) {
      this.last = t
      this.driving = !!signal
      this.send({ ...signal, level })
    }
  }
}
