import test from 'node:test'
import assert from 'node:assert/strict'
import {lifeGoal,lifeProgress,lifeCues,lifeDetails,petSpecies} from '../../core/components/life-events.ts'

const examples=[
  ['找工作','最近在找工作。','今天投了五家公司','终于收到面试通知了！','找到工作了'],
  ['搬家','我最近在准备搬家','搬家公司订好了','打包好了','已经搬进新家了'],
  ['养宠物','昨天我领养了一只猫','带猫打疫苗了','猫咪适应新家了','不再养宠物了'],
  ['健身','最近开始健身了','今天去健身房了','今天练了腿','健身计划完成了']
]
test('only starts create timelines and every milestone belongs to a single topic',()=>{
  for (const [key,start,early,late,end] of examples) {
    assert.equal(lifeGoal(start),key)
    assert.deepEqual(lifeCues(start),[key])
    for (const text of [early,late,end,key+'暂停了',key+'继续了']) {
      assert.equal(lifeGoal(text),undefined)
      assert.deepEqual(examples.map(([other])=>other).filter(other=>lifeProgress(text,other)),[key],text)
    }
    assert.equal(lifeProgress(early,key),'update')
    assert.equal(lifeProgress(late,key),'update')
    assert.equal(lifeProgress(end,key),'done')
    assert.equal(lifeProgress('暂停'+key+'了',key),'pause')
    assert.equal(lifeProgress('又开始'+key+'了',key),'resume')
  }
})
test('questions, third parties, contingencies and ambiguous updates never establish facts',()=>{
  for (const text of ['小林最近在找工作','我朋友入职了','我帮朋友投了简历','听说他搬家了','如果开始健身了','今天投了简历吗？',
    '我不打算找工作了','我还没收到面试通知','假如我找到工作了','我可能会搬家','我想养猫','今天练了','完成了','通过了','今天面试完了',
    '今天投了五家公司，别记','明天去健身房','我在找工作也在搬家','小狗今天打针了','我喜欢健身']) {
    assert.equal(lifeGoal(text),undefined,text)
    for (const [key] of examples) assert.equal(lifeProgress(text,key),undefined,text)
  }
})
test('pet species are canonical and only returned for a single species',()=>{
  assert.equal(petSpecies('我养了一只小猫'),'猫')
  assert.equal(petSpecies('带狗狗打了疫苗'),'狗')
  assert.equal(petSpecies('给仓鼠买了仓鼠粮'),'仓鼠')
  assert.equal(petSpecies('兔子和仓鼠'),undefined)
  assert.equal(petSpecies('带宠物去体检'),undefined)
})
test('query terms retrieve earlier stages separately from overall events',()=>{
  assert.deepEqual(lifeCues('还记得求职和搬家的事吗？'),['找工作','搬家'])
  assert.deepEqual(lifeCues('面试'),[])
  assert.deepEqual(lifeDetails('今天投了五家公司'),lifeDetails('还记得我投简历的事吗？'))
  assert.deepEqual(lifeDetails('终于收到面试通知了'),['面试'])
  assert.deepEqual(lifeDetails('拿到offer了！'),['录用'])
  assert.equal(lifeProgress('我拿到offer了','找工作'),'update')
  assert.equal(lifeProgress('我接受了Offer','找工作'),'done')
})
