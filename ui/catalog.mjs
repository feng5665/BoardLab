// SPDX-License-Identifier: MIT
import * as T from 'three'
import { loadCad, localRequest, orientCad } from './external.mjs'
import { espTarget, compatiblePins, cadDefaults, bind, capability } from './library.mjs'

const $ = (id) => document.getElementById(id)
const text = (id, value) => ($(id).textContent = value)
const fmt = (n) => n.toLocaleString('en-US')

export function catalogUI(current, apply) {
  const dialog = $('catalogDialog')
  let query = 0, selection = 0, offset = 0, timer, part, row, profile, asset, render, pose, side
  function release() {
    asset?.traverse((o) => {
      o.geometry?.dispose()
      o.material?.dispose()
    })
    asset = null
    $('cadPreview').replaceChildren()
  }
  function draw() {
    if (!asset) return
    const el = $('cadPreview')
    const w = el.clientWidth, h = el.clientHeight
    render ??= new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
    render.setPixelRatio(Math.min(devicePixelRatio, 2))
    render.setSize(w, h)
    const scene = new T.Scene()
    orientCad(asset, pose)
    scene.add(asset, new T.AmbientLight(0xffffff, 1.7))
    const sun = new T.DirectionalLight(0xffffff, 2.3)
    sun.position.set(-1, -2, 4)
    scene.add(sun)
    const box = new T.Box3().setFromObject(asset)
    const center = box.getCenter(new T.Vector3()), size = box.getSize(new T.Vector3())
    const radius = size.length() * 0.53 || 1
    const camera = new T.OrthographicCamera(-radius*w/h, radius*w/h, radius, -radius, 0.01, radius*10)
    camera.up.set(0, 0, 1)
    const direction = [[1,-2,2], [0,-0.001,1], [0,-1,0.08], [1,-2,-2]][side]
    camera.position.copy(center).add(new T.Vector3(...direction).normalize().multiplyScalar(3 * radius))
    camera.lookAt(center)
    render.render(scene, camera)
    el.replaceChildren(render.domElement)
    text('cadSize', size.toArray().map((n) => n.toFixed(2)).join(' × ') + ' mm')
  }
  function order() {
    return $('manualPins').value.trim().split(/[,，\s]+/).filter(Boolean)
  }
  function controls() {
    const exact = profile && part && compatiblePins(part, profile)
    const manual = profile && part && !exact && part.pins.length === Object.keys(profile.pins).length
    $('manualPins').hidden = !manual
    const nums = order()
    const valid = exact || (manual && nums.length === part.pins.length && new Set(nums).size === nums.length &&
      nums.every((n) => part.pins.some((q) => q.num === n)))
    const staticShape = !['SW','LED','SEG','OLED','LCD','STM_A','STM_B','TFT'].includes(part?.shape)
    $('applyPins').disabled = !valid
    $('applyModel').disabled = !asset || !part || !staticShape
    for (const id of ['cadTurn','cadFlip','cadRollBtn','cadSide']) $(id).disabled = !asset
    text('catalogHint', !part ? '打开工程并选中器件后，可将资料绑定到当前位号。' :
      part.ref + ' · ' + part.pins.length + ' 个焊盘 · ' +
        (manual && !valid ? '按资料顺序填入全部实际脚号，每个脚号限用一次' :
          profile && !valid ? '脚号不匹配，仅可选择静态外形' :
          !staticShape ? '动态器件保留内置外形' : '绑定后重新载入本板，清除仿真状态'))
  }
  async function choose(item, button) {
    const seq = ++selection
    $('catalogResults').querySelector('.active')?.classList.remove('active')
    button.classList.add('active')
    release()
    row = item
    profile = null
    $('manualPins').value = ''
    side = 0
    pose = cadDefaults(item.model)
    controls()
    text('catalogName', item.name)
    text('catalogInfo', item.group + (item.fp ? '  /  ' + item.fp : '') +
      (/\.3ds$/i.test(item.model) ? ' · 3DS 估算比例 ×' + pose.cadScale + '，绑定后请校准' : ''))
    text('cadSize', '')
    text('cadPreview', item.model ? '正在读取本机三维模型…' : '无同名三维模型，可使用参数化外形')
    $('catalogPins').replaceChildren()
    try {
      if (item.count) {
        const details = await localRequest('catalog', 'profile', item.id)
        if (seq !== selection) return
        profile = details
        if (/^(MCU_|RF_Module|Local_Module)/.test(item.group)) {
          const sample = { model: item.name, ref: 'U', profile, pins: Object.keys(details.pins).map((num) => ({ num })) }
          const info = capability(bind({ notes: [], parts: [sample] }).parts[0])
          if (info) text('catalogInfo', item.group + ' · ' + info)
        }
        for (const [num, label] of Object.entries(details.pins)) {
          const pin = document.createElement('span')
          pin.textContent = num + '  ' + label
          $('catalogPins').append(pin)
        }
        controls()
      }
      if (item.model && seq === selection) {
        const group = await loadCad(item.model)
        if (seq !== selection) return
        asset = group
        try { draw() } catch {
          release()
          text('cadPreview','三维预览不可用，仍可查看引脚并在布局中放置元件。')
        }
        controls()
      }
    } catch (e) {
      if (seq === selection) text('cadPreview', e.message)
    }
  }
  async function search(start = 0) {
    const seq = ++query
    offset = start
    const kind = $('catalogKind').value
    try {
      const result = await localRequest('catalog', 'search', $('catalogQuery').value, null, { kind, offset })
      if (seq !== query) return
      const { stats, rows, total } = result
      text('catalogStats', fmt(stats.symbols) + ' 条引脚资料　' + fmt(stats.models) + ' 个三维模型　' +
        'Proteus ' + stats.proteus + ' 个')
      $('catalogResults').replaceChildren()
      text('catalogPage', (total ? start + 1 : 0) + '–' + (start + rows.length) + ' / ' + fmt(total))
      $('catalogPrev').disabled = start === 0
      $('catalogNext').disabled = start + rows.length >= total
      for (const item of rows) {
        const el = document.createElement('button')
        el.textContent = item.name
        el.title = item.id
        const info = document.createElement('small')
        info.textContent = item.group + (item.count ? '  ·  ' + item.count + ' 脚' : '') +
          (item.model ? '  ·  3D' : '')
        el.append(info)
        el.onclick = () => choose(item, el)
        $('catalogResults').append(el)
      }
      $('catalogResults').scrollTop = 0
      if (rows.length) $('catalogResults').firstChild.click()
      else {
        selection++
        profile = null
        release()
        controls()
        for (const id of ['catalogName','catalogInfo','catalogPins','cadSize']) text(id, '')
        text('cadPreview', stats.indexed ? '未找到结果，请缩短关键词或切换类别' : '先运行 install-catalog.cmd 并重启')
      }
    } catch (e) { if (seq === query) text('catalogHint', e.message) }
  }
  function open() {
    part = current()
    $('catalogKind').value = 'all'
    $('catalogQuery').value = part?.profile?.id.split(':')[1] || part?.model || (part ? '' : 'ESP32-WROOM-32')
    dialog.showModal()
    $('catalogQuery').select()
    search()
  }
  for (const id of ['startLibrary','library','browseParts']) $(id).onclick = open
  $('manualPins').oninput = controls
  $('catalogQuery').oninput = () => {
    clearTimeout(timer)
    timer = setTimeout(search, 220)
  }
  $('catalogKind').onchange = () => {
    $('catalogQuery').value = ''
    search()
  }
  for (const el of dialog.querySelectorAll('[data-query]')) el.onclick = () => {
    $('catalogKind').value = 'all'
    $('catalogQuery').value = el.dataset.query
    search()
  }
  $('catalogNext').onclick = () => search(offset + 48)
  $('catalogPrev').onclick = () => search(Math.max(0, offset - 48))
  for (const [id, key] of [['cadTurn','cadAngle'], ['cadFlip','cadTilt'], ['cadRollBtn','cadRoll']])
    $(id).onclick = () => { pose[key] = (pose[key] + 90) % 360; draw() }
  $('cadSide').onclick = () => { side = (side + 1) % 4; draw() }
  $('catalogClose').onclick = () => dialog.close()
  dialog.onclose = () => {
    clearTimeout(timer)
    query++
    selection++
    release()
    render?.dispose()
    render = null
  }
  for (const id of ['applyPins', 'applyModel']) $(id).onclick = () => {
    const pins = id === 'applyPins' ? profile : null
    const model = $('applyModel').disabled ? undefined : row.model
    const manual = pins && !$('manualPins').hidden ? order() : null
    dialog.close()
    apply(part, pins, model, pose, manual)
  }
}

