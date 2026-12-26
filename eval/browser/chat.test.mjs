import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {preview} from 'vite'
import {chromium} from 'playwright-core'

// Serve the production build on an isolated origin, with no external model.
async function openChat(t,respond) {
  const calls=[]
  const server=await preview({
    root:'packages/web',logLevel:'error',preview:{host:'127.0.0.1',port:0},
    plugins:[{name:'mock-model',configurePreviewServer(server) {
      server.middlewares.use('/v1/chat/completions',async(req,res)=>{
        let body=''
        for await (const part of req) body+=part
        calls.push(JSON.parse(body))
        if (respond) return respond(res,calls.length)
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
    await page.getByText('已保存并启用。',{exact:true}).waitFor()
    await click('关闭设置')
  }
  return {page,input,send,configure,calls}
}

test('horizontal menu swipes follow the finger, navigate one level and preserve the draft',async t=>{
  const {page,input}=await openChat(t)
  await input.fill('留在对话里')
  const session=await page.context().newCDPSession(page)
  const touch=(type,x,y=153)=>session.send('Input.dispatchTouchEvent',{
    type,touchPoints:type==='touchEnd'?[]:[{x,y}]
  })
  const layer=page.locator('.menu-layer')
  const swipe=async (x,end,y=153)=>{
    await touch('touchStart',x,y)
    await touch('touchMove',end,y)
    await touch('touchEnd')
    await page.waitForFunction(()=>!document.querySelector('[data-swiping]'))
  }
  await touch('touchStart',180,150)
  await touch('touchMove',180,410)
  await touch('touchEnd')
  assert.equal(await layer.count(),0)
  await swipe(270,240)
  await layer.waitFor({state:'detached'})
  await touch('touchStart',290)
  await touch('touchMove',110)
  await layer.waitFor({state:'attached'})
  const position=await layer.boundingBox()
  assert.ok(position.x>100 && position.x<250)
  await touch('touchEnd')
  await page.waitForFunction(()=>document.querySelector('.menu-layer')?.getBoundingClientRect().left===0)
  const nav=page.locator('header nav')
  await touch('touchStart',290)
  await touch('touchMove',110)
  const offset=await nav.evaluate(el=>new DOMMatrix(getComputedStyle(el,'::before').transform).m41)
  assert.ok(offset>60 && offset<100,'indicator should be halfway across')
  await touch('touchEnd')
  await page.waitForFunction(()=>!document.querySelector('[data-swiping]'))
  assert.equal(await nav.locator('[aria-current]').textContent(),'工具')
  await page.getByRole('button',{name:/项目与资料/}).tap()
  await page.getByRole('navigation',{name:'助理视图'}).waitFor()
  await swipe(70,280)
  await page.locator('.shelf').waitFor()
  await touch('touchStart',70)
  await touch('touchMove',250)
  await page.locator('.peek').waitFor({state:'attached'})
  const reverseOffset=await nav.evaluate(el=>new DOMMatrix(getComputedStyle(el,'::before').transform).m41)
  assert.ok(Math.abs(reverseOffset-offset)<2,JSON.stringify({offset,reverseOffset}))
  const incoming=await page.locator('.peek').boundingBox()
  assert.ok(incoming.x<0 && incoming.x+incoming.width>100)
  await touch('touchEnd')
  await page.waitForFunction(()=>!document.querySelector('[data-swiping]'))
  assert.equal(await nav.locator('[aria-current]').textContent(),'对话')
  const arrivals=await page.locator('.settings-page>.space>details:first-child, .settings-page>section')
    .evaluateAll(els=>els.map(el=>getComputedStyle(el).animationName))
  assert.deepEqual(arrivals,['menu-arrive','menu-arrive'])
  await swipe(70,280)
  await layer.waitFor({state:'detached'})
  assert.equal(await input.inputValue(),'留在对话里')
})

test('both touch navigation buttons stay transparent as the indicator slides',async t=>{
  const {page}=await openChat(t)
  await page.getByRole('button',{name:'导航与档案设置'}).click()
  const nav=page.locator('header nav')
  for (const name of ['工具','对话']) {
    await nav.getByRole('button',{name,exact:true}).tap()
    await nav.locator('[aria-current]').filter({hasText:name}).waitFor()
    const colors=await nav.locator('button').evaluateAll(buttons=>buttons.map(b=>getComputedStyle(b).backgroundColor))
    assert.deepEqual(colors,['rgba(0, 0, 0, 0)','rgba(0, 0, 0, 0)'])
  }
})

test('styled calendar controls commit values and Android back only dismisses the sheet',async t=>{
  const {page}=await openChat(t)
  const tap=async name=>page.getByRole('button',{name,exact:true}).tap()
  await tap('导航与档案设置')
  await tap('工具')
  await page.locator('.shelf button').filter({hasText:'查找空闲时间'}).tap()
  const sheet=page.getByRole('dialog')
  const jump=page.getByLabel('跳转日期')
  await jump.tap()
  await sheet.waitFor()
  await page.evaluate(()=>window.dispatchEvent(new Event('aura-back',{cancelable:true})))
  await sheet.waitFor({state:'detached'})
  assert.match(page.url(),/#calendar$/)
  await jump.tap()
  await sheet.getByRole('button',{name:'12',exact:true}).tap()
  await tap('确定')
  assert.match(await jump.inputValue(),/-12$/)
  await tap('空闲')
  const length=page.getByLabel('时长')
  await length.tap()
  await sheet.getByText('45 分钟',{exact:true}).tap()
  assert.equal(await length.inputValue(),'45')
  const start=page.locator('input[type=time]').first()
  await start.tap()
  await sheet.getByLabel('小时').fill('08')
  await sheet.getByLabel('分钟').fill('17')
  await tap('确定')
  assert.equal(await start.inputValue(),'08:17')
})

test('dragging the sheet handle cancels edits without changing the calendar',async t=>{
  const {page}=await openChat(t)
  const tap=name=>page.getByRole('button',{name,exact:true}).tap()
  await tap('导航与档案设置')
  await tap('工具')
  await page.locator('.shelf button').filter({hasText:'查找空闲时间'}).tap()
  const jump=page.getByLabel('跳转日期')
  const original=await jump.inputValue()
  await jump.tap()
  const sheet=page.locator('dialog[open]')
  await sheet.getByRole('button',{name:original.endsWith('-12')?'13':'12',exact:true}).tap()
  const session=await page.context().newCDPSession(page)
  async function pull(distance,release='touchEnd') {
    await sheet.evaluate(el=>Promise.all(el.getAnimations().map(a=>a.finished)))
    const {y}=await sheet.locator('.sheet-title').boundingBox()
    const touch=(type,dy)=>session.send('Input.dispatchTouchEvent',{
      type,touchPoints:dy===undefined?[]:[{x:160,y:y+14+dy}]
    })
    await touch('touchStart',0)
    await touch('touchMove',distance)
    await page.waitForFunction(d=>Math.abs(parseFloat(document.querySelector('.sheet').style.getPropertyValue('--pull'))-d)<1,distance)
    await touch(release)
  }
  await pull(24)
  await page.waitForFunction(()=>!document.querySelector('.sheet').style.getPropertyValue('--pull'))
  await pull(152,'touchCancel')
  await page.waitForFunction(()=>!document.querySelector('.sheet').style.getPropertyValue('--pull'))
  await pull(152)
  await sheet.waitFor({state:'detached'})
  assert.equal(await jump.inputValue(),original)
  assert.match(page.url(),/#calendar$/)
  await page.emulateMedia({reducedMotion:'reduce'})
  await jump.tap()
  await pull(152)
  await sheet.waitFor({state:'detached'})
  assert.equal(await jump.inputValue(),original)
})

test('weekly report keeps all four assistant tabs accessible',async t=>{
  const {page}=await openChat(t)
  await page.getByRole('button',{name:'导航与档案设置'}).tap()
  await page.getByRole('button',{name:'工具',exact:true}).tap()
  await page.getByRole('button',{name:/项目与资料/}).tap()
  const nav=page.getByRole('navigation',{name:'助理视图'})
  await nav.getByText('周报').tap()
  await page.getByRole('heading',{name:'本周简报'}).waitFor()
  assert.deepEqual(await nav.getByRole('button').allTextContents(),['收件箱','项目与任务','追踪','周报'])
  assert.equal(await nav.locator('[aria-current]').textContent(),'周报')
  await nav.getByText('追踪').tap()
  await nav.locator('[aria-current]').filter({hasText:'追踪'}).waitFor()
})

test('Android back preserves the composer and respects reduced motion',async t=>{
  const {page,input}=await openChat(t)
  await page.emulateMedia({reducedMotion:'reduce'})
  await input.fill('未发送')
  await page.getByRole('button',{name:'导航与档案设置'}).click()
  await page.getByRole('button',{name:'工具',exact:true}).click()
  await page.locator('.shelf').waitFor()
  assert.equal(await page.evaluate(()=>document.getAnimations().length),0)
  assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('aura-back',{cancelable:true}))),false)
  await input.waitFor()
  assert.equal(await input.inputValue(),'未发送')
})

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

test('a short phone viewport keeps the input and send target on screen',async t=>{
  const {page,input,send}=await openChat(t)
  const check=async (width,height)=>{
    await page.setViewportSize({width,height})
    await input.focus()
    await input.fill('临时草稿\n'.repeat(10))
    await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
    const button=await page.getByRole('button',{name:'发送'}).boundingBox()
    const field=await input.boundingBox()
    assert.ok(button.height>=48 && button.width>=48)
    assert.ok(button.y>=0 && button.y+button.height<=height,JSON.stringify({width,height,button}))
    assert.ok(field.y>=0 && field.y+field.height<=height)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width)
    assert.equal(await page.evaluate(()=>document.documentElement.scrollHeight),height)
  }
  await check(320,320)
  await check(740,300)
  await send('今天别打扰我')
  await page.getByText(/暂停主动问候至当地时间/).waitFor()
  await check(360,340)
  await check(740,300)
  await check(390,844)
  // Simulate a keyboard shrinking only visualViewport, as on mobile
  // browsers that leave the layout viewport unchanged.
  await page.evaluate(()=>{
    Object.defineProperty(visualViewport,'height',{configurable:true,value:310})
    visualViewport.dispatchEvent(new Event('resize'))
  })
  const visible=await page.getByRole('button',{name:'发送'}).boundingBox()
  assert.ok(visible.y+visible.height<=310)
  await page.evaluate(()=>{
    delete visualViewport.height
    visualViewport.dispatchEvent(new Event('resize'))
  })
  assert.ok((await input.boundingBox()).y>500)
})

test('scrolling up pauses live following until the reader returns to the latest reply',async t=>{
  let response
  function chunk(content) {
    response.write('data: '+JSON.stringify({choices:[{delta:{content}}]})+'\n\n')
  }
  const {page,configure,send}=await openChat(t,res=>{
    response=res
    res.setHeader('Content-Type','text/event-stream')
    chunk('第一段\n'.repeat(60))
  })
  await configure()
  const log=page.getByRole('log')
  await send('讲一个长故事')
  await log.getByText(/第一段/).waitFor()
  const position=()=>log.evaluate(el=>el.scrollTop)
  await page.waitForFunction(()=>{
    const el=document.querySelector('[role=log]')
    return el.scrollTop>0 && el.scrollHeight-el.clientHeight-el.scrollTop<3
  })
  await log.evaluate(el=>{el.scrollTop=100})
  const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))))
  await settle()
  chunk('第二段\n'.repeat(40))
  await log.getByText(/第二段/).waitFor()
  await settle()
  assert.equal(await position(),100)
  response.end('data: [DONE]\n\n')
  await page.getByRole('button',{name:'发送'}).waitFor()
  await settle()
  assert.equal(await position(),100)
  const jump=page.getByRole('button',{name:'回到最新消息'})
  await jump.tap()
  await jump.waitFor({state:'detached'})
  await settle()
  await page.setViewportSize({width:360,height:410})
  await settle()
  assert.ok(await log.evaluate(el=>el.scrollHeight-el.scrollTop-el.clientHeight<3))
})

