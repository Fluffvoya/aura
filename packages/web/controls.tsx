import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {dayKey, clock, pad, haptic} from './util.ts'
import './controls.css'

type Field = HTMLInputElement | HTMLSelectElement
type Prompt = {message:string; resolve:(value:boolean)=>void}
type Request = Prompt | Field

export function ask(message:string) {
  return new Promise<boolean>(resolve=>{
    window.dispatchEvent(new CustomEvent<Prompt>('aura-confirm',{detail:{message,resolve}}))
  })
}

function field(target:EventTarget|null):target is Field {
  return target instanceof HTMLElement && !target.matches(':disabled') &&
    target.matches('select,input:is([type=date],[type=time],[type=datetime-local],[type=color])')
}

// Keep the real form control for validation, FormData and React change handlers.
function apply(control:Field, value:string) {
  if (!control.isConnected || control.matches(':disabled')) return
  if (control instanceof HTMLSelectElement) control.value=value
  else Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')!.set!.call(control,value)
  control.dispatchEvent(new Event('input',{bubbles:true}))
  control.dispatchEvent(new Event('change',{bubbles:true}))
}

export function Controls() {
  const [request,show]=useState<Request>()
  const [notice,notify]=useState('')
  useEffect(()=>{
    let timer=0
    function flash(text:string) {
      notify(text)
      clearTimeout(timer)
      timer=window.setTimeout(()=>notify(''),3000)
    }
    function hostMessage(event:Event) {
      const data=(event as CustomEvent<string>).detail
      if (data.startsWith('notice/')) flash(data.slice(7))
    }
    let reporting=false
    function invalid(event:Event) {
      const el=event.target
      if (!(el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement)) return
      event.preventDefault()
      if (reporting) return
      reporting=true
      queueMicrotask(()=>{reporting=false})
      el.focus()
      flash(el.validationMessage)
    }
    function down(event:MouseEvent) {
      if (field(event.target)) event.preventDefault()
    }
    function open(event:MouseEvent|KeyboardEvent) {
      if (!field(event.target)) return
      if (event instanceof KeyboardEvent && !['Enter',' ','F4','ArrowDown'].includes(event.key)) return
      event.preventDefault()
      show(event.target)
    }
    function confirm(event:Event) {show((event as CustomEvent<Prompt>).detail)}
    document.addEventListener('mousedown',down,true)
    document.addEventListener('click',open,true)
    document.addEventListener('keydown',open,true)
    window.addEventListener('aura-confirm',confirm)
    window.addEventListener('aura-reminder',hostMessage)
    document.addEventListener('invalid',invalid,true)
    return ()=>{
      clearTimeout(timer)
      window.removeEventListener('aura-reminder',hostMessage)
      document.removeEventListener('invalid',invalid,true)
      document.removeEventListener('mousedown',down,true)
      document.removeEventListener('click',open,true)
      document.removeEventListener('keydown',open,true)
      window.removeEventListener('aura-confirm',confirm)
    }
  },[])
  return request?<Sheet request={request} close={()=>show(undefined)}/>:
    notice?<div className="app-notice" role="alert">{notice}</div>:null
}

