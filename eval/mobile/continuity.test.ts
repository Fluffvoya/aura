import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {freshMind,reflect} from '../../core/components/mind.ts'
import {timeline,summary} from '../../core/components/continuity.ts'
import {connect} from '../../core/runtime/browser.ts'
import {simulateAction} from './simulateAction.ts'
import type {Mind} from '../../packages/contracts/mind.ts'

const start=+new Date(2026,4,4,10),day=86400000
function say(m:Mind,text:string,d=0,context?:string) {
  simulateAction(m,{type:'say',text,context},start+d*day)
  return m.turns.at(-1)!
}

test('a month of study survives reopening, bounds provider context and retires completed goals',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    requests.push(String(options.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  async function send(text:string,d:number) {
    now=start+d*day
    await a.converse({type:'say',text},(await a.read()).mind.version)
  }
  await send('我最近在准备考研',0)
  await send('数学真的太难了',2)
  await send('今天模拟考进步了',10)
  a.close()
  a=await open()
  await send('终于考完了',30)
  assert.match(requests.at(-1)!,/考研.*数学.*模拟考/)
  await send('还记得考研吗？',31)
  assert.match(requests.at(-1)!,/考研.*模拟考.*终于考完了/)
  assert.doesNotMatch(requests.at(-1)!,/数学/)
  await send('你还记得之前数学怎么样吗？',31)
  assert.match(requests.at(-1)!,/数学.*终于考完了/)
  assert.doesNotMatch(requests.at(-1)!,/模拟考/)
  const m=(await a.read()).mind
  assert.equal(m.memories.length,1)
  assert.equal(m.memories[0].closed,true)
  assert.equal(timeline(m,m.memories[0]).length,3)
  now+=2*day
  await a.reconcile()
  assert.equal((await a.read()).mind.prompt,undefined)
  await a.converse({type:'forget',id:m.memories[0].id},(await a.read()).mind.version)
  const after=(await a.read()).mind
  assert.doesNotMatch(JSON.stringify(after),/数学真的太难了|模拟考|终于考完了/)
  assert.deepEqual(after.turns.map(x=>x.text),['还记得考研吗？','你还记得之前数学怎么样吗？'])
  assert.ok(after.turns.every(x=>!x.reply && x.reason==='已失效'))
  await send('你好',34)
  assert.doesNotMatch(requests.at(-1)!,/考研|数学|模拟考|终于考完了/)
  a.close()
})

test('a relative, friend and pet stay distinct from user preferences',()=>{
  const m=freshMind()
  const friend=say(m,'小林是我的朋友')
  const sister=say(m,'我的姐姐叫小雨')
  const cat=say(m,'我家的猫叫豆包')
  say(m,'小林喜欢咖啡',3)
  say(m,'小雨毕业了',4)
  say(m,'豆包喜欢鱼',5)
  assert.equal(m.memories.length,3)
  assert.equal(say(m,'我喜欢什么？',6).source,undefined)
  for(const [id,text,detail] of [[friend.id,'小林喜欢什么？','咖啡'],[sister.id,'小雨是谁？','毕业'],[cat.id,'我的猫叫什么？','鱼']]) {
    assert.equal(say(m,text,7).source,id)
    assert.ok(summary(m,m.memories.find(x=>x.id===id)!).includes(detail))
  }
  reflect(m,start+9*day)
  assert.equal(m.prompt,undefined)
  simulateAction(m,{type:'correct',id:friend.id,value:'我的朋友叫小夏'},start+10*day)
  assert.equal(say(m,'小林是谁？',11).source,undefined)
  assert.equal(say(m,'小夏是谁？',11).source,friend.id)
  assert.ok(!summary(m,m.memories.find(x=>x.id===friend.id)!).includes('咖啡'))
})

test('ambiguous, expired, paused, private or hypothetical progress stays separate',()=>{
  const m=freshMind()
  const first=say(m,'我最近在准备考研')
  say(m,'我在准备期末考试')
  say(m,'数学真的太难了',3)
  say(m,'终于考完了',4)
  assert.ok(m.memories.every(x=>!x.updates))
  for (const text of ['数学真的太难了，别记','数学真的太难了，如果放弃','数学真的太难了吗？']) say(m,text,5,first.id)
  simulateAction(m,{type:'pauseMemory',paused:true},start+5*day)
  say(m,'终于考完了',6,first.id)
  simulateAction(m,{type:'pauseMemory',paused:false},start+7*day)
  say(m,'考研结束了',50)
  assert.ok(m.memories.every(x=>!x.updates))
  const final=say(m,'终于考完了',51,first.id)
  assert.equal(m.memories[1].closed,true)
  simulateAction(m,{type:'delete',id:final.id},start+52*day)
  assert.ok(m.memories.every(x=>!x.closed))
})

test('controls silence a pending check-in and allow a later one with fresh progress',()=>{
  const m=freshMind()
  const event=say(m,'我在准备比赛')
  reflect(m,start+day)
  assert.equal(m.prompt?.source,event.id)
  simulateAction(m,{type:'revisit',id:event.id,enabled:false},start+day)
  assert.equal(m.prompt,undefined)
  say(m,'比赛晋级了',8)
  reflect(m,start+10*day)
  assert.ok(!m.prompt)
  simulateAction(m,{type:'revisit',id:event.id,enabled:true},start+10*day)
  reflect(m,start+11*day)
  assert.ok(m.prompt)
  assert.match(summary(m,m.memories[0]),/比赛晋级/)
  reflect(m,start+30*day)
  assert.equal(m.prompt,undefined)
})

test('a later request to listen supersedes earlier requests for questions',()=>{
  const m=freshMind()
  say(m,'多问点',0)
  assert.equal(say(m,'今天还不错',3).style,'探索')
  say(m,'不要急着给建议',4)
  assert.equal(m.style,'倾听')
})

test('same names require explicit context and repeated introductions stay unique',()=>{
  const m=freshMind()
  const friend=say(m,'我的朋友叫小林')
  say(m,'小林是我的朋友')
  say(m,'我的同事叫小林')
  say(m,'我朋友叫我出去玩')
  assert.equal(m.memories.length,2)
  assert.equal(say(m,'小林喜欢奶茶').source,undefined)
  assert.ok(m.memories.every(x=>!x.updates))
  assert.equal(say(m,'我的朋友小林喜欢奶茶',2).source,friend.id)
  assert.equal(say(m,'朋友小林喜欢什么？',3).source,friend.id)
  assert.equal(say(m,'我姐姐小林喜欢什么？',3).source,undefined)
  assert.equal(m.memories[1].updates?.length,1)
  assert.equal(m.memories[0].updates,undefined)
})

test('a reply closes only the prompted event and a new occurrence stays independent',()=>{
  const m=freshMind()
  const old=say(m,'明天有面试')
  reflect(m,start+day)
  m.prompt!.text='面试怎么样？'
  say(m,'通过了',1)
  assert.equal(m.memories[0].closed,true)
  const next=say(m,'明天有面试',10)
  assert.equal(m.memories.length,2)
  assert.equal(say(m,'面试怎么样？',10).source,next.id)
  assert.equal(m.memories[1].id,old.id)
  assert.ok(!m.memories[0].closed)
})

test('study milestones survive reopening without implying the exam is over',()=>{
  let m=freshMind()
  const exam=say(m,'最近在准备考研。')
  assert.equal(say(m,'今天终于刷完第一轮了。',1).source,undefined)
  assert.equal(say(m,'高数真的好难。',2).source,exam.id)
  m=structuredClone(m)
  const milestone=say(m,'今天终于刷完第一轮了。',8)
  assert.equal(milestone.source,exam.id)
  assert.equal(milestone.reason,'省略目标的进展')
  assert.ok(!m.memories[0].closed)
  say(m,'模考进步了',15)
  say(m,'英语好难',16)
  assert.equal(say(m,'还记得高等数学吗？',17).source,exam.id)
  assert.equal(summary(m,m.memories[0],'高等数学'),'最近在准备考研\n后续：高数真的好难。\n后续：英语好难')
  say(m,'终于考完了',25)
  assert.ok(m.memories[0].closed)
  assert.equal(say(m,'第二轮复习结束了',26).source,undefined)
})

test('user-supplied subjects follow the named goal and disappear with their evidence',()=>{
  const m=freshMind()
  const exam=say(m,'我在准备考研')
  say(m,'我在准备期末考试')
  assert.equal(say(m,'线性代数真的好难',1).source,undefined)
  const detail=say(m,'考研的线性代数真的好难',2)
  assert.equal(detail.source,exam.id)
  assert.equal(say(m,'线性代数进步了',3).source,exam.id)
  assert.equal(say(m,'刷完第二轮了',4).source,undefined)
  assert.equal(say(m,'高数好难',4).source,undefined)
  assert.equal(say(m,'还记得线性代数吗？',5).source,exam.id)
  simulateAction(m,{type:'delete',id:detail.id},start+6*day)
  assert.equal(say(m,'线性代数复习完了',7).source,undefined)
  simulateAction(m,{type:'forget',id:exam.id},start+8*day)
  assert.equal(say(m,'还记得线性代数吗？',9).source,undefined)
})

test('implicit progress requires eligible evidence and respects boundaries',()=>{
  const m=freshMind()
  say(m,'我在准备考研')
  say(m,'小林是我的朋友')
  for (const text of ['小林高数好难','高数好难，别记','如果高数好难','高数好难吗？','我还没刷完第一轮了'])
    say(m,text,1)
  assert.ok(m.memories.every(x=>!x.updates))
  say(m,'高等数学真的太难了',2)
  const expired=structuredClone(m)
  assert.equal(say(expired,'刷完第一轮了',48).source,undefined)
  say(m,'以后别主动聊考研了',3)
  assert.equal(say(m,'刷完第一轮了',4).source,undefined)
  assert.equal(m.memories[1].updates?.length,1)
})

test('reopening preserves inferred progress and forgetting removes it from model requests',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start,body=''
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    body=String(options.body)
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  async function send(text:string) {
    await a.converse({type:'say',text},(await a.read()).mind.version)
    now+=3*day
  }
  await send('最近在准备考研')
  await send('高数真的好难')
  a.close()
  a=await open()
  await send('今天终于刷完第一轮了')
  assert.match(body,/关联只是猜测.*考研.*高数/)
  a.close()
  a=await open()
  await send('还记得高等数学吗？')
  assert.match(body,/考研.*高数真的好难.*目标未确认.*第一轮/)
  const {mind}=await a.read()
  await a.converse({type:'forget',id:mind.memories[0].id},mind.version)
  await send('你好')
  assert.doesNotMatch(body,/考研|高数|第一轮/)
  a.close()
})

