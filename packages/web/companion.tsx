import { useEffect, useRef, useState } from 'react'
import { feeling, temperament } from '../../core/components/mind.ts'
import type { ModelView } from '../contracts/model.ts'
import type { Mind, MindAction } from '../contracts/mind.ts'
import { Icon, Presence } from './presence.tsx'
import { local } from './util.ts'

type Page='chat'|'memory'|'inner'
type Act=(action:MindAction,done?:()=>void)=>void
const stamp=(t:number)=>local(t).replace('T',' ')
export function Companion({m,page,act,go,busy,model,partial,stop}:{model?:ModelView;partial?:string;stop:()=>void;m:Mind;page:Page;act:Act;go:(p:Page)=>void;busy:boolean}) {
  const [offline,localOnly]=useState(false)
  const [input,type]=useState('')
  const [query,search]=useState('')
  const [context,focus]=useState('')
  const [count,more]=useState(20)
  const area=useRef<HTMLTextAreaElement>(null)
  const log=useRef<HTMLDivElement>(null)
  const now=Date.now(), state=feeling(m,now)
  const last=m.turns.at(-1)
  const source=m.memories.find(x=>x.id===context)
  const remote=model?.enabled && !offline && (!source||model.memory)
  const prompt=m.memories.find(x=>x.id===m.prompt?.source)
  useEffect(()=>{
    if (log.current) log.current.scrollTop=log.current.scrollHeight
  },[last?.id,page,partial])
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
        <button onClick={()=>go('chat')}>回到对话</button></section>}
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
              <small>修正保留原句，旧引用失效，回访需重新允许。</small>
              <button disabled={busy}>保存修正</button>
            </form>
          <label><input type="checkbox" disabled={busy} checked={item.revisit} onChange={()=>act({type:'revisit',id:item.id})}/> 允许回访这件事{!m.initiative && '（还需在「内在」开启）'}</label>
          <div className="actions">
            <button disabled={busy} onClick={()=>act({type:'pin',id:item.id})}>{item.pinned?'取消置顶':'置顶'}</button>
            <button disabled={busy} onClick={()=>forget(item.id)}>遗忘</button></div>
          </details>
          <button onClick={()=>talk(item.id)}>接着聊</button>
        </section>
      })}
    </div>
  }
  const trait=page==='inner'?temperament(m):undefined
  if (trait) return <div className="space">
    <h1>Aura 的内在</h1>
    <section>
      <div className="state"><Presence mood={state.name}/><div><small>此刻的回应状态</small><h2>{state.name}</h2>
        <p>这是本地模拟，不代表真实感受。</p></div></div>
      {([['即时感受',state.valence,'沉静','明快'],['活跃程度',state.arousal,'舒缓','活跃'],['长期心境',state.mood,'低缓','轻快']] as const).map(([name,value,left,right])=>
        <div key={name} className="scale"><label>{name}<meter min="-1" max="1" value={value}/></label><small>{left} ↔ {right}</small></div>)}
      <details><summary>为什么会变化？</summary>
        <p>最近 80 轮的情绪线索会影响回应。即时感受和活跃程度在数小时内减弱，心境变化更慢。没有互动时逐渐回到平静。</p>
        {m.turns.slice(-5).reverse().map(t=><p key={t.id}>{stamp(t.at)} · {t.tone} · {t.explicit?'你标注的感受':'根据词语估计'}</p>)}
      </details>
    </section>
    <section><h2>相处方式</h2>
      <label><input type="checkbox" disabled={busy} checked={m.initiative} onChange={()=>act({type:'initiative',enabled:!m.initiative})}/> 允许 Aura 主动回访</label>
      <p>只回访你逐条允许的记忆。当地 9 点到 21 点，安静至少 4 小时后，最多每天一次、同一件事每周一次。仅在对话页显示。</p>
      {m.quietUntil>now && <p>暂停至 {stamp(m.quietUntil)}</p>}
      <button onClick={()=>go('memory')}>管理记忆与回访</button>
    </section>
    <section><h2>长期追问偏好 · {trait.tendency}</h2>
      <p>直接说“先听我说”“说短点”或“多问我几个问题”就能换一种聊法。</p>
      <button disabled={busy||!trait.days} onClick={()=>{if(confirm('移除所有追问反馈？')) act({type:'resetFeedback'})}}>重置追问反馈</button>
    </section>
    <section><h2>记忆联想</h2>
      <label><input type="checkbox" disabled={busy} checked={m.associations!==false} onChange={()=>act({type:'associations',enabled:m.associations===false})}/> 聊天时也能想起意思相近的事</label>
      <p>比如你说“遛弯”，我可能会想起我们聊过的散步。</p>
    </section>
    <section><h2>本地与隐私</h2>
      <p>默认离线。可在右上角档案设置启用大模型并管理发送范围。对话与密钥随本档案加密，不随工具备份导出。清除站点数据会永久丢失这些内容。</p>
      <button disabled={busy} onClick={()=>{
        if (confirm('永久清除本档案的全部对话、记忆和心境，重置相处偏好？工具数据将保留。')) act({type:'clear'},()=>{type('');focus('');search('')})
      }}>清除对话与记忆</button>
    </section>
  </div>

  return <div className="conversation">
    {!last && partial===undefined?<div className="welcome"><Presence mood={state.name}/>
      <h1>你好，我是 Aura。</h1>
    </div>:<>

      <div className="stream" ref={log} role="log" aria-label="对话记录">
        {count<m.turns.length && <button onClick={()=>more(count+20)}>显示更早的对话</button>}
        {m.turns.slice(-count).map(t=>{
          const saved=m.memories.some(x=>x.id===t.id)
          return <article key={t.id}>
            <div className="mine">{t.text}</div>

            <div className="answer"><Icon name="star"/><div>
              {t.engine==='fallback' && <small className="engine">模型不可用 · 已切回本地</small>}
              <div className="reply">{t.reason==='等待明确确认'?(saved?'我记下了。':'那时这句话只留在聊天记录里。'):t.reply}</div>
            </div></div>
          </article>
        })}
        {partial!==undefined && <article>
          <div className="mine">{input}</div>
          <div className="answer"><Icon name="star"/><div className="reply">{partial||'…'}</div></div>
        </article>}
      </div>
    </>}
    {prompt && !busy && !source && new Date().getHours()>=9 && new Date().getHours()<21 &&
      <div className="answer invitation"><Icon name="star"/><div>上次你说过「{prompt.value}」，后来怎么样了？</div></div>}
    <form className="composer" onSubmit={e=>{
      e.preventDefault()
      if (!input.trim()||busy) return
      act({type:'say',text:input,local:offline||!!(source&&model?.enabled&&!model.memory),context:source?.id},()=>{localOnly(false);type('');focus('')})
    }}>
      {model?.enabled && <div className="model-line">
        <small>{remote?model.model+' · '+new URL(model.base).host+(model.history?' · 近期对话':'')+(source?' · 选中记忆':''):source&&!model.memory?'记忆未授权 · 本地回应':'本地回应'}</small>
        {partial!==undefined?<button type="button" onClick={stop}>停止生成</button>:
          <label><input type="checkbox" checked={offline} disabled={busy} onChange={e=>localOnly(e.target.checked)}/> 仅本地</label>}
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