test('loading earlier turns keeps the first visible message in place',async t=>{
  const {page,send}=await openChat(t)
  const log=page.getByRole('log')
  for (let i=0;i<21;i++) {
    await send(i===1?'只在上午主动打招呼':'只在晚上主动打招呼')
    await page.waitForFunction(n=>document.querySelectorAll('[role=log] article').length===n,Math.min(20,i+1))
  }
  const earlier=log.getByRole('button',{name:'显示更早的对话'})
  await earlier.waitFor()
  await log.evaluate(el=>{el.scrollTop=0})
  const first=log.getByText('只在上午主动打招呼',{exact:true})
  const before=(await first.boundingBox()).y
  await earlier.click()
  await earlier.waitFor({state:'detached'})
  assert.ok(Math.abs((await first.boundingBox()).y-before)<2)
  assert.equal(await log.locator('article').count(),21)
})

test('identical event introductions can be reviewed and removed individually offline',async t=>{
  const {page,input,configure,send,calls}=await openChat(t)
  await configure()
  const messages=['最近在找工作','今天投了五家公司','找到工作了','最近在找工作','今天投了三家公司']
  for (const [i,text] of messages.entries()) {
    await send(text)
    await page.getByText('收到 '+(i+1),{exact:true}).waitFor()
  }
  await page.context().setOffline(true)
  await page.reload()
  await send('本地回顾最早一次找工作')
  const summary=page.getByRole('log').getByRole('status')
  await summary.waitFor()
  assert.match(await summary.innerText(),/五家公司/)
  assert.doesNotMatch(await summary.innerText(),/三家公司/)
  await send('忘掉第一次求职')
  const confirmation=page.getByRole('dialog')
  const message=await confirmation.innerText()
  await confirmation.getByRole('button',{name:'确认',exact:true}).click()
  assert.match(message,/提到的“最近在找工作”.*2 条关联进展/)
  await page.getByText(/已从本机删除/).waitFor()
  await page.reload()
  await input.waitFor()
  await send('本地回顾找工作')
  await summary.waitFor()
  assert.match(await summary.innerText(),/三家公司/)
  assert.doesNotMatch(await page.getByRole('log').innerText(),/五家公司/)
  assert.equal(calls.length,messages.length)
})