test('a named preference reversal retires old evidence without changing another person or the user',()=>{
  const m=freshMind()
  const user=say(m,'我爱喝咖啡')
  const friend=say(m,'我的朋友叫小林')
  const colleague=say(m,'我的同事叫小林')
  say(m,'朋友小林爱喝咖啡')
  say(m,'同事小林喜欢喝咖啡')
  const changed=say(m,'我的朋友小林现在不喜欢喝咖啡了',1)
  assert.equal(changed.source,friend.id)
  say(m,'朋友小林毕业了',2)
  say(m,'朋友小林入职了',3)
  const question='还记得我朋友小林还爱喝咖啡吗？'
  const reopened=structuredClone(m)
  assert.equal(say(reopened,question,4).source,friend.id)
  const evidence=(id:string)=>summary(reopened,reopened.memories.find(x=>x.id===id)!,question)
  assert.match(evidence(friend.id),/不喜欢喝咖啡了/)
  assert.doesNotMatch(evidence(friend.id),/朋友小林爱喝咖啡|毕业了/)
  assert.match(evidence(friend.id),/入职了/)
  const current=reopened.memories.find(x=>x.id===friend.id)!
  assert.match(summary(reopened,current,'朋友小林不喜欢喝什么？'),/不喜欢喝咖啡/)
  assert.doesNotMatch(summary(reopened,current,'朋友小林喜欢喝什么？'),/朋友小林爱喝咖啡/)
  assert.match(evidence(colleague.id),/同事小林喜欢喝咖啡/)
  assert.equal(say(reopened,'我喜欢喝什么？',5).source,user.id)
  assert.equal(say(reopened,'小林喜欢喝什么？',5).source,undefined)
  simulateAction(reopened,{type:'delete',id:changed.id},start+6*day)
  assert.match(evidence(friend.id),/朋友小林爱喝咖啡/)
  assert.doesNotMatch(evidence(friend.id),/不喜欢喝/)
})

