import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { connect } from '../../core/runtime/browser.ts'
import { dateOf, wall, instant, expand, defaultCalendar, available, holiday, keys, DAY } from '../../core/components/time.ts'
import { eveningPlans, propose } from '../../core/components/dialogue.ts'
import { exportICS, importICS } from '../../core/components/ics.ts'
import type { Change, Draft, Entry, CalendarBridge } from '../../packages/contracts/calendar.ts'

const zone = 'Asia/Shanghai'
const now = instant('2026-05-04T08:00',zone)
const at = (day:string,hour='09:00') => instant('2026-05-'+day+'T'+hour,zone)
const seed:Draft = { title:'例会',zone,start:at('04'),end:at('04','10:00'),reminder:10 }
const weekly:Draft = {...seed,rule:{frequency:'weekly',count:4}}
const password = 'local-test-only'
async function write(a: CalendarBridge,change:Change) {
  const {operationId,previewId} = await a.prepare(change)
  return a.commit({operationId,previewId})
}
test.beforeEach(() => { globalThis.indexedDB = new IDBFactory() })
for (const platform of ['Android','iOS'] as const) {
  test(platform+' 02/03: split by original key and preserve cancellations and delivery identity',async () => {
    const a = await connect('A',password,true,()=>now)
    await a.platform(platform)
    const {id} = await write(a,{action:'create',draft:weekly})
    await a.reconcile()
    const old = Object.values((await a.read()).deliveries).find(d => d.start === at('11'))!.token!
    const moved = {...seed,start:at('13'),end:at('13','10:00')}
    await write(a,{action:'edit',id,revision:1,key:'2026-05-11',scope:'one',draft:moved})
    const cancellation = await a.prepare({action:'remove',id,revision:2,key:'2026-05-18',scope:'one'})
    assert.equal(cancellation.original?.start,at('18'))
    await a.commit({operationId:cancellation.operationId,previewId:cancellation.previewId})
    await a.reconcile()
    const s = await a.read()
    assert.deepEqual(expand(s.events,now,now+31*DAY).map(e=>e.start),[at('04'),at('13'),at('25')])
    assert.equal(expand(s.events,at('13','08:00'),at('13','11:00'))[0].occurrence,'2026-05-11')
    assert.deepEqual(Object.values(s.deliveries).map(d=>d.start),[at('04'),at('13'),at('25')])
    assert.equal(await a.resolveNotification(old),undefined)
    await write(a,{action:'edit',id,revision:3,key:'2026-05-11',scope:'future',
      draft:{...seed,start:at('13','11:00'),end:at('13','12:00')}})
    await a.reconcile()
    const next = await a.read()
    assert.equal(next.events.length,2)
    assert.deepEqual(expand(next.events,now,now+60*DAY).map(e=>e.start),[at('04'),at('13','11:00'),at('25','11:00')])
    assert.equal(Object.keys(next.deliveries).length,3)
    await a.manage({type:'undo'},next.seq)
    assert.deepEqual(expand((await a.read()).events,now,now+60*DAY).map(e=>e.start),[at('04'),at('13'),at('25')])
    a.close()
  })
  test(platform+' manual and dialogue proposals use the same service',async () => {
    const a = await connect('A',password,true,()=>now)
    const b = await connect('B',password,true,()=>now)
    await a.platform(platform);await b.platform(platform)
    const proposal = propose('每周一09:00 例会 共4次',now,zone)!
    assert.deepEqual(proposal,weekly)
    await write(a,{action:'create',draft:weekly})
    await write(b,{action:'create',draft:proposal})
    const summary = async (c:CalendarBridge) => {
      await c.reconcile()
      const s = await c.read()
      return { events:expand(s.events,now,now+31*DAY).map(e=>[e.title,e.start,e.end]),
        reminders:Object.values(s.deliveries).map(d=>[d.at,d.state]) }
    }
    assert.deepEqual(await summary(a),await summary(b))
    a.close(); b.close()
  })
}

