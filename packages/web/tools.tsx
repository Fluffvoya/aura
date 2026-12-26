import {ask} from './controls.tsx'
import { useState } from 'react'
import type { CalendarBridge, CalendarSet, Entry, Management, Snapshot } from '../contracts/calendar.ts'
import { defaultCalendar } from '../../core/components/time.ts'
import { importICS, exportICS } from '../../core/components/ics.ts'
import { download, local } from './util.ts'

export function Tools({data,manage,bridge}:{data:Snapshot;manage:(c:Management)=>void;bridge:CalendarBridge}) {
  const [edit,set] = useState<CalendarSet>()
  const [merge,target] = useState('main')
  const [selected,pick] = useState('main')
  const [source,name] = useState('本地文件')
  const [ics,load] = useState('')
  const [report,preview] = useState<ReturnType<typeof importICS>>()
  const [result,show] = useState('')
  const [password,secret] = useState('')
  const [version,setVersion] = useState<number>()
  const [restore,stage] = useState('')
  const [alarms,toggle] = useState(false)
  const [message,notify] = useState('')
  const [exportId,choose] = useState('')
  const [pending,wait] = useState(false)
  const options = data.calendars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)
  function save(calendars:CalendarSet[],merge?:string) {
    manage({type:'calendars',calendars,merge})
    set(undefined)
  }
  function exchange(list:Entry[]) {
    try { show(exportICS(list)); notify('') }
    catch { notify('工作日或农历规则无法无损导出，请改用加密备份。') }
  }
  return <>
    <h1>日历管理</h1>
    <section><h2>日历集</h2>
      {data.calendars.map((c,i) => <div className="row" key={c.id}>
        <button style={{borderLeft:'5px solid '+c.color}} onClick={() => {set(c);target('main')}}>{c.name}{c.archived?' · 已归档':''}</button>
        <button onClick={() => save(data.calendars.map(v => v.id===c.id?{...v,visible:!v.visible}:v))}>{c.visible?'隐藏':'显示'}</button>
        <button disabled={!i} onClick={() => {
          const list = data.calendars.slice()
          list.splice(i,1); list.splice(i-1,0,c); save(list)
        }}>上移</button>
      </div>)}
      <button onClick={() => set({...defaultCalendar(),id:crypto.randomUUID(),name:''})}>＋ 新建日历</button>
      {edit && <form onSubmit={e => {
        e.preventDefault()
        save(data.calendars.some(c => c.id===edit.id) ? data.calendars.map(c => c.id===edit.id?edit:c) : [...data.calendars,edit])
      }}>
        <label>名称<input required maxLength={80} value={edit.name} onChange={e => set({...edit,name:e.target.value})}/></label>
        <label>颜色<input type="color" value={edit.color} onChange={e => set({...edit,color:e.target.value})}/></label>
        <label>默认时区<select value={edit.zone} onChange={e => set({...edit,zone:e.target.value})}>
          {[...new Set([edit.zone,'UTC',...Intl.supportedValuesOf('timeZone')])].map(z => <option key={z}>{z}</option>)}</select></label>
        <label>默认提前分钟（留空关闭）<input type="number" min="0" max="40320" value={edit.reminder ?? ''}
          onChange={e => set({...edit,reminder:e.target.value===''?null:+e.target.value})}/></label>
        <label><input type="checkbox" checked={edit.busy} onChange={() => set({...edit,busy:!edit.busy})}/>参与忙闲计算</label>
        {edit.id !== 'main' && <label><input type="checkbox" checked={edit.archived} onChange={() => set({...edit,archived:!edit.archived})}/>归档并暂停提醒</label>}
        <button className="primary">保存日历</button><button type="button" onClick={() => set(undefined)}>放弃</button>
        {edit.id !== 'main' && data.calendars.some(c => c.id===edit.id) && <>
          <label>合并到<select value={merge} onChange={e => target(e.target.value)}>{data.calendars.filter(c => c.id !== edit.id).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
          <button type="button" onClick={async () => {
            if (await ask('将全部日程移入所选日历，删除原日历？')) save(data.calendars.filter(c => c.id!==edit.id),merge)
          }}>合并并删除原日历</button></>}
      </form>}
    </section>
    <section><h2>数据交换 · ICS</h2>
      <label>目标日历<select value={selected} onChange={e => {pick(e.target.value);choose('');preview(undefined);show('')}}>{options}</select></label>
      <label>导入来源（再次导入时保持一致）<input required value={source} onChange={e => {name(e.target.value);preview(undefined)}}/></label>
      <input aria-label="选择 ICS 文件" type="file" accept=".ics,text/calendar" onChange={async e => {
        preview(undefined)
        const file = e.target.files?.[0]
        if (file && file.size <= 2000000) load(await file.text())
        else { load('');notify('请选择小于 2 MB 的 ICS 文件。') }
      }}/>
      <button disabled={!ics} onClick={() => {
        try { preview(importICS(ics,source,selected,data.events));notify('') }
        catch {notify('请检查来源、格式及文件限制（2 MB、500 个事件、50 条重复规则）。')}
      }}>预览导入</button>
      {report && <aside>新增 {report.added} · 更新 {report.updated} · 冲突 {report.conflicts} · 跳过 {report.skipped}
        {report.warnings.map(w => <p key={w}>{w}</p>)}
        {report.changes.slice(0,20).map(c => <p key={c.id}>{c.title} · {local(c.start)}</p>)}
        {(report.conflicts > 0 || report.warnings.length > 0) && <button onClick={() => download('original.ics',ics,'text/calendar')}>保留原文件</button>}
        <button disabled={!report.changes.length} onClick={() => manage({type:'import',text:ics,source,calendar:selected})}>确认导入</button>
      </aside>}
      <label>导出范围<select value={exportId} onChange={e => {choose(e.target.value);show('')}}>
        <option value="">整个日历</option>{data.events.filter(e => (e.details?.calendar ?? 'main')===selected).map(e =>
          <option value={e.id} key={e.id}>{e.title} · {local(e.start)}</option>)}</select></label>
      <button onClick={() => exchange(data.events.filter(e => exportId ? e.id === exportId : (e.details?.calendar ?? 'main')===selected))}>预览导出</button>
      {result && <><p>明文文件。私密标题替换为忙碌，省略备注、附件、参与人、内部关联、缓冲和指定时刻提醒。</p>
        <pre>{result}</pre><button className="primary" onClick={() => download('aura.ics',result,'text/calendar')}>下载 ICS</button></>}
    </section>
    <section><h2>工具加密备份</h2><p>此备份不含私人对话及其关联记录。恢复工具不会覆盖这些内容。</p>
      <p>包含日历、附件、回收站、助理资料、任务、追踪和简报。恢复会覆盖备份所含模块，清空回执和草稿。网页追踪需重新授权。旧设备可能重复提醒。</p>
      <label>独立备份口令（至少 8 个字符）<input type="password" autoComplete="off" value={password} onChange={e => {secret(e.target.value);stage('')}}/></label>
      <button disabled={pending || password.length<8} onClick={async () => {
        wait(true)
        try { download('aura.aura',await bridge.backup(password));secret('');stage('');notify('备份文件已生成。') }
        catch {notify('无法生成备份，请检查数据大小和口令。')} finally {wait(false)}
      }}>下载加密备份</button>
      <label>选择备份并校验<input type="file" accept=".aura" disabled={pending || password.length<8} onChange={async e => {
        const file = e.target.files?.[0]
        e.target.value = ''
        stage('')
        if (!file) return
        wait(true)
        try {
          if (file.size > 61000000) throw Error()
          const payload = await file.text()
          const data = await bridge.inspect(payload,password)
          setVersion(data.assistant?.version)
          stage(payload);notify('校验通过 · '+data.calendars.length+' 个日历 · '+data.events.length+' 项日程'+(data.assistant?' · '+data.assistant.notes.length+' 份资料 · '+data.assistant.tasks.length+' 个任务':' · 旧版，仅恢复日历'))
        } catch {notify('校验失败，请核对档案、口令和文件完整性。原数据未变。')} finally {wait(false)}
      }}/></label>
      {restore && <><label><input type="checkbox" checked={alarms} onChange={() => toggle(!alarms)}/>按当前权限重新登记提醒</label>
        <button onClick={async () => {if (await ask('按校验结果覆盖当前档案？此操作不能撤销。')) manage({type:'backup',payload:restore,password,reminders:alarms,assistantVersion:version})}}>确认覆盖恢复</button></>}
    </section>
    {message && <aside role="status">{message}</aside>}
    <section><h2>回收站</h2>
      {data.events.flatMap(e => Object.entries(e.exceptions ?? {}).filter(([,d]) => !d).map(([key]) =>
        <button key={e.id+key} onClick={() => manage({type:'restore',id:e.id,key})}>恢复单次 · {key} {e.title}</button>))}
      {!data.trash.length && !data.events.some(e => Object.values(e.exceptions ?? {}).includes(null)) && <p>暂无已删除日程</p>}
      {data.trash.map(e => <button key={e.id} onClick={() => manage({type:'restore',id:e.id})}>恢复 · {e.title}</button>)}
    </section>
  </>
}
