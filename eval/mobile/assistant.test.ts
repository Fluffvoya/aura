import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { library, pack } from '../../core/runtime/backup.ts'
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

test('Friday brief catches up once, keeps evidence cursors and read state across restart',async t=>{
  let clock=+new Date(2026,4,4,8)
  const a=await connect('A',password,true,()=>clock)
  const read=async()=> (await a.read()).assistant
  await a.assist(collect,0)
  const note=(await read()).notes[0].id
  await a.assist({type:'watch',note,url,hour:9},1)
  await a.assist({type:'digest',day:5,hour:18,enabled:true},2)
  const id=(await read()).watches[0].id
  let day=12
  t.mock.method(globalThis,'fetch',async()=>response('报名截止 2026年5月'+day+'日'))
  await a.check(id)
  clock=+new Date(2026,4,6,9)
  day=10
  await a.check(id)
  await a.reconcile()
  assert.equal((await read()).briefs,undefined)
  const planned=+new Date(2026,4,8,18)
  assert.equal((await read()).digest?.next,planned)
  clock=planned+3600000
  await Promise.all([a.reconcile(),a.reconcile()])
  const snapshot=await read()
  assert.equal(snapshot.briefs?.length,1)
  assert.equal(snapshot.briefs![0].changes[0].count,1)
  assert.deepEqual(snapshot.briefs![0].gaps,[id])
  await a.assist({type:'read',planned},snapshot.version)
  a.close()
  clock=+new Date(2026,4,25,11)
  const b=await connect('A',password,false,()=>clock)
  await b.reconcile()
  const reports=(await b.read()).assistant.briefs!
  assert.equal(reports.length,2)
  assert.equal(reports[0].changes[0].count,0)
  assert.equal(reports[0].read,false)
  assert.equal(reports[1].read,true)
  b.close()
})

test('full archive preserves task links, requires fresh grants and honors local erasure',async t=>{
  const {a,id,note}=await seed()
  await a.assist({type:'task',task:{note,project:'循迹车',title:'提交',minutes:60,due:'2026-05-12'}},2)
  const task=(await a.read()).assistant.tasks[0]
  await write(a,{action:'create',draft:afternoon(await a.read(),task,'2026-05-09',60,now)!})
  t.mock.method(globalThis,'fetch',async()=>response('截止 2026年5月10日'))
  await a.check(id)
  const payload=await a.backup(password)
  assert.ok(!payload.includes('群公告'))
  const preview=await a.inspect(payload,password)
  assert.equal(preview.assistant?.watches[0].enabled,false)
  const command={type:'backup' as const,payload,password,reminders:false}
  await a.assist({type:'due',id:task.id,due:'2026-05-09'},4)
  await assert.rejects(a.manage({...command,assistantVersion:4},1),/stale/)
  await a.manage({...command,assistantVersion:5},1)
  const state=await a.read()
  assert.equal(state.assistant.tasks[0].due,'2026-05-12')
  assert.equal(blocks(state,task,now).minutes,60)
  assert.equal(state.assistant.watches[0].baseline?.date,'2026-05-10')
  assert.equal(await a.check(id),false)
  await a.assist({type:'erase',id:note},state.assistant.version)
  assert.deepEqual((await a.inspect(payload,password)).assistant?.notes,[])
  await a.manage(command,2)
  const restored=(await a.read()).assistant
  assert.deepEqual(restored.texts,{})
  assert.equal(restored.tasks[0].note,'')
  assert.equal(restored.watches.length,0)
  a.close()
})

test('optional stop condition withdraws the grant and leaves scheduled blocks intact',async()=>{
  const a=await connect('A',password,true,()=>now)
  await a.assist(collect,0)
  const note=(await a.read()).assistant.notes[0].id
  await a.assist({type:'task',task:{note,project:'循迹车',title:'提交',minutes:60,due:'2026-05-12'}},1)
  const task=(await a.read()).assistant.tasks[0]
  await a.assist({type:'watch',note,url,hour:9,stopTask:task.id},2)
  await write(a,{action:'create',draft:afternoon(await a.read(),task,'2026-05-09',60,now)!})
  await a.assist({type:'status',id:task.id,status:'完成'},3)
  const state=await a.read()
  assert.equal(state.assistant.watches[0].enabled,false)
  assert.equal(blocks(state,task,now).minutes,60)
  a.close()
})

test('trial is one-shot and validates URL before fetching',async t=>{
  const a=await connect('A',password,true,()=>now)
  const request=t.mock.method(globalThis,'fetch',async()=>response('报名截止 2026年5月12日'))
  for (const target of ['http://example.org/','https://user@example.org/','file:///contest']) {
    await assert.rejects(a.trial(target),/invalid/)
  }
  assert.equal((await a.trial(url))?.date,'2026-05-12')
  assert.equal(request.mock.callCount(),1)
  const state=await a.read()
  assert.equal(state.assistant.watches.length,0)
  assert.equal(state.assistant.version,0)
  a.close()
})

test('legacy archives leave sources intact and invalid source hashes block replacement',async()=>{
  const {a}=await seed()
  const data=await a.read()
  const calendar=library(data)
  const payload=await pack(calendar,'A',password)
  const command={type:'backup' as const,password,payload,reminders:false}
  await a.manage(command,0)
  const assistant=data.assistant
  assistant.texts[assistant.notes[0].hash]='替换后的内容'
  const invalid=await pack({...calendar,assistant},'A',password)
  await assert.rejects(a.manage({...command,payload:invalid},1),/backup/)
  const restored=await a.read()
  assert.equal(restored.seq,1)
  assert.equal(restored.assistant.texts[assistant.notes[0].hash],collect.text)
  a.close()
})

test('dependencies reject cycles, recurring tasks keep independent progress and spawn only once',async()=>{
  const a=await connect('A',password,true,()=>now)
  const task={note:'',title:'提交',project:'循迹车',due:'2026-05-12',minutes:60}
  await a.assist({type:'task',task},0)
  await a.assist({type:'task',task:{...task,title:'复核'}},1)
  const [review,submit]=(await a.read()).assistant.tasks
  const options={owner:'小陈',priority:'高' as const,follow:'',outcome:'收到回执',requires:[review.id],
    checklist:[{text:'提交材料',done:true}],repeat:'fixed' as const,days:7}
  await a.assist({type:'options',id:submit.id,options},2)
  await assert.rejects(a.assist({type:'options',id:review.id,options:{...options,requires:[submit.id]}},3),/cycle/)
  await a.assist({type:'status',id:submit.id,status:'完成'},3)
  await a.assist({type:'status',id:submit.id,status:'待办'},4)
  await a.assist({type:'status',id:submit.id,status:'完成'},5)
  const tasks=(await a.read()).assistant.tasks
  assert.equal(tasks.length,3)
  assert.equal(tasks[0].due,'2026-05-19')
  assert.equal(tasks[0].options?.checklist[0].done,false)
  assert.equal(tasks[2].options?.checklist[0].done,true)
  assert.equal(tasks[2].successor,tasks[0].id)
  a.close()
})
