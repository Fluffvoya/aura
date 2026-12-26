import type {Mind,Memory} from '../../packages/contracts/mind.ts'
import {upcoming,goal,relation,mention,privateMessage,canLearn,canGreet,preferenceTopic,preferenceQuestion,topicKey,negativePreference} from './conversation.ts'

import {lifeDetails,lifeProgress,petSpecies} from './life-events.ts'

export const eventWindow=45*86400000
const academic=/^(?:考研|高考|期末考试|考试|驾考|雅思|托福)$/
const studyGoal=/^(?:考研|高考|期末考试|考试)$/
const subjects=/^(?:高数|数学|英语|政治|专业课|复习|模考|真题)$/
function normalize(text:string) {
  return text.replace(/高等数学/g,'高数').replace(/模拟考试|模拟考/g,'模考')
}
function stripTime(text:string) {
  return text.replace(/^(?:今天|昨天|最近)?我?(?:终于|已经|刚刚|刚)?/,'').replace(/[。！! ]+$/,'')
}
const round=/^(?:(?:刷|复习|学|做)完(?:了)?第?[一二三123]轮(?:了)?|第?[一二三123]轮(?:复习)?(?:刷完|结束|完成)了)$/
// A new subject must be introduced with its goal. Rebuild this vocabulary
// from the surviving user turns so corrections and deletions take effect immediately.
function studyCue(text:string,key:string) {
  let s=stripTime(normalize(text))
  const named=s.startsWith(key)
  if (named) s=s.slice(key.length).replace(/^的/,'')
  const subject=s.match(/^([\p{Script=Han}A-Za-z]{2,12}?)(?:真的|有点|太|很|又|终于|已经|刚刚|刚)?(?:好难|太难了|很难|难死了|难|好累|好烦|难懂|进步了|提高了|没考好|考了\d+分|刷完了|复习完了|学完了|开始复习了|刷完了?第?[一二三123]轮了?)$/u)?.[1]
  if (!subject || /我|他|她|朋友|同学|室友|觉得|不想|听说|可能|还没|没有|的/.test(subject)) return
  return {subject,named}
}
export function timeline(m:Mind,item:Memory) {
  const ids=new Set(item.updates)
  return ids.size?m.turns.filter(t=>ids.has(t.id)):[]
}
// Use the surviving introduction order, not the last update or the device
// clock. An explicit ordinal with no matching episode must not fall through.
export function eventOccurrence(m:Mind,target:string) {
  const match=target.match(/^(最早一次|最近一次|(?:倒数)?第[一二三四五六七八九十百两\d]+次)的?(.+)$/)
  if (!match) return
  const key=match[2]==='求职'?'找工作':match[2]
  const items=new Map(m.memories.filter(item=>item.kind==='经历' && !privateMessage(item.value) &&
    goal(item.value)===key).map(item=>[item.id,item]))
  const ordered=m.turns.flatMap(t=>items.get(t.id)??[])
  if (match[1]==='最近一次') return ordered.at(-1)??null
  if (match[1]==='最早一次') return ordered[0]??null
  const digits=match[1].split('第')[1].slice(0,-1)
  const n=digits.length===1 && !/\d/.test(digits)?'一二三四五六七八九十'.indexOf(digits)+1:Number(digits)
  if (!Number.isSafeInteger(n) || n<1 || n>ordered.length) return null
  return ordered.at(match[1].startsWith('倒数')?-n:n-1)??null
}

// Render from surviving evidence only. The date is the local day on which
// the user reported the update, not an inferred date of the underlying event.
export function localRecap(m:Mind,text:string) {
  const match=text.trim().match(/^(?:请)?本地回顾[：:，, ]*(.*)$/s)
  if (!match) return
  const target=match[1].replace(/[。！!？? ]+$/,'').replace(/的进展$/,'').trim()
  const key=target==='求职'?'找工作':target
  const occurrence=eventOccurrence(m,target)
  const hits=occurrence===undefined?m.memories.filter(item=>item.kind==='经历' && !privateMessage(item.value) &&
    !!goal(item.value) && (goal(item.value)===key || item.value===target)):occurrence?[occurrence]:[]
  if (hits.length!==1) return {error:hits.length?'有多段同名经历，请用原话区分，或在目标前加“最早一次”或“最近一次”。':'请指定一件记录过的事，例如“本地回顾找工作”。'}
  const item=hits[0]
  const start=m.turns.find(t=>t.id===item.id)
  if (!start) return {error:'这段经历已不可用。'}
  const updates=timeline(m,item).filter(t=>!t.local && !privateMessage(t.text))
  const day=new Intl.DateTimeFormat('zh-CN',{year:'numeric',month:'long',day:'numeric'})
  const lines=[day.format(start.at)+' 提到“'+item.value+'”']
  // Preserve the first milestone and latest developments in a long timeline.
  const shown=updates.length>5?[updates[0],...updates.slice(-4)]:updates
  for (const [i,t] of shown.entries()) {
    if (i===1 && updates.length>shown.length) lines.push('中间还有 '+(updates.length-shown.length)+' 条进展')
    const note=round.test(stripTime(t.text))?'（目标未确认）':''
    lines.push(day.format(t.at)+' 说“'+t.text+'”'+note)
  }
  if (item.closed) lines.push('这件事已结束。')
  else if (item.paused) lines.push('这件事暂时搁置。')
  return {body:lines.join('\n')}
}

