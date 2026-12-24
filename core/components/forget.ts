import type {Memory,Mind} from '../../packages/contracts/mind.ts'
import {goal,preferenceTopic,negativePreference,relation,topicKey,mention} from './conversation.ts'
import {eventOccurrence} from './continuity.ts'


// Only compare complete labels. A progress fragment, a recent mention or a
// similar activity is insufficient evidence for deleting a whole timeline.
function matches(item:Memory,target:string) {
  if (item.value===target) return true
  switch (item.kind) {
    case '经历': return goal(item.value)===target || target==='求职' && goal(item.value)==='找工作'
    case '称呼': return target==='我的名字' || target==='我的称呼' || item.value==='我叫'+target
    case '关系': {
      const who=relation(item.value)
      if (!who) return false
      const match=mention(target,who)
      return !!match?.subject && !match.rest
    }
    case '偏好': {
      const topic=preferenceTopic(item.value)
      if (!topic) return false
      const requested=preferenceTopic(target)
      if (requested && negativePreference(target)!==negativePreference(item.value)) return false
      return topicKey(requested??target)===topicKey(topic)
    }
  }
}

export function forgetRequest(m:Mind,text:string):undefined|{item:Memory}|{error:string} {
  const input=text.trim().replace(/[。！! ]+$/,'')
  const command=input.match(/^(?:请你?|麻烦你?|帮我)?(?:忘掉|忘记|遗忘)[：:，, ]*([\s\S]+)$/)
  if (!command || /^(?:了|怎么|如何)|^(?:带|拿|交|做|去).*了$|[吗呢]$|[?？]/.test(command[1])) return
  const literal=command[1].trim()
  const target=literal.replace(/^关于/,'').replace(/(?:这件事|这事|这条记忆|的记忆)?吧?$/,'').trim()
  if (!target || /^(?:这|那|我|它|这条|那条|这个|那个|全部|所有.*|一切)$|[，,。！!、\n]/.test(target))
    return {error:'请一次指定一条要忘记的记忆，尽量用原话。'}
  // The final character can also be part of a noun, such as the Chinese word for "bar".
  const hits=m.memories.filter(item=>matches(item,literal) || matches(item,target))
  const occurrence=eventOccurrence(m,target)
  if (occurrence && !hits.includes(occurrence)) hits.push(occurrence)
  if (hits.length===1) return {item:hits[0]}
  return {error:hits.length?'有多条记忆符合，请用更具体的原话区分。':'没有找到能明确对应的记忆，请用原话再试。'}
}
