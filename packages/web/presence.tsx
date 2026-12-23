import { useId } from 'react'

const paths={
  chat:'M21 11.5a9 8.5 0 0 1-9 8.5 11 11 0 0 1-4-.8L3 21l1.4-4.9A8.3 8.3 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8 11.5h.1m3.9 0h.1m3.9 0h.1',
  memory:'M12 6C9 4 6 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2v15',
  inner:'M2 12h4l3-8 5 16 3-8h5',
  toolbox:'M4 3h5v6H3V4Q3 3 4 3ZM15 3h5q1 0 1 1v5h-6ZM3 15h6v6H4q-1 0-1-1ZM15 15h6v5q0 1-1 1h-5Z',
  send:'M12 20V4M5 11l7-7 7 7', star:'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  back:'M19 12H5m6-7-7 7 7 7'
}
export function Icon({name}:{name:keyof typeof paths}) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}

export function Presence({mood='平静'}:{mood?:string}) {
  const id=useId().replace(/[^a-z0-9]/gi,'')
  const stops=mood==='明快'?['#fff3cb','#ffa985','#f564a0']:mood==='关切'?['#ffe9ef','#ffabc5','#9474e8']:
    mood==='轻柔'?['#c8fff4','#6bdbca','#5c84dc']:mood==='专注'?['#e2faff','#62cefb','#487bf3']:['#defaff','#8fceff','#a580ff']
  return <svg className="presence" viewBox="-180 -140 360 280" aria-hidden="true">
    <defs>
      <radialGradient id={id+'h'}><stop stopColor={stops[1]} stopOpacity=".44"/><stop offset=".58" stopColor={stops[2]} stopOpacity=".22"/><stop offset="1" stopColor={stops[2]} stopOpacity="0"/></radialGradient>
      <radialGradient id={id+'b'} cx=".36" cy=".31" r=".72"><stop stopColor="#fff"/><stop offset=".16" stopColor={stops[0]}/><stop offset=".54" stopColor={stops[1]}/><stop offset=".85" stopColor={stops[2]}/><stop offset="1" stopColor="#ffddf4"/></radialGradient>
      <linearGradient id={id+'l'} x2=".7" y2="1"><stop stopColor="#fff"/><stop offset=".58" stopColor={stops[0]} stopOpacity=".12"/><stop offset="1" stopColor="#fff"/></linearGradient>
    </defs>
    <circle r="140" fill={'url(#'+id+'h)'}/>
    {Array.from({length:58},(_,i)=>{
      const r=85+(i*37%72), angle=i*2.4
      return <circle key={i} cx={r*Math.cos(angle)} cy={r*.78*Math.sin(angle)} r={i%7===0?1.35:.65} fill={stops[0]} opacity={.22+i%6*.1}/>
    })}
    <g className="breath">
      <circle r="66" fill={'url(#'+id+'b)'}/>
      {Array.from({length:24},(_,i)=><path key={i} transform={'rotate('+i*15+')'} fill="none"
        d="M0-70 C44-78 76-34 72 0 S38 72 0 67 S-86 49-74 0 S-48-62 0-70Z"
        stroke={'url(#'+id+'l)'} strokeWidth=".75" opacity=".52"/>)}
      <path d="M-64 -16Q-40 -49 -6 -5T65 7Q40 77 -8 63T-64 -16" fill={'url(#'+id+'l)'} opacity=".36"/>
      <path d="M-58 29 Q-26 51 7 4 T65 -10" stroke="white" opacity=".5" fill="none"/>
    </g>
    <ellipse rx="128" ry="38" transform="rotate(-18)" stroke={stops[0]} fill="none" opacity=".34" strokeWidth=".7"/>
    <path d="M99 -63q1 9 9 10-8 1-9 10-1-9-9-10 8-1 9-10M-104 38q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7" fill="#fff"/>
  </svg>
}
