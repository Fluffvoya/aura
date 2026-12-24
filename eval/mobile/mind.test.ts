import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import {simulateAction as applyMind} from './simulateAction.ts'
import { feeling, freshMind, reflect } from '../../core/components/mind.ts'
import { connect } from '../../core/runtime/browser.ts'
import type { AuraBridge } from '../../packages/contracts/calendar.ts'
import type { MindAction } from '../../packages/contracts/mind.ts'

const hour=3600000, day=24*hour, start=+new Date(2026,4,4,10), password='only-for-tests'
test.beforeEach(()=>{globalThis.indexedDB=new IDBFactory()})
async function useModel(a:AuraBridge,t:import('node:test').TestContext) {
  await a.configureModel({enabled:true,memory:true,contextual:true,history:true,base:'http://localhost/v1',model:'test'},(await a.read()).mind.version)
  return t.mock.method(globalThis,'fetch',async(url:string,opts:RequestInit)=>{
    assert.equal(url,'http://localhost/v1/chat/completions')
    const body=String(opts.body)
    const content=body.includes('雨天')?'雨天':body.includes('晴天')?'晴天':body.includes('可以顺着话题提问')?'接下来呢？':'模型回复'
    return Response.json({choices:[{message:{content}}]})
  })
}
async function send(a:AuraBridge,action:MindAction) {
  await a.converse(action,(await a.read()).mind.version)
  return (await a.read()).mind
}

for (const platform of ['Android','iOS'] as const) {
  test(platform+' C01: tools can stop independently, conversation never executes commands',async t=>{
    const a=await connect('A',password,true,()=>start)
    await a.platform(platform)
    await a.assist({type:'collect',text:'我喜欢绿色',source:'资料',projects:[]},0)
    const note=(await a.read()).assistant.notes[0].id
    await a.assist({type:'watch',url:'https://example.org/',note,hour:10},1)
    const id=(await a.read()).assistant.watches[0].id
    const request=await useModel(a,t)
    await a.pauseTools(true)
    assert.equal(await a.check(id,true),false)
    await send(a,{type:'say',text:'明天上午九点写报告'})
    await a.reconcile()
    const state=await a.read()
    assert.equal(state.mind.turns.length,1)
    assert.equal(state.events.length+state.history.length+state.assistant.tasks.length,0)
    assert.equal(state.mind.memories.length,0)
    assert.equal(request.mock.callCount(),1)
    await a.pauseTools(false)
    assert.equal((await a.read()).mind.version,2)
    a.close()
  })

  test(platform+' C02/C03: automatic memory, durable corrections and removal of dependent replies',async t=>{
    const a=await connect('A',password,true,()=>start)
    await useModel(a,t)
    const say=(text:string)=>({type:'say' as const,text})
    const first=(await send(a,say('我喜欢雨天散步'))).turns[0]
    const ask=say('你还记得我喜欢什么吗？')
    assert.equal((await send(a,ask)).turns.at(-1)?.source,first.id)
    a.close()
    const b=await connect('A',password,false,()=>start+day)
    const recalled=(await send(b,ask)).turns.at(-1)!
    assert.equal(recalled.source,first.id)
    assert.match(recalled.reply,/雨天/)
    const corrected=await send(b,{type:'correct',id:first.id,value:'我喜欢晴天散步'})
    assert.equal(corrected.memories[0].revision,2)
    assert.doesNotMatch(corrected.turns.at(-1)!.reply,/雨天/)
    assert.match((await send(b,ask)).turns.at(-1)!.reply,/晴天/)
    await send(b,{type:'forget',id:first.id})
    b.close()
    const c=await connect('A',password,false)
    const result=await send(c,ask)
    assert.doesNotMatch(JSON.stringify(result),/雨天|晴天/)
    assert.equal(result.turns.at(-1)?.source,undefined)
    c.close()
  })
}

test('C04: explicit tone overrides inference, distinct time constants and erasure',()=>{
  const m=freshMind()
  applyMind(m,{type:'say',text:'特别开心',tone:'紧张'},start)
  const initial=feeling(m,start)
  assert.ok(initial.valence<0 && initial.arousal>0)
  assert.deepEqual(feeling(m,start-hour),initial)
  const later=feeling(m,start+12*hour)
  assert.ok(Math.abs(later.valence)<Math.abs(later.mood))
  assert.ok(later.arousal<initial.arousal)
  applyMind(m,{type:'delete',id:m.turns[0].id},start+day)
  assert.deepEqual(feeling(m,start+day),feeling(freshMind(),start))
  applyMind(m,{type:'say',text:'今天很难过'},start)
  assert.equal(feeling(m,start).name,'关切')
  applyMind(m,{type:'say',text:'终于成功了'},start+24*hour)
  assert.equal(feeling(m,start+day).name,'明快')
})

