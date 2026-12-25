import { HUD_ANCHORS, type HudAnchor, type HudSlotSpec } from '../game-systems/hud-slot-spec.ts'
import type { UiHud } from '../types/data/ProjectUi.ts'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isHudAnchor(value: unknown): value is HudAnchor {
  return (HUD_ANCHORS as readonly unknown[]).includes(value)
}

/**
 * What is wrong with a value for `ui.hud`; empty = usable. A slot id or a key
 * this build does not know is no error: a newer one may have written it.
 */
export function uiHudErrors(value: unknown): string[] {
  if (!isRecord(value)) return ['hud is not an object']
  const errors: string[] = []
  for (const [id, slot] of Object.entries(value)) {
    if (!isRecord(slot)) {
      errors.push(`hud.${id} is not an object`)
      continue
    }
    if (slot.hidden !== undefined && typeof slot.hidden !== 'boolean')
      errors.push(`hud.${id}.hidden must be a yes or no`)
    if (slot.anchor !== undefined && !isHudAnchor(slot.anchor)) {
      errors.push(`hud.${id}.anchor must be one of ${HUD_ANCHORS.join(', ')}`)
    }
  }
  return errors
}

/**
 * The slots to draw, in drawing order: what the game systems declare, with the
 * project's say over it. This is the one place that applies `ui.hud`. A file
 * edited by hand may hold anything, so an unusable choice counts as none.
 * A slot with a place of the author's keeps to it.
 */
export function chosenHudSlots(declared: readonly HudSlotSpec[], hud: UiHud | undefined): HudSlotSpec[] {
  const chosen: HudSlotSpec[] = []
  for (const slot of declared) {
    const choice: unknown = isRecord(hud) && Object.hasOwn(hud, slot.id) ? hud[slot.id] : undefined
    const { hidden, anchor } = isRecord(choice) ? choice : {}
    if (hidden === true) continue
    if (!isHudAnchor(anchor)) {
      chosen.push(slot)
      continue
    }
    const { near: _near, ...placed } = slot
    chosen.push({ ...placed, anchor })
  }
  return chosen.sort((a, b) => a.order - b.order)
}
