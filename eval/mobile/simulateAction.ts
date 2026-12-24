import {appendTurn,applyMind,prepareTurn} from '../../core/components/mind.ts'
import type {Mind,MindAction} from '../../packages/contracts/mind.ts'

// Exercise the local state machine without fabricating any assistant text.
export function simulateAction(m:Mind,a:MindAction,now:number) {
  if (a.type!=='say') return applyMind(m,a,now)
  appendTurn(m,prepareTurn(m,a,now),a.context)
  m.version++
}
