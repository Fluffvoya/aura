import { Parser } from 'htmlparser2'

export async function bulletin(url:string, signal:AbortSignal) {
  const res = await fetch(url,{signal,credentials:'omit',redirect:'error',cache:'no-store',referrerPolicy:'no-referrer'})
  const type = res.headers.get('content-type') ?? ''
  if (!res.ok || !res.body || !/^text\/(html|plain)\b/i.test(type)) throw Error('source')
  const reader = res.body.getReader()
  const decoder = new TextDecoder('utf-8',{fatal:true})
  let size=0, body=''
  try {
    while (true) {
      const {done,value} = await reader.read()
      if (done) break
      size+=value.byteLength
      if (size>512000) throw Error('range')
      body+=decoder.decode(value,{stream:true})
    }
    body+=decoder.decode()
  } finally { await reader.cancel() }
  if (/^text\/plain/i.test(type)) return body
  // Parse without a live DOM: embedded resources must never be loaded.
  let text='', hidden=0
  const block = /^(p|div|li|br|tr|section|article|h[1-6])$/
  new Parser({
    onopentag(name,attrs) {
      if (hidden || /^(script|style|head|nav|aside|footer|template|noscript)$/.test(name) ||
          'hidden' in attrs || /\b(ad|ads|advertisement|banner)\b/i.test([attrs.class,attrs.id].join(' '))) hidden++
      else if (block.test(name)) text+='\n'
    },
    ontext(value) { if (!hidden) text+=value.replace(/\s+/g,' ') },
    onclosetag(name) {
      if (hidden) hidden--
      else if (block.test(name)) text+='\n'
    }
  }).end(body)
  return text
}
