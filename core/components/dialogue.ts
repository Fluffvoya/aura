import { available, dateOf, deviceZone, instant, plus, weekday, wall } from './time.ts'
import type { CalendarSet, Entry, Draft } from '../../packages/contracts/calendar.ts'

// Return a proposal only. The same editor and confirmation path handle every write.
export function propose(text: string, now = Date.now(), zone = deviceZone()): Draft | undefined {
  const input = text.trim().replace(/(上午|早上|下午|晚上)(帮我)?留(一|两|半|\d+)小时/,(_,period,_ask,n) =>
    period+({上午:'9',早上:'8',下午:'2',晚上:'7'} as Record<string,string>)[period]+'点'+n+'小时').replace(/^(请|帮我|请帮我|新建|安排|添加|创建|把|将)+/,'')
  const match = input.match(/^(今天|明天|后天|\d{4}-\d\d-\d\d|下周[一二三四五六日]|每周[一二三四五六日]|每天)?\s*(上午|下午|晚上|早上)?\s*(\d{1,2})(?:(?:[:：](\d{2}))|点(半)?)(?:\s*(?:到|至|–|-)\s*(\d{1,2})(?:[:：](\d{2})|点))?\s*(.+)$/)
  if (!match) return
  const [,when,period,h,m,half,until,minute,body] = match
  const today = dateOf(now,zone)
  let day = today
  if (when === '明天' || when === '后天') day = plus(today,when === '明天' ? 1 : 2)
  else if (when?.includes('周')) {
    const delta = '一二三四五六日'.indexOf(when.at(-1)!)+1-weekday(today)
    day = plus(today,when.startsWith('下') ? delta+7 : (delta+7)%7)
  } else if (when?.includes('-')) day = when
  const pad = (n:number) => String(n).padStart(2,'0')
  const hour = (n:string) => Number(n)+(Number(n)<12 && ['下午','晚上'].includes(period) ? 12 : 0)
  const start = instant(day+'T'+pad(hour(h))+':'+(m ?? (half ? '30' : '00')),zone)
  const clean = body.replace(/提前\d+分钟提醒/,'')
  const duration = clean.match(/(?:持续|留)?(\d+|一|两|半)(小时|分钟)/)
  const count = body.match(/共(\d+)次/)
  const reminder = body.match(/提前(\d+)分钟提醒/)
  const title = body.replace(reminder?.[0] ?? '','').replace(count?.[0] ?? '','')
    .replace(/(?:持续|留)?(\d+|一|两|半)(小时|分钟)/,'').replace(/^[，,\s]+|[，,。\s]+$/g,'')
  const length = duration ? ({一:1,两:2,半:0.5} as Record<string,number>)[duration[1]] ?? Number(duration[1]) : 1
  const end = until ? instant(day+'T'+pad(hour(until))+':'+(minute ?? '00'),zone) :
    start+length*(duration?.[2] === '分钟' ? 60000 : 3600000)
  if (!title || start >= end) return
  const result: Draft = {title,start,end,zone,reminder:reminder ? Number(reminder[1]) : 10}
  if (when?.startsWith('每')) result.rule = { frequency:when === '每天' ? 'daily' : 'weekly',...(count ? {count:Number(count[1])} : {}) }
  return result
}

export function eveningPlans(events:Entry[],calendars:CalendarSet[],title:string,
  now=Date.now(),zone=deviceZone(),from='18:00',to='22:00',duration=60) {
  const today = dateOf(now,zone)
  const monday = plus(today,8-weekday(today))
  const slots = Array.from({length:7},(_,i) => {
    const key = plus(monday,i)
    return {key,items:available(events,calendars,instant(key+'T'+from,zone),instant(key+'T'+to,zone),duration)}
  })
  const choices: Draft[] = []
  for (const [i,day] of slots.entries()) {
    for (const other of slots.slice(i+2)) {
      const hit = day.items.find(a => other.items.some(b => wall(a.start,zone).slice(11)===wall(b.start,zone).slice(11)))
      if (!hit) continue
      choices.push({...hit,title,zone,reminder:10,rule:{frequency:'dates',include:[other.key]}})
      if (choices.length === 2) return choices
    }
  }
  return choices
}
