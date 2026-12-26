import type { Mind, MindAction, Tone, Memory, Turn } from '../../packages/contracts/mind.ts'

import { canonicalRole, householdReference, mention, canGreet, greetingTime, greetingReceipt, quietRequest, quietDeadline, allowedTopic, declinedTopic, topicCommand, invitationReply, asksName, preferenceQuestion, negativePreference, personalFact, preferenceTopic, topicKey, privateMessage, upcoming, goal, relation } from './conversation.ts'

import {isStyleCue,resolveStyle,refreshStyle} from './style.ts'
import {lifeGoal,lifeCues,petSpecies} from './life-events.ts'
import {supersededAnnouncements,summary,continuation,eventOccurrence,detail,restorePause,samePet,eventWindow,progressCorrection} from './continuity.ts'
const hour=3600000
export const freshMind=():Mind=>({
  version:0,turns:[],memories:[],style:'倾听',quietUntil:0,lastPrompt:0
})

const impulses:Record<Tone,[number,number]>={
  平静:[0,0],喜悦:[.86,.52],低落:[-.74,-.25],紧张:[-.48,.88],疲惫:[-.22,-.8],好奇:[.36,.68]
}
export function sense(text:string):Tone {
  if (/不再紧张|不紧张|不累了|并不累|不难过|不担心|放松了/.test(text)) return '平静'
  if (/紧张|害怕|焦虑|担心|心慌|不安|压力/.test(text)) return '紧张'
  if (/不开心|不高兴|难过|伤心|失落|孤独|难受|委屈|低落|失败|糟糕/.test(text)) return '低落'
  if (/累|疲惫|困了|没力气/.test(text)) return '疲惫'
  if (/开心|高兴|做到了|终于|成功|太棒|幸福|好耶/.test(text)) return '喜悦'
  if (/好奇|想知道|为什么|怎么会/.test(text)) return '好奇'
  return '平静'
}

// Recompute from surviving events, so deleting a turn removes its emotional trace.
export function feeling(m:Mind,now:number) {
  let fast=0, slow=0, energy=0
  for (const turn of m.turns.slice(-80)) {
    const [pleasant,active]=impulses[turn.tone]
    const age=Math.max(0,now-turn.at)/hour
    fast+=pleasant*Math.exp(-age/1.5)
    slow+=pleasant*Math.exp(-age/30)
    energy+=active*Math.exp(-age/3)
  }
  const mood=Math.tanh(slow*.29)
  const valence=Math.tanh(fast*.77+mood*.45)
  const arousal=Math.tanh(energy)
  const name=valence>.32?'明快':valence<-.3?'关切':arousal>.38?'专注':arousal<-.35?'轻柔':'平静'
  return {valence,arousal,mood,name}
}
function required(text:string) {
  if (typeof text!=='string'||!text.trim()||text.length>2000) throw Error('invalid')
  return text.trim()
}
function kind(text:string):Memory['kind'] {
  if (relation(text)) return '关系'
  return /^(我叫|叫我|我的名字是)/.test(text)?'称呼':/喜欢|偏好|讨厌|习惯/.test(text)?'偏好':'经历'
}
function words(text:string) {
  const cleaned=text.toLowerCase().replace(/记不记得|还记得|记住|记得|喜欢|什么|那个|上次|今天|明天|昨天|之前|最近|关于|我的|我想|我在|我有|我也|一下|其实|有点|你说/g,' ')
  const parts=cleaned.match(/[\p{Script=Han}]+|[a-z0-9]+/gu)??[]
  return new Set(parts.flatMap(p=>/^[a-z0-9]/.test(p)?[p]:
    Array.from({length:p.length-1},(_,i)=>p.slice(i,i+2))))
}

