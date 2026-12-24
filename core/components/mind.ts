import type { Mind, MindAction, Tone, Memory, Turn } from '../../packages/contracts/mind.ts'

import { invitationReply, asksName, asksPreference, personalFact, preferenceTopic, privateMessage, styleRequest } from './conversation.ts'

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
  return /^(我叫|叫我|我的名字是)/.test(text)?'称呼':/喜欢|偏好|讨厌|习惯/.test(text)?'偏好':'经历'
}
function words(text:string) {
  const cleaned=text.toLowerCase().replace(/记不记得|还记得|记住|记得|喜欢|什么|那个|上次|今天|之前|最近|关于|我的|我想|一下|其实|有点|你说/g,' ')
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
export const associationLimit=128
function associate(m:Mind,text:string) {
  if (/不想/.test(text)) return
  const cues=groups.filter(group=>group.some(word=>text.includes(word)))
  if (!cues.length) return
  let result
  for (const item of m.memories.slice(0,associationLimit)) {
    const group=cues.find(g=>g.some(word=>item.value.includes(word)))
    if (!group) continue
    if (result) return // Two plausible sources: abstain.
    result={item,reason:'近义线索「'+group.find(w=>text.includes(w))+'」与「'+group.find(w=>item.value.includes(w))+'」'}
  }
  return result
}

// At most one vote per UTC day. Recompute after removal, without a second profile store.
export function temperament(m:Mind) {
  const days=new Map<number,Turn>()
  for (const turn of m.turns) {
    if (!turn.feedback || turn.feedbackAt===undefined) continue
    const day=Math.floor(turn.feedbackAt/(24*hour))
    if ((days.get(day)?.feedbackAt??-Infinity)<=turn.feedbackAt) days.set(day,turn)
    if (days.size>14) days.delete(Math.min(...days.keys()))
  }
  const votes=[...days.values()]
  const score=votes.reduce((sum,t)=>sum+(t.feedback==='多问'?1:-1),0)
  return {days:votes.length, tendency:score>=3?'多问':score<=-3?'少问':'随风格'}
}

function retrieve(m:Mind,text:string,now:number) {
  const query=words(text)
  const name=asksName.test(text)
  const preference=asksPreference.test(text)
  const general=/^(你)?(都)?(还)?记得(我|什么|哪些|我说过什么)?[吗呢呀？?。 ]*$/.test(text)
  let best:Memory|undefined, high=0
  for (const item of m.memories) {
    if (preference && /不喜欢|不再喜欢|讨厌/.test(item.value)) continue
    const tags=words(item.value)
    let score=0
    for (const tag of query) if (tags.has(tag)) score++
    if (name || preference) score=item.kind===(name?'称呼':'偏好')?4:0
    if (!score && !general) continue
    score+=.2/(1+Math.max(0,now-item.at)/hour)+(item.pinned ? .35 : 0)
    if (score>high) { high=score; best=item }
  }
  return best
}

export function prepareTurn(m:Mind,action:Extract<MindAction,{type:'say'}>,now:number):Turn {
  const text=required(action.text)
  const tone=action.tone??sense(text)
  if (typeof tone!=='string' || !Object.hasOwn(impulses,tone)) throw Error('invalid')
  const style=styleRequest(text)??m.style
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
  else if (!turn.local && !invitationReply(text) && !styleRequest(text) &&
    !/别提|不要提|不想聊|别联想|不要联想|^(不是|不对|猜错了|忘记|忘掉|删除)/.test(text)) {
    const direct=retrieve(m,text,now)
    const match=direct?undefined:associate(m,text)
    turn.source=direct?.id??match?.item.id
    turn.reason=match?.reason??''
    if (!turn.source && /^(你好|嗨|早安|晚上好|晚安)[呀啊！!。 ]*$/.test(text))
      turn.source=m.memories.find(x=>x.kind==='称呼')?.id
    if (!turn.source && recent && /^(刚才|上一句|我刚才|我刚刚).*(说了什么|说的是什么|说什么)/.test(text))
      turn.source=previous.id
    if (!turn.source && m.prompt?.text) turn.source=m.prompt.source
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
    delete t.source
    delete t.tool
    t.reply=''
    t.reason='已失效'
    delete t.feedback
    delete t.feedbackAt
  }
}
// Learn only from user input, never from generated text.
export function appendTurn(m:Mind,turn:Turn) {
  const fact=personalFact(m,turn.text)
  const decline=invitationReply(turn.text)
  if (decline && m.prompt) {
    const item=m.memories.find(x=>x.id===m.prompt!.source)
    if (decline==='never' && item) item.declined=true
    m.quietUntil=turn.at+24*hour
  }
  const request=styleRequest(turn.text)
  if (request) m.style=request
  if (fact && !m.memories.some(x=>x.value===fact.value)) {
    const topic=fact.kind==='偏好' && preferenceTopic(fact.value)
    const prior=m.memories.find(x=>fact.kind==='称呼'?x.kind==='称呼':
      topic && x.kind==='偏好' && preferenceTopic(x.value)===topic)
    if (prior) {
      unlink(m,prior.id)
      const old=m.turns.find(t=>t.id===prior.id)
      if (old) old.local=true
      m.memories=m.memories.filter(x=>x!==prior)
    }
    m.memories.unshift({...fact,id:turn.id,at:turn.at,revision:1,pinned:false})
  }
  m.turns.push(turn)
  delete m.prompt
}

export function applyMind(m:Mind,a:Exclude<MindAction,{type:'say'}>,now:number) {
  switch (a.type) {
    case 'keep': {
      const turn=m.turns.find(x=>x.id===a.id)
      if (!turn || m.memories.some(x=>x.id===a.id)) throw Error('stale')
      const value=required(turn.text.replace(/^(请|帮我)?记住[：:，, ]*/,''))
      const category=kind(value)
      if (category==='称呼' && m.memories.some(x=>x.kind==='称呼')) throw Error('nameExists')
      m.memories.unshift({id:turn.id,at:now,value,revision:1,kind:category,pinned:false})
      break
    }
    case 'delete': case 'forget': case 'correct': case 'pin': {
      const mem=m.memories.find(x=>x.id===a.id)
      if (a.type==='delete'||a.type==='forget') {
        if (!m.turns.some(x=>x.id===a.id)) throw Error('stale')
        unlink(m,a.id)
        m.memories=m.memories.filter(x=>x.id!==a.id)
        m.turns=m.turns.filter(x=>x.id!==a.id)
        break
      }
      if (!mem) throw Error('stale')
      if (a.type==='pin') mem.pinned=!mem.pinned
      else if (a.type==='correct') {
        const value=required(a.value)
        if (kind(value)==='称呼' && m.memories.some(x=>x!==mem&&x.kind==='称呼')) throw Error('nameExists')
        unlink(m,mem.id)
        Object.assign(mem,{value,kind:kind(value),revision:mem.revision+1,at:now})
      }
      break
    }
    case 'pauseMemory':
      if (typeof a.paused!=='boolean') throw Error('invalid')
      if (a.paused) m.pausedMemory=true
      else delete m.pausedMemory
      break
    case 'feedback': {
      const turn=m.turns.find(t=>t.id===a.id)
      if (!turn || turn.reason==='已失效') throw Error('stale')
      if (a.value===null) {
        delete turn.feedback
        delete turn.feedbackAt
      } else {
        if (a.value!=='多问' && a.value!=='少问') throw Error('invalid')
        turn.feedback=a.value
        turn.feedbackAt=now
      }
      break
    }
    case 'resetFeedback':
      for (const turn of m.turns) {
        delete turn.feedback
        delete turn.feedbackAt
      }
      break
    case 'style':
      if (!['倾听','探索','简短'].includes(a.style)) throw Error('invalid')
      m.style=a.style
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
    case 'clear': Object.assign(m,freshMind(),{version:m.version}); delete m.prompt; break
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

export function reflect(m:Mind,now:number) {
  const local=new Date(now).getHours()
  if (local<9 || local>=21 || now<m.quietUntil || now-m.lastPrompt<24*hour ||
    now-(m.turns.at(-1)?.at??0)<4*hour || m.prompt) return
  const item=m.memories.filter(x=>!x.declined && x.kind!=='称呼' && !privateMessage(x.value) &&
    now-x.at>=24*hour&&(!x.asked||now-x.asked>=7*24*hour))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.at-b.at)[0]
  if (item) {
    m.prompt={source:item.id,at:now}
    m.lastPrompt=item.asked=now
    m.version++
  }
}
