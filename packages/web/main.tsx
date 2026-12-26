import {ask} from './controls.tsx'
import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'

import { fields as clean } from '../../core/components/calendar.ts'
import { eveningPlans, propose } from '../../core/components/dialogue.ts'
import { afternoon, blocks } from '../../core/components/planning.ts'
import type { Action } from '../contracts/assistant.ts'
const ModelSettings=lazy(async()=>({default:(await import('./modelSettings.tsx')).ModelSettings}))
const AssistantPage = lazy(async()=>({default:(await import('./assistant.tsx')).AssistantPage}))
const Board = lazy(async()=>({default:(await import('./board.tsx')).Board}))
const Tools = lazy(async () => ({default:(await import('./tools.tsx')).Tools}))
import { EventFields } from './editor.tsx'
import { addDays, dayKey, local, android, haptic, acceptedReminder, reminderStatus, sendReminderRequest } from './util.ts'
import { instant, expand, DAY } from '../../core/components/time.ts'
import type { AuraBridge, Change, Editor, Draft, Management, Entry, Preview, Profile, Snapshot } from '../contracts/calendar.ts'
const Companion=lazy(async()=>({default:(await import('./companion.tsx')).Companion}))
import { restedSinceChat } from '../../core/components/mind.ts'
import { dueAlarms, dueTasks } from '../../core/components/chat.ts'
const Notices=lazy(async()=>({default:(await import('./chatTools.tsx')).Notices}))
import type { Turn } from '../contracts/mind.ts'
import { Icon } from './presence.tsx'
import type { MindAction } from '../contracts/mind.ts'
import './style.css'
import './aura.css'
import './motion.css'
import { usePullMenu } from './usePullMenu.ts'

const labels = { pending: '提醒待登记', accepted: acceptedReminder, denied: '仅应用内可见', expired: '提醒时间已过', failed: '提醒登记失败', deferred: '等待空余名额', due: '提醒已到时' }
const errors: Record<string, string> = {
  password:'原口令错误或旧记录已损坏。',
  cancelled:'已停止生成，这一轮未保存。',
  nameExists:'已有一个称呼。',
  cycle:'任务之间存在循环依赖，请调整前置任务。',
  conflict:'回收站已有相同来源的日程，请先恢复。',detached:'请先选择无法匹配的例外如何处理。',invalid:'请检查各项输入。',denied:'日历不可写，或会话已锁定。',range:'日期或文件超出可处理范围。',
  rule:'请检查重复次数、日期和星期。',backup:'备份校验失败，原数据未变。',
  stale: '数据或权限已变化，或预览已过期。请核对后重新预览。',
  pastAlarm:'这张卡片的时间已经过去，请重新告诉我日期和时间。',
  time: '结束时间须晚于开始时间，请检查日期和时间。',
  title: '请填写日程标题。', zone: '请检查设备时区。'
}

const primary = {chat:'对话', toolbox:'工具'}
const utilities = {today:'今天', assistant:'项目与资料', calendar:'日历', plan:'安排时间', reminders:'提醒', records:'操作记录', tools:'管理与备份'}
const descriptions = {today:'待办、简报与今天的安排',assistant:'收件箱、任务、追踪与周报',calendar:'查看日程、查找空闲时间',plan:'用文字创建或调整日程',reminders:'查看提醒和登记状态',records:'查看日程操作回执',tools:'日历集、文件交换与工具数据备份'}
const routes = {...primary,...utilities}
type Route = keyof typeof routes

function useScreenMotion(screen: Route | 'settings' | 'editor') {
  const root = useRef<HTMLElement>(null)
  const previous = useRef(screen)
  useLayoutEffect(() => {
    const from = previous.current
    previous.current = screen
    if (from === screen || !root.current) return
    root.current.parentElement?.scrollTo(0, 0)
    if (from==='chat' || root.current.parentElement?.hasAttribute('data-swiping')) return
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const level = (key: typeof screen) => {
      switch (key) {
        case 'chat': return 0
        case 'settings': return 1
        case 'toolbox': return 2
        case 'editor': return 4
        default: return 3
      }
    }
    const start = level(screen) < level(from) ? 'translateX(-18px)' : 'translateX(26px)'
    const panels = root.current.querySelectorAll(':scope > .menu-pages')
    const animations = Array.from(panels, panel => panel.animate(
      [{opacity:0, transform:start}, {opacity:1, transform:'none'}],
      {duration:280, easing:'cubic-bezier(.2,0,0,1)'}
    ))
    return () => animations.forEach(animation => animation.cancel())
  }, [screen])
  return root
}