// Only expand unambiguous, curated synonyms. No derived index survives correction.
const groups=[
  ['散步','遛弯','漫步'],['跑步','慢跑','晨跑','夜跑'],['自行车','单车'],
  ['电影','影片','观影'],['读书','阅读','看书'],['摄影','拍照','拍摄照片'],
  ['旅行','旅游','出游'],['烹饪','做饭','下厨'],['音乐','听歌','听曲'],
  ['绘画','画画','作画'],['睡觉','睡眠','入睡'],['加班','延时工作']
]
function preferenceKey(value:string) {
  const topic=preferenceTopic(value)
  return topic && topicKey(topic)
}
// Replay only explicit, named boundaries. A refusal of "this" stays with
// its source. Reopening a narrower topic cannot lift a broader refusal.
function boundaryKey(topic:string) {
  if (topic==='求职') return '找工作'
  return groups.find(g=>g.includes(topic))?.[0]??topicKey(topic)
}
function covers(topic:string,item:Pick<Memory,'kind'|'value'>) {
  const aliases=groups.find(g=>g.includes(topic))??[topic]
  return aliases.some(word=>item.value.includes(word)) ||
    item.kind==='偏好' && preferenceKey(item.value)===topic ||
    item.kind==='经历' && goal(item.value)===topic
}
function blockedTopics(m:Mind) {
  const blocked=new Set<string>()
  for (const t of m.turns) {
    if (t.local && t.reason!=='话题边界' || t.tool || !/主动|再问|再提|再聊/.test(t.text)) continue
    const denied=invitationReply(t.text)==='never' && declinedTopic(t.text)
    const allowed=allowedTopic(t.text)
    if (denied) blocked.add(boundaryKey(denied))
    if (allowed) blocked.delete(boundaryKey(allowed))
  }
  return [...blocked]
}
// A named boundary can apply to recent progress without applying to the
// whole goal. Check only the evidence that would be sent this time.
export function greetingBlocked(m:Mind,item:Memory,blocked=blockedTopics(m)) {
  if (!blocked.length) return false
  const evidence={kind:item.kind,value:summary(m,item)}
  return blocked.some(topic=>covers(topic,item) || covers(topic,evidence))
}
export const associationLimit=128
function topicGroups(text:string) {
  return /不想/.test(text)?[]:groups.filter(group=>group.some(word=>text.includes(word)))
}
function associate(m:Mind,text:string) {
  const cues=topicGroups(text)
  if (!cues.length) return
  let result
  for (const item of m.memories.slice(0,associationLimit)) {
    const group=cues.find(g=>g.some(word=>item.value.includes(word)))
    if (!group || item.kind==='关系' || item.kind==='称呼' || privateMessage(item.value)) continue
    if (result) return // Two plausible sources: abstain.
    result={item,reason:'近义线索「'+group.find(w=>text.includes(w))+'」与「'+group.find(w=>item.value.includes(w))+'」'}
  }
  return result
}

// "Tomorrow" refers to the local day of the introduction, not a later update.
function repeatedAnnouncement(m:Mind,item:Memory,now:number) {
  if (!upcoming.test(item.value)) return true
  const introduced=m.turns.find(t=>t.id===item.id)?.at??item.at
  return new Date(introduced).toDateString()===new Date(now).toDateString()
}

