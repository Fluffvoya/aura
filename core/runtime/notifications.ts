import { dateOf, DAY, expand, instant, zoneFor } from '../components/time.ts'
import type { Snapshot } from '../../packages/contracts/calendar.ts'

type Queue = Pick<Snapshot, 'allowed' | 'deliveries' | 'platform'> & {
  registrations: Record<string, number>
}

// Budgets are test parameters, not guarantees about any OS or device.
export const capacities = { Android: 128, iOS: 64 }

export function reconcileNotifications(s: Queue, now: number) {
  const previous = s.registrations
  s.registrations = {}
  let remaining = capacities[s.platform ?? 'Android']
  const ordered = Object.entries(s.deliveries).sort(([,a],[,b]) => (a.at ?? 0) - (b.at ?? 0))
  for (const [id, d] of ordered) {
    if (d.at === null) {
      delete s.deliveries[id]
    } else if (!s.allowed) {
      d.state = 'denied'
      delete d.token
    } else if (d.at <= now) {
      d.state = d.state === 'due' || (d.state === 'accepted' && previous[id] === d.at) ? 'due' : 'expired'
      if (d.state === 'expired') delete d.token
    } else if (remaining > 0) {
      remaining--
      d.token ??= crypto.randomUUID()
      d.state = 'accepted'
      s.registrations[id] = d.at
    } else {
      delete d.token
      d.state = 'deferred'
    }
  }
}

type Schedule = Queue & Pick<Snapshot,'events'|'calendars'> & {
  dismissed?: Record<string,number>
  snoozed?: Record<string,number>
}

export function schedule(s: Schedule, now: number) {
  const next: Schedule['deliveries'] = {}
  const active = new Set(s.calendars.filter(c => !c.archived).map(c => c.id))
  for (const event of s.events) {
    if (!event.rule && !active.has(event.details?.calendar ?? 'main')) continue
    const list = event.rule ? expand([event],now-7*DAY,now+120*DAY) :
      expand([event],event.start-2*DAY,event.end+2*DAY)
    for (const e of list) {
      if (!active.has(e.details?.calendar ?? 'main')) continue
      const alarms = [...new Set([e.reminder,...(e.details?.alarms ?? [])].filter((n):n is number => n !== null))]
        .map(n => e.start-n*60000)
      if (e.details?.clock) alarms.push(instant(dateOf(e.start,zoneFor(e))+'T'+e.details.clock,zoneFor(e)))
      for (const [index,at] of [...new Set(alarms)].entries()) {
        const id = e.occurrence || index ? [e.id,e.occurrence ?? '',index].join(':') : e.id
        if (s.dismissed?.[id] === e.revision) continue
        const old = s.deliveries[id]
        const deadline = s.snoozed?.[id] ?? at
        next[id] = old?.revision === e.revision && old.at === deadline ? old :
          {revision:e.revision,at:deadline,state:'pending',...(id !== e.id ? {eventId:e.id,start:e.start}:{}),
            ...(e.details?.silent ? {muted:true} : {})}
      }
    }
  }
  for (const id of Object.keys(s.registrations)) if (next[id]?.state !== 'accepted') delete s.registrations[id]
  s.deliveries = next
}