export function Aura({ profile, switchTo, bridge, legacy }: {
  profile: Profile; switchTo: (p: Profile,password?:string) => Promise<void>; bridge: AuraBridge; legacy:('A'|'B')[]
}) {
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [highlight, focus] = useState('')
  const [text,say] = useState('')
  const [plans,offer] = useState<Draft[]>([])
  const [windowHours,hours] = useState(['18:00','22:00'])
  const [lastPair,pair] = useState('')
  const [clarify,choices]=useState<{title:string;select:()=>void}[]>([])
  const [matches,results] = useState<Entry[]>([])
  const [route, navigate] = useState<Route>('chat')
  useEffect(()=>{
    document.title = 'Aura · '+routes[route]
    return ()=>{ document.title='Aura' }
  },[route])
  const [saved, mark] = useState('')
  const draftKey = useRef<string>(crypto.randomUUID())
  const writes = useRef(0)
  const generation=useRef<AbortController|null>(null)
  const [partial,stream]=useState<string>()
  function stop() {
    generation.current?.abort()
  }
  useEffect(()=>{
    function visibility() {
      if (document.hidden) stop()
    }
    document.addEventListener('visibilitychange',visibility)
    return ()=>{
      document.removeEventListener('visibilitychange',visibility)
      stop()
    }
  },[])
  function go(to: Route, chatSettings=false) {
    stop()
    configure(to==='chat' && chatSettings)
    notify('')
    warn('')
    focus('')
    choices([])
    navigate(to)
    if (to === 'today') select(addDays(new Date(),0))
    history.replaceState(null, '', '#' + to)
  }
  function update(change: Editor) {
    edit(change)
    const version = ++writes.current
    mark('正在保存草稿…')
    void bridge.saveDraft({ key: draftKey.current, change }).then(
      () => { if (version === writes.current) mark('草稿已加密保存') },
      () => { if (version === writes.current) mark('草稿未保存，请检查日程版本') })
  }
  const [data, setData] = useState<Snapshot>()
  useEffect(()=>{choices([])},[data?.seq,data?.assistant.version])
  const [day, select] = useState(() => addDays(new Date(), 0))
  const [draft, edit] = useState<Editor>()
  const [preview, show] = useState<Preview>()
  const [busy, setBusy] = useState(false)
  const [error, warn] = useState('')
  const [notice, notify] = useState('')
  const [settings, configure] = useState(false)
  const [status, setStatus] = useState(reminderStatus)
  const [,importance,exact] = status.split('/')
  useEffect(()=>{
    if (!android || profile !== 'local' || !data) return
    const pending:Record<string,number> = {}
    const due:Record<string,boolean> = {}
    if (data.allowed && !data.toolsPaused) {
      for (const d of Object.values(data.deliveries)) {
        if (!d.token || d.muted) continue
        if (d.state==='accepted' && d.at) pending[d.token]=d.at
        if (d.state==='due') due[d.token]=true
      }
    }
    sendReminderRequest({action:'sync',pending,due})
  },[data,profile])
  useEffect(()=>{
    if (!android) return
    setStatus(reminderStatus)
    function receive(event:Event) {
      const message = (event as CustomEvent<string>).detail
      if (message.startsWith('status/')) setStatus(message)
      if (!message.startsWith('alarm/')) return
      if (draft || busy || profile!=='local') {
        warn('请先完成当前操作，再从本地档案的提醒中查看。')
        return
      }
      void perform(async()=>{
        await refresh()
        const item = await bridge.resolveNotification(message.slice(6))
        go('calendar')
        if (!item) return warn('提醒已失效。')
        select(addDays(new Date(item.start),0))
        focus(item.id)
      })
    }
    window.addEventListener('aura-reminder',receive)
    return ()=>window.removeEventListener('aura-reminder',receive)
  },[bridge,profile,draft,busy])
  const menuOpen=settings || route!=='chat' || !!draft
  const menu=usePullMenu({open:menuOpen,disabled:busy || !!draft,
    page:settings?'settings':route==='toolbox'?'toolbox':'detail',
    switchPage:page=>{haptic('select'); go(page==='settings'?'chat':'toolbox',page==='settings')},
    show:()=>configure(true),hide:()=>go('chat')})
  useEffect(() => {
    function back(event: Event) {
      const dialog=document.querySelector('dialog[open]')
      if (dialog) {
        event.preventDefault()
        dialog.dispatchEvent(new Event('cancel',{cancelable:true}))
        return
      }
      if (!menuOpen) return
      event.preventDefault()
      if (busy) return
      if (preview) {
        show(undefined)
        return
      }
      if (draft) {
        // Check the queued write before leaving a draft that may have changed in another window.
        void perform(async()=>{
          const snapshot=await bridge.read()
          if (snapshot.recovery?.key!==draftKey.current ||
              JSON.stringify(snapshot.recovery.change)!==JSON.stringify(draft)) {
            warn('未能确认草稿已保存，请检查内容后重试。')
            return
          }
          setData(snapshot)
          reset()
          notify('草稿已保留，可从工具页继续编辑。')
        })
        return
      }
      if (settings || route==='toolbox') menu.close()
      else go('toolbox')
    }
    window.addEventListener('aura-back', back)
    return () => window.removeEventListener('aura-back', back)
  }, [settings, route, menuOpen, busy, preview, draft, bridge])
  useEffect(() => {
    if (!data || draft?.action !== 'edit') return
    const current = data.events.find(e => e.id === draft.id)
    if (!current) {
      reset()
      warn('这项日程已取消。')
    } else if (current.revision !== draft.revision) {
      show(undefined)
      warn('另一入口已修改这项日程，请核对最新版本。')
    }
  }, [data, draft])
  useEffect(() => {
    if (route === 'today' && !draft && data && dayKey(day) !== dayKey(new Date())) {
      select(addDays(new Date(), 0))
    }
  }, [route, draft, data, day])
  const chatReady=useRef(false)
  async function refresh() {
    await bridge.reconcile({allowGreeting:chatReady.current && !document.hidden})
    setData(await bridge.read())
  }
  async function perform(fn: () => Promise<void>) {
    if (busy) return
    setBusy(true)
    warn('')
    try { await fn() }
    catch (e) {
      const code = e instanceof Error ? e.message : ''
      warn(errors[code] ?? '无法访问本地数据，请重试。')
      if (code === 'stale') {
        show(undefined)
        setData(await bridge.read().catch(() => undefined))
      }
    } finally { setBusy(false) }
  }
  useEffect(() => {
    const reload = () => { void refresh().catch(() => warn('本地数据读取失败，请重试。')) }
    const target = location.hash.match(/^#alarm\/([0-9a-f-]{36})$/)?.[1]
    const page = location.hash.slice(1)
    const initial=target?'calendar':Object.hasOwn(routes,page)?page as Route:'chat'
    go(initial)
    void bridge.reconcile({allowGreeting:false}).then(() => bridge.read()).then(async snapshot => {
      setData(snapshot)
      if (target) {
        const event = await bridge.resolveNotification(target)
        if (event) {
          select(addDays(new Date(event.start), 0))
          focus(event.id)
        } else warn('提醒已失效或不属于当前档案。')
      }
      if (snapshot.recovery && initial==='calendar' && !target) {
        draftKey.current = snapshot.recovery.key
        edit(snapshot.recovery.change)
        mark('已恢复草稿，请重新预览')
      }
    }).catch(() => warn('本地数据读取失败，请重试。'))
    const timer = window.setInterval(reload, 30000)
    const changes = new BroadcastChannel('aura-' + profile)
    changes.onmessage = e=>{
      if (e.data==='mind') stop()
      reload()
    }
    window.addEventListener('focus', reload)
    return () => { window.removeEventListener('focus', reload); clearInterval(timer); changes.close() }
  }, [bridge])

  useEffect(()=>{
    if (data?.toolsPaused) return
    const due = data?.assistant.watches.find(w=>w.enabled && w.next<=Date.now())
    if (due) check(due.id,true)
  },[data?.assistant,data?.toolsPaused])

  useEffect(()=>{
    if (!data || data.toolsPaused) return
    const now=Date.now()
    // Wake at the next deadline as well as reconciling every 30 seconds.
    const next=Object.values(data.deliveries).reduce((t,d)=>d.at&&d.at>now&&d.at<t?d.at:t,Infinity)
    const timer=next-now<=60000?window.setTimeout(()=>void refresh().catch(()=>warn('提醒检查失败')),next-now):undefined
    if (data.allowed && data.desktop && typeof Notification!=='undefined' && Notification.permission==='granted') {
      for (const {id,at} of dueAlarms(data,now)) {
        if (now-at>60000||data.deliveries[id].notified) continue
        void bridge.claimAlarm(id,at).then(ok=>{
          if (!ok) return
          const notification=new Notification('Aura · 日程提醒',{body:'有一项提醒到时间了，打开对话查看。'})
          notification.onclick=()=>{window.focus();go('chat');notification.close()}
        }).catch(()=>warn('浏览器通知未能显示，请在对话中查看提醒。'))
      }
    }
    return ()=>window.clearTimeout(timer)
  },[bridge,data])
  function check(id:string,scheduled=false) {
    const run=()=>bridge.check(id,scheduled)
    const request=navigator.locks
      ? navigator.locks.request('aura-watch-'+profile+'-'+id, {ifAvailable:true}, lock=>lock?run():Promise.resolve(false))
      : run()
    void request.then(async changed=>{
      if (!changed) return
      const channel=new BroadcastChannel('aura-'+profile)
      channel.postMessage('watch')
      channel.close()
      setData(await bridge.read())
    })
      .catch(()=>warn('检查中断，请刷新后重试。'))
  }
  async function refreshMind() {
    const channel=new BroadcastChannel('aura-'+profile)
    channel.postMessage('mind')
    channel.close()
    setData(await bridge.read())
  }
  const [composing,setComposing]=useState(false)
  // Timers and focus callbacks outlive a single route. Only let the active
  // chat spend a check-in opportunity, including on the first foreground read.
  const available=!!data?.model?.contextual && data.model.enabled && data.model.memory &&
    !composing && !busy && !draft && !settings && route==='chat'
  useEffect(()=>{
    chatReady.current=available
    if (!available) return
    const resume=()=>{
      if (!document.hidden && restedSinceChat(data.mind,Date.now()))
        void refresh().catch(()=>warn('本地数据读取失败，请重试。'))
    }
    resume()
    document.addEventListener('visibilitychange',resume)
    return ()=>{
      chatReady.current=false
      document.removeEventListener('visibilitychange',resume)
    }
  },[available,bridge])
  const pending=data?.mind.prompt
  useEffect(()=>{
    if (!available || !pending || pending.text || pending.attempted) return
    const controller=new AbortController()
    const start=()=>{
      if (document.hidden || controller.signal.aborted) return
      void bridge.followUp(data.mind.version,controller.signal).then(()=>{
        if (!controller.signal.aborted) return refreshMind()
      }).catch(()=>{/* An unsolicited greeting can be skipped. */})
    }
    const visibility=()=>{
      if (document.hidden) controller.abort()
      else start()
    }
    document.addEventListener('visibilitychange',visibility)
    start()
    return ()=>{controller.abort();document.removeEventListener('visibilitychange',visibility)}
  },[available,pending?.at,pending?.text,data?.mind.version])
  function converse(action:MindAction,done?:()=>void) {
    if (!data) return
    if (action.type==='say' && !data.model?.enabled) {configure(true);return}
    void perform(async()=>{
      const remote=action.type==='say' && data.model?.enabled
      if (remote && document.hidden) throw Error('cancelled')
      const controller=remote?new AbortController():null
      generation.current=controller
      if (controller) stream('')
      try {
        await bridge.converse(action,data.mind.version,controller?{
          signal:controller.signal,progress:value=>{if (!controller.signal.aborted) stream(value)}
        }:undefined)
        // Keep the submitted text visible until the saved turn replaces the
        // streaming draft. Clearing it early shifts a reader's scroll position.
        await refreshMind().finally(done)
      } catch (e) {
        if (action.type!=='say' || (e instanceof Error && Object.hasOwn(errors,e.message))) throw e
        const {modelFailure}=await import('../../core/runtime/model.ts')
        warn(modelFailure(e))
      } finally {
        stream(undefined)
        generation.current=null
      }
    })
  }
  function saveTool(turn:Turn) {
    const tool=turn.tool
    if (!data || !tool || turn.resolution) return
    void perform(async()=>{
      if (tool.kind==='task') await bridge.confirmTask(turn.id,data.mind.version)
      else if (tool.kind==='schedule') {
        const p=await bridge.prepare({action:'create',draft:tool.draft},turn.id)
        if (p.conflicts.length&&!await ask('时间冲突，仍要保存吗？\n'+p.conflicts.map(e=>
          local(e.start).replace('T',' ')+' '+(e.details?.private?'私密日程':e.title)).join('\n'))) return
        await bridge.commit({operationId:p.operationId,previewId:p.previewId})
        await bridge.reconcile({allowGreeting:false})
      }
      haptic('confirm')
      await refreshMind()
    })
  }
  function assist(action:Action,done?:()=>void) {
    if (!data) return
    void perform(async()=>{
      await bridge.assist(action,data.assistant.version)
      done?.()
      const channel = new BroadcastChannel('aura-'+profile)
      channel.postMessage('assistant')
      channel.close()
      setData(await bridge.read())
      notify('助理已更新')
    })
  }
  function reset() {
    writes.current++
    mark('')
    edit(undefined)
    show(undefined)
    warn('')
    notify('')
    configure(false)
  }
  function manage(command:Management) {
    if (!data) return
    void perform(async () => {
      await bridge.manage(command,data.seq)
      const channel = new BroadcastChannel('aura-' + profile)
      channel.postMessage(data.seq+1)
      channel.close()
      await refresh()
      notify(command.type==='undo'?'已撤销':'已更新')
    })
  }
  function create(draft:Draft) {
    reset()
    draftKey.current = crypto.randomUUID()
    update({action:'create',draft})
  }
  function begin(event?: Entry) {
    reset()
    draftKey.current = crypto.randomUUID()
    const start = +day === +addDays(new Date(), 0)
      ? Math.ceil((Date.now()+600_000)/3600_000)*3600_000
      : +new Date(dayKey(day)+'T09:00')
    if (!event) {
      const c = data?.calendars.find(c => c.visible && !c.archived && !c.readOnly)
      const z = c?.zone ?? zone
      const when = instant(local(start),z)
      update({action:'create',draft:{title:'',start:when,end:when+3600000,zone:z,reminder:c ? c.reminder : 10,details:{calendar:c?.id ?? 'main'}}})
    }
    else {
      const {id,revision,occurrence} = event
      update({action:'edit',id,revision,draft:clean(event),...(occurrence?{key:occurrence,scope:'one'}:{})})
    }
  }
  function openMatch(event:Entry) {
    begin(event)
    if (text.trim().startsWith('取消') && !event.rule)
      prepare({action:'remove',id:event.id,revision:event.revision})
  }
  function move(e:Entry,start:number,end:number) {
    draftKey.current = crypto.randomUUID()
    update({action:'edit',id:e.id,revision:e.revision,draft:{...clean(e),start,end},
      ...(e.occurrence?{key:e.occurrence,scope:'one'}:{})})
  }
  function prepare(change: Change) {
    void perform(async () => show(await bridge.prepare(change)))
  }
  function confirm(p: Preview) {
    void perform(async () => {
      const { operationId, previewId, change } = p
      const receipt = await bridge.commit({ operationId, previewId }, draftKey.current)
        .catch(async error => {
          const found = await bridge.receipt(operationId)
          if (!found || found.previewId !== previewId) throw error
          return found
        })
      const channel = new BroadcastChannel('aura-' + profile)
      channel.postMessage(receipt.seq)
      channel.close()
      if (change.action === 'create' && change.draft.rule?.frequency === 'dates') pair(receipt.id)
      if (route==='plan') {
        say('')
        results([])
        choices([])
        offer([])
      } else go('calendar')
      reset()
      if (change.action !== 'remove') select(addDays(new Date(change.draft.start), 0))
      haptic('confirm')
      notify((change.action === 'remove' ? '已取消日程' : '已保存') + ' · 回执 #' + receipt.seq)
      setData(await bridge.read())
      await refresh()
    })
  }

  const removing = preview?.change.action === 'remove'
  const fields = preview
    ? preview.change.action === 'remove' ? preview.original : preview.change.draft
    : draft?.draft
  const due=data && (route==='toolbox' || menu.preview==='toolbox')?dueTasks(data,Date.now()):[]
  const core=route==='chat'
  const utility=Object.hasOwn(utilities,route)
  const root = useScreenMotion(draft ? 'editor' : settings ? 'settings' : route)
  return <div ref={menu.shell}>
    <main className="home" inert={menuOpen}>
      <header><strong><Icon name="star"/>Aura</strong>
        {profile!=='local' && <span>旧版记录</span>}
        <button aria-label="导航与档案设置" aria-expanded={menuOpen}
          onClick={()=>configure(true)} disabled={busy}><span>•••</span></button>
      </header>
      {core && !settings && error && <aside role="alert">{error}</aside>}
      {data && <div className="companion-page"><Suspense fallback={<p>正在打开对话…</p>}><Companion onComposing={setComposing} data={data} save={saveTool} notices={<Notices data={data} busy={busy} manage={manage}/>} partial={partial} stop={stop} act={converse} busy={busy}/></Suspense></div>}
    </main>
    {menuOpen && <div ref={menu.layer} className="menu-layer">
    <main ref={root} className={draft||utility?'workspace':'home'}>
    <header><strong><Icon name="star"/>Aura</strong>
      {!draft && <nav aria-label="设置导航">{(Object.keys(primary) as (keyof typeof primary)[]).map(key=>
        <button key={key} aria-current={route===key || (key==='toolbox'&&utility)?'page':undefined}
          onClick={()=>{if (route!==key) {haptic('select'); go(key,key==='chat')}}}><Icon name={key}/>{primary[key]}</button>)}</nav>}
      {profile!=='local' && <span>旧版记录</span>}
      {!draft && <button aria-label="关闭设置" onClick={menu.close} disabled={busy}><span>×</span></button>}
    </header>
    <div className="menu-pages">
    {(settings || menu.preview==='settings') && <div className={settings?'menu-page settings-page':'peek'} inert={!settings}>
    {data && !draft && <div className="space">
      <Suspense fallback={<p>正在打开模型设置…</p>}>
        <ModelSettings bridge={bridge} model={data.model} version={data.mind.version} refresh={refreshMind}/>
      </Suspense>
      <button disabled={busy || !data.mind.turns.length} onClick={async()=>{
        if (await ask('永久清除当前档案的全部对话和相关本地记录？工具数据将保留。')) converse({type:'clear'})
      }}>清除对话记录</button>
      {profile==='local' && !!legacy.length && <details><summary>打开旧版记录</summary>
        <p>旧版记录独立保存。切到后台会重新锁定旧记录并返回当前对话。</p>
        {legacy.map((id,index)=><form key={id} onSubmit={e=>{
          e.preventDefault()
          const password=String(new FormData(e.currentTarget).get('password'))
          e.currentTarget.reset()
          void perform(async()=>switchTo(id,password))
        }}>
          <label>{legacy.length>1?'旧记录 '+(index+1)+' 的口令':'原口令'}<input name="password" type="password" required autoComplete="current-password"/></label>
          <button disabled={busy}>打开旧记录</button>
        </form>)}
      </details>}
      {profile!=='local' && <button disabled={busy} onClick={()=>void perform(()=>switchTo('local'))}>锁定旧记录并返回</button>}
    </div>}
    <section>
      <h2>本地与提醒</h2>
      {!android && <label>模拟平台<select value={data?.platform ?? 'Android'} disabled={busy || !data}
        onChange={e => { const value = e.target.value === 'iOS' ? 'iOS' : 'Android'
          void perform(async () => { await bridge.platform(value); await refresh() }) }}>
        <option>Android</option><option>iOS</option>
      </select></label>}
      <label><input type="checkbox" checked={!!data?.allowed} disabled={!data || busy}
        onChange={e => {const value = e.target.checked; void perform(async () => {await bridge.permission(value); await refresh()})}}/>{android?'启用日程提醒':'允许模拟通知'}</label>
      {android && profile==='local' && <div className="actions">
        <button onClick={()=>sendReminderRequest({action:'notifications'})}>
          系统通知 · {!status?'检查中':!Number(importance)?'未开启':Number(importance)<4?'请开启横幅':'已开启'}
        </button>
        {exact==='false' && <button onClick={()=>sendReminderRequest({action:'exact'})}>允许准时提醒</button>}
      </div>}
      {!android && typeof Notification!=='undefined' && <label><input type="checkbox" checked={!!data?.desktop && Notification.permission==='granted'}
        disabled={busy||!data||!data.allowed} onChange={e=>{
          const enabled=e.target.checked
          void perform(async()=>{
            if (enabled && await Notification.requestPermission()!=='granted') {
              warn('浏览器未授权通知，仍可在对话页查看提醒。')
              return
            }
            await bridge.desktopNotifications(enabled)
            await refresh()
          })
        }}/> 同时发送浏览器通知（需保持页面运行，后台可能延迟）</label>}
      <p>{profile==='local'?(android?'能打开此应用的人可以查看聊天记录。':'使用此浏览器的人可以直接查看聊天记录。'):'当前打开的是旧版加密记录。'}
        {android ? (profile!=='local'?'旧版档案仅支持应用内提醒。':exact==='false'?'未允许准时提醒，系统通知可能延迟。':'横幅和声音由系统通知设置控制。') : '浏览器通知只显示通用提示，关闭页面后无法唤醒。'}</p>
    </section>
    </div>}
    {!draft && utility && data?.toolsPaused && <p>工具自动运行已暂停，可在工具页恢复。</p>}
    {!draft && utility && <div className="crumb">
      <button onClick={()=>go('toolbox')}><Icon name="back"/>工具</button><b>{routes[route]}</b>
    </div>}
    {settings && error && <aside role="alert">{error}</aside>}
    {!draft && (route==='toolbox' || menu.preview==='toolbox') &&
    <div className={route==='toolbox'?'menu-page':'peek'} inert={route!=='toolbox'}>
    <div className="space">
      <h1>工具</h1><p>工具资料与私人对话分开保存。</p>
      {data && <label><input type="checkbox" checked={!data.toolsPaused} disabled={busy} onChange={async e=>{
        const paused=!e.target.checked
        if (paused && !await ask('暂停工具自动运行？将停止自动检查网页、生成周报和登记提醒，保留工具数据。')) return
        void perform(async()=>{
          await bridge.pauseTools(paused)
          const channel=new BroadcastChannel('aura-'+profile)
          channel.postMessage('tools')
          channel.close()
          await refresh()
        })
      }}/> 工具自动运行 · 网页检查、定时周报和日历提醒</label>}
      {!!due.length && <button className="entry" onClick={()=>go('assistant')}>到期或待跟进 · {due.length} 项</button>}
      {data?.recovery && <button className="entry" onClick={()=>{
        if (!data.recovery) return
        draftKey.current=data.recovery.key
        edit(data.recovery.change)
        mark('已恢复草稿，请重新预览')
      }}>继续上次的日程草稿</button>}
      <div className="shelf">{(Object.keys(utilities) as (keyof typeof utilities)[]).map(key=>
        <button key={key} onClick={()=>go(key)}><Icon name={key}/><b>{utilities[key]}</b><small>{descriptions[key]}</small></button>)}</div>
    </div>
    </div>}
    {!draft && !core && <div className="feedback"><span role="status">{notice}</span>
      {data?.undo && <button disabled={busy} onClick={() => manage({type:'undo'})}>撤销日历操作</button>}</div>}
    {!draft && !core && !data?.toolsPaused && data?.assistant.watches.map(w=>{
      const change=w.changes[0]
      if (!w.enabled || !change || w.changes.length<=(w.seen??0) || change.after.date>=change.before.date) return null
      return <aside role="status" key={w.id}>
        报名截止提前 · {change.before.date} → {change.after.date}
        <details><summary>查看依据</summary>{w.url}
          <p>{local(change.before.at)} · {change.before.quote}</p>
          <p>{local(change.after.at)} · {change.after.quote}</p>
        </details>
        <button disabled={busy} onClick={()=>assist({type:'ack',id:w.id})}>标记已读</button>
      </aside>
    })}
    {!draft && data && (route==='assistant'||route==='today') && <Suspense fallback={<p>正在读取助理…</p>}>
      <AssistantPage key={route} today={route==='today'} data={data} assist={assist} check={check} busy={busy}
        begin={begin} create={create} move={move} open={()=>go('assistant')} trial={bridge.trial}/>
    </Suspense>}
    {!draft && route === 'tools' && data && <Suspense fallback={<p>正在载入管理页…</p>}><Tools key={data.seq} data={data} bridge={bridge} manage={manage}/></Suspense>}
    {!draft && route === 'plan' && data && <section>
      <div className="row"><h2>安排时间</h2><button onClick={()=>go('calendar')}>查看日历</button></div>
      {data.history.filter(r=>data.events.some(e=>e.id===r.id && e.details?.task)).slice(0,3).map(r=>{
        const item = data.events.find(e=>e.id===r.id)!
        return <button key={r.operationId} onClick={()=>begin(item)}>回执 #{r.seq} · {item.title} · 当前 {local(item.start)}</button>
      })}
      <details><summary>可以怎么说？</summary>
        <p>试试“明天上午9点改报告一小时”“每周一09:00 例会 共4次”“查找 例会”“取消 例会”。</p>
        <p>关联任务可说“把提交安排到9日下午，留一个小时”。默认使用截止月份，无截止时使用本月。</p>
      <details><summary>下周找两个晚上练车，每次一小时，别连着</summary>
        <div className="pair">{windowHours.map((time,i) => <label key={i}>{i?'晚间结束':'晚间开始'}
          <input type="time" value={time} onChange={e => {hours(windowHours.map((v,k) => k===i?e.target.value:v));offer([])}}/></label>)}</div>
        <button onClick={() => {choices([]);results([]);offer([]);notify('');say('下周找两个晚上练车，每次一小时，别连着')}}>填入示例</button>
        </details>
      </details>
      <form onSubmit={e => {
        e.preventDefault()
        warn('')
        offer([])
        choices([])
        results([])
        notify('')
        const request = text.trim().match(/^把(.+?)安排到(?:(\d{1,2})月)?(\d{1,2})日下午[，,]?留一(?:个)?小时$/)
        if (request) {
          const tasks = data.assistant.tasks.filter(t=>!['完成','取消'].includes(t.status)&&t.title.includes(request[1]))
          const schedule=(task:typeof tasks[number])=>{
            const day=(task.due||dayKey(new Date())).slice(0,7)
            const target=(request[2]?day.slice(0,5)+request[2].padStart(2,'0'):day)+'-'+request[3].padStart(2,'0')
            const entries=blocks(data,task,Date.now()).items.filter(e=>e.end>Date.now())
            const arrange=(entry?:Entry)=>{
              choices([])
              notify('')
              const slot=afternoon(data,task,target,60,Date.now(),entry)
              if (!slot || dayKey(new Date(slot.start))!==target) return warn('当天下午没有可用的一小时，请核对日期。')
              if (entry) move(entry,slot.start,slot.end)
              else create(slot)
            }
            if (entries.length<=1) return arrange(entries[0])
            notify('你想挪动哪一次？')
            choices(entries.map(entry=>({title:entry.title+' · '+local(entry.start).replace('T',' '),select:()=>arrange(entry)})))
          }
          if (!tasks.length) return warn('没找到这项待办，换个名称试试。')
          if (tasks.length===1) return schedule(tasks[0])
          notify('你说的是哪项待办？')
          choices(tasks.map(t=>({title:[t.project,t.title,t.due].filter(Boolean).join(' · '),select:()=>schedule(t)})))
          return
        }
        const ask = text.match(/下周.*?两[个次]?晚上([^，,。]+)/)
        if (ask && windowHours.every(Boolean)) {
          const proposals = eveningPlans(data.events,data.calendars,ask[1],Date.now(),zone,windowHours[0],windowHours[1])
          offer(proposals)
          notify(proposals.length ? '选一组时间再确认。未检查的日历有 '+(data.calendars.filter(c=>!c.busy||c.archived).map(c=>c.name).join('、')||'无') :
            '没有间隔一天以上且开始时间相同的组合，请扩大晚间范围。')
          return
        }
        if (/第二次.*(推迟|延后)半小时/.test(text)) {
          const event = data.events.find(e => e.id===lastPair)
          const second = event && expand([event],event.start,event.start+8*DAY)[1]
          if (second) move(second,second.start+1800000,second.end+1800000)
          else warn('找不到上一组安排，请在日历中选择事件。')
          return
        }
        const query = text.trim().match(/^(查找|取消|改期|修改)\s*(.+)$/)
        if (query) {
          const list = data.events.filter(e => e.title.includes(query[2]))
          if (list.length===1 && query[1]!=='查找') {openMatch(list[0]);return}
          results(list)
          notify(!list.length?'没找到这项日程。':query[1]==='查找'?'找到 '+list.length+' 项日程。':'你指的是哪一项？')
          return
        }
        try {
          const d = propose(text)
          if (d) {create(d);return}
        } catch { /* Keep the request editable when parsing fails. */ }
        begin()
        warn('未识别完整时段，请手动补充后预览。')
      }}>
        <label>告诉 Aura 你的安排<input placeholder="明天上午九点改报告一小时" required value={text} onChange={e => {say(e.target.value);results([]);offer([]);choices([]);notify('')}}/></label>
        <button className="primary">发送</button>
      </form>
      {clarify.map((option,i)=><button className="entry" key={i} onClick={option.select}>{option.title}</button>)}
      {plans.map(d => <button className="entry" key={String(d.start)+d.rule?.include?.[0]} onClick={() => create(d)}>
        {d.title} · {local(d.start).replace('T',' ')} 和 {d.rule?.include?.[0]} 同一时刻，各一小时
      </button>)}
      {matches.map(m => data.events.find(e => e.id===m.id)).map(e => e && <button className="entry" key={e.id} onClick={() => openMatch(e)}>{e.title} · {local(e.start)}</button>)}
    </section>}
    {!draft && route === 'records' && <>
      <h1>操作记录</h1>
      {data && !data.history.length && <section>还没有操作记录</section>}
      {data?.history.map(r => {
        const event = data.events.find(e => e.id === r.id)
        return <button key={r.operationId} disabled={!event} className="entry" onClick={() => begin(event)}>
          <span>#{r.seq}</span><span>{event?.title ?? '日程已取消'}<small>已提交 · 版本 {r.revision}
          {event && ' · 当前版本 ' + event.revision}</small></span>
        </button>
      })}
    </>}
    {!draft && route === 'reminders' && <>
      <h1>日程提醒</h1>
      <p>{data?.platform} · {data?.allowed ? (data.desktop?'已选择浏览器通知，需页面运行并授权':'仅应用内提醒') : '通知权限已关闭'}</p>
      {data && <p>已登记 {Object.values(data.deliveries).filter(d => d.state==='accepted').length} 项 · 已错过 {Object.values(data.deliveries).filter(d => d.state==='expired').length} 项 · 重复日程滚动检查未来 120 天</p>}
      {data && !Object.keys(data.deliveries).length && <section>暂无提醒</section>}
      {data && Object.entries(data.deliveries).sort(([,a],[,b]) => (a.at ?? 0) - (b.at ?? 0)).map(([id,d]) =>
        <div key={id} className="alarm"><button className="entry" disabled={!d.token || busy} onClick={() => void perform(async () => {
          const entry = await bridge.resolveNotification(d.token!)
          if (!entry) { await refresh(); warn('提醒已失效。'); return }
          go('calendar')
          select(addDays(new Date(entry.start),0))
          focus(entry.id)
          await refresh()
        })}>
          <span>有一项提醒<small>{d.at !== null && local(d.at).replace('T',' ')} · {labels[d.state]}{d.muted && ' · 静默'}</small></span>
          {d.token && '定位日程 ›'}
        </button>
        {!android && d.token && <button disabled={busy} onClick={() => {
          history.replaceState(null, '', '#alarm/' + d.token)
          location.reload()
        }}>模拟冷启动</button>}
        <button disabled={busy} onClick={() => manage({type:'alarm',id,minutes:10})}>稍后 10 分钟</button>
        <button disabled={busy} onClick={() => manage({type:'alarm',id,minutes:0})}>关闭本次</button>
        </div>)}
    </>}
    {!data && <p>正在读取本地档案…</p>}
    {!draft && data && (route === 'calendar' || route === 'today') &&
      <Suspense fallback={<p>正在载入日历…</p>}><Board key={route} today={route==='today'} day={day} select={select} data={data} begin={begin} create={create} move={move} manage={manage} highlight={highlight}/></Suspense>}
    {draft && fields && data?.assistant.tasks.filter(t=>t.id===fields.details?.task).map(t=>
      <aside key={t.id}>关联任务 · {t.project} / {t.title}
        {t.due && dayKey(new Date(fields.end-1))>t.due && ' · 时间块超过任务截止日 '+t.due}
      </aside>)}
    {draft && fields && <form onSubmit={e => {
      e.preventDefault()
      if (preview) confirm(preview)
      else prepare(draft)
    }}>
      <h1>{removing ? '取消这项日程？' : preview ? '确认日程' : draft.action === 'edit' ? '编辑日程' : '新建日程'}</h1>
      {draft.action === 'edit' && data?.events.filter(e => e.id === draft.id && e.revision !== draft.revision).map(e =>
        <aside key={e.id}>当前版本 · {e.title} · {local(e.start)} – {local(e.end)}
          <button type="button" onClick={() => begin(e)}>载入当前版本</button>
          <button type="button" onClick={() => update({...draft,revision:e.revision})}>保留草稿重新核对</button>
        </aside>)}
      <fieldset disabled={busy || !!preview}>
        {data && <EventFields tasks={data.assistant.tasks} editor={draft} d={fields} entry={draft.action === 'edit'?data.events.find(e=>e.id===draft.id):undefined}
          calendars={data.calendars} update={update} preview={!!preview}/>}
      </fieldset>
      <p role="status">{saved}</p>
      {preview && fields.rule && !(draft.action === 'edit' && draft.scope === 'one') && <aside>重复日程按未来 90 天检查重叠。单次改期与取消保留原实例日期。</aside>}
      {draft.action === 'edit' && !preview && <button type="button" onClick={() => create({...clean(fields),title:fields.title+' 副本'})}>复制日程</button>}
      {!!preview?.conflicts.length && <aside>⚠ 时间冲突，确认后将保留重叠安排
        {preview.conflicts.map(e => <p key={e.id+(e.occurrence ?? '')}>{e.title} · {local(e.start).replace('T',' ')} – {local(e.end).replace('T',' ')}</p>)}</aside>}
      <div className="row">
        <button type="button" disabled={busy} onClick={() => preview ? show(undefined) : void perform(async () => { await bridge.discard(draftKey.current); setData(await bridge.read()); reset() })}>{preview?'返回调整':'放弃'}</button>
        {draft.action === 'edit' && !preview && <button type="button" disabled={busy} onClick={() =>
          prepare({action:'remove',id:draft.id,revision:draft.revision,...(draft.key?{key:draft.key,scope:draft.scope}:{})})}>取消日程</button>}
        <button className="primary" disabled={busy}>{removing?'确认取消':preview?'确认保存':'预览'}</button>
      </div>
    </form>}
    {!core && error && <aside role="alert">{error} <button disabled={busy} onClick={() => void perform(refresh)}>刷新议程</button></aside>}
    {!android && !core && <footer>本地档案 · {data ? '模拟通知' + (data.allowed ? '已开启' : '未开启') : '正在读取设置'}</footer>}
    </div>
    </main>
    </div>}
  </div>
}
