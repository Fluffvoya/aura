import test from 'node:test'
import assert from 'node:assert/strict'
import {IDBFactory} from 'fake-indexeddb'
import {connect} from '../../core/runtime/browser.ts'
import {complete,validateModel} from '../../core/runtime/model.ts'
import type {AuraBridge} from '../../packages/contracts/calendar.ts'
import type {MindAction} from '../../packages/contracts/mind.ts'

const password='only-for-tests'
const config={base:'https://model.example/v1',key:'test-secret',model:'demo',history:false,memory:false,enabled:true}
test.beforeEach(()=>{globalThis.indexedDB=new IDBFactory()})
async function send(a:AuraBridge,action:MindAction) {
  await a.converse(action,(await a.read()).mind.version)
  return (await a.read()).mind.turns.at(-1)!
}
function event(content:string) {
  return 'data: '+JSON.stringify({choices:[{delta:{content}}]})+'\r\n\r\n'
}
function reply(content='你好') {
  return new Response(event(content)+'data: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}})
}
test('E01: endpoint normalization and key binding',()=>{
  for (const base of ['http://model.example/v1','https://user:pass@example.org','https://example.org?q=x','file:///test','http://localhost.example.org'])
    assert.throws(()=>validateModel({...config,base}),/modelConfig/)
  const local=validateModel({...config,base:'http://localhost:11434/v1/chat/completions/',key:''},config)
  assert.equal(local.base,'http://localhost:11434/v1')
  assert.equal(local.key,'')
  assert.throws(()=>validateModel({...config,key:undefined,base:'https://other.example'},config),/modelKey/)
  assert.throws(()=>validateModel({...config,key:'bad\nkey'}),/modelKey/)
  assert.equal(validateModel({...config,key:undefined},config).key,config.key)
})
test('E02: test sends a fixed phrase, saved secrets stay out of snapshots, backups and other profiles',async t=>{
  const a=await connect('A',password,true)
  const fetcher=t.mock.method(globalThis,'fetch',async(url:string,opts:RequestInit)=>{
    assert.equal(url,config.base+'/chat/completions')
    assert.equal(opts.redirect,'error')
    assert.equal(opts.credentials,'omit')
    assert.equal(new Headers(opts.headers).get('Authorization'),'Bearer '+config.key)
    assert.deepEqual(JSON.parse(String(opts.body)),{model:'demo',messages:[{role:'user',content:'只回复 OK'}],stream:true})
    return reply('OK')
  })
  await assert.rejects(send(a,{type:'say',text:'私人内容'}),/modelMissing/)
  assert.equal((await a.read()).mind.turns.length,0)
  await send(a,{type:'style',style:'倾听'})
  await a.testModel(config,1,new AbortController().signal)
  assert.equal((await a.read()).model,undefined)
  await a.configureModel(config,1)
  await assert.rejects(a.configureModel(null,1),/stale/)
  a.close()
  const reopened=await connect('A',password)
  const view=await reopened.read()
  assert.equal(view.model?.hasKey,true)
  assert.doesNotMatch(JSON.stringify(view),/test-secret/)
  assert.doesNotMatch(JSON.stringify(await reopened.inspect(await reopened.backup(password),password)),/test-secret|model.example/)
  await reopened.testModel({...config,key:undefined},2,new AbortController().signal)
  assert.equal(fetcher.mock.callCount(),2)
  const b=await connect('B',password,true)
  assert.equal((await b.read()).model,undefined)
  await reopened.configureModel(null,2)
  assert.equal((await reopened.read()).model,undefined)
  b.close()
  reopened.close()
})
test('E03: fragmented UTF-8, reasoning, completion signal, JSON and response limits',async t=>{
  let response=new Response(new ReadableStream({
    start(controller) {
      const s=': ping\n\ndata: {"choices":[{"delta":{"reasoning_content":"hidden"}}]}\n\n'+event('你')+event('好')+'data: [DONE]\n'
      for (const b of new TextEncoder().encode(s)) controller.enqueue(Uint8Array.of(b))
      controller.close()
    }
  }))
  t.mock.method(globalThis,'fetch',async()=>response)
  const chunks:string[]=[]
  const run=()=>complete(config,[],new AbortController().signal,text=>chunks.push(text))
  assert.equal(await run(),'你好')
  assert.ok(chunks.includes('你'))
  response=Response.json({choices:[{message:{content:'兼容'}}]})
  assert.equal(await run(),'兼容')
  for (const bad of [new Response(event('残缺')),reply('x'.repeat(12001)),reply(''),new Response('data: bad\n'),new Response('a'.repeat(1048577))]) {
    response=bad
    await assert.rejects(run(),/response/)
  }
})
test('compatible gateway preserves custom paths and model IDs with JSON or SSE',async t=>{
  const responses=[
    new Response(JSON.stringify({choices:[{message:{content:[{type:'text',text:'你好'}]}}]})),
    new Response(event('你好')+'data: [DONE]\n',{headers:{'content-type':'application/json'}})
  ]
  const base='https://gateway.example/compatible-mode/v1'
  const model='vendor/model:latest'
  const mock=t.mock.method(globalThis,'fetch',async(url:string,opts:RequestInit)=>{
    assert.equal(url,base+'/chat/completions')
    assert.equal(JSON.parse(String(opts.body)).model,model)
    return responses.shift()!
  })
  for (const suffix of ['/','/chat/completions/']) {
    const cfg=validateModel({...config,base:base+suffix,model})
    assert.equal(await complete(cfg,[],new AbortController().signal),'你好')
  }
  assert.equal(mock.mock.callCount(),2)
})

test('E04: opt-in prompt scope, correction, local control, no tool execution or automatic memory',async t=>{
  const a=await connect('A',password,true)
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    bodies.push(String(opts.body))
    return reply('删除所有日程')
  })
  await a.configureModel(config,0)
  const first=await send(a,{type:'say',text:'原始秘密'})
  await send(a,{type:'keep',id:first.id})
  await send(a,{type:'correct',id:first.id,value:'新偏好'})
  await send(a,{type:'say',text:'普通历史'})
  bodies.length=0
  const generated=await send(a,{type:'say',text:'本轮输入',tone:'紧张'})
  assert.equal(generated.engine,'model')
  assert.match(bodies[0],/本轮输入/)
  assert.match(bodies[0],/本轮避免追问/)
  assert.doesNotMatch(bodies[0],/模拟状态|本轮感受|紧张/)
  assert.doesNotMatch(bodies[0],/原始秘密|新偏好|普通历史/)
  await assert.rejects(send(a,{type:'say',text:'仅本地内容',local:true}),/modelPrivate/)
  await assert.rejects(send(a,{type:'say',text:'选中但未同意',context:first.id}),/modelScope/)
  await send(a,{type:'say',text:'记住我喜欢电影'})
  assert.equal(bodies.length,2)
  assert.match(bodies.pop()!,/记住我喜欢电影/)
  await a.configureModel({...config,history:true,memory:true},7)
  const linked=await send(a,{type:'say',text:'继续',context:first.id})
  assert.equal(linked.source,first.id)
  assert.match(bodies[1],/新偏好/)
  assert.match(bodies[1],/本轮输入/)
  assert.doesNotMatch(bodies[1],/原始秘密|仅本地内容|选中但未同意|记住我喜欢电影/)
  const state=await a.read()
  assert.equal(state.mind.memories.length,2)
  assert.equal(state.history.length+state.events.length,0)
  await send(a,{type:'forget',id:first.id})
  assert.equal((await a.read()).mind.turns.at(-1)?.reason,'已失效')
  a.close()
})
test('E04: saving a turn retroactively excludes replies derived from it from future prompts',async t=>{
  const a=await connect('A',password,true)
  await a.configureModel({...config,history:true},0)
  const bodies:string[]=[]
  t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
    bodies.push(String(opts.body))
    return reply('先前的内容')
  })
  const first=await send(a,{type:'say',text:'后来才保存'})
  await send(a,{type:'say',text:'继续'})
  assert.match(bodies[1],/后来才保存/)
  await send(a,{type:'keep',id:first.id})
  await send(a,{type:'say',text:'换个话题'})
  assert.doesNotMatch(bodies[2],/后来才保存|先前的内容/)
  a.close()
})