test('pet preference evidence uses the latest surviving statement per topic',()=>{
  const m=freshMind()
  say(m,'我家的猫叫豆包')
  say(m,'豆包喜欢吃鱼')
  say(m,'豆包不再爱吃鱼了')
  say(m,'豆包爱吃鸡肉')
  say(m,'豆包爱吃鱼吗？')
  say(m,'如果豆包喜欢吃鱼')
  say(m,'豆包喜欢吃鱼，别记')
  const evidence=summary(m,m.memories[0],'豆包还爱吃鱼吗？')
  assert.match(evidence,/不再爱吃鱼了/)
  assert.match(evidence,/爱吃鸡肉/)
  assert.doesNotMatch(evidence,/豆包喜欢吃鱼/)
  assert.equal(m.memories[0].updates?.length,3)
})

test('a unique family role can answer a name question and track preferences without the name',()=>{
  const m=freshMind()
  const sister=say(m,'我的姐姐叫小雨')
  const cat=say(m,'我家的猫咪叫豆包')
  const self=say(m,'我爱喝咖啡')
  assert.equal(say(m,'我姐姐喜欢喝咖啡',1).source,sister.id)
  assert.equal(say(m,'我的姐姐现在不爱喝咖啡了',2).source,sister.id)
  assert.equal(say(m,'我家的猫喜欢吃鱼',3).source,cat.id)
  const reopened=structuredClone(m)
  assert.equal(say(reopened,'你还记得我姐姐叫什么吗？',4).source,sister.id)
  assert.equal(say(reopened,'我家猫咪喜欢吃什么？',4).source,cat.id)
  assert.equal(say(reopened,'我喜欢喝什么？',4).source,self.id)
  const item=reopened.memories.find(x=>x.id===sister.id)!
  const question='我姐姐还喜欢喝咖啡吗？'
  assert.equal(say(reopened,question,4).source,sister.id)
  assert.match(summary(reopened,item,question),/不爱喝咖啡/)
  assert.doesNotMatch(summary(reopened,item,question),/姐姐喜欢喝咖啡/)
  simulateAction(reopened,{type:'forget',id:sister.id},start+5*day)
  assert.equal(say(reopened,question,6).source,undefined)
  assert.doesNotMatch(JSON.stringify(reopened.memories),/小雨/)
})

