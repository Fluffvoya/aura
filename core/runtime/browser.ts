import type { AuraBridge, Preview, Profile, Receipt, Snapshot, Recovery, Library } from '../../packages/contracts/calendar.ts'
import { applyChange, exact, validate } from '../components/calendar.ts'

import { defaultCalendar, expand, DAY, onDate } from '../components/time.ts'
import { library, pack, unpack, validateLibrary } from './backup.ts'
import { applyAssistant, deadline, emptyAssistant, recordCheck, watchURL } from '../components/assistant.ts'
import { generateBrief } from '../components/brief.ts'
import { restoreAssistant, textHash } from './assistantBackup.ts'
import {summary,progressCorrection,localRecap} from '../components/continuity.ts'
import { canGreet, greetingCommand, topicCommand, privateMessage } from '../components/conversation.ts'
import { forgetRequest } from '../components/forget.ts'
import { applyMind, appendTurn, prepareTurn, freshMind, greetingBlocked, migrateInitiative, reflect } from '../components/mind.ts'
import type { ModelConfig } from './model.ts'
import { unlock } from './vault.ts'
import { reconcileNotifications, schedule } from './notifications.ts'

type Store = Omit<Snapshot, 'history' | 'undo'> & {
  provider?: ModelConfig
  previous?: Library
  dismissed?: Record<string,number>
  snoozed?: Record<string,number>
  receipts: Record<string, Receipt>
  registrations: Record<string, number>
  policy: number
}

