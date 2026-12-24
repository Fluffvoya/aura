import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import {simulateAction as applyMind} from './simulateAction.ts'
import { associationLimit, freshMind, temperament } from '../../core/components/mind.ts'
import { modelPrompt } from '../../core/runtime/model.ts'
import { connect } from '../../core/runtime/browser.ts'
import type { Mind, MindAction } from '../../packages/contracts/mind.ts'
import { sampleVolume } from '../../packages/web/volume.ts'

const start=+new Date(2026,4,4,10), day=86400000
function say(m:Mind,text:string,at=start) {
  applyMind(m,{type:'say',text},at)
  return m.turns.at(-1)!
}
function instructions(m:Mind) {
  return modelPrompt(m,m.turns.at(-1)!,undefined,{enabled:true,history:false,memory:false,key:'',model:'test',base:'http://localhost/v1'},start).messages[0].content
}
function keep(m:Mind,text:string) {
  const {id}=say(m,text)
  if (!m.memories.some(x=>x.id===id)) applyMind(m,{type:'keep',id},start)
  return id
}

test('D01: semantic recall by default, ambiguity, explicit refusal, corrections and deletion',()=>{
  const m=freshMind()
  const id=keep(m,'我喜欢雨天散步')
  const query='还记得遛弯吗？'
  const match=say(m,query)
  assert.equal(match.source,id)
  assert.match(match.reason,/遛弯.*散步/)
  assert.equal(say(m,'别提散步了').source,undefined)
  assert.equal(say(m,'还记得观影吗').source,undefined)
  const other=keep(m,'周末去漫步')
  assert.equal(say(m,query).source,undefined)
  applyMind(m,{type:'correct',id:other,value:'周末去看书'},start)
  assert.equal(say(m,'阅读').source,other)
  applyMind(m,{type:'forget',id},start)
  assert.doesNotMatch(JSON.stringify(m),/雨天/)
  assert.equal(say(m,query).source,undefined)
  Object.assign(m,{associations:false}) // older profiles may have disabled this
  assert.equal(say(m,'阅读').source,other)
  assert.doesNotMatch(say(m,'你今天心情怎么样？').reply,/模拟状态|此刻偏|心境/)
})

test('D01: curated positive and unrelated prompts against competing memories',()=>{
  const m=freshMind()
  const pairs=[['晨跑','慢跑'],['自行车','单车'],['电影','观影'],['看书','阅读'],
    ['拍照','摄影'],['旅行','出游'],['烹饪','做饭'],['听歌','音乐'],
    ['画画','绘画'],['睡眠','入睡'],['加班','延时工作'],['漫步','遛弯']]
  const ids=pairs.map(([value])=>keep(m,value))
  for (const [i,[,cue]] of pairs.entries()) assert.equal(say(m,cue).source,ids[i])
  for (const cue of ['唱片','书法','写字','电车','爬山','游泳']) assert.equal(say(m,cue).source,undefined)
})

test('D02: daily feedback, style override, withdrawal, removal and reset',()=>{
  const m=freshMind()
  const vote=(at:number)=>{
    const {id}=say(m,'写完了',at)
    applyMind(m,{type:'feedback',id,value:'多问'},at)
    return id
  }
  vote(start);vote(start+1);vote(start+day)
  assert.equal(temperament(m).tendency,'随风格')
  const id=vote(start+2*day)
  say(m,'画一幅画',start+3*day)
  assert.match(instructions(m),/长期反馈：多问/)
  applyMind(m,{type:'say',text:'画一幅画',volume:'轻'},start+3*day)
  assert.match(instructions(m),/本轮避免追问/)
  applyMind(m,{type:'style',style:'简短'},start+3*day)
  say(m,'画一幅画',start+3*day)
  assert.match(instructions(m),/本轮避免追问/)
  applyMind(m,{type:'feedback',id,value:null},start+3*day)
  assert.equal(temperament(m).days,2)
  applyMind(m,{type:'delete',id:vote(start+4*day)},start+4*day)
  assert.equal(temperament(m).days,2)
  applyMind(m,{type:'resetFeedback'},start+4*day)
  assert.equal(temperament(m).days,0)
})

for (const platform of ['Android','iOS'] as const) {
  test(platform+' D03: private controls persist, automatic initiative, reset is complete',async t=>{
    globalThis.indexedDB=new IDBFactory()
    let now=start
    const pass='test-only'
    const a=await connect('A',pass,true,()=>now)
    await a.platform(platform)
    t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'模型回复'}}]}))
    await a.configureModel({base:'http://localhost/v1',model:'test',enabled:true,history:true,memory:true,contextual:true},0)
    let version=1
    async function send(action:MindAction) { await a.converse(action,version++) }
    for (let i=0;i<3;i++) {
      await send({type:'say',text:'去摄影',volume:'中'})
      const id=(await a.read()).mind.turns.at(-1)!.id
      if (!i) await send({type:'keep',id})
      await send({type:'feedback',id,value:'少问'})
      now+=day
    }
    a.close()
    const b=await connect('B',pass,true)
    assert.deepEqual((await b.read()).mind,freshMind())
    b.close()
    const reopened=await connect('A',pass,false,()=>now)
    const m=(await reopened.read()).mind
    assert.equal(temperament(m).tendency,'少问')
    assert.equal(m.turns[0].volume,'中')
    await reopened.reconcile()
    const active=(await reopened.read()).mind
    assert.equal(active.prompt?.source,m.memories[0].id)
    await reopened.converse({type:'clear'},active.version)
    assert.deepEqual((await reopened.read()).mind,{...freshMind(),version:active.version+1})
    reopened.close()
  })
}

test('D04: semantic budget, direct recall outside window and rejected labels',()=>{
  const m=freshMind()
  const id=keep(m,'散步')
  const item=m.memories[0]
  for (let i=0;i<associationLimit;i++) m.memories.unshift({...item,id:String(i),value:'下厨'})
  assert.equal(say(m,'遛弯').source,undefined)
  assert.equal(say(m,'散步').source,id)
  assert.throws(()=>applyMind(m,{type:'say',text:'abc',volume:'raw' as never},start),/invalid/)
})

test('D04: only the latest 14 feedback days count, regardless of turn order',()=>{
  const m=freshMind()
  const turns=Array.from({length:20},()=>say(m,'试试'))
  for (const [i,t] of turns.reverse().entries())
    applyMind(m,{type:'feedback',id:t.id,value:i<11?'多问':'少问'},start+i*day)
  assert.deepEqual(temperament(m),{days:14,tendency:'少问'})
  applyMind(m,{type:'style',style:'探索'},start+20*day)
  say(m,'一起画画',start+20*day)
  assert.match(instructions(m),/本轮避免追问/)
})

test('D05: late microphone grant releases all tracks without opening audio processing',async()=>{
  const controller=new AbortController()
  let stopped=0
  Object.defineProperty(navigator,'mediaDevices',{configurable:true,value:{
    getUserMedia:async()=>({getTracks:()=>[{stop:()=>stopped++},{stop:()=>stopped++}]})
  }})
  try {
    const result=sampleVolume(controller.signal,()=>assert.fail())
    controller.abort()
    await assert.rejects(result,/AbortError/)
    assert.equal(stopped,2)
  } finally { Reflect.deleteProperty(navigator,'mediaDevices') }
})
