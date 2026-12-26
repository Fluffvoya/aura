import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {simulateAction as applyMind} from './simulateAction.ts'
import {freshMind,migrateInitiative,prepareTurn,reflect} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'
import {canGreet,greetingRequest,greetingTime,quietRequest} from '../../core/components/conversation.ts'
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
  m.prompt!.text='最近怎么样？'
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

test('drink and food preferences can be corrected across equivalent phrasings',()=>{
  const m=freshMind()
  const old=say(m,'我爱喝咖啡')
  const food=say(m,'我喜欢吃苹果',start+day)
  const tea=say(m,'我最爱喝茶',start+2*day)
  const current=say(m,'我现在不喜欢喝咖啡了',start+3*day)
  assert.equal(m.memories.length,3)
  assert.ok(!m.memories.some(x=>x.id===old.id))
  const expect=(question:string,id:string)=>{
    const prompt=preview(m,question,start+4*day)
    assert.equal(prompt.source,id,question)
    assert.doesNotMatch(JSON.stringify(prompt.messages),/我爱喝咖啡/)
  }
  expect('我还爱喝咖啡吗？',current.id)
  expect('还记得我不爱喝什么吗？',current.id)
  expect('我不喜欢什么？',current.id)
  expect('我爱喝啥',tea.id)
  expect('你知道我最爱喝什么吗？',tea.id)
  expect('我喜欢吃什么？',food.id)
  assert.equal(say(m,'我爱喝啥',start+4*day).source,tea.id)
  assert.equal(m.memories.length,3)
})

test('preference questions never return an event or a preference with opposite polarity',()=>{
  const m=freshMind()
  say(m,'最近开始健身')
  assert.equal(preview(m,'我喜欢健身吗？').source,undefined)
  const liked=say(m,'我喜欢健身')
  assert.equal(preview(m,'我喜欢健身吗？').source,liked.id)
  assert.equal(preview(m,'我不喜欢什么？').source,undefined)
  assert.equal(preview(m,'我爱吃什么？').source,undefined)
  const negative=say(m,'我不爱吃苹果')
  const drink=say(m,'我爱喝苹果汁')
  assert.equal(preview(m,'我喜欢喝什么？').source,drink.id)
  assert.equal(preview(m,'我不喜欢吃什么？').source,negative.id)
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
  m.prompt!.text='最近怎么样？'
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

test('a delivered check-in needs fresh evidence after the cooldown, even across restarts',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  t.after(()=>a.close())
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    requests.push(String(opts.body))
    return Response.json({choices:[{message:{content:'最近怎么样？'}}]})
  })
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'最近在找工作'},1)
  async function check(d:number) {
    now=start+d*day
    await a.reconcile()
    await a.followUp((await a.read()).mind.version,new AbortController().signal)
    return (await a.read()).mind.prompt?.text
  }
  assert.ok(await check(1))
  a.close()
  a=await open()
  assert.equal(await check(9),undefined)
  assert.equal(requests.length,2)
  await a.converse({type:'say',text:'今天投了五家公司'},(await a.read()).mind.version)
  assert.ok(await check(10))
  assert.match(requests.at(-1)!,/投了五家公司/)
  const m=(await a.read()).mind
  await a.converse({type:'delete',id:m.turns.at(-1)!.id},m.version)
  assert.equal(await check(18),undefined)
})

