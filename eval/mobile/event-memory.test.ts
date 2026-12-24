import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {freshMind,reflect} from '../../core/components/mind.ts'
import {forgetRequest} from '../../core/components/forget.ts'
import {timeline} from '../../core/components/continuity.ts'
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