function Sheet({request,close}:{request:Request;close:()=>void}) {
  const ref=useRef<HTMLDialogElement>(null)
  const drag=useRef<{id:number;y:number;at:number}|undefined>(undefined)
  const closing=useRef(false)
  const control=request instanceof HTMLElement?request:null
  const title=control?.getAttribute('aria-label') || control?.labels?.[0]?.firstChild?.textContent?.trim()
  function finish(value?:string) {
    if (closing.current) return
    closing.current=true
    ref.current?.close()
    close()
    if ('resolve' in request) request.resolve(value!==undefined)
    else if (value!==undefined) {
      if (request.value!==value) haptic('select')
      apply(request,value)
    }
  }
  function beginDrag(e:React.PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button!==0 || !matchMedia('(max-width:600px)').matches ||
        (e.target as Element).closest('button') || closing.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={id:e.pointerId,y:e.clientY,at:e.timeStamp}
    ref.current?.setAttribute('data-pulled','')
    ref.current?.setAttribute('data-dragging','')
  }
  function moveDrag(e:React.PointerEvent<HTMLDivElement>) {
    const start=drag.current
    if (!start || start.id!==e.pointerId) return
    ref.current?.style.setProperty('--pull',Math.max(0,e.clientY-start.y)+'px')
  }
  function endDrag(e:React.PointerEvent<HTMLDivElement>) {
    const start=drag.current, sheet=ref.current
    if (!start || start.id!==e.pointerId || !sheet) return
    drag.current=undefined
    sheet.removeAttribute('data-dragging')
    const distance=e.clientY-start.y
    const fast=distance>42 && distance>0.65*(e.timeStamp-start.at)
    if (e.type!=='pointerup' || (!fast && distance<Math.min(128,sheet.offsetHeight*.32))) {
      sheet.style.removeProperty('--pull')
      return
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return finish()
    const slide=sheet.animate([{transform:'translateY('+distance+'px)'},{transform:'translateY(100%)'}],
      {duration:160,easing:'ease-out',fill:'forwards'})
    sheet.inert=true
    slide.onfinish=()=>finish()
  }
  useLayoutEffect(()=>{
    const sheet=ref.current!
    const title=sheet.querySelector<HTMLElement>('.sheet-title')!
    // Suppress the browser fling so it cannot swallow the next tap after dismissal.
    const preventFling=(e:TouchEvent)=>{if (drag.current && e.cancelable) e.preventDefault()}
    title.addEventListener('touchmove',preventFling,{passive:false})
    sheet.showModal()
    sheet.querySelector('[aria-pressed=true]')?.scrollIntoView({block:'nearest'})
    return ()=>{
      title.removeEventListener('touchmove',preventFling)
      sheet.close()
      if ('resolve' in request) request.resolve(false)
    }
  },[request])
  return <dialog ref={ref} className="sheet" aria-labelledby="sheet-title"
    onCancel={e=>{e.preventDefault();finish()}} onClick={e=>{if (e.target===ref.current) finish()}}>
    <div className="sheet-body">
      <div className="sheet-title" onPointerDown={beginDrag} onPointerMove={moveDrag}
        onPointerUp={endDrag} onPointerCancel={endDrag} onLostPointerCapture={endDrag}>
        <h2 id="sheet-title">{control?title||'选择':'确认操作'}</h2>
        <button aria-label="关闭弹窗" onClick={()=>finish()}>×</button></div>
      {'message' in request?<><p>{request.message}</p>
        <div className="sheet-actions"><button onClick={()=>finish()}>取消</button>
          <button className="primary" onClick={()=>finish('yes')}>确认</button></div></>:
        request instanceof HTMLSelectElement?<Options field={request} choose={finish}/>:
        request.type==='color'?<Colors field={request} choose={finish}/>:<DateTime field={request} choose={finish}/>}
    </div>
  </dialog>
}

function Options({field,choose}:{field:HTMLSelectElement;choose:(value:string)=>void}) {
  const [query,search]=useState('')
  const options=Array.from(field.options).filter(o=>!o.hidden && o.label.toLowerCase().includes(query.trim().toLowerCase()))
  return <>
    {field.length>10 && <input type="search" placeholder="搜索选项" aria-label="搜索选项" value={query} onChange={e=>search(e.target.value)}/>}
    <div className="sheet-options">
      {options.map(o=><button key={o.index} aria-pressed={o.selected} disabled={o.disabled}
        onClick={()=>choose(o.value)}>{o.label}</button>)}
      {!options.length && <p>没有匹配的选项</p>}
    </div>
  </>
}

type PickerProps = {field:HTMLInputElement; choose:(value:string)=>void}

function Colors({field,choose}:PickerProps) {
  const [color,set]=useState(field.value)
  const palette=['#a44526','#d2794b','#c5953e','#87614a','#9f5063','#af679a','#75588c','#6768ac','#456fa2','#367b8b','#397675','#5a794d']
  return <>
    <div className="swatches">{palette.map(c=><button key={c} aria-label={c} style={{background:c}}
      aria-pressed={c===color.toLowerCase()} onClick={()=>set(c)}/>)}</div>
    <label>自定义色值<input value={color} onChange={e=>set(e.target.value)} maxLength={7}/></label>
    <button className="primary" disabled={!/^#[a-f0-9]{6}$/i.test(color)} onClick={()=>choose(color)}>确定</button>
  </>
}

function DateTime({field,choose}:PickerProps) {
  const hasDate=field.type!=='time', hasTime=field.type!=='date'
  const now=new Date()
  const [date,pick]=useState(hasDate && field.value?field.value.slice(0,10):dayKey(now))
  const [month,browse]=useState(()=>new Date(date.slice(0,7)+'-01T12:00'))
  const [hour,minute]=(field.value && hasTime?field.value.slice(-5):clock(+now)).split(':')
  const [h,setH]=useState(hour), [m,setM]=useState(minute)
  const year=month.getFullYear(), index=month.getMonth()
  const count=new Date(year,index+1,0).getDate()
  const time=pad(+h)+':'+pad(+m)
  return <>
    {hasDate && <div className="calendar-picker">
      <div className="month-control">
        <button aria-label="上个月" onClick={()=>browse(new Date(year,index-1,1))}>‹</button>
        <button onClick={()=>browse(new Date(year-1,index,1))} aria-label="上一年">−</button>
        <b>{year} 年 {index+1} 月</b>
        <button onClick={()=>browse(new Date(year+1,index,1))} aria-label="下一年">＋</button>
        <button aria-label="下个月" onClick={()=>browse(new Date(year,index+1,1))}>›</button>
      </div>
      <div className="date-grid">
        {Array.from('一二三四五六日',d=><small key={d}>{d}</small>)}
        {Array.from({length:count},(_,i)=>{
          const value=dayKey(new Date(year,index,i+1))
          return <button key={value} style={i?undefined:{gridColumn:(month.getDay()+6)%7+1}}
            aria-pressed={value===date} aria-current={value===dayKey(now)?'date':undefined}
            onClick={()=>pick(value)}>{i+1}</button>
        })}
      </div>
    </div>}
    {hasTime && <div className="time-control">
      <input aria-label="小时" inputMode="numeric" maxLength={2} value={h} onFocus={e=>e.target.select()}
        onChange={e=>setH(e.target.value.replace(/\D/g,''))} onBlur={()=>{if(h)setH(pad(+h))}}/>
      <b>:</b>
      <input aria-label="分钟" inputMode="numeric" maxLength={2} value={m} onFocus={e=>e.target.select()}
        onChange={e=>setM(e.target.value.replace(/\D/g,''))} onBlur={()=>{if(m)setM(pad(+m))}}/>
    </div>}
    <div className="sheet-actions">
      {!field.required && field.value && !field.closest('.picker') && <button onClick={()=>choose('')}>清除</button>}
      {hasDate && <button onClick={()=>{pick(dayKey(now));browse(new Date(now.getFullYear(),now.getMonth(),1))}}>今天</button>}
      <button className="primary" disabled={hasTime && (!h || !m || +h>23 || +m>59)}
        onClick={()=>choose(!hasDate?time:!hasTime?date:date+'T'+time)}>确定</button>
    </div>
  </>
}