test('topic opt-out and opt-in work without a model or network',async t=>{
  const {page,input,send,calls}=await openChat(t)
  await page.context().setOffline(true)
  await send('以后别主动聊摄影了')
  await page.getByText(/以后不会主动聊这个话题/).waitFor()
  await page.reload()
  await input.waitFor()
  await send('以后可以主动聊拍照了')
  await page.getByText(/已解除这条话题限制/).waitFor()
  assert.equal(await page.getByRole('log').locator('article').count(),2)
  assert.equal(calls.length,0)
})

async function visibility(page,hidden) {
  await page.evaluate(hidden=>{
    if (hidden) Object.defineProperty(document,'hidden',{configurable:true,value:true})
    else delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  },hidden)
}

test('backgrounding during streaming cancels the reply and preserves the unsent text',async t=>{
  let pending
  const {page,configure,input,send,calls}=await openChat(t,(res,index)=>{
    if (index>1) {
      res.setHeader('Content-Type','application/json')
      res.end(JSON.stringify({choices:[{message:{content:'重试成功'}}]}))
      return
    }
    pending=res
    res.setHeader('Content-Type','text/event-stream')
    res.write('data: '+JSON.stringify({choices:[{delta:{content:'尚未完成'}}]})+'\n\n')
  })
  await configure()
  await send('最近在找工作')
  await page.getByText('尚未完成',{exact:true}).waitFor()
  await visibility(page,true)
  pending.end('data: [DONE]\n\n')
  await visibility(page,false)
  await page.getByRole('button',{name:'发送'}).waitFor()
  assert.equal(await input.inputValue(),'最近在找工作')
  assert.equal(await page.getByRole('log').count(),0)
  await page.getByRole('button',{name:'发送'}).click()
  await page.getByText('重试成功',{exact:true}).waitFor()
  assert.equal(calls.length,2)
  assert.doesNotMatch(JSON.stringify(calls[1]),/尚未完成|相关记忆/)
  await page.reload()
  await input.waitFor()
  assert.equal(await page.getByRole('log').locator('article').count(),1)
  assert.doesNotMatch(await page.getByRole('log').innerText(),/尚未完成/)
})

