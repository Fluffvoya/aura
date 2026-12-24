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

// Match only explicit preferences. A user's mood never changes their baseline.
export function resolveStyle(m:Mind,text:string,tone:Tone,now:number):Style {
  const direct=request(text)
  if (direct) return direct.reset && direct.tone?m.style:direct.style
  const last=m.turns.at(-1)
  if (tone==='平静' && last && !last.local && !last.tool && !isStyleCue(last.text) &&
      now>=last.at && now-last.at<20*60000 && ['低落','紧张','疲惫'].includes(last.tone) &&
      !/放松了|好多了|不紧张|不累了|不难过|不担心/.test(text))
    tone=last.tone
  if (tone!=='平静') {
    for (let i=m.turns.length-1;i>=0;i--) {
      const cue=saved(m.turns[i])
      if (cue?.reset && (!cue.tone || cue.tone===tone)) return m.style
      if (cue?.tone===tone) return cue.style
    }
  }
  return m.style
}
