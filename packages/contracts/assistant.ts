export type Note = { id:string; source:string; captured:number; hash:string; projects:string[] }
export type TaskOptions = {
  owner:string; priority:'普通'|'高'|'低'; requires:string[]
  checklist:{text:string;done:boolean}[]; outcome:string; follow:string
  repeat:'none'|'fixed'|'after'; days:number
}
export type Task = {
  options?:TaskOptions; successor?:string
  id:string; project:string; title:string; note:string; due:string; minutes:number
  status:'待办'|'进行中'|'等待'|'完成'|'取消'
}
export type Evidence = { date:string; quote:string; at:number }
export type Watch = {
  id:string; note:string; url:string; hour:number; enabled:boolean; revision:number
  stopTask?:string; seen?:number; resumed?:number
  next:number; failures:number; checked?:number; baseline?:Evidence
  changes:{ before:Evidence; after:Evidence }[]
}
export type Brief = {
  planned:number; generated:number; from:number; read:boolean
  tasks:string[]; gaps:string[]; changes:{watch:string; count:number; total:number}[]
}
export type Assistant = {
  erased?:string[]
  digest?:{ day:number; hour:number; next:number }
  briefs?:Brief[]
  version:number; notes:Note[]; texts:Record<string,string>; tasks:Task[]; watches:Watch[]
}
export type Action =
  | { type:'digest'; day:number; hour:number; enabled:boolean }
  | { type:'read'; planned:number }
  | { type:'options'; id:string; options:TaskOptions }
  | { type:'due'; id:string; due:string }
  | { type:'collect'; source:string; text:string; projects:string[] }
  | { type:'file'; id:string; projects:string[] }
  | { type:'erase'; id:string }
  | { type:'task'; task:Omit<Task,'id'|'status'|'options'|'successor'> }
  | { type:'status'; id:string; status:Task['status'] }
  | { type:'watch'; note:string; url:string; hour:number; stopTask?:string }
  | { type:'ack'; id:string }
  | { type:'enable'; id:string; enabled:boolean }
