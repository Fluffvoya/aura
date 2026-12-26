import {useEffect, useLayoutEffect, useRef, useState} from 'react'
import {flushSync} from 'react-dom'

type Tab = 'settings' | 'toolbox'
type Menu = {
  open:boolean; disabled:boolean; page:Tab | 'detail'
  show:()=>void; hide:()=>void; switchPage:(page:Tab)=>void
}
type Action = 'open' | 'close' | Tab
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

export function usePullMenu(menu:Menu) {
  const shell = useRef<HTMLDivElement>(null)
  const layer = useRef<HTMLDivElement>(null)
  const current = useRef(menu)
  const motion = useRef<Animation | null>(null)
  const dragging = useRef(false)
  const predicting = useRef(false)
  const [preview,setPreview] = useState<Tab>()
  useLayoutEffect(()=>{ current.current=menu })

  function settle(open:boolean) {
    const panel = layer.current
    if (!panel) return
    const start = panel.getBoundingClientRect().left
    const end = open ? 0 : panel.clientWidth
    motion.current?.cancel()
    panel.style.transform = open ? 'none' : 'translateX(100%)'
    const finish = () => {
      motion.current = null
      if (!open) current.current.hide()
    }
    if (Math.abs(start-end)<1 || reduced()) return finish()
    const animation = panel.animate(
      [{transform:'translateX('+start+'px)'},{transform:'translateX('+end+'px)'}],
      {duration:open?310:240,easing:'cubic-bezier(.2,.75,.2,1)'}
    )
    motion.current = animation
    animation.onfinish = finish
  }

  useLayoutEffect(()=>{
    if (menu.open && !dragging.current) settle(true)
    return ()=>{
      motion.current?.cancel()
      motion.current=null
    }
  },[menu.open])

  // Predict the same destination as Back without committing navigation or changing drafts.
  useLayoutEffect(()=>{
    const panel=layer.current
    if (!panel || !menu.open || menu.disabled) return
    const detail=menu.page==='detail'
    function reset(commit=false) {
      if (!predicting.current || !panel) return
      predicting.current=false
      if (detail) {
        if (!commit && !reduced()) {
          // Ease the active page back from its current offset without changing scroll position.
          const x=panel.style.getPropertyValue('--slide-x')
          if (x) for (const child of panel.querySelectorAll('.menu-pages>:not(.peek)')) {
            child.animate([{translate:x+' 0'},{translate:'0 0'}],{duration:155,easing:'ease-out'})
          }
        }
        setPreview(undefined)
        panel.removeAttribute('data-swiping')
        for (const key of ['--slide-x','--neighbor-x','--peek-top']) panel.style.removeProperty(key)
      } else if (!commit) {
        settle(true)
      }
    }
    function progress(event:Event) {
      if (!panel || dragging.current || motion.current || reduced() ||
          document.querySelector('dialog[open]') || !current.current.open || current.current.disabled) return
      const frame=(event as CustomEvent<{progress:number;edge:string}>).detail
      if (!Number.isFinite(frame?.progress)) return
      const width=panel.clientWidth
      const fraction=Math.max(0,Math.min(1,frame.progress))
      if (!predicting.current) {
        if (panel.hasAttribute('data-swiping')) return
        predicting.current=true
        if (detail) {
          panel.setAttribute('data-swiping','')
          panel.style.setProperty('--peek-top',panel.scrollTop+'px')
          setPreview('toolbox')
        }
      }
      if (detail) {
        const direction=frame.edge==='right'?-1:1
        panel.style.setProperty('--neighbor-x',-direction*width+'px')
        panel.style.setProperty('--slide-x',direction*width*fraction*.38+'px')
      } else {
        // The menu always opens from the right. Continue from this offset on commit.
        panel.style.transform='translateX('+width*fraction*.55+'px)'
      }
    }
    const cancel=()=>reset()
    const commit=()=>reset(!document.querySelector('dialog[open]'))
    window.addEventListener('aura-back-progress',progress)
    window.addEventListener('aura-back-cancel',cancel)
    window.addEventListener('aura-back',commit,true)
    window.addEventListener('blur',cancel)
    return ()=>{
      window.removeEventListener('aura-back-progress',progress)
      window.removeEventListener('aura-back-cancel',cancel)
      window.removeEventListener('aura-back',commit,true)
      window.removeEventListener('blur',cancel)
      if (predicting.current) {
        reset(true)
        panel.style.transform='none'
      }
    }
  },[menu.open,menu.disabled,menu.page])

  useEffect(()=>{
    const root = shell.current!
    let start: {x:number;y:number;time:number;navWidth:number} | undefined
    let swipe: {action:Action; direction:number; width:number; track:number; progress:number; menu:Menu} | undefined
    let frame=0
    function paint(progress:number) {
      const panel=layer.current
      if (!panel || !swipe) return
      swipe.progress=progress
      const {action,width,menu}=swipe
      if (action==='open' || action==='close') {
        panel.style.transform='translateX('+((action==='open'?1-progress:progress)*width)+'px)'
        return
      }
      const sign=menu.page==='settings' ? -1 : 1
      panel.style.setProperty('--slide-x',sign*width*progress+'px')
      const tab=menu.page==='detail'?1:action==='toolbox'?progress:1-progress
      panel.style.setProperty('--tab-progress',String(tab))
    }
    function finish(event:TouchEvent) {
      const origin=start
      start=undefined
      if (!origin || !swipe) return
      dragging.current=false
      const {action,progress,track,menu}=swipe
      const fast=progress*track>38 && event.timeStamp-origin.time<230
      const commit=event.type==='touchend' && (fast || progress*track>Math.min(120,track*.32))
      if (action==='open' || action==='close') {
        swipe=undefined
        settle(commit ? action==='open' : action==='close')
        return
      }
      const panel=layer.current!
      const started=performance.now()
      function tick(now:number) {
        const same=panel===layer.current && current.current.page===menu.page && !current.current.disabled
        const t=!same || reduced()?1:Math.min(1,Math.max(0,now-started)/205)
        paint(progress+((commit?1:0)-progress)*(1-(1-t)**3))
        if (t<1) {
          frame=requestAnimationFrame(tick)
          return
        }
        frame=0
        swipe=undefined
        flushSync(()=>{
          if (same && commit) current.current.switchPage(action as Tab)
          setPreview(undefined)
        })
        panel.removeAttribute('data-swiping')
        for (const key of ['--slide-x','--neighbor-x','--tab-progress','--peek-top']) panel.style.removeProperty(key)
      }
      frame=requestAnimationFrame(tick)
    }
    function begin(event:TouchEvent) {
      if (event.touches.length!==1) return finish(event)
      const target=event.target
      if (frame || predicting.current || current.current.disabled || motion.current || !(target instanceof Element) ||
          target.closest('input,textarea,select,[contenteditable],.timeline,.chat-tool,pre,[draggable=true]')) return
      const point=event.touches[0]
      const nav=target.closest('header nav')
      start={x:point.clientX,y:point.clientY,time:event.timeStamp,navWidth:nav?nav.clientWidth/2:0}
    }
    function move(event:TouchEvent) {
      if (!start || event.touches.length!==1) return
      const point=event.touches[0]
      const dx=point.clientX-start.x
      if (!swipe) {
        if (!event.cancelable || Math.abs(dx)<Math.abs(point.clientY-start.y)*1.3) {
          start=undefined
          return
        }
        if (Math.abs(dx)<6) return
        const menu=current.current
        const right=dx>0
        const direct=start.navWidth>0 && menu.page!=='detail'
        // Dragging the indicator moves it directly. Swiping the content moves the page.
        let action:Action|undefined
        if (!menu.open) action=right?undefined:'open'
        else if (menu.page==='detail') action=right?'toolbox':undefined
        else if (direct) {
          if (right && menu.page==='settings') action='toolbox'
          if (!right && menu.page==='toolbox') action='settings'
        } else if (menu.page==='settings') action=right?'close':'toolbox'
        else if (right) action=start.x<32?'close':'settings'
        if (!action) {start=undefined;return}
        event.preventDefault()
        dragging.current=true
        if (action==='open') flushSync(()=>menu.show())
        const panel=layer.current!
        const width=panel.clientWidth
        swipe={action,direction:right?1:-1,width,track:direct?start.navWidth:width,progress:0,menu}
        if (action==='settings' || action==='toolbox') {
          panel.setAttribute('data-swiping','')
          panel.style.setProperty('--neighbor-x',(menu.page==='settings'?width:-width)+'px')
          panel.style.setProperty('--peek-top',panel.scrollTop+'px')
          flushSync(()=>setPreview(action))
        }
      }
      if (event.cancelable) event.preventDefault()
      paint(Math.max(0,Math.min(1,dx*swipe.direction/swipe.track)))
    }
    root.addEventListener('touchstart',begin,{passive:true})
    root.addEventListener('touchmove',move,{passive:false})
    root.addEventListener('touchend',finish)
    root.addEventListener('touchcancel',finish)
    return ()=>{
      cancelAnimationFrame(frame)
      root.removeEventListener('touchstart',begin)
      root.removeEventListener('touchmove',move)
      root.removeEventListener('touchend',finish)
      root.removeEventListener('touchcancel',finish)
    }
  },[])
  return {shell,layer,preview,close:()=>settle(false)}
}
