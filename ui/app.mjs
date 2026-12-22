// SPDX-License-Identifier: MIT
import { ArmPanel } from './arm-panel.mjs'
import { modules } from './links.mjs'
import { Sound } from './sound.mjs'
import { Workbench } from './debug.mjs'
import { Viewer } from './scene.mjs'
import { FlatViewer } from './flat.mjs'
import { localRequest } from './external.mjs'
import { Engine } from './engine.mjs'
import { catalogUI, espUI } from './catalog.mjs'
import { layoutEditor } from './editor.mjs'
import { placedBoard } from './layout.mjs'
import {
  bind, suggestSupply, roles, quantity, modelNames, padRole, capability, espTarget, mappingIssue, validAmount, diodeTypes, valuedTypes,
} from './library.mjs'
import { Trace, coilSignal } from './instruments.mjs'
const $ = (id) => document.getElementById(id),
  txt = (id, val) => ($(id).textContent = val),
  click = (id, f) => ($(id).onclick = f),
  each = (sel, f) => document.querySelectorAll(sel).forEach(f)
let icons = {
  reload: 'M20 6v6h-6 M20 12a8 8 0 1 0 -2 6',
  file: 'M5 3h9l5 5v13H5z M14 3v5h5 M9 12h6 M9 16h6',
  folder: 'M2 7V5h8l2 2h9v12H2z M2 10h19',
  sound: 'M3 9h4l5-4v14l-5-4H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  power: 'M12 3v9 M6 6a9 9 0 1 0 12 0',
  cube: 'M12 2l9 5v10l-9 5-9-5V7z M3 7l9 5 9-5 M12 12v10',
  fit: 'M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6',
  download: 'M12 2v14 M6 10l6 6 6-6 M3 16v5h18v-5',
}
each('[data-icon]', (e) =>
  e.insertAdjacentHTML(
    'afterbegin',
    '<svg viewBox="0 0 24 24"><path d="' + icons[e.dataset.icon] + '"/></svg>',
  ),
)
function options(el, arr) {
  el.replaceChildren(...arr.map((o) => (Array.isArray(o) ? new Option(o[1], o[0]) : new Option(o, o))))
}
function button(parent, name, fn) {
  let e = document.createElement('button')
  e.textContent = name
  e.onclick = fn
  parent.append(e)
  return e
}
function dialog(title, msg = '') {
  txt('title', title)
  txt('content', msg)
  if (!$('modal').open) $('modal').showModal()
  return $('content')
}
let toastTimer
function say(msg) {
  clearTimeout(toastTimer)
  txt('toast', msg)
  $('toast').hidden = false
  toastTimer = setTimeout(() => ($('toast').hidden = true), 3500)
}
function download(name, body) {
  let a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([body], { type: 'text/plain;charset=utf-8' }))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 2000)
}
click('close', () => $('modal').close())
let arm,
  labUI,
  project,
  raw,
  b,
  sim,
  edits = [],
  trace,
  ref,
  probes = [],
  probe = -1,
  paused = false,
  power = false,
  keys = new Set(),
  lib = savedModels(),
  conf = {},
  supplyHint = {},
  sound = new Sound(),
  signal = null,
  buttons = [],
  keyButtons = {},
  view,
  tab = 'meters',
  bare = false,
  ghost = false,
  stamp = 0,
  boot = false
function savedModels() {
  try { return JSON.parse(localStorage.boardlabPublicModels || '{}') || {} } catch { return {} }
}
const pBy = (r) => b.parts.find((p) => p.ref === r),
  qBy = (k) => b.pads.find((p) => p.key === k)
const selectedPart = () => b && pBy(ref)
let original, additions = [], opening = 0
const canEdit = (data) => !data.preview && !data.bbox && data.edge.length >= 3 && data.w > 0 && data.h > 0
const layoutKey = (data) => 'boardlab.layout.v1:' + JSON.stringify([data.uuid, data.title, data.edge])
const editor = layoutEditor({
  download,
  apply(base, items, data, text) {
    if (base !== original) throw Error('当前 PCB 已切换，请重新打开编辑器')
    let saved = true
    try {
      if (items.length) localStorage.setItem(layoutKey(base),text)
      else localStorage.removeItem(layoutKey(base))
    } catch { saved = false }
    additions = items
    loadBoard(data, true)
    say(saved ? '已应用本机布局 · ' + items.length + ' 个新增元件' : '本机存储不可用，本次布局只在当前会话有效，请导出 JSON')
  },
})
click('editBoard', () => {
  if (!original || !canEdit(original)) return
  if (power) return say('请先断电，再编辑布局')
  editor.open(original, additions)
})
async function openBoard(base) {
  const ticket = ++opening
  let restored = [], warning
  if (canEdit(base)) {
    try {
      const saved = localStorage.getItem(layoutKey(base))
      if (saved) restored = await editor.restore(base,saved)
    } catch (e) { warning = '本机布局未恢复 · ' + e.message }
  }
  if (ticket !== opening) return
  original = base
  additions = restored
  const empty = canEdit(base) && !base.parts.length && !restored.length
  loadBoard(placedBoard(base,restored),empty || !!restored.length)
  if (warning) dialog('布局载入失败',warning)
  else if (empty) editor.open(base,[])
  else if (restored.length) say('已恢复本机布局 · ' + restored.length + ' 个新增元件')
}
espUI(selectedPart)
const cadFields = ['cadAngle','cadTilt','cadRoll','cadX','cadY','cadZ','cadScale']
catalogUI(selectedPart, (part, profile, cad, pose, manual) => {
  if (!part || part !== selectedPart()) return
  const prior = lib[part.instance] || lib[part.signature] || {}
  const settings = { ...prior, type: part.type, shape: part.shape, order: part.order, value: part.value }
  if (profile) {
    const source = { ...raw.parts.find((q) => q.ref === ref), profile }
    const nums = Object.keys(profile.pins)
    if (manual) source.pins = nums.map((num) => ({ num }))
    const probe = bind({ uuid: b.uuid, notes: [], parts: [source] }).parts[0]
    const order = manual ? probe.order.map((n) => manual[nums.indexOf(n)]) : probe.order
    if (probe.problem || order.some((n) => !n)) return say(probe.problem || '请核对脚号')
    Object.assign(settings, { profile, type: probe.type, shape: probe.shape, order, cad: probe.cad })
  }
  if (cad) Object.assign(settings, pose, { cad, glb: undefined })
  lib[part.instance] = settings
  save()
})
const pinOptions = () =>
  b.parts.flatMap((p) => p.pins.map((q) => [q.key, q.key + ' · ' + (q.net || 'NC')]))
