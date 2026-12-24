import type { Mind, MindAction, Tone, Memory, Turn } from '../../packages/contracts/mind.ts'

import { invitationReply, asksName, asksPreference, personalFact, preferenceTopic, privateMessage, styleRequest } from './conversation.ts'

const hour=3600000
export const freshMind=():Mind=>({
  version:0,turns:[],memories:[],style:'倾听',initiative:false,quietUntil:0,lastPrompt:0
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
  if (m.associations===false || /不想/.test(text)) return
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

export function respond(m:Mind,action:Extract<MindAction,{type:'say'}>,now:number):Turn {
  const text=required(action.text)
  const tone=action.tone??sense(text)
  if (typeof tone!=='string' || !Object.hasOwn(impulses,tone)) throw Error('invalid')
  const style=m.style
  const state=feeling(m,now)
  const previous=m.turns.at(-1)
  const recent=previous && now>=previous.at && now-previous.at<20*60000
  const turn:Turn={id:crypto.randomUUID(),text,tone,at:now,style,explicit:!!action.tone,reply:'',reason:''}
  if (action.local || privateMessage(text)) turn.local=true
  const recall=/记得|记不记得/.test(text)||asksName.test(text)||asksPreference.test(text)
  const context=action.context && m.memories.find(x=>x.id===action.context)
  if (action.context && !context) throw Error('stale')
  if (action.volume!==undefined) {
    if (!['轻','中','响'].includes(action.volume)) throw Error('invalid')
    turn.volume=action.volume
  }
  const {tendency}=temperament(m)
  const quiet=style==='简短'||tendency==='少问'||action.volume==='轻'
  const explore=!quiet && (style==='探索'||tendency==='多问') &&
    tone!=='疲惫' && tone!=='紧张' && state.arousal<.9
  const reply=(value:string,reason:string,source?:string)=>{
    turn.reply=value
    turn.reason=reason+(tendency==='随风格'||style==='简短'?'':' · 长期反馈倾向'+tendency)+
      (action.volume==='轻'?' · 轻声时减少追问':'')
    if (source) turn.source=source
    return turn
  }
  if (/^你(现在|今天)?(的)?(心情|感觉|状态)|^你还好吗/.test(text))
    return reply('此刻偏'+state.name+'。这是根据我们最近的交流推算的模拟状态。','参考先前交流的情绪强度与间隔')
  const decline=invitationReply(text)
  if (decline) return reply(decline==='never'?'好，我不再追问了。':'好，等你想说了再聊。','尊重你的意愿')
  const request=styleRequest(text)
  if (request) return reply(request==='倾听'?'好，你说，我听着。':request==='简短'?'好，我说短点。':'好，我们一起理一理。','按你说的方式聊')
  if (privateMessage(text)) return reply('这句我不会放进长期记忆里。','本轮仅保留本地对话')
  const fact=personalFact(m,text)
  if (/^(请|帮我)?记住/.test(text))
    return reply(fact?'好，我记下了。':m.pausedMemory?'现在暂停了自动记忆，这句话只留在对话里。':'你想让我记得哪件事？','你提到了记忆')
  if (!context && fact?.kind==='称呼') return reply('好，'+fact.value.slice(2)+'。很高兴认识你。','你告诉了我怎么称呼你')
  if (!context && fact?.kind==='偏好' && !recall) {
    const topic=preferenceTopic(fact.value)
    if (topic && /不(?:再)?喜欢/.test(fact.value)) return reply('好，那就不勉强自己了。','你说起了自己的偏好')
    if (topic) return reply(explore?'你是从什么时候开始喜欢'+topic+'的？':'原来你喜欢'+topic+'啊。','你说起了自己的偏好')
  }
  if (/^(请)?(忘记|忘掉|删除)/.test(text)) return reply('可以到「记忆」选中那一条，确认遗忘。我不会仅凭这句话删除内容。','删除需要确认')
  const linked=recent && previous.source && m.memories.find(x=>x.id===previous.source)
  if (!context && linked && /^(不是|不对|猜错了|不是这件事|不是这个)[。！! ]*$/.test(text))
    return reply('好，我先放下这条联想。你想从哪里重新说起？','你否定了上一轮联想')
  if (!context && linked && /^(是的|对|对的|没错|就是这个|就是它|嗯)[。！! ]*$/.test(text)) {
    const origin=m.turns.find(t=>t.id===linked.id)
    const follow=origin?.explicit && ['低落','紧张','疲惫'].includes(origin.tone)
      ?'那次你标注了「'+origin.tone+'」。后来怎么样了？'
      :'那我们接着说。后来怎么样了？'
    return reply(quiet?'嗯，我在听。':follow,'你确认了上一轮联想',linked.id)
  }
  if (!context && /别提|不要提|不想聊|别联想|不要联想/.test(text))
    return reply('好，我们换个话题。','尊重你这次的拒绝')
  const item=context||retrieve(m,text,now)
  if (!item) {
    const match=associate(m,text)
    if (match) return reply('可能有关的是「'+match.item.value+'」。'+(explore?'你指的是这件事吗？':''),match.reason,match.item.id)
  }
  if (item) {
    if (!context && asksName.test(text) && item.kind==='称呼')
      return reply('你叫'+item.value.replace(/^(我叫|叫我|我的名字是)/,'')+'。','你告诉过我的称呼',item.id)
    if (!context && asksPreference.test(text) && item.kind==='偏好')
      return reply(item.value.replace(/^我/,'你').replace(/[。！!]+$/,'')+'。','你说过的偏好',item.id)
    const origin=m.turns.find(t=>t.id===item.id)
    if (!quiet && !recall && item.revision===1 && origin?.explicit && tone==='喜悦' && ['紧张','低落','疲惫'].includes(origin.tone))
      return reply('上次提到「'+item.value+'」时，你标注了「'+origin.tone+'」。这次听着像有好消息，和它有关吗？','同一条记忆中的感受发生了变化',item.id)
    const lead=recall?'我记得你说过':tone==='喜悦'?'听起来有好消息！我想起':'我想起你说过'
    const end=recall||quiet?'。':explore?'。这次和那时有什么不同？':'。和这件事有关吗？'
    return reply(lead+'「'+item.value+'」'+end,context?'你选中了这段记忆':recall?'你问起了以前聊过的事':'这句话与记忆有相同的线索',item.id)
  }
  if (asksName.test(text)) return reply('我还不知道该怎么称呼你。'+(quiet?'':'你希望我怎么叫你？'),'还不知道你的称呼')
  if (recall) return reply('我一时想不起来了。'+(quiet?'':'能给我一点提示吗？'),'没有匹配的记忆')
  if (/^(你好|嗨|早安|晚上好|晚安|在吗)[呀啊！!。？? ]*$/.test(text)) {
    const name=m.memories.find(x=>x.kind==='称呼')
    const greeting=text.startsWith('在吗')?'我在':text.match(/^(你好|嗨|早安|晚上好|晚安)/)?.[0]??'你好'
    const address=name?'，'+name.value.replace(/^(我叫|叫我|我的名字是)/,''):''
    return reply(greeting+address+'。'+(greeting==='晚安'?'愿你睡得安稳。':quiet?'':'今天过得怎么样？'),'问候',name?.id)
  }
  if (recent && /^(刚才|上一句|我刚才|我刚刚).*(说了什么|说的是什么|说什么)/.test(text))
    return reply('刚才你说「'+(m.memories.find(x=>x.id===previous.id)?.value??previous.text)+'」。','只引用最近 20 分钟内的上一轮',previous.id)
  if (tone==='平静' && /^(?:我)?(?:今天|现在|回家|到家|回去)?(?:就|只)?想(?:好好)?(?:躺|歇|睡|休息).{0,7}[。！!]*$/.test(text)) {
    if (recent && /开了?(?:一整天|一天|好久|一下午|一上午)的?会/.test(previous.text))
      return reply('开了这么久的会，是该歇歇了。','顺着刚才聊到的会议收住话题',previous.id)
    return reply('那就歇会儿吧，晚点再聊。','你想休息')
  }
  if (tone==='平静' && recent && previous.tone==='疲惫' && /开了?(?:一整天|一天|好久|一下午|一上午)的?会/.test(text))
    return reply('难怪这么累，光是一直听人说话就够耗神的了。','你接着说起了开会',previous.id)
  if (tone==='平静' && recent && ['低落','紧张','疲惫'].includes(previous.tone) && !/没事|好了|别提/.test(text))
    return reply('我在听。慢慢说就好，不必急着想办法。','刚才的交流让我放慢节奏',previous.id)
  const phrases:Record<Tone,[string,string]>={
    喜悦:['听起来是个值得庆祝的瞬间。','最想把哪个细节留下来？'],
    紧张:['我们可以慢一点，一次只说一件事。',''],
    疲惫:['辛苦了。想安静一会儿也可以。',''],
    低落:['听起来这件事并不好受。我在听。','你最希望哪一部分被理解？'],
    好奇:['这个问题值得慢慢想。','是什么让你开始好奇的？'],
    平静:['我在听。','你最想接着聊哪一部分？']
  }
  const [base,question]=phrases[tone]
  if (recent && previous.tone===tone && tone!=='平静' && !quiet) {
    const continuation:Record<Tone,string>={
      平静:base,喜悦:'今天的好消息还真多呀。',
      低落:'这份难过好像还在。如果你愿意，我们可以只说最难的那一小段。',
      紧张:'先不急着找答案。你可以按自己的节奏往下说。',疲惫:'我们可以先停在这里，等你想聊了再继续。',
      好奇:'接着刚才的想法，你最想先弄清哪一点？'
    }
    return reply(continuation[tone],'相邻两轮出现了相同的感受',previous.id)
  }
  const prefix=state.mood<-.22 && tone==='喜悦'?'听到这样的转折，真好。':base
  return reply(prefix+(explore?question:''),action.tone?'按你标注的感受回应':'本地词语线索与当前回应风格')
}

function unlink(m:Mind,id:string) {
  if (m.prompt?.source===id) delete m.prompt
  const invalid=new Set([id])
  for (const t of m.turns) if (t.source===id || t.history?.some(h=>invalid.has(h))) {
    invalid.add(t.id)
    delete t.history
    delete t.engine
    delete t.source
    t.reply='这条回应的依据已移除。'
    t.reason='已失效'
    delete t.feedback
    delete t.feedbackAt
  }
}
// Local and streamed turns pass through the same atomic write. Never learn from generated text.
export function appendTurn(m:Mind,turn:Turn) {
  const fact=personalFact(m,turn.text)
  const decline=invitationReply(turn.text)
  if (decline && m.prompt) {
    const item=m.memories.find(x=>x.id===m.prompt!.source)
    if (decline==='never' && item) item.revisit=false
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
    m.memories.unshift({...fact,id:turn.id,at:turn.at,revision:1,pinned:false,revisit:false})
  }
  m.turns.push(turn)
  delete m.prompt
}

export function applyMind(m:Mind,a:MindAction,now:number) {
  switch (a.type) {
    case 'say': {
      appendTurn(m,respond(m,a,now))
      break
    }
    case 'keep': {
      const turn=m.turns.find(x=>x.id===a.id)
      if (!turn || m.memories.some(x=>x.id===a.id)) throw Error('stale')
      const value=required(turn.text.replace(/^(请|帮我)?记住[：:，, ]*/,''))
      const category=kind(value)
      if (category==='称呼' && m.memories.some(x=>x.kind==='称呼')) throw Error('nameExists')
      m.memories.unshift({id:turn.id,at:now,value,revision:1,kind:category,pinned:false,revisit:false})
      break
    }
    case 'delete': case 'forget': case 'correct': case 'pin': case 'revisit': {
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
      else if (a.type==='revisit') {
        mem.revisit=!mem.revisit
        if (!mem.revisit && m.prompt?.source===mem.id) delete m.prompt
      } else if (a.type==='correct') {
        const value=required(a.value)
        if (kind(value)==='称呼' && m.memories.some(x=>x!==mem&&x.kind==='称呼')) throw Error('nameExists')
        unlink(m,mem.id)
        Object.assign(mem,{value,kind:kind(value),revision:mem.revision+1,at:now,revisit:false})
      }
      break
    }
    case 'pauseMemory':
      if (typeof a.paused!=='boolean') throw Error('invalid')
      if (a.paused) m.pausedMemory=true
      else delete m.pausedMemory
      break
    case 'associations':
      if (typeof a.enabled!=='boolean') throw Error('invalid')
      m.associations=a.enabled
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
    case 'initiative':
      if (typeof a.enabled!=='boolean') throw Error('invalid')
      m.initiative=a.enabled
      if (!a.enabled) delete m.prompt
      break
    case 'dismiss': {
      if (!m.prompt) throw Error('stale')
      const mem=m.memories.find(x=>x.id===m.prompt!.source)
      if (a.permanent && mem) mem.revisit=false
      delete m.prompt
      m.quietUntil=now+24*hour
      break
    }
    case 'clear': delete m.associations; Object.assign(m,freshMind(),{version:m.version}); delete m.prompt; break
    default: throw Error('invalid')
  }
  m.version++
}

export function reflect(m:Mind,now:number) {
  const local=new Date(now).getHours()
  if (!m.initiative || local<9 || local>=21 || now<m.quietUntil || now-m.lastPrompt<24*hour ||
    now-(m.turns.at(-1)?.at??0)<4*hour || m.prompt) return
  const item=m.memories.filter(x=>x.revisit&&now-x.at>=24*hour&&(!x.asked||now-x.asked>=7*24*hour))
    .sort((a,b)=>Number(b.pinned)-Number(a.pinned)||a.at-b.at)[0]
  if (item) {
    m.prompt={source:item.id,at:now}
    m.lastPrompt=item.asked=now
    m.version++
  }
}