// Keep the latest update, plus one older detail if explicitly mentioned.
export function detail(m:Mind,item:Memory,text:string) {
  const query=normalize(text)
  const cues=query.match(/模考|高数|真题|数学|政治|英语|专业课|复习|晋级|毕业|搬家|入职/g)
  const key=item.kind==='经历' && goal(item.value)
  const updates=timeline(m,item)
  if (key && academic.test(key)) {
    const hit=updates.findLast(t=>{
      const cue=studyCue(t.text,key)
      return cue && query.includes(cue.subject)
    })
    if (hit) return hit
  }
  const stages=lifeDetails(text)
  if (key && stages.length) {
    const hit=updates.findLast(t=>lifeDetails(t.text).some(stage=>stages.includes(stage)))
    if (hit) return hit
  }
  if (cues) return updates.findLast(t=>cues.some(c=>normalize(t.text).includes(c)))
}
function relatedTopic(rest:string) {
  const value=rest.replace(/^(?:今天|昨天|刚|也)/,'').replace(/[。！! ]+$/,'')
  const topic=preferenceTopic('我'+value)
  return topic && topicKey(topic)
}

export function summary(m:Mind,item:Memory,text='') {
  const person=item.kind==='关系' && relation(item.value)
  const updates=timeline(m,item)
  let latest=updates.slice(-2)
  let match=detail(m,item,text)
  if (person) {
    // Derive current preferences only from this person’s surviving evidence.
    // Old statements remain available if the correction is later removed.
    const rest=mention(text,person)?.rest
    const question=rest?preferenceQuestion('我'+rest):undefined
    const seen=new Set<string>()
    latest=[]
    if (question) match=undefined
    for (let i=updates.length-1;i>=0;i--) {
      const turn=updates[i]
      const detail=mention(turn.text,person)?.rest??''
      const key=relatedTopic(detail)
      if (key && seen.has(key)) {
        if (match===turn) match=undefined
        continue
      }
      if (key) {
        seen.add(key)
        if (question && !match && (question.specific?key===topicKey(question.specific):
            key.startsWith(question.action) && negativePreference('我'+detail)===question.negative)) match=turn
      }
      if (latest.length<2) latest.unshift(turn)
    }
  }
  if (latest.length===2 && match && !latest.includes(match)) latest[0]=match
  if (!latest.length) return item.value
  const evidence=latest.map(t=>round.test(stripTime(t.text))?'（目标未确认）'+t.text:t.text)
  return [item.value,...evidence,...(item.closed?['此事已结束，不推断结果']:item.paused?['此事暂时搁置，不催促']:[])].join('\n后续：')
}

const finished=/^(?:考完了|结束了|完成了|通过了|取消了|没过|放弃了|面试完了|比完了|答辩完了|上岸了)$/
function progress(m:Mind,item:Memory,value:string,key:string) {
  const life=lifeProgress(value,key)
  if (life) return life
  let s=stripTime(value)
  const explicit=s.startsWith(key)
  if (explicit) s=s.slice(key.length).replace(/^(?:终于|已经|刚刚|刚)/,'')
  if (explicit && s==='完了' && /^(?:面试|答辩)$/.test(key)) return 'done'
  if (finished.test(s)) {
    if (s==='考完了' && !academic.test(key) || s==='上岸了' && key!=='考研' ||
        s==='面试完了' && key!=='面试' || s==='比完了' && key!=='比赛' ||
        s==='答辩完了' && key!=='答辩') return
    if (explicit || /^(考完了|面试完了|比完了|答辩完了|上岸了)$/.test(s)) return 'done'
  }
  if (academic.test(key)) {
    const cue=studyCue(value,key)
    if (cue?.named) return 'update'
    if (cue && subjects.test(cue.subject) &&
        (studyGoal.test(key) || /^(?:模考|复习|真题)$/.test(cue.subject) ||
          cue.subject==='英语' && /^(?:雅思|托福)$/.test(key))) return 'update'
    if (explicit && round.test(s)) return 'update'
    if (cue || round.test(s)) {
      const previous=timeline(m,item).some(t=>{
        const prior=studyCue(t.text,key)
        return prior && (!cue || prior.named && prior.subject===cue.subject)
      })
      if (previous) return cue?'update':'inferred'
    }
  }
  if (explicit && /^(?:进展|准备得|改期了|延期了|进入|晋级了|顺利|不顺利|开始了)/.test(s)) return 'update'
}
export function samePet(a:string,b:string) {
  const first=petSpecies(a), second=petSpecies(b)
  return !first || !second || first===second
}

