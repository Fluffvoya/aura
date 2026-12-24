import test from 'node:test'
import assert from 'node:assert/strict'
import type {Mind,Tone,Turn} from '../../packages/contracts/mind.ts'
import {freshMind} from '../../core/components/mind.ts'
import {isStyleCue,refreshStyle,resolveStyle} from '../../core/components/style.ts'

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