function measure(q) {
  if (probe < 0 || !q.ref) return
  $('m' + probe).value = q.key
  probes[probe] = q.key
  focusProbe(-1)
  resetTrace()
  view.mark(probes)
  view.select(q.ref, q.net)
  txt('nettag', q.key + ' / ' + (q.net || 'NC'))
}
function press(r, isDown) {
  if (!r) return
  if (!arm && sim && power && !paused && !isDown && keys.has(r)) advance(50)
  if (isDown) {
    keys.add(r)
    $('toast').hidden = true
  } else keys.delete(r)
  arm?.capture(r, isDown)
  keyButtons[r]?.classList.toggle('active', isDown)
  if (isDown && !power) say('当前已断电，点击「上电」开始仿真')
}
function release() {
  for (let k of [...keys]) press(k, false)
}
addEventListener('blur', release)
function key(e) {
  if ($('layout').open) return
  if (
    e.type === 'keydown' &&
    ($('modal').open ||
      (e.target !== $('volume') && /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) ||
      e.repeat ||
      e.altKey ||
      e.ctrlKey)
  )
    return
  let r = buttons[Number(e.key) - 1]?.ref
  if (r) press(r, e.type === 'keydown')
}
addEventListener('keydown', key)
addEventListener('keyup', key)
function setupKeys() {
  buttons = b.parts
    .filter((p) => p.type === 'SW')
    .sort((a, b) => a.ref.localeCompare(b.ref, 'en', { numeric: true }))
  $('keys').replaceChildren()
  keyButtons = {}
  if (!buttons.length) txt('keys', '无可操作开关')
  buttons.forEach((p, j) => {
    let btn = (keyButtons[p.ref] = button($('keys'), p.ref, () => {}))
    btn.title = '键盘 ' + (j + 1)
    btn.onpointerdown = (e) => {
      btn.setPointerCapture(e.pointerId)
      press(p.ref, true)
    }
    btn.onpointerup = btn.onpointercancel = btn.onlostpointercapture = () => press(p.ref, false)
  })
}
function updatePower() {
  $('power').lastChild.nodeValue = power ? '断电' : '上电'
  $('power').classList.toggle('on', power)
  txt('pause', paused ? '运行' : '暂停')
  txt(
    'rails',
    conf.pos && conf.neg
      ? '＋ ' +
          conf.pos +
          '    /    − ' +
          conf.neg +
          '     ·     ' +
          (conf.physical ? '铜层几何' : '设计网络')
      : '未接电源 · 请指定正负端与电压',
  )
}
function resetTrace() {
  trace = new Trace()
  txt('freeze', '冻结')
  signal = null
}
function rebuild(keep = false) {
  let old = keep ? sim : null
  resetTrace()
  sim = null
  if (conf.pos && conf.neg && conf.volts > 0 && b.parts.length) sim = new Engine(b, conf, edits, old)
  if (!sim) power = false
  labUI.attach(sim, keep)
  if (arm) arm.attach(sim)
  updatePower()
  txt('history', edits.map((e, i) => i + 1 + '  ' + e.desc).join('\n') || '未施加故障')
}
function powerSettings() {
  if (!b?.parts.length) return say('几何预览不能接电')
  const el = dialog('电源接线')
  el.innerHTML = [
    '<small id="supplyHint" role="status"></small>',
    '<label>正端<select id="pos"></select></label>',
    '<label>负端<select id="neg"></select></label>',
    '<label>电压 V<input id="svolt" type="number" min="0.1" max="30" step=".1" placeholder="请填写供电电压"></label>',
    '<label>电路连接<select id="topology"><option>PCB 设计网络</option><option>按铜线、热焊盘及铺铜连接</option></select></label>',
    '<small id="copperHint" hidden>几何模式支持双面直线、通孔和已填充的普通铺铜。内层、异形焊盘和圆弧走线未完整支持。</small>',
    '<small>应用接线会断电并清空储能。确认后请点击「上电」。</small>',
  ].join('')
  const pins = pinOptions()
  const ports = new Set(b.parts.filter(p => p.type === 'PORT').flatMap(p => p.pins.map(q => q.key)))
  for (let k of ['pos', 'neg']) {
    const rank = ([key]) => key === supplyHint[k] ? 0 : ports.has(key) ? 1 : 2
    options($(k), [['', '请选择'], ...pins.sort((a, z) => rank(a) - rank(z))])
    $(k).value = conf[k] || supplyHint[k] || ''
  }
  $('svolt').value = conf.volts || supplyHint.volts || ''
  $('topology').selectedIndex = +!!conf.physical
  function explain() {
    $('copperHint').hidden = !$('topology').selectedIndex
    const { pos, neg, volts, source } = supplyHint
    const matched = pos && neg && $('pos').value === pos && $('neg').value === neg
    txt('supplyHint', matched
      ? '已自动识别正负端' + (volts ? ' · ' + source + '，建议 ' + volts + ' V' : ' · 电压需手动确认')
      : pos && neg ? '当前为手动接线，可点击「自动识别」恢复建议。' : '无法唯一确定电源，请核对正负端和电压。')
  }
  for (const id of ['pos', 'neg', 'topology']) $(id).onchange = explain
  explain()
  button(el, '应用接线', () => {
    let a = $('pos').value,
      z = $('neg').value,
      v = +$('svolt').value,
      physical = $('topology').selectedIndex === 1
    if (
      !a ||
      !z ||
      a === z ||
      v < 0.1 ||
      v > 30 ||
      (!physical && qBy(a).net && qBy(a).net === qBy(z).net) ||
      (physical && (qBy(a).island === qBy(z).island || qBy(a).island == null))
    )
      return say('请选择两个不同节点，电压范围 0.1 至 30 V')
    if (arm?.token) arm.power(false)
    conf = { pos: a, neg: z, volts: v, physical }
    $('volts').value = v
    power = paused = false
    probes[1] = z
    $('m1').value = z
    view.mark(probes)
    rebuild()
    $('modal').close()
  }).className = 'primary'
  if (supplyHint.pos && supplyHint.neg) button(el, '自动识别', () => {
    $('pos').value = supplyHint.pos
    $('neg').value = supplyHint.neg
    if (supplyHint.volts) $('svolt').value = supplyHint.volts
    explain()
  })
}
click('supply', powerSettings)
click('power', () => {
  if (!sim) return powerSettings()
  power = !power
  paused = false
  updatePower()
  if (arm?.token) {
    arm.power(power)
    return
  }
  if (!power && sim.mcu) advance(2)
})
click('pause', () => {
  if (paused && sim?.mcu?.halt) {
    if (sim.mcu.failed) return say('请复位或更换固件')
    sim.mcu.halt = ''
  }
  paused = !paused
  updatePower()
})
click('step', () => {
  paused = true
  updatePower()
  if (arm?.token) return arm.single()
  advance(1)
  paint()
})
$('volts').onchange = () => {
  let v = +$('volts').value
  if (v < 0.1 || v > 30) {
    $('volts').value = conf.volts || ''
    return say('仿真电源范围 0.1 至 30 V')
  }
  conf.volts = v
  if (sim) sim.volts = v
}
let previousSoundUI = '',
  lastAudible = +$('volume').value
