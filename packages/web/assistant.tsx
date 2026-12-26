import {ask} from './controls.tsx'
import { useState } from 'react'
import type { Action, Note, Task, TaskOptions } from '../contracts/assistant.ts'
import type { CalendarBridge, Draft, Entry, Snapshot } from '../contracts/calendar.ts'
import { deadline } from '../../core/components/assistant.ts'
import { afternoon, blocks } from '../../core/components/planning.ts'
import { date, dayKey, local, addDays } from './util.ts'

const stamp = (at?:number)=>at===undefined?'尚无记录':local(at).replace('T',' ')
const names = (text:string)=>text.split(/[,，]/).map(v=>v.trim()).filter(Boolean)
const tabs = ['收件箱','项目与任务','追踪','周报']

export function AssistantPage({data,assist,check,busy,begin,move,create,today,open,trial}:{
  trial:CalendarBridge['trial']
  data:Snapshot; assist:(action:Action,done?:()=>void)=>void; check:(id:string)=>void; busy:boolean
  begin:(e:Entry)=>void; move:(e:Entry,start:number,end:number)=>void; create:(d:Draft)=>void
  today:boolean; open:()=>void
}) {
  const [tab,show] = useState(0)
  const [project,choose] = useState('')
  const [sample,preview]=useState('')
  const [reading,wait]=useState(false)
  const [fileError,report]=useState('')
  const [watchNote,setNote]=useState('')
  const [query,search] = useState('')
  const a = data.assistant
  const projects = [...new Set([...a.notes.flatMap(n=>n.projects),...a.tasks.map(t=>t.project)])]
  const now = Date.now(), day = dayKey(new Date(now))
  const monday = addDays(new Date(now),-((new Date(now).getDay()+6)%7))
  const tasks = a.tasks.filter(t=>!project||t.project===project)
  const pending = tasks.filter(t=>!['完成','取消'].includes(t.status))
  const notes = a.notes.filter(n=>!project||n.projects.includes(project))
  const selectedNote=notes.find(n=>n.id===watchNote)?.id??notes[0]?.id
  const watches = a.watches.filter(w=>notes.some(n=>n.id===w.note))
  const evidence = (note:Note)=><details>
    <summary>{note.source} · {stamp(note.captured)}</summary>
    <div className="excerpt">{a.texts[note.hash]}</div>
    <small>SHA-256 · {note.hash}</small>
  </details>
  const changes = watches.flatMap(w=>w.changes.filter(c=>c.after.at>=+monday).map(c=>
    <details key={w.id+c.after.at}><summary>{c.after.date<c.before.date?'截止提前':'截止延后'} · {c.before.date} → {c.after.date}</summary>
      {w.url}<p>{stamp(c.before.at)} · {c.before.quote}</p><p>{stamp(c.after.at)} · {c.after.quote}</p>
    </details>))
  function risks(t:Task) {
    const online = watches.filter(w=>w.note===t.note && w.baseline).map(w=>w.baseline!.date)
    const limit = [t.due,...online].filter(Boolean).sort()[0]
    if (!limit) return null
    const late = blocks(data,t,now).items.filter(e=>dayKey(new Date(e.end-1))>limit)
    if (limit<day || late.length || (t.due && limit<t.due)) return <aside>
      {limit<day?'可能已逾期':'请核实截止日'} · 最早 {limit}
      {late.map(e=><button key={e.id+e.start} onClick={()=>begin(e)}>{stamp(e.start)} 超期，改期</button>)}
    </aside>
  }
  const navigation = <nav aria-label="助理视图">{tabs.map((name,i)=><button key={name} aria-current={tab===i?'page':undefined}
    onClick={()=>show(i)}>{name}</button>)}</nav>
  const summary = (today || tab===3) && <section>
    <div className="row"><h2>{today?'今天待办':'本周简报'}</h2>
      {today && <button onClick={open}>打开助理</button>}</div>
    <p>{dayKey(monday)} 至 {day} · {pending.length} 项未完成 · {changes.length} 条变化</p>
    {pending.map(t=>{
      const note = a.notes.find(n=>n.id===t.note)
      return <div key={t.id}><b>{t.title}</b> · {t.project} · {t.due||'未定截止日'}
        {t.status==='等待' && t.options?.follow && t.options.follow<=day && <aside>已到跟进日 · {t.options.follow}</aside>}
        {risks(t)}{note && evidence(note)}</div>
    })}
    {changes}
    {watches.filter(w=>w.enabled && (w.failures||w.next<now)).map(w=>
      <p key={w.id}>未核实 · {w.url} · 上次成功 {stamp(w.baseline?.at)}</p>)}
    {today && a.briefs?.some(b=>!b.read) && <p>有未读周报，可在助理的“周报”中查看。</p>}
    {!today && <>
      <h2>定时周报 · 全部项目</h2>
      <p>{a.digest?'下次计划 '+stamp(a.digest.next):'尚未开启'} · 使用设备当地时间，关闭后在下次打开时补一份。</p>
      <form onSubmit={e=>{
        e.preventDefault()
        const f=new FormData(e.currentTarget)
        assist({type:'digest',enabled:true,day:Number(f.get('day')),hour:Number(f.get('hour'))})
      }}>
        <div className="pair"><label>每周<select name="day" defaultValue={a.digest?.day??5}>
          {Array.from('日一二三四五六',(d,i)=><option key={d} value={i}>周{d}</option>)}
        </select></label>
        <label>整点<input name="hour" type="number" required min={0} max={23} defaultValue={a.digest?.hour??18}/></label></div>
        <button className="primary" disabled={busy}>{a.digest?'更新计划':'开启定时周报'}</button>
        {a.digest && <button type="button" disabled={busy} onClick={()=>assist({type:'digest',enabled:false,day:0,hour:0})}>停止生成</button>}
      </form>
      {a.briefs?.map(b=><details key={b.planned}>
        <summary>{b.read?'已读':'未读'} · {stamp(b.generated)} · {b.tasks.length} 项待办</summary>
        <p>统计区间 {stamp(b.from)} 至 {stamp(b.generated)} · 原计划 {stamp(b.planned)}</p>
        {a.tasks.filter(t=>b.tasks.includes(t.id)).map(t=>{
          const n=a.notes.find(n=>n.id===t.note)
          return <div key={t.id}>{t.project} · {t.title}（当前{t.status}）{n && evidence(n)}</div>
        })}
        {b.changes.map(c=>{
          const w=a.watches.find(w=>w.id===c.watch)
          if (!w) return null
          const first=w.changes.length-c.total
          return <div key={w.id}>
            {b.gaps.includes(w.id) && <p>生成时未核实 · {w.url}</p>}
            {w.changes.slice(first,first+c.count).map((item,i)=><details key={i}>
              <summary>{item.before.date} → {item.after.date}</summary>
              {w.url}<p>{stamp(item.before.at)} · {item.before.quote}</p>
              <p>{stamp(item.after.at)} · {item.after.quote}</p>
            </details>)}
          </div>
        })}
        {!b.read && <button disabled={busy} onClick={()=>assist({type:'read',planned:b.planned})}>标记已读</button>}
      </details>)}
    </>}
  </section>

  if (today) return summary
  if (tab===3) return <div className="assistant">{navigation}{summary}</div>
  return <div className="assistant">
    {navigation}
    <label>项目筛选<select value={project} onChange={e=>choose(e.target.value)}>
      <option value="">所有项目</option>{projects.map(p=><option key={p}>{p}</option>)}</select></label>
    {tab===0 && <>
      <form onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget, f=new FormData(form)
        assist({type:'collect',source:String(f.get('source')),text:String(f.get('text')),projects:names(String(f.get('projects')))},()=>{form.reset();choose('');search('')})
      }}><fieldset disabled={busy}><h2>收集资料</h2>
        <label>从文本文件填入<input type="file" accept=".txt,.md,text/plain,text/markdown" onChange={async e=>{
          const input=e.currentTarget, file=input.files?.[0], form=input.form!
          report('')
          if (!file) return
          try {
            if (file.size>400000) throw Error()
            const text=new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer())
            if (input.files?.[0]!==file) return
            if (!text.trim() || text.length>100000 || text.includes('\0')) throw Error()
            const body=form.elements.namedItem('text') as HTMLTextAreaElement
            if (body.value && !await ask('用所选文件覆盖尚未保存的原文？')) return
            body.value=text
            const source=form.elements.namedItem('source') as HTMLInputElement
            source.value=file.name
          } catch { report('请选择不超过 10 万字符的 UTF-8 文本文件。') }
        }}/></label>
        {fileError && <aside role="alert">{fileError}</aside>}
        <label>来源<input name="source" required placeholder="群公告、文件名或网址" maxLength={500}/></label>
        <label>原文<textarea name="text" required rows={4} maxLength={100000} placeholder="粘贴原文，如报名截止日期为 2026年5月12日"/></label>
        <label>归入项目（逗号分隔）<input name="projects" key={project} defaultValue={project}/></label>
        <button className="primary">保存资料</button>
      </fieldset></form>
      <label>搜索资料<input type="search" value={query} onChange={e=>search(e.target.value)}/></label>
      {notes.filter(n=>(n.source+a.texts[n.hash]).includes(query)).map(n=>{
        const text=a.texts[n.hash], quote=deadline(text,n.captured)
        return <section key={n.id}><b>{n.projects.join(' · ')||'待归档'}</b>
          <p>原文摘录 · {quote?.quote||text.slice(0,140)}</p>
          {evidence(n)}
          <form onSubmit={e=>{
            e.preventDefault()
            assist({type:'file',id:n.id,projects:names(String(new FormData(e.currentTarget).get('names')))},()=>choose(''))
          }}>
            <label>项目<input name="names" defaultValue={n.projects.join('，')}/></label>
            <button disabled={busy}>更新归档</button>
            <button type="button" disabled={busy} onClick={async()=>{
              if (await ask('删除这份来源及其追踪记录？独立任务、日程和其他出处会保留。')) assist({type:'erase',id:n.id},()=>choose(''))
            }}>删除来源</button>
          </form>
        </section>
      })}
    </>}
    {tab===1 && <>
      <form key={project} onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget,f=new FormData(form)
        assist({type:'task',task:{project:String(f.get('project')).trim(),note:String(f.get('note')),
          title:String(f.get('title')),due:String(f.get('due')),minutes:Number(f.get('minutes'))}},()=>{form.reset();choose('')})
      }}><fieldset disabled={busy}><h2>创建任务</h2>
        <label>标题<input name="title" required maxLength={120}/></label>
        <label>项目<input name="project" required maxLength={60} defaultValue={project} list="projects"/></label>
        <datalist id="projects">{projects.map(p=><option key={p}>{p}</option>)}</datalist>
        <label>资料（须已归入该项目）<select name="note"><option value="">不关联</option>
          {notes.map(n=><option key={n.id} value={n.id}>{n.source} · {n.projects.join('、')}</option>)}</select></label>
        <div className="pair"><label>截止日<input type="date" name="due"/></label>
          <label>预计分钟<input name="minutes" type="number" required min={1} max={100000} defaultValue={60}/></label></div>
        <button className="primary">添加待办</button>
      </fieldset></form>
      {tasks.map(t=>{
        const note=a.notes.find(n=>n.id===t.note), plan=blocks(data,t,now)
        return <section key={t.id}><h2>{t.title}</h2>
          <p>{t.project} · 截止 {t.due||'待定'} · 已排 {plan.minutes} / {t.minutes} 分钟</p>
          {note && evidence(note)}
          <TaskDetails task={t} tasks={a.tasks} assist={assist} busy={busy}/>
          <form key={t.due} onSubmit={async e=>{
            e.preventDefault()
            const due=String(new FormData(e.currentTarget).get('due'))
            const late=plan.items.filter(item=>due && dayKey(new Date(item.end-1))>due)
            if (!late.length || await ask(late.length+' 个时间块会超过新截止日。保留原安排并更新截止日？'))
              assist({type:'due',id:t.id,due})
          }}>
            <label>调整截止日<input type="date" name="due" defaultValue={t.due}/></label>
            <button disabled={busy}>更新截止日</button>
          </form>
          <label>任务状态<select disabled={busy} value={t.status} onChange={e=>assist({type:'status',id:t.id,status:e.target.value as Task['status']})}>
            {['待办','进行中','等待','完成','取消'].map(s=><option key={s}>{s}</option>)}</select></label>
          {t.status==='完成' && plan.items.some(item=>item.start>now) && <aside>还需保留未来的时间块吗？可点击下方时间块，选择取消日程并确认。</aside>}
          {pending.includes(t) && risks(t)}
          {plan.items.map(e=><button key={e.id+e.start} onClick={()=>begin(e)}>{stamp(e.start)} · 编辑时间块</button>)}
          {pending.includes(t) && <Schedule task={t} data={data} items={plan.items} create={create} move={move}/>}
        </section>
      })}
    </>}
    {tab===2 && <>
      <form onSubmit={e=>{
        e.preventDefault()
        const form=e.currentTarget,f=new FormData(form)
        assist({type:'watch',note:String(f.get('note')),url:String(f.get('url')),hour:Number(f.get('hour')),stopTask:String(f.get('stopTask')||'')||undefined},()=>{form.reset();preview('')})
      }}><fieldset disabled={busy||!notes.length}><h2>追踪报名截止日</h2>
        {!notes.length && <p>请先在收件箱保存一份资料。</p>}
        <label>对照资料<select name="note" required value={selectedNote??''} onChange={e=>setNote(e.target.value)}>{notes.map(n=><option key={n.id} value={n.id}>{n.source}</option>)}</select></label>
        <label>公告页<input name="url" required type="url" onChange={()=>preview('')} readOnly={reading} pattern="https://.+" placeholder="https://"/></label>
        <button type="button" disabled={reading} onClick={async e=>{
          const form=e.currentTarget.form!
          if (!form.reportValidity()) return
          const url=String(new FormData(form).get('url'))
          wait(true)
          preview('')
          try {
            const result=await trial(url)
            preview(url+' · '+(result?result.date+' · '+result.quote:'没有找到唯一明确的截止日期'))
          } catch { preview('试读失败，请检查网址、网络及公告页的跨域访问设置。') }
          finally { wait(false) }
        }}>{reading?'正在试读…':'仅试读一次，不保存'}</button>
        {sample && <p role="status">{sample}</p>}
        <label>每日检查时间（设备当地整点）<input type="number" name="hour" required min={0} max={23} defaultValue={9}/></label>
        <label>停止条件<select name="stopTask" key={selectedNote}>
          <option value="">手动暂停</option>
          {a.tasks.filter(t=>t.note===selectedNote&&!['完成','取消'].includes(t.status)).map(t=>
            <option value={t.id} key={t.id}>完成任务 · {t.title}</option>)}
        </select></label>
        <p>立即读取该网址，之后仅在前台检查。只在应用内显示变化。群公告仅使用已保存的原文。</p>
        <button disabled={reading} className="primary">授权只读并检查</button>
      </fieldset></form>
      {watches.map(w=>{
        const note=a.notes.find(n=>n.id===w.note)!
        const source=deadline(a.texts[note.hash],note.captured)
        return <section key={w.id}><h2>{!w.enabled?'已暂停':w.failures?'来源或日期不可用':w.baseline?'截止 '+w.baseline.date:'尚未核实'}</h2>
          {w.url}
          <p>上次成功 {stamp(w.baseline?.at)} · {w.enabled?'计划 '+stamp(w.next)+(w.next<now?'（延迟）':''):'已停止检查'}</p>
          {w.stopTask && <p>完成后停止 · {a.tasks.find(t=>t.id===w.stopTask)?.title}</p>}
          {w.resumed && <p>{stamp(w.resumed)} 恢复追踪，暂停期间的变化无法核实。</p>}
          {w.baseline && <p>上次原句 · {w.baseline.quote}</p>}
          {source && w.baseline && source.date!==w.baseline.date && <aside>来源冲突 · 资料写明 {source.date}，公告为 {w.baseline.date}，请核实。</aside>}
          {evidence(note)}
          {w.changes.map(c=><details key={c.after.at}><summary>{stamp(c.after.at)} · {c.before.date} → {c.after.date}</summary>
            <p>{c.before.quote}</p><p>{c.after.quote}</p></details>)}
          {w.enabled && <button onClick={()=>check(w.id)}>立即检查</button>}
          <button disabled={busy||a.tasks.some(t=>t.id===w.stopTask&&t.status==='完成')} onClick={()=>assist({type:'enable',id:w.id,enabled:!w.enabled})}>{w.enabled?'暂停并撤权':'重新授权'}</button>
        </section>
      })}
    </>}
  </div>
}

