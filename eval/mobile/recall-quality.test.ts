import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind,appendTurn,prepareTurn} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'

const day=86400000
const config={base:'http://localhost',key:'',model:'mock',enabled:true,contextual:true,memory:true,history:true}

function fixture(...texts:string[]) {
  const m=freshMind()
  for (const text of texts) appendTurn(m,prepareTurn(m,{type:'say',text},day))
  return structuredClone(m)
}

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
