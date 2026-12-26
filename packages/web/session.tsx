/// <reference types="vite/client" />
import { createRoot } from 'react-dom/client'
import { useEffect, useState } from 'react'
import type { AuraBridge, Profile } from '../contracts/calendar.ts'
import { connect } from '../../core/runtime/browser.ts'
import { legacyProfiles } from '../../core/runtime/vault.ts'
import { Presence } from './presence.tsx'
import { Controls } from './controls.tsx'
import { Aura } from './main.tsx'

type Session={profile:Profile;bridge:AuraBridge}

export function App() {
  const [session,enter]=useState<Session>()
  const [error,warn]=useState(false)
  const [legacy,setLegacy]=useState<('A'|'B')[]>([])
  const [epoch,restart]=useState(0)
  useEffect(()=>{
    let active=true
    void connect('local',undefined).then(bridge=>{
      if (active) enter({profile:'local',bridge})
      else bridge.close()
    },()=>{if (active) warn(true)})
    void legacyProfiles().then(ids=>{if (active) setLegacy(ids)},()=>{})
    return ()=>{active=false}
  },[epoch])
  useEffect(()=>{
    function leave() {
      session?.bridge.close()
      enter(undefined)
    }
    function hide() {
      if (session && session.profile!=='local' && document.hidden) {
        leave()
        history.replaceState(null,'',location.pathname)
        restart(n=>n+1)
      }
    }
    function restore(event:PageTransitionEvent) {
      if (event.persisted) restart(n=>n+1)
    }
    document.addEventListener('visibilitychange',hide)
    window.addEventListener('pagehide',leave)
    window.addEventListener('pageshow',restore)
    return ()=>{
      document.removeEventListener('visibilitychange',hide)
      window.removeEventListener('pagehide',leave)
      window.removeEventListener('pageshow',restore)
    }
  },[session])
  if (!session) return <main className="gate"><Presence/>
    {error && <p role="alert">本地记录暂时无法打开。请关闭其他 Aura 标签页后刷新。</p>}
  </main>
  return <><Controls/><Aura key={session.profile} {...session} legacy={legacy} switchTo={async (profile,password)=>{
    const bridge=await connect(profile,password)
    if (document.hidden && profile!=='local') {bridge.close();return}
    session.bridge.close()
    history.replaceState(null,'',location.pathname)
    enter({profile,bridge})
  }}/></>
}

if (import.meta.env.PROD && location.hostname !== 'appassets.androidplatform.net' && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
}
createRoot(document.getElementById('root')!).render(<App/>)
