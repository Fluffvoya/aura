import { useMemo, useState, useRef, useEffect } from 'react'
import { Temporal } from '@js-temporal/polyfill'
import type { Draft, Entry, Filter, Management, Snapshot } from '../contracts/calendar.ts'
import { agenda } from '../../core/components/calendar.ts'
import { available, expand, holiday, lunar } from '../../core/components/time.ts'
import { addDays, clock, date, dayKey, local, acceptedReminder } from './util.ts'

type Props = {
  day: Date; select: (day: Date) => void; data: Snapshot; today: boolean
  begin: (e?: Entry) => void; create: (d: Draft) => void
  move: (e: Entry, start: number, end: number) => void
  manage: (op: Management) => void; highlight: string
}
const views = ['年','月','周','日','议程']
const letters = '一二三四五六日'
const weekStart = (day: Date) => addDays(day,-((day.getDay()+6)%7))
function dateLabel(day: Date, showHoliday: boolean, showLunar: boolean) {
  const key = dayKey(day)
  const name = showHoliday && holiday(key)?.name
  const l = showLunar && lunar(key)
  return name || (l ? l.lunarDay === 1 ? l.lunarMonCN : l.lunarDayCN : '')
}
function shift(day: Date, months: number) {
  const last = new Date(day.getFullYear(),day.getMonth()+months+1,0)
  return new Date(last.getFullYear(),last.getMonth(),Math.min(day.getDate(),last.getDate()))
}
// Keep a stable lane for an entire overlap group, including chained overlaps.
function lanes(list: ReturnType<typeof agenda>) {
  const ends: number[] = []
  const group = {width:1}
  let active = group
  return list.sort((a,b)=>a.start-b.start || b.end-a.end).map(item => {
    if (ends.every(end => end <= item.start)) { ends.length = 0; active = {width:1} }
    let lane = ends.findIndex(end => end <= item.start)
    if (lane === -1) lane = ends.length
    ends[lane] = item.end
    active.width = ends.length
    return {...item,lane,group:active}
  })
}
const blank: Filter = {text:'',from:'',to:'',calendar:''}
export function Board({day,select,data,today,begin,create,move,manage,highlight}: Props) {
  useEffect(()=>{
    if (highlight) document.querySelector('.entry[aria-current]')?.scrollIntoView({block:'center'})
  },[highlight,+day])
  const [view,set] = useState('月')
  const [filter,search] = useState(blank)
  const [panel,show] = useState('')
  const [holidays,toggleH] = useState(true)
  const [moon,toggleL] = useState(true)
  const [anniversary,toggleA] = useState(true)
  const [minutes,duration] = useState(60)
  const [hours,setHours] = useState(['09:00','18:00'])
  const [drag,dragging] = useState<{item:Entry;resize:boolean}>()
  const mode = today ? '日' : view
  const year = day.getFullYear(), month = day.getMonth()
  const first = new Date(year,month,1)
  const week = weekStart(day), grid = weekStart(first)
  const title = mode === '年' ? year+' 年' : year+' 年 '+(month+1)+' 月'
  const step = (n:number) => select(mode === '年' ? shift(day,12*n) : mode === '月' ? shift(day,n) : addDays(day,mode === '周' ? 7*n : n))
  const range = mode === '年' ? [new Date(year,0,1),new Date(year+1,0,1)] :
    mode === '月' ? [grid,addDays(grid,42)] : mode === '周' ? [week,addDays(week,7)] :
    [day,addDays(day,mode === '议程' ? 31 : 1)]
  const searching = panel === '搜索'
  const from = searching ? filter.from ? date(filter.from) : addDays(day,-31) : range[0]
  const to = searching ? filter.to ? addDays(date(filter.to),1) : addDays(day,366) : range[1]
  const valid = +to > +from && +to-+from < 3660*86400000
  const events = useMemo(() => {
    const visible = data.calendars.filter(c => !c.archived && c.visible).map(c => c.id)
    const query = filter.text.trim().toLowerCase()
    return valid ? expand(data.events,+from,+to).filter(e => visible.includes(e.details?.calendar ?? 'main'))
      .filter(e => {
        const d = e.details
        return (anniversary || !['生日','纪念日'].includes(d?.category ?? '')) && (!searching ||
          ((!filter.calendar || filter.calendar === (d?.calendar ?? 'main')) &&
          [e.title,d?.place,d?.people,d?.notes,d?.tags,d?.project,d?.category,d?.task].join(' ').toLowerCase().includes(query)))
      }) : []
  },[data.events,data.calendars,+from,+to,filter,searching,anniversary,valid])
  const list = searching || mode === '议程' ? events.slice(0,300).map(event => ({event,start:event.start,end:event.end})) :
    agenda(events,+day,+addDays(day,1)).sort((a,b) => Number(b.event.details?.mode === 'allDay')-Number(a.event.details?.mode === 'allDay'))
  const color = (e:Entry) => data.calendars.find(c => c.id === (e.details?.calendar ?? 'main'))?.color
  function cell(d:Date) {
    const key = dayKey(d), items = agenda(events,+d,+addDays(d,1))
    const name = dateLabel(d,holidays,moon)
    return <button key={key} className={d.getMonth() !== month ? 'outside' : ''} aria-pressed={+day === +d}
      aria-label={key+' '+name+'，'+items.length+' 项'} onClick={() => select(d)}
      onDragOver={e => e.preventDefault()} onDrop={() => {
        if (!drag) return
        const item = drag.item
        const start = +new Date(key+'T'+clock(item.start))
        move(item,start,start+item.end-item.start)
        dragging(undefined)
      }}>
      {mode === '周' && <small>{letters[(d.getDay()+6)%7]}</small>}
      <span>{d.getDate()}{items.length > 0 && <sup>{items.length}</sup>}</span>
      <small>{name || ' '}</small>
    </button>
  }
  const slots = panel === '空闲' && hours[0] && hours[1] ? available(data.events,data.calendars,
    +new Date(dayKey(day)+'T'+hours[0]),+new Date(dayKey(day)+'T'+hours[1]),minutes) : []
  const timeGrid = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (timeGrid.current) timeGrid.current.scrollTop = Math.max(0,(list.length ? new Date(list[0].start).getHours()-1 : 7)*40)
  },[mode,+day,searching])
  return <>
    {!today && <>
      <div className="switch">{views.map(v => <button key={v} aria-pressed={view===v} onClick={() => {set(v);show('')}}>{v}</button>)}</div>
      <div className="row period"><h2>{title}</h2>
        <button onClick={() => select(addDays(new Date(),0))}>今天</button>
        <button aria-label="上一期" onClick={() => step(-1)}>‹</button><button aria-label="下一期" onClick={() => step(1)}>›</button>
      </div>
      <div className="bar">
        <label className="picker">跳转日期<input type="date" aria-label="跳转日期" value={dayKey(day)}
          onChange={e => {if(e.target.value) select(date(e.target.value))}}/></label>
        {['搜索','空闲','图层'].map(v => <button key={v} aria-pressed={panel===v} onClick={() => show(panel === v ? '' : v)}>{v}</button>)}
      </div>
    </>}
    {panel === '图层' && <section>
      <label><input type="checkbox" checked={holidays} onChange={() => toggleH(!holidays)}/>中国节假日与调班</label>
      <label><input type="checkbox" checked={moon} onChange={() => toggleL(!moon)}/>农历</label>
      <label><input type="checkbox" checked={anniversary} onChange={() => toggleA(!anniversary)}/>生日和纪念日</label>
      <p>中国大陆 · chinese-days 2.0.0 · 2004–2026 年</p>
    </section>}
    {holidays && (year < 2004 || year > 2026) && <p>本年无节假日数据，仅按星期判断工作日。</p>}
    {searching && <section>
      <label>搜索日程<input type="search" placeholder="标题、地点、参与人、标签、项目…" value={filter.text} onChange={e => search({...filter,text:e.target.value})}/></label>
      <label>日历集<select value={filter.calendar} onChange={e => search({...filter,calendar:e.target.value})}>
        <option value="">全部可见日历</option>{data.calendars.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <div className="pair">{(['from','to'] as const).map(k => <label key={k}>{k==='from'?'从':'至'}
        <input type="date" value={filter[k]} onChange={e => search({...filter,[k]:e.target.value})}/></label>)}</div>
      <p>{valid ? dayKey(from)+' 至 '+dayKey(addDays(to,-1))+' · '+events.length+' 项' : '请选择十年以内的有效范围'}</p>
      <button onClick={() => manage({type:'filter',filters:[filter,...data.filters].slice(0,12)})}>保存筛选</button>
      <button onClick={() => search(blank)}>重置</button>
      {data.filters.map((f,i) => <div key={i}><button onClick={() => search(f)}>{f.text || '筛选 '+(i+1)} {f.from} {f.to}</button>
        <button onClick={() => manage({type:'filter',filters:data.filters.filter((_,n)=>i!==n)})}>移除</button></div>)}
    </section>}
    {panel === '空闲' && <section>
      <h2>{dayKey(day)} · 可安排时间</h2>
      <div className="pair">{hours.map((h,i) => <label key={i}>{i?'结束':'开始'}<input type="time" value={h}
        onChange={e => setHours(hours.map((v,n) => i===n ? e.target.value : v))}/></label>)}</div>
      <label>时长<select value={minutes} onChange={e => duration(+e.target.value)}>{[15,30,45,60,90,120].map(n => <option key={n} value={n}>{n} 分钟</option>)}</select></label>
      <p>已扣除忙时与通勤缓冲。未检查 {data.calendars.filter(c => !c.busy || c.archived).map(c => c.name).join('、') || '无'}</p>
      {!slots.length && <p>没有合适的时段，请缩短时长或扩大范围。</p>}
      {slots.map(slot => <button key={slot.start} onClick={() => create({...slot,title:'',zone:data.calendars[0].zone,reminder:10})}>{clock(slot.start)} – {clock(slot.end)}</button>)}
    </section>}
    {!searching && mode === '年' && <div className="year">{Array.from({length:12},(_,i) =>
      <button key={i} onClick={() => {select(new Date(year,i,1));set('月')}}>{i+1} 月<small>{agenda(events,+new Date(year,i,1),+new Date(year,i+1,1)).length} 项</small></button>)}</div>}
    {!searching && (mode === '月' || mode === '周') && <div className="grid">
      {mode === '月' && letters.split('').map(x => <small key={x}>{x}</small>)}
      {Array.from({length:mode === '月'?42:7},(_,i) => cell(addDays(mode === '月'?grid:week,i)))}
    </div>}
    {!searching && <div className="row"><h2>{day.getMonth()+1} 月 {day.getDate()} 日 · 周{letters[(day.getDay()+6)%7]}</h2>
      <small>第 {Temporal.PlainDate.from(dayKey(day)).weekOfYear} 周 · {dateLabel(day,holidays,moon)}</small></div>}
    {!searching && (mode === '日' || mode === '周') && !today && <div ref={timeGrid} className="timeline">
      <div className="axis">{Array.from({length:24},(_,i) => <div className="hour" key={i}>{i}:00</div>)}</div>
      {Array.from({length:mode === '周' ? 7 : 1},(_,i) => {
        const column = mode === '周' ? addDays(week,i) : day
        const clipped = agenda(events,+column,+addDays(column,1))
        return <div className="column" key={i}>
          {Array.from({length:24},(_,h) => <div key={h} className="hour" onDragOver={e => e.preventDefault()} onDrop={() => {
            if (!drag) return
            const slot = new Date(column); slot.setHours(h)
            const e = drag.item
            if (drag.resize) { if (+slot > e.start) move(e,e.start,+slot) }
            else move(e,+slot,+slot+e.end-e.start)
            dragging(undefined)
          }}/>)}
          {lanes(clipped).map(({event:e,start,end,lane,group}) => {
            const width = 100/group.width
            return <button key={e.id+(e.occurrence ?? '')} draggable onDragStart={() => dragging({item:e,resize:false})}
              aria-label={dayKey(column)+' '+clock(start)+' '+e.title}
              onClick={() => {select(column);begin(e)}} style={{top:(start-Number(column))/3600000*40,height:Math.max(20,(end-start)/3600000*40),
                left:width*lane+'%',width:width+'%',borderLeft:'4px solid '+color(e)}}>
              {mode==='日' && clock(start)} {e.title}<span draggable onDragStart={ev => {ev.stopPropagation();dragging({item:e,resize:true})}}>↕</span></button>
          })}
        </div>
      })}
    </div>}
    {mode === '议程' && !searching && <p>从选中日期起 31 天</p>}
    {!list.length && <section className="empty"><div aria-hidden="true">☼</div><h2>{searching?'没有匹配的日程':'暂无安排'}</h2></section>}
    {list.map(({event:e,start,end}) => {
      const delivery = data.deliveries[e.occurrence ? e.id+':'+e.occurrence+':0' : e.id]
      const clash = !e.details?.free && list.some(x => x.event !== e && !x.event.details?.free && x.start < end && x.end > start)
      return <button key={e.id+(e.occurrence ?? '')} className="entry" aria-current={highlight === e.id || undefined}
        draggable onDragStart={() => dragging({item:e,resize:false})} onClick={() => begin(e)}>
        <span>{(searching || mode === '议程') && <small>{local(start).slice(0,10)}</small>}
          {e.details?.mode === 'allDay' ? '全天' : <>{clock(start)}<small>{end === +addDays(day,1) ? '24:00' : clock(end)}</small></>}</span>
        <span style={{borderColor:color(e)}}>{e.title}<small>{e.rule && '重复 · '}{e.details?.tentative && '暂定 · '}
          {clash && '⚠ 冲突 · '}{start > e.start && '承接前日 · '}{end < e.end && '延续至次日 · '}{e.details?.place}
          {delivery && (delivery.state === 'accepted' ? ' '+acceptedReminder : delivery.state === 'denied' ? ' 仅应用内可见' : ' 查看提醒')}</small></span>›
      </button>
    })}
    {events.length > 300 && (mode === '议程' || searching) && <p>显示前 300 项，请缩小查询范围。</p>}
    <button className="primary add" onClick={() => begin()}>＋ 新建日程</button>
  </>
}