function retrieve(m:Mind,text:string,now:number) {
  const role=householdReference(text)
  let named=!!role
  const people=m.memories.filter(item=>{
    const person=item.kind==='关系' && relation(item.value)
    if (!person || !role && !text.includes(person.person)) return false
    named=true
    return mention(text,person)
  })
  if (named) return people.length===1?people[0]:null
  // A reference to another person or a hypothetical situation is not a
  // request to disclose the user's timeline, even when words overlap.
  if (/^(?:听说|据说|如果|假如|要是|比如|假设)|^(?:最近|今天|昨天)?(?:我(?:的)?|一位|一个)?(?:朋友|同事|同学|室友|别人|他|她|小伙伴|姐姐|哥哥|爸爸|妈妈)/.test(text)) return null
  if (/^(?:我)?(?:帮|替|代)(?:我(?:的)?|一位|一个)?(?:朋友|同事|同学|室友|别人|他|她|小伙伴|姐姐|哥哥|爸爸|妈妈)(?:来)?问/.test(text) ||
      /(?:用|的)(?:英语|英文|日语|法语|中文)(?:怎么说|怎么写|是什么)[呢呀啊？?。 ]*$/.test(text)) return null
  const explicit=text.match(/^(?:你)?(?:还)?记得我?(.+?)(?:的进展|的事)?(?:吗|么)?[？?。]*$/)
  if (explicit) {
    const occurrence=eventOccurrence(m,explicit[1])
    if (occurrence!==undefined) return occurrence
  }
  const recall=/记得|之前|上次|当时/.test(text)
  const ask=preferenceQuestion(text)
  const topics=ask?[]:lifeCues(text)
  if (topics.length>1) return null
  const superseded=supersededAnnouncements(m)
  const active=ask?[]:m.memories.filter(item=>{
    if (superseded.has(item.id)) return false
    const key=!item.closed && item.kind==='经历' && goal(item.value)
    if (key && lifeGoal(item.value) && !recall && (now<item.at || now-item.at>eventWindow)) return false
    return key && (text.includes(key) || topics.includes(key)) &&
      (key!=='养宠物' || samePet(item.value,text))
  })
  if (active.length) return active.length===1?active[0]:null
  // Strip generic cues before forming bigrams so even a partial overlap
  // such as "我正" in two unrelated "我正在准备…" messages cannot match.
  const query=words(recall?text:text.replace(/正在|准备|上午|下午|早上|晚上|中午|今晚|明早|周末|开始|结束|完成|终于|紧张|失落/g,' '))
  const cues=topicGroups(text)
  const related=cues.length===1?cues[0]:undefined
  const name=asksName.test(text)
  const specific=ask?.specific
  const preference=ask && !specific
  const general=/^(你)?(都)?(还)?记得(我|什么|哪些|我说过什么)?[吗呢呀？?。 ]*$/.test(text)
  let best:Memory|undefined, high=0, tied=false
  for (const [index,item] of m.memories.entries()) {
    if (ask && item.kind!=='偏好') continue
    if (ask && !specific && (negativePreference(item.value)!==ask.negative ||
        ask.action && !preferenceTopic(item.value)?.startsWith(ask.action))) continue
    const life=item.kind==='经历' && lifeGoal(item.value)
    if (life && !general && (!recall || !topics.includes(life) ||
        life==='养宠物' && !samePet(item.value,text))) continue
    const tags=words(item.value)
    let score=0
    for (const tag of query) if (tags.has(tag)) score++
    // Break a context tie (e.g. two rainy-day activities) only when both
    // the context and a related activity occur in the same source.
    if (score && related && index<associationLimit && !general &&
        (item.kind==='偏好' || item.kind==='经历') && !privateMessage(item.value) &&
        related.some(word=>item.value.includes(word) && !text.includes(word))) score+=0.5
    if (specific) score=item.kind==='偏好' && preferenceKey(item.value)===topicKey(specific)?4:0
    else if (name || preference) score=item.kind===(name?'称呼':'偏好')?4:0
    if (!score && !general) continue
    if (general || name || preference)
      score+=.2/(1+Math.max(0,now-item.at)/hour)
    if (score>high) { high=score; best=item; tied=false }
    else if (score===high) tied=true
  }
  // A tied topic is not a miss: don't fall back to a looser synonym or greeting.
  if (tied && !general && !name && !preference) return null
  if (!best && !ask && recall) {
    const hits=m.memories.filter(item=>item.updates && (lifeGoal(item.value)!=='养宠物' || samePet(item.value,text)) && detail(m,item,text))
    if (hits.length) return hits.length===1?hits[0]:null
  }
  return best??(ask?null:undefined)
}

