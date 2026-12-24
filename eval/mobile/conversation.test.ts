import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {simulateAction as applyMind} from './simulateAction.ts'
import {freshMind,migrateInitiative,prepareTurn,reflect} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'
import {connect} from '../../core/runtime/browser.ts'
import type {Mind} from '../../packages/contracts/mind.ts'

const start=+new Date(2026,4,4,10),day=86400000
function say(m:Mind,text:string,now=start) {
  applyMind(m,{type:'say',text},now)
  return m.turns.at(-1)!
}

function preview(m:Mind,text:string,now=start) {
  const turn=prepareTurn(m,{type:'say',text},now)
  return modelPrompt(m,turn,undefined,{enabled:true,base:'http://localhost/v1',key:'',model:'test',
    memory:true,contextual:true,history:true},now)
}

test('reversing a preference retires old references and retains boundaries',()=>{
  const m=freshMind()
  const old=say(m,'我特别喜欢咖啡')
  applyMind(m,{type:'pin',id:old.id},start)
  reflect(m,start+day)
  say(m,'别再提这件事了',start+day)
  const cited=say(m,'我喜欢什么？',start+day)
  assert.equal(cited.source,old.id)
  const change='我现在不喜欢咖啡了'
  assert.doesNotMatch(JSON.stringify(preview(m,change,start+day)),/特别喜欢咖啡/)
  const current=say(m,change,start+day)
  assert.equal(cited.reason,'已失效')
  assert.equal(m.memories.length,1)
  assert.ok(m.memories[0].declined && m.memories[0].pinned)
  assert.equal(preview(m,'我喜欢什么？',start+day).source,undefined)
  assert.equal(preview(m,'我还喜欢咖啡吗？',start+day).source,current.id)
  reflect(m,start+10*day)
  assert.equal(m.prompt,undefined)
})

test('exact preference questions support one character and distinguish related topics',()=>{
  const m=freshMind()
  say(m,'我很喜欢猫')
  say(m,'我喜欢猫头鹰')
  const changed=say(m,'我最近讨厌猫了')
  assert.equal(m.memories.length,2)
  assert.equal(preview(m,'我喜欢猫吗？').source,changed.id)
  assert.equal(preview(m,'我喜欢什么？').source,m.memories[1].id)
})

test('a shared topic needs a distinguishing detail even when one source is pinned',()=>{
  const m=freshMind()
  const first=say(m,'我喜欢雨天散步')
  applyMind(m,{type:'pin',id:first.id},start)
  const second=say(m,'我喜欢海边散步',start+day)
  assert.equal(preview(m,'还记得散步吗？',start+day).source,undefined)
  assert.equal(preview(m,'还记得海边散步吗？',start+day).source,second.id)
})

test('time-sensitive check-ins take priority once and stay out of unrelated requests',()=>{
  const m=freshMind()
  const hobby=say(m,'我喜欢弹琴')
  applyMind(m,{type:'pin',id:hobby.id},start)
  const event=say(m,'明天有面试，有点紧张')
  reflect(m,start+day)
  assert.equal(m.prompt?.source,event.id)
  m.prompt!.text='面试还顺利吗？'
  assert.match(JSON.stringify(preview(m,'挺顺利的',start+day)),/面试还顺利吗/)
  assert.doesNotMatch(JSON.stringify(preview(m,'明天有什么安排',start+day)),/面试/)
  reflect(m,start+2*day)
  assert.equal(m.prompt?.source,hobby.id)
  applyMind(m,{type:'dismiss',permanent:true},start+2*day)
  reflect(m,start+10*day)
  assert.equal(m.prompt,undefined)
  const late=freshMind()
  say(late,'明天要考试')
  reflect(late,start+4*day)
  assert.equal(late.prompt,undefined)
})

test('distress softens the current and next neutral turn but leaves room for recovery',()=>{
  const m=freshMind()
  const instructions=(text:string,minutes=0)=>preview(m,text,start+minutes*60000).messages[0].content
  assert.match(instructions('有点难过'),/本轮避免追问/)
  say(m,'有点难过')
  assert.match(instructions('嗯',19),/本轮避免追问/)
  assert.doesNotMatch(instructions('嗯',20),/本轮避免追问/)
  assert.doesNotMatch(instructions('我好多了',2),/本轮避免追问/)
  assert.match(instructions('成功了！',2),/轻快/)
})

