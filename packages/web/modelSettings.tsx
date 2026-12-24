import {useEffect,useRef,useState} from 'react'
import type {AuraBridge} from '../contracts/calendar.ts'
import type {ModelInput,ModelView} from '../contracts/model.ts'
import {modelFailure} from '../../core/runtime/model.ts'

const presets=[
  ['OpenAI','https://api.openai.com/v1','gpt-4.1-mini'],
  ['DeepSeek','https://api.deepseek.com','deepseek-flash'],
  ['通义千问 · 北京','https://dashscope.aliyuncs.com/compatible-mode/v1','qwen-plus'],
  ['Ollama','http://localhost:11434/v1','qwen3:8b']
]

export function ModelSettings({bridge,model,version,refresh}:{
  bridge:AuraBridge;model?:ModelView;version:number;refresh:()=>Promise<void>
}) {
  const [base,address]=useState(model?.base??presets[0][1])
  const [name,rename]=useState(model?.model??presets[0][2])
  const [key,secret]=useState('')
  const [enabled,enable]=useState(model?.enabled??false)
  const [memory,share]=useState(model?.memory??false)
  const [history,include]=useState(model?.history??false)
  const [status,report]=useState('')
  const [busy,wait]=useState(false)
  const testing=useRef<AbortController|null>(null)
  useEffect(()=>()=>testing.current?.abort(),[])
  const reuse=model?.hasKey && model.base===base
  const input:ModelInput={base,model:name,enabled,memory,history,key:reuse&&!key?undefined:key.trim()}
  function changeBase(value:string) {
    if (value!==base) {secret('');enable(false);share(false);include(false)}
    address(value)
  }
  async function submit(mode:'test'|'save'|'remove') {
    if (busy) return
    if (mode==='remove' && !confirm('删除本档案的模型配置和密钥？已有对话会保留。')) return
    wait(true)
    report('')
    try {
      if (mode==='test') {
        testing.current=new AbortController()
        await bridge.testModel(input,version,testing.current.signal)
        report('连接成功，已收到模型回复。测试不会保存配置。')
      } else {
        await bridge.configureModel(mode==='remove'?null:input,version)
        secret('')
        await refresh()
      }
    } catch (error) {
      report(testing.current?.signal.aborted?'已取消测试。':modelFailure(error))
    } finally {
      testing.current=null
      wait(false)
    }
  }
  return <section className="provider">
    <h2>大模型 <small>{model?.enabled?'已启用 · '+model.model:'本地规则'}</small></h2>
    <p>选择预设或填写兼容 Chat Completions 的服务。请核对服务地址和可用模型。浏览器直连，服务需允许跨域，调用可能计费。</p>
    <fieldset disabled={busy} onChange={()=>report('')}>
      <div className="actions">{presets.map(([title,url,id])=>
        <button key={title} aria-pressed={url===base} onClick={()=>{changeBase(url);rename(id);report('')}}>{title}</button>)}</div>
      <label>服务地址（Base URL）<input type="url" value={base} autoComplete="off" onChange={e=>changeBase(e.target.value)}/></label>
      <label>模型名称<input value={name} onChange={e=>rename(e.target.value)} maxLength={160}/></label>
      <label>API Key<input type="password" value={key} autoComplete="new-password" placeholder={reuse?'已加密保存，留空沿用':'本机服务可留空'}
        onChange={e=>secret(e.target.value)}/></label>
      <small>仅在可信设备上使用。密钥随本地档案加密，解锁时浏览器可用。更换地址需重新填写。</small>
      <label><input type="checkbox" checked={enabled} onChange={e=>enable(e.target.checked)}/> 启用模型对话</label>
      <small>启用后发送新消息、风格、追问偏好及模拟情绪线索。服务方可能保留请求。</small>
      <label><input type="checkbox" checked={history} onChange={e=>include(e.target.checked)}/> 附带最近 4 轮中的普通对话（不含仅本地轮次）</label>
      <label><input type="checkbox" checked={memory} onChange={e=>share(e.target.checked)}/> 附带从「接着聊」选中的记忆当前值</label>
      <div className="actions">
        <button className="primary" onClick={()=>submit('save')}>保存设置</button>
        <button onClick={()=>submit('test')}>测试连接</button>
        {model && <button onClick={()=>submit('remove')}>删除配置和密钥</button>}
      </div>
      <small>测试只发送固定短句，不使用你的对话。</small>
    </fieldset>
    {busy && testing.current && <button onClick={()=>testing.current?.abort()}>取消测试</button>}
    <p role="status">{busy?'处理中…':status}</p>
  </section>
}
