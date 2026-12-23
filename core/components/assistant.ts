import type { Action, Assistant, Evidence, Watch } from '../../packages/contracts/assistant.ts'
import { forgetSource, nextBrief } from './brief.ts'
import { repeatTask, validateTasks } from './tasks.ts'
import { validDate } from './calendar.ts'

export const emptyAssistant = ():Assistant => ({version:0,notes:[],texts:{},tasks:[],watches:[]})

function field(value:string, max=120) {
  if (typeof value !== 'string' || !value.trim() || value.length>max) throw Error('invalid')
  return value.trim()
}
function projects(names:string[]) {
  return [...new Set(names.map(name=>field(name,60)))]
}

export function watchURL(input:string) {
  try {
    const url=new URL(field(input,2048))
    if (url.protocol!=='https:' || url.username || url.password || url.hash || url.href.length>8192) throw Error()
    return url.href
  } catch { throw Error('invalid') }
}

export function applyAssistant(a:Assistant, action:Action, now:number, hash:string) {
  const id = crypto.randomUUID()
  switch(action.type) {
    case 'digest': {
      const {day,hour,enabled}=action
      if (typeof enabled!=='boolean') throw Error('invalid')
      if (enabled) a.digest={day,hour,next:nextBrief(now,day,hour)}
      else delete a.digest
      break
    }
    case 'read': {
      const brief=a.briefs?.find(b=>b.planned===action.planned)
      if (!brief) throw Error('stale')
      brief.read=true
      break
    }
    case 'options': {
      const task=a.tasks.find(t=>t.id===action.id)
      if (!task || !action.options) throw Error('invalid')
      task.options=action.options
      validateTasks(a.tasks)
      break
    }
    case 'due': {
      const task=a.tasks.find(t=>t.id===action.id)
      if (!task || (action.due!==''&&!validDate(action.due))) throw Error('invalid')
      if (!action.due && task.options?.repeat==='fixed') throw Error('invalid')
      task.due=action.due
      break
    }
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
        a.erased??=[]
        a.erased.push(note.id)
        forgetSource(a,note.id)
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
      if (task.status!=='完成' && action.status==='完成') repeatTask(a.tasks,task,now)
      task.status = action.status
      if (task.status==='完成') for (const w of a.watches) {
        if (w.enabled && w.stopTask===task.id) {
          w.enabled=false
          w.revision++
          w.seen=w.changes.length
        }
      }
      break
    }
    case 'watch': {
      const {hour,note} = action
      const url = watchURL(action.url)
      if (!Number.isInteger(hour) || hour<0 || hour>23 || !a.notes.some(n=>n.id===note)) throw Error('invalid')
      if (a.watches.some(w=>w.note===note && w.url===url)) throw Error('invalid')
      const stopTask=action.stopTask
      if (stopTask!==undefined && !a.tasks.some(t=>t.id===stopTask && t.note===note && !['完成','取消'].includes(t.status))) throw Error('invalid')
      a.watches.unshift({id,note,url,hour,stopTask,enabled:true,revision:0,next:now,failures:0,changes:[]})
      break
    }
    case 'ack': {
      const w=a.watches.find(w=>w.id===action.id)
      if (!w) throw Error('stale')
      w.seen=w.changes.length
      break
    }
    case 'enable': {
      const watch = a.watches.find(w=>w.id===action.id)
      if (!watch || typeof action.enabled!=='boolean') throw Error('invalid')
      if (action.enabled) {
        if (a.tasks.some(t=>t.id===watch.stopTask && t.status==='完成')) throw Error('invalid')
        watch.resumed=now
      }
      watch.seen=watch.changes.length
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
