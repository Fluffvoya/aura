import type {Mind, Memory, Style} from '../../packages/contracts/mind.ts'

import {lifeGoal} from './life-events.ts'

const remember=/^(?:请|帮我)?记住[：:，, ]*/
const refusal=/别记|不要记|不用记|别存|别保存|不要保存|别留下|不想让你记/
const sensitive=/密码|口令|密钥|验证码|身份证|银行卡|住址|地址|手机号|电话|邮箱|病历|诊断|抑郁|过敏|药物|api\s*key|token|https?:|@|\d{6}|sk-/i
const namePattern=/^(?:我叫|我的名字是|我的昵称是|你可以叫我|叫我|请叫我|以后叫我|以后就叫我|我改名叫)\s*([\p{L}\p{N}· -]{1,24})$/u
export const asksName=/我叫(?:什么|啥)|我的名字(?:是(?:什么|啥))?[呢吗？?。]*$|我是谁|我叫什么名字|记得我的名字/
export const asksPreference=/我(?:最)?喜欢(?:什么|啥)|我的偏好/
export function styleRequest(text:string):Style|undefined {
  const s=text.replace(/^(?:请|以后|你能不能|能不能)/,'').replace(/[吧啊呀好吗呢。！？!? ]+$/,'')
  if (/^(?:简短一点|说短点|说短一点|简短点|少说点|说简单点)$/.test(s)) return '简短'
  if (/^(?:先听我说|不要急着给建议|我难过时只想有人听|听我说|只听我说|别一直问我|别老问我|别追问了|少问点|陪我聊聊就好)$/.test(s)) return '倾听'
  if (/^(?:多问我一点|多问点|多问我几个问题|陪我一起分析|帮我梳理一下)$/.test(s)) return '探索'
}
// A refusal can refer to a named topic, or to the conversation already in progress.
export function declinedTopic(text:string) {
  const match=text.trim().match(/^(?:请|麻烦你|你)?(?:以后|今后)?(?:都)?(?:别|不要)(?:再)?(?:主动)?(?:问起|提起|聊起|问|提|聊)([^，,。！!？?\n]{0,32}?)(?:了|吧)?[。！! ]*$/)
  if (!match) return
  const topic=match[1].replace(/(?:这件事|这事|这个话题|的事)$/,'').trim()
  return /^(?:这个|这些|它|我)$/.test(topic)?'':topic
}
export function allowedTopic(text:string) {
  const topic=text.trim().match(/^(?:以后|今后|现在)(?:你)?可以(?:再)?主动(?:问起|提起|聊起|问|提|聊)([^，,。！!？?\n]{1,32}?)了[。！! ]*$/)?.[1]
  if (topic && !/^(这个|这些|它|我|所有|全部)$|[吗呢]/.test(topic))
    return topic.replace(/(?:这件事|这事|这个话题|的事)$/,'')
}
export function invitationReply(text:string) {
  if (/^(?:这件事|这事)?(?:以后)?(?:别|不要)再(?:问|提)了?[。！! ]*$/.test(text) ||
      /(?:再|主动)(?:问|提|聊)/.test(text) && !/(?:提醒|提取|提交|提议|提供|提问)/.test(text) && declinedTopic(text)!==undefined) return 'never'
  if (/^(?:改天吧?|下次吧|先不聊了?|今天不想聊|现在不想聊|我?(?:现在|这会儿)?(?:正?在忙|有点忙|想静静|想安静一下)|先别打扰我|晚点再聊|等会儿再聊)(?:了|呢|吧)?[。！! ]*$/.test(text)) return 'later'
}
export function canGreet(m:Mind,now:number) {
  const p=m.prompt, hourOfDay=new Date(now).getHours()
  return !!p && now>=p.at && now-p.at<86400000 && now>=m.quietUntil && hourOfDay>=9 && hourOfDay<21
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
const rolePrefix=new RegExp('^(?:我(?:的|家的|家)?)?('+roles+')$')
// A role immediately before a name can disambiguate two people with the same name.
export function mention(text:string,person:{person:string;role:string}) {
  const at=text.indexOf(person.person)
  if (at<0) return
  const prefix=text.slice(0,at)
  const role=prefix.match(rolePrefix)?.[1]
  if (role && role!==person.role) return
  return {subject:!prefix || !!role,rest:text.slice(at+person.person.length)}
}
export function goal(value:string) {
  return lifeGoal(value) ?? value.match(upcoming)?.[1] ??
    value.match(/^(?:我(?:最近|目前|今年)?|(?:最近|目前|今年)我?)(?:正在准备|在准备|准备|正在备战|在备战|在复习|的目标是)(考研|高考|期末考试|考试|面试|答辩|比赛|驾考|雅思|托福|马拉松)(?:[，,。].*)?$/)?.[1]
}
const preferencePattern=/^我(?:一直|最|很|特别|比较|更|真的|从小就|现在|最近)?(不再喜欢|不喜欢|喜欢|讨厌)(.+?)(?:了)?$/
export function canLearn(m:Mind,text:string) {
  return !m.pausedMemory && !privateMessage(text) && text.length<=160 &&
    !/[?？“”「」"\n]|假如|如果|要是|比如|据说|会不会|是不是|能不能|什么|怎么|为什么|谁|哪[个里]|[吗么呢][。！!]*$/.test(text)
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

export function preferenceTopic(value:string) {
  return value.match(preferencePattern)?.[2]?.trim()
}
