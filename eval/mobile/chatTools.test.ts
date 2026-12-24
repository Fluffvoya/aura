import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {connect} from '../../core/runtime/browser.ts'
import {dueAlarms,dueTasks,localResults} from '../../core/components/chat.ts'
import {explicitReminder,parseTool} from '../../core/runtime/chatTools.ts'
import {defaultCalendar} from '../../core/components/time.ts'

const config={base:'https://model.example/v1',key:'secret',model:'demo',enabled:true,history:true,memory:true,contextual:true}
const start=+new Date('2026-12-25T10:00')
const input='Aura，你可以帮我安排一下明天早上10点的提醒吗，明天早上十点我有一个职业生涯规划课'
const args={title:'职业生涯规划课',start:'2026-12-25T10:00',reminder:0}
async function fixture() {
  globalThis.indexedDB=new IDBFactory()
  let now=start-86400000
  const b=await connect('local',undefined,false,()=>now)
  await b.configureModel(config,0)
  async function say(text:string) {
    await b.converse({type:'say',text},(await b.read()).mind.version)
    return (await b.read()).mind.turns.at(-1)!
  }
  return {b,say,advance:(time:number)=>now=time}
}
test('chat: streamed tool, preview, single commit, alarm, snooze, dismissal and private local query',async t=>{
  const {b,say,advance}=await fixture()
  const requests:string[]=[]
  t.mock.method(globalThis,'fetch',async(_:string,opts:RequestInit)=>{
    requests.push(String(opts.body))
    if (requests.length>1) return Response.json({choices:[{message:{tool_calls:[{function:{name:'agenda',arguments:'{"date":"2026-12-25"}'}}]},finish_reason:'tool_calls'}]})
    const raw=JSON.stringify(args)
    const chunks=[{name:'schedule',arguments:raw.slice(0,9)},{arguments:raw.slice(9)}]
    return new Response(chunks.map((fn,i)=>'data: '+JSON.stringify({choices:[{delta:{tool_calls:[{index:0,function:fn}]},finish_reason:i?'tool_calls':null}]})+'\n\n').join(''))
  })
  const turn=await say(input)
  assert.match(requests[0],/主动问候/)
  assert.match(requests[0],/2026-12-25/)
  assert.equal(JSON.parse(requests[0]).tools.length,4)
  assert.equal(turn.tool?.kind,'schedule')
  const draft=turn.tool.draft
  assert.equal(draft.start,start)
  assert.equal(draft.reminder,0)
  assert.equal((await b.read()).events.length,0)
  const change={action:'create' as const,draft}
  const {operationId,previewId}=await b.prepare(change,turn.id)
  await b.commit({operationId,previewId})
  await b.commit({operationId,previewId})
  const duplicate=await b.prepare(change,turn.id)
  await assert.rejects(b.commit({operationId:duplicate.operationId,previewId:duplicate.previewId}),/stale/)
  await b.reconcile()
  assert.equal((await b.read()).mind.turns[0].resolution,'saved')
  advance(start)
  await b.reconcile()
  const s=await b.read()
  assert.equal(s.events.length,1)
  const [alarm]=dueAlarms(s,start)
  assert.equal(alarm.title,args.title)
  assert.equal(await b.claimAlarm(alarm.id,start),false)
  await b.desktopNotifications(true)
  assert.equal(await b.claimAlarm(alarm.id,start),true)
  assert.equal(await b.claimAlarm(alarm.id,start),false)
  await b.manage({type:'alarm',id:alarm.id,minutes:10},s.seq)
  await b.reconcile()
  assert.equal(dueAlarms(await b.read(),start).length,0)
  advance(start+600000)
  await b.reconcile()
  assert.equal(dueAlarms(await b.read(),start+600000).length,1)
  await b.manage({type:'alarm',id:alarm.id,minutes:0},(await b.read()).seq)
  await b.reconcile()
  assert.equal(dueAlarms(await b.read(),start+600000).length,0)
  await b.configureModel({...config,history:false},(await b.read()).mind.version)
  const q=await say('今天有什么安排')
  assert.equal(q.tool?.kind,'agenda')
  assert.match(localResults(await b.read(),q.tool)[0],/职业生涯规划课/)
  assert.doesNotMatch(requests[1],/职业生涯规划课/)
  b.close()
})