function audioUI() {
  let on = sound.ready,
    playing = on && (sound.preview || signal),
    volume = Math.round(100 * +$('volume').value)
  let name = sound.pending
    ? '开启中'
    : !on
      ? '已静音'
      : sound.preview
        ? '正在试音'
        : signal
          ? '正在蜂鸣'
          : '声音已开'
  let marker = [name, volume, on].join('|')
  if (marker === previousSoundUI) return
  previousSoundUI = marker
  txt('soundLabel', name)
  let btn = $('audio')
  btn.setAttribute('aria-pressed', String(on))
  btn.title = name + (on ? '，点击静音' : '，点击开启声音')
  btn.setAttribute('aria-label', btn.title)
  btn.dataset.playing = playing ? 'yes' : 'no'
  $('volume').title = '音量 ' + volume + '%'
  $('volume').setAttribute('aria-valuetext', volume + '%')
  $('trySound').disabled = btn.disabled = sound.pending
}
async function openAudio(test = false) {
  if (sound.pending) return
  if (+$('volume').value === 0) $('volume').value = lastAudible
  else lastAudible = +$('volume').value
  sound.setLevel(+$('volume').value)
  if (!sound.ready) {
    let promise = sound.enable()
    audioUI()
    if (!(await promise)) {
      audioUI()
      say(sound.error)
      return
    }
  }
  if (test) {
    sound.test()
    say('已提交两声试音，请听辨实际输出。')
  } else $('toast').hidden = true
  sound.update(signal, +$('volume').value)
  audioUI()
}
click('audio', () => {
  if (sound.ready) {
    sound.mute()
    $('toast').hidden = true
    audioUI()
  } else openAudio()
})
click('trySound', () => openAudio(true))
$('volume').oninput = () => {
  let level = +$('volume').value
  if (level > 0) lastAudible = level
  sound.setLevel(level)
  if (level === 0) sound.mute()
  else if (!sound.enabled && !sound.pending) openAudio()
  audioUI()
}
audioUI()
function focusProbe(i) {
  probe = i
  each('[data-probe]', (el) => el.classList.toggle('active', +el.dataset.probe === i))
  txt('target', i < 0 ? (view.flat ? '二维俯视 · 点击焊盘测量' : '拖动旋转 · 右键平移 · 滚轮缩放') : '点选焊盘或引脚 · 再点同一表笔取消')
}
each('[data-probe]', (el) => {
  let j = +el.dataset.probe
  el.onclick = () => focusProbe(probe === j ? -1 : j)
  $('m' + j).onchange = () => {
    probes[j] = $('m' + j).value
    view.mark(probes)
    focusProbe(-1)
    resetTrace()
    view.select(qBy(probes[j])?.ref, qBy(probes[j])?.net)
  }
})
function showTab(id) {
  tab = id
  if (view.markers) {
    view.markers.visible = id === 'meters' || id === 'part'
    view.dirty = true
  }
  each('[data-tab]', (el) => {
    el.classList.toggle('active', el.dataset.tab === id)
    $(el.dataset.tab).hidden = el.dataset.tab !== id
  })
  focusProbe(-1)
}
each('[data-tab]', (el) => (el.onclick = () => showTab(el.dataset.tab)))
function select(r, open = true) {
  let p = pBy(r)
  if (!p) return
  ref = r
  $('ref').value = r
  view.select(ref, '')
  if (open) {
    showTab('part')
    if (p.type === 'AVR') labUI.pick(p.ref)
  }
  txt('nettag', r + ' · ' + p.value)
  $('glb').value = ''
  $('glbw').value = p.glbw || 6
  $('glba').value = p.glba || 0
  $('noglb').checked = false
  txt(
    'summary',
    [
      p.ref,
      p.model,
      p.fp,
      (p.bottom ? '底层' : '顶层') + ' ' + p.angle + '°',
      p.x.toFixed(2) + ', ' + p.y.toFixed(2) + ' mm',
      p.problem || (p.glb ? '用户 GLB' : p.cad ? '本地三维模型' : '参数化替代外形'),
    ].join('  /  '),
  )
  $('instance').checked = !!lib[p.instance]
  $('support').hidden = !capability(p)
  txt('support', [p.profile?.id.split(':')[1], capability(p)].filter(Boolean).join(' · '))
  $('partEsp').hidden = !espTarget(p)
  $('cadRow').hidden = !p.cad
  $('noCad').checked = false
  for (const field of cadFields) $(field).value = p[field]
  txt('cadName', p.cad || '')
  $('etype').value = p.type
  $('shape').value = p.shape
  $('value').value = p.value
  $('order').value = p.order.join(',')
  $('wiper').value = p.wiper ?? 50
  txt('wiperValue', $('wiper').value + '%')
  $('etype').onchange()
  $('pinlist').replaceChildren()
  for (let q of p.pins) {
    let el = button($('pinlist'), '', () => {
      view.select(r, q.net)
      txt('nettag', r + '.' + q.num + ' / ' + (q.net || 'NC'))
      probes[0] = q.key
      $('m0').value = q.key
      view.mark(probes)
    })
    const role = padRole(p, q.num)
    const name = [q.num, role, q.net || 'NC'].filter(Boolean).join(' ')
    const label = document.createElement('span')
    label.textContent = el.title = name
    el.append(label, document.createElement('output'))
    el.dataset.pin = q.key
  }
  updateFault()
}
$('ref').onchange = () => select($('ref').value)
$('find').oninput = () => {
  let p = b.parts.find((p) => p.ref.toLowerCase() === $('find').value.trim().toLowerCase())
  if (p) select(p.ref)
}
$('find').onkeydown = (e) => {
  if (e.key === 'Enter') $('find').blur()
}
for (let id of ['shape', 'etype'])
  options($(id), Object.keys(roles).map((t) => [t, modelNames[t] ? t + ' · ' + modelNames[t] : t]))
