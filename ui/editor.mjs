// SPDX-License-Identifier: MIT
import { localRequest } from './external.mjs'
import {
  presets, footprint, origin, snap, round, landAt, boxAt, contains, conflict,
  fixedBoxes, placedBoard, nextRef, validRef, encodeLayout, decodeLayout,
} from './layout.mjs'

const $ = (id) => document.getElementById(id)
const txt = (id,s) => { $(id).textContent = s }
const names = ['layoutRef','layoutValue','layoutX','layoutY']
const builtins = [
  ['MCU_ST_STM32F1:STM32F103C8Tx','STM32F103C8T6','LQFP-48'],
  ['RF_Module:ESP32-WROOM-32','ESP32-WROOM-32','Wi-Fi 模块'],
  ['MCU_Module:Arduino_Nano_v3.x','Arduino Nano','v3 · 30 脚'],
  ['MCU_Module:Arduino_UNO_R3','Arduino UNO','R3 · 32 脚'],
]
const cache = new Map(presets)
async function resolve(id) {
  if (!cache.has(id)) {
    if (typeof id !== 'string' || id.startsWith('std/')) throw Error('未知器件')
    const item = footprint(id,await localRequest('catalog','pattern',id))
    cache.set(id,item)
  }
  return cache.get(id)
}
function icon(canvas, prefix) {
  canvas.width = canvas.height = 76
  const c = canvas.getContext('2d')
  c.scale(2,2)
  c.strokeStyle = '#397575'
  c.lineWidth = 1.6
  c.lineJoin = 'round'
  c.lineCap = 'round'
  const paths = {
    R:'M4 19H10L13 13L17 25L21 13L25 25L28 19H34',
    C:'M5 19H16M16 10V28M22 10V28M22 19H33',
    L:'M4 20H8C8 11 15 11 15 20C15 11 22 11 22 20C22 11 29 11 29 20H34',
    D:'M5 19H12L24 19H33M12 12L24 19L12 26ZM24 12V26',
    LED:'M5 20H33M12 13L23 20L12 27ZM23 13V27M20 11L25 6M22 6H25V9M26 14L31 9M28 9H31V12',
    SW:'M5 22H11L25 13M26 22H33',
    J:'M5 13H33V25H5ZM10 17V21M16 17V21M22 17V21M28 17V21',
    Q:'M6 19H16M16 11V27M16 17L25 11V6M16 21L25 27V32M20 27H25V22',
    BZ:'M8 15H14L22 9V29L14 23H8ZM26 14Q31 19 26 24M30 10Q38 19 30 28',
  }
  c.stroke(new Path2D(paths[prefix] || 'M10 10H28V28H10ZM14 14H17M14 6V10M19 6V10M24 6V10M14 28V32M19 28V32M24 28V32M6 14H10M6 19H10M6 24H10M28 14H32M28 19H32M28 24H32'))
}

