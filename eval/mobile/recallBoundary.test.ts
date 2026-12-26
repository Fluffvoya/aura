import test from 'node:test'
import assert from 'node:assert/strict'
import {applyMind,appendTurn,freshMind,prepareTurn,reflect} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'
import type {Mind} from '../../packages/contracts/mind.ts'

const day=86400000
const start=+new Date(2026,4,4,10)
const now=start+day
const config={base:'http://localhost',key:'',model:'mock',enabled:true,contextual:true,memory:true,history:true}
function ask(m:Mind,text:string,at=now) {
  const turn=prepareTurn(m,{type:'say',text},at)
  return {turn,...modelPrompt(m,turn,undefined,config,at)}
}
function invited(text:string) {
  const m=freshMind()
  appendTurn(m,prepareTurn(m,{type:'say',text},start))
  reflect(m,now)
  m.prompt!.text='之前那件事怎么样了？'
  return m
}

test('generic words do not send an unrelated memory or its visible greeting',()=>{
  for (const [old,text] of [
    ['我在准备考研','准备晚饭要多久？'],
    ['我在准备考研','我准备去超市'],
    ['我正在准备考研','我正在准备晚饭'],
    ['我喜欢晚上散步','晚上好'],
    ['我喜欢晚上散步','晚上几点了？'],
    ['我喜欢上午散步','上午几点了？'],
    ['明天有面试，有点紧张','面试的英文怎么说？'],
    ['最近在找工作','替朋友问一下，找工作有什么技巧？'],
    ['最近在找工作','帮我同事问问，找工作难吗？']
  ]) {
    const response=ask(invited(old),text)
    assert.equal(response.source,undefined,text)
    assert.deepEqual(response.messages.slice(1,-1),[],text)
  }
})

test('generic overlap after dismissal or expiry cannot resurrect the old subject',()=>{
  for (const dismiss of [true,false]) {
    const m=invited('我在准备考研')
    if (dismiss) applyMind(m,{type:'dismiss',permanent:true},now)
    const at=dismiss?now:now+day
    assert.deepEqual(ask(m,'准备晚饭要多久？',at).messages.slice(1,-1),[])
    const explicit=ask(m,'还记得我准备考研的事吗？',at)
    assert.equal(explicit.source,m.memories[0].id)
    assert.equal(explicit.messages.slice(1,-1).length,1)
  }
})

test('declining the current subject transmits no history and breaks short follow-ups',()=>{
  for (const text of ['先别聊面试了','我不想再聊面试了','暂时不要聊面试了','今天先不聊面试了']) {
    const m=invited('明天有面试，有点紧张')
    const result=ask(m,text)
    assert.deepEqual(result.messages.slice(1,-1),[],text)
    assert.match(result.messages[0].content,/尊重对方的边界/)
    appendTurn(m,result.turn)
    assert.equal(result.turn.greeting,undefined)
    assert.equal(m.quietUntil,now+day)
    assert.ok(!m.memories[0].declined)
    assert.deepEqual(ask(m,'然后呢',now+1000).messages.slice(1,-1),[])
  }
})

test('a refusal also stops earlier ordinary conversation from returning through history',()=>{
  const m=freshMind()
  const add=(text:string,offset:number)=>{
    const turn=ask(m,text,now+offset).turn
    turn.reply='收到'
    appendTurn(m,turn)
    return turn.id
  }
  const prior=add('刚才的问题让我很在意',0)
  assert.deepEqual(ask(m,'然后呢',now+1).history,[prior])
  add('先别聊面试了',2)
  assert.deepEqual(ask(m,'然后呢',now+3).history,[])
  const next=add('换个话题，说说海边',4)
  assert.deepEqual(ask(m,'然后呢',now+5).history,[next])
  assert.equal(m.turns.length,3)
})

test('specific overlap, explicit recall, and a real greeting answer retain their context',()=>{
  for (const [old,text] of [
    ['我喜欢晚上散步','晚上散步怎么样？'],
    ['我喜欢晚上散步','还记得我晚上喜欢做什么吗？'],
    ['我在准备考研','你记得我在准备什么吗？'],
    ['明天有面试','挺顺利的']
  ]) {
    const m=invited(old)
    const result=ask(m,text)
    assert.equal(result.source,m.memories[0].id,text)
    assert.equal(result.messages.at(-2)?.content,m.prompt!.text)
  }
})
