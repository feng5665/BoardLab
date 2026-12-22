// SPDX-License-Identifier: MIT
import { copper } from './copper.mjs'
import { logicPins } from './library.mjs'

// Pad geometry in local mm, viewed from the top. Placement coordinates use the PCB frame.
const rad = (angle) => angle * Math.PI / 180
export const round = (n) => Math.round(n * 1e5) / 1e5
export const origin = (b) => [b.cx - b.w / 2, b.cy - b.h / 2]
export function snap(b, x, y, grid) {
  const [u,v] = origin(b)
  const align = (n, start) => round(grid ? start + grid * Math.round((n-start)/grid) : n)
  return { x: align(x,u), y: align(y,v) }
}
function extent(w,h,angle) {
  const c = Math.abs(Math.cos(rad(angle))), s = Math.abs(Math.sin(rad(angle)))
  return [w*c + h*s, w*s + h*c]
}
function envelope(pads, corners = []) {
  let left = Infinity, right = -Infinity, top = -Infinity, bottom = Infinity
  function include(x,y) {
    left = Math.min(x,left)
    right = Math.max(x,right)
    top = Math.max(y,top)
    bottom = Math.min(y,bottom)
  }
  for (const q of pads) {
    const [w,h] = extent(q.w,q.h,q.angle || 0)
    include(q.x-w/2,q.y-h/2)
    include(q.x+w/2,q.y+h/2)
  }
  corners.forEach(([x,y]) => include(x,y))
  return { x:(left+right)/2, y:(top+bottom)/2, w:right-left, h:top-bottom }
}
export function footprint(id, { profile, pads, corners = [] }) {
  const lands = pads.map(([num,x,y,w,h,angle,hole,rect]) => ({num,x,y,w,h,angle,hole,rect}))
  const box = envelope(lands,corners)
  if (!lands.length || !(box.w > 0 && box.h > 0)) throw Error('封装缺少可用的焊盘')
  const seen = new Set()
  for (const q of lands) {
    q.x = round(q.x-box.x)
    q.y = round(q.y-box.y)
    q.extra = seen.has(q.num)
    seen.add(q.num)
  }
  const model = profile.id.split(':').at(-1)
  return { id, profile, model, fp:profile.fp, prefix:'U', label:model, value:model,
    w:round(box.w), h:round(box.h), lands }
}

export const presets = new Map()
function preset(key, prefix, label, model, fp, value, w, h, points, size = 1.7, drill = 0.9) {
  const id = 'std/' + key
  const lands = points.map(([x,y],i) => ({ num:String(i+1), x,y,w:size,h:size,angle:0,hole:drill,rect:!drill || !i }))
  presets.set(id, { id,prefix,label,model,fp,value,w,h,lands })
}
const pair = (pitch) => [[-pitch/2,0],[pitch/2,0]]
const row = (n) => Array.from({length:n}, (_,i) => [round((i-(n-1)/2)*2.54),0])
const dip = (n) => [...row(n/2).map(([x]) => [x,-3.81]), ...row(n/2).reverse().map(([x]) => [x,3.81])]
preset('R','R','直插电阻','RES-AXIAL','轴向 10.16 mm','1k',12,2.5,pair(10.16))
preset('R0805','R','贴片电阻','R0805','0805','10k',3.1,1.3,pair(2),1.1,0)
preset('C','C','陶瓷电容','CAP-CERAMIC','直插 5.08 mm','100nF',7,3.5,pair(5.08))
preset('C0805','C','贴片电容','C0805','0805','100nF',3.1,1.3,pair(2),1.1,0)
preset('EC','C','电解电容','CAP-POLAR','直插 2.54 mm','47uF',6.5,6.5,pair(2.54))
preset('LED','LED','发光二极管','LED','直插 5 mm','红色',5.6,5.6,pair(2.54))
preset('D','D','二极管','1N4148','DO-35','1N4148',9.5,2.1,pair(7.62))
preset('L','L','电感','INDUCTOR','直插 7.62 mm','10uH',9.5,3,pair(7.62))
preset('SW','SW','轻触开关','BUTTON','双脚 6 mm','常开',8.4,6.5,pair(6.5),1.8,1)
preset('J','J','接线端子','TERMINAL','双位 5.08 mm','2P',10.4,9,pair(5.08),2.4,1.3)
for (const n of [2,3,4,6,8,10])
  preset('J'+n,'J','单排排针','HDR_'+n,n+'P · 2.54 mm',n+'P',n*2.54,2.54,row(n),1.7,1)