test('local greeting windows govern both scheduling and display, with no provider configured',async t=>{
  globalThis.indexedDB=new IDBFactory()
  const a=await connect('local',undefined,false,()=>start)
  t.after(()=>a.close())
  t.mock.method(globalThis,'fetch',async()=>{throw Error('unexpected network')})
  await a.converse({type:'greetingWindow',text:'以后只在晚上主动找我聊天'},0)
  const m=(await a.read()).mind
  assert.match(m.turns[0].reply,/18:00 到 21:00/)
  say(m,'我喜欢摄影')
  reflect(m,start+day)
  assert.ok(!m.prompt)
  const evening=start+day+8*3600000
  reflect(m,evening)
  assert.ok(canGreet(m,evening))
  assert.ok(!canGreet(m,evening+3*3600000))
  applyMind(m,{type:'greetingWindow',text:'以后别主动找我聊天了'},evening)
  assert.ok(!m.prompt)
  reflect(m,evening+9*day)
  assert.ok(!m.prompt)
  const resumed=structuredClone(m)
  applyMind(resumed,{type:'greetingWindow',text:'以后可以主动找我聊天了'},evening+9*day)
  reflect(resumed,start+12*day)
  assert.ok(resumed.prompt)
  assert.doesNotMatch(JSON.stringify(preview(resumed,'今天晴天',start+12*day).messages),/主动找我聊天|日程提醒照常/)
})

test('temporary quiet periods use local midnight and avoid extending a Sunday through next week',()=>{
  const sunday=+new Date(2026,4,10,18)
  assert.equal(quietRequest('这周先别打扰我',sunday),+new Date(2026,4,11))
  assert.equal(quietRequest('今天别主动找我聊天了',start),+new Date(2026,4,5))
  assert.equal(quietRequest('这两天请别主动找我聊天',start),+new Date(2026,4,6))
  assert.equal(quietRequest('这两天别打扰我',+new Date(2026,11,31,16)),+new Date(2027,0,2))
  for (const text of ['朋友说今天别打扰我','今天别打扰我吗？','今天别提醒我','不要取消临时免打扰'])
    assert.equal(quietRequest(text,start),undefined)
})

test('overlapping local pauses preserve the latest deadline and regular greeting hours',()=>{
  const m=freshMind()
  const control=(text:string)=>applyMind(m,{type:'greetingWindow',text},start)
  control('以后只在晚上主动找我聊天')
  control('这周先别打扰我')
  control('今天别打扰我')
  const monday=+new Date(2026,4,11)
  assert.ok(m.turns.at(-1)!.reply.includes(new Date(monday).toLocaleDateString('zh-CN')))
  const reopened=structuredClone(m)
  assert.ok(!greetingTime(reopened,+new Date(2026,4,10,19)))
  assert.ok(!greetingTime(reopened,+new Date(2026,4,11,10)))
  assert.ok(greetingTime(reopened,+new Date(2026,4,11,19)))
  control('取消临时免打扰')
  assert.ok(!greetingTime(m,start))
  assert.ok(greetingTime(m,start+8*3600000))
  say(m,'我在忙')
  control('取消临时免打扰')
  assert.ok(!greetingTime(m,start+8*3600000))
  assert.ok(greetingTime(m,start+day+8*3600000))
})

test('offline pause removes pending greetings, survives reopen and never leaves the device',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  t.after(()=>a.close())
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    bodies.push(String(opts.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'我喜欢咖啡'},1)
  now+=day
  await a.reconcile()
  const {mind}=await a.read()
  assert.ok(mind.prompt)
  const text='这周先别打扰我'
  await assert.rejects(a.converse({type:'say',text},mind.version),/modelPrivate/)
  await a.converse({type:'greetingWindow',text},mind.version)
  a.close()
  a=await open()
  now+=2*day
  await a.reconcile()
  assert.ok(!(await a.read()).mind.prompt)
  await a.converse({type:'say',text:'今天好开心'},(await a.read()).mind.version)
  assert.equal(bodies.length,2)
  assert.doesNotMatch(bodies[1],/打扰我|暂停主动问候/)
})

