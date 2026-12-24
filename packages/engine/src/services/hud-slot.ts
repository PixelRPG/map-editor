import type { Scene } from 'excalibur'
import { type HudSlotValue, HudStateComponent } from '../components/hud-state.component.ts'
import { SessionState } from '../utils/session-state.ts'

function sameValue(a: HudSlotValue | null, b: HudSlotValue | null): boolean {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b
  if ('text' in a || 'text' in b) return 'text' in a && 'text' in b && a.text === b.text && a.icon === b.icon
  return a.filled === b.filled && a.total === b.total
}

/**
 * Show `value` in the slot `id`; `null` takes the slot off the screen. Only a
 * value that differs marks the slot for drawing, so an owner may call this
 * whenever its number might have changed.
 */
export function setHudSlot(scene: Scene, id: string, value: HudSlotValue | null): void {
  const state = SessionState.get(scene, HudStateComponent)
  if (sameValue(state?.values.get(id) ?? null, value)) return
  const next = state ?? new HudStateComponent()
  if (value === null) next.values.delete(id)
  else next.values.set(id, value)
  next.dirty.add(id)
  SessionState.set(scene, next)
}