preset('BZ','BZ','蜂鸣器','BUZ-PASSIVE','直插 12 mm','无源',12,12,pair(7.62))
preset('Q','Q','NPN 三极管','2N3904','TO-92','2N3904',6.9,5,row(3))
preset('555','U','定时器','NE555','DIP-8','NE555',10.16,9.5,dip(8))
preset('328','U','ATmega328P','ATmega328P','PDIP-28','ATmega328P',35.56,9.5,dip(28))
for (const [model,roles] of Object.entries(logicPins)) {
  const count = roles.split(' ').length
  preset(model,'U',model,model,'DIP-'+count,model,count*1.27,9.5,dip(count))
}

export function nextRef(board, items, prefix) {
  const used = new Set([...board.parts,...items].map((p) => p.ref.toUpperCase()))
  let i = 1
  while (used.has(prefix+i)) i++
  return prefix+i
}
export function landAt(item, q) {
  const t = rad(item.angle), c = Math.cos(t), s = Math.sin(t), dx = item.bottom ? -q.x : q.x
  return { ...q, x:round(item.x + c*dx - s*q.y), y:round(item.y + s*dx + c*q.y),
    angle:item.angle + (item.bottom ? -q.angle : q.angle), layer:q.hole ? 12 : item.bottom ? 2 : 1 }
}
export function boxAt(item) {
  const [w,h] = extent(item.spec.w,item.spec.h,item.angle)
  return { x:item.x, y:item.y, w:round(w), h:round(h) }
}
export function contains(box,x,y) {
  return Math.abs(x-box.x) <= box.w/2 && Math.abs(y-box.y) <= box.h/2
}
export function inside(board,x,y) {
  const dx = Math.abs(x-board.cx) - board.w/2, dy = Math.abs(y-board.cy) - board.h/2
  if (dx > 1e-6 || dy > 1e-6) return false
  const r = board.radius
  if (r) return Math.hypot(Math.max(0,dx+r),Math.max(0,dy+r)) <= r+1e-6
  let hit = false
  for (let i=0, j=board.edge.length-1; i<board.edge.length; j=i++) {
    const [a,b] = board.edge[i], [u,v] = board.edge[j]
    if (Math.abs((u-a)*(y-b)-(v-b)*(x-a)) < 1e-7 &&
        (x-a)*(x-u) <= 1e-7 && (y-b)*(y-v) <= 1e-7) return true
    if ((b > y) !== (v > y) && x < a+(u-a)*(y-b)/(v-b)) hit = !hit
  }
  return hit
}
export function fixedBoxes(board) {
  return board.parts.filter((p) => p.pins.length).map((p) => ({
    ...envelope(p.pins), ref:p.ref, bottom:p.bottom, through:p.pins.some((q) => q.hole),
  }))
}
function overlaps(a,b) {
  return 2*Math.abs(a.x-b.x) < a.w+b.w-1e-6 && 2*Math.abs(a.y-b.y) < a.h+b.h-1e-6
}
// Reject a notch entering the envelope even when all four corners lie on the board.
function crosses(box, a, b) {
  let low = 0, high = 1
  for (const [k,center,half] of [[0,box.x,box.w/2],[1,box.y,box.h/2]]) {
    const delta = b[k]-a[k]
    if (!delta) {
      if (Math.abs(a[k]-center) >= half-1e-6) return false
    } else {
      const start = (center-half+1e-6-a[k])/delta, end = (center+half-1e-6-a[k])/delta
      low = Math.max(low,Math.min(start,end))
      high = Math.min(high,Math.max(start,end))
    }
  }
  return low < high
}
export function conflict(board, items, item, fixed = fixedBoxes(board), skip = -1) {
  const box = boxAt(item)
  if (!Number.isFinite(box.x+box.y)) return '坐标无效'
  for (const i of [-1,1]) for (const j of [-1,1])
    if (!inside(board,box.x+i*box.w/2,box.y+j*box.h/2)) return '元件超出板框'
  if (!board.radius && board.edge.some((pt,i,all) => crosses(box,pt,all[(i+1)%all.length]))) return '元件跨过板边'
  const through = item.spec.lands.some((q) => q.hole)
  for (const p of fixed)
    if ((p.bottom === item.bottom || through || p.through) && overlaps(box,p)) return '与原板 ' + p.ref + ' 重叠'
  for (const q of board.pads)
    if (!q.ref && q.hole && overlaps(box,{x:q.x,y:q.y,w:q.hole,h:q.hole})) return '与原板孔位重叠'
  for (const [i,p] of items.entries()) {
    if (i === skip) continue
    if (p.ref.toUpperCase() === item.ref.toUpperCase()) return '位号已存在'
    if ((p.bottom === item.bottom || through || p.spec.lands.some((q) => q.hole)) && overlaps(box,boxAt(p)))
      return '与 ' + p.ref + ' 重叠'
  }
  if (board.parts.some((p) => p.ref.toUpperCase() === item.ref.toUpperCase())) return '原板已有该位号'
  return ''
}
export function placedBoard(base, items) {
  if (!items.length) return base
  const board = structuredClone(base)
  for (const item of items) {
    const {spec,ref,value,x,y,bottom,angle,nets} = item
    const pins = []
    for (const [i,q] of spec.lands.entries()) {
      const pad = { ...landAt(item,q), ref:q.extra ? undefined : ref,
        key:q.extra ? '@'+ref+'#'+i : ref+'.'+q.num, net:nets[q.num] || '', plated:true, via:false }
      board.pads.push(pad)
      if (!q.extra) pins.push(pad)
    }
    pins.sort((a,b) => a.num.localeCompare(b.num,'en',{numeric:true}))
    board.parts.push({ ref, model:spec.model, fp:spec.fp, profile:spec.profile, pins, value, x,y, ox:x,oy:y,
      angle,bottom, placed:true })
    board.silk.push({ x,y:y-boxAt(item).h/2-0.9, layer:bottom?4:3, text:ref, size:1.1, angle:0,w:0.13 })
  }
  board.nets = [...new Set(board.pads.map((q) => q.net).filter(Boolean))].sort()
  copper(board)
  board.notes = [...new Set(board.notes)]
  return board
}
export function encodeLayout(board, items) {
  return JSON.stringify({ format:'BoardLab/1', uuid:board.uuid, edge:board.edge, radius:board.radius || 0,
    parts:items.map(({spec,ref,value,x,y,angle,bottom,nets}) => ({id:spec.id,ref,value,x,y,angle,bottom,nets})) })
}
export const validRef = (s) => typeof s === 'string' && /^[A-Za-z][\w-]{0,22}\d$/.test(s)
export async function decodeLayout(board, text, resolve) {
  const data = JSON.parse(text)
  if (data?.format !== 'BoardLab/1' || data.uuid !== board.uuid || !Array.isArray(data.parts) ||
      JSON.stringify(data.edge) !== JSON.stringify(board.edge) || data.radius !== (board.radius || 0))
    throw Error('布局版本或原板不匹配，请打开保存布局时的 PCB')
  const items = [], fixed = fixedBoxes(board)
  for (const entry of data.parts) {
    const {id,ref,value,x,y,angle,bottom,nets} = entry
    if (!validRef(ref) || typeof value !== 'string' || value.length > 80 || !Number.isFinite(x) ||
        !Number.isFinite(y) || ![0,90,180,270].includes(angle) || typeof bottom !== 'boolean' ||
        !nets || typeof nets !== 'object' || Array.isArray(nets) || typeof id !== 'string' || id.length > 512)
      throw Error('布局中的元件格式无效')
    const spec = await resolve(id)
    if (!spec) throw Error('未找到封装 ' + id)
    const item = {spec,ref,value,x,y,angle,bottom,nets:Object.create(null)}
    for (const [num,net] of Object.entries(nets)) {
      if (!spec.lands.some((q) => q.num === num) || typeof net !== 'string' || net.length > 64)
        throw Error('引脚或网络无效')
      item.nets[num] = net
    }
    const issue = conflict(board,items,item,fixed)
    if (issue) throw Error(ref+' · '+issue)
    items.push(item)
  }
  return items
}