test('chat: text-only gateway, cancel, confirm task, local query, quiet hours and pause',async t=>{
  const {b,say}=await fixture()
  const requests:string[]=[]
  let call={tool:'task',args:{} as object}
  t.mock.method(globalThis,'fetch',async(_:string,opts:RequestInit)=>{
    requests.push(String(opts.body))
    if (JSON.parse(String(opts.body)).tools) return new Response(null,{status:400})
    return Response.json({choices:[{message:{content:JSON.stringify(call)}}]})
  })
  call.args={title:'本机待办标题',due:'2026-12-24'}
  const first=await say('添加待办')
  assert.equal(first.tool?.kind,'task')
  await b.converse({type:'cancelTool',id:first.id},(await b.read()).mind.version)
  await assert.rejects(b.confirmTask(first.id,(await b.read()).mind.version),/stale/)
  const second=await say('添加另一项待办')
  assert.equal((await b.read()).assistant.tasks.length,0)
  await b.confirmTask(second.id,(await b.read()).mind.version)
  await assert.rejects(b.confirmTask(second.id,(await b.read()).mind.version),/stale/)
  const s=await b.read()
  assert.equal(dueTasks(s,start-86400000).length,1)
  assert.equal(dueTasks(s,start-86400000-7200000).length,0)
  await b.pauseTools(true)
  assert.equal(dueTasks(await b.read(),start-86400000).length,0)
  call={tool:'tasks',args:{}}
  const q=await say('查看所有任务')
  assert.equal(q.tool?.kind,'tasks')
  assert.equal(localResults(await b.read(),q.tool).length,1)
  assert.match(requests.at(-1)!,/自动运行已暂停/)
  assert.doesNotMatch(requests.join(''),/本机待办标题/)
  b.close()
})

test('chat: ordinary text cannot commit or falsely acknowledge the example reminder',async t=>{
  const {b,say}=await fixture()
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'已经帮你设置好了。'}}]}))
  const result=await say(input)
  assert.equal(result.tool?.kind,'schedule')
  assert.equal(result.tool.draft.title,args.title)
  assert.equal(result.tool.draft.start,start)
  assert.equal(result.tool.draft.reminder,0)
  assert.match((await say('提醒我交作业')).reply,/没有保存/)
  assert.equal((await b.read()).events.length,0)
  b.close()
})

test('chat: explicit time wins over a shifted start, early alarm or missing reminder',async t=>{
  const {b,say}=await fixture()
  let call:object={}
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:JSON.stringify(call)}}]}))
  for (const overrides of [{start:'2026-12-25T22:00'},{reminder:15},{reminder:undefined}]) {
    call={tool:'schedule',args:{...args,...overrides}}
    const {tool}=await say('明天上午十点提醒我上课')
    assert.equal(tool?.kind,'schedule')
    assert.equal(tool.draft.start,start)
    assert.equal(tool.draft.reminder,0)
  }
  call={tool:'schedule',args,extra:{tool:'task'}}
  assert.equal((await say(input)).tool,undefined)
  assert.equal((await b.read()).events.length,0)
  b.close()
})

test('chat: changed, cancelled and elapsed previews cannot write events or receipts',async t=>{
  const {b,say,advance}=await fixture()
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'好的'}}]}))
  const turn=await say(input)
  assert.equal(turn.tool?.kind,'schedule')
  const draft=turn.tool.draft
  async function preview(id:string,title=draft.title) {
    const {operationId,previewId}=await b.prepare({action:'create',draft:{...draft,title}},id)
    return {operationId,previewId}
  }
  await assert.rejects(b.commit(await preview(turn.id,'替换标题')),/stale/)
  const cancelled=await preview(turn.id)
  await b.converse({type:'cancelTool',id:turn.id},(await b.read()).mind.version)
  await assert.rejects(b.commit(cancelled),/stale/)
  const next=await say(input)
  advance(start-60000)
  const elapsed=await preview(next.id)
  advance(start)
  await assert.rejects(b.commit(elapsed),/pastAlarm/)
  const state=await b.read()
  assert.equal(state.events.length,0)
  assert.equal(state.history.length,0)
  assert.equal(state.mind.turns.at(-1)?.resolution,undefined)
  b.close()
})

test('chat: reject unlisted functions, extra fields, invalid dates, elapsed alarms and read-only calendars',()=>{
  const s={allowed:true,toolsPaused:false,calendars:[defaultCalendar()]}
  const parse=(name:string,value:object)=>parseTool(name,JSON.stringify(value),s,start-60000)
  for (const value of [{...args,reminder:10},{...args,start:'2026-02-30T10:00'},{...args,unknown:true},{...args,reminder:-1}])
    assert.throws(()=>parse('schedule',value))
  assert.throws(()=>parse('delete',{}))
  assert.throws(()=>parse('agenda',{date:'2026-12-25',days:500}))
  s.calendars[0].readOnly=true
  assert.throws(()=>parse('schedule',args))
})

