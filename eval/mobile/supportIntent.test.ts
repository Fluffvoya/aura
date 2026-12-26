import test from 'node:test'
import assert from 'node:assert/strict'
import {freshMind,prepareTurn} from '../../core/components/mind.ts'
import {modelPrompt} from '../../core/runtime/model.ts'
import {simulateAction} from './simulateAction.ts'

const now=100000000
const config={enabled:true,base:'http://localhost',model:'mock',key:'',history:false,memory:false}
function chat() {
  const m=freshMind()
  const say=(text:string,local=false)=>simulateAction(m,{type:'say',text,local},now)
  function prompt(text:string,minutes=0) {
    const at=now+minutes*60000
    const turn=prepareTurn(m,{type:'say',text},at)
    return modelPrompt(m,turn,undefined,config,at).messages[0].content
  }
  return {m,say,prompt}
}

test('venting temporarily overrides exploration without saving a new style',()=>{
  const {m,say,prompt}=chat()
  say('多问点')
  for (const text of ['我不要你给我解决方案','我只是想吐槽一下','我只想倾诉','可以先听我说完吗？','我就想找个人说说话','又在第二个弯冲出去了，先别给方案','不用给建议，听我说就好']) {
    assert.match(prompt(text),/本轮只倾听/)
    assert.doesNotMatch(prompt(text),/顺着话题提问/)
  }
  say('我只想吐槽，不想听建议')
  say('然后他又改了要求')
  assert.match(prompt('真的很委屈',19),/本轮只倾听/)
  assert.doesNotMatch(prompt('嗯',20),/本轮只倾听/)
  assert.match(prompt('换个话题，聊聊电影'),/顺着话题提问/)
  assert.doesNotMatch(prompt('嗯，换个话题吧'),/本轮只倾听/)
  assert.doesNotMatch(prompt('然后你觉得我应该怎么做？'),/本轮只倾听/)
  assert.equal(m.style,'探索')
})

test('explicit help wins over a prior request to listen and yields to a newer boundary',()=>{
  const {say,prompt}=chat()
  say('先别给我建议')
  for (const text of ['你有什么建议吗？','我想要一个解决方案','能给我点建议吗','那我该怎么办？','你能给我一些建议吗？','现在可以给我建议了','我很紧张，帮我想想办法','直接给我解决方案吧']) {
    assert.match(prompt(text),/可行的下一步/)
    assert.doesNotMatch(prompt(text),/本轮只倾听|不急着给建议|没被请求时/)
  }
  say('那我该怎么办？')
  assert.doesNotMatch(prompt('嗯'),/本轮只倾听/)
  assert.match(prompt('给我建议吧，算了，还是先听我说'),/本轮只倾听/)
})

test('temporary support does not cross private turns, explicit resets or reported speech',()=>{
  const {say,prompt}=chat()
  say('先别给建议',true)
  assert.doesNotMatch(prompt('嗯'),/本轮只倾听/)
  say('这次先听我说')
  assert.doesNotMatch(prompt('嗯'),/本轮只倾听/)
  for (const text of ['她说“我只想吐槽”','朋友说，先别给建议','如果我说我该怎么办呢','假如我累了，给我一个方案']) {
    assert.doesNotMatch(prompt(text),/可行的下一步|本轮只倾听/)
  }
})

test('a new topic does not inherit an earlier conditional style',()=>{
  const {say,prompt}=chat()
  say('多问点')
  say('我紧张时说短点')
  say('有点紧张')
  assert.match(prompt('嗯'),/只用短句/)
  assert.match(prompt('换个话题，聊聊电影'),/顺着话题提问/)
  assert.doesNotMatch(prompt('换个话题，聊聊电影'),/本轮避免追问|只用短句/)
})