test('ambiguous roles, hypothetical statements and third parties do not acquire a preference',()=>{
  const m=freshMind()
  say(m,'我的姐姐叫小雨')
  say(m,'我的姐姐叫小夏')
  say(m,'我的朋友叫小冬')
  say(m,'我家的狗叫豆豆')
  say(m,'我家的狗狗叫小白')
  say(m,'我喜欢喝咖啡')
  for (const text of ['我姐姐喜欢喝咖啡','我家的狗爱吃饼干','我姐姐叫什么？','我的狗狗叫什么？',
    '我的朋友喜欢喝咖啡','我妈妈喜欢喝咖啡','我姐姐的同事喜欢喝咖啡','如果我姐姐喜欢喝咖啡'])
    assert.equal(say(m,text,1).source,undefined,text)
  assert.ok(m.memories.every(item=>!item.updates))
})

test('name fragments inside English words cannot select a person or update the wrong one',()=>{
  const m=freshMind()
  const ann=say(m,'我的朋友叫Ann')
  say(m,'Ann喜欢咖啡')
  for (const text of ['Anniversary 是什么意思？','JoAnn喜欢咖啡吗？','Anna喜欢什么？','Ann2喜欢什么？'])
    assert.equal(say(m,text).source,undefined,text)
  const anna=say(m,'我的同事叫Anna')
  assert.equal(say(m,'Anna喜欢奶茶').source,anna.id)
  assert.equal(say(m,'你还记得Anna喜欢什么吗？').source,anna.id)
  assert.equal(say(m,'Ann喜欢什么？').source,ann.id)
  assert.equal(say(m,'Ann和Anna喜欢什么？').source,undefined)
  assert.equal(say(m,'Anna和Ann喜欢什么？').source,undefined)
})

test('pet role variants do not create a second pet or split its preference history',()=>{
  const m=freshMind()
  const cat=say(m,'我家的猫咪叫豆包')
  say(m,'我家的猫叫豆包')
  assert.equal(m.memories.length,1)
  assert.equal(say(m,'我家猫喜欢吃鱼').source,cat.id)
  assert.equal(say(m,'我的猫咪豆包还喜欢吃鱼吗？').source,cat.id)
  assert.equal(say(m,'我的猫叫什么？').source,cat.id)
})