$('etype').onchange = (event) => {
  const type = $('etype').value
  if (event && $('shape').value === 'UNKNOWN') $('shape').value = type
  $('wiperRow').hidden = type !== 'POT'
  let hint = '按模型顺序输入实际脚号，用逗号分隔。' + roles[type]
  if (type === 'AVR' && selectedPart()?.avrVariant)
    hint = 'ATmega328P · ' + selectedPart().avrVariant + ' · 按封装或开发板的物理脚号顺序填写'
  if (type === 'ZENER') {
    const v = quantity($('value').value, type)
    if (validAmount(type, v)) hint += '。稳压值 ' + v + ' V'
  }
  txt('role', hint)
}
$('value').oninput = () => $('etype').onchange()
$('wiper').oninput = () => {
  const percent = +$('wiper').value
  txt('wiperValue', percent + '%')
  const p = pBy(ref)
  if (p.type !== 'POT') return
  p.wiper = percent
  sim?.setWiper(ref, percent)
}
function save() {
  try {
    localStorage.boardlabPublicModels = JSON.stringify(lib)
  } catch {
    lib = savedModels()
    return say('本地映射库空间不足，请缩小文件')
  }
  let r = ref
  loadBoard(raw)
  select(r)
}
click('map', async () => {
  let p = pBy(ref)
  if (!p) return
  let order = $('order')
    .value.split(/[,，\s]+/)
    .filter(Boolean)
  if (!order.length || order.some((n) => !p.pins.some((q) => q.num === n)))
    return say('请核对实际引脚号')
  const type = $('etype').value
  const issue = mappingIssue(type, order)
  if (p.cad && !$('noCad').checked && !(+$('cadScale').value > 0 && +$('cadScale').value <= 1000))
    return say('模型比例需要大于 0 且不超过 1000')
  if (issue) return say(issue)
  if (valuedTypes.includes(type) && !validAmount(type, quantity($('value').value, type)))
    return say('请核对器件参数及单位')
  let glb = $('noglb').checked ? undefined : p.glb,
    glbw = +$('glbw').value,
    glba = +$('glba').value
  if ($('glb').files.length) {
    let file = $('glb').files[0]
    if (file.size > 1048576) return say('GLB 超过 1 MB')
    let bytes = new Uint8Array(await file.arrayBuffer()),
      bin = ''
    for (let v of bytes) bin += String.fromCharCode(v)
    glb = btoa(bin)
  }
  if (glb) {
    if (['SW', 'LED', 'SEG', 'LCD', 'OLED'].includes($('shape').value))
      return say('动态器件请保留内置模型')
    try {
      let { parseGLB } = await import('./external.mjs')
      await parseGLB(glb, glbw, glba)
    } catch (e) {
      return say(e.message)
    }
  }
  if (['AVR', 'LCD', 'IMU', 'OLED'].includes($('etype').value) && new Set(order).size !== order.length)
    return say('实际脚号不可重复')
  if (!$('instance').checked) delete lib[p.instance]
  lib[$('instance').checked ? p.instance : p.signature] = {
    profile: p.profile,
    cad: $('noCad').checked ? '' : p.cad,
    ...Object.fromEntries(cadFields.map((field) => [field, +$(field).value])),
    glb,
    glbw,
    glba,
    order,
    type,
    wiper: type === 'POT' ? +$('wiper').value : undefined,
    shape: $('shape').value,
    value: $('value').value,
  }
  save()
})
click('unmap', () => {
  if (pBy(ref)) {
    delete lib[$('instance').checked ? pBy(ref).instance : pBy(ref).signature]
    save()
  }
})
click('modelExport', () => download('BoardLab-models.json', JSON.stringify(lib, null, 2)))
click('modelImport', () => $('libfile').click())
$('libfile').onchange = async () => {
  try {
    let data = JSON.parse(await $('libfile').files[0].text())
    for (let e of Object.values(data))
      if (
        !Array.isArray(e.order) ||
        !Object.hasOwn(roles, e.type) ||
        !Object.hasOwn(roles, e.shape) ||
        typeof e.value !== 'string' ||
        (e.cad != null && typeof e.cad !== 'string') ||
        (e.profile != null && (typeof e.profile.id !== 'string' || !e.profile.pins ||
          typeof e.profile.pins !== 'object' || Object.values(e.profile.pins).some((v) => typeof v !== 'string')))
      )
        throw Error('映射文件无效')
    lib = { ...lib, ...data }
    save()
  } catch (e) {
    say(e.message)
  }
}
function updateFault() {
  let op = $('op').value
  $('second').hidden = op !== 'short'
  $('editval').hidden = op !== 'value'
  options(
    $('fa'),
    ['value', 'flip'].includes(op)
      ? b.parts
          .filter((p) => !p.problem && (op === 'flip' ? diodeTypes : valuedTypes).includes(p.type))
          .map((p) => [p.ref, p.ref + ' · ' + p.value])
      : pinOptions(),
  )
  let opt = [...$('fa').options].find((o) => o.value === ref || o.value.startsWith(ref + '.'))
  if (opt) opt.selected = true
}
$('op').onchange = updateFault
click('apply', () => {
  let op = $('op').value,
    a = $('fa').value,
    z = $('fb').value,
    type = pBy(a)?.type,
    val = quantity($('newval').value, type)
  if (
    !a ||
    (op === 'short' && (!z || a === z)) ||
    (op === 'value' && !validAmount(type, val))
  )
    return say('请检查目标与参数')
  edits.push({
    op,
    a,
    b: z,
    value: val,
    desc:
      $('op').selectedOptions[0].text +
      ' ' +
      a +
      (op === 'short' ? ' ↔ ' + z : op === 'value' ? ' → ' + $('newval').value : ''),
  })
  rebuild(true)
})
click('undo', () => {
  edits.pop()
  rebuild(true)
})
click('restore', () => {
  edits = []
  rebuild(true)
})
function report() {
  let pins = b.parts.flatMap((p) => p.pins),
    nc = pins.filter((q) => !q.net),
    miss = b.parts.filter((p) => p.problem),
    back = b.silk.filter((l) => l.layer === 4 && l.text).map((l) => l.text)
  let msg = [
    b.name + '   /   ' + b.title,
    b.w.toFixed(3) + ' × ' + b.h.toFixed(3) + ' mm   ·   厚 ' + b.thick.toFixed(3) + ' mm',
    b.parts.length + ' 元件   /   ' + pins.length + ' 引脚   /   ' + b.nets.length + ' 网络',
    '本地三维匹配 ' + b.parts.filter((p) => p.cad && !p.glb).length +
      ' 个   /   仅资料或独立固件 ' + b.parts.filter((p) => p.type === 'CATALOG').length + ' 个',
    b.lines.length +
      ' 条铜线   /   ' +
      b.pads.filter((q) => q.hole).length +
      ' 孔   /   ' +
      b.pads.filter((q) => q.via).length +
      ' 过孔',
    '原理图  ' +
      (b.pages.join('、') || '缺失') +
      '  ·  ' +
      (b.schCount || 0) +
      ' 个位号   /   拼板  ' +
      (b.panels.join('、') || '无'),
    '删除记录 ' + (b.deleted || 0) + ' 条   /   背面文字  ' + (back.join('  ') || '未识别'),
    '空脚 ' + nc.length + ' 个（原理图标记 ' + (b.nc || 0) + '）  ' + nc.map((q) => q.key).join(' '),
    '未匹配或缺参 ' +
      miss.length +
      ' 个   /   参数化三维替代 ' +
      b.parts.filter((p) => !p.glb && !p.cad).length +
      ' 个',
    '电源  ' + $('rails').textContent,
    '铜层几何检查 · 双面铜线与焊盘近似，已解析 ' +
      (b.zones?.length || 0) +
      ' 个铺铜区。非实板测量。设计网络取自 PCB，原理图用于核对位号、标签和参数。',
    ...b.notes,
  ].join('\n')
  let el = dialog('工程导入报告', msg + '\n')
  button(el, '导出板级数据', () => download('board.json', JSON.stringify(b, null, 2)))
}
click('report', report)
function loadBoard(data, quiet = false) {
  document.body.classList.remove('empty')
  $('editBoard').hidden = !canEdit(data)
  for (let id of ['power', 'pause', 'step', 'volts', 'supply', 'debug'])
    $(id).disabled = !!data.preview || !data.parts.length

  txt('tooltip', '')
  $('mode').selectedIndex = 0
  raw = data
  b = bind(data, lib)
  release()
  paused = power = bare = ghost = false
  edits = []
  ref = ''
  arm?.destroy()
  arm = null
  b.armMode = b.parts.some((p) => ['F103', 'STM_A', 'STM_B'].includes(p.type))
  let binding = modules(b)
  if (b.armMode) b.notes.push(...binding.issues)
  if (!b.armMode && b.parts.some((p) => ['OLED', 'LCD', 'IMU', 'AVR'].includes(p.type)))
    b.notes.push('兼容工程 · 请核对模块是否有母座，未更改原板')
  $('step').title = arm || b.armMode ? '单步 Thumb 指令' : '单步 2 微秒'
  document.body.classList.toggle('armMode', b.armMode)
  $('inspect3').hidden = !!view.flat || !b.parts.length
  $('cold').hidden = !b.armMode

  const showDisplay = b.armMode && !!binding.parts[2]
  document.querySelector('[data-tab=play]').hidden = !showDisplay
  $('speed').value = b.armMode ? '1' : '.05'
  txt('accuracy', b.armMode ? 'Thumb · HSI 8 MHz / SPI1' : '混合瞬态 · 2 µs / 步')
  conf = {}
  supplyHint = b.preview ? {} : suggestSupply(b)
  $('volts').value = conf.volts || ''
  $('find').value = ''
  txt('nettag', '')
  $('bare').classList.remove('active')
  $('ghost').classList.remove('active')
  each('[data-view]', (e) => e.classList.toggle('active', e.dataset.view === 'home'))
  labUI.board(b)
  view.load(b)
  if (b.armMode) {
    labUI.open(false)
    arm = new ArmPanel({
      b,
      binding,
      view,
      say,
      download,
      dialog,
      keys,
      press,
      resetTrace,
      get: () => ({ power, paused, sim, probes, trace }),
      set: (p, z) => {
        power = p
        paused = z
        updatePower()
      },
      showTab,
    })
  }
  $('debug').onclick = () => (arm ? arm.toggle() : labUI.open($('dock').hidden))
  setupKeys()
  rebuild()
  showTab(showDisplay ? 'play' : 'meters')
  options(
    $('refs'),
    b.parts.map((p) => p.ref),
  )
  options(
    $('ref'),
    b.parts.map((p) => p.ref),
  )
  options($('fb'), pinOptions())

  let avr = b.parts.find((p) => p.type === 'AVR' && !p.problem)
  let first = pinOptions()[0]?.[0],
    last = pinOptions().at(-1)?.[0]
  probes = [last, first, last, first]
  if (supplyHint.pos && supplyHint.neg) {
    probes[0] = supplyHint.pos
    probes[1] = supplyHint.neg
  }
  if (arm && binding.keys[2].length >= 8)
    probes = [binding.keys[2][0], binding.keys[2][1], binding.keys[2][3], binding.keys[2][2]]
  $('span').value = avr ? '5000' : '500'
  for (let opt of $('span').options)
    opt.textContent =
      (avr ? ['2', '4', '10', '20'] : ['0.1', '0.2', '0.5', '1'])[
        [500, 1000, 2500, 5000].indexOf(+opt.value)
      ] + ' ms / 格'
  probes.forEach((k, j) => {
    options($('m' + j), pinOptions())
    $('m' + j).value = k || ''
  })
  view.mark(probes)
  if (b.parts.length) {
    select(b.parts[0].ref, false)
    view.select('', '')
    txt('nettag', '')
  }
  each('[data-tab]', (el) => (el.disabled = (b.preview || !b.parts.length) && el.dataset.tab !== 'meters'))
  txt(
    'stats',
    b.w.toFixed(2) +
      ' × ' +
      b.h.toFixed(2) +
      ' mm    /    ' +
      (b.preview
        ? '仅几何预览'
        : b.parts.length + ' 元件 · ' + b.nets.length + ' 网络' + (!b.lines.length ? ' · 未布线' : '')),
  )
  document.title = 'BoardLab · ' + b.name + ' / ' + b.title
  if (!quiet) {
    if (b.preview || b.notes.length) report()
    else if (!conf.pos) powerSettings()
  }
  stamp = performance.now()
}
let picking = false
async function pickProject(mode) {
  if (picking) return
  picking = true
  const buttons = ['openProject', 'openFolder', 'openPCB', 'import'].map($)
  for (const button of buttons) button.disabled = true
  try {
    await load(mode)
  } finally {
    for (const button of buttons) button.disabled = false
    picking = false
  }
}
async function load(k, body) {
  try {
    let res = await fetch('/load?id=' + encodeURIComponent(k), {
      method: 'POST',
      body,
      headers: { 'X-BoardLab': '1' },
    })
    if (!res.ok) throw Error(await res.text())
    let pr = await res.json()
    if (!pr) return
    if (!labUI) initialize()
    project = pr
    if (![...$('projects').options].some((o) => o.value === pr.key))
      $('projects').add(new Option(pr.boards[0].name, pr.key))
    $('projects').value = pr.key
    options(
      $('boards'),
      pr.boards.map((z, i) => [i, z.title]),
    )
    await openBoard(pr.boards[0])
    boot = true
  } catch (e) {
    if (project) $('projects').value = project.key
    dialog('导入失败', e.message)
  }
}
$('projects').onchange = (e) => load(e.target.value)
$('boards').onchange = (e) => openBoard(project.boards[+e.target.value])
click('reload', () => load(project.key))
click('import', () => {
  let el = dialog('打开本地工程', '选择嘉立创专业版文件夹工程、完整 ZIP 或 Gerber。原工程只读。\n')
  button(el, '直接导入 ZIP', () => $('zipfile').click())
  for (let [name, k] of [
    ['选择 .eprj3 / ZIP', 'file'],
    ['选择文件夹', 'folder'],
    ['导入 PCB', 'pcb'],
  ])
    button(el, name, () => {
      $('modal').close()
      pickProject(k)
    })
})
$('zipfile').onchange = () => {
  let file = $('zipfile').files[0]
  if (file) {
    $('modal').close()
    load('upload', file)
    $('zipfile').value = ''
  }
}
function help() {
  dialog(
    '使用文档',
    '打开工程　选择 .eprj3 和配套目录，或选择完整 ZIP。打开文件夹会读取其中的工程文件。单独导入 .epcb2 时可能缺少库和原理图。Gerber 只供查看几何。\n\n布局　空板自动进入编辑。断电后可点「编辑布局」，从左侧拖入元件，按 R 旋转。右侧输入坐标和引脚网络，应用到三维后在本机保存。导出的布局文件需配合原板使用。\n\n查看　拖动旋转，右键平移，滚轮缩放。点击器件检查脚序，点击引脚追踪网络。选择表笔后点焊盘测量。\n\n仿真　先核对器件与模型，设置电源正负端和电压，再上电。数字键 1–9 按位号顺序操作开关。故障改动只影响当前副本。\n\n固件　核对 MCU 型号、供电及映射，导入 ELF、HEX 或 BIN，点击虚拟烧录后运行。编译需要外部工具链。在「组件管理」按需安装固件执行器和编译器。\n\n器件库　便携包内置封装与常用模型。需要外部 STEP 转换时从「组件管理」安装完整库。在「器件与模型 → 查找模型」中核对脚号、匹配静态外形。可把 STEP、STP 或 3DS 放入 tools/models。只有带电气模型或固件后端的器件能参与仿真。\n\nESP 固件　从「组件管理」安装 ESP 固件控制台后选择 ESP32、S3 或 C3 和整片 Flash BIN。独立串口控制台不联动 PCB 引脚。\n\n仅打开可信文件。模型和测量结果不能替代实测或制造审查。',
  )
}
click('help', help)
click('docs', help)
const components = [
  ['arm','STM32F103 固件执行','运行已编译的 STM32 固件','install-arm.cmd'],
  ['toolchains','ARM 和 AVR 编译器','从 C / C++ 源码编译固件','install-compilers.cmd'],
  ['esp','ESP 固件控制台','运行 ESP32、S3 和 C3 的 Flash 镜像','install-esp.cmd'],
  ['catalog','完整 STEP 库与转换器','更多三维模型和本地 STEP 转换，下载量较大','install-catalog.cmd'],
]
function manageComponents() {
  const panel=dialog('组件管理')
  const box=document.createElement('div')
  box.id='componentList'
  box.textContent='正在检查本机组件…'
  panel.append(box)
  async function update(id) {
    try {
      const {stats,ready,message,running}=await localRequest('components',id?'install':'status',id || '')
      if (!box.isConnected || !$('modal').open) return
      const intro=document.createElement('p')
      intro.textContent='离线可用　'+stats.lands.toLocaleString('zh-CN')+
        ' 种封装 · '+stats.models.toLocaleString('zh-CN')+' 个三维模型'
      box.replaceChildren(intro)
      for (const [key,name,use,script] of components) {
        const row=document.createElement('div'), info=document.createElement('div')
        const label=document.createElement('strong'), note=document.createElement('small')
        label.textContent=name
        note.textContent=use+' · '+script
        info.append(label,note)
        row.append(info)
        const btn=button(row,running===key?'安装中…':ready[key]?'已安装':'安装',() => {
          if (!confirm('联网下载并安装「'+name+'」到程序目录？请确保目录可写，安装过程中保持 BoardLab 打开。')) return
          for (const el of box.querySelectorAll('button')) el.disabled=true
          update(key)
        })
        btn.disabled=!!running || ready[key]
        box.append(row)
      }
      const status=document.createElement('p')
      status.setAttribute('role','status')
      status.textContent=message || '可选组件按需联网安装，无需手动配置 Python 或环境变量。'
      box.append(status)
      if (running) setTimeout(() => { if (box.isConnected && $('modal').open) update() },2000)
    } catch(e) { box.textContent=e.message }
  }
  update()
}
click('startComponents',manageComponents)
click('components',manageComponents)
click('about', () =>
  dialog(
    '关于 BoardLab',
    'BoardLab 3.2.0\n三维 PCB 可视化与交互式电路仿真平台\n\n工程由本机回环服务读取。未启用云同步，启动时不连接外部设备。\n\n许可信息请参阅 LICENSE 和 THIRD_PARTY_NOTICES.md。',
  ),
)
click('settings', () => {
  let panel = dialog('设置', '外观　浅色\n数据处理　本机\n\n')
  let label = document.createElement('label'),
    level = document.createElement('input')
  level.type = 'range'
  level.min = 0
  level.max = 100
  level.value = 100 * +$('volume').value
  label.append('本次会话的初始音量', level)
  panel.append(label)
  level.oninput = () => {
    $('volume').value = level.value / 100
    audioUI()
  }
  button(panel, '清除本版模型映射与设备偏好', () => {
    if (!confirm('确认清除本版浏览器中的映射与设备偏好？')) return
    for (let k of Object.keys(localStorage))
      if (
        k.startsWith('boardlab.public.twi:') ||
        ['boardlabPublicModels', 'boardlabPublicSink'].includes(k)
      )
        localStorage.removeItem(k)
    location.reload()
  })
})
click('openProject', () => pickProject('file'))
click('openFolder', () => pickProject('folder'))
click('openPCB', () => pickProject('pcb'))
each(
  '[data-view]',
  (e) =>
    (e.onclick = () => {
      each('[data-view]', (el) => el.classList.toggle('active', e === el))
      view.view(e.dataset.view)
    }),
)
click('cold', () => arm?.request(0, { reset: 1 }))
$('inspect3').onchange = (e) => {
  let id = e.target.value
  if (id) {
    each('[data-view]', (el) => el.classList.remove('active'))
    view.view(id)
  }
  e.target.value = ''
  e.target.blur()
}
click('home', () => document.querySelector('[data-view=home]').click())
click('bare', () => {
  $('bare').classList.toggle('active', (bare = !bare))
  view.modes(bare, ghost)
})
click('ghost', () => {
  $('ghost').classList.toggle('active', (ghost = !ghost))
  view.modes(bare, ghost)
})
for (let id of ['plus', 'minus'])
  click(id, () => {
    view.zoom = Math.max(0.38, Math.min(7, view.zoom * (id === 'plus' ? 1.2 : 1 / 1.2)))
    view.resize()
  })
