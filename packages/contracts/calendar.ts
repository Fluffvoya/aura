import type { ModelInput, ModelView, Generation } from './model.ts'
import type { Mind, MindAction } from './mind.ts'
import type { Assistant, Action, Evidence } from './assistant.ts'
export type Profile = 'local' | 'A' | 'B'
export type Rule = {
  frequency: 'daily' | 'workday' | 'weekly' | 'monthly' | 'yearly' | 'dates' | 'lunar'
  interval?: number
  weekdays?: number[]
  nth?: number
  lastDay?: boolean
  leap?: 'both' | 'same' | 'regular'
  count?: number
  until?: string
  include?: string[]
  exclude?: string[]
}
export type Details = {
  calendar?: string
  mode?: 'fixed' | 'wall' | 'floating' | 'allDay'
  later?: boolean
  endZone?: string
  place?: string
  notes?: string
  url?: string
  people?: string
  tags?: string
  category?: string
  project?: string
  task?: string
  file?: { name: string; content: string }
  private?: boolean
  free?: boolean
  tentative?: boolean
  silent?: boolean
  buffer?: number
  alarms?: number[]
  clock?: string
}
export type CalendarSet = {
  id: string; name: string; color: string; zone: string; reminder: number | null
  visible: boolean; busy: boolean; archived: boolean; readOnly?: boolean
}
export type Draft = {
  details?: Details
  rule?: Rule
  title: string
  start: number
  end: number
  zone: string
  reminder: number | null
}
export type Scope = { detached?: Record<string,'keep'|'cancel'>; key?: string; scope?: 'one' | 'future' | 'all' }
export type Change = { action: 'create'; draft: Draft } |
  ({ action: 'edit'; id: string; revision: number; draft: Draft } & Scope) |
  ({ action: 'remove'; id: string; revision: number } & Scope)
export type Entry = Draft & {
  id: string; revision: number; uid?: string; source?: string; sequence?: number
  exceptions?: Record<string, Draft | null>; series?: string; occurrence?: string
}
export type Filter = { text: string; calendar: string; from: string; to: string }
export type Library = { events: Entry[]; calendars: CalendarSet[]; trash: Entry[]; filters: Filter[] }
export type Management =
  | { type: 'calendars'; calendars: CalendarSet[]; merge?: string }
  | { type: 'filter'; filters: Filter[] }
  | { type: 'restore'; id: string; key?: string }
  | { type: 'alarm'; id: string; minutes: number }
  | { type: 'undo' }
  | { type: 'import'; text: string; source: string; calendar: string }
  | { type: 'backup'; payload: string; password: string; reminders: boolean; assistantVersion?:number }
export type Preview = {
  operationId: string
  previewId: string
  expires: number
  change: Change
  original?: Entry
  conflicts: Entry[]
}
export type Confirmation = Pick<Preview, 'operationId' | 'previewId'>
export type Receipt = Confirmation & {
  seq: number
  id: string
  revision: number
  state: 'committed'
  effect: 'pending' | 'none'
}
export type Delivery = {
  revision: number
  token?: string
  eventId?: string
  start?: number
  notified?:boolean
  muted?: boolean
  at: number | null
  state: 'pending' | 'accepted' | 'denied' | 'expired' | 'failed' | 'deferred' | 'due'
}
export type Platform = 'Android' | 'iOS'
export type Editor = Exclude<Change, {action: 'remove'}>
export type Recovery = { key: string; change: Editor }
export type Snapshot = Library & {
  desktop?:boolean
  toolsPaused:boolean
  mind: Mind
  model?: ModelView
  assistant: Assistant
  undo: boolean
  seq: number
  deliveries: Record<string, Delivery>
  allowed: boolean
  platform: Platform
  history: Receipt[]
  recovery?: Recovery
}
export interface AuraBridge {
  desktopNotifications(enabled:boolean):Promise<void>
  claimAlarm(id:string,at:number):Promise<boolean>
  pauseTools(paused:boolean):Promise<void>
  configureModel(input:ModelInput|null,version:number):Promise<void>
  followUp(version:number,signal:AbortSignal):Promise<void>
  testModel(input:ModelInput,version:number,signal:AbortSignal):Promise<void>
  converse(action:MindAction,version:number,generation?:Generation):Promise<void>
  assist(action:Action,version:number):Promise<void>
  trial(url:string):Promise<Evidence|undefined>
  check(id:string,scheduled?:boolean):Promise<boolean>
  manage(command: Management, seq: number): Promise<void>
  backup(password: string): Promise<string>
  inspect(payload: string, password: string): Promise<Library & {assistant?:Assistant}>
  saveDraft(recovery: Recovery): Promise<void>
  discard(key: string): Promise<void>
  platform(value: Platform): Promise<void>
  resolveNotification(token: string): Promise<Entry | undefined>
  read(): Promise<Snapshot>
  confirmTask(turnId:string,version:number):Promise<void>
  prepare(change: Change,turnId?:string): Promise<Preview>
  commit(input: Confirmation, draftKey?: string): Promise<Receipt>
  receipt(operationId: string): Promise<Receipt | undefined>
  reconcile(options?:{allowGreeting:boolean}): Promise<void>
  permission(allowed: boolean): Promise<void>
  close(): void
}
// Existing tool clients retain their original type name.
export type CalendarBridge = AuraBridge
