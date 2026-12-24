import type {Snapshot} from '../../packages/contracts/calendar.ts'
import type {ChatTool} from '../../packages/contracts/mind.ts'
import {dateOf,deviceZone,expand,instant,plus,wall} from './time.ts'

export function localResults(s:Snapshot,q:Extract<ChatTool,{date:string}>) {
  const until=q.date?plus(q.date,q.days):''
  if (q.kind==='tasks') return s.assistant.tasks.filter(t=>!['完成','取消'].includes(t.status)&&
    (!q.date||t.due>=q.date&&t.due<until)).map(t=>[t.due||'未设期限',t.title,t.status].join(' · '))
  const zone=deviceZone()
  const ids=new Set(s.calendars.filter(c=>c.visible&&!c.archived).map(c=>c.id))
  return expand(s.events,instant(q.date+'T00:00',zone),instant(until+'T00:00',zone))
    .filter(e=>ids.has(e.details?.calendar??'main'))
    .map(e=>wall(e.start,zone).slice(0,16).replace('T',' ')+' · '+(e.details?.private?'私密日程':e.title))
}

export function dueAlarms(s:Snapshot,now:number) {
  if (s.toolsPaused) return []
  return Object.entries(s.deliveries).flatMap(([id,d])=>{
    if (d.muted||d.at===null||d.at>now||now-d.at>3600000||!['due','denied'].includes(d.state)) return []
    const event=s.events.find(e=>e.id===(d.eventId??id)&&e.revision===d.revision)
    if (!event) return []
    const start=d.start??event.start
    const item=event.rule?expand([event],start,start+1).find(e=>e.start===start):event
    if (!item) return []
    return [{id,at:d.at,start,title:item.details?.private?'私密日程':item.title}]
  }).sort((a,b)=>a.at-b.at)
}

export function dueTasks(s:Snapshot,now:number) {
  const hour=new Date(now).getHours(),today=dateOf(now)
  if (s.toolsPaused||hour<9||hour>=21||now<s.mind.quietUntil) return []
  return s.assistant.tasks.filter(t=>!['完成','取消'].includes(t.status)&&
    ((t.due&&t.due<=today)||(t.status==='等待'&&t.options?.follow&&t.options.follow<=today)))
}
