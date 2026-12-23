import type { Action, Assistant, Evidence, Watch } from '../../packages/contracts/assistant.ts'
import { validDate } from './calendar.ts'

export const emptyAssistant = ():Assistant => ({version:0,notes:[],texts:{},tasks:[],watches:[]})

function field(value:string, max=120) {
  if (typeof value !== 'string' || !value.trim() || value.length>max) throw Error('invalid')
  return value.trim()
}
function projects(names:string[]) {
  return [...new Set(names.map(name=>field(name,60)))]
}

export function applyAssistant(a:Assistant, action:Action, now:number, hash:string) {
  const id = crypto.randomUUID()
  switch(action.type) {
    case 'collect':
      field(action.text,100000)
      a.texts[hash] = action.text
      a.notes.unshift({id,hash,source:field(action.source,500),projects:projects(action.projects),captured:now})
      break
    case 'file': case 'erase': {
      const note = a.notes.find(n=>n.id===action.id)
      if (!note) throw Error('stale')
      if (action.type==='file') note.projects = projects(action.projects)
      else {
        a.notes = a.notes.filter(n=>n!==note)
        if (!a.notes.some(n=>n.hash===note.hash)) delete a.texts[note.hash]
        a.watches = a.watches.filter(w=>w.note!==note.id)
        for (const task of a.tasks) if (task.note===note.id) task.note=''
      }
      break
    }
    case 'task': {
      const {note,title,project,due,minutes} = action.task
      if (note && !a.notes.some(n=>n.id===note && n.projects.includes(project))) throw Error('invalid')
      if ((due!=='' && !validDate(due)) || !Number.isInteger(minutes) || minutes<1 || minutes>100000) throw Error('invalid')
      a.tasks.unshift({id,title:field(title),project:field(project,60),due,note,minutes,status:'待办'})
      break
    }
    case 'status': {
      const task = a.tasks.find(t=>t.id===action.id)
      if (!task || !['待办','进行中','等待','完成','取消'].includes(action.status)) throw Error('invalid')
      task.status = action.status
      break
    }
    case 'watch': {
      const {hour,note} = action
      const url = new URL(field(action.url,2048))
      if (url.protocol!=='https:' || url.username || url.password || url.hash ||
        !Number.isInteger(hour) || hour<0 || hour>23 || !a.notes.some(n=>n.id===note)) throw Error('invalid')
      if (a.watches.some(w=>w.note===note && w.url===url.href)) throw Error('invalid')
      a.watches.unshift({id,note,url:url.href,hour,enabled:true,revision:0,next:now,failures:0,changes:[]})
      break
    }
    case 'enable': {
      const watch = a.watches.find(w=>w.id===action.id)
      if (!watch || typeof action.enabled!=='boolean') throw Error('invalid')
      watch.enabled = action.enabled
      watch.revision++
      watch.next = now
      break
    }
    default: throw Error('invalid')
  }
  a.version++
}

// Require an explicit year and a single unambiguous deadline.
export function deadline(text:string, at:number):Evidence|undefined {
  const hits = new Map<string,Evidence>()
  for (const line of text.normalize('NFKC').split(/[\n。；;]+/)) {
    for (const m of line.matchAll(/(?:截止|截至)[^0-9]{0,16}(\d{4})\s*[年./-]\s*(\d{1,2})\s*[月./-]\s*(\d{1,2})(?!\d)/g)) {
      const date = m[1]+'-'+m[2].padStart(2,'0')+'-'+m[3].padStart(2,'0')
      if (validDate(date)) hits.set(date,{date,at,quote:line.slice(Math.max(0,m.index-60),m.index+100).trim()})
    }
  }
  if (hits.size===1) return [...hits.values()][0]
}

export function recordCheck(w:Watch, result:Evidence|undefined, now:number) {
  w.checked = now
  w.revision++
  if (!result) {
    w.next = now + [15,60,360][Math.min(w.failures++,2)]*60000
    return
  }
  if (w.baseline && w.baseline.date!==result.date) w.changes.unshift({before:w.baseline,after:result})
  w.baseline = result
  w.failures = 0
  const next = new Date(now)
  next.setHours(w.hour,0,0,0)
  if (+next<=now) next.setDate(next.getDate()+1)
  w.next = +next
}