test('backgrounding a connection test discards the result without enabling the draft',{timeout:15000},async t=>{
  let ready
  const pending=new Promise(resolve=>{ready=resolve})
  const {page,calls}=await openChat(t,res=>ready(res))
  await page.getByRole('button',{name:'导航与档案设置'}).click()
  await page.getByLabel('URL').fill(new URL('/v1',page.url()).href)
  await page.getByLabel('模型名称').fill('draft')
  await page.getByRole('button',{name:'测试连接'}).click()
  const result=await pending
  await visibility(page,true)
  result.end(JSON.stringify({choices:[{message:{content:'OK'}}]}))
  await visibility(page,false)
  await page.getByText('已取消连接测试，未保存配置。').waitFor()
  assert.deepEqual(calls[0].messages,[{role:'user',content:'只回复 OK'}])
  await page.reload()
  await page.getByText(/请在右上角.*连接模型/).waitFor()
  assert.equal(calls.length,1)
})

test('cross-origin model setup keeps receipts visible and removes saved configuration',async t=>{
  const {page,input,send}=await openChat(t)
  const origin=new URL(page.url()).origin
  const requests=[]
  const service=createServer(async (req,res)=>{
    res.setHeader('Access-Control-Allow-Origin',origin)
    res.setHeader('Access-Control-Allow-Headers','content-type, authorization')
    res.setHeader('Access-Control-Allow-Methods','POST')
    if (req.method==='OPTIONS') {
      res.writeHead(204).end()
      return
    }
    let body=''
    for await (const part of req) body+=part
    requests.push({url:req.url,headers:req.headers,body:JSON.parse(body)})
    res.setHeader('Content-Type','application/json')
    if (requests.length===2) res.writeHead(401).end('private server detail')
    else res.end(JSON.stringify({choices:[{message:{content:'OK'}}]}))
  })
  await new Promise(resolve=>service.listen(0,'127.0.0.1',resolve))
  t.after(()=>service.close())
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('导航与档案设置')
  const url=page.getByLabel('URL')
  const model=page.getByLabel('模型名称')
  const secret=page.getByLabel('API Key')
  await url.fill('http://127.0.0.1:'+service.address().port+'/custom/v1')
  await model.fill('local-test')
  await secret.fill('mock-token')
  await click('测试连接')
  await page.getByText(/连接成功。测试未更改/).waitFor()
  assert.equal(requests[0].url,'/custom/v1/chat/completions')
  assert.equal(requests[0].headers.origin,origin)
  assert.equal(requests[0].headers.authorization,'Bearer mock-token')
  assert.deepEqual(requests[0].body.messages,[{role:'user',content:'只回复 OK'}])
  await click('保存')
  await page.getByText('已保存并启用。').waitFor()
  assert.equal(await secret.inputValue(),'')
  await click('关闭设置')
  await send('保留草稿')
  await page.getByText(/鉴权失败/).waitFor()
  assert.equal(await input.inputValue(),'保留草稿')
  assert.doesNotMatch(await page.locator('body').innerText(),/private server detail|mock-token/)
  assert.equal(requests[1].headers.authorization,'Bearer mock-token')
  await click('导航与档案设置')
  await page.getByText('模型服务',{exact:true}).click()
  await url.fill('')
  await model.fill('')
  await click('保存')
  await page.getByRole('dialog').getByRole('button',{name:'确认',exact:true}).click()
  await page.getByText('已移除模型配置。').waitFor()
  await page.reload()
  await page.getByText(/请在右上角.*连接模型/).waitFor()
  assert.equal(requests.length,2)
})