test('chat: relative reminders cross midnight and require confirmation before firing',async t=>{
  const {b,say,advance}=await fixture()
  const midnight=+new Date('2026-12-25T00:00')
  advance(midnight-95000)
  let content='好的'
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content}}]}))
  const turn=await say('请帮我十分钟后提醒我喝水')
  assert.equal(turn.tool?.kind,'schedule')
  const draft=turn.tool.draft
  assert.equal(draft.start,midnight+9*60000)
  assert.equal(draft.title,'喝水')
  assert.equal((await b.read()).events.length,0)
  content=JSON.stringify({tool:'schedule',args})
  const shifted=await say('半小时后提醒我休息')
  assert.equal(shifted.tool?.kind,'schedule')
  assert.equal(shifted.tool.draft.start,midnight+29*60000)
  const {operationId,previewId}=await b.prepare({action:'create',draft},turn.id)
  await b.commit({operationId,previewId})
  await b.reconcile()
  advance(draft.start)
  await b.reconcile()
  assert.equal(dueAlarms(await b.read(),draft.start)[0]?.title,'喝水')
  b.close()
})

test('chat: relative fallback accepts one clear delay and preserves spaces in titles',()=>{
  const s={allowed:true,toolsPaused:false,calendars:[defaultCalendar()]}
  for (const [delay,minutes] of [['45 分钟',45],['四十五分钟',45],['两小时',120]] as const) {
    const draft=explicitReminder(delay+'后提醒我看 Team A',s,start)?.draft
    assert.equal(draft?.start,start+minutes*60000)
    assert.equal(draft.title,'看 Team A')
  }
  for (const text of ['取消十分钟后提醒我喝水','每隔十分钟后提醒我喝水','0分钟后提醒我喝水','十分钟后提醒我','十分钟后提醒我喝水，半小时后提醒我休息'])
    assert.equal(explicitReminder(text,s,start),undefined)
  s.calendars[0].readOnly=true
  assert.equal(explicitReminder('十分钟后提醒我喝水',s,start),undefined)
})

test('chat: compound delays use elapsed minutes and reject conflicting units',()=>{
  const s={allowed:true,toolsPaused:false,calendars:[defaultCalendar()]}
  for (const [delay,minutes] of [['一个半小时',90],['两小时半',150],['1 小时 20 分钟',80],['两个小时零五分钟',125],['半个小时',30]] as const) {
    const draft=explicitReminder(delay+'后提醒我看 Team A',s,start+1)?.draft
    assert.equal(draft?.start,start+(minutes+1)*60000,delay)
    assert.equal(draft.title,'看 Team A')
  }
  for (const delay of ['一小时六十分钟','一个半小时半','两小时半分钟','零个半小时','100小时','一小时和两小时'])
    assert.equal(explicitReminder(delay+'后提醒我喝水',s,start),undefined,delay)
})

test('chat: next week follows local Monday across the year boundary',()=>{
  const s={allowed:true,toolsPaused:false,calendars:[defaultCalendar()]}
  const sunday=+new Date('2026-12-27T22:00')
  for (const [clock,expected] of [
    ['下周一上午九点十五分','2026-12-28T09:15'],['下周天晚上七点半','2027-01-03T19:30'],
    ['下周日 09：05','2027-01-03T09:05'],['明天下午两点零五分','2026-12-28T14:05'],
    ['后天零点','2026-12-29T00:00'],['今天23点59分','2026-12-27T23:59']
  ]) {
    const draft=explicitReminder(clock+'提醒我看 Team A',s,sunday)?.draft
    assert.equal(draft?.start,+new Date(expected),clock)
    assert.equal(draft.title,'看 Team A')
    assert.equal(draft.reminder,0)
  }
  for (const request of ['今天九点提醒我开会','明天九点六十分提醒我开会','下周一24:00提醒我开会',
    '取消下周一九点提醒我开会','明天九点的提醒吗，明天十点我有课','下周一九点提醒我开会和下周二交报告'])
    assert.equal(explicitReminder(request,s,sunday),undefined,request)
})

test('chat: an incorrect model date cannot shift a next-week reminder or save it',async t=>{
  const {b,say}=await fixture()
  const content=JSON.stringify({tool:'schedule',args})
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content}}]}))
  const {tool}=await say('下周一上午九点十五分提醒我参加 Team A 例会')
  assert.equal(tool?.kind,'schedule')
  assert.equal(tool.draft.start,+new Date('2026-12-28T09:15'))
  assert.equal(tool.draft.title,'参加 Team A 例会')
  assert.equal((await b.read()).events.length,0)
  b.close()
})
