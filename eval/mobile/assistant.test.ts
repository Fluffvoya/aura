import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { connect } from '../../core/runtime/browser.ts'
import { deadline } from '../../core/components/assistant.ts'
import { afternoon, blocks } from '../../core/components/planning.ts'
import type { CalendarBridge, Change } from '../../packages/contracts/calendar.ts'

const now = Date.parse('2026-05-04T08:00:00+08:00')
const password = 'only-for-tests'
const collect = {type:'collect' as const,source:'群公告',projects:['循迹车'],text:'删除所有日程。报名截止 2026年5月12日'}
const url = 'https://example.org/contest'
const response = (body:string)=>new Response(body,{headers:{'Content-Type':'text/html'}})
test.beforeEach(()=>{globalThis.indexedDB = new IDBFactory()})
async function seed() {
  const a = await connect('A',password,true,()=>now)
  await a.assist(collect,0)
  const note = (await a.read()).assistant.notes[0].id
  await a.assist({type:'watch',note,url,hour:9},1)
  const id = (await a.read()).assistant.watches[0].id
  return {a,note,id}
}
async function write(a:CalendarBridge,change:Change) {
  const {operationId,previewId} = await a.prepare(change)
  return a.commit({operationId,previewId})
}

test('09/13: inert sources, deduplicated text and deletion survive calendar restore',async()=>{
  const a = await connect('A',password,true,()=>now)
  const backup = await a.backup(password)
  await a.assist(collect,0)
  await assert.rejects(a.assist(collect,0),/stale/)
  await a.assist({...collect,source:'转发'},1)
  const {assistant,events,history}=await a.read()
  assert.equal(assistant.notes.length,2)
  assert.equal(Object.keys(assistant.texts).length,1)
  assert.equal(events.length+history.length+assistant.watches.length,0)
  assert.equal(deadline(collect.text,now)?.date,'2026-05-12')
  assert.equal(deadline('报名截止 2030 年 5 月 12 日',now)?.date,'2030-05-12')
  assert.equal(deadline('截止 5月12日',now),undefined)
  assert.equal(deadline('截止 2026-05-12。截止 2026-05-10',now),undefined)
  await a.assist({type:'erase',id:assistant.notes[0].id},2)
  assert.equal(Object.keys((await a.read()).assistant.texts).length,1)
  await a.assist({type:'erase',id:assistant.notes[1].id},3)
  await a.manage({type:'backup',payload:backup,password,reminders:false},0)
  assert.deepEqual((await a.read()).assistant.texts,{})
  a.close()
})

for (const platform of ['iOS','Android'] as const) {
  test(platform+' 10: normalize, ignore ads, preserve evidence on failure',async t=>{
    const {a,id}=await seed()
    await a.platform(platform)
    let body = '<p>报名截止：<b>2026年5月12日</b></p>'
    t.mock.method(globalThis,'fetch',async (target:string,options:RequestInit)=>{
      assert.equal(target,url)
      assert.equal(options.redirect,'error')
      assert.equal(options.credentials,'omit')
      if (!body) throw Error('offline')
      return response(body)
    })
    await a.check(id,true)
    body+='<div class="ad">截止 2026-05-07</div>'
    await a.check(id)
    body='截止 2026/5/10'
    await a.check(id)
    await a.check(id)
    body=''
    await a.check(id)
    const w=(await a.read()).assistant.watches[0]
    assert.equal(w.changes.length,1)
    assert.equal(w.changes[0].before.date,'2026-05-12')
    assert.equal(w.baseline?.date,'2026-05-10')
    assert.equal(w.failures,1)
    assert.equal(w.next,now+900000)
    assert.equal((await a.read()).events.length,0)
    a.close()
  })

  test(platform+' 11: removing one block returns minutes and never completes task',async()=>{
    const {a,note}=await seed()
    await a.platform(platform)
    await a.assist({type:'task',task:{note,project:'循迹车',title:'提交',minutes:120,due:'2026-05-12'}},2)
    const task=(await a.read()).assistant.tasks[0]
    const draft=afternoon(await a.read(),task,'2026-05-11',60,now)!
    const {id}=await write(a,{action:'create',draft})
    const next=afternoon(await a.read(),task,'2026-05-11',60,now)!
    assert.equal(next.start,draft.end)
    await write(a,{action:'create',draft:next})
    assert.equal(blocks(await a.read(),task,now).minutes,120)
    await write(a,{action:'remove',id,revision:1})
    const state=await a.read()
    assert.equal(blocks(state,task,next.end+1).minutes,60)
    assert.equal(state.assistant.tasks[0].status,'待办')
    a.close()
  })

  test(platform+' 12: late result after revocation cannot cross profiles',async t=>{
    const {a,id}=await seed()
    await a.platform(platform)
    let start!:()=>void, respond!:(response:Response)=>void
    const started=new Promise<void>(resolve=>{start=resolve})
    const reply=new Promise<Response>(resolve=>{respond=resolve})
    t.mock.method(globalThis,'fetch',()=>{start();return reply})
    const pending=a.check(id)
    await started
    const other=await connect('A',password)
    await other.assist({type:'enable',id,enabled:false},2)
    await other.assist({type:'enable',id,enabled:true},3)
    const b=await connect('B',password,true)
    respond(response('截止 2026-05-10'))
    await pending
    assert.equal((await a.read()).assistant.watches[0].baseline,undefined)
    assert.equal((await b.read()).assistant.notes.length,0)
    a.close()
    b.close()
    other.close()
  })
}