test('ordinary conversation learns names and updates them without prompting for names',()=>{
  const m=freshMind()
  const first=say(m,'你好，我叫小林。')
  assert.equal(say(m,'我是谁').source,first.id)
  assert.equal(say(m,'你好').source,first.id)
  say(m,'以后叫我阿宁就好')
  assert.equal(m.memories.length,1)
  assert.equal(m.memories[0].declined,undefined)
  assert.equal(say(m,'还记得我的名字吗？').source,m.memories[0].id)
  assert.ok(m.turns.every(t=>t.source!==first.id))
  applyMind(m,{type:'forget',id:m.memories[0].id},start)
  assert.equal(say(m,'我是谁').source,undefined)
})
test('preferences deduplicate, reverse and coexist with milestones',()=>{
  const m=freshMind()
  say(m,'我喜欢看书。')
  say(m,'我喜欢看书！')
  assert.equal(m.memories.length,1)
  assert.equal(say(m,'还记得阅读吗').source,m.memories[0].id)
  say(m,'我现在不喜欢看书了')
  assert.equal(m.memories.length,1)
  assert.equal(say(m,'我喜欢什么？').source,undefined)
  say(m,'我终于毕业了')
  assert.equal(m.memories[0].kind,'经历')
  assert.equal(m.memories[0].declined,undefined)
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
  say(m,'我在准备比赛')
  reflect(m,start+day)
  assert.ok(m.prompt)
  say(m,'别再提这件事了',start+day)
  assert.equal(m.memories[0].declined,true)
  reflect(m,start+10*day)
  assert.equal(m.prompt,undefined)
})
test('model commits only user facts, routes every message to the model and limits memory context',async t=>{
  globalThis.indexedDB=new IDBFactory()
  const a=await connect('A','test-password',true)
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    calls.push(String(opts.body))
    return Response.json({choices:[{message:{content:'我喜欢香菜'}}]})
  })
  await a.configureModel({base:'http://localhost:11434/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'我叫小林'},1)
  await a.converse({type:'say',text:'我是谁'},2)
  await a.converse({type:'say',text:'说短点'},3)
  await a.converse({type:'say',text:'我喜欢咖啡，别记'},4)
  await a.converse({type:'say',text:'今天天气很好'},5)
  const m=(await a.read()).mind
  assert.equal(m.memories.length,1)
  assert.equal(calls.length,5)
  assert.match(calls[1],/小林/)
  assert.match(calls[2],/说短点/)
  assert.match(calls[3],/咖啡/)
  assert.doesNotMatch(calls[4],/小林|咖啡/)
  assert.ok(m.turns.every(t=>t.engine==='model' && t.reply==='我喜欢香菜'))
  a.close()
})

test('only the model writes proactive greetings, once per prompt',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const a=await connect('local',undefined,false,()=>now)
  const calls:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    calls.push(String(opts.body))
    return Response.json({choices:[{message:{content:'模型正文'+calls.length}}]})
  })
  await a.configureModel({base:'http://localhost:11434/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'我在准备比赛'},1)
  now+=day
  await a.reconcile()
  const {mind}=await a.read()
  assert.ok(mind.prompt)
  assert.equal(mind.prompt.text,undefined)
  const ask=()=>a.followUp(mind.version,new AbortController().signal)
  await Promise.all([ask(),ask()])
  assert.equal(calls.length,2)
  assert.match(calls[1],/准备比赛/)
  assert.equal((await a.read()).mind.prompt?.text,'模型正文2')
  await a.converse({type:'say',text:'别再问这件事了'},mind.version)
  const after=(await a.read()).mind
  assert.equal(after.memories[0].declined,true)
  assert.equal(after.turns.at(-1)?.reply,'模型正文3')
  a.close()
})

test('default initiative skips names and follows up on an upcoming event',()=>{
  const m=freshMind()
  say(m,'我叫小林')
  reflect(m,start+day)
  assert.equal(m.prompt?.source,undefined)
  const event=say(m,'明天要面试，有点紧张',start+day)
  reflect(m,start+2*day)
  assert.deepEqual(m.prompt,{source:event.id,at:start+2*day})
  say(m,'改天吧',start+2*day)
  assert.equal(m.quietUntil,start+3*day)
})
test('legacy defaults allow initiative but prior refusals stay in effect',()=>{
  const m=Object.assign(freshMind(),{initiative:false})
  say(m,'我喜欢游泳')
  const next=say(m,'我在准备考试')
  Object.assign(m.memories[1],{revisit:false,asked:start,pinned:true})
  Object.assign(m.memories[0],{revisit:false})
  migrateInitiative(m)
  reflect(m,start+10*day)
  assert.equal(m.prompt?.source,next.id)
  assert.equal(m.memories[1].declined,true)
})