export function espUI(current) {
  const dialog = $('espDialog')
  let token, timer, generation = 0
  function update(state, busy = false) {
    text('espState', state)
    $('espStop').disabled = $('espSend').disabled = !token
    $('espRun').disabled = $('espFile').disabled = $('espTarget').disabled = !!token || busy
  }
  function stop(reason = '已停止') {
    generation++
    clearTimeout(timer)
    if (token) localRequest('esp', 'stop', token).catch(() => {})
    token = null
    update(reason)
  }
  async function poll(id) {
    try {
      const data = await localRequest('esp', 'poll', id)
      if (id !== token) return
      if ($('espLog').textContent !== data.log) {
        text('espLog', data.log)
        $('espLog').scrollTop = $('espLog').scrollHeight
      }
      if (data.done) stop('模拟器已退出')
      else timer = setTimeout(() => poll(id), 350)
    } catch (e) { if (id === token) stop(e.message) }
  }
  for (const id of ['espOpen', 'startEsp', 'partEsp']) $(id).onclick = () => {
    const part = current()
    $('espTarget').value = part && espTarget(part) || 'esp32'
    $('espFile').value = $('espInput').value = ''
    text('espLog', 'UART0 · 等待虚拟烧录')
    update('关闭窗口后终止此会话，虚拟 Flash 不保留。')
    dialog.showModal()
  }
  $('espRun').onclick = async () => {
    const file = $('espFile').files[0]
    if (!file || file.size > 16777216) return update('请选择不超过 16 MiB 的整片 BIN')
    const seq = ++generation
    update('正在载入镜像…', true)
    try {
      const s = await localRequest('esp', 'start', $('espTarget').value, file)
      if (seq !== generation) return await localRequest('esp', 'stop', s.token)
      token = s.token
      update('模拟器运行中 · 仅显示最近的 16 KiB 串口与启动日志')
      poll(token)
    } catch (e) { if (seq === generation) update(e.message) }
  }
  $('espSend').onclick = async () => {
    if (!token) return
    try {
      await localRequest('esp', 'send', token, $('espInput').value + '\r\n')
      $('espInput').value = ''
    } catch (e) { stop(e.message) }
  }
  $('espInput').onkeydown = (e) => { if (e.key === 'Enter') $('espSend').click() }
  $('espStop').onclick = () => stop()
  $('espClose').onclick = () => dialog.close()
  dialog.onclose = () => stop()
  addEventListener('pagehide', () => stop())
}
