// SPDX-License-Identifier: MIT
import { f103Pins } from './links.mjs'
import { avr328 } from './chips.mjs'

// Physical pad numbers in the internal ATmega328P signal order.
const avrPads = {
  TQFP32: [29,30,31,32,1,2,4,3,7,8,9,10,11,12,13,14,15,16,17,18,20,21,23,24,25,26,27,28],
  NANO: [3,2,1,5,6,7,27,4,null,null,8,9,10,11,12,13,14,15,16,27,18,29,19,20,21,22,23,24],
  UNO: [3,15,16,17,18,19,5,6,null,null,20,21,22,23,24,25,26,27,28,5,30,7,9,10,11,12,13,14],
}
export function avrNumbers(p) {
  if (!p.avrVariant) return p.order
  return avrPads[p.avrVariant].map((n) => n ? p.order[n - 1] : null)
}
export function espTarget(p) {
  const name = (p.profile?.id || p.model || p.value || '').toUpperCase().replace(/[-_ ]/g, '')
  if (/ESP32C3/.test(name)) return 'esp32c3'
  if (/ESP32S3/.test(name)) return 'esp32s3'
  if (/ESP32(?:WROOM|WROVER|PICO|D0WD|DEVKIT|$)/.test(name)) return 'esp32'
  return ''
}
export function cadDefaults(id) {
  const dip = /^Proteus\/MCAD:DIP\d+.*\.step$/i.test(id)
  const nano = /^Proteus\/MCAD:arduino nano\.step$/i.test(id)
  // Legacy library files use different drawing units. These presets are user-adjustable.
  const jack = /^Proteus\/LIBRARY:RJ11\.3ds$/i.test(id)
  const sw = /^Proteus\/LIBRARY:Switch\.3ds$/i.test(id)
  return { cadAngle: 0, cadTilt: dip || nano ? 90 : 0, cadRoll: 0, cadX: 0, cadY: 0,
    cadScale: jack ? 0.001 : sw ? 0.01 : 1,
    cadZ: dip ? -3.3 : nano ? -8.5 : jack ? -3.24 : sw ? -3.8 : 0 }
}
export function padRole(p, num) {
  const i = p.order.indexOf(num)
  if (p.problem || i < 0) return p.profile?.pins[num]
  if (p.portNames) return p.portNames[num] || p.profile?.pins[num]
  if (p.type === 'AVR') return avr328.pins[avrNumbers(p).indexOf(num)] || p.profile?.pins[num]
  if (p.type === 'F103') return f103Pins[p.target.at(-2)][i]
  if (p.type === 'CATALOG' && p.profile) return p.profile.pins[Object.keys(p.profile.pins)[i]]
  return pinRoles(p.type)[i] || p.profile?.pins[num]
}
export function compatiblePins(part, profile) {
  const keys = Object.keys(profile.pins)
  const actual = new Set(part.pins.map((q) => q.num))
  if (!actual.size || ![...actual].every((n) => Object.hasOwn(profile.pins, n))) return false
  return actual.size === keys.length || (/ESP32.*(?:WROOM|WROVER|MINI)/.test(profile.id) && actual.size === keys.length - 1 &&
    !actual.has(keys.at(-1)) && profile.pins[keys.at(-1)] === 'GND')
}
// Align the model datum with numbered PCB pads in the local component frame.
export function fitFootprint(p) {
  if (!p.profile?.pads || p.cad !== p.profile.model || p.problem) return
  const rad = (p.angle || 0) * Math.PI / 180
  const c = Math.cos(rad), s = Math.sin(rad), points = []
  for (const q of p.pins) {
    const pad = p.profile.pads[q.num]
    if (!Array.isArray(pad) || pad.length !== 2 || !pad.every(Number.isFinite)) continue
    const dx = q.x - p.x, dy = q.y - p.y
    points.push([(dx*c + dy*s) * (p.bottom ? -1 : 1), dy*c - dx*s, ...pad])
  }
  if (points.length < 2 || points.length < p.pins.length / 2) return
  let best
  for (const angle of [0, 90, 180, 270]) {
    const a = angle * Math.PI / 180, u = Math.cos(a), v = Math.sin(a)
    const offsets = points.map(([x,y,i,j]) => [x-i*u+j*v, y-i*v-j*u])
    const avg = (k) => offsets.reduce((sum,t) => sum + t[k], 0) / points.length
    const x = avg(0), y = avg(1)
    const error = Math.sqrt(offsets.reduce((sum,[a,b]) => sum + (a-x)**2 + (b-y)**2, 0) / points.length)
    if (error <= 0.55 && (!best || error < best.error)) best = { x, y, angle, error }
  }
  return best
}
export function capability(p) {
  if (i2cLayouts[p.type] && !p.problem) return 'AVR I²C · ' + modelNames[p.type]
  if (p.type === 'AVR' && !p.problem) return 'AVR 固件 · ' + (p.avrVariant || 'PDIP28')
  if (p.type === 'F103' && !p.problem) return p.target + ' · 板级固件'
  if (espTarget(p)) return 'ESP 独立固件 · UART，不联动板上 GPIO'
  if (p.type === 'CATALOG') return p.problem ? '引脚未绑定 · 无内部电路仿真' : '引脚与外形 · 无内部电路仿真'
  return ''
}
const quad = '1A 1B 1Y 2A 2B 2Y GND 3Y 3A 3B 4Y 4A 4B VCC'
const hex = '1A 1Y 2A 2Y 3A 3Y GND 4Y 4A 5Y 5A 6Y 6A VCC'
export const logicPins = {
  '74HC00': quad,
  '74HC02': '1Y 1A 1B 2Y 2A 2B GND 3A 3B 3Y 4A 4B 4Y VCC',
  '74HC04': hex,
  '74HC08': quad,
  '74HC14': hex,
  '74HC32': quad,
  '74HC86': quad,
  '74HC125': '/1OE 1A 1Y /2OE 2A 2Y GND 3Y 3A /3OE 4Y 4A /4OE VCC',
  '74HC138': 'A B C /G2A /G2B G1 /Y7 GND /Y6 /Y5 /Y4 /Y3 /Y2 /Y1 /Y0 VCC',
}
export const modelNames = {
  LM75B: '数字温度计', BH1750: '环境光传感器', EEPROM02: '24C02 / 24LC02B', IMU: 'MPU6050 / GY-521',
  F103: 'STM32F103x8 / xB 裸芯片', CATALOG: '器件库引脚与外形',
  L: '电感', POT: '线性电位器', SCHOTTKY: '肖特基二极管', ZENER: '稳压二极管',
  PNP: '三极管', NPN: '三极管', NMOS: 'N 沟道增强型', PMOS: 'P 沟道增强型',
  '74HC00': '与非门', '74HC02': '或非门', '74HC04': '反相器', '74HC08': '与门',
  '74HC14': '施密特反相器', '74HC32': '或门', '74HC86': '异或门',
  '74HC125': '三态缓冲器', '74HC138': '3 线至 8 线译码器',
}
export const diodeTypes = ['D', 'LED', 'SCHOTTKY', 'ZENER']
export const valuedTypes = ['R', 'C', 'L', 'POT', 'ZENER']
const pinNames = {
  ...logicPins, POT: '0% W 100%', NPN: 'E B C', PNP: 'E B C', NMOS: 'G S D', PMOS: 'G S D',
}
export function pinRoles(type) {
  return diodeTypes.includes(type) ? ['A', 'K'] : pinNames[type]?.split(' ') || []
}
export const roles = {
  F103: 'STM32F103x8 / xB · LQFP48、64、100 · 按封装脚号顺序',
  CATALOG: '器件库映射 · 按资料中的脚号顺序填写，内部电路不参与求解',
  STM_A: 'Blue Pill · A 排 VB C13 C14 C15 A0–7 B0 B1 B10 B11 R 3V3 G G',
  STM_B: 'Blue Pill · B 排 3V3 G 5V B9–3 A15 A12–8 B15–12',
  TFT: 'ILI9341 · VCC GND DIN CLK CS DC RST BL',
  AVR: 'ATmega328P · 按 PDIP28 的 1–28 顺序，含复位、供电、串口、ISP、时钟及 TWI',
  OLED: 'SSD1306 · VCC GND SCL SDA [RESET]',
  LCD: 'PCF8574 + HD44780 · VCC GND SCL SDA',
  IMU: 'MPU6050 · VCC GND SCL SDA',
  LM75B: '温度计 · VCC GND SCL SDA',
  BH1750: '照度计 · VCC GND SCL SDA',
  EEPROM02: '24C02 · VCC GND SCL SDA [WP]',
  R: '两端，0 Ω 按 0.04 Ω 跳线近似',
  C: '正、负（有极性时）',
  L: '两端，电感量如 4.7µH 或 10mH',
  POT: '起点、滑动端、终点。参数填总阻值，如 10k',
  D: '阳极、阴极',
  SCHOTTKY: '阳极、阴极。请核对阴极色环',
  ZENER: '阳极、阴极。参数填反向稳压值，如 5.1V 或 5V1',
  LED: '阳极、阴极',
  NPN: 'E、B、C',
  PNP: 'E、B、C',
  NMOS: 'G、S、D（栅、源、漏）',
  PMOS: 'G、S、D（栅、源、漏）',
  SW: '常开两端（四脚按 1-2、3-4 内连）',
  PORT: '端子，电源另选',
  BZ: '正、负',
  BCD: 'B C LT BI LE D A VSS e d c b a g f VDD',
  TIMER: 'GND TRIG OUT RESET CTRL THR DIS VCC',
  SEG: 'e d COM c dp b a COM f g',
  ...logicPins,
  UNKNOWN: '未匹配 / 不参与求解',
}
// Nominal VZ in order from 1N4728A to 1N4761A (Vishay document 85816).
const zenerVolts = [
  3.3, 3.6, 3.9, 4.3, 4.7, 5.1, 5.6, 6.2, 6.8, 7.5, 8.2, 9.1, 10, 11, 12, 13, 15,
  16, 18, 20, 22, 24, 27, 30, 33, 36, 39, 43, 47, 51, 56, 62, 68, 75,
]
export function quantity(s, type) {
  if (type === 'ZENER') {
    const part = String(s).trim().toUpperCase()
    const index = part.match(/^1N(47\d\d)A?(?:[-,].*)?$/)
    if (index) return zenerVolts[Number(index[1]) - 4728] ?? NaN
    const v = part.replace(/^(?:BZT52[ABC]|BZX55C)-?(\d+(?:V\d+)?)(?:[A-Z,-].*)?$/, '$1')
    return /^\d+(?:\.\d+V?|V\d*)?$/.test(v) ? Number(v.replace('V', '.')) : NaN
  }
  let m = String(s)
    .trim()
    .replace(/(\d)([kKRMuUμµmnp])(\d+)/, '$1.$3$2')
    .match(/^(\d*\.?\d+(?:[eE][+-]?\d+)?)\s*([RkKMmnuUµμp]?)(Ω|[oO][hH][mM]s?|[FfHh]|欧)?$/)
  if (!m) return NaN
  const unit = m[3]?.toUpperCase()
  if (type && unit && (unit === 'H' ? type !== 'L' : unit === 'F' ? type !== 'C' : !['R', 'POT'].includes(type)))
    return NaN
  if (m[2] === 'R' && (type === 'C' || type === 'L')) return NaN
  return Number(m[1]) *
    ({ k: 1e3, K: 1e3, M: 1e6, m: 1e-3, n: 1e-9, u: 1e-6, U: 1e-6, µ: 1e-6, μ: 1e-6, p: 1e-12 }[m[2]] || 1)
}
export function validAmount(type, amount) {
  return Number.isFinite(amount) && (amount > 0 || (type === 'R' && amount === 0))
}
const types = [
  ['STM_A', /BLUE[ _-]?PILL[ _-]A\b/],
  ['STM_B', /BLUE[ _-]?PILL[ _-]B\b/],
  ['TFT', /ILI9341/],
  ['AVR', /ATMEGA328P/],
  ['OLED', /SSD1306/],
  ['LCD', /LCD1602|PCF8574/],
  ['BCD', /(?:CD|HEF|MC1|HCF)?4511(?:B|E|P|\b)/],
  ['TIMER', /(?:NE|LM|SE|TLC)555/],
  ['SEG', /CC056|7SEG.*CC/],
  ['BZ', /HY1201|BUZ-|PASSIVE.*BUZ/],
  ['POT', /POTENTIOMETER|TRIMPOT|(?:^|[^A-Z])POT(?:$|[^A-Z])|3296[WPXZ]|电位器/],
  ['SCHOTTKY', /SCHOTTKY|肖特基|(?:^|[^A-Z0-9])(?:SS[12345][046]|1N581[789]|BAT54)(?!\d)/],
  ['ZENER', /ZENER|稳压二极管|BZT52|BZX55|1N47(?:2[89]|[345]\d|6[01])(?!\d)/],
  ['NMOS', /2N7002|BSS138|AO3400|N[-_ ]?MOS(?:FET)?\b/],
  ['PMOS', /BSS84|AO3401|P[-_ ]?MOS(?:FET)?\b/],
  ['PNP', /(?:^|[^A-Z0-9])S?9012(?!\d)|S8550|2N3906|MMBT3906|\bPNP\b/],
  ['NPN', /(?:^|[^A-Z0-9])S?9013(?!\d)|S8050|2N3904|MMBT3904|TO92_EBC|\bNPN\b/],
  ['SW', /TS-1102|SW[-_]|BUTTON|SWITCH/],
  ['PORT', /KF128|CONN-|HDR_|TERMINAL/],
  ['LED', /\bLED|LED_/],
  ['D', /4148|1N400[1-7]|DO-35|DIODE/],
  ['L', /INDUCTOR|IND[-_]|电感|\bL(?:0402|0603|0805|1206|1210)/],
  ['R', /RES[-_]|AXIAL_R|\bR0[2468]0[125]|^RES\b/],
  ['C', /CAP[-_]|C0[2468]0[125]|^CAP\b/],
]
// Each row gives the physical pins for power, ground, clock, data and optional WP.
const i2cLayouts = {
  LM75B: { pattern: /LM75B/, 8: [8,4,2,1] },
  EEPROM02: { pattern: /24(?:AA|LC|C)02(?!\d)/, 8: [8,4,6,5,7] },
  BH1750: { pattern: /BH1750|GY[-_ ]?30\b/, 5: [1,5,2,3] },
  IMU: { pattern: /MPU[-_ ]?6050|GY[-_ ]?521/, 8: [1,2,3,4], 24: [13,18,23,24] },
}
const pinCounts = {
  SCHOTTKY: 2, ZENER: 2, L: 2,
  ...Object.fromEntries(Object.keys(pinNames).map((t) => [t, pinRoles(t).length])),
}
export function mappingIssue(type, order) {
  if (i2cLayouts[type] && (order.length < 4 || order.length > (type === 'EEPROM02' ? 5 : 4) ||
      new Set(order).size !== order.length)) return '请按电源、地、时钟、数据的顺序填写不同脚号'
  const count = pinCounts[type]
  if (count && (order.length !== count || new Set(order).size !== count || order.includes('')))
    return type + ' 需要 ' + count + ' 个不同的实际脚号'
}
function autoOrder(p, text) {
  const nums = p.pins.map((q) => q.num)
  if (i2cLayouts[p.type]) {
    const named = [/^(VCC|VDD|VIN|3V3)$/, /^GND$/, /^SCL$/, /^SDA$/].map((re) =>
      nums.find((n) => re.test(n.toUpperCase())))
    if (named.every(Boolean)) return p.type === 'EEPROM02' && nums.includes('WP') ? [...named, 'WP'] : named
    return (i2cLayouts[p.type][nums.length] || [1,2,3,4]).map(String)
  }
  const names = pinRoles(p.type)
  if (names.length && names.length === nums.length) {
    const named = names.map((n) => nums.find((q) => q.toUpperCase() === n))
    if (named.every(Boolean)) return named
    if (names[0] === 'A' && nums.join() === '1,2' && /BZT52|K1[-_ ]?A2|1K[-_ ]?2A/.test(text))
      return ['2', '1']
    if (names[0] === 'E' && nums.join() === '1,2,3') {
      if (/TO[-_]?92[-_]CBE/.test(text)) return ['3', '2', '1']
      if (/MMBT390[46]|SOT[-_]?23|[-_]BEC\b/.test(text)) return ['2', '1', '3']
    }
  }
  return nums
}
function f103Target(text) {
  if (/BLUE[ _-]?PILL|BGA|QFN/.test(text)) return
  return text.match(/STM32F103[CRV][8B](?=(?:T[X0-9]?(?:TR)?)?(?![A-Z0-9]))/)?.[0]
}
function detectType(p, text) {
  if (p.profile?.id?.startsWith('Footprint:')) return 'CATALOG'
  if (p.profile?.id) text = p.profile.id.split(':').at(-1).toUpperCase()
  if (f103Target(text)) return 'F103'
  if (/ATMEGA328P(?!B)/.test(text) && [28, 32].includes(p.pins.length)) return 'AVR'
  if (p.profile?.id === 'MCU_Module:Arduino_Nano_v3.x' || p.profile?.id === 'MCU_Module:Arduino_UNO_R3')
    return 'AVR'
  if (/ESP32|ESP8266|STM32|RP2040|RP2350|NRF52|ARDUINO|RASPBERRY[ _-]?PI/.test(text) ||
      /^(MCU_|RF_Module:|CPU_|Local_Module:)/.test(p.profile?.id)) return 'CATALOG'
  for (const [type, layout] of Object.entries(i2cLayouts))
    if (layout.pattern.test(text))
      return p.pins.length === 4 || layout[p.pins.length] ? type : 'CATALOG'
  const hc = text.match(/74HC\d+/)?.[0]
  if (Object.hasOwn(logicPins, hc)) return hc
  const model = types.find(([, pattern]) => pattern.test(text))
  if (model?.[0] === 'AVR' || (model?.[0] === 'TFT' && p.pins.length !== 8) ||
      (['IMU', 'LCD', 'OLED'].includes(model?.[0]) && p.pins.length > 5)) return 'CATALOG'
  if (model) return model[0]
  if (p.profile || /(?:QFP|QFN|BGA|TSSOP|SOIC|LGA)[-_ ]?\d+|HC[-_]?SR04|MAX7219|NRF24L01|L298N|GY-521|DS18B20|DHT[12][12]|MP1584|LM2596|HC-0[56]|RC522|DRV8825|A4988|SIM800|NEO-6M|INA219|VL53L0X|ST77(?:35|89)|W5500/.test(text))
    return 'CATALOG'
  if (p.pins.length === 3 && /^RV\d+$/i.test(p.ref)) return 'POT'
  if (p.pins.length === 2 && /^[RCL]\d+$/i.test(p.ref)) return p.ref[0].toUpperCase()
  return 'UNKNOWN'
}
// A recommendation for the wiring dialog only. Pin order is never a polarity hint.
export function suggestSupply(board) {
  const numeric = /^\+?(?:\d+(?:\.\d+)?V|\d+V\d+)$/i
  const ground = q => /^(?:GND|VSS|0V|DC-|BAT-)$/i.test(q.net)
  const positive = q => /^(?:VCC|VDD|VIN|VBAT|VBUS|DC\+|BAT\+|V\+)$/i.test(q.net) ||
    (numeric.test(q.net) && !ground(q))
  const ports = board.parts.filter(p => p.type === 'PORT' || /^(?:P|J|CN|DC|BAT|POWER)\d+$/i.test(p.ref))
  const inputs = ports.filter(p => p.pins.some(positive) && p.pins.some(ground))
  const candidates = (inputs.length ? inputs : board.parts).flatMap(p => p.pins)
  function uniqueNet(predicate) {
    const matches = candidates.filter(predicate)
    return new Set(matches.map(q => q.net)).size === 1 ? matches[0] : null
  }
  const pos = uniqueNet(positive), neg = uniqueNet(ground)
  const result = { pos: pos?.key, neg: neg?.key }
  if (!pos || !neg) return result

  // Only accept explicit supply labels near a connector, never capacitor ratings.
  const rated = numeric.test(pos.net) ? Number(pos.net.replace(/V$/i, '').replace(/V/i, '.')) : null
  const labels = []
  if (inputs.length === 1) {
    for (const mark of board.silk || []) {
      if (typeof mark.text !== 'string' || !inputs[0].pins.some(q => Math.hypot(mark.x - q.x, mark.y - q.y) <= 20)) continue
      const match = /^(?:DC|VIN|INPUT)\s*[:：]?\s*(\d+(?:\.\d+)?)\s*(?:V?\s*[-–—~至]\s*(\d+(?:\.\d+)?)\s*)?V$/i.exec(mark.text.trim())
      if (match) labels.push({ text: mark.text.trim(), min: +match[1], max: +(match[2] || match[1]) })
    }
  }
  if (labels.length > 1) return result
  const label = labels[0]
  const volts = rated ?? label?.max
  if (volts >= 0.1 && volts <= 30 && (!label || (label.min > 0 && label.min <= volts && volts <= label.max))) {
    result.volts = volts
    result.source = rated ? '网络 ' + pos.net : '板上丝印 ' + label.text
  }
  return result
}

