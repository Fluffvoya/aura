import test from 'node:test'
import assert from 'node:assert/strict'
import type {Mind,Tone,Turn} from '../../packages/contracts/mind.ts'
import {freshMind,prepareTurn} from '../../core/components/mind.ts'
import {isStyleCue,refreshStyle,resolveStyle} from '../../core/components/style.ts'

import {modelPrompt} from '../../core/runtime/model.ts'
import {simulateAction} from './simulateAction.ts'

test('chat distinguishes a conditional request from a current mood and resets controls on clear',()=>{
  const m=freshMind()
  const chat=(text:string)=>{
    simulateAction(m,{type:'say',text},now)
    return m.turns.at(-1)!
  }
  chat('多问点')
  assert.equal(chat('我紧张时说短点').tone,'平静')
  assert.equal(chat('嗯').style,'探索')
  assert.equal(chat('有点紧张').style,'简短')
  assert.equal(chat('嗯').style,'简短')
  assert.equal(chat('我好多了').style,'探索')
  const short=chat('说短点')
  simulateAction(m,{type:'delete',id:short.id},now)
  assert.equal(m.style,'探索')
  simulateAction(m,{type:'pauseMemory',paused:true},now)
  simulateAction(m,{type:'clear'},now)
  assert.deepEqual(m,{...freshMind(),version:m.version})
})

const now=100000000
function say(m:Mind,text:string,tone:Tone='平静',local=false) {
  const turn:Turn={text,tone,local,id:crypto.randomUUID(),at:now,reply:'',reason:'',explicit:false,
    style:resolveStyle(m,text,tone,now)}
  m.turns.push(turn)
  refreshStyle(m)
  return turn
}
function remove(m:Mind,t:Turn) {
  m.turns=m.turns.filter(x=>x.id!==t.id)
  refreshStyle(m,t)
}

test('explicit conditional preferences survive reopening without replacing everyday style',()=>{
  const m=freshMind()
  say(m,'多问点')
  say(m,'我难过时只想有人听','低落')
  say(m,'我紧张的时候，请你说短点。','紧张')
  const reopened:Mind=JSON.parse(JSON.stringify(m))
  assert.equal(reopened.style,'探索')
  assert.equal(say(reopened,'明天想去海边').style,'探索')
  assert.equal(say(reopened,'有点失落','低落').style,'倾听')
  assert.equal(say(reopened,'我有点紧张','紧张').style,'简短')
  assert.equal(say(reopened,'好开心','喜悦').style,'探索')
})

test('latest explicit request wins within a situation and forgetting restores the older one',()=>{
  const m=freshMind()
  const first=say(m,'多问我几个问题')
  const second=say(m,'说短点')
  say(m,'我开心时先听我说')
  const latest=say(m,'我开心时多问点')
  assert.equal(say(m,'太棒了','喜悦').style,'探索')
  remove(m,latest)
  assert.equal(say(m,'太棒了','喜悦').style,'倾听')
  assert.equal(m.style,'简短')
  remove(m,second)
  assert.equal(m.style,'探索')
  remove(m,first)
  assert.equal(m.style,'倾听')
})

test('a temporary cue wins once, and local requests and reported speech never persist',()=>{
  const m=freshMind()
  m.style='探索'
  say(m,'我难过时只想有人听','低落',true)
  say(m,'先听我说','平静',true)
  assert.equal(say(m,'这次说短点','低落').style,'简短')
  assert.equal(say(m,'很难过','低落').style,'探索')
  assert.equal(m.style,'探索')
  for (const text of ['她说我难过时只想有人听','如果我紧张时说短点','我不开心时不想你多问点','“我累时先听我说”'])
    assert.equal(isStyleCue(text),false)
})

test('a situation can follow the everyday style again without changing other situations',()=>{
  const m=freshMind()
  say(m,'多问点')
  say(m,'我累时说短点')
  say(m,'我开心时先听我说')
  const reset=say(m,'我累的时候也照常聊')
  assert.equal(say(m,'我好累','疲惫').style,'探索')
  assert.equal(say(m,'开心','喜悦').style,'倾听')
  say(m,'先听我说')
  assert.equal(say(m,'我好累','疲惫').style,'倾听')
  remove(m,reset)
  assert.equal(say(m,'我好累','疲惫').style,'简短')
})

test('a global reset retires earlier exceptions and supports new ones after reopening',()=>{
  const m=freshMind()
  say(m,'说短点')
  say(m,'我开心时多问点')
  say(m,'恢复默认聊天方式')
  const after=structuredClone(m)
  assert.equal(after.style,'倾听')
  assert.equal(say(after,'好开心','喜悦').style,'倾听')
  say(after,'我开心时说短点')
  assert.equal(say(after,'好开心','喜悦').style,'简短')
  assert.equal(isStyleCue('她说要恢复默认聊天方式'),false)
})

test('superseded and one-off requests never reappear in the provider history',()=>{
  const m=freshMind()
  const config={enabled:true,base:'http://localhost',key:'',model:'mock',history:true,memory:true,contextual:true}
  say(m,'我们聊电影')
  say(m,'多问点')
  say(m,'我紧张时说短点')
  say(m,'这次先听我说')
  const prompt=modelPrompt(m,prepareTurn(m,{type:'say',text:'接着聊电影'},now),undefined,config,now)
  assert.deepEqual(prompt.history,[m.turns[0].id])
  assert.match(prompt.messages[0].content,/顺着话题提问/)
  assert.doesNotMatch(JSON.stringify(prompt.messages),/多问点|我紧张时说短点|这次先听我说/)
})

test('a short neutral continuation inherits support briefly and stops on recovery',()=>{
  const m=freshMind()
  say(m,'多问点')
  say(m,'我累的时候说短点')
  say(m,'今天好累','疲惫')
  assert.equal(resolveStyle(m,'嗯','平静',now+19*60000),'简短')
  assert.equal(resolveStyle(m,'嗯','平静',now+20*60000),'探索')
  assert.equal(resolveStyle(m,'好多了','平静',now+1),'探索')
  assert.equal(say(m,'嗯').style,'简短')
  assert.equal(say(m,'嗯').style,'探索')
})
