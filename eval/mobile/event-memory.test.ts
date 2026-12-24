import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {freshMind,reflect} from '../../core/components/mind.ts'
import {forgetRequest} from '../../core/components/forget.ts'
import {timeline,progressCorrection,localRecap} from '../../core/components/continuity.ts'
import {connect} from '../../core/runtime/browser.ts'
import type {Mind} from '../../packages/contracts/mind.ts'
import {simulateAction} from './simulateAction.ts'

const start=+new Date(2026,4,4,10),day=86400000
function say(m:Mind,text:string,d=0) {
  simulateAction(m,{type:'say',text},start+d*day)
  return m.turns.at(-1)!
}

test('parallel life events keep distinct timelines and abstain on mixed questions',()=>{
  const m=freshMind()
  const cases=[
    ['最近在找工作','今天投了五家公司'],
    ['最近在准备搬家','打包好了'],
    ['最近开始健身','今天练了腿'],
    ['我养了一只猫','带猫打疫苗了'],
  ]
  const ids=cases.map(([intro])=>say(m,intro).id)
  for (const [i,[,progress]] of cases.entries())
    assert.equal(say(m,progress,i+1).source,ids[i],progress)
  assert.equal(say(m,'找工作和搬家都怎么样了？',5).source,undefined)
  for (const text of ['结束了','如果找到工作了','我朋友找到工作了','找到工作了吗？','找到工作了，别记'])
    say(m,text,6)
  assert.equal(m.memories.length,cases.length)
  for (const [i,id] of ids.entries()) {
    const item=m.memories.find(x=>x.id===id)!
    assert.ok(!item.closed)
    assert.deepEqual(timeline(m,item).map(t=>t.text),[cases[i][1]])
  }
})

test('pet milestones require a compatible species even when only one pet is known',()=>{
  const m=freshMind()
  const cat=say(m,'我养了一只猫')
  assert.equal(say(m,'带狗打疫苗了').source,undefined)
  const dog=say(m,'我养了一只狗')
  assert.equal(say(m,'带猫打疫苗了').source,cat.id)
  assert.equal(say(m,'带狗打疫苗了').source,dog.id)
  assert.equal(say(m,'带宠物打疫苗了').source,undefined)
})

test('pausing silences a pending check-in and deleting a resumption restores the pause',()=>{
  const m=freshMind()
  const job=say(m,'最近在找工作')
  const promptSource=()=>m.prompt?.source
  reflect(m,start+day)
  assert.equal(promptSource(),job.id)
  say(m,'找工作暂停了',1)
  assert.ok(!m.prompt)
  assert.ok(m.memories[0].paused)
  reflect(m,start+9*day)
  assert.ok(!m.prompt)
  const resume=say(m,'找工作继续了',10)
  assert.equal(resume.source,job.id)
  assert.ok(!m.memories[0].paused)
  const undone=structuredClone(m)
  simulateAction(undone,{type:'delete',id:resume.id},start+11*day)
  assert.ok(undone.memories[0].paused)
  reflect(undone,start+12*day)
  assert.ok(!undone.prompt)
  reflect(m,start+12*day)
  assert.equal(promptSource(),job.id)
  say(m,'找到工作了',13)
  assert.ok(m.memories[0].closed)
  reflect(m,start+21*day)
  assert.ok(!m.prompt)
})

test('a local correction can undo a mistaken completion but cannot switch topics',()=>{
  const m=freshMind()
  const job=say(m,'最近在找工作')
  say(m,'最近在准备搬家')
  const last=say(m,'找到工作了')
  assert.ok(m.memories.find(x=>x.id===job.id)?.closed)
  const before=structuredClone(m)
  for (const text of ['刚才说错了，打包好了','刚才说错了，今天投了三家公司，别记','刚才说错了，如果找到工作了']) {
    assert.ok(progressCorrection(m,text,start)?.error)
    assert.throws(()=>simulateAction(m,{type:'correctProgress',id:last.id,text},start),/stale/)
  }
  const text='刚才说错了，今天投了三家公司'
  assert.ok(progressCorrection(m,text,start+21*60000)?.error)
  assert.deepEqual(m,before)
  simulateAction(m,{type:'correctProgress',id:last.id,text},start+60000)
  const item=m.memories.find(x=>x.id===job.id)!
  assert.ok(!item.closed)
  assert.deepEqual(timeline(m,item).map(x=>x.text),['今天投了三家公司'])
  simulateAction(m,{type:'forget',id:job.id},start+120000)
  assert.doesNotMatch(JSON.stringify(m),/找到工作了|三家公司/)
})

