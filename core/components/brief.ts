import type { Assistant, Brief } from '../../packages/contracts/assistant.ts'

export function nextBrief(now:number,day:number,hour:number) {
  if (!Number.isInteger(day)||day<0||day>6||!Number.isInteger(hour)||hour<0||hour>23) throw Error('invalid')
  const next = new Date(now)
  next.setDate(next.getDate()+(day-next.getDay()+7)%7)
  next.setHours(hour,0,0,0)
  if (+next<=now) next.setDate(next.getDate()+7)
  return +next
}

// Keep references only. A removed source must disappear from earlier reports too.
export function generateBrief(a:Assistant,now:number) {
  const plan = a.digest
  if (!plan || plan.next>now) return
  const last = a.briefs?.[0]
  const monday = new Date(plan.next)
  monday.setDate(monday.getDate()-(monday.getDay()+6)%7)
  monday.setHours(0,0,0,0)
  const from = last?.generated ?? +monday
  const brief:Brief = {
    planned:plan.next,generated:now,from,read:false,
    tasks:a.tasks.filter(t=>!['完成','取消'].includes(t.status)).map(t=>t.id),
    gaps:a.watches.filter(w=>w.enabled && (w.failures || !w.baseline || w.next<=now)).map(w=>w.id),
    changes:a.watches.map(w=>{
      const total=w.changes.length
      const cursor=last?.changes.find(c=>c.watch===w.id)
      const count=cursor?total-cursor.total:w.changes.filter(c=>c.after.at>=from).length
      return {watch:w.id,count,total}
    })
  }
  a.briefs=[brief,...(a.briefs??[])].slice(0,12)
  plan.next=nextBrief(now,plan.day,plan.hour)
  a.version++
}

export function forgetSource(a:Assistant,id:string) {
  a.notes=a.notes.filter(n=>n.id!==id)
  a.watches=a.watches.filter(w=>w.note!==id)
  for (const t of a.tasks) if (t.note===id) t.note=''
  for (const hash of Object.keys(a.texts)) if (!a.notes.some(n=>n.hash===hash)) delete a.texts[hash]
  const keep=new Set(a.watches.map(w=>w.id))
  for (const b of a.briefs??[]) {
    b.changes=b.changes.filter(c=>keep.has(c.watch))
    b.gaps=b.gaps.filter(key=>keep.has(key))
  }
}
