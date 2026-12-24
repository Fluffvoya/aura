import type {Snapshot,Management,Profile} from '../contracts/calendar.ts'
import type {Turn} from '../contracts/mind.ts'
import {localResults,dueAlarms,dueTasks} from '../../core/components/chat.ts'
import {local,dayKey} from './util.ts'
import {useMemo,useState} from 'react'

const stamp=(at:number)=>local(at).replace('T',' ')
export function ToolCard({turn,data,busy,save,cancel}:{turn:Turn;data:Snapshot;busy:boolean;save:()=>void;cancel:()=>void}) {
  const tool=turn.tool
  const rows=useMemo(()=>tool && 'date' in tool?localResults(data,tool):[],[tool,data])
  if (!tool) return null
  if ('date' in tool) {
    return <section className="chat-tool">
      <small>本机实时结果 · {tool.date?tool.date+(tool.days>1?' 起 '+tool.days+' 天':''):'全部'} · {rows.length} 项</small>
      {!rows.length?'没有符合条件的记录。':rows.map((r,i)=><div key={i}>{r}</div>)}
    </section>
  }
  const d=tool.kind==='schedule'?tool.draft:undefined
  return <section className="chat-tool">
    {d && <><strong>{d.title}</strong>
      <div>{stamp(d.start)} – {stamp(d.end)}</div>
      <small>{data.calendars.find(c=>c.id===d.details?.calendar)?.name} · {d.reminder===null?'无提醒':
        '提醒 '+stamp(d.start-d.reminder*60000)+(data.toolsPaused?' · 自动运行已暂停':' · 需保持页面运行')}</small></>}
    {tool.kind==='task'&&<><strong>{tool.task.title}</strong>
      <div>{tool.task.project} · {tool.task.minutes} 分钟 · {tool.task.due?'截止 '+tool.task.due:'未设截止日'}</div></>}
    {turn.resolution?<strong>{turn.resolution==='saved'?'已保存':'已取消'}</strong>:
      <div className="actions"><button className="primary" disabled={busy} onClick={save}>确认保存</button>
        <button disabled={busy} onClick={cancel}>取消</button></div>}
  </section>
}

export function Notices({data,busy,manage,profile,open}:{data:Snapshot;busy:boolean;manage:(a:Management)=>void;profile:Profile;open:()=>void}) {
  const key='aura-task-quiet-'+profile
  const [quiet,silence]=useState(()=>localStorage.getItem(key))
  const today=dayKey(new Date())
  const [alarm,...others]=dueAlarms(data,Date.now())
  if (alarm) return <section className="chat-tool" role="status">
    <strong>日程提醒 · {alarm.title}</strong>
    <div>{stamp(alarm.start)} 开始{others.length?' · 另有 '+others.length+' 条提醒':''}</div>
    <div className="actions">{[10,0].map(minutes=><button key={minutes} disabled={busy}
      onClick={()=>manage({type:'alarm',id:alarm.id,minutes})}>{minutes?'稍后 10 分钟':'知道了'}</button>)}</div>
  </section>
  const tasks=dueTasks(data,Date.now())
  if (!tasks.length||quiet===today) return null
  return <section className="chat-tool" role="status">
    <div>有 {tasks.length} 项待办已到截止或跟进日期。要看看「{tasks[0].title}」吗？</div>
    <div className="actions"><button disabled={busy} onClick={open}>查看待办</button>
      <button onClick={()=>{silence(today);localStorage.setItem(key,today)}}>今天不再提示</button></div>
  </section>
}
