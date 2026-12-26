import { useId } from 'react'

const paths={
  today:'M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5M17 12a5 5 0 1 1-10 0 5 5 0 1 1 10 0Z',
  assistant:'M3 6Q3 4 5 4h5l2 3h7q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
  calendar:'M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM7 3v4m10-4v4M3 10h18m-13 5h2m4 0h2',
  plan:'M4 16 17 3l4 4-13 13-5 1ZM14 6l4 4m-5 10h8',
  reminders:'M5 10a7 7 0 0 1 14 0q0 5 2 7H3q2-2 2-7Zm5 10q2 3 4 0',
  records:'M3 5v5h5M3 10a9 9 0 1 1 1 7m8-10v5l4 2',
  tools:'M3 7h4m4 0h10M3 17h10m4 0h4M11 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0Zm6 10a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
  chat:'M21 11.5a9 8.5 0 0 1-9 8.5 11 11 0 0 1-4-.8L3 21l1.4-4.9A8.3 8.3 0 0 1 3 11.5a9 8.5 0 0 1 18 0ZM8 11.5h.1m3.9 0h.1m3.9 0h.1',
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