export function bind(board, lib = {}) {
  let result = structuredClone(board)
  for (let p of result.parts) {
    p.signature = [p.model, p.fp, p.value].join('|')
    const text = [p.model, p.fp, p.value].join(' ').toUpperCase()
    p.instance = '@' + board.uuid + '|' + p.ref + '|' + p.signature
    let settings = lib[p.instance] || lib[p.signature] || {}
    if (settings.profile) p.profile = settings.profile
    p.type = settings.type || detectType(p, text)
    if (p.type === 'F103') p.target = f103Target(p.profile?.id.toUpperCase() || text) || 'STM32F103C8'
    p.shape = settings.shape || p.type
    if (!settings.shape && i2cLayouts[p.type] && (p.type !== 'IMU' || p.pins.length === 24)) p.shape = 'CATALOG'
    if (p.type === 'AVR') {
      if (p.profile?.id === 'MCU_Module:Arduino_Nano_v3.x') p.avrVariant = 'NANO'
      else if (p.profile?.id === 'MCU_Module:Arduino_UNO_R3') p.avrVariant = 'UNO'
      else if (p.pins.length === 32) p.avrVariant = 'TQFP32'
      if (p.avrVariant && !settings.shape) p.shape = 'CATALOG'
    }
    const passive = ['CATALOG', 'F103'].includes(p.shape)
    const staticShape = !['SW','LED','SEG','OLED','LCD','STM_A','STM_B','TFT'].includes(p.shape)
    p.cad = staticShape ? settings.cad ?? (((passive || p.placed) && p.profile?.model) || p.localCad || '') : ''
    for (const [field, value] of Object.entries(cadDefaults(p.cad)))
      p[field] = Number.isFinite(settings[field]) ? settings[field] : value
    p.glb = settings.glb
    p.glbw = settings.glbw
    p.glba = settings.glba
    p.order = settings.order || autoOrder(p, text)
    if (i2cLayouts[p.type]) {
      const labels = ['VCC', 'GND', 'SCL', 'SDA', 'WP']
      p.portNames = Object.fromEntries(p.order.map((n, i) => [n, labels[i]]))
    }
    if (p.type === 'CATALOG' && p.profile && !settings.order) {
      const nums = Object.keys(p.profile.pins)
      if (compatiblePins(p, p.profile)) {
        p.order = nums.filter((n) => p.pins.some((q) => q.num === n))
        if (p.order.length < nums.length) result.notes.push(p.ref + ' · 缺少末尾接地焊盘，请核对封装')
      } else {
        p.problem = '资料与焊盘编号不符，请手动映射'
        p.cad = settings.cad || ''
      }
    }
    p.value = settings.value || p.value
    if (p.type === 'POT')
      p.wiper = Number.isFinite(settings.wiper) ? Math.max(0, Math.min(100, settings.wiper)) : 50

    p.amount = quantity(p.value, p.type)
    if (valuedTypes.includes(p.type) && !validAmount(p.type, p.amount)) {
      p.problem = p.type === 'ZENER' ? '请填写稳压值，如 5.1V' : '缺少有效参数'
    }
    if (p.type === 'UNKNOWN') p.problem = '未建模（IC 或 MCU 需电气模型及固件）'
    if (p.type === 'CATALOG' && !p.profile) p.problem = '仅外形 · 请从器件库匹配引脚'
    if (p.type === 'CATALOG' && p.profile && settings.order) {
      const count = compatiblePins(p, p.profile) ? new Set(p.pins.map((q) => q.num)).size : Object.keys(p.profile.pins).length
      if (p.order.length !== count || new Set(p.order).size !== count) p.problem = '资料与焊盘数量不符或脚号重复'
    }
    if (p.type === 'AVR' || p.type === 'F103') {
      const count = p.type === 'F103' ? f103Pins[p.target.at(-2)].length : p.avrVariant === 'NANO' ? 30 : p.avrVariant ? 32 : 28
      if (p.order.length !== count || new Set(p.order).size !== count ||
          (!settings.order && !p.order.every((n, i) => n === String(i + 1))))
        p.problem = '请核对封装和 ' + count + ' 个引脚的顺序'
    }
    if (
      p.order.some((n) => !p.pins.some((q) => q.num === n)) ||
      p.order.length <
        ({
          STM_A: 20,
          STM_B: 20,
          TFT: 8,
          AVR: 28,
          OLED: 4,
          LCD: 4,
          IMU: 4,
          BCD: 16,
          SEG: 10,
          TIMER: 8,
          PORT: 1,
        }[p.type] || 2)
    )
      p.problem = '引脚映射不完整'
    if (!settings.order && logicPins[p.type] &&
        !p.order.every((n, i) => n === String(i + 1)) &&
        p.order.map((n) => n.toUpperCase()).join(' ') !== logicPins[p.type])
      p.problem = '非标准逻辑芯片脚号，请手动映射'
    p.problem = mappingIssue(p.type, p.order) || p.problem
    if (p.problem) result.notes.push(p.ref + ' · ' + p.problem)
  }
  return result
}
