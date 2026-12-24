import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind} from '../../core/components/mind.ts'
import {forgetRequest} from '../../core/components/forget.ts'
import {simulateAction} from './simulateAction.ts'

function conversation(...texts:string[]) {
  const m=freshMind()
  texts.forEach((text,i)=>simulateAction(m,{type:'say',text},i*86400000))
  return m
}

test('a forget request identifies one original source without applying the deletion',()=>{
  const m=conversation('最近在找工作','今天投了五家公司','我特别喜欢咖啡','我喜欢雨天散步','我喜欢海边散步')
  const before=structuredClone(m)
  for (const [text,value] of [
    ['忘掉找工作这件事','最近在找工作'],
    ['请你忘掉关于求职的记忆。','最近在找工作'],
    ['忘记我喜欢咖啡','我特别喜欢咖啡'],
    ['忘掉雨天遛弯','我喜欢雨天散步'],
    ['帮我忘掉我喜欢海边散步吧！','我喜欢海边散步'],
  ]) {
    const item=m.memories.find(x=>x.value===value)
    assert.ok(item)
    assert.deepEqual(forgetRequest(m,text),{item},text)
  }
  assert.deepEqual(m,before)
})

test('food requests preserve polarity and use the same topic as preference corrections',()=>{
  const m=conversation('我现在不爱喝咖啡了')
  assert.deepEqual(forgetRequest(m,'忘记我不喜欢喝咖啡'),{item:m.memories[0]})
  assert.ok('error' in forgetRequest(m,'忘记我爱喝咖啡')!)
})

test('a pet can be identified by either role spelling without matching a name fragment',()=>{
  const m=conversation('我的猫咪叫豆包','我的狗叫豆包')
  const cat=m.memories.find(item=>item.value==='我的猫咪叫豆包')
  assert.deepEqual(forgetRequest(m,'忘记我家猫豆包'),{item:cat})
  for (const text of ['忘掉豆包','忘掉猫豆','忘记我的猫咪豆包子']) {
    const result=forgetRequest(m,text)
    assert.ok(result && 'error' in result)
  }
})

test('ordinary forgetfulness, questions and negation stay in conversation',()=>{
  const m=conversation('我喜欢咖啡')
  for (const text of ['我忘记带钥匙了','忘记带钥匙了','忘记了','别忘记我喜欢咖啡','我想忘掉过去',
    '你忘记我喜欢咖啡了吗','忘掉我喜欢咖啡？','如果忘掉咖啡会怎样','我说的是“忘掉咖啡”'])
    assert.equal(forgetRequest(m,text),undefined,text)
})

test('a final particle can also be part of a remembered noun',()=>{
  const m=conversation('我喜欢酒吧','我喜欢酒')
  const result=forgetRequest(m,'忘掉酒吧')
  assert.ok(result && 'error' in result)
  assert.deepEqual(forgetRequest(m,'忘掉酒吧这件事'),{item:m.memories.find(x=>x.value==='我喜欢酒吧')})
})

test('partial, contradictory and ambiguous requests never choose the latest match',()=>{
  const m=conversation('最近在找工作','今天投了五家公司','找到工作了','最近在找工作',
    '我喜欢雨天散步','我喜欢海边散步','我不喜欢咖啡','我的朋友叫小林','我的同事叫小林')
  assert.equal(m.memories.filter(x=>x.value==='最近在找工作').length,2)
  for (const text of ['忘掉小林','忘记找工作','忘掉今天投了五家公司','忘掉散步','忘掉跑步',
    '忘掉我喜欢咖啡','忘掉全部','忘记这件事','忘掉雨天散步、海边散步']) {
    const result=forgetRequest(m,text)
    assert.ok(result && 'error' in result && result.error,text)
  }
  assert.deepEqual(forgetRequest(m,'忘掉朋友小林'),{item:m.memories.find(x=>x.value==='我的朋友叫小林')})
})
