import test from 'node:test'
import assert from 'node:assert/strict'
import { IDBFactory } from 'fake-indexeddb'
import { connect } from '../../core/runtime/browser.ts'
import { initialized, legacyProfiles } from '../../core/runtime/vault.ts'
import { capacities, reconcileNotifications } from '../../core/runtime/notifications.ts'
import type { Delivery, Editor, Platform } from '../../packages/contracts/calendar.ts'

const password = 'test-only-password'
const now = Date.parse('2026-05-04T08:00:00+08:00')
const change: Editor = { action: 'create', draft: {
  title: '私密计划', start: now+3600_000, end: now+7200_000, zone: 'Asia/Shanghai', reminder: 0
} }
const start = (setup = false) => connect('A', password, setup, () => now)

function raw(write?: unknown) {
  return new Promise<any>((resolve,reject) => {
    const request = indexedDB.open('aura-simulation-A')
    request.onupgradeneeded = () => request.result.createObjectStore('calendar')
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('calendar', 'readwrite')
      const store = tx.objectStore('calendar')
      if (write) store.put(write, 'state')
      const value = store.get('state')
      tx.oncomplete = () => { db.close(); resolve(value.result) }
      tx.onabort = () => reject(tx.error)
    }
    request.onerror = () => reject(request.error)
  })
}

test.beforeEach(() => { globalThis.indexedDB = new IDBFactory() })

test('single local session opens without secrets and leaves locked legacy records separate',async t=>{
  t.mock.method(globalThis,'fetch',async()=>Response.json({choices:[{message:{content:'模型回复'}}]}))
  const [a,b]=await Promise.all([connect('local',undefined),connect('local',undefined)])
  assert.deepEqual(await legacyProfiles(),[])
  await a.configureModel({base:'http://localhost/v1',model:'test',history:false,memory:false,enabled:true},0)
  await a.converse({type:'say',text:'我喜欢散步'},1)
  assert.equal((await b.read()).mind.memories[0].value,'我喜欢散步')
  a.close()
  b.close()
  const old=await connect('B',password,true)
  assert.equal((await old.read()).mind.turns.length,0)
  old.close()
  assert.deepEqual(await legacyProfiles(),['B'])
  await assert.rejects(connect('B',undefined),/password/)
  const again=await connect('local',undefined)
  assert.equal((await again.read()).mind.turns.length,1)
  again.close()
})

test('migrate v1 in place, reject wrong passwords and corrupted records without resetting', async () => {
  await raw({ seq: 1, events: [{ ...change.draft, id: 'old', revision: 1 }], receipts: {},
    policy: 0, registrations: {}, allowed: true, deliveries: {} })
  assert.equal(await initialized('A'), false)
  const a = await start(true)
  assert.equal((await a.read()).events[0].title, change.draft.title)
  a.close()
  const stored = await raw()
  assert.deepEqual(Object.keys(stored).sort(), ['ciphertext','format','iv','salt','version'])
  assert.ok(stored.ciphertext instanceof ArrayBuffer)
  assert.equal(await initialized('A'), true)
  await assert.rejects(connect('A','different-password'), /password/)
  await assert.rejects(start(true), /changed/)
  new Uint8Array(stored.ciphertext)[0] ^= 1
  await raw(stored)
  await assert.rejects(start(), /password/)
  assert.deepEqual(await raw(),stored)
})

test('restore only the unlocked draft and clear it atomically with its receipt', async () => {
  const a = await start(true)
  const recovery = { change, key:'one' }
  await a.saveDraft(recovery)
  const old = await a.prepare(change)
  a.close()
  await assert.rejects(a.read(),/denied/)
  const other = await connect('B',password,true)
  assert.equal((await other.read()).recovery, undefined)
  other.close()
  const b = await start()
  assert.deepEqual((await b.read()).recovery,recovery)
  await assert.rejects(b.commit({operationId:old.operationId,previewId:old.previewId}),/stale/)
  const { operationId,previewId } = await b.prepare(change)
  const receipt = await b.commit({operationId,previewId},recovery.key)
  b.close()
  const c = await start()
  const snapshot = await c.read()
  assert.deepEqual(snapshot.history,[receipt])
  assert.equal(snapshot.recovery,undefined)
  c.close()
})

test('simultaneous writers cannot lose a commit', async () => {
  const a = await start(true)
  const b = await start()
  const pa = await a.prepare(change)
  const pb = await b.prepare(change)
  const attempts = await Promise.allSettled([a.commit({operationId:pa.operationId,previewId:pa.previewId}),
    b.commit({operationId:pb.operationId,previewId:pb.previewId})])
  assert.equal(attempts.filter(t => t.status === 'fulfilled').length,1)
  assert.equal((await b.read()).events.length,1)
  assert.equal((await a.read()).history.length,1)
  a.close()
  b.close()
})

for (const platform of ['Android','iOS'] as const) {
  test(platform + ': prioritize nearest deadlines and refill after a clock jump', () => {
    const deliveries: Record<string, Delivery> = {}
    const queue = { platform: platform as Platform, deliveries, registrations: {}, allowed: true }
    for (let i=capacities[platform]+1; i>0; i--) {
      deliveries['id'+i] = { revision:1, at: now+i*1000, state:'pending' }
    }
    reconcileNotifications(queue,now)
    const last = deliveries['id'+(capacities[platform]+1)]
    assert.equal(last.state,'deferred')
    assert.equal(Object.keys(queue.registrations).length,capacities[platform])
    reconcileNotifications(queue,now+1000)
    assert.equal(deliveries.id1.state,'due')
    assert.equal(last.state,'accepted')
  })

  test(platform + ': cold notification click validates profile and permission generation', async () => {
    const a = await start(true)
    await a.platform(platform)
    const {operationId,previewId} = await a.prepare(change)
    const {id} = await a.commit({operationId,previewId})
    await a.reconcile()
    const token = (await a.read()).deliveries[id].token!
    a.close()
    const other = await connect('B',password,true)
    assert.equal(await other.resolveNotification(token),undefined)
    other.close()
    const unlocked = await start()
    assert.equal((await unlocked.resolveNotification(token))?.id,id)
    await unlocked.permission(false)
    await unlocked.permission(true)
    await unlocked.reconcile()
    assert.equal(await unlocked.resolveNotification(token),undefined)
    const current = (await unlocked.read()).deliveries[id].token!
    const remove = await unlocked.prepare({action:'remove',id,revision:1})
    await unlocked.commit({operationId:remove.operationId,previewId:remove.previewId})
    assert.equal(await unlocked.resolveNotification(current),undefined)
    unlocked.close()
  })
}

test('closing immediately drains draft writes but invalidates queued commits', async () => {
  const a = await start(true)
  const { operationId,previewId } = await a.prepare(change)
  const draft = { key:'locked', change }
  const saving = a.saveDraft(draft)
  const commit = a.commit({operationId,previewId},draft.key)
  a.close()
  await Promise.all([saving, assert.rejects(commit,/denied/), assert.rejects(a.saveDraft(draft),/denied/)])
  const b = await start()
  const state = await b.read()
  assert.deepEqual(state.recovery,draft)
  assert.equal(state.seq,0)
  b.close()
})
