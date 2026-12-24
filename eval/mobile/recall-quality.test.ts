import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind,applyMind,appendTurn,prepareTurn} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'

const day=86400000
const config={base:'http://localhost',key:'',model:'mock',enabled:true,contextual:true,memory:true,history:true}

function fixture(...texts:string[]) {
  const m=freshMind()
  for (const text of texts) appendTurn(m,prepareTurn(m,{type:'say',text},day))
  return structuredClone(m)
}

test('repeated facts cannot bypass memory authorization or reappear after forgetting',()=>{
  for (const [intro,repeat] of [
    ['我喜欢咖啡','我喜欢咖啡。'],
    ['我叫小林','叫我小林'],
    ['小林是我的朋友','我的朋友叫小林'],
    ['最近在找工作','我在求职'],
  ]) {
    const m=fixture(intro,repeat)
    assert.equal(m.memories.length,1,repeat)
    const item=m.memories[0]
    assert.equal(item.updates,undefined)
    const again=m.turns[1]
    again.reply='重复说明的回复'
    const prompt=()=>modelPrompt(m,prepareTurn(m,{type:'say',text:'聊点别的'},day),undefined,
      {...config,memory:false},day)
    assert.deepEqual(prompt().history,[],repeat)
    applyMind(m,{type:'forget',id:item.id},day)
    assert.equal(again.text,repeat)
    assert.equal(again.reason,'已失效')
    assert.deepEqual(prompt().history,[],repeat)
  }
})

test('legacy repeats outside the history window also exclude dependent replies',()=>{
  const m=fixture('我喜欢咖啡','普通对话','第二轮','第三轮','第四轮')
  m.memories=[]
  m.pausedMemory=true
  m.turns[1].history=[m.turns[0].id]
  m.turns[1].reply='咖啡'
  m.turns[2].history=[m.turns[1].id]
  const before=structuredClone(m)
  const ask=prepareTurn(m,{type:'say',text:'你好'},day)
  const prompt=modelPrompt(m,ask,undefined,config,day)
  assert.deepEqual(prompt.history,m.turns.slice(-2).map(t=>t.id))
  assert.doesNotMatch(JSON.stringify(prompt.messages),/咖啡/)
  assert.deepEqual(m,before)
})

test('retiring a preference does not reintroduce an earlier repeat through history',()=>{
  const m=fixture('我喜欢咖啡','我喜欢咖啡','我现在不喜欢咖啡了')
  const turn=prepareTurn(m,{type:'say',text:'我还喜欢咖啡吗？'},day)
  const prompt=modelPrompt(m,turn,undefined,config,day)
  assert.deepEqual(prompt.history,[])
  assert.match(JSON.stringify(prompt.messages),/现在不喜欢咖啡/)
  assert.doesNotMatch(JSON.stringify(prompt.messages),/我喜欢咖啡/)
})

test('multi-topic recall sends only the intended timeline, including after reopening',()=>{
  const m=fixture('最近在找工作','今天投了五家公司','终于收到面试通知了',
    '最近在准备搬家','打包好了','我养了一只猫','带猫打疫苗了','最近开始健身','今天练了腿')
  const cases=[
    ['还记得我投了几家公司吗？','最近在找工作'],
    ['还记得打包的事吗？','最近在准备搬家'],
    ['还记得猫打疫苗吗？','我养了一只猫'],
    ['健身坚持多久了？','最近开始健身']
  ]
  for (const [text,source] of cases) {
    const turn=prepareTurn(m,{type:'say',text},5*day)
    const prompt=modelPrompt(m,turn,undefined,config,5*day)
    const content=JSON.stringify(prompt.messages.slice(1,-1))
    assert.ok(content.includes(source),text)
    for (const [,other] of cases) if (other!==source) assert.ok(!content.includes(other),text)
  }
  for (const text of ['我朋友找到工作了','我同事最近在搬家','别人健身多久有效？','如果找到工作了就好了',
    '听说健身很累','我养了一盆花','今天投了五个三分球','最近在准备晚饭','我养了一只狗',
    '我今天练了琴','今天收到了快递通知','还记得狗打疫苗吗？','找工作和搬家进展如何？']) {
    const turn=prepareTurn(m,{type:'say',text},5*day)
    const prompt=modelPrompt(m,turn,undefined,config,5*day)
    assert.equal(prompt.source,undefined,text)
    assert.deepEqual(prompt.messages.slice(1,-1),[],text)
  }
})

test('an expired goal is available for explicit recall but cannot absorb another search',()=>{
  const m=fixture('最近在找工作','今天投了五家公司')
  const old=m.memories[0]
  const ask=(text:string)=>prepareTurn(m,{type:'say',text},50*day)
  assert.equal(ask('终于收到面试通知了').source,undefined)
  assert.equal(ask('还记得上次求职吗？').source,old.id)
  const next=ask('最近在找工作')
  appendTurn(m,next)
  assert.equal(m.memories.length,2)
  assert.equal(ask('终于收到面试通知了').source,next.id)
})

test('family role recall limits model evidence to the identified subject',()=>{
  const m=fixture('我的姐姐叫小雨','我家的猫叫豆包','我爱喝奶茶','我姐姐喜欢喝咖啡','我姐姐不爱喝咖啡了','我的猫喜欢吃鱼')
  const prompt=(text:string,settings=config)=>modelPrompt(m,prepareTurn(m,{type:'say',text},day),undefined,settings,day)
  const question='你还记得我姐姐喜欢喝什么吗？'
  const sent=JSON.stringify(prompt(question).messages)
  assert.match(sent,/小雨.*不爱喝咖啡/)
  assert.doesNotMatch(sent,/豆包|奶茶|吃鱼|姐姐喜欢喝咖啡/)
  assert.doesNotMatch(JSON.stringify(prompt(question,{...config,memory:false}).messages),/小雨|咖啡|鱼|奶茶/)
  appendTurn(m,prepareTurn(m,{type:'say',text:'我的姐姐叫小夏'},day))
  assert.equal(prompt(question).source,undefined)
  assert.doesNotMatch(JSON.stringify(prompt(question).messages),/小雨|小夏|咖啡/)
})