test('leaving settings releases an unsaved model key',async t=>{
  const {page}=await openChat(t)
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('导航与档案设置')
  const secret=page.getByLabel('API Key')
  await secret.fill('draft-only')
  await click('工具')
  await secret.waitFor({state:'detached'})
  await click('对话')
  await secret.waitFor()
  assert.equal(await secret.inputValue(),'')
})

test('time away from chat cannot spend the single upcoming-event check-in',async t=>{
  const {page,configure,send,calls}=await openChat(t)
  const at=day=>new Date(2026,4,day,10)
  await page.clock.setFixedTime(at(4))
  await page.reload()
  await configure()
  await send('明天有面试')
  await page.getByText('收到 1',{exact:true}).waitFor()
  const click=name=>page.getByRole('button',{name,exact:true}).click()
  await click('导航与档案设置')
  await click('工具')
  await page.clock.setFixedTime(at(5))
  await page.reload()
  await page.getByRole('checkbox',{name:/工具自动运行/}).waitFor()
  assert.equal(calls.length,1)
  await page.clock.setFixedTime(at(6))
  await click('关闭设置')
  await page.getByText('收到 2',{exact:true}).waitFor()
  assert.match(JSON.stringify(calls[1]),/明天有面试/)
  assert.match(calls[1].messages[0].content,/原定日期已过/)
  const draft=page.getByLabel('和 Aura 说话')
  await draft.fill('我想先说另一件事')
  await click('暂停问候 24 小时')
  await page.getByText(/主动问候已暂停 24 小时/).waitFor()
  assert.equal(await draft.inputValue(),'我想先说另一件事')
  await page.reload()
  await page.getByText('收到 1',{exact:true}).waitFor()
  assert.equal(await page.getByText('收到 2',{exact:true}).count(),0)
  assert.equal(calls.length,2)
})

