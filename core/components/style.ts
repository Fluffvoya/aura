import type {Mind,Style,Tone,Turn} from '../../packages/contracts/mind.ts'
import {styleRequest} from './conversation.ts'

const situations:Record<string,Tone>={
  难过:'低落',低落:'低落',伤心:'低落',不开心:'低落',
  紧张:'紧张',焦虑:'紧张',担心:'紧张',
  累:'疲惫',累了:'疲惫',很累:'疲惫',疲惫:'疲惫',
  开心:'喜悦',高兴:'喜悦',好奇:'好奇'
}
const situation=new RegExp('^(?:以后|今后)?(?:当)?我('+Object.keys(situations).join('|')+')(?:时|的时候)[，, ]*(?:希望你|请你|你就|你可以)?(.+)$')
const temporary=/^(?:今天|这次|现在|这会儿|这一轮)[，, ]*/
function request(text:string) {
  const once=temporary.test(text)
  const s=text.replace(temporary,'')
  const match=s.match(situation)
  const body=match?.[2]??s
  const tone=match?.[1] ? situations[match[1]] : undefined
  const reset=/^(?:以后|请)?恢复默认(?:的)?(?:聊天|交流|说话)方式[吧。！! ]*$/.test(body) ||
    !!match && /^(?:也)?(?:像平常一样聊|按平常的方式聊|照常聊)[吧。！! ]*$/.test(body)
  if (reset) return {once,tone,reset:true,style:'倾听' as const}
  const style=match && /^(?:只想有人听|只想你听我说|先?听我说就好|别给建议)[。！! ]*$/.test(body)
    ?'倾听':styleRequest(body)
  if (style) return {style,once,tone,reset:false}
}

export function isStyleCue(text:string):boolean {
  return !!request(text)
}

function saved(turn:Turn) {
  if (turn.local || turn.tool) return
  const cue=request(turn.text)
  if (cue && !cue.once) return cue
}

// Retain legacy profile defaults unless their last explicit source was removed.
export function refreshStyle(m:Mind,removed?:Turn):void {
  const lost=removed && saved(removed)
  for (let i=m.turns.length-1;i>=0;i--) {
    const cue=saved(m.turns[i])
    if (cue && !cue.tone) {
      m.style=cue.style
      return
    }
  }
  if (lost && !lost.tone) m.style='倾听'
}

const changeOfSubject=/(?:^|[，,。！？!?]) *(?:换个话题|说点别的|聊点别的|先不说这个|不聊这个|对了[，,]|另外[，,])|放松了|好多了|不紧张|不累了|不难过|不担心/
const listening=/^(?:我?(?:只是|只|就|就是)?想(?:倾诉|吐槽|发泄)(?:一下|几句)?|我?(?:现在)?(?:先)?(?:别|不要|不用|不想听|不需要)(?:你)?(?:急着)?(?:给我?)?(?:出主意|建议|解决方案|方案|办法)|(?:你)?(?:先|只)?听我说(?:完)?(?:就好)?|我只想有人听|(?:能不能|能|可以)(?:先)?听我说(?:完)?吗?|(?:我)?(?:只|就)想找(?:个人|人)说说话)$/
const advice=/^(?:那?我?(?:该|应该)?怎么办|(?:你)?(?:可以|能不能|能)?给我(?:点|一些|一个|个)?(?:建议|解决方案|方案|办法)|帮我(?:想想|想个|想一想)办法|我想听听?你的建议|我想要(?:一个)?解决方案|你有什么建议)$/

// Only classify an explicit request. Do not persist a passing need as a preference.
function supportRequest(text:string) {
  if (/[“”「」"]|(?:她|他|朋友|同事|老师|对方)说[，,：:]|^(?:如果|要是|假如)/.test(text)) return
  for (const part of text.split(/[，,。！？!?；;\n]/).reverse()) {
    const cue=part.trim().replace(/^(?:现在|这次|还是|这会儿)?(?:请你?|直接)?/,'').replace(/[吧呢啊了]+$/,'')
    if (changeOfSubject.test(cue)) return
    if (listening.test(cue)) return 'listen'
    if (advice.test(cue.replace(/吗$/,''))) return 'help'
  }
}

export function supportIntent(m:Mind,text:string,now:number) {
  const direct=supportRequest(text)
  if (direct) return direct
  // A short continuation can carry a listening request, never an obligation to give advice.
  let next=text
  for (const turn of m.turns.slice(-4).reverse()) {
    if (changeOfSubject.test(next) || /[？?]|怎么办|怎么做|能不能|可以吗/.test(next)) return
    if (!/^(?:嗯|是啊|对啊|然后|后来|结果|而且|还有|真的|我还是|我觉得|我就是|可是|但是)/.test(next)) return
    if (turn.local || turn.tool || turn.reason==='已失效' || turn.at>now || now-turn.at>=20*60000 ||
        /^(?:这次|这一轮)/.test(turn.text)) return
    const intent=supportRequest(turn.text)
    if (intent) return intent==='listen'?'listen':undefined
    next=turn.text
  }
}

export function inheritsSupport(last:Turn|undefined,text:string,now:number) {
  return !!last && !last.local && !last.tool && last.reason!=='已失效' && !isStyleCue(last.text) && !isStyleCue(text) &&
    now>=last.at && now-last.at<20*60000 && ['低落','紧张','疲惫'].includes(last.tone) &&
    !changeOfSubject.test(text) && supportRequest(text)!=='help'
}

// Match only explicit preferences. A user's mood never changes their baseline.
export function resolveStyle(m:Mind,text:string,tone:Tone,now:number):Style {
  const direct=request(text)
  if (direct) return direct.reset && direct.tone?m.style:direct.style
  const last=m.turns.at(-1)
  if (tone==='平静' && last && inheritsSupport(last,text,now)) tone=last.tone
  if (tone!=='平静') {
    for (let i=m.turns.length-1;i>=0;i--) {
      const cue=saved(m.turns[i])
      if (cue?.reset && (!cue.tone || cue.tone===tone)) return m.style
      if (cue?.tone===tone) return cue.style
    }
  }
  return m.style
}