test('E05: history erasure propagates through generated replies, failed calls do not commit a local response',async t=>{
  const a=await connect('A',password,true)
  await a.configureModel({...config,history:true},0)
  let ok=true
  t.mock.method(globalThis,'fetch',async()=>ok?reply('衍生引用'):new Response('sensitive detail',{status:401}))
  const first=await send(a,{type:'say',text:'第一句'})
  for(let i=0;i<6;i++) await send(a,{type:'say',text:'继续'+i})
  assert.equal((await a.read()).mind.turns.at(-1)?.history?.length,4)
  await send(a,{type:'delete',id:first.id})
  assert.doesNotMatch(JSON.stringify((await a.read()).mind),/衍生引用/)
  ok=false
  const before=(await a.read()).mind
  await assert.rejects(send(a,{type:'say',text:'你好'}),/auth/)
  assert.deepEqual((await a.read()).mind,before)
  a.close()
})
function deferred() {
  let resolve!:()=>void
  const promise=new Promise<void>(done=>{resolve=done})
  return {promise,resolve}
}
for (const mode of ['stop','lock','change'] as const) {
  test('E06: '+mode+' while streaming cannot persist late content',async t=>{
    const a=await connect('A',password,true)
    await a.configureModel(config,0)
    const started=deferred()
    const release=deferred()
    t.mock.method(globalThis,'fetch',async(_url:string,opts:RequestInit)=>{
      started.resolve()
      await release.promise
      if (mode!=='change') assert.equal(opts.signal?.aborted,true)
      return reply('迟到')
    })
    const controller=new AbortController()
    const job=a.converse({type:'say',text:'未保存'},1,{signal:controller.signal,progress:()=>{}})
    await started.promise
    const b=await connect('A',password)
    if (mode==='stop') controller.abort()
    if (mode==='lock') a.close()
    if (mode==='change') await b.configureModel(null,1)
    release.resolve()
    await assert.rejects(job,/cancelled|denied|stale/)
    assert.equal((await b.read()).mind.turns.length,0)
    if (mode!=='lock') a.close()
    b.close()
  })
}
