import { useEffect, useRef, useState } from 'react'
import type { ModelView } from '../contracts/model.ts'
import type { Mind, MindAction } from '../contracts/mind.ts'
import { Icon, Presence } from './presence.tsx'
import { ToolCard } from './chatTools.tsx'
import type { Snapshot } from '../contracts/calendar.ts'
type Act=(action:MindAction,done?:()=>void)=>void
export function Companion({data,save,notices,m,act,busy,model,partial,stop}:{data:Snapshot;save:(turn:Mind['turns'][number])=>void;notices:React.ReactNode;model?:ModelView;partial?:string;stop:()=>void;m:Mind;act:Act;busy:boolean}) {
  const [input,type]=useState('')
  const [count,more]=useState(20)
  const log=useRef<HTMLDivElement>(null)
  const last=m.turns.at(-1)
  const prompt=m.prompt?.text
  useEffect(()=>{
    if (log.current) log.current.scrollTop=log.current.scrollHeight
  },[last?.id,last?.resolution,partial])
  return <div className="conversation">
    {!last && partial===undefined?<div className="welcome"><Presence/>
      <h1>Aura</h1>
    </div>:<>

      <div className="stream" ref={log} role="log" aria-label="对话记录">
        {count<m.turns.length && <button onClick={()=>more(count+20)}>显示更早的对话</button>}
        {m.turns.slice(-count).map(t=>{
          return <article key={t.id}>
            <div className="mine">{t.text}</div>

            {t.reason==='已失效'?<small>这条回复已失效</small>:
              <div className="answer"><Icon name="star"/><div className="reply">
                {t.resolution?null:t.reply}
                {t.tool && <ToolCard turn={t} data={data} busy={busy} save={()=>save(t)} cancel={()=>act({type:'cancelTool',id:t.id})}/>}
              </div></div>}
          </article>
        })}
        {partial!==undefined && <article>
          <div className="mine">{input}</div>
          <div className="answer"><Icon name="star"/><div className="reply">{partial||'…'}</div></div>
        </article>}
      </div>
    </>}
    {notices}
    {prompt && !busy && new Date().getHours()>=9 && new Date().getHours()<21 &&
      <div className="answer invitation"><Icon name="star"/><div>{prompt}</div></div>}
    <form className="composer" onSubmit={e=>{
      e.preventDefault()
      if (!input.trim()||busy) return
      act({type:'say',text:input},()=>type(''))
    }}>
      {!model?.enabled && <small className="engine">请在右上角「•••」的「模型服务」中连接模型。</small>}
      {model?.enabled && <div className="model-line">
        <small>{new URL(model.base).host}</small>
        {partial!==undefined && <button type="button" onClick={stop}>停止生成</button>}
      </div>}
      <div className="compose-actions">
        <textarea rows={1} maxLength={2000} aria-label="和 Aura 说话" placeholder="说点什么…" value={input} readOnly={busy}
        onChange={e=>type(e.target.value)} onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}/>
        <button type="submit" className="send" aria-label="发送" disabled={!input.trim()||busy}><Icon name="send"/></button></div>
    </form>
  </div>
}