test('a confirmed correction is local and only the revised words reach future model calls',async t=>{
  globalThis.indexedDB=new IDBFactory()
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    bodies.push(String(options.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const open=()=>connect('local',undefined,false,()=>start)
  let a=await open()
  t.after(()=>a.close())
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  await a.converse({type:'say',text:'最近在找工作'},1)
  await a.converse({type:'say',text:'今天投了五家公司'},2)
  const text='刚才说错了，今天投了三家公司'
  const {mind}=await a.read()
  await assert.rejects(a.converse({type:'say',text},mind.version),/modelPrivate/)
  await a.converse({type:'correctProgress',id:mind.turns.at(-1)!.id,text},mind.version)
  assert.equal(bodies.length,2)
  a.close()
  a=await open()
  await a.converse({type:'say',text:'还记得求职吗？'},(await a.read()).mind.version)
  assert.match(bodies[2],/三家公司/)
  assert.doesNotMatch(bodies[2],/五家公司|刚才说错了/)
})

test('offline recaps are temporary, bounded, unambiguous and follow the surviving evidence',()=>{
  const m=freshMind()
  const job=say(m,'最近在找工作')
  for (const [i,text] of ['简历写好了','今天投了五家公司','终于收到面试通知了','一面通过了','二面通过了','找到工作了'].entries())
    say(m,text,i+1)
  const before=structuredClone(m)
  const body=localRecap(m,'本地回顾求职的进展')?.body
  assert.ok(body)
  assert.match(body,/5月4日.*最近在找工作”\n.*简历写好了”\n中间还有 1 条进展/)
  assert.match(body,/找到工作了.*\n这件事已结束/)
  assert.doesNotMatch(body,/五家公司/)
  assert.deepEqual(m,before)
  assert.equal(localRecap(m,'能不能回顾一下？'),undefined)
  say(m,'我在找工作',7)
  assert.ok(localRecap(m,'本地回顾找工作')?.error)
  assert.ok(localRecap(m,'本地回顾最近在找工作')?.body)
  simulateAction(m,{type:'forget',id:job.id},start+8*day)
  assert.doesNotMatch(localRecap(m,'本地回顾找工作')!.body!,/简历|面试|找到工作了/)
})

test('legacy model scope keeps local progress out of provider history',async t=>{
  globalThis.indexedDB=new IDBFactory()
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    bodies.push(String(options.body))
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const a=await connect('local',undefined,false,()=>start)
  t.after(()=>a.close())
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:false,enabled:true},0)
  for (const text of ['最近在找工作','今天投了五家公司','终于收到面试通知了','你好'])
    await a.converse({type:'say',text},(await a.read()).mind.version)
  assert.equal((await a.read()).mind.memories[0].updates?.length,2)
  assert.doesNotMatch(bodies[1],/最近在找工作/)
  assert.doesNotMatch(bodies[2],/最近在找工作|五家公司/)
  assert.doesNotMatch(bodies[3],/最近在找工作|五家公司|面试通知/)
})

