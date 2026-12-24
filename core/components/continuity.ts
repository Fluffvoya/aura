import type {Mind,Memory} from '../../packages/contracts/mind.ts'
import {goal,relation,mention,privateMessage,canLearn,canGreet} from './conversation.ts'

const day=86400000
export function timeline(m:Mind,item:Memory) {
  const ids=new Set(item.updates)
  return ids.size?m.turns.filter(t=>ids.has(t.id)):[]
}
// Keep the latest update, plus one older detail if explicitly mentioned.
export function detail(m:Mind,item:Memory,text:string) {
  const cues=text.match(/模拟考试|模拟考|模考|数学|政治|英语|专业课|复习|晋级|毕业|搬家|入职/g)
  if (!cues) return
  return timeline(m,item).findLast(t=>cues.some(c=>t.text.includes(c)))
}
export function summary(m:Mind,item:Memory,text='') {
  const latest=timeline(m,item).slice(-2)
  const match=detail(m,item,text)
  if (latest.length===2 && match && !latest.includes(match)) latest[0]=match
  if (!latest.length) return item.value
  return [item.value,...latest.map(t=>t.text),...(item.closed?['此事已结束，不推断结果']:[])].join('\n后续：')
}

const academic=/^(?:考研|高考|期末考试|考试|驾考|雅思|托福)$/
const finished=/^(?:考完了|结束了|完成了|通过了|取消了|没过|放弃了|面试完了|比完了|答辩完了|上岸了)$/
function progress(value:string,key:string) {
  let s=value.replace(/^(?:今天|昨天)?我?(?:终于|已经|刚刚|刚)?/,'')
  const explicit=s.startsWith(key)
  if (explicit) s=s.slice(key.length).replace(/^(?:终于|已经|刚刚|刚)/,'')
  if (finished.test(s)) {
    if (s==='考完了' && !academic.test(key) || s==='上岸了' && key!=='考研' ||
        s==='面试完了' && key!=='面试' || s==='比完了' && key!=='比赛' ||
        s==='答辩完了' && key!=='答辩') return
    if (explicit || /^(考完了|面试完了|比完了|答辩完了|上岸了)$/.test(s)) return 'done'
  }
  if (academic.test(key) && /^(?:数学|英语|政治|专业课|复习|模考|模拟考|模拟考试)(?:真的|有点|太|很|又|终于|进步了|提高了|没考好|考了|好难|好累|好烦)/.test(s)) return 'update'
  if (explicit && /^(?:进展|准备得|改期了|延期了|进入|晋级了|顺利|不顺利|开始了)/.test(s)) return 'update'
}
export function continuation(m:Mind,text:string,now:number,context?:string) {
  if (!canLearn(m,text)) return
  const value=text.replace(/[。！! ]+$/,'')
  if (relation(value)||goal(value)) return
  const hits=[]
  for (const item of m.memories) {
    if (context && item.id!==context || item.closed || privateMessage(item.value)) continue
    const person=item.kind==='关系' && relation(item.value)
    const who=person?mention(value,person):undefined
    if (who?.subject &&
      /^(?:今天|昨天|最近|刚|也|很|最)?(?:喜欢|讨厌|养了|毕业了|搬家了|入职了|考上了|在准备|通过了)/.test(who.rest))
      hits.push({item,closed:false})
    const key=item.kind==='经历' && goal(item.value)
    if (!key || now<item.at || (!context && now-item.at>45*day)) continue
    const answering=m.prompt?.source===item.id && m.prompt.text && canGreet(m,now)
    const state=(answering || context) && /^(?:结束了|通过了|没过|过了|取消了)$/.test(value)
      ?'done':progress(value,key)
    if (state) hits.push({item,closed:state==='done'})
  }
  return hits.length===1?hits[0]:undefined
}
