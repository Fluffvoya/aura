import type {ChatTool} from '../../packages/contracts/mind.ts'
import type {Snapshot} from '../../packages/contracts/calendar.ts'
import {checkDraft,validDate} from '../components/calendar.ts'
import {deviceZone,instant,wall,plus,dateOf,weekday} from '../components/time.ts'

type Access=Pick<Snapshot,'desktop'|'toolsPaused'|'allowed'|'calendars'>
const writable=(s:Access)=>s.calendars.find(c=>!c.archived&&!c.readOnly&&c.id==='main') ??
  s.calendars.find(c=>!c.archived&&!c.readOnly)

export function capabilities(s:Access,now:number,greet:boolean) {
  return [
    '设备时间 '+wall(now,deviceZone())+' '+deviceZone()+'，明天 '+plus(dateOf(now),1)+'。',
    '你可以调用本地工具。用户问你能否主动聊天时，说明当前能主动触发哪些消息和限制。即使历史回复曾说做不到，也以当前能力为准。明确要求安排、提醒或查询时直接调用，无需让用户换页面。缺少必要时间或事项时先问清。每轮只调用一个工具。',
    '写入必须由用户点击确认。禁止声称已保存、已设置或保证提醒送达。查询结果只在本机展示，你看不到内容，不能猜测。不能修改或删除已有记录，不能直接修改记忆。',
    writable(s)?'可创建日程及提醒。':'没有可写日历，不能创建日程。',
    '可查询日程、查询未完成任务、创建待办。工具页另有周报、资料和网页追踪。',
    s.toolsPaused?'工具自动运行已暂停，不会触发日历或任务提醒。':
      (s.allowed&&s.desktop?'页面运行时可尝试发送浏览器通知。':'到点提醒仅在应用内可见，可在设置中开启浏览器通知。')+'工具页可查看到期任务。',
    greet?'白天打开聊天时，你偶尔会顺着以前聊过的事主动问候。':'当前无法主动问候。',
    '浏览器版不能关闭页面后唤醒或保证准点后台推送。'
  ].join('\n')
}

const title={type:'string',description:'简洁事项名称，去掉称呼、请求语和时间'}
const date={type:'string',description:'设备当地日期 YYYY-MM-DD'}
const number={type:'integer',minimum:1}
function define(name:string,description:string,properties:object,required:string[]) {
  return {type:'function',function:{name,description,parameters:{type:'object',properties,required,additionalProperties:false}}}
}
export function chatTools(s:Access) {
  const range={date,days:{...number,maximum:31}}
  return [
    ...(writable(s)?[define('schedule','创建单次日程或提醒草稿。指定几点提醒就用该时间，提前量为0。仅安排日程可省略提前量。',{
      title,start:{type:'string',description:'YYYY-MM-DDTHH:mm 当地时间'},minutes:{...number,description:'时长，默认60分钟'},
      reminder:{type:'integer',minimum:0,maximum:40320,description:'提前分钟，准点为0，省略表示无提醒'}
    },['title','start'])]:[]),
    define('agenda','查看指定日期起的日程，默认一天',range,['date']),
    define('tasks','查看未完成任务，可选按截止日期筛选，不传日期查看全部',range,[]),
    define('task','新建待办草稿，截止日可选',{title,due:date,minutes:number,project:{type:'string'}},['title'])
  ]
}

function amount(value:string) {
  if (value==='零') return 0
  if (/^\d+$/.test(value)) return Number(value)
  const digits='零一二三四五六七八九'
  const n=value.replace('两','二')
  if (/^零?[一二三四五六七八九]$/.test(n)) return digits.indexOf(n.at(-1)!)
  const tens=n.match(/^([一二三四五六七八九]?)十([一二三四五六七八九]?)$/)
  if (!tens) return NaN
  return (tens[1]?digits.indexOf(tens[1]):1)*10+digits.indexOf(tens[2])
}

function delayMinutes(value:string) {
  const delay=value.replace(/\s+/g,'')
  if (delay==='半小时'||delay==='半个小时') return 30
  const minutes=delay.match(/^(.{1,4})分钟$/)
  if (minutes) return amount(minutes[1])
  const hours=delay.match(/^(.{1,3}?)个?(?:半小时|小时半|小时(?:(.{1,3})分钟)?)$/)
  if (!hours) return
  const h=amount(hours[1]),m=hours[2]?amount(hours[2]):delay.includes('半')?30:0
  if (h>0 && h<=99 && m<60) return h*60+m
}

