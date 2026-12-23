import type { Task } from '../../packages/contracts/assistant.ts'
import { validDate } from './calendar.ts'
import { dateOf, plus } from './time.ts'

export function validateTasks(tasks:Task[]) {
  const remaining=new Map(tasks.map(t=>[t.id,t.options?.requires.length??0]))
  const children=new Map<string,string[]>()
  for (const t of tasks) {
    if (t.successor!==undefined && (!remaining.has(t.successor)||t.successor===t.id)) throw Error('invalid')
    const o=t.options
    if (o===undefined) continue
    if (typeof o.owner!=='string'||o.owner.length>120||typeof o.outcome!=='string'||o.outcome.length>500||
      !['普通','高','低'].includes(o.priority)||!['none','fixed','after'].includes(o.repeat)||
      !Number.isInteger(o.days)||o.days<1||o.days>3650||(o.repeat==='fixed'&&!t.due)||
      (o.follow!==''&&!validDate(o.follow))||!Array.isArray(o.checklist)||o.checklist.length>100||
      !o.checklist.every(c=>typeof c.text==='string'&&c.text.trim()&&c.text.length<=200&&typeof c.done==='boolean')||
      !Array.isArray(o.requires)||new Set(o.requires).size!==o.requires.length) throw Error('invalid')
    for (const id of o.requires) {
      if (!remaining.has(id)) throw Error('invalid')
      if (!children.has(id)) children.set(id,[])
      children.get(id)!.push(t.id)
    }
  }
  const ready=tasks.filter(t=>remaining.get(t.id)===0).map(t=>t.id)
  for (const id of ready) for (const child of children.get(id)??[]) {
    const count=remaining.get(child)!-1
    remaining.set(child,count)
    if (!count) ready.push(child)
  }
  if (ready.length!==tasks.length) throw Error('cycle')
}

export function repeatTask(tasks:Task[],task:Task,now:number) {
  const o=task.options
  if (!o || o.repeat==='none' || task.successor) return
  const due=plus(o.repeat==='fixed'?task.due:dateOf(now),o.days)
  if (!validDate(due)) throw Error('range')
  const next=structuredClone(task)
  next.id=crypto.randomUUID()
  next.status='待办'
  next.due=due
  next.options!.follow=''
  for (const item of next.options!.checklist) item.done=false
  task.successor=next.id
  tasks.unshift(next)
}
