export type Tone = '平静'|'喜悦'|'低落'|'紧张'|'疲惫'|'好奇'
export type Style = '倾听'|'探索'|'简短'
export type Volume = '轻'|'中'|'响'
export type Feedback = '多问'|'少问'
export type ChatTool =
  | {kind:'schedule'; draft:import('./calendar.ts').Draft}
  | {kind:'task'; task:Extract<import('./assistant.ts').Action,{type:'task'}>['task']}
  | {kind:'agenda'|'tasks'; date:string; days:number}
export type Turn = {
  tool?:ChatTool; resolution?:'saved'|'cancelled'
  id:string; at:number; text:string; reply:string; tone:Tone
  local?:boolean; engine?:'model'|'fallback'; history?:string[]
  source?:string; reason:string; style:Style; explicit:boolean; volume?:Volume; feedback?:Feedback; feedbackAt?:number
}
export type Memory = {
  id:string; at:number; value:string; revision:number
  kind:'偏好'|'称呼'|'经历'; pinned:boolean; declined?:boolean; asked?:number
}
export type Mind = {
  version:number; turns:Turn[]; memories:Memory[]
  style:Style; quietUntil:number; lastPrompt:number
  pausedMemory?:boolean; prompt?:{source:string; at:number; attempted?:boolean; text?:string}
}
export type MindAction =
  | { type:'say'; text:string; tone?:Tone; context?:string; volume?:Volume; local?:boolean }
  | { type:'pauseMemory'; paused:boolean }
  | { type:'feedback'; id:string; value:Feedback|null }
  | { type:'resetFeedback' }
  | { type:'keep'|'forget'|'delete'|'pin'; id:string }
  | { type:'correct'; id:string; value:string }
  | { type:'style'; style:Style }
  | { type:'dismiss'; permanent:boolean }
  | { type:'cancelTool'; id:string }
  | { type:'clear' }