export function layoutEditor({apply,download}) {
  const dlg = $('layout'), canvas = $('layoutCanvas'), ctx = canvas.getContext('2d')
  let board, fixed, items, selected, pending, drag, cursor, prior, queryTimer, loading, paletteDrag
  let panX, panY, scale, zoom, width, height, ox, oy
  let undo, redo, page, library, seq = 0, request = 0, hasLibrary = false
  const bottom = () => $('layoutSide').value === 'bottom'
  const grid = () => +$('layoutGrid').value
  const part = () => items[selected]
  const hint = (s,bad=false) => {
    txt('layoutHint',s)
    $('layoutHint').classList.toggle('bad',bad)
  }
  function prompt() {
    if (pending) hint(pending.ref+' · '+pending.spec.label+'　点击板面放置')
    else if (part()) hint(part().ref+' 已选中 · 拖动移动，方向键微调')
    else hint('从左侧拖入元件，或选中后点击板面放置')
  }
  function resetView() {
    zoom = 1
    panX = panY = 0
    draw()
  }
  function draw() {
    if (!dlg.open || !canvas.clientHeight) return
    const pixel = Math.min(2,devicePixelRatio)
    width = canvas.clientWidth
    height = canvas.clientHeight
    const w = Math.round(width*pixel), h = Math.round(height*pixel)
    if (canvas.width !== w || canvas.height !== h) { canvas.width=w; canvas.height=h }
    scale = zoom*Math.max(0.01, Math.min((width-96)/board.w,(height-146)/board.h))
    ox = width/2+panX-board.cx*scale
    oy = height/2+panY+board.cy*scale
    const unit = 1/scale, [left,base] = origin(board)
    ctx.setTransform(1,0,0,1,0,0)
    ctx.clearRect(0,0,w,h)
    ctx.setTransform(pixel*scale,0,0,-pixel*scale,pixel*ox,pixel*oy)
    function rect(box,fill,stroke,r=0) {
      const {x,y,w,h} = box
      ctx.beginPath()
      ctx.roundRect(x-w/2,y-h/2,w,h,r)
      if (fill) { ctx.fillStyle=fill; ctx.fill() }
      if (stroke) { ctx.strokeStyle=stroke; ctx.stroke() }
    }
    function text(s,x,y,size,color,max=500) {
      ctx.save()
      ctx.translate(x,y)
      ctx.scale(unit,-unit)
      ctx.fillStyle=color
      ctx.textAlign='center'
      ctx.textBaseline='middle'
      ctx.font='600 '+size+'px Consolas, "Microsoft YaHei UI", sans-serif'
      ctx.fillText(s,0,0,max)
      ctx.restore()
    }
    function line(x,y,u,v,color,thickness=unit) {
      ctx.strokeStyle=color
      ctx.lineWidth=thickness
      ctx.beginPath()
      ctx.moveTo(x,y)
      ctx.lineTo(u,v)
      ctx.stroke()
    }
    function pad(q) {
      ctx.save()
      ctx.translate(q.x,q.y)
      ctx.rotate(q.angle*Math.PI/180 || 0)
      ctx.lineWidth=0.7*unit
      rect({x:0,y:0,w:q.w,h:q.h},q.plated===false ? 'white' : '#ffda88','#aa7530',q.rect?0:Math.min(q.w,q.h)/2)
      if (q.hole) {
        ctx.fillStyle='#f7fbfd'
        ctx.beginPath()
        ctx.arc(0,0,q.hole/2,0,2*Math.PI)
        ctx.fill()
      }
      ctx.restore()
    }
    ctx.lineWidth=1.6*unit
    ctx.beginPath()
    if (board.radius) ctx.roundRect(left,base,board.w,board.h,board.radius)
    else board.edge.forEach(([x,y],i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y))
    ctx.closePath()
    ctx.fillStyle='#d8f0e7'
    ctx.strokeStyle='#4c9789'
    ctx.fill()
    ctx.stroke()
    ctx.save()
    ctx.clip()
    if (grid()) {
      let step = grid()
      while (step*scale < 8) step*=2
      const x0 = Math.max(0,Math.ceil((-ox*unit-left)/step))
      const y0 = Math.max(0,Math.ceil(((oy-height)*unit-base)/step))
      ctx.fillStyle='#8ebeb3'
      for (let i=x0; i*step<=Math.min(board.w,(width-ox)*unit-left); i++)
        for (let j=y0; j*step<=Math.min(board.h,oy*unit-base); j++)
          ctx.fillRect(left+i*step-unit*0.7,base+j*step-unit*0.7,1.4*unit,1.4*unit)
    }
    for (const l of board.lines) line(l.x,l.y,l.u,l.v,l.layer===1?'#87baaa':'#a1c4d8',Math.max(l.w,unit))
    for (const box of fixed) {
      ctx.lineWidth=unit
      rect(box,'#dbe4e9','#8da6b4')
      text(box.ref,box.x,box.y,11,'#617986')
    }
    for (const p of board.pads) pad(p)
    ctx.restore()
    const top = base+board.h
    line(left,top+14*unit,left+board.w,top+14*unit,'#b1c3ca')
    line(left-14*unit,base,left-14*unit,top,'#b1c3ca')
    text(board.w.toFixed(2)+' mm',board.cx,top+27*unit,12,'#556d7c')
    ctx.save()
    ctx.translate(left-28*unit,board.cy)
    ctx.rotate(Math.PI/2)
    text(board.h.toFixed(2)+' mm',0,0,12,'#556d7c')
    ctx.restore()
    text('0,0',left,base-13*unit,11,'#577382')
    function drawPart(p,active,issue) {
      const box = boxAt(p)
      const color = issue ? '#bf4d33' : p.bottom ? '#2267ac' : '#00776d'
      ctx.save()
      if (p.bottom !== bottom() && !active) ctx.globalAlpha=0.48
      ctx.lineWidth=(active?2:1.2)*unit
      if (p.bottom) ctx.setLineDash([4*unit,3*unit])
      rect(box,issue?'#ffe3db':p.bottom?'#d6eaff':'#f8fffd',color,0.12)
      ctx.setLineDash([])
      const lands=p.spec.lands.map((q) => landAt(p,q))
      for (const q of lands) pad(q)
      if (active) {
        const num = document.activeElement?.dataset.pin
        ctx.lineWidth=(num?2.5:1.5)*unit
        ctx.strokeStyle=num?'#b74513':color
        for (const pin of lands) if (num ? pin.num===num : pin===lands[0]) {
          ctx.beginPath()
          ctx.arc(pin.x,pin.y,Math.max(3*unit,Math.min(pin.w,pin.h)/2),0,2*Math.PI)
          ctx.stroke()
        }
      }
      const label = p.ref+(box.w*scale>130 && p.value ? ' · '+p.value : '')
      const maxWidth=Math.max(42,box.w*scale-6)
      const halfWidth=Math.min(label.length*7,maxWidth)*unit/2
      const free = (y) => !lands.some((q) => {
        const radius=Math.hypot(q.w,q.h)/2
        return Math.abs(q.x-p.x)<halfWidth+radius && Math.abs(q.y-y)<7*unit+radius
      })
      const y=box.h*scale>=23 && box.w*scale>=33 ?
        [p.y,p.y+box.h/4,p.y-box.h/4].find(free) : undefined
      text(label,p.x,y ?? p.y+box.h/2+9*unit,12,color,maxWidth)
      ctx.restore()
    }
    const preview = pending || drag?.moving
    const skip = drag?.moving ? selected : -1
    for (const side of [!bottom(),bottom()]) items.forEach((p,i) => {
      if (i!==skip && p.bottom===side) drawPart(p,i===selected,false)
    })
    if (preview) {
      const issue = conflict(board,items,preview,fixed,skip)
      drawPart(preview,true,issue)
      if (issue) hint(issue,true)
      else prompt()
    }
    if (cursor) txt('layoutCoord','X '+(cursor.x-left).toFixed(2)+'   Y '+(cursor.y-base).toFixed(2)+' mm')
    else txt('layoutCoord',Math.round(zoom*100)+'%')
    canvas.style.cursor=pending?'crosshair':drag?'grabbing':'default'
  }
  function position(e) {
    const box = canvas.getBoundingClientRect()
    return { x:(e.clientX-box.left-ox)/scale, y:(oy-e.clientY+box.top)/scale }
  }
  function magnify(f,x=board.cx,y=board.cy) {
    const prev = zoom
    zoom = Math.max(0.45,Math.min(40,zoom*f))
    panX += (x-board.cx)*scale*(1-zoom/prev)
    panY -= (y-board.cy)*scale*(1-zoom/prev)
    draw()
  }
  function cancelTool() {
    request++
    pending=drag=loading=null
    $('layoutChoices').querySelector('.active')?.classList.remove('active')
  }
  function refresh() {
    $('layoutList').replaceChildren(...(items.length ?
      [new Option('选择已放置的元件','-1'),...items.map((p,i) => new Option(p.ref+' · '+p.spec.label,i))] :
      [new Option('尚未放置元件','-1')]))
    $('layoutList').value=selected
    $('layoutList').disabled=!items.length
    $('undoLayout').disabled=!undo.length
    $('redoLayout').disabled=!redo.length
    txt('layoutCount',items.length+' 个新增')
    const p = part()
    $('layoutProps').hidden=!p
    $('layoutEmpty').hidden=!!p
    if (p) {
      const [x,y]=origin(board)
      const spec=p.spec
      txt('layoutFP',spec.fp+' · '+(p.bottom?'底层':'顶层')+' '+p.angle+'° · '+spec.w.toFixed(2)+' × '+spec.h.toFixed(2)+' mm')
      ;[p.ref,p.value,round(p.x-x),round(p.y-y)].forEach((v,i) => { $(names[i]).value=v })
      const nets = new Set([...board.nets,...items.flatMap((p) => Object.values(p.nets))])
      $('layoutNets').replaceChildren(...[...nets].filter(Boolean).map((n) => new Option(n,n)))
      $('layoutPins').replaceChildren()
      for (const q of spec.lands) if (!q.extra) {
        const row = document.createElement('label'), num = document.createElement('span')
        num.textContent=q.num+' '+(spec.profile?.pins[q.num] || '')
        const input=document.createElement('input')
        input.dataset.pin=q.num
        input.onfocus=input.onblur=draw
        input.setAttribute('list','layoutNets')
        input.placeholder='未连接'
        input.value=p.nets[q.num] || ''
        input.maxLength=64
        input.onchange=() => {
          const net=input.value.trim()
          if (net===(part().nets[q.num] || '')) return
          const next=items.slice()
          next[selected]={...part(),nets:{...part().nets,[q.num]:net}}
          commit(next,selected,false)
          if (net) $('layoutNets').append(new Option(net,net))
        }
        row.append(num,input)
        $('layoutPins').append(row)
      }
    }
    prompt()
    draw()
  }
  function commit(next,index,redraw=true) {
    undo.push({ items, selected })
    if (undo.length>100) undo.shift()
    redo=[]
    items=next
    selected=index
    cancelTool()
    if (redraw) refresh()
    else {
      $('undoLayout').disabled=false
      $('redoLayout').disabled=true
    }
  }
  function history(from,to) {
    cancelTool()
    if (from.length) {
      to.push({items,selected})
      ;({items,selected}=from.pop())
      if (part()) $('layoutSide').value=part().bottom?'bottom':'top'
    }
    refresh()
  }
  function edit(changes) {
    if (!part()) return
    const next={...part(),...changes}
    const issue=conflict(board,items,next,fixed,selected)
    if (issue) { refresh(); hint(issue,true); return }
    const list=items.slice()
    list[selected]=next
    if (changes.bottom != null) $('layoutSide').value=next.bottom?'bottom':'top'
    commit(list,selected)
  }

  function choose(spec, source) {
    cancelTool()
    selected=-1
    const pt=cursor || { x:board.cx,y:board.cy }
    pending={ spec, ref:nextRef(board,items,spec.prefix), value:source?.value ?? spec.value, bottom:bottom(),
      angle:source?.angle || 0, nets:Object.create(null), ...snap(board,pt.x,pt.y,grid()) }
    canvas.focus()
    refresh()
  }
  function rotate() {
    if (pending) { pending.angle=(pending.angle+90)%360; draw() }
    else if (part() && !drag) edit({angle:(part().angle+90)%360})
  }
  function remove() {
    if (part()) commit(items.filter((_,i) => i!==selected),-1)
  }
  function setSide() {
    if (pending) pending.bottom=bottom()
    else selected=-1
    refresh()
  }
  function select(i) {
    cancelTool()
    selected=i
    if (part()) $('layoutSide').value=part().bottom?'bottom':'top'
    refresh()
  }
  function entry(id,label,detail,prefix) {
    const el=document.createElement('button')
    el.dataset.pattern=id
    el.title=label+' · '+detail
    const art=document.createElement('canvas'), b=document.createElement('b'), sub=document.createElement('small')
    icon(art,prefix)
    b.textContent=label
    sub.textContent=detail
    el.append(art,b,sub)
    async function start(point) {
      cancelTool()
      const n=++request
      loading={point}
      hint('正在读取封装…')
      try {
        const spec=await resolve(id)
        if (n!==request || !dlg.open) return
        const drop=loading.point
        choose(spec)
        el.classList.add('active')
        if (drop) place(drop)
      } catch(e) { if(n===request) { loading=null; hint(e.message,true) } }
    }
    el.onclick=() => start()
    el.draggable=true
    el.ondragstart=(e) => {
      paletteDrag=start
      e.dataTransfer.setData('text/plain',label)
      e.dataTransfer.effectAllowed='copy'
    }
    el.ondragend=() => { paletteDrag=null }
    $('layoutChoices').append(el)
  }
  async function search(start=0) {
    const n=++seq, query=$('layoutQuery').value.trim()
    page=start
    $('layoutBasic').classList.toggle('active',!library)
    $('layoutMore').classList.toggle('active',library)
    $('layoutChoices').replaceChildren()
    $('layoutPages').hidden=true
    const match=(s) => s.toUpperCase().includes(query.toUpperCase())
    if (!library) {
      const basic=[...presets.values()].filter((p) => match([p.label,p.fp,p.model,p.value].join(' ')))
      basic.forEach((p,i) => {
        if (i===6 && hasLibrary && !query) builtins.forEach(([id,label,fp]) => entry(id,label,fp))
        entry(p.id,p.label,p.fp+' · '+p.value,p.prefix)
      })
      txt('layoutTotal', $('layoutChoices').childElementCount+' 项')
      if (!query || basic.length) return
    }
    try {
      const result=await localRequest('catalog','search',query,null,{kind:'place',offset:start})
      if (n!==seq || !dlg.open) return
      const {rows,total,stats}=result
      hasLibrary=!!(stats.lands && stats.indexed)
      txt('layoutTotal',total.toLocaleString('en-US')+' 项')
      if (!total) txt('layoutChoices',stats.lands?'未找到可放置的封装，请缩短搜索词。':'运行 install-catalog.cmd 安装器件库。已有旧库可加 --lands 更新封装，完成后重启。')
      rows.forEach((r) => entry(r.id,r.name,(r.id.startsWith('fp/')?'仅封装':'器件')+' · '+r.count+' 脚 · '+r.group))
      $('layoutPages').hidden=total<=48
      $('layoutPrev').disabled=!start
      $('layoutNext').disabled=start+48>=total
      $('layoutChoices').scrollTop=0
    } catch(e) { if (n===seq) txt('layoutChoices',e.message) }
  }
  function pick(x,y) {
    return items.findLastIndex((p) => p.bottom===bottom() && contains(boxAt(p),x,y))
  }
  function place({x,y}) {
    Object.assign(pending,snap(board,x,y,grid()))
    if (conflict(board,items,pending,fixed)) { draw(); return }
    commit([...items,pending],items.length)
  }
  canvas.ondragover=(e) => {
    if (!paletteDrag) return
    e.preventDefault()
    e.dataTransfer.dropEffect='copy'
  }
  canvas.ondrop=(e) => {
    if (!paletteDrag) return
    e.preventDefault()
    paletteDrag(position(e))
    paletteDrag=null
  }
  canvas.oncontextmenu=(e) => e.preventDefault()
  canvas.onwheel=(e) => {
    e.preventDefault()
    if (drag) return
    const pos=position(e)
    magnify(e.deltaY<0?1.2:1/1.2,pos.x,pos.y)
  }
  canvas.onpointerdown=(e) => {
    if (drag) return
    canvas.setPointerCapture(e.pointerId)
    canvas.focus()
    const {x,y}=position(e)
    if (e.button!==0 || e.shiftKey) {
      drag={pan:true,x:e.clientX-panX,y:e.clientY-panY}
      return
    }
    if (loading) { loading.point={x,y}; return }
    if (pending) return place({x,y})
    select(pick(x,y))
    if (part()) drag={dx:x-part().x,dy:y-part().y,x:e.clientX,y:e.clientY}
  }
  function follow(e) {
    const {x,y}=position(e)
    cursor=snap(board,x,y,grid())
    if (drag?.pan) {
      panX=e.clientX-drag.x
      panY=e.clientY-drag.y
    } else if (drag && Math.hypot(e.clientX-drag.x,e.clientY-drag.y)>2) {
      drag.moving={...part(),...snap(board,x-drag.dx,y-drag.dy,grid())}
    } else if (pending) Object.assign(pending,cursor)
    draw()
    if (!drag && !pending && pick(x,y)>=0) canvas.style.cursor='grab'
  }
  canvas.onpointermove=follow
  canvas.onpointerup=(e) => {
    if (!drag) return
    follow(e)
    const p=drag.moving
    drag=null
    if (p && (p.x!==part().x || p.y!==part().y)) edit({x:p.x,y:p.y})
    else draw()
  }
  canvas.onpointercancel=canvas.onlostpointercapture=() => {
    if (drag) { drag=null; refresh() }
  }
  canvas.onpointerleave=() => { if (!drag) cursor=null }
  $('layoutGrid').onchange=() => { draw(); canvas.focus() }
  $('layoutSide').onchange=setSide
  $('layoutList').onchange=(e) => select(+e.target.value)
  $('layoutFit').onclick=resetView
  $('layoutPlus').onclick=() => magnify(1.3)
  $('layoutMinus').onclick=() => magnify(1/1.3)
  $('undoLayout').onclick=() => history(undo,redo)
  $('redoLayout').onclick=() => history(redo,undo)
  $('rotateLayout').onclick=rotate
  $('deleteLayout').onclick=remove
  $('copyLayout').onclick=() => { if (part()) choose(part().spec,part()) }
  $('flipLayout').onclick=() => { if (part()) edit({bottom:!part().bottom}) }
  $('layoutRef').onchange=(e) => {
    const ref=e.target.value.trim().toUpperCase()
    if (validRef(ref)) edit({ref})
    else { refresh(); hint('位号以字母开头、数字结尾，如 R12',true) }
  }
  $('layoutValue').onchange=(e) => edit({value:e.target.value.trim()})
  for (const [i,key] of ['x','y'].entries()) $(names[i+2]).onchange=(e) =>
    edit({[key]:round(origin(board)[i]+e.target.valueAsNumber)})
  $('layoutQuery').oninput=() => {
    clearTimeout(queryTimer)
    seq++
    queryTimer=setTimeout(() => search(),180)
  }
  $('layoutPrev').onclick=() => search(page-48)
  $('layoutNext').onclick=() => search(page+48)
  for (const key of ['layoutBasic','layoutMore']) $(key).onclick=() => {
    library=key==='layoutMore'
    $('layoutQuery').value=''
    search()
    $('layoutQuery').focus()
  }
  dlg.onkeydown=(e) => {
    if (e.key==='Escape') {
      e.preventDefault()
      if (loading || pending || drag || selected!==-1) select(-1)
      else close()
      return
    }
    if (/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return
    const key=e.key.toLowerCase()
    const arrows={arrowup:[0,1],arrowdown:[0,-1],arrowleft:[-1,0],arrowright:[1,0]}
    if (e.ctrlKey && key==='z') history(e.shiftKey?redo:undo,e.shiftKey?undo:redo)
    else if (e.ctrlKey && key==='y') history(redo,undo)
    else if (e.ctrlKey && key==='d' && part()) choose(part().spec,part())
    else if (e.ctrlKey && key==='s') $('saveLayout').click()
    else if (key==='r' && !e.ctrlKey) rotate()
    else if (key==='delete') remove()
    else if (arrows[key] && part()) {
      const [dx,dy]=arrows[key], step=grid() || 0.1
      edit({x:round(part().x+dx*step),y:round(part().y+dy*step)})
    } else return
    e.preventDefault()
  }
  function close() {
    if (prior===encodeLayout(board,items) || confirm('放弃本次未应用的布局修改？')) dlg.close()
  }
  $('cancelLayout').onclick=close
  dlg.oncancel=(e) => { e.preventDefault(); close() }
  dlg.onclose=() => { cancelTool();paletteDrag=null;seq++;clearTimeout(queryTimer) }
  $('saveLayout').onclick=() => {
    download((board.title || 'PCB')+'.boardlab.json',encodeLayout(board,items))
    hint('已导出布局文件 · 重新打开同一块板后可载入')
  }
  $('loadLayout').onclick=() => $('layoutFile').click()
  $('layoutFile').onchange=async (e) => {
    const file=e.target.files[0]
    e.target.value=''
    if (!file) return
    const n=++request
    try {
      if (file.size>8*1024*1024) throw Error('布局文件超过 8 MiB')
      const list=await decodeLayout(board,await file.text(),resolve)
      if (n!==request || !dlg.open) return
      commit(list,list.length-1)
      hint('已载入 '+list.length+' 个元件，可撤销')
    } catch(e) { hint(e.message,true) }
  }
  $('applyLayout').onclick=() => {
    if (loading) return hint('正在读取封装…')
    if (pending) return hint('请先放置当前元件，或按 Esc 取消放置',true)
    try {
      const text=encodeLayout(board,items)
      if (text!==prior) apply(board,items,placedBoard(board,items),text)
      dlg.close()
    } catch(e) { hint(e.message,true) }
  }
  new ResizeObserver(draw).observe(canvas)
  function open(base,list) {
    board=base
    fixed=fixedBoxes(board)
    items=list
    prior=encodeLayout(board,items)
    selected=-1
    undo=[]
    redo=[]
    cursor=null
    cancelTool()
    library=false
    $('layoutQuery').value=''
    $('layoutSide').value='top'
    txt('layoutName',(board.title || board.name || 'PCB')+'　'+board.w.toFixed(2)+' × '+board.h.toFixed(2)+' mm')
    dlg.showModal()
    resetView()
    refresh()
    search()
    canvas.focus()
    const current=seq
    localRequest('catalog','search','STM32F103C8T6',null,{kind:'place'}).then(({stats}) => {
      hasLibrary=!!(stats.lands && stats.indexed)
      if (seq===current && dlg.open && !pending && hasLibrary) search()
    }).catch(() => {})
  }
  return { open, restore:(base,text) => decodeLayout(base,text,resolve) }
}