export function prepareTurn(m:Mind,action:Extract<MindAction,{type:'say'}>,now:number):Turn {
  const text=required(action.text)
  const cue=isStyleCue(text)
  const tone=action.tone??(cue?'平静':sense(text))
  if (typeof tone!=='string' || !Object.hasOwn(impulses,tone)) throw Error('invalid')
  const style=resolveStyle(m,text,tone,now)
  const previous=m.turns.at(-1)
  const recent=previous && now>=previous.at && now-previous.at<20*60000
  const turn:Turn={id:crypto.randomUUID(),text,tone,at:now,style,explicit:!!action.tone,reply:'',reason:''}
  if (action.local || privateMessage(text)) turn.local=true
  const context=action.context && m.memories.find(x=>x.id===action.context)
  if (action.context && !context) throw Error('stale')
  if (action.volume!==undefined) {
    if (!['轻','中','响'].includes(action.volume)) throw Error('invalid')
    turn.volume=action.volume
  }
  // Collect possible evidence only. The runtime handles replies and local tool cards.
  if (context) turn.source=context.id
  else if (!turn.local && !invitationReply(text) && !allowedTopic(text) && !cue &&
    !/别提|不要提|不想聊|别联想|不要联想|^(不是|不对|猜错了|忘记|忘掉|删除)/.test(text)) {
    const fact=personalFact(m,text)
    if (fact?.kind==='称呼' || fact?.kind==='偏好') return turn
    if (fact?.kind==='关系' || fact && goal(fact.value)) return turn
    const link=continuation(m,text,now)
    if (link) {
      turn.source=link.item.id
      if (link.inferred) turn.reason='省略目标的进展'
      return turn
    }
    if (recent && previous.source && !previous.local && !previous.tool &&
        /^(?:后来呢|然后呢|还有呢|你怎么看|那我该怎么办|那件事呢|接着说|继续说)[呀啊呢吧。！？!? ]*$/.test(text) &&
        m.memories.some(x=>x.id===previous.source && !x.declined)) {
      turn.source=previous.source
      return turn
    }
    const direct=retrieve(m,text,now)
    if (direct===null) return turn
    const match=direct?undefined:associate(m,text)
    turn.source=direct?.id??match?.item.id
    turn.reason=match?.reason??''
    if (!turn.source && /^(你好|嗨|早安|晚上好|晚安)[呀啊！!。 ]*$/.test(text))
      turn.source=m.memories.find(x=>x.kind==='称呼')?.id
    if (!turn.source && recent && /^(刚才|上一句|我刚才|我刚刚).*(说了什么|说的是什么|说什么)/.test(text))
      turn.source=previous.id
    if (!turn.source && m.prompt?.text && canGreet(m,now) &&
      /^(?:嗯+|好呀|还好|还行|还不错|挺好|有点失落|还没出结果|挺顺利|很顺利|不太顺利|结束了|通过了|没过|过了|聊聊吧|可以聊聊)[的啊呀呢吧]*(?:[，, ]*谢谢(?:你)?(?:关心)?)?[。！! ]*$/.test(text))
      turn.source=m.prompt.source
  }
  return turn
}

function unlink(m:Mind,id:string) {
  if (m.prompt?.source===id) delete m.prompt
  const invalid=new Set([id])
  for (const t of m.turns) if (t.source===id || t.history?.some(h=>invalid.has(h))) {
    invalid.add(t.id)
    delete t.history
    delete t.engine
    delete t.greeting
    delete t.source
    delete t.tool
    t.reply=''
    t.reason='已失效'
  }
}
// Learn only from user input, never from generated text.
export function appendTurn(m:Mind,turn:Turn,context?:string) {
  // Keep the visible question with its answer. It shares the original source's lifetime.
  if (m.prompt?.text && m.prompt.source===turn.source && canGreet(m,turn.at)) turn.greeting=m.prompt.text
  const fact=turn.local || turn.tool?undefined:personalFact(m,turn.text)
  const link=!turn.local && !turn.tool && continuation(m,turn.text,turn.at,context)
  if (link && (!turn.source || link.item.id===turn.source)) {
    // Local continuity is independent of permission to send evidence to a provider.
    turn.source=link.item.id
    const item=link.item
    item.updates??=[]
    item.updates.push(turn.id)
    item.at=turn.at
    item.revision++
    if (link.closed) item.closed=true
    if (link.paused) item.paused=true
    else delete item.paused
  }
  const decline=invitationReply(turn.text)
  if (decline) {
    if (decline==='never') {
      const topic=declinedTopic(turn.text)
      const last=m.turns.at(-1)
      const recent=last && turn.at>=last.at && turn.at-last.at<20*60000
      const source=m.prompt?.text && canGreet(m,turn.at)?m.prompt.source:
        recent?last.source??last.id:undefined
      if (topic) {
        for (const x of m.memories) if (covers(boundaryKey(topic),x)) x.declined=true
      } else {
        const item=m.memories.find(x=>x.id===source)
        if (item) item.declined=true
      }
    }
    m.quietUntil=Math.max(m.quietUntil,turn.at+24*hour)
  }
  const person=fact?.kind==='关系' && relation(fact.value)
  const life=fact?.kind==='经历' && lifeGoal(fact.value)
  const duplicate=fact && m.memories.find(x=>{
    if (x.closed || life && turn.at-x.at>eventWindow) return false
    if (life && x.kind==='经历' && lifeGoal(x.value)===life &&
        (life!=='养宠物' || petSpecies(x.value)===petSpecies(fact.value))) return true
    if (x.value===fact.value) return repeatedAnnouncement(m,x,turn.at)
    const prior=person && x.kind==='关系' && relation(x.value)
    return person && prior && person.person===prior.person && canonicalRole(person.role)===canonicalRole(prior.role)
  })
  // Repeating a fact is not a new milestone, but its reply still depends on
  // the source. Keep it out of ordinary history and invalidate it on removal.
  if (duplicate && !link && !turn.source) turn.source=duplicate.id
  if (!link && fact && !duplicate) {
    const topic=fact.kind==='偏好' && preferenceKey(fact.value)
    const replaced=m.memories.filter(x=>fact.kind==='称呼'?x.kind==='称呼':
      topic && x.kind==='偏好' && preferenceKey(x.value)===topic)
    for (const prior of replaced) {
      unlink(m,prior.id)
      const old=m.turns.find(t=>t.id===prior.id)
      if (old) old.local=true
      m.memories=m.memories.filter(x=>x!==prior)
    }
    const blocked=blockedTopics(m)
    m.memories.unshift({...fact,id:turn.id,at:turn.at,revision:1,pinned:replaced.some(x=>x.pinned),
      ...(replaced.some(x=>x.declined) || blocked.some(topic=>covers(topic,fact))?{declined:true}:{})})
  }
  m.turns.push(turn)
  if (isStyleCue(turn.text)) refreshStyle(m)
  const allowed=(!turn.local || turn.reason==='话题边界') && !turn.tool && allowedTopic(turn.text)
  if (allowed) {
    const blocked=blockedTopics(m)
    for (const item of m.memories) if (covers(boundaryKey(allowed),item) &&
        item.declined && !blocked.some(topic=>covers(topic,item))) {
      delete item.declined
      delete item.greetedThrough
    }
  }
  delete m.prompt
}

