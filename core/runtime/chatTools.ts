import type {ChatTool} from '../../packages/contracts/mind.ts'
import type {Snapshot} from '../../packages/contracts/calendar.ts'
import {checkDraft,validDate} from '../components/calendar.ts'
import {propose} from '../components/dialogue.ts'
import {deviceZone,instant,wall,plus,dateOf} from '../components/time.ts'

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
      (s.allowed&&s.desktop?'页面运行时可尝试发送浏览器通知。':'到点提醒仅在应用内可见，可在设置中开启浏览器通知。')+'可在聊天页主动提示到期任务。',
    greet?'还能在白天根据共同记忆主动问候。':'当前未启用基于记忆的主动问候。',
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

function cnNumber(value:string) {
  const digits='零一二三四五六七八九'
  const [a,b]=value.replace('两','二').split('十')
  return String(b===undefined?digits.indexOf(a):(a?digits.indexOf(a):1)*10+digits.indexOf(b))
}

// Only recover an unambiguous one-off reminder when a gateway silently ignores tools.
export function explicitReminder(text:string,s:Access,now:number):Extract<ChatTool,{kind:'schedule'}>|undefined {
  const calendar=writable(s)
  if (!calendar||/不要|不用|取消|别|每|提前|推迟|更改|修改|改到/.test(text)) return
  const normalized=text.replace(/([一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])(?=\s*(?:分钟|小时))/g,cnNumber)
  const relative=normalized.trim().match(/^(?:Aura[，,！!]?\s*)?(?:请)?(?:帮我|给我)?\s*(\d{1,4}\s*分钟|(?:\d{1,2}|半)\s*小时)以?后[，,\s]*提醒我[，,\s]*([^，,。！？?]+)[。！!]?$/i)
  if (relative) {
    const [,delay,body]=relative
    const minutes=delay.startsWith('半')?30:parseInt(delay,10)*(delay.endsWith('小时')?60:1)
    if (!minutes||/提醒|分钟|小时|[零一二两三四五六七八九十\d]点|\d[:：]|明天|后天|今天/.test(body)) return
    // Calendar cards show whole minutes. Never round a short delay down into the past.
    const start=(Math.ceil(now/60000)+minutes)*60000
    const draft={title:body.trim(),start,end:start+3600000,zone:deviceZone(),reminder:0,details:{calendar:calendar.id}}
    try { checkDraft(draft) } catch { return }
    return {kind:'schedule',draft}
  }
  const compact=text.replace(/\s+/g,'').replace(/([一二两]?十[一二三四五六七八九]?|[一二两三四五六七八九])(?=点)/g,cnNumber)
  const m=compact.match(/^(?:Aura[，,！!]?|请|你可以|能不能|帮我|给我|安排一下|安排|设置|提醒我)*((?:今天|明天|后天)(?:早上|上午|下午|晚上)?\d{1,2}(?:点半?|[:：]\d{2}))(?:的提醒吗?[？?，,。]+\1|[，,]?提醒我|[，,])(?:我有一个|我有一节|我有|我要|去)?([^，,。！？?]+)[。！]?$/i)
  if (!m||!text.includes('提醒')||/点|提醒|[0-9][:：]|分钟|小时/.test(m[2])) return
  try {
    const d=propose(m[1]+' '+m[2]+' 提前0分钟提醒',now)
    if (!d) return
    const tool=parseTool('schedule',JSON.stringify({title:d.title,start:wall(d.start,d.zone).slice(0,16),reminder:0}),s,now)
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
