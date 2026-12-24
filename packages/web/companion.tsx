import { useEffect, useRef, useState } from 'react'
import type { ModelView } from '../contracts/model.ts'
import type { Mind, MindAction } from '../contracts/mind.ts'
import { Icon, Presence } from './presence.tsx'
import { ToolCard } from './chatTools.tsx'
import type { Snapshot } from '../contracts/calendar.ts'
import { local } from './util.ts'

type Page='chat'|'memory'
type Act=(action:MindAction,done?:()=>void)=>void
const stamp=(t:number)=>local(t).replace('T',' ')
export function Companion({data,save,notices,m,page,act,go,busy,model,partial,stop}:{data:Snapshot;save:(turn:Mind['turns'][number])=>void;notices:React.ReactNode;model?:ModelView;partial?:string;stop:()=>void;m:Mind;page:Page;act:Act;go:(p:Page)=>void;busy:boolean}) {
  const [input,type]=useState('')
  const [query,search]=useState('')
  const [context,focus]=useState('')
  const [count,more]=useState(20)
  const area=useRef<HTMLTextAreaElement>(null)
  const log=useRef<HTMLDivElement>(null)
  const last=m.turns.at(-1)
  const source=m.memories.find(x=>x.id===context)
  const prompt=m.prompt?.text
  useEffect(()=>{
    if (log.current) log.current.scrollTop=log.current.scrollHeight
  },[last?.id,last?.resolution,page,partial])
  function talk(id:string) {
    focus(id)
    go('chat')
    requestAnimationFrame(()=>area.current?.focus())
  }
  function forget(id:string) {
    if (confirm('删除这轮对话和关联记忆？引用它的回应将被移除。')) act({type:'forget',id},()=>{search('');focus('')})
  }
  if (page==='memory') {
    const list=m.memories.filter(x=>x.value.toLowerCase().includes(query.trim().toLowerCase()))
      .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||b.at-a.at)
    return <div className="space">
      <h1>共同记忆</h1>
      <p>{m.pausedMemory?'新的对话暂时不会加入记忆。':'聊到你的名字、喜好或重要经历时，我会把它们留在这里。'}</p>
      <button disabled={busy} onClick={()=>act({type:'pauseMemory',paused:!m.pausedMemory})}>{m.pausedMemory?'恢复自动记忆':'暂停自动记忆'}</button>
      <input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="搜索记忆" placeholder="搜索记忆…"/>
      {!list.length && <section className="blank"><Icon name="memory"/><h2>{query?'没有匹配的记忆':'这里还没有记忆'}</h2>
        <p>{query?'换个词试试。':'慢慢聊，我们有的是时间。'}</p>
      </section>}
      {list.map(item=>{
        const origin=m.turns.find(t=>t.id===item.id)
        return <section key={item.id}>
          <small>{item.pinned?'置顶 · ':''}{item.kind} · {stamp(item.at)}</small>
          <h2>{item.value}</h2>
          <details><summary>原句与设置</summary>
            <p>{origin && stamp(origin.at)} · {origin?.text}</p>
            <form key={item.revision} onSubmit={e=>{
              e.preventDefault()
              act({type:'correct',id:item.id,value:String(new FormData(e.currentTarget).get('value'))},()=>search(''))
            }}>
              <label>当前记忆<textarea required name="value" maxLength={2000} defaultValue={item.value}/></label>
              <small>修正保留原句，旧引用失效。</small>
              <button disabled={busy}>保存修正</button>
            </form>
          <div className="actions">
            <button disabled={busy} onClick={()=>act({type:'pin',id:item.id})}>{item.pinned?'取消置顶':'置顶'}</button>
            <button disabled={busy} onClick={()=>forget(item.id)}>遗忘</button></div>
          </details>
          <button onClick={()=>talk(item.id)}>接着聊</button>
        </section>
      })}
      <details>
        <summary>管理本地记录</summary>
        <p>对话与记忆在当前浏览器加密保存，不包含在工具备份中。</p>
        <button disabled={busy} onClick={()=>{
          if (confirm('永久清除本档案的全部对话和记忆，重置相处偏好？工具数据将保留。')) act({type:'clear'},()=>{type('');focus('');search('')})
        }}>清除对话与记忆</button>
      </details>
    </div>
  }
  return <div className="conversation">
    {!last && partial===undefined?<div className="welcome"><Presence/>
      <h1>Aura</h1>
    </div>:<>

      <div className="stream" ref={log} role="log" aria-label="对话记录">
        {count<m.turns.length && <button onClick={()=>more(count+20)}>显示更早的对话</button>}
        {m.turns.slice(-count).map(t=>{
          return <article key={t.id}>
            <div className="mine">{t.text}</div>

            {t.reason==='已失效'?<small>原回复的依据已移除</small>:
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
    {prompt && !busy && !source && new Date().getHours()>=9 && new Date().getHours()<21 &&
      <div className="answer invitation"><Icon name="star"/><div>{prompt}</div></div>}
    <form className="composer" onSubmit={e=>{
      e.preventDefault()
      if (!input.trim()||busy) return
      act({type:'say',text:input,context:source?.id},()=>{type('');focus('')})
    }}>
      {!model?.enabled && <small className="engine">请在右上角「•••」的「模型服务」中连接模型。</small>}
      {model?.enabled && <div className="model-line">
        <small>{new URL(model.base).host}</small>
        {partial!==undefined && <button type="button" onClick={stop}>停止生成</button>}
      </div>}
      {source && <button type="button" disabled={busy} className="quote" onClick={()=>focus('')}>引用 · {source.value} ×</button>}
      <div className="compose-actions">
        <textarea ref={area} rows={1} maxLength={2000} aria-label="和 Aura 说话" placeholder="说点什么…" value={input} readOnly={busy}
        onChange={e=>type(e.target.value)} onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}/>
        <button type="submit" className="send" aria-label="发送" disabled={!input.trim()||busy}><Icon name="send"/></button></div>
    </form>
    {m.pausedMemory && <small className="privacy">自动记忆已暂停</small>}
  </div>
}