test('a greeting schedule needs a direct request and preserves topic boundaries',()=>{
  for (const s of ['你可以主动找我聊天吗？','我朋友说以后只在晚上主动找我聊天','以后别主动聊摄影了','今天别主动找我聊天了'])
    assert.equal(greetingRequest(s),undefined)
  const m=freshMind()
  say(m,'我喜欢摄影')
  say(m,'以后别主动聊摄影了')
  applyMind(m,{type:'greetingWindow',text:'只在上午主动打招呼'},start)
  reflect(m,start+2*day)
  assert.ok(!m.prompt)
  assert.ok(m.memories[0].declined)
  applyMind(m,{type:'delete',id:m.turns.at(-1)!.id},start+2*day)
  say(m,'我喜欢音乐',start+2*day)
  reflect(m,start+3*day+8*3600000)
  assert.ok(m.prompt)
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

test('a busy user gets space even without an outstanding invitation',()=>{
  const m=freshMind()
  say(m,'我喜欢摄影')
  say(m,'多问点')
  say(m,'昨天见到了老朋友')
  const response=preview(m,'我现在在忙',start+day)
  assert.match(response.messages[0].content,/本轮避免追问/)
  assert.doesNotMatch(JSON.stringify(response.messages),/老朋友|顺着话题提问/)
  say(m,'我现在在忙',start+day)
  reflect(m,start+day+5*3600000)
  assert.equal(m.prompt,undefined)
  reflect(m,start+2*day)
  assert.ok(m.prompt)
})

test('explicit topics and their synonyms can be declined independently of an invitation',()=>{
  const m=freshMind()
  say(m,'我喜欢摄影')
  const other=say(m,'我喜欢听歌')
  reflect(m,start+day)
  m.prompt!.text='最近听到什么喜欢的歌了吗？'
  say(m,'以后别主动聊拍照了',start+day)
  assert.equal(m.memories[1].declined,true)
  assert.ok(!m.memories[0].declined)
  reflect(m,start+9*day)
  assert.equal(m.prompt?.source,other.id)
})

test('named boundaries survive new synonyms and reopening, until an explicit opt-in',()=>{
  const m=freshMind()
  say(m,'我喜欢摄影')
  say(m,'以后别主动聊摄影了')
  const restored:Mind=structuredClone(m)
  say(restored,'我喜欢拍照',start+day)
  say(restored,'以后可以主动聊摄影了吗？',start+day)
  reflect(restored,start+3*day)
  assert.ok(!restored.prompt)
  say(restored,'以后可以主动聊拍照了',start+4*day)
  assert.ok(restored.memories.every(x=>!x.declined))
  reflect(restored,start+5*day)
  assert.ok(restored.prompt)
})

test('refusing a topic before the first goal blocks later attempts without silencing other goals',()=>{
  const m=freshMind()
  say(m,'以后别主动聊求职了')
  say(m,'最近在找工作',start+day)
  say(m,'找到工作了',start+2*day)
  const other=say(m,'最近在准备搬家',start+3*day)
  say(m,'最近在找工作',start+4*day)
  assert.ok(m.memories[0].declined)
  reflect(m,start+6*day)
  assert.equal(m.prompt?.source,other.id)
})

test('an unsent greeting cannot become the subject of a refusal or resolve a short answer',()=>{
  const m=freshMind()
  say(m,'我在准备考试')
  reflect(m,start+day)
  assert.ok(m.prompt)
  say(m,'以后别主动聊这个',start+day)
  assert.ok(!m.memories[0].declined)
  reflect(m,start+9*day)
  m.prompt!.text='考试顺利吗？'
  say(m,'通过了',start+9*day+12*3600000)
  assert.ok(!m.memories[0].closed)
})

test('temporary requests leave long-term conversational preferences intact',()=>{
  const m=freshMind()
  say(m,'多问点')
  assert.equal(say(m,'这次说短点').style,'简短')
  assert.equal(say(m,'想聊聊假期').style,'探索')
})

test('a short follow-up keeps recent context, and a refusal ends it',()=>{
  const m=freshMind()
  const hobby=say(m,'我喜欢看电影')
  assert.equal(say(m,'我喜欢什么？').source,hobby.id)
  assert.equal(preview(m,'然后呢？',start+21*60000).source,undefined)
  assert.equal(say(m,'然后呢？').source,hobby.id)
  say(m,'以后别主动聊这个')
  assert.equal(m.memories[0].declined,true)
  assert.equal(say(m,'接着说').source,undefined)
})

test('old pins do not decide which topic Aura brings up',()=>{
  const m=freshMind()
  const old=say(m,'我喜欢弹琴')
  applyMind(m,{type:'pin',id:old.id},start)
  const recent=say(m,'我喜欢读书',start+day)
  reflect(m,start+2*day)
  assert.equal(m.prompt?.source,recent.id)
})

test('two consecutive questions leave room for a reply without another question',()=>{
  const m=freshMind()
  say(m,'今天去了海边').reply='天气好吗？'
  say(m,'很好').reply='看到日落了吗？'
  assert.match(preview(m,'看到了').messages[0].content,/本轮避免追问/)
  assert.doesNotMatch(preview(m,'接着问').messages[0].content,/本轮避免追问/)
})

test('answered greetings remain in the conversation and disappear with their source',()=>{
  const m=freshMind()
  const event=say(m,'明天有面试')
  reflect(m,start+day)
  m.prompt!.text='面试怎么样了？'
  const response=say(m,'挺顺利的',start+day)
  assert.equal(response.greeting,'面试怎么样了？')
  applyMind(m,{type:'forget',id:event.id},start+day)
  assert.equal(response.greeting,undefined)
})

test('Aura can skip a check-in without leaking control text or retrying',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const a=await connect('local',undefined,false,()=>now)
  let calls=0
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:++calls===1?'好呀':'[SKIP]'}}]}))
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'我喜欢摄影'},1)
  now+=day
  await a.reconcile()
  const {mind}=await a.read()
  for(let i=0;i<2;i++) await a.followUp(mind.version,new AbortController().signal)
  assert.equal(calls,2)
  assert.equal((await a.read()).mind.prompt?.text,undefined)
  assert.equal((await a.read()).mind.memories[0].greetedThrough,undefined)
  a.close()
})

