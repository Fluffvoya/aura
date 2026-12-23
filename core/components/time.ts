import { Temporal } from '@js-temporal/polyfill'
import days from 'chinese-days'
import type { Draft, Entry, Rule, CalendarSet } from '../../packages/contracts/calendar.ts'

export const DAY = 86400000
export const deviceZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const dateOf = (ms: number, zone = deviceZone()) => wall(ms, zone).slice(0,10)
export const plus = (day: string, n: number) => new Date(Date.parse(day)+n*DAY).toISOString().slice(0,10)
export const weekday = (day: string) => new Date(day).getUTCDay() || 7
export function wall(ms: number, zone: string) {
  return Temporal.Instant.fromEpochMilliseconds(ms).toZonedDateTimeISO(zone).toPlainDateTime().toString({smallestUnit:'second'})
}
export function instant(local: string, zone: string, later = false) {
  return Temporal.PlainDateTime.from(local).toZonedDateTime(zone, {
    disambiguation: later ? 'later' : 'compatible'
  }).epochMilliseconds
}
export function zoneFor(d: Draft, device = deviceZone()) {
  return ['floating','allDay'].includes(d.details?.mode ?? '') ? device : d.zone
}
export function holiday(key: string) {
  if (key < '2004-01-01' || key > '2026-12-31') return
  const info = days.getDayDetail(key)
  const name = info.name?.split(',')[1]
  return { work:info.work, name: name ? info.work ? '调班' : name : '' }
}
export function lunar(key: string) {
  if (key < '1901-01-01' || key > '2099-12-31') return
  return days.getLunarDate(key)
}
export function defaultCalendar(): CalendarSet {
  return {id:'main',name:'个人',color:'#5846cc',zone:deviceZone(),reminder:10,visible:true,busy:true,archived:false}
}

function matches(r: Rule, first: string, key: string, delta: number) {
  const every = r.interval ?? 1
  const wd = weekday(key)
  switch (r.frequency) {
    case 'dates': return !delta
    case 'workday': return holiday(key)?.work ?? wd <= 5
    case 'daily': return delta % every === 0
    case 'weekly': return Math.floor((delta + weekday(first)-1)/7) % every === 0 &&
      (r.weekdays?.length ? r.weekdays.includes(wd) : wd === weekday(first))
    case 'monthly': {
      const month = (Number(key.slice(0,4))-Number(first.slice(0,4)))*12 + Number(key.slice(5,7))-Number(first.slice(5,7))
      if (month % every) return false
      if (r.lastDay) return plus(key,1).endsWith('-01')
      if (r.nth) return wd === weekday(first) && (r.nth === -1 ?
        plus(key,7).slice(0,7) !== key.slice(0,7) : Math.ceil(Number(key.slice(8))/7) === r.nth)
      return key.slice(8) === first.slice(8)
    }
    case 'yearly': return key.slice(5) === first.slice(5) && (Number(key.slice(0,4))-Number(first.slice(0,4))) % every === 0
    case 'lunar': {
      const a = lunar(first), b = lunar(key)
      return a && b && a.lunarMon === b.lunarMon && a.lunarDay === b.lunarDay &&
        (r.leap === 'both' || (r.leap === 'regular' ? !b.isLeap : a.isLeap === b.isLeap))
    }
  }
}

// Original local dates are stable identities even when an override moves.
export function keys(d: Draft, from: string, to: string) {
  const first = dateOf(d.start,d.zone), r = d.rule
  if (!r) return first >= from && first <= to ? [first] : []
  const end = r.until && r.until < to ? r.until : to
  if (r.frequency === 'dates') {
    return [...new Set([first,...(r.include ?? [])])].sort()
      .filter(key => key >= first && key <= end && !r.exclude?.includes(key)).slice(0,r.count ?? Infinity).filter(key => key >= from)
  }
  const start = r.count || from < first ? first : from
  const result = new Set<string>()
  let count = 0
  if ((Date.parse(end)-Date.parse(start))/DAY > 74000) throw Error('range')
  for (let key = start; key <= end; key = plus(key,1)) {
    if (matches(r,first,key,(Date.parse(key)-Date.parse(first))/DAY)) {
      if (key >= from && !r.exclude?.includes(key)) result.add(key)
      if (r.count && ++count >= r.count) break
    }
  }
  for (const key of r.include ?? []) if (key >= from && key <= to && !r.exclude?.includes(key)) result.add(key)
  return [...result].sort()
}

export function onDate(d: Draft, key: string, device = deviceZone()): Draft {
  const zone = zoneFor(d,device)
  const a = wall(d.start,d.zone), b = wall(d.end,d.zone)
  const span = (Date.parse(b.slice(0,10))-Date.parse(a.slice(0,10)))/DAY
  if (d.details?.mode === 'fixed' || zone === 'UTC') {
    const shift = Date.parse(key) - Date.parse(a.slice(0,10))
    return {...d,start:d.start+shift,end:d.end+shift}
  }
  const start = instant(key+a.slice(10),zone,d.details?.later)
  const end = instant(plus(key,span)+b.slice(10),zone,d.details?.later)
  return {...d,zone,start,end:end > start ? end : start+d.end-d.start}
}

export function expand(events: Entry[], from: number, to: number, device = deviceZone()) {
  const result: Entry[] = []
  for (const e of events) {
    const emit = (d: Draft, key?: string) => {
      if (d.start < to && d.end > from) result.push({...e,...d,rule:e.rule,occurrence:key})
    }
    if (!e.rule) {
      emit(zoneFor(e,device) !== e.zone ? onDate(e,dateOf(e.start,e.zone),device) : e)
      continue
    }
    const start = dateOf(from - (e.end-e.start) - DAY,zoneFor(e,device))
    const end = dateOf(to+DAY,zoneFor(e,device))
    for (const key of keys(e,start,end)) {
      if (!Object.hasOwn(e.exceptions ?? {},key)) emit(onDate(e,key,device),key)
    }
    // Moved exceptions may enter the range from arbitrarily far outside it.
    for (const [key,override] of Object.entries(e.exceptions ?? {})) {
      if (override) emit(zoneFor(override,device) !== override.zone ?
        onDate(override,dateOf(override.start,override.zone),device) : override,key)
    }
  }
  return result.sort((a,b) => a.start-b.start)
}

export function busyEvents(events: Entry[], calendars: CalendarSet[], from: number, to: number) {
  const active = new Set(calendars.filter(c => c.busy && !c.archived).map(c => c.id))
  return expand(events,from-DAY,to+DAY)
    .filter(e => active.has(e.details?.calendar ?? 'main') && !e.details?.free)
}
export const buffer = (e: Draft) => (e.details?.buffer ?? 0)*60000
export function available(events: Entry[], calendars: CalendarSet[], from: number, to: number, minutes: number) {
  const slots: {start:number;end:number}[] = []
  const duration = minutes * 60000
  if (!Number.isFinite(duration) || duration < 60000 || to-from > 32*DAY) throw Error('range')
  let cursor = from
  function fill(stop: number) {
    while (cursor+duration <= stop && slots.length < 500) {
      slots.push({start:cursor,end:cursor+duration})
      cursor += duration
    }
  }
  for (const e of busyEvents(events,calendars,from,to).sort((a,b) => a.start-buffer(a)-b.start+buffer(b))) {
    fill(Math.min(to,e.start-buffer(e)))
    cursor = Math.max(cursor,e.end+buffer(e))
  }
  fill(to)
  return slots
}
