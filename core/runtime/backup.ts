import { validateAssistant } from './assistantBackup.ts'
import type { Assistant } from '../../packages/contracts/assistant.ts'
type Archive = Library & { assistant?:Assistant }
import { checkDraft, exact, fields, validDate, validZone } from '../components/calendar.ts'
import type { Library, Profile } from '../../packages/contracts/calendar.ts'

export function validateLibrary(data: Library) {
  exact(data,['events','calendars','trash','filters'])
  if (![data.events,data.trash,data.calendars,data.filters].every(Array.isArray) ||
      data.events.length+data.trash.length > 10000 || data.calendars.length > 100) throw Error('invalid')
  const ids = new Set<string>()
  for (const c of data.calendars) {
    if (typeof c.id !== 'string' || !/^[a-zA-Z0-9_-]{1,64}$/.test(c.id) || ids.has(c.id) ||
        typeof c.name !== 'string' || !c.name.trim() || c.name.length > 80 || !/^#[a-f0-9]{6}$/i.test(c.color) ||
        !validZone(c.zone) || ![c.visible,c.busy,c.archived,c.readOnly ?? false].every(v => typeof v === 'boolean') ||
        (c.reminder !== null && (!Number.isInteger(c.reminder) || c.reminder < 0 || c.reminder > 40320))) throw Error('invalid')
    ids.add(c.id)
  }
  if (!ids.has('main')) throw Error('invalid')
  const seen = new Set<string>()
  for (const e of [...data.events,...data.trash]) {
    if (typeof e.id !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(e.id) || Object.hasOwn(Object.prototype,e.id) ||
        seen.has(e.id) || !Number.isSafeInteger(e.revision) || e.revision < 1 ||
        !ids.has(e.details?.calendar ?? 'main')) throw Error('invalid')
    if (e.uid !== undefined && (typeof e.uid !== 'string' || /[\r\n]/.test(e.uid))) throw Error('invalid')
    if (e.source !== undefined && typeof e.source !== 'string') throw Error('invalid')
    if (e.sequence !== undefined && !Number.isSafeInteger(e.sequence)) throw Error('invalid')
    if (e.exceptions && Object.keys(e.exceptions).length > 1000) throw Error('invalid')
    seen.add(e.id)
    checkDraft(fields(e))
    for (const [key,draft] of Object.entries(e.exceptions ?? {})) {
      if (!validDate(key) || !e.rule) throw Error('invalid')
      if (draft) {
        checkDraft(draft)
        if (draft.rule || !ids.has(draft.details?.calendar ?? 'main')) throw Error('invalid')
      }
    }
  }
  for (const f of data.filters) {
    exact(f,['calendar','text','from','to'])
    if (Object.values(f).some(v => typeof v !== 'string' || v.length > 300)) throw Error('invalid')
  }
}
export function library({events,calendars,trash,filters}: Library): Library {
  return structuredClone({events,calendars,trash,filters})
}
const encoder = new TextEncoder()
const decode = (s: string) => Uint8Array.from(atob(s),c => c.charCodeAt(0))
function encode(bytes: Uint8Array) {
  let raw = ''
  for (let i=0; i<bytes.length; i+=8192) raw += String.fromCharCode(...bytes.subarray(i,i+8192))
  return btoa(raw)
}
async function key(password: string, salt: Uint8Array<ArrayBuffer>) {
  if (password.length < 8) throw Error('password')
  const base = await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey'])
  return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,
    {name:'AES-GCM',length:256},false,['encrypt','decrypt'])
}
const context = (profile: Profile) => encoder.encode('aura-backup:1:'+profile)
export async function pack(data: Archive, profile: Profile, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12))
  const body = encoder.encode(JSON.stringify(data))
  if (body.length > 45000000) throw Error('range')
  const ciphertext = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:context(profile)},await key(password,salt),body)
  return JSON.stringify({version:1,salt:encode(salt),iv:encode(iv),body:encode(new Uint8Array(ciphertext))})
}
export async function unpack(payload: string, profile: Profile, password: string): Promise<Archive> {
  try {
    if (payload.length > 61000000) throw Error()
    const raw = JSON.parse(payload)
    if (raw.version !== 1) throw Error()
    const bytes = await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(raw.iv),additionalData:context(profile)},
      await key(password,decode(raw.salt)),decode(raw.body))
    const data = JSON.parse(new TextDecoder().decode(bytes))
    const {assistant,...calendar}=data
    validateLibrary(calendar)
    if (assistant!==undefined) await validateAssistant(assistant)
    return data
  } catch { throw Error('backup') }
}
