import { useEffect, useRef, useState } from 'react'
import { feeling, temperament } from '../../core/components/mind.ts'
import type { ModelView } from '../contracts/model.ts'
import type { Mind, MindAction, Tone, Volume } from '../contracts/mind.ts'
import { Icon, Presence } from './presence.tsx'
import { local } from './util.ts'

type Page='chat'|'memory'|'inner'
type Act=(action:MindAction,done?:()=>void)=>void
const stamp=(t:number)=>local(t).replace('T',' ')
const tones:Tone[]=['平静','喜悦','好奇','紧张','低落','疲惫']
const styles={倾听:'多留一点空间，少追问',探索:'适合一起梳理想法，适时追问',简短:'用短句回应，省去追问'}

export function Companion({m,page,act,go,busy,model,partial,stop}:{model?:ModelView;partial?:string;stop:()=>void;m:Mind;page:Page;act:Act;go:(p:Page)=>void;busy:boolean}) {
  const recording=useRef<AbortController|null>(null)
  const [level,meter]=useState<number>()
  const [volume,attach]=useState<Volume>()
  const [error,warn]=useState('')
  function discard() {
    recording.current?.abort()
    recording.current=null
    meter(undefined)
    attach(undefined)
    warn('')
  }
  useEffect(()=>{
    window.addEventListener('blur',discard)
    window.addEventListener('pagehide',discard)
    document.addEventListener('visibilitychange',discard)
    return ()=>{
      window.removeEventListener('blur',discard)
      window.removeEventListener('pagehide',discard)
      document.removeEventListener('visibilitychange',discard)
      discard()
    }
  },[page])
  useEffect(()=>{
    if (!volume) return
    const expiry=setTimeout(()=>{attach(undefined);warn('音量预览已过期。')},60000)
    return ()=>clearTimeout(expiry)
  },[volume])
  async function listen() {
    if (!confirm('使用麦克风测量约 3 秒音量？仅在本机计算，不保存录音。预览后发送文字会一起保存音量等级。')) return
    discard()
    const controller=new AbortController()
    recording.current=controller
    meter(0)
    try {
      const {sampleVolume}=await import('./volume.ts')
      const result=await sampleVolume(controller.signal,meter)
      if (!controller.signal.aborted) attach(result)
    } catch {
      if (!controller.signal.aborted) warn('无法测量音量，请检查麦克风权限或继续打字。')
    } finally {
      if (recording.current===controller) {
        recording.current=null
        meter(undefined)
      }
    }
  }
  const [offline,localOnly]=useState(false)
  const [input,type]=useState('')
  const [tone,setTone]=useState<Tone>()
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
      <p>只有你确认过的内容才会在以后的对话中被想起。</p>
      <input type="search" value={query} onChange={e=>search(e.target.value)} aria-label="搜索记忆" placeholder="搜索记忆…"/>
      {!list.length && <section className="blank"><Icon name="memory"/><h2>{query?'没有匹配的记忆':'这里还没有记忆'}</h2>
        <p>在对话里点「记住」，就能把一句话放在这里。</p>
        <button onClick={()=>go('chat')}>回到对话</button></section>}
      {list.map(item=>{
        const origin=m.turns.find(t=>t.id===item.id)
        return <section key={item.id}>
          <small>{item.pinned?'置顶 · ':''}{item.kind} · {origin?.tone}{origin?.explicit?'（已标注）':'（估计）'} · {stamp(item.at)} · 第 {item.revision} 版</small>
          <h2>{item.value}</h2>
          <details><summary>查看原句与修正</summary>
            <p>{origin && stamp(origin.at)} · {origin?.text}</p>
            <form key={item.revision} onSubmit={e=>{
              e.preventDefault()
              act({type:'correct',id:item.id,value:String(new FormData(e.currentTarget).get('value'))},()=>search(''))
            }}>
              <label>当前记忆<textarea required name="value" maxLength={2000} defaultValue={item.value}/></label>
              <small>修正保留原句，旧引用失效，回访需重新允许。</small>
              <button disabled={busy}>保存修正</button>
            </form>
          </details>
          <label><input type="checkbox" disabled={busy} checked={item.revisit} onChange={()=>act({type:'revisit',id:item.id})}/> 允许回访这件事{!m.initiative && '（还需在「内在」开启）'}</label>
          <div className="actions"><button onClick={()=>talk(item.id)}>接着聊</button>
            <button disabled={busy} onClick={()=>act({type:'pin',id:item.id})}>{item.pinned?'取消置顶':'置顶'}</button>
            <button disabled={busy} onClick={()=>forget(item.id)}>遗忘</button></div>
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
      <div className="switch">{(Object.keys(styles) as Mind['style'][]).map(style=>
        <button disabled={busy} key={style} aria-pressed={style===m.style} onClick={()=>act({type:'style',style})}>{style}</button>)}</div>
      <p>{styles[m.style]}</p>
      <label><input type="checkbox" disabled={busy} checked={m.initiative} onChange={()=>act({type:'initiative',enabled:!m.initiative})}/> 允许 Aura 主动回访</label>
      <p>只回访你逐条允许的记忆。当地 9 点到 21 点，安静至少 4 小时后，最多每天一次、同一件事每周一次。仅在对话页显示。</p>
      {m.quietUntil>now && <p>暂停至 {stamp(m.quietUntil)}</p>}
      <button onClick={()=>go('memory')}>管理记忆与回访</button>
    </section>
    <section><h2>长期追问偏好 · {trait.tendency}</h2>
      <p>在每条回复的详情里告诉我多问或少问。最近 14 个有反馈的日期中，每天按 UTC 取最后一次，共 {trait.days} 天。两种反馈相差至少 3 天时调整追问。简短模式优先。</p>
      <button disabled={busy||!trait.days} onClick={()=>{if(confirm('移除所有追问反馈？')) act({type:'resetFeedback'})}}>重置追问反馈</button>
    </section>
    <section><h2>记忆联想</h2>
      <label><input type="checkbox" disabled={busy} checked={!!m.associations} onChange={()=>act({type:'associations',enabled:!m.associations})}/> 允许离线近义联想</label>
      <p>没有直接匹配时，在最近保存的 128 条记忆里尝试匹配近义词，例如散步和遛弯。只提示唯一候选。关闭后仍可按原词回忆。</p>
    </section>
    <section><h2>本地与隐私</h2>
      <p>默认离线。可在右上角档案设置启用大模型并管理发送范围。对话与密钥随本档案加密，不随工具备份导出。清除站点数据会永久丢失这些内容。</p>
      <button disabled={busy} onClick={()=>{
        if (confirm('永久清除本档案的全部对话、记忆和心境，重置相处偏好？工具数据将保留。')) act({type:'clear'},()=>{type('');focus('');search('');setTone(undefined)})
      }}>清除对话与记忆</button>
    </section>
  </div>

  return <div className="conversation">
    {!last && partial===undefined?<div className="welcome"><Presence mood={state.name}/>
      <h1>你好，我是 Aura。</h1>
      <p>今天，有什么想和我说的？</p>
      <div className="ideas">{['我今天有点累','记住我喜欢…','你现在心情怎么样？'].map(s=>
        <button key={s} onClick={()=>{type(s.replace('…',''));area.current?.focus()}}>{s}</button>)}</div>
    </div>:<>
      <button className="pulse" onClick={()=>go('inner')}><Presence mood={state.name}/>Aura · {state.name}</button>
      <div className="stream" ref={log} role="log" aria-label="对话记录">
        {count<m.turns.length && <button onClick={()=>more(count+20)}>显示更早的对话</button>}
        {m.turns.slice(-count).map(t=>{
          const saved=m.memories.some(x=>x.id===t.id)
          const ref=m.memories.find(x=>x.id===t.source)
          return <article key={t.id}>
            <div className="mine">{t.text}</div>
            <div className="turn-actions"><small>{stamp(t.at)} · {t.tone}{t.volume && ' · 音量'+t.volume}</small>
              <button disabled={busy} onClick={()=>saved?go('memory'):act({type:'keep',id:t.id})}>{saved?'已记住':'记住'}</button>
              <button disabled={busy} onClick={()=>forget(t.id)}>删除</button>
            </div>
            <div className="answer"><Icon name="star"/><div>
              {t.engine && <small className="engine">{t.engine==='model'?'模型回复':'模型不可用 · 已切回本地'}</small>}
              <div className="reply">{saved && t.reason==='等待明确确认'?'已经记下了。可以随时去「记忆」查看或修正。':t.reply}</div>
              <details><summary>{ref?'为什么想起？':'回应依据'}</summary>
                <p>{t.style} · {saved && t.reason==='等待明确确认'?'你已确认':t.reason} · {t.explicit?'手动标注':'感受由本地估计'}</p>
                {t.reason!=='已失效' && <div className="actions"><small>以后希望我</small>
                  {(['多问','少问'] as const).map(value=><button key={value} type="button" disabled={busy} aria-pressed={t.feedback===value}
                    onClick={()=>act({type:'feedback',id:t.id,value:t.feedback===value?null:value})}>{t.feedback===value?'撤回':''}{value}</button>)}
                </div>}
                {ref && <button onClick={()=>go('memory')}>{ref.kind} · {ref.value} ›</button>}
              </details>
            </div></div>
          </article>
        })}
        {partial!==undefined && <article>
          <div className="mine">{input}</div>
          <div className="answer"><Icon name="star"/><div className="reply">{partial||'正在等待模型回复…'}</div></div>
        </article>}
      </div>
    </>}
    {prompt && !busy && !source && new Date().getHours()>=9 && new Date().getHours()<21 && <section className="invitation">
      你提过「{prompt.value}」，最近怎么样了？
      <div className="actions"><button onClick={()=>talk(prompt.id)}>接着聊</button>
        <button disabled={busy} onClick={()=>act({type:'dismiss',permanent:false})}>改天吧</button>
        <button disabled={busy} onClick={()=>act({type:'dismiss',permanent:true})}>别再问这件事</button></div>
    </section>}
    <form className="composer" onSubmit={e=>{
      e.preventDefault()
      if (!input.trim()||busy||level!==undefined) return
      act({type:'say',text:input,tone,volume,local:offline||!!(source&&model?.enabled&&!model.memory),context:source?.id},()=>{discard();localOnly(false);type('');setTone(undefined);focus('')})
    }}>
      {model?.enabled && <div className="model-line">
        <small>{remote?model.model+' · '+new URL(model.base).host+(model.history?' · 近期对话':'')+(source?' · 选中记忆':''):source&&!model.memory?'记忆未授权 · 本地回应':'本地回应'}</small>
        {partial!==undefined?<button type="button" onClick={stop}>停止生成</button>:
          <label><input type="checkbox" checked={offline} disabled={busy} onChange={e=>localOnly(e.target.checked)}/> 仅本地</label>}
      </div>}
      {source && <button type="button" disabled={busy} className="quote" onClick={()=>focus('')}>引用 · {source.value} ×</button>}
      <textarea ref={area} rows={2} maxLength={2000} aria-label="和 Aura 说话" placeholder="和 Aura 说点什么…" value={input} readOnly={busy}
        onChange={e=>type(e.target.value)} onKeyDown={e=>{
          if (e.key==='Enter' && !e.nativeEvent.isComposing && !e.shiftKey && !matchMedia('(pointer:coarse)').matches) {
            e.preventDefault()
            e.currentTarget.form?.requestSubmit()
          }
        }}/>
      {error && <small role="alert">{error}</small>}
      {level!==undefined && <label>正在请求或测量音量 <meter min={0} max={.2} value={level}/></label>}
      {volume && <small role="status">一分钟内发送将附带音量「{volume}」 · 轻声时减少追问 · 不保存录音</small>}
      <div className="compose-actions"><select disabled={busy} aria-label="标注我的感受" value={tone??''} onChange={e=>setTone(e.target.value as Tone||undefined)}>
        <option value="">我的感受 · 自动</option>{tones.map(t=><option key={t}>{t}</option>)}</select>
        <button type="button" disabled={busy} onClick={level!==undefined||volume?discard:listen}>{level!==undefined?'取消':volume?'移除音量':'测音量'}</button>
        <button type="submit" className="send" aria-label="发送" disabled={!input.trim()||busy||level!==undefined}><Icon name="send"/></button></div>
    </form>
    <small className="privacy">本地加密 · {model?.enabled?'右上角可管理模型':'离线规则回应'} · 点「记住」才加入长期记忆</small>
  </div>
}