test('04: all-day and floating dates, fixed instants, DST gap and fold',() => {
  const la = 'America/Los_Angeles'
  const birthday:Entry = {...seed,details:{mode:'allDay'},start:at('04','00:00'),end:at('05','00:00'),id:'a',revision:1}
  assert.equal(dateOf(expand([birthday],now-DAY,now+2*DAY,la)[0].start,la),'2026-05-04')
  const start = instant('2026-03-01T09:00',la)
  const meeting:Entry = {...weekly,zone:la,id:'b',revision:1,start,end:start+3600000}
  const instances = expand([meeting],start,start+28*DAY,zone)
  assert.equal(instances[1].start-start,7*DAY-3600000)
  assert.ok(instances.every(e => wall(e.start,la).includes('09:00')))
  meeting.details = {mode:'fixed'}
  assert.equal(expand([meeting],start,start+28*DAY,zone)[1].start-start,7*DAY)
  assert.equal(wall(instant('2026-03-08T02:30',la),la).slice(11,16),'03:30')
  assert.equal(instant('2026-11-01T01:30',la,true)-instant('2026-11-01T01:30',la),3600000)
})

test('08: ICS source and UID deduplication, updates, overrides and safe export',async () => {
  const a = await connect('A',password,true,()=>now)
  const base:Entry = {...weekly,id:'abc',revision:1,details:{notes:'hidden',task:'internal'}}
  const text = exportICS([base])
  assert.doesNotMatch(text,/hidden|internal/)
  const cmd = {type:'import',text,source:'team',calendar:'main'} as const
  await a.manage(cmd,0)
  await a.manage(cmd,1)
  const first = await a.read()
  assert.equal(first.seq,1)
  assert.equal(first.events.length,1)
  const changed = exportICS([{...base,revision:2,exceptions:{'2026-05-11':{...seed,start:at('13'),end:at('13','10:00')},'2026-05-18':null}}])
  const plan = importICS(changed,'team','main',first.events)
  assert.equal(plan.updated,1)
  await a.manage({...cmd,text:changed},1)
  const current = await a.read()
  const round = importICS(exportICS(current.events),'new','main',[])
  assert.deepEqual(expand(round.changes,now,now+31*DAY).map(e=>e.start),[at('04'),at('13'),at('25')])
  assert.equal(importICS(text.replace('WEEKLY','HOURLY'),'team','main',[]).warnings.length,1)
  assert.equal(importICS(text.replaceAll(zone,'Missing/Zone'),'team','main',[]).changes.length,0)
  a.close()
})

test('encrypted backup validates profile and data, restores attachments without device tokens',async () => {
  const a = await connect('A',password,true,()=>now)
  await write(a,{action:'create',draft:{...weekly,details:{file:{name:'a.txt',content:'YWJj'},task:'t1'}}})
  await a.reconcile()
  const original = await a.read()
  const token = Object.values(original.deliveries)[0].token!
  const payload = await a.backup(password)
  assert.ok(!payload.includes('例会'))
  const b = await connect('B',password,true,()=>now)
  await assert.rejects(b.inspect(payload,password),/backup/)
  await assert.rejects(a.inspect(payload,'incorrect'),/backup/)
  const id = original.events[0].id
  await write(a,{action:'remove',id,revision:1})
  await assert.rejects(a.manage({type:'backup',password,payload:payload.slice(0,-4),reminders:true},2),/backup/)
  assert.equal((await a.read()).trash.length,1)
  await a.manage({type:'backup',password,payload,reminders:true},2)
  await a.reconcile()
  assert.deepEqual((await a.read()).events,original.events)
  assert.equal(await a.resolveNotification(token),undefined)
  a.close();b.close()
})

test('calendar visibility, travel buffers, holidays, leap dates and month end',() => {
  const c = {...defaultCalendar(),visible:false}
  const event:Entry = {...seed,id:'e',revision:1,details:{buffer:30}}
  assert.deepEqual(available([event],[c],now,now+4*3600000,60).map(x=>x.start),[at('04','10:30')])
  assert.equal(available([event],[{...c,busy:false}],now,now+4*3600000,60).length,4)
  assert.equal(holiday('2026-05-09')?.work,true)
  assert.equal(holiday('2030-05-09'),undefined)
  const m:Draft = {...seed,start:instant('2026-01-31',zone),rule:{frequency:'monthly'}}
  assert.deepEqual(keys(m,'2026-01-01','2026-03-31'),['2026-01-31','2026-03-31'])
  m.rule!.lastDay = true
  assert.equal(keys(m,'2026-02-01','2026-02-28')[0],'2026-02-28')
})

