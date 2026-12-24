export type Tone = '平静'|'喜悦'|'低落'|'紧张'|'疲惫'|'好奇'
export type Style = '倾听'|'探索'|'简短'
export type Volume = '轻'|'中'|'响'
export type Feedback = '多问'|'少问'
export type Turn = {
  id:string; at:number; text:string; reply:string; tone:Tone
  local?:boolean; engine?:'model'|'fallback'; history?:string[]
  source?:string; reason:string; style:Style; explicit:boolean; volume?:Volume; feedback?:Feedback; feedbackAt?:number
}
export type Memory = {
  id:string; at:number; value:string; revision:number
  kind:'偏好'|'称呼'|'经历'; pinned:boolean; revisit:boolean; asked?:number
}
export type Mind = {
  version:number; turns:Turn[]; memories:Memory[]
  style:Style; initiative:boolean; quietUntil:number; lastPrompt:number
  pausedMemory?:boolean; associations?:boolean; prompt?:{source:string; at:number}
}
export type MindAction =
  | { type:'say'; text:string; tone?:Tone; context?:string; volume?:Volume; local?:boolean }
  | { type:'pauseMemory'; paused:boolean }
  | { type:'associations'; enabled:boolean }
  | { type:'feedback'; id:string; value:Feedback|null }
  | { type:'resetFeedback' }
  | { type:'keep'|'forget'|'delete'|'pin'|'revisit'; id:string }
  | { type:'correct'; id:string; value:string }
  | { type:'style'; style:Style }
  | { type:'initiative'; enabled:boolean }
  | { type:'dismiss'; permanent:boolean }
  | { type:'clear' }