export function restorePause(m:Mind,item:Memory) {
  const key=item.kind==='经历' && goal(item.value)
  if (!key) return
  delete item.paused
  for (const turn of timeline(m,item)) {
    const state=lifeProgress(turn.text,key)
    if (state==='pause') item.paused=true
    if (state==='resume' || state==='done') delete item.paused
  }
}

export function progressCorrection(m:Mind,text:string,now:number) {
  const match=text.trim().match(/^(?:我)?刚才说错了[，,：:]\s*([\s\S]*)$/)
  if (!match) return
  const last=m.turns.at(-1)
  const item=last && m.memories.find(x=>x.kind==='经历' && x.updates?.at(-1)===last.id)
  if (!last || !item) return
  const value=match[1].trim()
  const error='无法确认这是同一件事的进展，原记录没有变化。'
  if (now<last.at || now-last.at>20*60000 || last.local || last.tool || !value) return {error}
  // Validate against the state before this update, so a mistaken completion
  // can be undone and the mistaken text cannot justify its own replacement.
  const prior={...item,updates:item.updates!.slice(0,-1),closed:false}
  const before={...m,turns:m.turns.slice(0,-1),memories:m.memories.map(x=>x===item?prior:x)}
  restorePause(before,prior)
  const link=continuation(before,value,now)
  if (!link || link.item!==prior || link.inferred) return {error}
  return {last,item,value,closed:link.closed,paused:link.paused}
}

// Memories are stored newest first. Explicit ordinal recall still sees earlier occurrences.
export function supersededAnnouncements(m:Mind) {
  const seen=new Set<string>()
  const superseded=new Set<string>()
  for (const item of m.memories) {
    if (!upcoming.test(item.value)) continue
    if (seen.has(item.value)) superseded.add(item.id)
    seen.add(item.value)
  }
  return superseded
}

export function continuation(m:Mind,text:string,now:number,context?:string) {
  if (!canLearn(m,text)) return
  const value=text.replace(/[。！! ]+$/,'')
  if (relation(value)||goal(value)) return
  const hits:{item:Memory;closed:boolean;paused?:boolean;inferred?:boolean}[]=[]
  const superseded=supersededAnnouncements(m)
  let exams=0
  for (const item of m.memories) {
    if (!context && superseded.has(item.id)) continue
    if (context && item.id!==context || item.closed || privateMessage(item.value)) continue
    const person=item.kind==='关系' && relation(item.value)
    const who=person?mention(value,person):undefined
    if (who?.subject && (relatedTopic(who.rest) ||
      /^(?:今天|昨天|最近|刚|也|很|最)?(?:养了|毕业了|搬家了|入职了|考上了|在准备|通过了)/.test(who.rest)))
      hits.push({item,closed:false})
    const key=item.kind==='经历' && goal(item.value)
    if (!key || now<item.at || (!context && now-item.at>eventWindow)) continue
    if (key==='养宠物' && !samePet(item.value,value)) continue
    if (academic.test(key)) exams++
    const answering=m.prompt?.source===item.id && m.prompt.text && canGreet(m,now)
    const state=(answering || context) && /^(?:结束了|通过了|没过|过了|取消了)$/.test(value)
      ?'done':progress(m,item,value,key)
    // A visible question disambiguates a bare completion, never an explicit topic change.
    if (answering && state==='done' && /^(?:考完了|面试完了|比完了|答辩完了|上岸了)$/.test(stripTime(value)))
      return {item,closed:true}
    if (item.paused && state==='update') continue
    if (state && !(state==='inferred' && item.declined))
      hits.push({item,closed:state==='done',paused:state==='pause',inferred:state==='inferred'})
  }
  if (hits.length!==1 || hits[0].inferred && exams!==1) return
  return hits[0]
}