test('job search survives reopening, limits model context and forgets related progress',async t=>{
  globalThis.indexedDB=new IDBFactory()
  let now=start,body=''
  t.mock.method(globalThis,'fetch',async(_url:string,options:RequestInit)=>{
    body=String(options.body)
    return Response.json({choices:[{message:{content:'收到'}}]})
  })
  const open=()=>connect('local',undefined,false,()=>now)
  let a=await open()
  t.after(()=>a.close())
  await a.configureModel({base:'http://localhost/v1',model:'test',history:true,memory:true,contextual:true,enabled:true},0)
  async function send(text:string,d:number) {
    now=start+d*day
    await a.converse({type:'say',text},(await a.read()).mind.version)
  }
  await send('最近在找工作',0)
  await send('今天投了五家公司',3)
  await send('最近在准备搬家',4)
  a.close()
  a=await open()
  await send('终于收到面试通知了',10)
  assert.match(body,/最近在找工作.*今天投了五家公司/)
  assert.doesNotMatch(body,/搬家/)
  await send('找到工作了',30)
  await send('还记得找工作吗？',31)
  assert.match(body,/最近在找工作.*终于收到面试通知了.*找到工作了/)
  assert.doesNotMatch(body,/五家公司|搬家/)
  const {mind}=await a.read()
  const job=mind.memories.find(x=>x.value==='最近在找工作')!
  assert.ok(job.closed)
  body=''
  const command='忘掉找工作这件事'
  const request=forgetRequest(mind,command)
  assert.ok(request && 'item' in request && request.item.id===job.id)
  await assert.rejects(a.converse({type:'say',text:command},mind.version),/modelPrivate/)
  assert.equal(body,'')
  await assert.rejects(a.converse({type:'forget',id:job.id},mind.version-1),/stale/)
  await a.converse({type:'forget',id:request.item.id},mind.version)
  assert.equal(body,'')
  a.close()
  a=await open()
  const after=(await a.read()).mind
  assert.doesNotMatch(JSON.stringify(after),/五家公司|收到面试通知|找到工作了/)
  assert.deepEqual(after.memories.map(x=>x.value),['最近在准备搬家'])
  await send('还记得找工作吗？',32)
  assert.doesNotMatch(body,/最近在找工作|五家公司|收到面试通知|找到工作了/)
})

test('ordinal recall, local review and forgetting agree on the same surviving episode',()=>{
  const m=freshMind()
  const first=say(m,'最近在找工作')
  say(m,'今天投了五家公司')
  say(m,'找到工作了')
  const middle=say(m,'最近在找工作')
  say(m,'收到面试通知了')
  say(m,'找到工作了')
  const latest=say(m,'最近在找工作')
  say(m,'今天投了三家公司')
  assert.ok(localRecap(m,'本地回顾求职')?.error)
  assert.equal(say(m,'你还记得我第一次找工作吗？').source,first.id)
  assert.equal(say(m,'记得我第二次求职的进展吗？').source,middle.id)
  assert.equal(say(m,'还记得我最近一次求职吗？').source,latest.id)
  assert.equal(say(m,'还记得我第三次求职吗？').source,latest.id)
  assert.equal(say(m,'还记得我第4次求职吗？').source,undefined)
  assert.equal(say(m,'还记得我第0次求职吗？').source,undefined)
  assert.match(localRecap(m,'本地回顾最早一次找工作')!.body!,/五家公司/)
  assert.match(localRecap(m,'本地回顾倒数第二次求职')!.body!,/收到面试通知/)
  const request=forgetRequest(m,'忘掉第二次找工作')
  assert.ok(request && 'item' in request)
  assert.equal(request.item.id,middle.id)
  simulateAction(m,{type:'forget',id:request.item.id},start)
  assert.equal(say(m,'记得我第二次找工作吗？').source,latest.id)
  assert.doesNotMatch(JSON.stringify(m),/收到面试通知/)
  assert.match(localRecap(m,'本地回顾第二次找工作')!.body!,/三家公司/)
})

test('a missing episode does not fall back to an available goal',()=>{
  const m=freshMind()
  say(m,'最近在找工作')
  assert.equal(say(m,'还记得我第二次找工作吗？').source,undefined)
  assert.ok(localRecap(m,'本地回顾第二次求职')?.error)
  const missing=forgetRequest(m,'忘掉倒数第二次找工作')
  assert.ok(missing && 'error' in missing)
  assert.equal(m.memories.length,1)
})