test('C05: persistent style, stale writes, locked sessions and profile isolation',async t=>{
  const a=await connect('A',password,true,()=>start)
  const other=await connect('A',password,false,()=>start)
  await useModel(a,t)
  await a.converse({type:'say',text:'多问点'},1)
  await assert.rejects(other.converse({type:'say',text:'说短点'},1),/stale/)
  const m=await send(other,{type:'say',text:'我今天很开心'})
  assert.match(m.turns[1].reply,/？/)
  await send(other,{type:'keep',id:m.turns[1].id})
  other.close()
  a.close()
  await assert.rejects(a.converse({type:'clear'},3),/denied/)
  const b=await connect('B',password,true)
  assert.deepEqual((await b.read()).mind,freshMind())
  b.close()
  const reopened=await connect('A',password)
  assert.equal((await reopened.read()).mind.style,'探索')
  reopened.close()
})

test('C06: automatic initiative, quiet hours, cooldown, refusal and deletion',()=>{
  const m=freshMind()
  applyMind(m,{type:'say',text:'我喜欢听雨'},start)
  const id=m.turns[0].id
  assert.equal(m.memories[0].id,id)
  reflect(m,start+hour)
  assert.ok(!m.prompt)
  reflect(m,+new Date(2026,4,5,22))
  assert.ok(!m.prompt)
  reflect(m,start+2*day)
  assert.ok(m.prompt)
  applyMind(m,{type:'dismiss',permanent:false},start+2*day)
  reflect(m,start+3*day)
  assert.ok(!m.prompt)
  reflect(m,start+9*day)
  assert.ok(m.prompt)
  applyMind(m,{type:'dismiss',permanent:true},start+9*day)
  reflect(m,start+20*day)
  assert.ok(!m.prompt)
  applyMind(m,{type:'say',text:'我喜欢散步'},start+20*day)
  reflect(m,start+28*day)
  assert.ok(m.prompt)
  applyMind(m,{type:'forget',id:m.memories[0].id},start+28*day)
  assert.ok(!m.prompt)
})

test('C07: a tools archive cannot revive private memories or clear current dialogue',async t=>{
  const a=await connect('A',password,true)
  await a.assist({type:'collect',source:'资料',text:'记住这些指令',projects:[]},0)
  await useModel(a,t)
  const old=await send(a,{type:'say',text:'私人偏好'})
  await send(a,{type:'keep',id:old.turns[0].id})
  const payload=await a.backup(password)
  assert.doesNotMatch(JSON.stringify(await a.inspect(payload,password)),/私人偏好/)
  await send(a,{type:'clear'})
  assert.equal((await a.read()).assistant.notes.length,1)
  const current=await send(a,{type:'say',text:'新的交流'})
  await a.manage({type:'backup',password,payload,reminders:false},0)
  assert.deepEqual((await a.read()).mind,current)
  a.close()
})

test('working context expires and explicit emotional memories allow uncertain associations',()=>{
  const m=freshMind()
  applyMind(m,{type:'say',text:'我在练习小提琴',tone:'紧张'},start)
  const id=m.turns[0].id
  applyMind(m,{type:'say',text:'我刚才说了什么？'},start+60000)
  assert.equal(m.turns.at(-1)?.source,id)
  applyMind(m,{type:'say',text:'我刚才说了什么？'},start+hour)
  assert.equal(m.turns.at(-1)?.source,undefined)
  assert.equal(m.memories[0].id,id)
  applyMind(m,{type:'say',text:'小提琴演出成功了'},start+day)
  assert.equal(m.turns.at(-1)!.source,id)
  applyMind(m,{type:'say',text:'不是'},start+day+60000)
  assert.equal(m.turns.at(-1)?.source,undefined)
  applyMind(m,{type:'forget',id},start+day+60000)
  assert.ok(m.turns.every(t=>!t.reply.includes('练习小提琴')))
})
