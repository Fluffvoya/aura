import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind,reflect} from '../../core/components/mind.ts'
import {localRecap} from '../../core/components/continuity.ts'
import {simulateAction} from './simulateAction.ts'
import type {Mind} from '../../packages/contracts/mind.ts'

const day=86400000
const start=+new Date(2026,4,4,10)
function say(m:Mind,text:string,days=0) {
  simulateAction(m,{type:'say',text},start+days*day)
  return m.turns.at(-1)!
}

test('a short completion answers the visible check-in when two exams are open',()=>{
  const m=freshMind()
  const other=say(m,'我在准备考研')
  const exam=say(m,'明天有考试')
  reflect(m,start+day)
  m.prompt!.text='考试怎么样？'
  const reply=say(m,'终于考完了！',1)
  assert.equal(reply.source,exam.id)
  assert.equal(reply.greeting,'考试怎么样？')
  assert.equal(m.memories.find(x=>x.id===exam.id)?.closed,true)
  assert.ok(!m.memories.find(x=>x.id===other.id)?.closed)
})

test('an unseen or expired check-in cannot break a tie between two exams',()=>{
  for (const age of [1,2]) {
    const m=freshMind()
    say(m,'我在准备考研')
    say(m,'明天有考试')
    reflect(m,start+day)
    if (age===2) m.prompt!.text='考试怎么样？'
    assert.equal(say(m,'考完了',age).source,undefined)
    assert.ok(m.memories.every(x=>!x.closed))
  }
})

test('a brief answer preserves a visible greeting without inventing a result',()=>{
  for (const text of ['还不错，谢谢关心！','不太顺利。','有点失落','还没出结果']) {
    const m=freshMind()
    const event=say(m,'明天有面试')
    reflect(m,start+day)
    m.prompt!.text='面试怎么样？'
    const answer=say(m,text,1)
    assert.equal(answer.source,event.id,text)
    assert.equal(answer.greeting,'面试怎么样？')
    assert.ok(!m.memories[0].closed)
  }
})

test('an explicit change of subject does not answer the outstanding invitation',()=>{
  const m=freshMind()
  const study=say(m,'我在准备考研')
  say(m,'明天有面试')
  reflect(m,start+day)
  m.prompt!.text='面试怎么样？'
  const reply=say(m,'考研结束了',1)
  assert.equal(reply.source,study.id)
  assert.equal(reply.greeting,undefined)
})

test('tomorrow on a later date creates a separate event even without an earlier result',()=>{
  const m=freshMind()
  const first=say(m,'明天有面试')
  say(m,'明天有面试',0.1)
  assert.equal(m.memories.length,1)
  reflect(m,start+day)
  m.prompt!.text='面试怎么样？'
  const next=say(m,'明天有面试',9)
  assert.equal(m.memories.length,2)
  assert.equal(next.source,undefined)
  assert.ok(!m.memories.find(x=>x.id===first.id)?.closed)
  reflect(m,start+10*day)
  assert.equal(m.prompt?.source,next.id)
  assert.equal(say(m,'面试完了',10).source,next.id)
  assert.match(localRecap(m,'本地回顾最近一次面试')!.body!,/面试完了/)
  assert.doesNotMatch(localRecap(m,'本地回顾最早一次面试')!.body!,/面试完了/)
})

test('a newer tomorrow supersedes an older identical announcement for proactive follow-up',()=>{
  const m=freshMind()
  say(m,'明天有比赛')
  const newer=say(m,'明天有比赛',1)
  reflect(m,start+day+8*3600000)
  assert.equal(m.prompt?.source,undefined)
  reflect(m,start+2*day)
  assert.equal(m.prompt?.source,newer.id)
})

test('a bare interview or defense completion closes the named event and stops its check-in',()=>{
  for (const subject of ['面试','答辩']) {
    const m=freshMind()
    const event=say(m,'明天有'+subject)
    assert.equal(say(m,subject+'完了',1).source,event.id)
    assert.equal(m.memories[0].closed,true)
    reflect(m,start+2*day)
    assert.equal(m.prompt,undefined)
  }
})

test('forgetting the newer occurrence restores the earlier date without merging updates',()=>{
  const m=freshMind()
  const first=say(m,'明天有面试')
  const later=say(m,'明天有面试',1)
  simulateAction(m,{type:'forget',id:later.id},start+day)
  reflect(m,start+2*day)
  assert.equal(m.prompt?.source,first.id)
  assert.equal(m.memories.length,1)
})

test('named check-in boundaries understand the addressee and remain scoped across restarts',()=>{
  for (const text of ['以后别主动问我面试的事了','请你以后不要再主动问我关于面试的事情了','以后别主动跟我聊面试了']) {
    const m=freshMind()
    const music=say(m,'我喜欢听歌')
    say(m,'明天有面试')
    simulateAction(m,{type:'topicBoundary',text},start)
    const restored=structuredClone(m)
    assert.ok(restored.memories[0].declined,text)
    reflect(restored,start+day)
    assert.equal(restored.prompt?.source,music.id)
    simulateAction(restored,{type:'topicBoundary',text:'现在可以主动问我面试的事情了'},start+day)
    assert.ok(!restored.memories[0].declined)
  }
})

test('a recipient alone never grants permission to reopen a named topic',()=>{
  const m=freshMind()
  say(m,'明天有面试')
  simulateAction(m,{type:'topicBoundary',text:'以后别主动聊面试了'},start)
  for (const text of ['现在可以主动问我这件事了','现在可以主动问我面试的事了吗？','现在可以主动跟我聊天了'])
    assert.throws(()=>simulateAction(m,{type:'topicBoundary',text},start),/invalid/)
  assert.ok(m.memories[0].declined)
})
