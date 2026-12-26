import test from 'node:test'
import assert from 'node:assert/strict'

test('Android retries failed schedules on refresh and replays the latest state on reconnect', async t => {
  const host = new EventTarget()
  Object.assign(globalThis, {window:host, location:{origin:'https://appassets.androidplatform.net'}})
  t.after(() => {
    Reflect.deleteProperty(globalThis,'window')
    Reflect.deleteProperty(globalThis,'location')
  })
  const {sendReminderRequest,acceptedReminder,haptic} = await import('../../packages/web/util.ts')
  assert.equal(acceptedReminder,'应用内提醒已登记')
  const messages:string[] = []
  function connect() {
    const port = {
      postMessage:(message:string)=>messages.push(message),
      onmessage:(_event:{data:string})=>{},
      close:()=>{}
    }
    host.dispatchEvent(Object.assign(new Event('message'),{data:'aura-export',ports:[port]}))
    return port
  }
  const sync = {action:'sync' as const,pending:{one:123},due:{}}
  haptic('select')
  sendReminderRequest(sync)
  const port = connect()
  sendReminderRequest(sync)
  assert.deepEqual(messages,[JSON.stringify(sync)])
  port.onmessage({data:'sync-failed'})
  assert.equal(messages.length,1)
  sendReminderRequest(sync)
  sendReminderRequest(sync)
  assert.equal(messages.length,2)
  const clear = {...sync,pending:{}}
  sendReminderRequest(clear)
  port.onmessage({data:'sync-failed'})
  connect()
  sendReminderRequest(clear)
  assert.deepEqual(messages.slice(2),[JSON.stringify(clear),JSON.stringify(clear)])
  haptic('select')
  haptic('confirm')
  connect()
  assert.deepEqual(messages.slice(4).map(m=>JSON.parse(m)),[
    {action:'haptic',kind:'select'},{action:'haptic',kind:'confirm'},clear
  ])
})
