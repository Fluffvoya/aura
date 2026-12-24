import test from 'node:test'
import assert from 'node:assert/strict'
import {preview} from 'vite'
import {chromium} from 'playwright-core'

// Serve the production build on an isolated origin, with no external model.
async function openChat(t) {
  const calls=[]
  const server=await preview({
    root:'packages/web',logLevel:'error',preview:{host:'127.0.0.1',port:0},
    plugins:[{name:'mock-model',configurePreviewServer(server) {
      server.middlewares.use('/v1/chat/completions',async(req,res)=>{
        let body=''
        for await (const part of req) body+=part
        calls.push(JSON.parse(body))
        res.setHeader('Content-Type','application/json')
        res.end(JSON.stringify({choices:[{message:{content:'收到 '+calls.length}}]}))
      })
    }}]
  })
  const browser=await chromium.launch({channel:process.env.AURA_BROWSER || 'chrome'}).catch(async error=>{
    await server.close()
    throw error
  })
  t.after(async()=>{await browser.close();await server.close()})
  const page=await browser.newPage({viewport:{width:360,height:740},isMobile:true,hasTouch:true})
  page.setDefaultTimeout(5000)
  const url='http://127.0.0.1:'+server.httpServer.address().port
  const input=page.getByLabel('和 Aura 说话')
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  const send=async text=>{
    await input.fill(text)
    await click('发送')
  }
  await page.goto(url)
  await input.waitFor()
  await page.evaluate(()=>navigator.serviceWorker.ready.then(()=>true))
  const configure=async()=>{
    await click('导航与档案设置')
    await page.getByLabel('URL').fill(url+'/v1')
    await page.getByLabel('模型名称').fill('test')
    await click('保存')
    await page.getByText('已保存并启用。',{exact:true}).waitFor({state:'attached'})
    await click('关闭设置')
  }
  return {page,input,send,configure,calls}
}

test('offline recap stays in the scrollable conversation and clears when composing',async t=>{
  const {page,input,send,configure,calls}=await openChat(t)
  await configure()
  for (const [i,text] of ['最近在找工作','今天投了五家公司','终于收到面试通知了'].entries()) {
    await send(text)
    await page.getByText('收到 '+(i+1),{exact:true}).waitFor()
  }
  await page.context().setOffline(true)
  await page.reload()
  await send('本地回顾找工作')
  const recap=page.getByRole('status').filter({hasText:'投了五家公司'})
  await recap.waitFor()
  assert.equal(await page.getByRole('log').getByRole('status').count(),1)
  assert.equal(await page.locator('form article').count(),0)
  assert.ok((await input.boundingBox()).width>180)
  assert.equal(calls.length,3)
  await input.fill('继续')
  await recap.waitFor({state:'detached'})
  await page.reload()
  await input.waitFor()
  assert.equal(await page.getByRole('log').locator('article').count(),3)
})
