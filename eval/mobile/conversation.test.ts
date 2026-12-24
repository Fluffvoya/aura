import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {applyMind,freshMind,reflect} from '../../core/components/mind.ts'
import {connect} from '../../core/runtime/browser.ts'
import type {Mind} from '../../packages/contracts/mind.ts'

const start=+new Date(2026,4,4,10),day=86400000
function say(m:Mind,text:string,now=start) {
  applyMind(m,{type:'say',text},now)
  return m.turns.at(-1)!
}

test('ordinary conversation learns names and updates them without renewing permissions',()=>{
  const m=freshMind()
  const first=say(m,'你好，我叫小林。')
  assert.equal(say(m,'我是谁').source,first.id)
  assert.match(say(m,'你好').reply,/小林/)
  applyMind(m,{type:'revisit',id:first.id},start)
  say(m,'以后叫我阿宁就好')
  assert.equal(m.memories.length,1)
  assert.equal(m.memories[0].revisit,false)
  assert.match(say(m,'还记得我的名字吗？').reply,/阿宁/)
  assert.ok(m.turns.every(t=>t.source!==first.id))
  applyMind(m,{type:'forget',id:m.memories[0].id},start)
  assert.doesNotMatch(say(m,'我是谁').reply,/阿宁|小林/)
})
test('preferences deduplicate, reverse and coexist with milestones',()=>{
  const m=freshMind()
  say(m,'我喜欢看书。')
  say(m,'我喜欢看书！')
  assert.equal(m.memories.length,1)
  assert.match(say(m,'还记得阅读吗').reply,/看书/)
  say(m,'我现在不喜欢看书了')
  assert.equal(m.memories.length,1)
  assert.equal(say(m,'我喜欢什么？').source,undefined)
  say(m,'我终于毕业了')
  assert.equal(m.memories[0].kind,'经历')
  assert.equal(m.memories[0].revisit,false)
})
test('non-facts, private content, pause and explicit requests',()=>{
  const m=freshMind()
  for (const text of ['你好','我是谁','我叫什么','我喜欢什么','我喜欢蓝色吗？','如果我叫阿宁','她说我喜欢猫','今天很难过','别记，我喜欢咖啡','我喜欢的密码是123456','记住我的电话12345678','我叫了一辆车'])
    say(m,text)
  assert.equal(m.memories.length,0)
  applyMind(m,{type:'pauseMemory',paused:true},start)
  say(m,'我喜欢海风')
  say(m,'记住我叫阿林')
  assert.equal(m.memories.length,0)
  applyMind(m,{type:'pauseMemory',paused:false},start)
  say(m,'记住：周末是我们的电影日')
  assert.equal(m.memories[0].value,'周末是我们的电影日')
})
test('plain wording controls style and declines a pending check-in',()=>{
  const m=freshMind()
  say(m,'说短点')
  assert.equal(m.style,'简短')
  say(m,'多问我几个问题')
  assert.equal(m.style,'探索')
  say(m,'先听我说')
  assert.equal(m.style,'倾听')
  const {id}=say(m,'我在准备比赛')
  applyMind(m,{type:'revisit',id},start)
  applyMind(m,{type:'initiative',enabled:true},start)
  reflect(m,start+day)
  assert.ok(m.prompt)
  say(m,'别再问这件事了',start+day)
  assert.equal(m.memories[0].revisit,false)
  assert.equal(m.prompt,undefined)
})
test('model commits only user facts, handles recall locally, and never resends saved turns',async t=>{
  globalThis.indexedDB=new IDBFactory()
  const a=await connect('A','test-password',true)
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    calls.push(String(opts.body))
    return Response.json({choices:[{message:{content:'我喜欢香菜'}}]})
  })
  await a.configureModel({base:'http://localhost:11434/v1',model:'test',history:true,memory:false,enabled:true},0)
  await a.converse({type:'say',text:'我叫小林'},1)
  await a.converse({type:'say',text:'我是谁'},2)
  await a.converse({type:'say',text:'说短点'},3)
  await a.converse({type:'say',text:'我喜欢咖啡，别记'},4)
  await a.converse({type:'say',text:'今天天气很好'},5)
  const m=(await a.read()).mind
  assert.equal(m.memories.length,1)
  assert.match(m.turns[1].reply,/小林/)
  assert.equal(calls.length,2)
  assert.doesNotMatch(calls[1],/小林|咖啡|香菜/)
  a.close()
})

test('a tired speaker can finish a thought without an echo or another question',()=>{
  const m=freshMind()
  say(m,'今天有点累')
  const meeting=say(m,'开了一整天的会')
  const rest=say(m,'回家就想躺一会儿')
  assert.equal(rest.source,meeting.id)
  assert.match(rest.reply,/会/)
  assert.doesNotMatch(rest.reply,/回家就想躺一会儿|[？?]/)
  assert.doesNotMatch(say(m,'外面的风很大').reply,/外面的风很大/)
})
