import type { Task } from '../contracts/assistant.ts'
import type { CalendarSet, Details, Draft, Editor, Entry, Rule } from '../contracts/calendar.ts'
import { dateOf, instant, onDate, plus, wall } from '../../core/components/time.ts'
import { fields, unmapped } from '../../core/components/calendar.ts'
import { attachment, download } from './util.ts'
import { useState } from 'react'

const choices = {daily:'每天',workday:'工作日',weekly:'每周',monthly:'每月',yearly:'每年',dates:'指定日期',lunar:'农历每年'}
const strings = {place:'地点',people:'参与人',tags:'标签',category:'分类（生日、纪念日等）',project:'项目',url:'链接',notes:'备注'}
const flags = {free:'显示为空闲',private:'私密',tentative:'暂定',silent:'静默提醒'}
export function EventFields({d,editor,entry,calendars,update,preview,tasks}:{
  tasks:Task[]
  d:Draft; editor:Editor; entry?:Entry; calendars:CalendarSet[]; update:(e:Editor)=>void; preview:boolean
}) {
  const [warning,warn] = useState('')
  const info = d.details ?? {}, r = d.rule
  const patch = (changes:Partial<Draft>) => update({...editor,draft:{...fields(d),...changes}})
  const details = (changes:Details) => patch({details:{...info,...changes}})
  const rule = (changes:Partial<Rule>) => { if (r) patch({rule:{...r,...changes}}) }
  const all = info.mode === 'allDay'
  const zone = d.zone
  const display = (t:number,z=zone) => Number.isFinite(t) ? wall(t,z).slice(0,all ? 10 : 16) : ''
  function setTime(key:'start'|'end',value:string,z:string,later = !!info.later) {
    if (!value) { patch({[key]:NaN});return }
    try {
      const t = instant(value,z,later)
      warn(display(t,z) !== value ? '该当地时间不存在，已顺延。' :
        instant(value,z,true) !== instant(value,z,false) ? '当地时间重复，可选择较晚的偏移。' : '')
      patch({[key]:t})
    } catch { warn('请检查当地时间和时区') }
  }
  return <>
    {editor.action === 'edit' && editor.key && entry && <label>修改范围<select value={editor.scope} onChange={e => {
      const scope = e.target.value as 'one'|'future'|'all'
      const original = scope === 'all' ? entry : entry.exceptions?.[editor.key!] ?? onDate(entry,editor.key!)
      update({...editor,scope,draft:fields(original)})
    }}><option value="one">仅这次</option><option value="future">这次及以后</option><option value="all">整个系列</option></select></label>}
    <label>标题<input required maxLength={120} value={d.title} placeholder="准备项目报告" onChange={e => patch({title:e.target.value})}/></label>
    <label>日历集<select value={info.calendar ?? 'main'} onChange={e => {
      const c = calendars.find(c => c.id === e.target.value)!
      patch({details:{...info,calendar:c.id},zone:c.zone,reminder:c.reminder})
    }}>{calendars.filter(c => !c.archived && !c.readOnly).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
    <label>时间类型<select value={info.mode ?? 'wall'} onChange={e => {
      const mode = e.target.value as Details['mode']
      if (mode === 'allDay' && Number.isFinite(d.start)) {
        const key = dateOf(d.start,zone)
        patch({start:instant(key,zone),end:instant(plus(key,1),zone),reminder:null,details:{...info,mode,clock:'09:00',endZone:''}})
      } else details({mode})
    }}><option value="wall">指定地区时间</option><option value="fixed">固定瞬间</option>
      <option value="floating">跟随设备</option><option value="allDay">全天</option></select></label>
    {(['start','end'] as const).map(key => {
      const z = key === 'end' && info.endZone && !all ? info.endZone : zone
      return <label key={key}>{key==='start'?'开始':all?'结束（不含当天）':'结束'} · {z}
        <input required type={all?'date':'datetime-local'} value={display(d[key],z)} onChange={e => setTime(key,e.target.value,z)}/></label>
    })}
    {warning && <aside>{warning}</aside>}
    <details><summary>时区与夏令时</summary>
      <label>开始时区<select value={zone} onChange={e => {
        const next = e.target.value
        patch(info.mode === 'fixed' ? {zone:next} : {zone:next,start:instant(display(d.start),next),end:instant(display(d.end),next)})
      }}>{[...new Set([zone,'UTC',...Intl.supportedValuesOf('timeZone')])].map(z => <option key={z}>{z}</option>)}</select></label>
      {!all && <label>到达时区<select value={info.endZone ?? ''} onChange={e => details({endZone:e.target.value})}>
        <option value="">与开始相同</option>{['UTC',...Intl.supportedValuesOf('timeZone')].map(z => <option key={z}>{z}</option>)}</select></label>}
      <label><input type="checkbox" checked={!!info.later} onChange={e => {
        const later = e.target.checked
        patch({start:instant(display(d.start),zone,later),end:instant(display(d.end),zone,later),details:{...info,later}})
      }}/>重复小时选较晚偏移，空缺小时顺延</label>
    </details>
    {(editor.action === 'create' || !editor.key || editor.scope === 'all') && <>
      <label>重复<select value={r?.frequency ?? ''} onChange={e => {
        const frequency = e.target.value as Rule['frequency']
        const draft = {...d}
        if (frequency) draft.rule = {frequency}
        else delete draft.rule
        update({...editor,draft})
      }}><option value="">不重复</option>{Object.entries(choices).map(([key,name]) => <option key={key} value={key}>{name}</option>)}</select></label>
      {r && <>
        {!['dates','workday','lunar'].includes(r.frequency) && <label>间隔<input type="number" min="1" max="999" value={r.interval ?? 1} onChange={e => rule({interval:+e.target.value})}/></label>}
        {r.frequency === 'weekly' && <div className="days">{'一二三四五六日'.split('').map((day,i) =>
          <button type="button" key={i} aria-pressed={r.weekdays?.includes(i+1) ?? false} onClick={() => {
            const set = new Set(r.weekdays)
            if (!set.delete(i+1)) set.add(i+1)
            rule({weekdays:[...set]})
          }}>{day}</button>)}</div>}
        {r.frequency === 'monthly' && <label>每月规则<select value={r.lastDay?'last':r.nth ?? 0} onChange={e => rule({lastDay:e.target.value==='last',nth:Number(e.target.value)||undefined})}>
          <option value="0">同日期，短月跳过</option><option value="last">月末</option>
          {[1,2,3,4,5,-1].map(n => <option key={n} value={n}>{n===-1?'最后':('第 '+n)} 个相同星期</option>)}</select></label>}
        {r.frequency === 'lunar' && <label>农历闰月策略<select value={r.leap ?? 'same'} onChange={e => rule({leap:e.target.value as Rule['leap']})}>
          <option value="same">与起始日期相同</option><option value="both">平月与闰月</option><option value="regular">仅平月</option></select></label>}
        <div className="pair"><label>次数<input type="number" min="1" max="10000" placeholder="不限" value={r.count ?? ''} onChange={e => rule({count:+e.target.value||undefined,until:undefined})}/></label>
          <label>截至<input type="date" value={r.until ?? ''} onChange={e => rule({until:e.target.value||undefined,count:undefined})}/></label></div>
        {(['include','exclude'] as const).map(key => <label key={key}>{key==='include'?'加日':'排除日'}
          <input type="date" value="" onChange={e => { if(e.target.value) rule({[key]:[...new Set([...(r[key] ?? []),e.target.value])]}) }}/>
          {r[key]?.map(k => <button type="button" key={k} onClick={() => rule({[key]:r[key]?.filter(v => v!==k)})}>{k} ×</button>)}</label>)}
      </>}
    </>}
    {entry?.exceptions && editor.action === 'edit' && !preview && (!editor.scope || editor.scope === 'all') &&
      Number.isFinite(d.start) && unmapped(entry,d).map(key =>
        <label key={key}>原 {key} 的改期无法匹配新规则
          <select required value={editor.detached?.[key] ?? ''} onChange={e => update({...editor,detached:{
            ...editor.detached,[key]:e.target.value as 'keep'|'cancel'}})}>
            <option value="">请选择处理方式</option><option value="keep">保留为独立事件</option><option value="cancel">取消</option>
          </select>
        </label>)}
    {entry?.exceptions && <p>已有例外 {Object.keys(entry.exceptions).map(k => k+' '+(entry.exceptions![k]?'改期':'取消')).join('、')}</p>}
    <label>提醒<select value={d.reminder ?? 'off'} onChange={e => patch({reminder:e.target.value==='off'?null:+e.target.value})}>
      <option value="off">无提前提醒</option>{[...new Set([0,5,10,15,30,60,1440,d.reminder ?? 10])].map(n =>
        <option key={n} value={n}>{n?'提前 '+n+' 分钟':'开始时'}</option>)}</select></label>
    <details open={preview || undefined}><summary>更多提醒与通勤</summary>
      <label>当天提醒<input type="time" value={info.clock ?? ''} onChange={e => details({clock:e.target.value})}/></label>
      <p>额外提前提醒（分钟）</p>
      {[5,10,15,30,60,120,1440].map(n => <button key={n} type="button" aria-pressed={info.alarms?.includes(n) ?? false} onClick={() => {
        const set = new Set(info.alarms)
        if (!set.delete(n)) set.add(n)
        details({alarms:[...set]})
      }}>{n}</button>)}
      <label>前后缓冲（分钟）<input type="number" min="0" max="1440" value={info.buffer ?? 0} onChange={e => details({buffer:+e.target.value})}/></label>
    </details>
    <details open={preview && !!info.place || undefined}><summary>地点、备注、关联与隐私</summary>
      <label>关联任务<select value={info.task??''} onChange={e=>{
        const task=tasks.find(t=>t.id===e.target.value)
        details(task?{task:task.id,project:task.project}:{task:undefined})
      }}>
        <option value="">不关联</option>
        {info.task && !tasks.some(t=>t.id===info.task) && <option value={info.task}>{info.task}（原关联）</option>}
        {tasks.map(t=><option key={t.id} value={t.id}>{t.project} · {t.title}</option>)}
      </select></label>
      {Object.entries(strings).map(([k,name]) => <label key={k}>{name}<input value={info[k as keyof typeof strings] ?? ''}
        onChange={e => details({[k]:e.target.value})}/></label>)}
      {Object.entries(flags).map(([k,name]) => <label key={k}><input type="checkbox" checked={!!info[k as keyof typeof flags]}
        onChange={e => details({[k]:e.target.checked})}/>{name}</label>)}
      <label>附件（最多 1 MiB）<input type="file" onChange={async e => {
        const file = e.target.files?.[0]
        if (file) try { details({file:await attachment(file)}) } catch { warn('附件过大或读取失败') }
      }}/></label>
      {info.file && <><button type="button" onClick={() => download(info.file!.name,Uint8Array.from(atob(info.file!.content),c => c.charCodeAt(0)))}>{info.file.name}</button>
        <button type="button" onClick={() => details({file:undefined})}>移除附件</button></>}
    </details>
  </>
}
