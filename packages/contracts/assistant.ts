export type Note = { id:string; source:string; captured:number; hash:string; projects:string[] }
export type Task = {
  id:string; project:string; title:string; note:string; due:string; minutes:number
  status:'待办'|'进行中'|'等待'|'完成'|'取消'
}
export type Evidence = { date:string; quote:string; at:number }
export type Watch = {
  id:string; note:string; url:string; hour:number; enabled:boolean; revision:number
  next:number; failures:number; checked?:number; baseline?:Evidence
  changes:{ before:Evidence; after:Evidence }[]
}
export type Assistant = {
  version:number; notes:Note[]; texts:Record<string,string>; tasks:Task[]; watches:Watch[]
}
export type Action =
  | { type:'collect'; source:string; text:string; projects:string[] }
  | { type:'file'; id:string; projects:string[] }
  | { type:'erase'; id:string }
  | { type:'task'; task:Omit<Task,'id'|'status'> }
  | { type:'status'; id:string; status:Task['status'] }
  | { type:'watch'; note:string; url:string; hour:number }
  | { type:'enable'; id:string; enabled:boolean }
