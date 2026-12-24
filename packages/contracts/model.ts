export type ModelSettings = {
  base:string
  model:string
  enabled:boolean
  history:boolean
  memory:boolean
  contextual?:boolean
}
export type ModelInput = ModelSettings & {key?:string}
export type ModelView = ModelSettings & {hasKey:boolean}
export type Generation = {signal:AbortSignal; progress:(text:string)=>void}
