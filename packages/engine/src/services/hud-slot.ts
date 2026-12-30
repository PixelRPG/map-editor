import type { Entity, Scene } from 'excalibur'
import { type HudSlotValue, HudStateComponent, hudValueKey } from '../components/hud-state.component.ts'
import { SessionState } from '../utils/session-state.ts'

function sameValue(a: HudSlotValue | null, b: HudSlotValue | null): boolean {
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return a === b
  return hudValueKey(a) === hudValueKey(b)
}

/**
 * Show `value` in the slot `id`; `null` takes the slot off the screen. Only a
 * value that differs marks the slot for drawing, so an owner may call this
 * whenever its number might have changed. `about` is who and what on the map it
 * speaks of, which has to stay in sight.
 */
export function setHudSlot(scene: Scene, id: string, value: HudSlotValue | null, about: readonly Entity[] = []): void {
  const state = SessionState.get(scene, HudStateComponent)
  const known = state?.about.get(id) ?? []
  const sameAbout = known.length === about.length && known.every((entity, i) => entity === about[i])
  if (sameAbout && sameValue(state?.values.get(id) ?? null, value)) return
  const next = state ?? new HudStateComponent()
  if (value === null) next.values.delete(id)
  else next.values.set(id, value)
  if (about.length === 0) next.about.delete(id)
  else next.about.set(id, about)
  next.dirty.add(id)
  SessionState.set(scene, next)
}
