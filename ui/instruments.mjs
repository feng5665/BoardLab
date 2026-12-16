// SPDX-License-Identifier: MIT
export function frequency(arr, k = 0) {
  if (arr.length < 3) return 0
  let hi = -Infinity,
    lo = Infinity
  for (let a of arr) {
    hi = Math.max(hi, a[k])
    lo = Math.min(lo, a[k])
  }
  if (hi - lo < (k === 3 ? 0.0006 : 0.15)) return 0
  let up = false,
    edges = []
  for (let i = 0; i < arr.length; i++) {
    if (arr[i][k] < (hi + lo) * 0.5 - (hi - lo) * 0.08) up = true
    if (up && arr[i][k] > (hi + lo) * 0.5 + (hi - lo) * 0.08) {
      edges.push(i)
      up = false
    }
  }
  if (edges.length < 2) return 0
  return (edges.length - 1) / (arr[edges.at(-1)][2] - arr[edges[0]][2])
}
export class Trace {
  constructor() {
    this.buffer = []
    this.at = 0
    this.hold = null
    this.cursor = 0.75
  }
  add(a, b, t, i) {
    this.buffer[this.at] = [a, b, t, i]
    this.at = (this.at + 1) % 6000
  }
  latest(n) {
    return this.at >= n
      ? this.buffer.slice(this.at - n, this.at)
      : this.buffer.slice(Math.max(this.at, 6000 + this.at - n)).concat(this.buffer.slice(0, this.at))
  }
  draw(canvas, count, volts) {
    const samples = this.hold || this.latest(5000),
      arr = samples.slice(-count),
      c = canvas.getContext('2d'),
      w = canvas.width,
      h = canvas.height
    c.clearRect(0, 0, w, h)
    c.lineWidth = 1
    c.strokeStyle = '#cddce8'
    c.beginPath()
    for (let i = 0; i <= 10; i++) {
      c.moveTo((w * i) / 10, 0)
      c.lineTo((w * i) / 10, h)
    }
    for (let i = 1; i <= 5; i++) {
      c.moveTo(0, (h * i) / 6)
      c.lineTo(w, (h * i) / 6)
    }
    c.stroke()
    let max = Math.max(1, volts, ...arr.map((a) => Math.max(Math.abs(a[0]), Math.abs(a[1])))) * 1.1
    let min = Math.min(-0.3, ...arr.map((a) => Math.min(a[0], a[1]))),
      y = (v) => h * 0.93 - ((v - min) / (max - min)) * h * 0.86
    c.font = '21px Consolas'
    c.fillStyle = '#627e91'
    c.fillText(max.toFixed(1) + ' V', 9, 22)
    c.fillText('0', 9, y(0) - 8)
    const x = (i) => (w * (i + count - arr.length)) / (count - 1)
    for (let k of [1, 0]) {
      c.strokeStyle = ['#1274c7', '#ed921d'][k]
      c.lineWidth = 3.1
      c.beginPath()
      arr.forEach((a, i) => c.lineTo(x(i), y(a[k])))
      c.stroke()
    }
    let cursor = Math.round((count - 1) * this.cursor) - (count - arr.length)
    c.strokeStyle = '#49697f'
    c.lineWidth = 2
    c.setLineDash([7, 6])
    c.beginPath()
    c.moveTo(w * this.cursor, 0)
    c.lineTo(w * this.cursor, h)
    c.stroke()
    c.setLineDash([])
    let a = arr[cursor],
      format = (f) => (f > 1000 ? (f / 1000).toFixed(2) + ' kHz' : f ? Math.round(f) + ' Hz' : '—')
    return [
      'A ' + format(frequency(arr)) + '  ·  B ' + format(frequency(arr, 1)),
      a
        ? 't ' +
          (a[2] * 1000).toFixed(3) +
          ' ms   A ' +
          a[0].toFixed(3) +
          ' V   B ' +
          a[1].toFixed(3) +
          ' V'
        : '等待采样',
    ]
  }
}
// Convert a full period of simulated coil current to a periodic PCM signal.
// No audio file, oscillator preset, keyboard code or display number is used.
export function coilSignal(arr) {
  let hz = frequency(arr, 3)
  if (!hz || hz > 16000 || hz < 60) return null
  let n = Math.round(1 / hz / (arr[1][2] - arr[0][2])),
    end = arr.length
  if (n > end || n < 2) return null
  let wave = arr.slice(-n).map((a) => a[3]),
    mean = wave.reduce((a, b) => a + b, 0) / n
  return { hz, wave: wave.map((v) => Math.min(0.9, Math.max(-0.9, (v - mean) * 50))) }
}
