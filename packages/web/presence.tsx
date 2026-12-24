import { useId } from 'react'

const paths={
  chat:'M21 11.5a9 8.5 0 0 1-9 8.5 11 11 0 0 1-4-.8L3 21l1.4-4.9A8.3 8.3 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8 11.5h.1m3.9 0h.1m3.9 0h.1',
  memory:'M12 6C9 4 6 3 2 4v15c4-1 7 0 10 2 3-2 6-3 10-2V4c-4-1-7 0-10 2v15',
  toolbox:'M4 3h5v6H3V4Q3 3 4 3ZM15 3h5q1 0 1 1v5h-6ZM3 15h6v6H4q-1 0-1-1ZM15 15h6v5q0 1-1 1h-5Z',
  send:'M12 20V4M5 11l7-7 7 7', star:'M12 2Q13 11 22 12Q13 13 12 22Q11 13 2 12Q11 11 12 2Z',
  back:'M19 12H5m6-7-7 7 7 7'
}
export function Icon({name}:{name:keyof typeof paths}) {
  return <svg width="21" height="21" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]}/></svg>
}

export function Presence() {
  const id=useId().replace(/[^a-z0-9]/gi,'')
  return <svg className="presence" viewBox="-180 -140 360 280" aria-hidden="true">
    <defs>
      <linearGradient id={id+'sun'} x2="0" y2="1">
        <stop stopColor="#ffcf89"/>
        <stop offset="1" stopColor="#ed8052"/>
      </linearGradient>
      <clipPath id={id+'disc'}><circle r="84"/></clipPath>
    </defs>
    <g className="breath">
      <circle r="95" fill="none" stroke="#edc4a4"/>
      <g clipPath={'url(#'+id+'disc)'}>
        <circle r="84" fill={'url(#'+id+'sun)'}/>
        <path d="M-86 8Q-50-5 0 24T90 36V86H-86Z" fill="#ffe1b8"/>
        <path d="M-86 59C-15 64 18 5 86 15V86H-86Z" fill="#cf623d"/>
        <path d="M-86 39Q-40 33 4 58T86 78V86H-86Z" fill="#a84c31"/>
      </g>
      <path d="M73-88q1 14 14 15-13 1-14 15-1-14-14-15 13-1 14-15M-93 28q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9" fill="#bd5935"/>
    </g>
  </svg>
}