click('freeze', () => {
  trace.hold = trace.hold ? null : trace.latest(5000)
  txt('freeze', trace.hold ? '继续' : '冻结')
})
$('scope').onpointermove = (e) => {
  if (!trace) return
  trace.cursor = Math.max(0, Math.min(1, e.offsetX / $('scope').clientWidth))
}
click('csv', () => {
  let a = trace.hold || trace.latest(5000)
  if (!a.length) return say('尚无采样')
  download(
    'scope.csv',
    ['time_s,A_V,B_V,coil_A', ...a.map(([x, y, t, i]) => [t, x, y, i].join(','))].join('\r\n'),
  )
})
function advance(steps, one = false) {
  if (!sim || arm?.token) return
  sim.controls(power, keys)
  let a = sim.pin[probes[2]],
    z = sim.pin[probes[3]]
  for (let j = 0; j < steps; j++) {
    sim.step(one)
    if (!labUI.target || Math.round(sim.time / sim.dt) % 20 === 0)
      trace.add(sim.U[a], sim.U[z], sim.time, sim.buzz[0]?.i || 0)
    if (sim.mcu?.halt) {
      paused = true
      updatePower()
      break
    }
  }
}
function continuity(a, z) {
  if (!a || !z || a.island == null || z.island == null) return '未知'
  if (edits.some((e) => e.op === 'open' && [a.key, z.key].includes(e.a))) return '断开'
  let reach = new Set([a.island])
  for (let i = 0; i < edits.length; i++)
    for (let e of edits.filter((e) => e.op === 'short')) {
      let x = qBy(e.a).island,
        y = qBy(e.b).island
      if (reach.has(x) || reach.has(y)) {
        reach.add(x)
        reach.add(y)
      }
    }
  return reach.has(z.island) ? '导通' : b.lines.length ? '未连' : '未知'
}
let lastSpeed = 0
function paint() {
  if (!b) return
  labUI.paint()
  view.render(sim, keys)
  let a = qBy(probes[0]),
    z = qBy(probes[1]),
    voltage = sim ? sim.read(probes[0]) - sim.read(probes[1]) : NaN
  let check = $('mode').selectedIndex === 1
  txt(
    'reading',
    check
      ? power
        ? '请断电'
        : continuity(a, z)
      : Number.isFinite(voltage)
        ? (Math.abs(voltage) < 0.0005 ? 0 : voltage).toFixed(3)
        : '—',
  )
  txt('unit', check ? '' : 'V')
  txt(
    'relation',
    a && z
      ? '设计' +
          (a.net && a.net === z.net ? '同网' : '异网或空脚') +
          '  ·  ' +
          (power ? '断电后可查铜层' : '铜层与故障副本  ' + continuity(a, z))
      : '暂无测点',
  )
  txt('amp', arm ? '—' : sim ? (sim.current * 1000).toFixed(1) : '—')
  let warn = b.preview
    ? 'Gerber 仅几何预览'
    : b.parts.some((p) => p.problem)
      ? '部分求解 · 有未匹配或缺参器件'
      : !sim
        ? '未接电源'
        : sim.errors
          ? '迭代未收敛 ' + sim.errors + ' 次'
          : Math.abs(sim.current) > 0.35
            ? '电源过流，请检查短接'
            : sim.light.some((d) => d.i > 0.025)
              ? 'LED 电流超过 25 mA'
              : conf.volts > 15
                ? '超过常用低压模型范围'
                : sim.U.some((u) => Math.abs(u) > conf.volts + 1)
                  ? '节点超出供电范围'
                  : b.parts.some((p) => p.type === 'CATALOG') ? '部分器件仅匹配引脚和外形' : ''
  txt(
    'warn',
    arm?.warning ||
      warn ||
      sim?.mcu?.halt ||
      [...(sim?.mcu?.alerts || [])][0] ||
      (!sim?.mcu?.flash && labUI.target ? 'MCU 未加载固件' : '') ||
      '',
  )
  txt(
    'time',
    sim ? 't = ' + (sim.time * 1000).toFixed(3) + ' ms    ·    ' + lastSpeed.toFixed(3) + ' × 实际' : '',
  )
  txt('state', b.preview ? '预览' : paused ? '已暂停' : power ? '仿真运行中' : '已断电')
  if (tab === 'meters') {
    let [freq, cursor] = trace.draw($('scope'), +$('span').value, conf.volts || 5)
    txt('freq', arm ? '突发采样 · 时间见 SPI 导出' : freq)
    txt('cursor', cursor)
  } else if (tab === 'part')
    each('[data-pin]', (el) => {
      let q = qBy(el.dataset.pin)
      const reading = sim ? sim.read(q.key).toFixed(2) + 'V' : ''
      if (el.lastChild.textContent !== reading) el.lastChild.textContent = reading
    })
  else if (tab === 'fault')
    txt(
      'live',
      sim
        ? sim.light
            .map((d) => d.ref + ' ' + 'abcdefg·'[d.seg] + '   ' + (d.i * 1000).toFixed(3) + ' mA')
            .join('   /   ')
        : '请接电源',
    )
  signal = power && !paused && sim?.buzz.length ? coilSignal(trace.latest(600)) : null
  sound.update(signal, +$('volume').value)
  audioUI()
}
function tick(t) {
  if (boot) {
    let elapsed = Math.max(0, t - stamp)
    stamp = t
    try {
      if (arm?.token) {
        arm.tick(elapsed * +$('speed').value)
        lastSpeed = arm.speed || 0
      } else if (
        sim &&
        !paused &&
        (power ||
          sim.caps.some((c) => Math.abs(c.u) > 0.0001) ||
          sim.coils.some((b) => Math.abs(b.i) > 1e-6) ||
          keys.size ||
          sim.power)
      ) {
        let steps = Math.min(sim.mcu ? 2400 : 4500, Math.round(elapsed * 500 * +$('speed').value))
        advance(steps)
        lastSpeed = steps / (elapsed * 500 || 1)
      } else lastSpeed = 0
      paint()
    } catch (e) {
      paused = true
      updatePower()
      say('求解停止 · ' + e.message)
    }
  }
  requestAnimationFrame(tick)
}
function initialize() {
  const actions = {
    mode: () => probe >= 0,
    error: say,
    measure,
    press,
    pick: (h) => {
      if (h.ref) select(h.ref)
      else {
        view.select('', '')
        txt('nettag', '')
      }
    },
    hover: (h) => txt('tooltip', h.pad?.ref ? h.pad.key + ' · ' + (h.pad.net || 'NC') : h.ref || ''),
  }
  try {
    view = new Viewer($('view'), actions)
  } catch (e) {
    console.warn('三维视图不可用',e)
    view = new FlatViewer($('view'),actions)
    document.querySelector('[data-view=home]').parentElement.hidden=true
    $('bare').hidden=$('ghost').hidden=true
    txt('applyLayout','应用布局')
    txt('target','WebGL 2 不可用 · 已切换二维俯视')
  }
  labUI = new Workbench({
    say,
    download,
    select,
    resetTrace,
    getSim: () => sim,
    view,
    powerSettings,
    stop: () => {
      power = paused = false
      updatePower()
      if (sim) advance(2)
    },
    run: () => {
      power = true
      paused = false
      updatePower()
    },
    pause: () => {
      paused = true
      updatePower()
    },
    single: () => {
      power = paused = true
      updatePower()
      if (!sim.mcu.cpu) {
        for (let j = 0; j < 100 && !sim.mcu.cpu; j++) advance(1, true)
      } else advance(1, true)
      paint()
    },
    getPaused: () => paused,
  })
}
setInterval(() => fetch('/ping').catch(() => {}), 15000)
requestAnimationFrame(tick)