test('equivalent preference wording preserves scope, corrections and refusal',()=>{
  const m=freshMind()
  say(m,'我喜欢海边散步')
  const rain=say(m,'我喜欢雨天散步')
  assert.equal(preview(m,'我还喜欢雨天遛弯吗？',start).source,rain.id)
  say(m,'以后别主动聊雨天遛弯了')
  assert.ok(!m.memories[1].declined)
  const updated=say(m,'我现在不喜欢雨天遛弯了')
  assert.equal(m.memories.length,2)
  assert.ok(m.memories[0].declined)
  assert.equal(preview(m,'我还喜欢雨天散步吗？',start).source,updated.id)
  assert.equal(preview(m,'我喜欢晴天散步吗？',start).source,undefined)
  say(m,'我喜欢晨跑')
  say(m,'我不喜欢夜跑')
  assert.equal(m.memories.length,4)
})

test('an activity and its context must agree to resolve competing memories',()=>{
  const m=freshMind()
  const rain=say(m,'我喜欢雨天散步')
  say(m,'我喜欢雨天喝咖啡')
  say(m,'我喜欢海边散步')
  assert.equal(preview(m,'还记得雨天遛弯吗？',start).source,rain.id)
  assert.equal(preview(m,'还记得遛弯吗？',start).source,undefined)
  say(m,'我喜欢雨天漫步拍照')
  assert.equal(preview(m,'还记得雨天遛弯吗？',start).source,undefined)
})

test('an inferred milestone asks the model to keep the subject uncertain',()=>{
  const m=freshMind()
  say(m,'我最近在准备考研')
  say(m,'高数真的好难')
  const prompt=preview(m,'今天终于刷完第一轮了',start+5*day)
  assert.match(prompt.messages[0].content,/关联只是猜测/)
  assert.match(prompt.messages[1].content,/考研.*高数/)
  say(m,'今天终于刷完第一轮了',start+5*day)
  assert.match(JSON.stringify(preview(m,'还记得考研吗？',start+6*day)),/目标未确认/)
})

