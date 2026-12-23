import ICAL from 'ical.js'
import { checkDraft, validZone } from './calendar.ts'
import { dateOf, deviceZone, instant, onDate, wall, weekday } from './time.ts'
import type { Entry, Draft, Rule } from '../../packages/contracts/calendar.ts'

const weekdays = ['','MO','TU','WE','TH','FR','SA','SU']
const value = (c: ICAL.Component, name: string) => String(c.getFirstPropertyValue(name) ?? '')
const lines = (c: ICAL.Component,name: string) => c.getAllProperties(name)
function readTime(p: ICAL.Property, raw: string, fallback: string) {
  const zone = raw.endsWith('Z') ? 'UTC' : String(p.getParameter('tzid') ?? fallback)
  if (!validZone(zone)) throw Error('未知时区')
  return { zone, ms:instant(raw.replace(/Z$/,''),zone) }
}
function readDraft(c: ICAL.Component, calendar: string, fallback?: Draft): Draft {
  const start = c.getFirstProperty('dtstart')
  if (!start) throw Error('缺少开始时间')
  const raw = value(c,'dtstart')
  const {ms,zone} = readTime(start,raw,fallback?.zone ?? deviceZone())
  const end = c.getFirstProperty('dtend')
  const duration = value(c,'duration')
  const allDay = start.type === 'date'
  if (!end && !duration && !fallback && !allDay) throw Error('缺少结束时间或时长')
  const alarm = c.getAllSubcomponents('valarm').map(a => value(a,'trigger')).filter(t => /^-?P/.test(t))
    .map(t => -ICAL.Duration.fromString(t).toSeconds()/60).filter(n => n >= 0)
  const draft: Draft = {
    title:value(c,'summary') || fallback?.title || '未命名日程', start:ms,zone,
    end:end ? readTime(end,value(c,'dtend'),zone).ms : duration ? ms+ICAL.Duration.fromString(duration).toSeconds()*1000 :
      fallback ? ms+fallback.end-fallback.start : allDay ? instant(new Date(Date.parse(raw)+86400000).toISOString().slice(0,10),zone) : ms+3600000,
    reminder:alarm[0] ?? fallback?.reminder ?? null,
    details:{calendar,mode:allDay ? 'allDay' : raw.endsWith('Z') ? 'fixed' : start.getParameter('tzid') ? 'wall' : 'floating',
      place:value(c,'location'),notes:value(c,'description'),free:value(c,'transp') === 'TRANSPARENT',
      private:value(c,'class') === 'PRIVATE', tentative:value(c,'status') === 'TENTATIVE',alarms:alarm.slice(1)}
  }
  checkDraft(draft)
  return draft
}
function parseRule(c: ICAL.Component,d: Draft) {
  const rule = value(c,'rrule')
  if (!rule && !lines(c,'rdate').length) {
    if (lines(c,'exdate').length) throw Error('排除日缺少重复规则')
    return
  }
  if (lines(c,'rrule').length > 1 || lines(c,'exrule').length) throw Error('多条重复规则')
  const parts = new Map(rule.split(';').filter(Boolean).map(pair => pair.split('=') as [string,string]))
  const freq = (parts.get('FREQ') ?? 'DATES').toLowerCase()
  const fail = () => { throw Error('暂不支持的重复规则') }
  if (!['daily','weekly','monthly','yearly','dates'].includes(freq)) fail()
  for (const k of parts.keys()) if (!['FREQ','BYDAY','BYMONTHDAY','INTERVAL','COUNT','UNTIL','WKST'].includes(k)) fail()
  if (parts.has('WKST') && parts.get('WKST') !== 'MO') fail()
  const r: Rule = {frequency:freq as Rule['frequency']}
  if (parts.has('INTERVAL')) r.interval = Number(parts.get('INTERVAL'))
  if (parts.has('COUNT')) r.count = Number(parts.get('COUNT'))
  const until = parts.get('UNTIL')
  if (until) {
    const iso = until.replace(/^(\d{4})(\d\d)(\d\d)(?:T(\d\d)(\d\d)(\d\d))?Z?$/,(_,y,m,day,h,min,sec) =>
      y+'-'+m+'-'+day+(h ? 'T'+h+':'+min+':'+sec : ''))
    r.until = until.endsWith('Z') ? dateOf(instant(iso,'UTC'),d.zone) : iso.slice(0,10)
  }
  const by = parts.get('BYDAY')
  if (by) {
    if (freq === 'weekly') r.weekdays = by.split(',').map(w => weekdays.indexOf(w))
    else if (freq === 'monthly' && /^(-1|[1-5])\w\w$/.test(by) && weekdays[weekday(dateOf(d.start,d.zone))] === by.slice(-2)) r.nth = Number(by.slice(0,-2))
    else fail()
  }
  if (parts.has('BYMONTHDAY')) {
    if (freq !== 'monthly' || by) fail()
    if (parts.get('BYMONTHDAY') === '-1') r.lastDay = true
    else if (Number(parts.get('BYMONTHDAY')) !== Number(dateOf(d.start,d.zone).slice(8))) fail()
  }
  const dates = (name: string) => lines(c,name).flatMap(p => p.getValues().map(v => dateOf(readTime(p,String(v),d.zone).ms,d.zone)))
  r.include = dates('rdate')
  r.exclude = dates('exdate')
  return r
}

