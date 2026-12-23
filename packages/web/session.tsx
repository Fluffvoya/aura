/// <reference types="vite/client" />
import { createRoot } from 'react-dom/client'
import { useEffect, useRef, useState } from 'react'
import type { AuraBridge, Profile } from '../contracts/calendar.ts'
import { connect } from '../../core/runtime/browser.ts'
import { initialized } from '../../core/runtime/vault.ts'
import { Presence, Icon } from './presence.tsx'
import { Aura } from './main.tsx'

function Gate({ profile, select, enter }: {
  profile: Profile
  select: (value: Profile) => void
  enter: (bridge: AuraBridge) => void
}) {
  const [setup, setSetup] = useState<boolean>()
  const [error, warn] = useState('')
  const [busy, wait] = useState(false)
  const alive = useRef(true)
  useEffect(() => {
    void initialized(profile).then(ready => setSetup(!ready), () =>
      warn('本地库无法打开，请关闭旧版标签页后刷新。'))
    return () => { alive.current = false }
  }, [profile])
  return <main className="gate">
    <header><strong><Icon name="star"/>Aura</strong><span>本地加密 · 已锁定</span></header>
    <Presence/>
    <section>
      <h1>{setup === undefined ? '正在检查档案' : setup ? '设置本地口令' : '解锁档案'}</h1>
      <div className="profiles">{(['A','B'] as const).map(id => <button key={id} disabled={busy}
        aria-pressed={profile === id} onClick={() => select(id)}>档案 {id}</button>)}</div>
      {setup !== undefined && <form onSubmit={async e => {
        e.preventDefault()
        const form = e.currentTarget
        const values = new FormData(form)
        const password = String(values.get('password'))
        if (setup && password !== values.get('confirmation')) return warn('两次口令不一致。')
        wait(true)
        warn('')
        form.reset()
        try {
          const bridge = await connect(profile, password, setup)
          if (alive.current && !document.hidden) enter(bridge)
          else bridge.close()
        } catch (error) {
          warn(error instanceof Error && error.message === 'password'
            ? '口令错误或本地数据损坏。' : '档案状态发生变化，请刷新后重试。')
        } finally { wait(false) }
      }}>
        <label>档案 {profile} 的口令<input type="password" name="password" required minLength={8}
          disabled={busy} autoComplete={setup ? 'new-password' : 'current-password'}/></label>
        {setup && <>
          <label>再次输入口令<input type="password" name="confirmation" required minLength={8} autoComplete="new-password" disabled={busy}/></label>
          <p>至少 8 个字符。已有数据会在本地加密。口令丢失后无法找回数据。</p>
        </>}
        <button className="primary" disabled={busy}>{busy ? '请稍候…' : setup ? '加密并进入' : '解锁'}</button>
      </form>}
      {error && <aside role="alert">{error}</aside>}
    </section>
    <footer>数据仅保存在此浏览器 · 切到后台自动锁定</footer>
    <OfflineStatus/>
  </main>
}

export function OfflineStatus() {
  const [ready, setReady] = useState(false)
  useEffect(() => {
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      void navigator.serviceWorker.ready.then(() => setReady(true))
    }
  }, [])
  return <footer>{import.meta.env.DEV ? '开发模式 · 离线启动请使用生产包' :
    ready ? '离线应用包已就绪' : '离线应用包尚未就绪'}</footer>
}

export function App() {
  const [profile, select] = useState<Profile>(sessionStorage.getItem('profile') === 'B' ? 'B' : 'A')
  const [bridge, enter] = useState<AuraBridge>()
  const [epoch, renew] = useState(0)
  function lock(next: Profile) {
    bridge?.close()
    enter(undefined)
    history.replaceState(null, '', location.pathname)
    sessionStorage.setItem('profile', next)
    select(next)
    renew(n => n + 1)
  }
  useEffect(() => {
    const hide = () => {
      if (!document.hidden) return
      if (location.hash.startsWith('#alarm/')) {
        bridge?.close()
        enter(undefined)
        renew(n => n + 1)
      } else lock(profile)
    }
    const leave = () => {
      bridge?.close()
      enter(undefined)
    }
    document.addEventListener('visibilitychange', hide)
    window.addEventListener('pagehide', leave)
    return () => {
      document.removeEventListener('visibilitychange', hide)
      window.removeEventListener('pagehide', leave)
    }
  }, [bridge, profile])
  return bridge ? <Aura bridge={bridge} profile={profile} switchTo={lock}/> :
    <Gate key={profile + epoch} profile={profile} select={next => { if (next !== profile) lock(next) }} enter={active => {
      sessionStorage.setItem('profile', profile)
      enter(active)
    }}/>
}

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  void navigator.serviceWorker.register('./sw.js').catch(() => {})
}
createRoot(document.getElementById('root')!).render(<App/>)
