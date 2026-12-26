import {ask} from './controls.tsx'
import {useEffect,useRef,useState} from 'react'
import type {AuraBridge} from '../contracts/calendar.ts'
import type {ModelInput,ModelView} from '../contracts/model.ts'
import {modelFailure} from '../../core/runtime/model.ts'

export function ModelSettings({bridge,model,version,refresh}:{
  bridge:AuraBridge;model?:ModelView;version:number;refresh:()=>Promise<void>
}) {
  // Choose the initial disclosure state once per visit. Saving the first
  // configuration must not collapse the panel and hide its status.
  const [initialOpen]=useState(!model?.enabled)
  const [base,address]=useState(model?.base??'')
  const [name,rename]=useState(model?.model??'')
  const [key,secret]=useState('')
  const [status,report]=useState('')
  const [busy,wait]=useState<'test'|'save'>()
  const testing=useRef<AbortController|null>(null)
  useEffect(()=>{
    function visibility() {
      if (document.hidden) testing.current?.abort()
    }
    document.addEventListener('visibilitychange',visibility)
    return ()=>{
      document.removeEventListener('visibilitychange',visibility)
      testing.current?.abort()
    }
  },[])
  useEffect(()=>{
    address(model?.base??'')
    rename(model?.model??'')
    secret('')
  },[model?.base,model?.model])
  const reuse=model?.hasKey && model.base===base.trim()
  const empty=!base.trim()&&!name.trim()&&!key.trim()
  async function submit(mode:'test'|'save') {
    if (busy) return
    const remove=mode==='save' && empty && !!model
    if (remove && !await ask('移除模型配置和密钥，停止模型对话？已有聊天会保留。')) return
    const input:ModelInput={base,model:name,enabled:true,history:true,memory:true,contextual:true,
      key:reuse&&!key.trim()?undefined:key.trim()}
    wait(mode)
    report('')
    try {
      if (mode==='test') {
        if (document.hidden) return
        testing.current=new AbortController()
        await bridge.testModel(input,version,testing.current.signal)
        report('连接成功。测试未更改已保存的配置。')
      } else {
        await bridge.configureModel(remove?null:input,version)
        secret('')
        await refresh()
        report(remove?'已移除模型配置。':'已保存并启用。')
      }
    } catch (error) {
      report(testing.current?.signal.aborted?'已取消连接测试，未保存配置。':modelFailure(error))
    } finally {
      testing.current=null
      wait(undefined)
    }
  }
  return <details open={initialOpen}><summary>模型服务</summary>
  <section className="provider">
    <fieldset disabled={!!busy} onChange={()=>report('')}>
      <label>URL<input type="url" value={base} autoComplete="off" spellCheck={false}
        placeholder="https://api.example.com/v1" onChange={e=>{address(e.target.value);secret('')}}/></label>
      <label>API Key<input type="password" value={key} autoComplete="new-password"
        placeholder={reuse?'已保存，留空沿用':'本机服务可留空'} onChange={e=>secret(e.target.value)}/></label>
      <label>模型名称<input value={name} maxLength={160} spellCheck={false} autoComplete="off"
        placeholder="填写服务商提供的模型 ID" onChange={e=>rename(e.target.value)}/></label>
      <small>测试只发固定短句。保存后，服务会收到新消息、最多 4 轮近期对话及 1 条与当前话题相关的过往信息（含最多两条相关进展），还会收到设备时间、时区、工具定义和可用状态，也会根据过往交流生成主动问候。日历和待办查询结果只在本机显示。调用可能计费。</small>
      {model && <small>清空三个字段并保存即可移除配置。</small>}
      <div className="actions">
        <button type="button" onClick={()=>submit('test')} disabled={empty}>{busy==='test'?'测试中…':'测试连接'}</button>
        <button type="button" className="primary" onClick={()=>submit('save')} disabled={empty&&!model}>{busy==='save'?'保存中…':'保存'}</button>
      </div>
    </fieldset>
    <small role="status">{status || (model?.enabled?'当前使用 '+model.model+' · '+new URL(model.base).host:'尚未连接模型')}</small>
  </section></details>
}