export function importICS(text: string, source: string, calendar: string, existing: Entry[]) {
  if (!source.trim() || source.length > 120 || new TextEncoder().encode(text).length > 2000000 ||
      (text.match(/^BEGIN:/gmi)?.length ?? 0) > 2000) throw Error('invalid')
  const root = new ICAL.Component(ICAL.parse(text))
  if (root.name !== 'vcalendar') throw Error('invalid')
  if (root.getAllSubcomponents('vevent').length > 500 ||
      root.getAllSubcomponents('vevent').filter(c => c.hasProperty('rrule')).length > 50) throw Error('range')
  const groups = new Map<string,ICAL.Component[]>()
  for (const c of root.getAllSubcomponents('vevent')) {
    const uid = value(c,'uid')
    if (!uid || uid.length > 500 || /[\r\n]/.test(uid)) throw Error('invalid')
    if (!groups.has(uid)) groups.set(uid,[])
    groups.get(uid)!.push(c)
  }
  const changes: Entry[] = [], warnings: string[] = []
  let added = 0, updated = 0, skipped = 0, conflicts = 0
  for (const [uid,components] of groups) {
    try {
      const old = existing.find(e => e.source === source && e.uid === uid)
      const masters = components.filter(c => !c.hasProperty('recurrence-id'))
      const master = masters[0]
      if (components.some(c => c.hasProperty('exrule') || c.getAllProperties('rrule').length > 1 ||
        (c.hasProperty('recurrence-id') && c.hasProperty('rrule')))) throw Error('不支持的重复组合')
      if (masters.length > 1 || (!master && !old)) throw Error('主事件不唯一或缺失')
      if (components.some(c => c.hasProperty('attach') || c.getFirstProperty('recurrence-id')?.getParameter('range'))) throw Error('附件或范围例外')
      if (master && value(master,'status') === 'CANCELLED') throw Error('整组取消需要手动处理')
      const sequence = Math.max(...components.map(c => Number(value(c,'sequence') || 0)))
      if (!Number.isSafeInteger(sequence) || sequence < 0) throw Error('版本无效')
      const d = master ? readDraft(master,calendar) : old!
      const event: Entry = {...d,uid,source,sequence,id:old?.id ?? crypto.randomUUID(),revision:old?.revision ?? 1,
        rule:master ? parseRule(master,d) : old?.rule,exceptions:master ? {} : {...old?.exceptions}}
      const {id,revision,uid:_,source:__,sequence:___,exceptions,...draft} = event
      checkDraft(draft)
      for (const item of components) {
        const p = item.getFirstProperty('recurrence-id')
        if (!p) continue
        if (!event.rule) throw Error('例外缺少重复规则')
        const key = dateOf(readTime(p,value(item,'recurrence-id'),d.zone).ms,d.zone)
        if (Object.hasOwn(event.exceptions!,key) && master) throw Error('实例标识重复')
        event.exceptions![key] = value(item,'status') === 'CANCELLED' ? null : readDraft(item,calendar,d)
      }
      if (old && JSON.stringify(old) === JSON.stringify(event)) { skipped++; continue }
      if (old && sequence <= (old.sequence ?? 0)) { conflicts++; continue }
      if (old) { updated++; event.revision++ } else added++
      changes.push(event)
    } catch (error) {
      warnings.push(uid+' · '+(error instanceof Error ? error.message : '无法读取'))
      skipped++
    }
  }
  return {changes,added,updated,skipped,conflicts,warnings}
}

