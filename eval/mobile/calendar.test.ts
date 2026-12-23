import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { connect } from '../../core/runtime/browser.ts'
import { agenda } from '../../core/components/calendar.ts'
import type { Change, Confirmation } from '../../packages/contracts/calendar.ts'

const now = Date.parse('2026-05-04T08:00:00+08:00')
const midnight = now + 16 * 3600_000
const draft = { title: '报告', zone: 'Asia/Shanghai', start: midnight-1800_000, end: midnight+1800_000, reminder: 10 }
const create = { action: 'create', draft } as const
const confirm = ({previewId,operationId}: Confirmation) => ({previewId,operationId})

async function fixture() {
  globalThis.indexedDB = new IDBFactory()
  let time = now
  const open = () => connect('A', 'example-test', false, () => time)
  const a = await connect('A', 'example-test', true, () => time)
  async function submit(change: Change) {
    return a.commit(confirm(await a.prepare(change)))
  }
  return {a, open, submit, advance: (ms: number) => { time += ms }}
}

test('01: clip both days, edit the original and cancel its alarm', async () => {
  const { a, submit } = await fixture()
  const { id } = await submit(create)
  const { events } = await a.read()
  assert.equal(agenda(events,now,midnight)[0].end,midnight)
  assert.equal(agenda(events,midnight,draft.end)[0].start,midnight)
  await submit({action:'edit',id,revision:1,draft:{...draft,end:midnight}})
  const updated = await a.read()
  assert.equal(updated.events.length,1)
  assert.equal(agenda(updated.events,midnight,draft.end).length,0)
  await assert.rejects(submit({action:'remove',id,revision:1}),/stale/)
  const removal = await a.prepare({action:'remove',id,revision:2})
  assert.deepEqual(removal.original,updated.events[0])
  await a.commit(confirm(removal))
  await a.reconcile()
  assert.deepEqual((await a.read()).deliveries,{})
  assert.equal((await a.read()).events.length,0)
})

test('05: a second writer invalidates the preview and a double click commits once', async () => {
  const { a, open, submit } = await fixture()
  const other = await open()
  const first = confirm(await other.prepare(create))
  await submit(create)
  await assert.rejects(other.commit(first),/stale/)
  const next = await other.prepare(create)
  assert.equal(next.conflicts.length,1)
  const p = confirm(next)
  const [one,two] = await Promise.all([other.commit(p),other.commit(p)])
  assert.deepEqual(one,two)
  assert.equal((await a.read()).events.length,2)
  await assert.rejects(a.commit({...p,previewId:'different'}),/invalid/)
})

test('06: restart between commit and registration, then replay', async () => {
  const { a, open, submit } = await fixture()
  const receipt = await submit(create)
  a.close()
  const b = await open()
  assert.deepEqual(await b.receipt(receipt.operationId),receipt)
  assert.equal((await b.read()).deliveries[receipt.id].state,'pending')
  await b.reconcile()
  await b.reconcile()
  assert.deepEqual(await b.commit(confirm(receipt)),receipt)
  const state = await b.read()
  assert.equal(state.seq,1)
  assert.deepEqual(state.deliveries,{[receipt.id]:{revision:1,token:state.deliveries[receipt.id].token,state:'accepted',at:draft.start-600_000}})
})

test('07: revoke, restore and reschedule only the newest version', async () => {
  const { a, submit, advance } = await fixture()
  const old = confirm(await a.prepare(create))
  await a.permission(false)
  await assert.rejects(a.commit(old),/stale/)
  const { id } = await submit(create)
  await a.reconcile()
  assert.equal((await a.read()).deliveries[id].state,'denied')
  await a.permission(true)
  await submit({action:'edit',id,revision:1,draft:{...draft,reminder:30}})
  await a.reconcile()
  assert.deepEqual((await a.read()).deliveries,{[id]:{revision:2,token:(await a.read()).deliveries[id].token,state:'accepted',at:draft.start-1800_000}})
  advance(midnight-now)
  await a.reconcile()
  assert.equal((await a.read()).deliveries[id].state,'due')
})

test('profile switch discards in-flight work and isolates receipts', async () => {
  const {a,submit} = await fixture()
  const receipt = await submit(create)
  const pending = a.commit(confirm(await a.prepare(create)))
  a.close()
  await assert.rejects(pending,/denied/)
  const b = await connect('B','example-test',true)
  assert.equal(await b.receipt(receipt.operationId),undefined)
  assert.deepEqual((await b.read()).events,[])
  await assert.rejects(b.commit(confirm(receipt)),/stale/)
})

test('reject unknown fields, invalid times and expired previews', async () => {
  const {a,advance} = await fixture()
  await assert.rejects(a.prepare({...create,profile:'B'} as Change),/invalid/)
  await assert.rejects(a.prepare({...create,draft:{...draft,end:draft.start}}),/time/)
  const p = await a.prepare(create)
  advance(300_000)
  await assert.rejects(a.commit(confirm(p)),/stale/)
  assert.equal((await a.read()).seq,0)
})