test('named topic boundaries work offline, survive reopening and stay out of ordinary history',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  t.after(()=>a.close())
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    bodies.push(String(opts.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const text='以后别主动聊摄影了'
  await assert.rejects(a.converse({type:'say',text},0),/modelPrivate/)
  await a.converse({type:'topicBoundary',text},0)
  a.close()
  a=await open()
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},1)
  await a.converse({type:'say',text:'我喜欢拍照'},2)
  now+=3*day
  await a.reconcile()
  const {mind}=await a.read()
  assert.ok(mind.memories[0].declined)
  assert.ok(!mind.prompt)
  await a.converse({type:'topicBoundary',text:'以后可以主动聊拍照了'},mind.version)
  await a.converse({type:'say',text:'你好'},mind.version+1)
  now+=day
  await a.reconcile()
  assert.equal((await a.read()).mind.prompt?.source,mind.memories[0].id)
  assert.equal(bodies.length,2)
  assert.doesNotMatch(bodies.join(''),/摄影|主动聊拍照|话题限制|24 小时/)
})

test('only explicit named topic instructions can be applied as local boundaries',()=>{
  const m=freshMind()
  for (const text of ['以后别主动聊这个了','以后可以主动聊天了','以后别主动提醒我了','以后可以主动提醒我了',
    '她希望以后别主动聊摄影了','以后可以主动聊摄影了吗？'])
    assert.throws(()=>applyMind(m,{type:'topicBoundary',text},start),/invalid/)
  assert.deepEqual(m,freshMind())
  say(m,'我喜欢摄影')
  reflect(m,start+day)
  assert.ok(m.prompt)
  applyMind(m,{type:'topicBoundary',text:'以后别主动聊拍照了'},start+day)
  assert.ok(!m.prompt)
  assert.equal(m.quietUntil,start+2*day)
  assert.ok(m.memories[0].declined)
})

test('background reconciliation never reserves a greeting or changes the chat version',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const a=await connect('local',undefined,false,()=>now)
  t.after(()=>a.close())
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'收到'}}]}))
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'明天有面试'},1)
  const before=(await a.read()).mind
  now+=day
  await a.reconcile({allowGreeting:false})
  assert.deepEqual((await a.read()).mind,before)
  now+=day
  await a.reconcile({allowGreeting:true})
  const after=(await a.read()).mind
  assert.equal(after.prompt?.source,before.memories[0].id)
  assert.equal(after.lastPrompt,now)
  assert.equal(after.memories[0].asked,now)
})

test('reopening respects a declined topic in progress sent for proactive greetings',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  t.after(()=>a.close())
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    bodies.push(String(opts.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'我喜欢散步'},1)
  now+=60000
  await a.converse({type:'say',text:'最近在找工作'},2)
  await a.converse({type:'say',text:'终于收到面试通知了'},3)
  await a.converse({type:'topicBoundary',text:'以后别主动聊面试了'},4)
  a.close()
  a=await open()
  now+=2*day
  await a.reconcile()
  const {mind}=await a.read()
  assert.equal(mind.memories[0].updates?.length,1)
  assert.equal(mind.prompt?.source,mind.memories[1].id)
  await a.followUp(mind.version,new AbortController().signal)
  assert.match(bodies.at(-1)!,/散步/)
  assert.doesNotMatch(bodies.at(-1)!,/面试/)
  await a.converse({type:'topicBoundary',text:'以后可以主动聊面试了'},mind.version)
  now+=day
  await a.reconcile()
  const restored=(await a.read()).mind
  assert.equal(restored.prompt?.source,mind.memories[0].id)
  await a.followUp(restored.version,new AbortController().signal)
  assert.match(bodies.at(-1)!,/面试通知/)
})