export function applyMind(m:Mind,a:Exclude<MindAction,{type:'say'}>,now:number) {
  switch (a.type) {
    case 'topicBoundary': {
      const text=required(a.text)
      const command=topicCommand(text)
      if (!command) throw Error('invalid')
      const reply=command.enabled?'已解除这条话题限制。其他限制和免打扰仍然有效。':
        '以后不会主动聊这个话题。接下来 24 小时也不会主动问候。'
      appendTurn(m,{id:crypto.randomUUID(),text,at:now,tone:'平静',explicit:false,style:m.style,
        local:true,reason:'话题边界',reply})
      break
    }
    case 'greetingWindow': {
      const text=required(a.text)
      const quietEnd=quietRequest(text,now)
      const reply=quietEnd===undefined?greetingReceipt(text):quietEnd===0?
        '已取消临时免打扰。原有问候时段、话题限制和忙碌时的暂停仍然有效。':
        '已暂停主动问候至当地时间 '+new Date(Math.max(quietEnd,quietDeadline(m))).toLocaleDateString('zh-CN')+' 零点。日程提醒照常。'
      if (!reply) throw Error('invalid')
      m.turns.push({id:crypto.randomUUID(),text,at:now,tone:'平静',explicit:false,style:m.style,
        local:true,reason:'问候时间',reply,...(quietEnd===undefined?{}:{quietEnd})})
      delete m.prompt
      break
    }
    case 'correctProgress': {
      const change=progressCorrection(m,a.text,now)
      if (!change || !change.last || change.last.id!==a.id) throw Error('stale')
      const {last,item,value,closed,paused}=change
      if (m.prompt?.source===item.id) delete m.prompt
      last.originalText??=last.text
      last.text=value
      last.tone=sense(value)
      last.explicit=false
      last.reply=''
      last.reason='已修正'
      delete last.history
      delete last.engine
      delete last.greeting
      last.source=item.id
      item.at=last.at=now
      item.revision++
      if (closed) item.closed=true
      else delete item.closed
      if (paused) item.paused=true
      else delete item.paused
      break
    }
    case 'revisit': {
      const item=m.memories.find(x=>x.id===a.id)
      if (!item || typeof a.enabled!=='boolean') throw Error('invalid')
      if (a.enabled && item.declined) delete item.greetedThrough
      item.declined=!a.enabled
      if (!a.enabled && m.prompt?.source===item.id) delete m.prompt
      break
    }
    case 'keep': {
      const turn=m.turns.find(x=>x.id===a.id)
      if (!turn || m.memories.some(x=>x.id===a.id || x.updates?.includes(a.id))) throw Error('stale')
      const value=required(turn.text.replace(/^(请|帮我)?记住[：:，, ]*/,''))
      const category=kind(value)
      if (category==='称呼' && m.memories.some(x=>x.kind==='称呼')) throw Error('nameExists')
      m.memories.unshift({id:turn.id,at:now,value,revision:1,kind:category,pinned:false})
      break
    }
    case 'delete': case 'forget': case 'correct': case 'pin': {
      const mem=m.memories.find(x=>x.id===a.id)
      if (a.type==='delete'||a.type==='forget') {
        const removed=m.turns.find(x=>x.id===a.id)
        if (!removed) throw Error('stale')
        const parent=m.memories.find(x=>x.updates?.includes(a.id))
        if (parent) {
          unlink(m,parent.id)
          if (parent.updates?.at(-1)===a.id) delete parent.closed
          parent.updates=parent.updates?.filter(id=>id!==a.id)
          restorePause(m,parent)
          const last=parent.updates?.at(-1)??parent.id
          parent.at=m.turns.find(t=>t.id===last)?.at??parent.at
          parent.revision++
        }
        unlink(m,a.id)
        m.memories=m.memories.filter(x=>x.id!==a.id)
        m.turns=m.turns.filter(x=>x.id!==a.id && !mem?.updates?.includes(x.id))
        refreshStyle(m,removed)
        break
      }
      if (!mem) throw Error('stale')
      if (a.type==='pin') mem.pinned=!mem.pinned
      else if (a.type==='correct') {
        const value=required(a.value)
        if (kind(value)==='称呼' && m.memories.some(x=>x!==mem&&x.kind==='称呼')) throw Error('nameExists')
        unlink(m,mem.id)
        for (const t of m.turns) if (mem.updates?.includes(t.id)) t.local=true
        delete mem.updates
        delete mem.closed
        delete mem.paused
        Object.assign(mem,{value,kind:kind(value),revision:mem.revision+1,at:now})
      }
      break
    }
    case 'pauseMemory':
      if (typeof a.paused!=='boolean') throw Error('invalid')
      if (a.paused) m.pausedMemory=true
      else delete m.pausedMemory
      break
    case 'dismiss': {
      if (!m.prompt) throw Error('stale')
      const mem=m.memories.find(x=>x.id===m.prompt!.source)
      if (a.permanent && mem) mem.declined=true
      delete m.prompt
      m.quietUntil=now+24*hour
      break
    }
    case 'cancelTool': {
      const t=m.turns.find(t=>t.id===a.id)
      if (!t?.tool || t.resolution) throw Error('stale')
      t.resolution='cancelled'
      break
    }
    case 'clear': Object.assign(m,freshMind(),{version:m.version}); delete m.prompt; delete m.pausedMemory; break
    default: throw Error('invalid')
  }
  m.version++
}

