import { buffer, busyEvents, dateOf, DAY, defaultCalendar, expand, keys, onDate, plus } from './time.ts'
import type { CalendarSet, Change, Draft, Entry, Library } from '../../packages/contracts/calendar.ts'

export function exact(value: object, keys: string[]) {
  if (!value || typeof value !== 'object' || Object.keys(value).length !== keys.length ||
      keys.some(key => !Object.hasOwn(value, key))) throw Error('invalid')
}

export const validDate = (key: string) => typeof key === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(key) &&
  key >= '1901-01-01' && key <= '2199-12-31' && Number.isFinite(Date.parse(key)) && plus(key,0) === key
export function validZone(zone: string) {
  if (!zone || typeof zone !== 'string') return false
  try { new Intl.DateTimeFormat('en',{timeZone:zone}); return true } catch { return false }
}
function allowed(obj: object, names: string) {
  if (!obj || typeof obj !== 'object' || Object.keys(obj).some(k => !names.split(' ').includes(k))) throw Error('invalid')
}
export function checkDraft(d: Draft) {
  allowed(d,'title start end zone reminder details rule')
  if (typeof d.title !== 'string' || !d.title.trim() || d.title.length > 120) throw Error('title')
  if (![d.start,d.end].every(t => Number.isSafeInteger(t) && t >= -2177452800000 && t < 7258118400000) ||
      d.start >= d.end) throw Error('time')
  if (!validZone(d.zone)) throw Error('zone')
  const offset = (n:number) => Number.isInteger(n) && n >= 0 && n <= 40320
  if (d.reminder !== null && !offset(d.reminder)) throw Error('invalid')
  const info = d.details
  if (info !== undefined) {
    allowed(info,'calendar mode later endZone place notes url people tags category project task file private free tentative silent buffer alarms clock')
    for (const [k,v] of Object.entries(info)) {
      if (['silent','private','later','free','tentative'].includes(k)) {
        if (typeof v !== 'boolean') throw Error('invalid')
      } else if (!['file','alarms','buffer'].includes(k) && (typeof v !== 'string' || v.length > 10000)) throw Error('invalid')
    }
    if (info.mode && !['fixed','wall','floating','allDay'].includes(info.mode)) throw Error('invalid')
    if (info.endZone && !validZone(info.endZone)) throw Error('zone')
    if (info.buffer !== undefined && (!offset(info.buffer) || info.buffer > 1440)) throw Error('invalid')
    if (info.alarms !== undefined && (!Array.isArray(info.alarms) || info.alarms.length > 8 || !info.alarms.every(offset))) throw Error('invalid')
    if (info.clock && !/^([01]\d|2[0-3]):[0-5]\d$/.test(info.clock)) throw Error('time')
    if (info.file) {
      exact(info.file,['name','content'])
      if (typeof info.file.name !== 'string' || typeof info.file.content !== 'string' ||
        !/^[A-Za-z0-9+/]+=*$/.test(info.file.content) || info.file.content.length > 1400000) throw Error('invalid')
    }
  }
  const r = d.rule
  if (r !== undefined) {
    allowed(r,'frequency interval weekdays nth lastDay leap count until include exclude')
    if (!['daily','weekly','workday','monthly','yearly','dates','lunar'].includes(r.frequency)) throw Error('rule')
    for (const n of [r.interval,r.count]) if (n !== undefined && (!Number.isInteger(n) || n < 1 || n > 10000)) throw Error('rule')
    if (r.until !== undefined && (!validDate(r.until) || r.until < dateOf(d.start,d.zone))) throw Error('rule')
    if (r.nth !== undefined && ![-1,1,2,3,4,5].includes(r.nth)) throw Error('rule')
    if (r.weekdays !== undefined && (!Array.isArray(r.weekdays) || r.weekdays.some(n => ![1,2,3,4,5,6,7].includes(n)))) throw Error('rule')
    if (r.lastDay !== undefined && typeof r.lastDay !== 'boolean') throw Error('rule')
    if (r.leap && !['same','both','regular'].includes(r.leap)) throw Error('rule')
    for (const list of [r.include,r.exclude]) if (list !== undefined &&
      (!Array.isArray(list) || list.length > 1000 || !list.every(validDate))) throw Error('rule')
  }
  d.title = d.title.trim()
}

export function unmapped(event:Entry,d:Draft) {
  return Object.entries(event.exceptions ?? {}).filter(([key,item]) => item &&
    (!d.rule || !keys(d,key,key).length)).map(([key]) => key)
}