const escapeText = (s: string) => s.replaceAll('\\','\\\\').replace(/\r?\n|\r/g,'\\n').replace(/[,;]/g,'\\$&')
function stamp(name: string, d: Draft, ms: number) {
  const mode = d.details?.mode
  const z = mode === 'fixed' ? 'UTC' : d.zone
  const raw = wall(ms,z).replace(/[-:]/g,'')
  if (mode === 'allDay') return name+';VALUE=DATE:'+raw.slice(0,8)
  if (mode === 'floating') return name+':'+raw
  return z === 'UTC' ? name+':'+raw+'Z' : name+';TZID='+z+':'+raw
}
function fold(line: string) {
  let size = 0, result = ''
  for (const c of line) {
    const bytes = new TextEncoder().encode(c).length
    if (size+bytes > 75) { result += '\r\n '; size = 1 }
    result += c
    size += bytes
  }
  return result
}
export function exportICS(events: Entry[]) {
  const out = ['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Aura//Calendar//ZH','CALSCALE:GREGORIAN']
  for (const e of events) {
    const r = e.rule
    if (r && ['workday','lunar'].includes(r.frequency)) throw Error('unsupported')
    function begin(d: Draft) {
      out.push('BEGIN:VEVENT','UID:'+escapeText(e.uid ?? e.id+'@aura.local'),'SEQUENCE:'+Math.max(e.revision,e.sequence ?? 0),
        'DTSTAMP:'+new Date().toISOString().replace(/[-:]/g,'').slice(0,15)+'Z',
        'SUMMARY:'+escapeText(d.details?.private ? '忙碌' : d.title),stamp('DTSTART',d,d.start),stamp('DTEND',d,d.end))
      if (d.details?.place && !d.details.private) out.push('LOCATION:'+escapeText(d.details.place))
      if (d.details?.free) out.push('TRANSP:TRANSPARENT')
      if (d.details?.private) out.push('CLASS:PRIVATE')
      if (d.details?.tentative) out.push('STATUS:TENTATIVE')
      for (const n of [d.reminder,...(d.details?.alarms ?? [])]) if (n !== null)
        out.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:Reminder','TRIGGER:-PT'+n+'M','END:VALARM')
    }
    begin(e)
    if (r) {
      if (r.frequency !== 'dates') {
        const parts = ['FREQ='+r.frequency.toUpperCase()]
        if (r.interval) parts.push('INTERVAL='+r.interval)
        if (r.weekdays?.length) parts.push('BYDAY='+r.weekdays.map(i => weekdays[i]).join(','))
        if (r.nth) parts.push('BYDAY='+r.nth+weekdays[weekday(dateOf(e.start,e.zone))])
        if (r.lastDay) parts.push('BYMONTHDAY=-1')
        if (r.until) parts.push('UNTIL='+(e.details?.mode === 'allDay' ? r.until.replaceAll('-','') :
          e.details?.mode === 'floating' ? r.until.replaceAll('-','')+'T235959' :
          wall(instant(r.until+'T23:59:59',e.zone),'UTC').replace(/[-:]/g,'')+'Z'))
        else if (r.count) parts.push('COUNT='+r.count)
        out.push('RRULE:'+parts.join(';'))
      }
      for (const key of r.include ?? []) out.push(stamp('RDATE',e,onDate(e,key).start))
      for (const key of new Set([...(r.exclude ?? []),...Object.entries(e.exceptions ?? {}).filter(([,v]) => !v).map(([k]) => k)]))
        out.push(stamp('EXDATE',e,onDate(e,key).start))
    }
    out.push('END:VEVENT')
    for (const [key,v] of Object.entries(e.exceptions ?? {})) if (v) {
      begin(v)
      out.push(stamp('RECURRENCE-ID',e,onDate(e,key).start),'END:VEVENT')
    }
  }
  return [...out,'END:VCALENDAR',''].map(fold).join('\r\n')
}
