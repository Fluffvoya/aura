export const pad = (v: number) => String(v).padStart(2,'0')
export const dayKey = (d: Date) => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
export const date = (key: string) => new Date(key+'T00:00')
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)
export const clock = (t: number) => pad(new Date(t).getHours())+':'+pad(new Date(t).getMinutes())
export const local = (t: number) => dayKey(new Date(t))+'T'+clock(t)
export const android = typeof location !== 'undefined' && location.origin === 'https://appassets.androidplatform.net'
export const acceptedReminder = android ? '应用内提醒已登记' : '模拟提醒已登记'
let exportPort: MessagePort | undefined
let latestSchedule: string | undefined
let retrySchedule = false
export let reminderStatus = ''
export function haptic(kind:'select'|'confirm') {
  exportPort?.postMessage(JSON.stringify({action:'haptic',kind}))
}
export function sendReminderRequest(request: {action:'sync', pending:Record<string,number>, due:Record<string,boolean>} | {action:'notifications'|'exact'}) {
  const message = JSON.stringify(request)
  if (request.action === 'sync') {
    if (latestSchedule === message && !retrySchedule) return
    retrySchedule = false
    latestSchedule = message
  }
  exportPort?.postMessage(message)
}
if (typeof window !== 'undefined' && android) {
  window.addEventListener('message', event => {
    if (event.data === 'aura-export' && !event.source && event.ports.length === 1) {
      exportPort?.close()
      exportPort = event.ports[0]
      retrySchedule = false
      exportPort.onmessage = ({data}) => {
        // Retry on the next calendar refresh, without looping on persistent OS failures.
        if (data === 'sync-failed') retrySchedule = true
        if (data.startsWith('status/')) reminderStatus = data
        window.dispatchEvent(new CustomEvent('aura-reminder',{detail:data}))
      }
      if (latestSchedule) exportPort.postMessage(latestSchedule)
    }
  })
}
export function download(name: string, content: BlobPart, type = 'application/octet-stream') {
  if (exportPort) {
    const reader = new FileReader()
    reader.onload = () => exportPort?.postMessage(JSON.stringify({
      name, data: String(reader.result).split(',')[1]
    }))
    reader.readAsDataURL(new Blob([content]))
    return
  }
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([content],{type}))
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href),30000)
}
export async function attachment(file: File) {
  if (file.size > 1048576 || !file.size) throw Error('range')
  const bytes = new Uint8Array(await file.arrayBuffer())
  let text = ''
  for (let i=0; i<bytes.length; i+=8192) text += String.fromCharCode(...bytes.subarray(i,i+8192))
  return {name:file.name,content:btoa(text)}
}