// Old profiles used false both for untouched memories and for rejected follow-ups.
export function migrateInitiative(m:Mind) {
  const legacy=m as Mind & {initiative?:boolean}
  if (legacy.initiative===undefined) return
  for (const item of legacy.memories) {
    const old=item as Memory & {revisit?:boolean}
    if (old.asked!==undefined && old.revisit===false) old.declined=true
    delete old.revisit
  }
  delete legacy.initiative
}

export function restedSinceChat(m:Mind,now:number) {
  return now-(m.turns.at(-1)?.at??0)>=4*hour
}

export function reflect(m:Mind,now:number) {
  if (m.prompt && now-m.prompt.at>=24*hour) {
    delete m.prompt
    m.version++
  }
  if (now-m.lastPrompt<24*hour || !restedSinceChat(m,now) || m.prompt || !greetingTime(m,now)) return
  const superseded=supersededAnnouncements(m)
  const candidates=m.memories.filter(x=>!superseded.has(x.id) && !x.declined && !x.closed && !x.paused && x.kind!=='称呼' && x.kind!=='关系' && !privateMessage(x.value) &&
    (x.greetedThrough===undefined || x.at>x.greetedThrough) &&
    (!goal(x.value) || now-x.at<14*24*hour) &&
    now-x.at>=24*hour&&(!x.asked||now-x.asked>=7*24*hour) &&
    (!upcoming.test(x.value) || now-x.at<72*hour && x.asked===undefined))
    .sort((a,b)=>Number(upcoming.test(b.value))-Number(upcoming.test(a.value)) ||
      b.at-a.at)
  if (!candidates.length) return
  const blocked=blockedTopics(m)
  const item=candidates.find(x=>!greetingBlocked(m,x,blocked))
  if (item) {
    m.prompt={source:item.id,at:now}
    m.lastPrompt=item.asked=now
    m.version++
  }
}
