import type { Profile } from '../../packages/contracts/calendar.ts'

type Envelope = {
  format: 1
  salt: Uint8Array<ArrayBuffer>
  iv: Uint8Array<ArrayBuffer>
  ciphertext: ArrayBuffer
  version: number
}
const encoder = new TextEncoder()
const random = (size: number) => crypto.getRandomValues(new Uint8Array(size))

function open(profile: Profile) {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('aura-simulation-' + profile, 2)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('calendar')) request.result.createObjectStore('calendar')
    }
    let blocked = false
    request.onblocked = () => { blocked = true; reject(Error('blocked')) }
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      if (blocked) return db.close()
      db.onversionchange = () => db.close()
      resolve(db)
    }
  })
}

function transaction<T>(db: IDBDatabase, mode: IDBTransactionMode,
  visit: (store: IDBObjectStore, current: any) => T, signal?: AbortSignal) {
  return new Promise<T>((resolve, reject) => {
    signal?.throwIfAborted()
    const tx = db.transaction('calendar', mode, { durability: 'strict' })
    const abort = () => { try { tx.abort() } catch { /* Commit already finished. */ } }
    signal?.addEventListener('abort', abort)
    const store = tx.objectStore('calendar')
    const request = store.get('state')
    let result: T
    tx.oncomplete = () => {
      signal?.removeEventListener('abort', abort)
      resolve(result)
    }
    tx.onabort = () => {
      signal?.removeEventListener('abort', abort)
      reject(signal?.reason ?? tx.error ?? Error('unavailable'))
    }
    request.onsuccess = () => {
      try { result = visit(store, request.result) }
      catch (error) { abort(); reject(error) }
    }
  })
}

export async function initialized(profile: Profile) {
  const db = await open(profile)
  try { return await transaction(db, 'readonly', (_, value) => !!value?.format) }
  finally { db.close() }
}

export async function unlock<T>(profile: Profile, password: string, initial: () => T, setup: boolean) {
  if (typeof password !== 'string' || password.length < 8) throw Error('password')
  const db = await open(profile)
  const signal = new AbortController()
  const read = () => transaction(db, 'readonly', (_, value) => value, signal.signal)
  try {
    const old = await read()
    if (!!old?.format === setup) throw Error('changed')
    if (old?.format && old.format !== 1) throw Error('format')
    const salt = old?.salt ?? random(16)
    const material = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt, hash: 'SHA-256', iterations: 600000 }, material,
      { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])
    const params = (iv: Envelope['iv'], version: number) => ({
      name: 'AES-GCM', iv, additionalData: encoder.encode('aura:1:' + profile + ':' + version)
    })
    async function decrypt(value: Envelope): Promise<T> {
      if (value.format !== 1) throw Error('format')
      const bytes = await crypto.subtle.decrypt(params(value.iv, value.version), key, value.ciphertext)
      return JSON.parse(new TextDecoder().decode(bytes))
    }

    // Web Crypto yields outside IndexedDB transactions. Compare versions inside
    // the write transaction so concurrent tabs never overwrite newer changes.
    async function replace(value: T, previous: number) {
      const version = previous + 1
      const iv = random(12)
      const ciphertext = await crypto.subtle.encrypt(params(iv, version), key, encoder.encode(JSON.stringify(value)))
      const next: Envelope = { format: 1, salt, iv, version, ciphertext }
      return transaction(db, 'readwrite', (store, current) => {
        if ((current?.version ?? 0) !== previous) return false
        store.put(next, 'state')
        return true
      }, signal.signal)
    }
    if (setup) {
      if (old && (!Array.isArray(old.events) || !old.receipts || !old.deliveries)) throw Error('format')
      if (!await replace(old ?? initial(), 0)) throw Error('changed')
    } else {
      try { await decrypt(old) } catch { throw Error('password') }
    }

    let tail = Promise.resolve()
    return {
      close() {
        signal.abort(Error('denied'))
        db.close()
      },
      run<R>(mode: 'readonly' | 'readwrite', work: (state: T) => R): Promise<R> {
        const task = tail.then(async () => {
          for (let attempt = 0; attempt < 20; attempt++) {
            const source: Envelope = await read()
            const state = await decrypt(source)
            signal.signal.throwIfAborted()
            const before = mode === 'readwrite' ? JSON.stringify(state) : undefined
            const result = work(state)
            if (mode === 'readonly' || before === JSON.stringify(state) || await replace(state, source.version)) {
              signal.signal.throwIfAborted()
              return result
            }
          }
          throw Error('busy')
        })
        tail = task.then(() => {}, () => {})
        return task
      }
    }
  } catch (error) {
    db.close()
    throw error
  }
}
