import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind,prepareTurn} from '../../core/components/mind.ts'
import {greetingInstructions,modelPrompt} from '../../core/runtime/model.ts'
import {simulateAction} from './simulateAction.ts'

const config={base:'http://localhost',key:'',model:'mock',enabled:true,contextual:true,memory:true,history:false}
const intro=+new Date(2026,11,31,23,55)
const next=+new Date(2027,0,1,0,10)
const later=+new Date(2027,0,2,9)

test('a relative plan uses the original calendar day across midnight and year boundaries',()=>{
  const m=freshMind()
  simulateAction(m,{type:'say',text:'明天有面试'},intro)
  const item=m.memories[0]
  item.at=next
  for (const [at,expected] of [[intro,/原计划在明天/],[next,/原计划在今天/],[later,/原定日期已过/]] as const) {
    const instructions=greetingInstructions(m,at,item)
    assert.match(instructions,expected)
    assert.doesNotMatch(instructions,/2026|2027|23:55/)
    const turn=prepareTurn(m,{type:'say',text:'还记得我的面试吗？'},at)
    const request=modelPrompt(m,turn,undefined,config,at)
    assert.equal(request.source,item.id)
    assert.match(request.messages[0].content,expected)
    assert.match(request.messages[0].content,/不要据此断定/)
  }
})

test('timing hints require both authorized evidence and a usable introduction',()=>{
  const m=freshMind()
  simulateAction(m,{type:'say',text:'明天有比赛'},intro)
  const item=m.memories[0]
  const turn=prepareTurn(m,{type:'say',text:'还记得我的比赛吗？'},next)
  assert.equal(turn.source,item.id)
  for (const settings of [{...config,memory:false},{...config,contextual:false}]) {
    const request=modelPrompt(m,turn,undefined,settings,next)
    assert.doesNotMatch(request.messages[0].content,/原计划|原定日期/)
    assert.equal(request.source,undefined)
  }
  assert.doesNotMatch(greetingInstructions(m,intro-1000,item),/原计划|原定日期/)
  m.turns=[]
  assert.doesNotMatch(greetingInstructions(m,later,item),/原计划|原定日期/)
})