function TaskDetails({task,tasks,assist,busy}:{
  task:Task;tasks:Task[];assist:(action:Action)=>void;busy:boolean
}) {
  const o=task.options
  const waiting=tasks.filter(t=>o?.requires.includes(t.id) && t.status!=='完成')
  return <>
    {o && <p>{o.owner||'未分配'} · {o.priority}优先级 · {o.outcome||'未设完成条件'}</p>}
    {waiting.length>0 && <aside>前置任务未完成 · {waiting.map(t=>t.title).join('、')}</aside>}
    {o?.checklist.map((item,i)=><label key={i}><input type="checkbox" checked={item.done} disabled={busy}
      onChange={()=>assist({type:'options',id:task.id,options:{...o,checklist:o.checklist.map((v,k)=>k===i?{...v,done:!v.done}:v)}})}/>{item.text}</label>)}
    <details><summary>负责人、依赖与循环</summary>
      <form onSubmit={e=>{
        e.preventDefault()
        const form=new FormData(e.currentTarget)
        const value=(k:string)=>String(form.get(k)??'').trim()
        const checklist=value('checklist').split('\n').map(s=>s.trim()).filter(Boolean)
          .map(text=>({text,done:o?.checklist.find(c=>c.text===text)?.done??false}))
        assist({type:'options',id:task.id,options:{
          owner:value('owner'),priority:value('priority') as TaskOptions['priority'],
          requires:form.getAll('requires').map(String),outcome:value('outcome'),follow:value('follow'),
          repeat:value('repeat') as TaskOptions['repeat'],days:Number(value('days')),checklist
        }})
      }}>
        <div className="pair">
          <label>负责人<input name="owner" maxLength={120} defaultValue={o?.owner}/></label>
          <label>优先级<select name="priority" defaultValue={o?.priority}><option>普通</option><option>高</option><option>低</option></select></label>
        </div>
        <label>完成条件<input name="outcome" maxLength={500} defaultValue={o?.outcome}/></label>
        <label>检查清单（每行一项）<textarea name="checklist" defaultValue={o?.checklist.map(c=>c.text).join('\n')}/></label>
        <label>等待跟进日<input name="follow" type="date" defaultValue={o?.follow}/></label>
        <details><summary>选择前置任务</summary>
          {tasks.filter(t=>t.id!==task.id).map(t=><label key={t.id}>
            <input type="checkbox" name="requires" value={t.id} defaultChecked={o?.requires.includes(t.id)}/>
            {t.project} · {t.title} · {t.due||'未定截止日'}
          </label>)}
        </details>
        <div className="pair">
          <label>生成下一期<select name="repeat" defaultValue={o?.repeat}>
            <option value="none">不循环</option>
            <option value="fixed" disabled={!task.due}>按原截止日</option>
            <option value="after">按实际完成日</option>
          </select></label>
          <label>间隔天数<input type="number" name="days" min={1} max={3650} required defaultValue={o?.days??7}/></label>
        </div>
        <p>{task.successor?'本期已生成下一期。':'标记完成时生成下一期，新一期独立排期并重置检查清单。'}</p>
        <button disabled={busy}>保存任务设置</button>
      </form>
    </details>
  </>
}

