import {haptic} from './util.ts'
import {ask} from './controls.tsx'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { Mind, MindAction } from '../contracts/mind.ts'
import { Icon, Presence } from './presence.tsx'
import { canGreet,greetingCommand,topicCommand } from '../../core/components/conversation.ts'
import { localRecap, progressCorrection } from '../../core/components/continuity.ts'
import { forgetRequest } from '../../core/components/forget.ts'
import { ToolCard } from './chatTools.tsx'
import type { Snapshot } from '../contracts/calendar.ts'
type Act=(action:MindAction,done?:()=>void)=>void
export function Companion({data,save,notices,onComposing,act,busy,partial,stop}:{data:Snapshot;save:(turn:Mind['turns'][number])=>void;notices:React.ReactNode;onComposing:(active:boolean)=>void;partial?:string;stop:()=>void;act:Act;busy:boolean}) {
  const {mind:m,model}=data
  const [recap,showRecap]=useState<{body:string;version:number}>()
  const summary=recap?.version===m.version?recap.body:undefined
  const [notice,setNotice]=useState('')
  const [input,setInput]=useState('')
  function update(value:string) {
    showRecap(undefined)
    setNotice('')
    setInput(value)
    onComposing(!!value.trim())
  }
  const composer=useRef<HTMLTextAreaElement>(null)
  // Older Android WebViews ignore field-sizing. CSS still caps the height on short screens.
  useLayoutEffect(()=>{
    const field=composer.current
    if (!field || CSS.supports('field-sizing','content')) return
    function fit() {
      if (!field || !field.clientWidth) return
      const scroll=field.scrollTop
      field.style.height='auto'
      field.style.height=field.scrollHeight+'px'
      field.scrollTop=scroll
    }
    fit()
    window.addEventListener('resize',fit)
    return ()=>window.removeEventListener('resize',fit)
  },[input])
  const panel=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    // Some mobile keyboards only resize the visual viewport. Leave pinch
    // zoom alone so text can still be enlarged without relaying out the chat.
    const viewport=window.visualViewport
    const main=panel.current?.closest('main')
    if (!viewport || !main) return
    const resize=()=>{
      if (viewport.scale===1 && viewport.height>0)
        main.style.setProperty('--chat-height',viewport.height+'px')
      else main.style.removeProperty('--chat-height')
    }
    resize()
    viewport.addEventListener('resize',resize)
    return ()=>{
      viewport.removeEventListener('resize',resize)
      main.style.removeProperty('--chat-height')
    }
  },[])
  const [count,more]=useState(20)
  const log=useRef<HTMLDivElement>(null)
  const last=m.turns.at(-1)
  const prompt=canGreet(m,Date.now())?m.prompt?.text:undefined
  const follow=useRef(true)
  const [away,setAway]=useState(false)
  function trackPosition(el:HTMLDivElement) {
    if (!el.clientHeight) return
    const gap=el.scrollHeight-el.clientHeight-el.scrollTop
    follow.current=gap<24
    setAway(gap>Math.min(120,el.clientHeight*.4))
  }
  function latest() {
    const el=log.current
    if (!el) return
    follow.current=true
    el.scrollTop=el.scrollHeight
    setAway(false)
  }
  const anchor=useRef<{element:Element;top:number}|null>(null)
  const hasLog=!!last || !!summary || partial!==undefined
  useLayoutEffect(()=>{
    const el=log.current
    if (!el) {
      follow.current=true
      setAway(false)
      return
    }
    // Keep the latest reply visible as the keyboard or draft changes height.
    const observer=new ResizeObserver(()=>{
      if (follow.current && el.clientHeight) el.scrollTop=el.scrollHeight
      trackPosition(el)
    })
    observer.observe(el)
    return ()=>observer.disconnect()
  },[hasLog])
  useLayoutEffect(()=>{
    const el=log.current
    if (!el) return
    const before=anchor.current
    anchor.current=null
    if (before && el.contains(before.element)) {
      el.scrollTop+=before.element.getBoundingClientRect().top-before.top
    } else if (follow.current) el.scrollTop=el.scrollHeight
    trackPosition(el)
  },[last?.id,last?.resolution,partial,prompt,summary,count])
  function earlier() {
    const first=log.current?.querySelector('article')
    if (first) anchor.current={element:first,top:first.getBoundingClientRect().top}
    follow.current=false
    more(count+20)
  }
  return <div ref={panel} className="conversation">
    {!hasLog?<div className="welcome"><Presence/>
      <h1>Aura</h1>
    </div>:
      <div className="stream" ref={log} role="log" aria-label="对话记录" onScroll={e=>trackPosition(e.currentTarget)}>
        {count<m.turns.length && <button onClick={earlier}>显示更早的对话</button>}
        {m.turns.slice(-count).map(t=>{
          return <article key={t.id}>
            {t.greeting && <div className="answer"><Icon name="star"/><div className="reply">{t.greeting}</div></div>}
            <div className="mine">{t.text}</div>

            {t.reason==='已修正'?<small>进展已修正</small>:t.reason==='已失效'?<small>这条回复已失效</small>:
              <div className="answer"><Icon name="star"/><div className="reply">
                {t.resolution?null:t.reply}
                {t.tool && <ToolCard turn={t} data={data} busy={busy} save={()=>save(t)} cancel={()=>act({type:'cancelTool',id:t.id})}/>}
              </div></div>}
          </article>
        })}
        {prompt && <article>
          <div className="answer"><Icon name="star"/><div className="reply">{prompt}</div></div>
          <button className="pause-greetings" disabled={busy} onClick={()=>act({type:'dismiss',permanent:false},()=>{
            haptic('select')
            setNotice('主动问候已暂停 24 小时，日程提醒照常。')
          })}>暂停问候 24 小时</button>
        </article>}
        {summary && <article className="answer" role="status"><Icon name="star"/><div className="reply">{summary}</div></article>}
        {partial!==undefined && <article className="pending">
          <div className="mine">{input}</div>
          <div className="answer"><Icon name="star"/><div className="reply">{partial||<span className="typing" role="status" aria-label="正在回复"><i/><i/><i/></span>}</div></div>
        </article>}
      </div>}
    {hasLog && away && <div className="latest-anchor">
      <button type="button" aria-label="回到最新消息" onClick={latest}><Icon name="send"/></button>
    </div>}
    {notices}
    <form className="composer" onSubmit={async e=>{
      e.preventDefault()
      if (!input.trim()||busy) return
      if (topicCommand(input)) {
        follow.current=true
        act({type:'topicBoundary',text:input},()=>update(''))
        return
      }
      if (greetingCommand(input)) {
        follow.current=true
        act({type:'greetingWindow',text:input},()=>update(''))
        return
      }
      const report=localRecap(m,input)
      if (report) {
        if (report.body===undefined) return setNotice(report.error)
        update('')
        follow.current=true
        showRecap({body:report.body,version:m.version})
        return
      }
      const change=progressCorrection(m,input,Date.now())
      if (change) {
        if (!change.last) return setNotice(change.error)
        if (await ask('将“'+change.last.text+'”修正为“'+change.value+'”？旧回复会移除。原话保留在本机，已外发的内容无法撤回。')) {
          act({type:'correctProgress',id:change.last.id,text:input},()=>update(''))
        }
        return
      }
      const request=forgetRequest(m,input)
      if (request) {
        if ('error' in request) return setNotice(request.error)
        const {item}=request
        const start=m.turns.find(t=>t.id===item.id)
        const when=start && item.kind==='经历'?new Date(start.at).toLocaleString('zh-CN')+' 提到的':''
        if (await ask('从本机永久删除'+when+'“'+item.value+'”的原始对话和 '+(item.updates?.length??0)+' 条关联进展？相关回复会失效。已发送给模型的内容无法撤回。')) {
          act({type:'forget',id:item.id},()=>{
            update('')
            setNotice('已从本机删除这条记忆及关联进展。')
          })
        }
        return
      }
      follow.current=true
      act({type:'say',text:input},()=>update(''))
    }}>
      {notice && <small className="engine" role="status">{notice}</small>}
      {!model?.enabled && <small className="engine">请在右上角「•••」的「模型服务」中连接模型。</small>}
      <div className="compose-actions">
        <textarea ref={composer} rows={1} maxLength={2000} aria-label="和 Aura 说话" placeholder="说点什么…" value={input} readOnly={busy}
        onChange={e=>update(e.target.value)} onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}/>
        {partial!==undefined?<button type="button" onClick={stop}>停止生成</button>:
        <button type="submit" className="send" aria-label="发送" disabled={!input.trim()||busy}><Icon name="send"/></button>}</div>
    </form>
  </div>
}
