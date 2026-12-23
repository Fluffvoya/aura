import type { Assistant, Evidence } from '../../packages/contracts/assistant.ts'
import { validateTasks } from '../components/tasks.ts'
import { validDate } from '../components/calendar.ts'
import { forgetSource, nextBrief } from '../components/brief.ts'

export async function textHash(text:string) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')
}

function requireValid(value:unknown) {
  if (!value) throw Error('invalid')
}
const label=(v:string,max=120)=>typeof v==='string' && v.trim() && v.length<=max
const integer=(n:number)=>Number.isSafeInteger(n)&&n>=0
const time=(n:number)=>integer(n)&&n<=8640000000000000
const uuid=(v:string)=>typeof v==='string' && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(v)
function evidence(e:Evidence) {
  requireValid(validDate(e.date)&&label(e.quote,200)&&time(e.at))
}

export async function validateAssistant(a:Assistant) {
  requireValid([a.notes,a.tasks,a.watches,a.erased??[],a.briefs??[]].every(Array.isArray))
  requireValid(integer(a.version)&&a.texts && typeof a.texts==='object'&&!Array.isArray(a.texts))
  const all=[...a.notes,...a.tasks,...a.watches].map(x=>x.id)
  requireValid(all.every(uuid)&&new Set(all).size===all.length && (a.erased??[]).every(uuid))
  const notes=new Set(a.notes.map(n=>n.id))
  const tasks=new Set(a.tasks.map(t=>t.id))
  const watches=new Map(a.watches.map(w=>[w.id,w]))
  const hashes=new Set(a.notes.map(n=>n.hash))
  requireValid(hashes.size===Object.keys(a.texts).length)
  for (const hash of hashes) {
    requireValid(typeof hash==='string' && label(a.texts[hash],100000) && hash===await textHash(a.texts[hash]))
  }
  for (const n of a.notes) {
    requireValid(label(n.source,500)&&time(n.captured)&&Array.isArray(n.projects)&&n.projects.every(p=>label(p,60)))
  }
  for (const t of a.tasks) {
    requireValid(label(t.title)&&label(t.project,60)&&(t.note===''||notes.has(t.note))&&
      (t.due===''||validDate(t.due))&&integer(t.minutes)&&t.minutes>0&&t.minutes<=100000&&
      ['待办','进行中','等待','完成','取消'].includes(t.status))
  }
  validateTasks(a.tasks)
  for (const w of a.watches) {
    const url=new URL(w.url)
    requireValid(notes.has(w.note)&&label(w.url,8192)&&url.protocol==='https:'&&!url.username&&!url.password&&!url.hash)
    requireValid(integer(w.hour)&&w.hour<24&&integer(w.failures)&&time(w.next)&&
      (w.checked===undefined||time(w.checked))&&Array.isArray(w.changes))
    requireValid((w.stopTask===undefined||a.tasks.some(t=>t.id===w.stopTask&&t.note===w.note)) &&
      (w.resumed===undefined||time(w.resumed)) && (w.seen===undefined||(integer(w.seen)&&w.seen<=w.changes.length)))
    if (w.baseline!==undefined) evidence(w.baseline)
    for (const c of w.changes) { evidence(c.before); evidence(c.after) }
    w.enabled=false
    w.revision=0
  }
  if (a.digest!==undefined) {
    nextBrief(0,a.digest.day,a.digest.hour)
    requireValid(time(a.digest.next))
  }
  requireValid((a.briefs?.length??0)<=12)
  for (const b of a.briefs??[]) {
    requireValid(time(b.generated)&&time(b.planned)&&time(b.from)&&typeof b.read==='boolean'&&
      Array.isArray(b.tasks)&&b.tasks.every(id=>tasks.has(id))&&Array.isArray(b.gaps)&&
      b.gaps.every(id=>watches.has(id))&&Array.isArray(b.changes))
    for (const c of b.changes) {
      requireValid(integer(c.count)&&integer(c.total)&&c.count<=c.total&&c.total<=watches.get(c.watch)!.changes.length)
    }
  }
}

export function restoreAssistant(input:Assistant,current:Assistant) {
  const a=structuredClone(input)
  a.erased=[...new Set([...(current.erased??[]),...(a.erased??[])])]
  const erased=new Set(a.erased)
  for (const n of a.notes) if (erased.has(n.id)) forgetSource(a,n.id)
  a.version=current.version+1
  for (const w of a.watches) {
    w.enabled=false
    w.revision=a.version
  }
  return a
}