test('two non-adjacent evenings are rechecked and committed as a single operation',async () => {
  const a = await connect('A',password,true,()=>now)
  const state = await a.read()
  const options = eveningPlans([],state.calendars,'练车',now,zone)
  assert.equal(options.length,2)
  const selected = options[0]
  const op = await a.prepare({action:'create',draft:selected})
  const second = at('13','18:00')
  await write(a,{action:'create',draft:{...seed,start:second,end:second+3600000}})
  await assert.rejects(a.commit({operationId:op.operationId,previewId:op.previewId}),/stale/)
  const review = await a.prepare({action:'create',draft:selected})
  assert.equal(review.conflicts.length,1)
  const {id} = await a.commit({operationId:review.operationId,previewId:review.previewId})
  await write(a,{action:'edit',id,revision:1,scope:'one',key:'2026-05-13',
    draft:{...selected,start:second+1800000,end:second+5400000}})
  const items = expand((await a.read()).events,now,now+15*DAY).filter(e => e.id===id)
  assert.deepEqual(items.map(e=>e.start),[at('11','18:00'),at('13','18:30')])
  assert.equal(propose('明天上午帮我留一小时改报告',now,zone)?.title,'改报告')
  a.close()
})

test('archive pauses queues, merging preserves links, restore one or a future segment',async () => {
  const a = await connect('A',password,true,()=>now)
  const main = defaultCalendar()
  const work = {...main,id:'work',name:'工作'}
  await a.manage({type:'calendars',calendars:[main,work]},0)
  const {id} = await write(a,{action:'create',draft:{...weekly,details:{calendar:'work',task:'t'}}})
  await a.manage({type:'calendars',calendars:[main,{...work,archived:true}]},2)
  assert.deepEqual((await a.read()).deliveries,{})
  await a.manage({type:'calendars',calendars:[main],merge:'main'},3)
  const merged = await a.read()
  assert.equal(merged.events[0].details?.task,'t')
  assert.equal(Object.keys(merged.deliveries).length,4)
  await write(a,{action:'remove',id,revision:2,scope:'one',key:'2026-05-11'})
  await a.manage({type:'restore',id,key:'2026-05-11'},5)
  await write(a,{action:'remove',id,revision:4,scope:'future',key:'2026-05-18'})
  const cut = await a.read()
  assert.equal(Object.keys(cut.deliveries).length,2)
  await a.manage({type:'restore',id:cut.trash[0].id},7)
  assert.equal(Object.keys((await a.read()).deliveries).length,4)
  a.close()
})

test('multiple alarms are independent and dismissed tokens stay invalid',async () => {
  const a = await connect('A',password,true,()=>now)
  const {id} = await write(a,{action:'create',draft:{...seed,details:{alarms:[10,30],clock:'08:15',silent:true}}})
  await a.reconcile()
  const first = (await a.read()).deliveries
  assert.equal(Object.keys(first).length,3)
  assert.ok(first[id].muted)
  await a.manage({type:'alarm',id,minutes:10},1)
  await a.reconcile()
  assert.equal((await a.read()).deliveries[id].at,now+600000)
  assert.equal(await a.resolveNotification(first[id].token!),undefined)
  await a.manage({type:'alarm',id,minutes:0},2)
  await a.reconcile()
  assert.equal(Object.keys((await a.read()).deliveries).length,2)
  a.close()
})

test('a detached override requires an explicit choice when replacing a series',async () => {
  const a = await connect('A',password,true,()=>now)
  const {id} = await write(a,{action:'create',draft:weekly})
  await write(a,{action:'edit',id,revision:1,scope:'one',key:'2026-05-11',draft:{...seed,start:at('13'),end:at('13','10:00')}})
  const replace = {action:'edit',id,revision:2,scope:'all',draft:seed} as const
  await assert.rejects(a.prepare(replace),/detached/)
  await write(a,{...replace,detached:{'2026-05-11':'keep'}})
  assert.equal((await a.read()).events.length,2)
  a.close()
})