function reminderClock(text:string,now:number) {
  const match=text.match(/^(今天|明天|后天|下周[一二三四五六日天])\s*(早上|上午|下午|晚上)?\s*([零一二两三四五六七八九十\d]{1,3})\s*(?:点(?:半|([零一二两三四五六七八九十\d]{1,3})分)?|[:：](\d{2}))/)
  if (!match) return
  const [prefix,day,period,h,m,mm]=match
  const today=dateOf(now)
  const offset=day.startsWith('下周')?8-weekday(today)+'一二三四五六日'.indexOf(day[2].replace('天','日')):
    ['今天','明天','后天'].indexOf(day)
  let hour=amount(h)
  const minute=amount(m??mm??(prefix.endsWith('半')?'30':'0'))
  if (!(hour<=23 && minute<=59) || period && (hour<1||hour>12||period==='晚上'&&hour===12)) return
  if ((period==='下午'||period==='晚上') && hour<12) hour+=12
  const pad=(n:number)=>String(n).padStart(2,'0')
  return {start:plus(today,offset)+'T'+pad(hour)+':'+pad(minute),rest:text.slice(prefix.length).trim()}
}

function ambiguous(body:string) {
  return /提醒|分钟|小时|[零一二两三四五六七八九十\d]点|\d[:：]|明天|后天|今天|周[一二三四五六日天]/.test(body)
}

// Only recover an unambiguous one-off reminder when a gateway silently ignores tools.
export function explicitReminder(text:string,s:Access,now:number):Extract<ChatTool,{kind:'schedule'}>|undefined {
  const calendar=writable(s)
  if (!calendar||/不要|不用|取消|别|每|提前|推迟|更改|修改|改到/.test(text)) return
  const relative=text.trim().match(/^(?:Aura[，,！!]?\s*)?(?:请)?(?:帮我|给我)?\s*(.{1,20}?)以?后[，,\s]*提醒我[，,\s]*([^，,。！？?]+)[。！!]?$/i)
  if (relative) {
    const [,delay,body]=relative
    const minutes=delayMinutes(delay)
    if (!minutes||ambiguous(body)) return
    // Calendar cards show whole minutes. Never round a short delay down into the past.
    const start=(Math.ceil(now/60000)+minutes)*60000
    const draft={title:body.trim(),start,end:start+3600000,zone:deviceZone(),reminder:0,details:{calendar:calendar.id}}
    try { checkDraft(draft) } catch { return }
    return {kind:'schedule',draft}
  }
  if (!text.includes('提醒')) return
  const request=text.trim().replace(/^(?:(?:Aura[，,！!]?|请|你可以|能不能|帮我|给我|安排一下|安排|设置|提醒我)\s*)+/i,'')
  const clock=reminderClock(request,now)
  if (!clock) return
  const repeat=clock.rest.match(/^的提醒吗?[？?，,。]+\s*/)
  let body:string
  if (repeat) {
    const second=reminderClock(clock.rest.slice(repeat[0].length),now)
    if (!second || second.start!==clock.start) return
    body=second.rest
  } else {
    const separator=clock.rest.match(/^(?:[，,]?\s*提醒我[，,]?|[，,])\s*/)
    if (!separator) return
    body=clock.rest.slice(separator[0].length)
  }
  const title=body.replace(/^(?:我有一个|我有一节|我有|我要|去)/,'').replace(/[。！!]$/,'').trim()
  if (ambiguous(title)||/[，,。！？?!]/.test(title)) return
  try {
    const tool=parseTool('schedule',JSON.stringify({title,start:clock.start,reminder:0}),s,now)
    if (tool.kind==='schedule') return tool
  } catch { return }
}

export function parseTool(name:string,raw:string,s:Access,now:number):ChatTool {
  const a=JSON.parse(raw)
  const spec=chatTools(s).find(t=>t.function.name===name)?.function.parameters
  if (!spec || !a || typeof a!=='object' || Array.isArray(a) ||
      Object.keys(a).some(k=>!Object.hasOwn(spec.properties,k))) throw Error('invalid')
  if (name==='agenda'||name==='tasks') {
    if ((name==='agenda'||a.date!==undefined)&&!validDate(a.date)) throw Error('invalid')
    const days=a.days??1
    if (!Number.isInteger(days)||days<1||days>31||(!a.date&&a.days!==undefined)) throw Error('invalid')
    return {kind:name,date:a.date??'',days}
  }
  if (typeof a.title!=='string'||!a.title.trim()||a.title.length>120) throw Error('invalid')
  const title=a.title.trim(), minutes=a.minutes??(name==='task'?30:60)
  if (!Number.isInteger(minutes)||minutes<1||minutes>100000) throw Error('invalid')
  if (name==='task') {
    const project=a.project??'个人'
    if (typeof project!=='string'||!project.trim()||project.length>60||a.due!==undefined&&!validDate(a.due)) throw Error('invalid')
    return {kind:name,task:{title,minutes,project:project.trim(),due:a.due??'',note:''}}
  }
  if (typeof a.start!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(a.start)||!validDate(a.start.slice(0,10))) throw Error('time')
  const zone=deviceZone(),start=instant(a.start,zone),reminder=a.reminder??null
  const draft={title,start,end:start+minutes*60000,zone,reminder,details:{calendar:writable(s)!.id}}
  checkDraft(draft)
  if (wall(start,zone).slice(0,16)!==a.start||start-(reminder??0)*60000<=now) throw Error('time')
  return {kind:'schedule',draft}
}