export async function connect(profile: Profile, password: string | undefined, setup = false, now = Date.now): Promise<AuraBridge> {
  if (profile !== 'A' && profile !== 'B' && profile !== 'local') throw Error('denied')
  const vault = await unlock<Store>(profile, password, () => ({
    toolsPaused:false, mind:freshMind(), assistant:emptyAssistant(), seq: 0, events: [], calendars:[defaultCalendar()], filters:[], trash:[], deliveries: {}, receipts: {}, registrations: {}, allowed: true, policy: 0, platform: 'Android'
  }), setup)
  const checking = new Map<string,AbortController>()
  let closed = false
  const requests=new Set<AbortController>()
  async function withRequest<T>(external:AbortSignal|undefined,fn:(signal:AbortSignal)=>Promise<T>) {
    const controller=new AbortController()
    const stop=()=>controller.abort()
    if (closed || external?.aborted) throw Error('cancelled')
    requests.add(controller)
    external?.addEventListener('abort',stop,{once:true})
    try {
      return await fn(controller.signal)
    } finally {
      requests.delete(controller)
      external?.removeEventListener('abort',stop)
    }
  }
  let saving: Promise<void> | undefined
  async function run<T>(mode: 'readonly' | 'readwrite', work: (state: Store) => T) {
    if (closed) throw Error('denied')
    const result = await vault.run(mode, state => {
      if (closed) throw Error('denied')
      state.calendars ??= [defaultCalendar()]
      state.trash ??= []
      state.filters ??= []
      state.toolsPaused ??= false
      state.mind ??= freshMind()
      migrateInitiative(state.mind)
      state.assistant ??= emptyAssistant()
      return work(state)
    })
    if (closed) throw Error('denied')
    return result
  }
  let pending: (Preview & { seq: number; policy: number; turnId?:string }) | undefined

  return {
    desktopNotifications(enabled) {
      return run('readwrite',s=>{
        if (typeof enabled!=='boolean') throw Error('invalid')
        s.desktop=enabled
      })
    },
    claimAlarm(id,at) {
      return run('readwrite',s=>{
        const d=s.deliveries[id]
        if (!s.desktop||!s.allowed||s.toolsPaused||!d||d.notified||d.muted||d.state!=='due'||
            d.at!==at||at>now()||now()-at>60000) return false
        d.notified=true
        return true
      })
    },
    async pauseTools(paused) {
      if (typeof paused!=='boolean') throw Error('invalid')
      await run('readwrite',s=>{
        if (paused===s.toolsPaused) return
        s.toolsPaused=paused
        s.policy++
        s.registrations={}
        s.deliveries={}
        for (const w of s.assistant.watches) w.revision++
        s.assistant.version++
        if (!paused) schedule(s,now())
      })
      if (paused) for (const controller of checking.values()) controller.abort()
    },
    async configureModel(input,version) {
      const config=structuredClone(input)
      const {validateModel}=await import('./model.ts')
      await run('readwrite',s=>{
        if (s.mind.version!==version) throw Error('stale')
        if (config) s.provider=validateModel(config,s.provider)
        else delete s.provider
        delete s.mind.prompt
        s.mind.version++
      })
      for (const request of requests) request.abort()
    },
    async testModel(input,version,external) {
      const draft=structuredClone(input)
      await withRequest(external,async signal=>{
        const {complete,validateModel}=await import('./model.ts')
        const config=await run('readonly',s=>{
          if (s.mind.version!==version) throw Error('stale')
          return validateModel(draft,s.provider)
        })
        await complete(config,[{role:'user',content:'只回复 OK'}],signal)
        signal.throwIfAborted()
      })
    },
    async followUp(version,external) {
      await withRequest(external,async signal=>{
        const {complete,greetingInstructions,skipGreeting}=await import('./model.ts')
        const claim=await run('readwrite',s=>{
          const p=s.mind.prompt, config=s.provider
          const at=now()
          if (!p || p.attempted || version!==s.mind.version || !canGreet(s.mind,at) ||
              !config?.enabled || !config.memory || !config.contextual || signal.aborted) return
          const item=s.mind.memories.find(x=>x.id===p.source)
          if (!item || item.closed || item.paused || item.declined || privateMessage(item.value) || greetingBlocked(s.mind,item)) return
          p.attempted=true
          return {config,value:summary(s.mind,item),id:item.id,instructions:greetingInstructions(s.mind,at,item)}
        })
        if (!claim) return
        const text=await complete(claim.config,[
          {role:'system',content:claim.instructions},
          {role:'user',content:JSON.stringify(claim.value)}
        ],signal)
        if (text.includes(skipGreeting)) return
        await run('readwrite',s=>{
          const p=s.mind.prompt
          if (signal.aborted || version!==s.mind.version || p?.source!==claim.id || !canGreet(s.mind,now())) return
          const item=s.mind.memories.find(x=>x.id===claim.id)
          if (!item) return
          p.text=text
          // Record the evidence date only once the greeting is available.
          // A skip, cancellation or failed request must not consume an update.
          item.greetedThrough=item.at
        })
      })
    },
    async converse(input,version,generation) {
      const action=structuredClone(input)
      const at=now()
      if (action.type==='say') {
        const {m,config,access}=await run('readonly',s=>{
          if (s.mind.version!==version) throw Error('stale')
          if (greetingCommand(action.text) || topicCommand(action.text) || localRecap(s.mind,action.text) || forgetRequest(s.mind,action.text) || progressCorrection(s.mind,action.text,at)) throw Error('modelPrivate')
          if (!s.provider?.enabled) throw Error('modelMissing')
          if (action.local || (!s.provider.contextual && privateMessage(action.text))) throw Error('modelPrivate')
          if (action.context && !s.provider.memory) throw Error('modelScope')
          return {m:s.mind,config:s.provider,access:{desktop:!!s.desktop && typeof Notification!=='undefined' && Notification.permission==='granted',toolsPaused:s.toolsPaused,calendars:s.calendars,allowed:s.allowed}}
        })
        const turn=prepareTurn(m,action,at)
        const [{complete,modelPrompt},{capabilities,chatTools,explicitReminder,parseTool}]=await Promise.all([
          import('./model.ts'),import('./chatTools.ts')
        ])
        const prompt=modelPrompt(m,turn,action.context,config,at,capabilities(access,at,!!config.contextual&&config.memory))
        if (action.context && !prompt.source) throw Error('modelPrivate')
        await withRequest(generation?.signal,async signal=>{
          try {
            const local=explicitReminder(turn.text,access,at)
            const planning=/日程|提醒|待办|任务|安排|会议|闹钟/.test(turn.text)
            const text=await complete(config,prompt.messages,signal,planning?undefined:generation?.progress,chatTools(access))
            turn.reply=text
            const raw=text.replace(/^```(?:json)?\s*/i,'').replace(/\s*```$/,'')
            if (raw.startsWith('{') && /"tool"\s*:/.test(raw)) {
              try {
                const call=JSON.parse(raw)
                if (Object.keys(call).some(k=>k!=='tool'&&k!=='args')) throw Error('invalid')
                const tool=parseTool(call.tool,JSON.stringify(call.args),access,at)
                if (local && tool.kind==='schedule' && (tool.draft.start!==local.draft.start || tool.draft.reminder!==0)) {
                  turn.tool=local
                  turn.reply='我按原话中的时间生成了准点提醒草稿，请核对后再保存。'
                } else {
                  turn.tool=tool
                  turn.reply=tool.kind==='agenda'?'这是本机日历里的安排。':tool.kind==='tasks'?'这是本机的未完成任务。':
                    tool.kind==='task'?'请核对这项待办，确认后我再保存。':'请核对时间和提醒，确认后我再保存到日历。'
                }
              } catch {
                turn.reply='这次没能生成有效的操作，未保存。请核对事项、日期和时间，提醒时间需要在未来。'
              }
            } else if (local) {
              turn.tool=local
              turn.reply='请核对这份本地提醒草稿，确认后我再保存到日历。'
            } else if (/已(经)?(帮你|为你)?(设好|设置|安排好|保存|添加|创建|记下)|到时(候)?我会提醒/.test(text)&&planning) {
              turn.reply='这次没有保存任何内容。请补充具体事项和时间，或在工具页手动添加。'
            }
          } catch (error) {
            if (signal.aborted) throw Error('cancelled')
            throw error
          }
          turn.engine='model'
          turn.reason=config.model
          turn.source=prompt.source
          turn.history=prompt.history
          await run('readwrite',s=>{
            if (signal.aborted) throw Error('cancelled')
            if (s.mind.version!==version) throw Error('stale')
            appendTurn(s.mind,turn,action.context)
            s.mind.version++
          })
        })
        return
      }
      await run('readwrite',s=>{
        if (s.mind.version!==version) throw Error('stale')
        applyMind(s.mind,action,at)
      })
    },
    async assist(input,version) {
      const action = structuredClone(input)
      let hash = ''
      if (action.type==='collect') {
        hash = await textHash(action.text)
      }
      const stopped = await run('readwrite',({assistant:a})=>{
        if (a.version!==version) throw Error('stale')
        const watches = a.watches
        applyAssistant(a,action,now(),hash)
        return watches.filter(w=>!w.enabled || !a.watches.includes(w)).map(w=>w.id)
      })
      for (const id of stopped) checking.get(id)?.abort()
    },
    async trial(input) {
      const url=watchURL(input)
      const {bulletin}=await import('./watch.ts')
      if (closed) throw Error('denied')
      const key=crypto.randomUUID()
      const controller=new AbortController()
      checking.set(key,controller)
      try {
        const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])
        const text=await bulletin(url,signal)
        if (closed || signal.aborted) throw Error('denied')
        return deadline(text,now())
      } finally { checking.delete(key) }
    },
    async check(id,scheduled=false) {
      if (checking.has(id)) return false
      const controller = new AbortController()
      checking.set(id,controller)
      try {
        const {bulletin} = await import('./watch.ts')
        const watch = await run('readonly',s=>scheduled && s.toolsPaused ? undefined : s.assistant.watches.find(w=>w.id===id))
        if (!watch?.enabled || (scheduled && watch.next>now()) || controller.signal.aborted) return false
        const signal = AbortSignal.any([controller.signal,AbortSignal.timeout(12000)])
        const result = await bulletin(watch.url,signal).then(text=>deadline(text,now())).catch(()=>undefined)
        if (closed || controller.signal.aborted) return false
        await run('readwrite',({assistant:a})=>{
          const current = a.watches.find(w=>w.id===id)
          if (!current?.enabled || current.revision!==watch.revision) return
          recordCheck(current,result,now())
          a.version++
        })
        return true
      } finally { checking.delete(id) }
    },
    close() {
      for (const request of requests) request.abort()
      for (const controller of checking.values()) controller.abort()
      closed = true
      pending = undefined
      // Drain already queued draft writes only. No new calls can enter this session.
      if (saving) void saving.then(vault.close, vault.close)
      else vault.close()
    },
    async backup(password) {
      const data = await run('readonly',s=>{
        const calendar=library(s)
        validateLibrary(calendar)
        const assistant=structuredClone(s.assistant)
        for (const w of assistant.watches) { w.enabled=false; w.revision=0 }
        return {...calendar,assistant}
      })
      const payload = await pack(data,profile,password)
      if (closed) throw Error('denied')
      return payload
    },
    async inspect(payload,password) {
      if (closed) throw Error('denied')
      const parsed = await unpack(payload,profile,password)
      if (closed) throw Error('denied')
      if (parsed.assistant) {
        const input=parsed.assistant
        parsed.assistant=await run('readonly',s=>({
          ...restoreAssistant(input,s.assistant),version:s.assistant.version
        }))
      }
      return parsed
    },
    async manage(input,seq) {
      const command = structuredClone(input)
      const exchange = command.type === 'import' ? await import('../components/ics.ts') : undefined
      const restored = command.type === 'backup' ? await unpack(command.payload,profile,command.password) : undefined
      await run('readwrite', s => {
        if (s.seq !== seq) throw Error('stale')
        const previous = library(s)
        switch (command.type) {
          case 'calendars': {
            const ids = new Set(command.calendars.map(c => c.id))
            const missing = s.calendars.filter(c => !ids.has(c.id))
            if (missing.length > 1 || (missing.length && !ids.has(command.merge ?? 'main'))) throw Error('invalid')
            for (const event of [...s.events,...s.trash]) {
              let moved = false
              for (const part of [event,...Object.values(event.exceptions ?? {})]) {
                if (missing.length && part?.details?.calendar === missing[0].id) {
                  part.details.calendar = command.merge ?? 'main'
                  moved = true
                }
              }
              if (moved) event.revision++
            }
            s.calendars = command.calendars
            break
          }
          case 'filter': s.filters = command.filters; break
          case 'restore': {
            if (command.key) {
              const e = s.events.find(e => e.id === command.id)
              if (!e?.exceptions || e.exceptions[command.key] !== null) throw Error('stale')
              delete e.exceptions[command.key]
              e.revision++
              break
            }
            const event = s.trash.find(e => e.id === command.id)
            if (!event) throw Error('stale')
            s.trash = s.trash.filter(e => e.id !== event.id)
            s.events.push({...event,revision:event.revision+1})
            break
          }
          case 'alarm': {
            const d = s.deliveries[command.id]
            if (!d || ![0,5,10,30,60].includes(command.minutes)) throw Error('invalid')
            if (command.minutes) (s.snoozed ??= {})[command.id] = now()+command.minutes*60000
            else (s.dismissed ??= {})[command.id] = d.revision
            break
          }
          case 'undo': {
            if (!s.previous) throw Error('stale')
            const versions = new Map(s.events.map(e => [e.id,e.revision]))
            Object.assign(s,s.previous)
            for (const e of s.events) e.revision = Math.max(e.revision,versions.get(e.id) ?? 0)+1
            delete s.previous
            s.snoozed = {}
            break
          }
          case 'import': {
            if (!s.calendars.some(c => c.id === command.calendar && !c.readOnly && !c.archived)) throw Error('denied')
            const {changes} = exchange!.importICS(command.text,command.source,command.calendar,s.events)
            if (!changes.length) return
            if (changes.some(c => s.trash.some(old => old.uid === c.uid && old.source === c.source))) throw Error('conflict')
            const ids = new Set(changes.map(e => e.id))
            s.events = s.events.filter(e => !ids.has(e.id)).concat(changes)
            break
          }
          case 'backup':
            if (!restored) throw Error('backup')
            if (restored.assistant) {
              if (command.assistantVersion!==undefined && command.assistantVersion!==s.assistant.version) throw Error('stale')
              s.assistant=restoreAssistant(restored.assistant,s.assistant)
            }
            Object.assign(s,library(restored))
            s.policy++
            s.deliveries = {}
            s.registrations = {}
            s.dismissed = {}
            s.snoozed = {}
            s.receipts = {}
            delete s.recovery
            s.allowed = command.reminders === true && s.allowed
            break
          default: throw Error('invalid')
        }
        validateLibrary(library(s))
        if (!['undo','alarm'].includes(command.type)) s.previous = previous
        if (command.type === 'backup') delete s.previous
        s.seq++
        if (!s.toolsPaused) schedule(s,now())
      })
      if (restored?.assistant) for (const controller of checking.values()) controller.abort()
    },
    read: () => run('readonly', ({ desktop, toolsPaused, mind, provider, assistant, seq, events, deliveries, allowed, platform, receipts, recovery,calendars,trash,filters,previous }) =>
      ({ desktop, toolsPaused, mind, model:provider && {base:provider.base,model:provider.model,enabled:provider.enabled,history:provider.history,memory:provider.memory,contextual:provider.contextual,hasKey:!!provider.key}, assistant, seq, events, deliveries, allowed,calendars,trash,filters,undo:!!previous, platform: platform ?? 'Android', recovery,
        history: Object.values(receipts).sort((a,b) => b.seq - a.seq) })),
    saveDraft(input: Recovery) {
      if (closed) return Promise.reject(Error('denied'))
      const copy = structuredClone(input)
      const task = vault.run('readwrite', s => {
        exact(copy, ['key', 'change'])
        if (typeof copy.key !== 'string' || !copy.key || !['create','edit'].includes(copy.change.action)) throw Error('invalid')
        const d = copy.change.draft
        if (!d || !Object.hasOwn(d,'reminder')) throw Error('invalid')
        if (![d.start,d.end].every(value => typeof value === 'number' || value === null)) throw Error('invalid')
        if (typeof d.title !== 'string' || d.title.length > 120) throw Error('invalid')
        // Incomplete titles and dates are allowed only in recovery records.
        validate({ ...copy.change, draft: { ...d, title: 'draft', start: 0, end: 1 } }, s.events,s.calendars ?? [defaultCalendar()],true)
        s.recovery = copy
      })
      saving = task
      const clear = () => { if (saving === task) saving = undefined }
      void task.then(clear, clear)
      return task
    },
    discard(key) {
      return run('readwrite', s => { if (s.recovery?.key === key) delete s.recovery })
    },
    platform(value) {
      return run('readwrite', s => {
        if (value !== 'Android' && value !== 'iOS') throw Error('invalid')
        s.platform = value
        s.policy++
        s.registrations = {}
        for (const d of Object.values(s.deliveries)) { d.state = 'pending'; delete d.token }
      })
    },
    resolveNotification(token) {
      return run('readonly', s => {
        if (s.toolsPaused || !s.allowed || typeof token !== 'string' || !token) return
        const found = Object.entries(s.deliveries).find(([,d]) => d.token === token && ['due','accepted'].includes(d.state))
        if (!found) return
        const [id,d] = found
        const e = s.events.find(e => e.id === (d.eventId ?? id) && e.revision === d.revision)
        if (!e) return
        const start = d.start ?? e.start
        return expand([e],start-DAY,start+DAY).find(item => item.start === start) ?? (!e.rule ? e : undefined)
      })
    },
    confirmTask(turnId,version) {
      return run('readwrite',s=>{
        const t=s.mind.turns.find(x=>x.id===turnId)
        if (!t || t.tool?.kind!=='task'||t.resolution||version!==s.mind.version) throw Error('stale')
        applyAssistant(s.assistant,{type:'task',task:t.tool.task},now(),'')
        t.resolution='saved'
        s.mind.version++
      })
    },
    prepare(input,turnId) {
      const change = structuredClone(input)
      return run('readonly', state => {
        const conflicts = validate(change, state.events,state.calendars)
        const base = change.action === 'create' ? undefined : state.events.find(e => e.id === change.id)
        const original = base && change.action !== 'create' && change.key && change.scope !== 'all'
          ? {...base,...(base.exceptions?.[change.key] ?? onDate(base,change.key)),occurrence:change.key} : base
        const preview = {
          change, original, conflicts, expires: now() + 300_000,
          operationId: crypto.randomUUID(), previewId: crypto.randomUUID()
        }
        pending = { ...structuredClone(preview), seq: state.seq, policy: state.policy, turnId }
        return preview
      })
    },
    receipt: id => run('readonly', s => Object.hasOwn(s.receipts, id) ? s.receipts[id] : undefined),
    commit(input, draftKey) {
      const params = structuredClone(input)
      return run('readwrite', s => {
        exact(params, ['operationId', 'previewId'])
        const { operationId, previewId } = params
        if (typeof operationId !== 'string' || typeof previewId !== 'string') throw Error('invalid')
        if (Object.hasOwn(s.receipts, operationId)) {
          if (s.receipts[operationId].previewId !== previewId) throw Error('invalid')
          return s.receipts[operationId]
        }
        if (!pending || pending.previewId !== previewId || pending.operationId !== operationId ||
            pending.seq !== s.seq || pending.policy !== s.policy || pending.expires <= now()) throw Error('stale')
        const { change } = pending
        if (pending.turnId) {
          const t=s.mind.turns.find(x=>x.id===pending!.turnId)
          if (!t || t.tool?.kind!=='schedule'||t.resolution||change.action!=='create'||
              JSON.stringify(t.tool.draft)!==JSON.stringify(change.draft)) throw Error('stale')
          if (change.draft.start-(change.draft.reminder??0)*60000<=now()) throw Error('pastAlarm')
          t.resolution='saved'
          s.mind.version++
        }
        validate(change, s.events,s.calendars)
        s.previous = library(s)
        const {id,revision} = applyChange(s,change)
        const original = change.action === 'create' ? id : change.id
        if (s.recovery && (s.recovery.key === draftKey ||
            (s.recovery.change.action === 'edit' && s.recovery.change.id === original))) delete s.recovery
        for (const key of Object.keys(s.snoozed ?? {})) if (key.split(':')[0] === original) delete s.snoozed![key]
        const affected = () => Object.keys(s.deliveries).some(k => [original,id].includes(k.split(':')[0]))
        const hadAlarm = affected()
        if (!s.toolsPaused) schedule(s,now())
        const effect = hadAlarm || affected() ? 'pending' : 'none'
        const receipt: Receipt = { ...params, seq: ++s.seq, id, revision, state: 'committed', effect }
        s.receipts[operationId] = receipt
        return receipt
      })
    },
    permission(allowed) {
      return run('readwrite', s => {
        if (typeof allowed !== 'boolean') throw Error('invalid')
        if (s.allowed === allowed) return
        s.allowed = allowed
        s.policy++
        if (!allowed) s.registrations = {}
        for (const d of Object.values(s.deliveries)) { d.state = 'pending'; delete d.token }
      })
    },
    reconcile: ({allowGreeting}={allowGreeting:true}) => run('readwrite', s => {
      const at=now()
      if (allowGreeting && s.provider?.enabled && s.provider.contextual && s.provider.memory) reflect(s.mind,at)
      if (s.toolsPaused) return
      schedule(s,at)
      reconcileNotifications(s,at)
      generateBrief(s.assistant,at)
    })
  }
}