test('older WebViews grow multiline drafts and shrink the composer again',async t=>{
  const {page,input}=await openChat(t)
  await page.addInitScript(()=>{
    const supports=CSS.supports.bind(CSS)
    CSS.supports=(...args)=>args[0]==='field-sizing'?false:supports(...args)
  })
  await page.reload()
  await input.waitFor()
  await page.addStyleTag({content:'.composer textarea {field-sizing:fixed}'})
  const height=()=>input.evaluate(el=>el.clientHeight)
  const one=await height()
  await input.fill('第一行\n第二行\n第三行')
  assert.ok(await height()>=one*2.8)
  await page.setViewportSize({width:360,height:320})
  await page.waitForFunction(()=>document.querySelector('.composer textarea').clientHeight<60)
  const button=await page.getByRole('button',{name:'发送'}).boundingBox()
  assert.ok(button.y+button.height<=320)
  await page.setViewportSize({width:360,height:740})
  await input.fill('')
  assert.equal(await height(),one)
})

test('predictive back previews the parent, cancels cleanly and leaves draft navigation to Back',async t=>{
  const {page,input}=await openChat(t)
  const tap=name=>page.getByRole('button',{name,exact:true}).tap()
  const layer=page.locator('.menu-layer')
  const settled=()=>page.waitForFunction(()=>document.querySelector('.menu-layer')?.getBoundingClientRect().left===0)
  const progress=(progress,edge='left')=>page.evaluate(detail=>{
    window.dispatchEvent(new CustomEvent('aura-back-progress',{detail}))
  },{progress,edge})
  const cancel=()=>page.evaluate(()=>window.dispatchEvent(new Event('aura-back-cancel')))
  const commit=async()=>assert.equal(await page.evaluate(()=>window.dispatchEvent(new Event('aura-back',{cancelable:true}))),false)
  await input.fill('手势不能清空输入')
  await tap('导航与档案设置')
  await settled()
  await progress(.5)
  assert.ok((await layer.boundingBox()).x>70)
  await cancel()
  await settled()
  await tap('工具')
  await page.locator('.shelf button').filter({hasText:'查找空闲时间'}).tap()
  const add=page.getByRole('button',{name:'＋ 新建日程',exact:true})
  await add.waitFor()
  for (const edge of ['left','right']) {
    await progress(.8,edge)
    const neighbor=page.locator('.peek')
    await neighbor.waitFor({state:'attached'})
    const box=await neighbor.boundingBox()
    assert.ok(edge==='left'?box.x<0 && box.x+box.width>30:box.x>0 && box.x<330)
    assert.equal(await neighbor.evaluate(el=>el.inert),true)
    await cancel()
    await neighbor.waitFor({state:'detached'})
    assert.match(page.url(),/#calendar$/)
  }
  await add.tap()
  await page.getByPlaceholder('准备项目报告').fill('保留草稿')
  await progress(.9)
  assert.equal(await page.locator('.peek').count(),0)
  await tap('放弃')
  await add.waitFor()
  await progress(.65)
  await page.locator('.peek').waitFor({state:'attached'})
  await commit()
  await page.locator('.shelf').waitFor()
  await page.emulateMedia({reducedMotion:'reduce'})
  await progress(.8)
  assert.equal((await layer.boundingBox()).x,0)
  await commit()
  await layer.waitFor({state:'detached'})
  assert.equal(await input.inputValue(),'手势不能清空输入')
})
