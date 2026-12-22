// SPDX-License-Identifier: MIT
// Keep placement, logical simulation and probes available when WebGL 2 cannot start.
import { fixedBoxes, contains } from './layout.mjs'

export class FlatViewer {
  constructor(el,act) {
    const canvas=document.createElement('canvas')
    el.replaceChildren(canvas)
    this.canvas=canvas
    this.flat=true
    this.bodies={}
    this.zoom=1
    this.probes=[]
    this.dirty=true
    new ResizeObserver(() => this.resize()).observe(el)
    canvas.onclick=(e) => {
      if (!this.b) return
      const x=(e.offsetX-canvas.clientWidth/2)/this.scale+this.b.cx
      const y=(canvas.clientHeight/2-e.offsetY)/this.scale+this.b.cy
      const pad=this.b.pads.find(q => Math.hypot(q.x-x,q.y-y)<=Math.max(4/this.scale,q.w/2,q.h/2))
      if (act.mode() && pad) act.measure(pad)
      else act.pick({ref:pad?.ref || this.boxes.find(box => contains(box,x,y))?.ref})
    }
  }
  load(board) {
    this.b=board
    this.boxes=fixedBoxes(board)
    this.view()
  }
  view() { this.zoom=1;this.resize() }
  mark(keys) { this.probes=keys;this.dirty=true }
  select(ref,net) { this.ref=ref;this.net=net;this.dirty=true }
  resize() { this.dirty=true }
  render() {
    if (!this.dirty || !this.b) return
    this.dirty=false
    const {canvas,b}=this, ctx=canvas.getContext('2d')
    const w=canvas.parentElement.clientWidth,h=canvas.parentElement.clientHeight
    const dpr=Math.min(devicePixelRatio,2)
    canvas.style.width=w+'px'
    canvas.style.height=h+'px'
    canvas.width=w*dpr
    canvas.height=h*dpr
    const s=this.scale=this.zoom*Math.max(0.01,Math.min((w-72)/b.w,(h-96)/b.h))
    ctx.scale(dpr,dpr)
    ctx.translate(w/2,h/2)
    ctx.scale(s,-s)
    ctx.translate(-b.cx,-b.cy)
    ctx.beginPath()
    if (b.radius || b.bbox) ctx.roundRect(b.cx-b.w/2,b.cy-b.h/2,b.w,b.h,b.radius||0)
    else b.edge.forEach(([x,y],i) => i?ctx.lineTo(x,y):ctx.moveTo(x,y))
    ctx.closePath()
    ctx.fillStyle='#d3f1e7'
    ctx.strokeStyle='#398c83'
    ctx.lineWidth=1.5/s
    ctx.fill()
    ctx.stroke()
    for (const l of b.lines) {
      ctx.beginPath()
      ctx.moveTo(l.x,l.y)
      ctx.lineTo(l.u,l.v)
      ctx.strokeStyle=l.net && l.net===this.net?'#bb4714':l.layer===1?'#65aa94':'#829fcd'
      ctx.lineWidth=Math.max(l.w,1/s)
      ctx.stroke()
    }
    for (const box of this.boxes) {
      ctx.fillStyle=box.ref===this.ref?'#fff2c6':box.bottom?'#d6eaff':'#f8fffd'
      ctx.strokeStyle=box.ref===this.ref?'#bc550e':'#38877f'
      ctx.lineWidth=1.2/s
      ctx.fillRect(box.x-box.w/2,box.y-box.h/2,box.w,box.h)
      ctx.strokeRect(box.x-box.w/2,box.y-box.h/2,box.w,box.h)
    }
    for (const q of b.pads) {
      ctx.save()
      ctx.translate(q.x,q.y)
      ctx.rotate((q.angle||0)*Math.PI/180)
      ctx.fillStyle=this.probes.includes(q.key) || (q.net && q.net===this.net)?'#ff863f':'#f2c366'
      ctx.beginPath()
      ctx.roundRect(-q.w/2,-q.h/2,q.w,q.h,q.rect?0:Math.min(q.w,q.h)/2)
      ctx.fill()
      if (q.hole) {
        ctx.fillStyle='white'
        ctx.beginPath()
        ctx.arc(0,0,q.hole/2,0,Math.PI*2)
        ctx.fill()
      }
      ctx.restore()
    }
    ctx.scale(1,-1)
    ctx.fillStyle='#005552'
    ctx.font='bold '+12/s+'px Consolas,monospace'
    ctx.textAlign='center'
    for (const box of this.boxes) ctx.fillText(box.ref,box.x,-box.y-box.h/2-4/s)
  }
}
