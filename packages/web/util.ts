export const pad = (v: number) => String(v).padStart(2,'0')
export const dayKey = (d: Date) => [d.getFullYear(),pad(d.getMonth()+1),pad(d.getDate())].join('-')
export const date = (key: string) => new Date(key+'T00:00')
export const addDays = (d: Date, n: number) => new Date(d.getFullYear(),d.getMonth(),d.getDate()+n)
export const clock = (t: number) => pad(new Date(t).getHours())+':'+pad(new Date(t).getMinutes())
export const local = (t: number) => dayKey(new Date(t))+'T'+clock(t)
export function download(name: string, content: BlobPart, type = 'application/octet-stream') {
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