function Schedule({task,data,items,create,move}:{task:Task;data:Snapshot;items:Entry[];create:(d:Draft)=>void;move:(e:Entry,start:number,end:number)=>void}) {
  const [target,setTarget]=useState(task.due?dayKey(addDays(date(task.due),-1)):dayKey(new Date()))
  const [minutes,setMinutes]=useState(Math.min(task.minutes,60))
  const [key,select]=useState('')
  const item=items.find(e=>e.id+e.start===key)
  const slot=afternoon(data,task,target,minutes,Date.now(),item)
  return <details><summary>安排下午时间块</summary>
    <label>操作<select value={key} onChange={e=>select(e.target.value)}><option value="">新增一段</option>
      {items.map(e=><option key={e.id+e.start} value={e.id+e.start}>改期 · {stamp(e.start)}</option>)}</select></label>
    <div className="pair"><label>日期<input type="date" value={target} onChange={e=>setTarget(e.target.value)}/></label>
      <label>分钟<input type="number" value={minutes} min={1} max={300} onChange={e=>setMinutes(+e.target.value)}/></label></div>
    {slot && (!key||item)?<button onClick={()=>item?move(item,slot.start,slot.end):create(slot)}>核对 {stamp(slot.start)} – {stamp(slot.end).slice(-5)}</button>:<p>无可用安排，请调整。</p>}
  </details>
}
