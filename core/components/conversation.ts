import type {Mind, Memory, Style} from '../../packages/contracts/mind.ts'

import {lifeGoal} from './life-events.ts'

const remember=/^(?:请|帮我)?记住[：:，, ]*/
const refusal=/别记|不要记|不用记|别存|别保存|不要保存|别留下|不想让你记/
const sensitive=/密码|口令|密钥|验证码|身份证|银行卡|住址|地址|手机号|电话|邮箱|病历|诊断|抑郁|过敏|药物|api\s*key|token|https?:|@|\d{6}|sk-/i
const namePattern=/^(?:我叫|我的名字是|我的昵称是|你可以叫我|叫我|请叫我|以后叫我|以后就叫我|我改名叫)\s*([\p{L}\p{N}· -]{1,24})$/u
export const asksName=/我叫(?:什么|啥)|我的名字(?:是(?:什么|啥))?[呢吗？?。]*$|我是谁|我叫什么名字|记得我的名字/
export function preferenceQuestion(text:string) {
  const s=text.replace(/^(?:你)?(?:还)?(?:记得|知道|记不记得)/,'').replace(/[？?。 ]+$/,'')
  if (/^我的偏好/.test(s)) return {negative:false,action:''}
  const match=s.match(/^我(?:现在|最近)?(?:还|最)?(不再喜欢|不喜欢|喜欢|讨厌|(?:不再|不)?爱[吃喝])(.+)$/)
  if (!match) return
  const [,verb,object]=match
  const negative=/^(?:不|讨厌)/.test(verb)
  const action=verb.match(/[吃喝]$/)?.[0]??''
  const topic=object.replace(/吗$/,'')
  if (/^(什么|啥)(?:呢|呀|啊)?$/.test(topic))
    return {negative,action}
  if (/^[吃喝](什么|啥)(?:呢|呀|啊)?$/.test(topic)) return {negative,action:topic[0]}
  if (object.endsWith('吗') && topic) return {specific:action+topic,negative,action}
}
export function styleRequest(text:string):Style|undefined {
  const s=text.replace(/^(?:请|以后|你能不能|能不能)/,'').replace(/[吧啊呀好吗呢。！？!? ]+$/,'')
  if (/^(?:简短一点|说短点|说短一点|简短点|少说点|说简单点)$/.test(s)) return '简短'
  if (/^(?:先听我说|不要急着给建议|我难过时只想有人听|听我说|只听我说|别一直问我|别老问我|别追问了|少问点|陪我聊聊就好)$/.test(s)) return '倾听'
  if (/^(?:多问我一点|多问点|多问我几个问题|陪我一起分析|帮我梳理一下)$/.test(s)) return '探索'
}
// In "问我面试的事", 我 is the recipient. Keep possessives such as 我妈妈 intact.
function boundarySubject(verb:string,raw:string) {
  let topic=raw.trim().replace(/(?:这件事|这事|这个话题|的事情|的事)$/,'').trim()
  if (verb==='问') topic=topic.replace(/^我(?:关于|(?=面试|考试|比赛|答辩|找工作|求职|考研|高考|搬家|健身))/,'')
  return /^(?:这个|这些|它|我)$/.test(topic)?'':topic
}
// A refusal can refer to a named topic, or to the conversation already in progress.
export function declinedTopic(text:string) {
  const match=text.trim().match(/^(?:请你?|麻烦你|你)?(?:以后|今后)?(?:都)?(?:别|不要)(?:再)?(?:主动)?(问起|提起|聊起|跟我聊|和我聊|问|提|聊)([^，,。！!？?\n]{0,32}?)(?:了|吧)?[。！! ]*$/)
  if (!match) return
  return boundarySubject(match[1],match[2])
}
export function allowedTopic(text:string) {
  if (/主动(?:提醒|提取|提交|提议|提供|提问)/.test(text)) return
  const match=text.trim().match(/^(?:以后|今后|现在)(?:你)?可以(?:再)?主动(问起|提起|聊起|跟我聊|和我聊|问|提|聊)([^，,。！!？?\n]{1,32}?)了[。！! ]*$/)
  if (!match) return
  const topic=boundarySubject(match[1],match[2])
  if (topic && !/^(所有|全部)$|[吗呢]/.test(topic)) return topic
}
// Only a named instruction is self-contained. "This" still needs the
// conversation or the visible greeting to identify its subject.
export function topicCommand(text:string) {
  const s=text.trim()
  if (!s.includes('主动') || greetingRequest(s)) return
  const allowed=allowedTopic(s)
  if (allowed) return {topic:allowed,enabled:true}
  const denied=invitationReply(s)==='never' && declinedTopic(s)
  if (denied) return {topic:denied,enabled:false}
}
export function invitationReply(text:string) {
  if (/^(?:这件事|这事)?(?:以后)?(?:别|不要)再(?:问|提)了?[。！! ]*$/.test(text) ||
      /(?:再|主动)(?:问|提|聊|跟我聊|和我聊)/.test(text) && !/(?:提醒|提取|提交|提议|提供|提问)/.test(text) && declinedTopic(text)!==undefined) return 'never'
  // A request to change subjects is temporary unless a lasting boundary was named above.
  if (/^(?:我|请你?)?(?:今天|现在|暂时|这会儿)?(?:先)?(?:别|不要|不想|不)(?:再)?聊(?!天)[^，,。！!？?\n]{0,32}[。！! ]*$/.test(text)) return 'later'
  if (/^(?:改天吧?|下次吧|先不聊了?|今天不想聊|现在不想聊|我?(?:现在|这会儿)?(?:正?在忙|有点忙|想静静|想安静一下)|先别打扰我|晚点再聊|等会儿再聊)(?:了|呢|吧)?[。！! ]*$/.test(text)) return 'later'
}
// Temporary pauses end on the device's local calendar. Persist the instant
// chosen at request time so that a later time-zone change cannot extend it.
export function quietRequest(text:string,now:number) {
  const s=text.trim().replace(/[。！! ]+$/,'').replace(/^(?:请你?|麻烦你)/,'')
  if (/^(?:取消|结束)(?:这次|临时)免打扰$/.test(s)) return 0
  const match=s.match(/^(今天|今晚|这周|本周|这两天)[，, ]*(?:请你?)?(?:都|先)?(?:不要|别)(?:再)?(?:打扰我|主动(?:找我聊天|跟我聊天|聊天|打招呼|问候我|找我))了?$/)
  if (!match) return
  const until=new Date(now)
  const days=match[1]==='这两天'?2:match[1].endsWith('周')?8-(until.getDay()||7):1
  until.setDate(until.getDate()+days)
  until.setHours(0,0,0,0)
  return until.getTime()
}
export function greetingCommand(text:string) {
  return !!greetingRequest(text) || quietRequest(text,Date.now())!==undefined
}
export function quietDeadline(m:Mind) {
  let latest=0
  for (let i=m.turns.length-1;i>=0;i--) {
    const end=m.turns[i].quietEnd
    if (end===0) break
    if (end && end>latest) latest=end
  }
  return latest
}
const windows={
  上午:[9,12],下午:[12,18],晚上:[18,21],默认:[9,21],暂停:[0,0]
} as const
export function greetingRequest(text:string):keyof typeof windows|undefined {
  const s=text.trim().replace(/[。！! ]+$/,'').replace(/^(?:请你?|麻烦你)?(?:以后|今后|现在)?(?:你)?/,'')
  if (/^(?:都)?(?:不要|别)(?:再)?主动(?:找我聊天|跟我聊天|聊天|打招呼|问候我|找我)了?$/.test(s)) return '暂停'
  if (/^(?:可以|恢复)(?:再)?主动(?:找我聊天|跟我聊天|聊天|打招呼|问候我|找我)了?$/.test(s)) return '默认'
  const part=s.match(/^只在(上午|下午|晚上)主动(?:找我聊天|跟我聊天|聊天|打招呼|问候我|找我)$/)?.[1]
  if (part==='上午'||part==='下午'||part==='晚上') return part
}
export function greetingReceipt(text:string) {
  const key=greetingRequest(text)
  if (!key) return
  if (key==='暂停') return '已暂停主动问候。你随时可以发消息，日程提醒照常。'
  const [from,to]=windows[key]
  return '已将主动问候限制在当地时间 '+String(from).padStart(2,'0')+':00 到 '+to+':00 之间。已有的免打扰和话题限制仍然有效。'
}
export function greetingTime(m:Mind,now:number) {
  const hour=new Date(now).getHours()
  if (hour<9 || hour>=21 || now<m.quietUntil) return false
  if (now<quietDeadline(m)) return false
  for (let i=m.turns.length-1;i>=0;i--) {
    const t=m.turns[i]
    if (t.reason!=='问候时间' || t.quietEnd!==undefined) continue
    const key=greetingRequest(t.text)
    if (!key) continue
    const [from,to]=windows[key]
    return hour>=from && hour<to
  }
  return true
}
export function canGreet(m:Mind,now:number) {
  const p=m.prompt
  return !!p && now>=p.at && now-p.at<86400000 && greetingTime(m,now)
}
export function privateMessage(text:string) {
  return refusal.test(text)||sensitive.test(text)
}
export const upcoming=/^(?:我)?明天(?:上午|下午|晚上)?(?:我)?(?:要|有|有一场|要去|去)?(面试|考试|比赛|答辩)(?:[，,。].*)?$/
const roles='好朋友|朋友|闺蜜|同学|室友|同事|哥哥|姐姐|弟弟|妹妹|妈妈|爸爸|男朋友|女朋友|猫咪|猫|狗狗|狗'
const name='([\\p{Script=Han}]{2,5}|[A-Za-z]{2,20})'
const forward=new RegExp('^我(?:的|家的|家)?('+roles+')(?:的名字是|名叫|叫做|叫|是)'+name+'$','u')
const reverse=new RegExp('^'+name+'是我(?:的|家)?('+roles+')$','u')
export function relation(value:string) {
  const a=value.match(forward), b=value.match(reverse)
  const person=a?.[2]??b?.[1], role=a?.[1]??b?.[2]
  if (person && role && !/^(?:我|你|他|她|它|一个|今天|明天|来了|什么|谁|不是|喜欢|小学生|很好|好人|出去|一起|帮忙)/.test(person))
    return {person,role}
}
export function canonicalRole(role:string) {
  return role==='猫咪'?'猫':role==='狗狗'?'狗':role
}
const household=/^((?:你)?(?:还)?记得)?我(?:家的|家|的)?(哥哥|姐姐|弟弟|妹妹|妈妈|爸爸|男朋友|女朋友|猫咪|猫|狗狗|狗)(.+)$/
export function householdReference(text:string) {
  const hit=text.match(household)
  if (!hit) return
  const rest=hit[3]
  const names=/^(?:叫(?:什么|啥)(?:名字)?|的名字(?:是什么|叫啥|叫什么))(?:吗|呢|呀)?[？?。 ]*$/
  const preference=/^(?:最近|现在|还|最|很|特别)?(?:不再喜欢|不喜欢|喜欢|讨厌|(?:不再|不)?爱[吃喝])/
  if (names.test(rest) || preference.test(rest))
    return {role:canonicalRole(hit[2]),rest,subject:!hit[1] && preference.test(rest)}
}
const rolePrefix=new RegExp('^(?:我(?:的|家的|家)?)?('+roles+')$')
// A role immediately before a name can disambiguate two people with the same name.
export function mention(text:string,person:{person:string;role:string}) {
  const household=householdReference(text)
  if (household) return household.role===canonicalRole(person.role)?household:undefined
  let at=text.indexOf(person.person)
  if (/^[A-Za-z]+$/.test(person.person)) {
    // A longer name may precede a separate mention ("Anna and Ann").
    while (at>=0 && (/[A-Za-z0-9_]/.test(text.charAt(at-1)) ||
        /[A-Za-z0-9_]/.test(text.charAt(at+person.person.length)))) {
      at=text.indexOf(person.person,at+1)
    }
  }
  if (at<0) return
  const prefix=text.slice(0,at)
  const role=prefix.replace(/^(?:你)?(?:还)?记得/,'').match(rolePrefix)?.[1]
  if (role && canonicalRole(role)!==canonicalRole(person.role)) return
  return {subject:!prefix || rolePrefix.test(prefix),rest:text.slice(at+person.person.length)}
}
export function goal(value:string) {
  return lifeGoal(value) ?? value.match(upcoming)?.[1] ??
    value.match(/^(?:我(?:最近|目前|今年)?|(?:最近|目前|今年)我?)(?:正在准备|在准备|准备|正在备战|在备战|在复习|的目标是)(考研|高考|期末考试|考试|面试|答辩|比赛|驾考|雅思|托福|马拉松)(?:[，,。].*)?$/)?.[1]
}
const preferencePattern=/^我(?:一直|最|很|特别|比较|更|真的|从小就|现在|最近)?(不再喜欢|不喜欢|喜欢|讨厌|(?:不再|不)?爱[吃喝])(.+?)(?:了)?$/
export function negativePreference(value:string) {
  const verb=value.match(preferencePattern)?.[1]
  return verb?/^(?:不|讨厌)/.test(verb):/不(?:再)?(?:偏好|习惯)/.test(value)
}
export function canLearn(m:Mind,text:string) {
  return !m.pausedMemory && !privateMessage(text) && text.length<=160 &&
    !/[?？“”「」"\n]|假如|如果|要是|比如|据说|会不会|是不是|能不能|什么|啥|怎么|为什么|谁|哪[个里]|[吗么呢][。！!]*$/.test(text)
}
export function personalFact(m:Mind,text:string):Pick<Memory,'value'|'kind'>|undefined {
  if (!canLearn(m,text)) return
  const explicit=remember.test(text)
  const value=text.replace(remember,'').replace(/^(?:你好|嗨|其实|对了)[，,！! ]*/,'').replace(/[。！! ]+$/,'').trim()
  if (!value || /^(?:这句话|这个|我|了吗|一下|了)$/.test(value)) return
  const intro=value.match(/^我是(小[\p{Script=Han}]{1,2}|阿[\p{Script=Han}]|[A-Za-z]{2,20})$/u)
  if (intro && !/小学生|小朋友|小孩子|小孩|小白鼠/.test(value)) return {kind:'称呼',value:'我叫'+intro[1]}
  const name=value.replace(/^我叫做/,'我叫').replace(/(?:就好|就行)$/,'').split(/[，,。！!]/)[0].match(namePattern)?.[1]?.trim()
  if (name && !/^(?:你|他|她|它|啥|做|人|了)|(?:帮我|去|过来|一下|来着|就好|就行)/.test(name))
    return {kind:'称呼',value:'我叫'+name}
  if (preferencePattern.test(value) || /^(?:我(?:一直|最|很|特别|比较|更|真的|从小就|现在|现在不|不再|不)?(?:爱吃|爱喝|偏好|习惯)|我的爱好是).+/.test(value))
    return {kind:'偏好',value}
  if (relation(value)) return {kind:'关系',value}
  if (goal(value)) return {kind:'经历',value}
  if (explicit || /^(?:今天|昨天|上周|去年)?我(?:今天|昨天|上周|刚刚|刚|终于|已经|第一次|最近)?(?:毕业了|搬家了|入职了|考上了|拿到了|通过了|学会了|开始学|在学|在练习|养了|领养了|在准备|正在准备|完成了)/.test(value))
    return {kind:'经历',value}
}

// Only interchangeable terms can supersede a preference. Related activities
// such as morning and evening runs remain separate facts.
export function topicKey(text:string) {
  return text.replace(/(?:遛弯|漫步)$/,'散步').replace(/^单车$/,'自行车')
    .replace(/影片$/,'电影').replace(/看书$/,'阅读').replace(/下厨$/,'做饭')
}
export function preferenceTopic(value:string) {
  const match=value.match(preferencePattern)
  if (match) return (match[1].match(/[吃喝]$/)?.[0]??'')+match[2].trim()
}
