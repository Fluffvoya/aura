import type { Task } from '../../packages/contracts/assistant.ts'
import type { Entry, Library } from '../../packages/contracts/calendar.ts'
import { available, DAY, expand, deviceZone } from './time.ts'

export function blocks(data:Library,task:Task,now:number) {
  const active = new Set(data.calendars.filter(c=>!c.archived).map(c=>c.id))
  const entries = data.events.filter(e=>e.details?.task===task.id ||
    Object.values(e.exceptions??{}).some(x=>x?.details?.task===task.id))
  const items = expand(entries.filter(e=>!e.rule),-2177452800000,7258118400000)
    .concat(expand(entries.filter(e=>e.rule),now-90*DAY,now+365*DAY))
    .filter(e=>e.details?.task===task.id && active.has(e.details.calendar??'main'))
    .sort((a,b)=>a.start-b.start)
  return {items,minutes:items.reduce((n,e)=>n+(e.end-e.start)/60000,0)}
}

export function afternoon(data:Library,task:Task,date:string,minutes:number,now:number,move?:Entry) {
  const from = Math.max(+new Date(date+'T13:00'),Math.ceil(now/60000)*60000)
  const to = +new Date(date+'T18:00')
  if (!(to>from) || !Number.isInteger(minutes) || minutes<1) return
  const events = data.events.filter(e=>e.id!==move?.id || e.rule)
  const slot = available(events,data.calendars,from,to,minutes)[0]
  if (!slot) return
  return {...slot,title:task.title,zone:deviceZone(),reminder:10,details:{task:task.id,project:task.project,calendar:'main'}}
}
