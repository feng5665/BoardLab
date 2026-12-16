// SPDX-License-Identifier: MIT
export const roles = {
  STM_A: 'Blue Pill · A 排 VB C13 C14 C15 A0–7 B0 B1 B10 B11 R 3V3 G G',
  STM_B: 'Blue Pill · B 排 3V3 G 5V B9–3 A15 A12–8 B15–12',
  TFT: 'ILI9341 · VCC GND DIN CLK CS DC RST BL',
  AVR: 'ATmega328P · 按 PDIP28 的 1–28 顺序，含复位、供电、串口、ISP、时钟及 TWI',
  OLED: 'SSD1306 · VCC GND SCL SDA [RESET]',
  LCD: 'PCF8574 + HD44780 · VCC GND SCL SDA',
  IMU: 'MPU6050 · VCC GND SCL SDA',
  R: '两端',
  C: '正、负（有极性时）',
  D: '阳极、阴极',
  LED: '阳极、阴极',
  NPN: 'E、B、C',
  SW: '常开两端（四脚按 1-2、3-4 内连）',
  PORT: '端子，电源另选',
  BZ: '正、负',
  BCD: 'B C LT BI LE D A VSS e d c b a g f VDD',
  TIMER: 'GND TRIG OUT RESET CTRL THR DIS VCC',
  SEG: 'e d COM c dp b a COM f g',
  UNKNOWN: '未匹配 / 不参与求解',
}
export function quantity(s) {
  let m = String(s)
    .trim()
    .replace(/(\d)([kKRMuμµnp])(\d+)/, '$1.$3$2')
    .match(/^(\d*\.?\d+(?:e[+-]?\d+)?)\s*([RkKMmnuµμp]?)(?:Ω|[oO]hm|F|f|欧)?$/)
  return m
    ? Number(m[1]) *
        ({ k: 1e3, K: 1e3, M: 1e6, m: 0.001, n: 1e-9, u: 1e-6, µ: 1e-6, μ: 1e-6, p: 1e-12 }[m[2]] || 1)
    : NaN
}
const types = [
  ['STM_A', /BLUE[ _-]?PILL[ _-]A\b/],
  ['STM_B', /BLUE[ _-]?PILL[ _-]B\b/],
  ['TFT', /ILI9341/],
  ['AVR', /ATMEGA328P/],
  ['OLED', /SSD1306/],
  ['IMU', /MPU6050/],
  ['LCD', /LCD1602|PCF8574/],
  ['BCD', /(?:CD|HEF|MC1|HCF)?4511(?:B|E|P|\b)/],
  ['TIMER', /(?:NE|LM|SE|TLC)555/],
  ['SEG', /CC056|7SEG.*CC/],
  ['BZ', /HY1201|BUZ-|PASSIVE.*BUZ/],
  ['SW', /TS-1102|SW[-_]|BUTTON|SWITCH/],
  ['NPN', /9013|TO92_EBC/],
  ['PORT', /KF128|CONN-|HDR_|TERMINAL/],
  ['LED', /\bLED|LED_/],
  ['D', /4148|DO-35|DIODE/],
  ['R', /RES[-_]|AXIAL_R|\bR0[2468]0[125]|^RES\b/],
  ['C', /CAP[-_]|C0[2468]0[125]|^CAP\b/],
]
export function bind(board, lib = {}) {
  let result = structuredClone(board)
  for (let p of result.parts) {
    p.signature = [p.model, p.fp, p.value].join('|')
    let t =
      types.find(([, r]) => r.test((p.model + ' ' + p.fp + ' ' + p.value).toUpperCase()))?.[0] ||
      'UNKNOWN'
    p.instance = '@' + board.uuid + '|' + p.ref + '|' + p.signature
    let settings = lib[p.instance] || lib[p.signature] || {}
    p.type = settings.type || t
    p.shape = settings.shape || p.type
    p.glb = settings.glb
    p.glbw = settings.glbw
    p.glba = settings.glba
    p.order = settings.order || p.pins.map((q) => q.num)
    p.value = settings.value || p.value

    p.amount = quantity(p.value)
    if (['R', 'C'].includes(p.type) && !(p.amount > 0)) {
      p.problem = '缺少有效参数'
    }
    if (p.type === 'UNKNOWN') p.problem = '未建模（IC 或 MCU 需电气模型及固件）'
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
          NPN: 3,
          BCD: 16,
          SEG: 10,
          TIMER: 8,
          PORT: 1,
        }[p.type] || 2)
    )
      p.problem = '引脚映射不完整'
    if (p.problem) result.notes.push(p.ref + ' · ' + p.problem)
  }
  return result
}