export function validate(change: Change, events: Entry[], calendars = [defaultCalendar()], draftOnly = false) {
  if (!change || !['create', 'edit', 'remove'].includes(change.action)) throw Error('invalid')
  const target = change.action === 'create' ? [] : ['id', 'revision', ...['key','scope','detached'].filter(k => Object.hasOwn(change,k))]
  exact(change, ['action', ...target, ...(change.action === 'remove' ? [] : ['draft'])])
  if (change.action !== 'create' &&
      !events.some(item => item.id === change.id && item.revision === change.revision)) throw Error('stale')
  const writable = (d: Draft) => calendars.some(c => c.id === (d.details?.calendar ?? 'main') && !c.archived && !c.readOnly)
  if (change.action !== 'create') {
    const event = events.find(e => e.id === change.id)!
    if (!writable(event)) throw Error('denied')
    if (change.scope && !['one','future','all'].includes(change.scope)) throw Error('invalid')
    if (change.scope === 'one' || change.scope === 'future') {
      if (!event.rule || !change.key || !validDate(change.key) ||
        !keys(event,change.key,change.key).length) throw Error('stale')
    }
  }
  if (change.action === 'remove') return []
  const d = change.draft
  checkDraft(d)
  if (!writable(d)) throw Error('denied')
  if (!draftOnly && change.action === 'edit' && (!change.scope || change.scope === 'all')) {
    const orphan = unmapped(events.find(e => e.id === change.id)!,d)
    if (orphan.some(key => !['keep','cancel'].includes(change.detached?.[key] ?? ''))) throw Error('detached')
  }
  if (!draftOnly && d.rule?.frequency === 'dates' && d.rule.include?.some(key => key < dateOf(d.start,d.zone))) throw Error('rule')
  if (draftOnly || d.details?.free || !calendars.find(c => c.id === (d.details?.calendar ?? 'main'))?.busy) return []
  const one = change.action === 'edit' && change.scope === 'one'
  const to = d.rule && !one ? d.end+90*DAY : d.end
  const candidates = one ? [d] : expand([{...d,id:'preview',revision:1}],d.start,to)
  const busy = busyEvents(events.filter(e => change.action === 'create' || one || e.id !== change.id),calendars,d.start-buffer(d),to+buffer(d))
    .filter(e => !one || e.id !== change.id || e.occurrence !== change.key)
  return busy.filter(e => candidates.some(x => e.start-buffer(e) < x.end+buffer(x) && e.end+buffer(e) > x.start-buffer(x)))
}

export function fields(e: Draft): Draft {
  const { title,start,end,zone,reminder,details,rule } = e
  return {title,start,end,zone,reminder,...(details ? {details} : {}),...(rule ? {rule} : {})}
}

export function applyChange(s: Library, change: Change) {
  const previous = change.action === 'create' ? undefined : s.events.find(e => e.id === change.id)
  const id = previous?.id ?? crypto.randomUUID()
  const revision = (previous?.revision ?? 0)+1
  s.events = s.events.filter(e => e.id !== id)
  if (previous?.rule && change.action !== 'create' && change.key && (change.scope === 'one' || change.scope === 'future')) {
    const key = change.key
    const exceptions = {...previous.exceptions}
    if (change.scope === 'one') {
      if (change.action === 'remove') exceptions[key] = null
      else {
        const override = {...change.draft}
        delete override.rule
        exceptions[key] = override
      }
      s.events.push({...previous,revision,exceptions})
      return {id,revision}
    }
    const first = dateOf(previous.start,previous.zone)
    const rule = previous.rule
    const consumed = keys({...previous,rule:{...rule,include:rule.frequency === 'dates' ? rule.include : [],exclude:[]}},first,plus(key,-1)).length
    const before = Object.fromEntries(Object.entries(exceptions).filter(([k]) => k < key))
    if (consumed) s.events.push({...previous,revision,exceptions:before,rule:{
      ...rule,until:plus(key,-1),include:rule.include?.filter(k => k < key)
    }})
    if (change.action === 'remove') {
      const removed = fields(onDate(previous,key))
      s.trash.push({...removed,series:previous.series ?? id,id:crypto.randomUUID(),revision:1,
        rule:{...rule,...(rule.count ? {count:Math.max(1,rule.count-consumed)} : {}),
          include:rule.include?.filter(k => k >= key),exclude:rule.exclude?.filter(k => k >= key)},
        exceptions:Object.fromEntries(Object.entries(exceptions).filter(([k]) => k >= key))})
      return {id,revision}
    }
    const next = crypto.randomUUID()
    const moved = exceptions[key]
    const base = onDate(change.draft,key)
    const after = Object.fromEntries(Object.entries(exceptions).filter(([k]) => k > key))
    if (moved || dateOf(change.draft.start,change.draft.zone) !== key) {
      const override = {...change.draft}
      delete override.rule
      after[key] = override
    }
    s.events.push({...base,id:next,revision:1,series:previous.series ?? id,exceptions:after,
      rule:{...rule,...(rule.count ? {count: Math.max(1,rule.count-consumed)} : {}),
        include:rule.include?.filter(k => k >= key),exclude:rule.exclude?.filter(k => k >= key)}})
    return {id:next,revision:1}
  }
  if (change.action === 'remove') {
    if (previous) s.trash.push(previous)
  } else {
    const {uid,source,sequence,series} = previous ?? {} as Partial<Entry>
    const exceptions = {...previous?.exceptions}
    if (previous && change.action === 'edit') {
      for (const [key,item] of Object.entries(exceptions)) {
        if (change.draft.rule && keys(change.draft,key,key).length) continue
        if (item && change.detached?.[key] === 'keep') s.events.push({...item,id:crypto.randomUUID(),revision:1})
        delete exceptions[key]
      }
    }
    s.events.push({...change.draft,id,revision,uid,source,sequence,series,exceptions:change.draft.rule && Object.keys(exceptions).length ? exceptions : undefined})
  }
  return {id,revision}
}

export function agenda(events: Entry[], from: number, to: number) {
  return events.filter(e => e.start < to && e.end > from)
    .sort((a, b) => a.start - b.start)
    .map(event => ({ event, start: Math.max(from, event.start), end: Math.min(to, event.end) }))
}
