import type { UiHud, UiHudSlot } from '@pixelrpg/engine'

import { type LookScreenEdit, offeredSlots, usableHud, usableScreen, withDisplay } from './look-screen.model.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

type Store = Pick<ProjectStore, 'data' | 'setUi'>
type Entries = ReadonlyMap<string, UiHudSlot | undefined>

/**
 * Carry out one choice about the screen through the store, which saves it,
 * sends it to everyone in the session and tells a running game. `report` gets
 * the way back. A choice that changes nothing is neither written nor reported.
 */
export function editScreen(store: Store, edit: LookScreenEdit, report: (offer: UndoOffer) => void): void {
  if (!store.data) return
  if (edit.kind === 'picture') {
    const before = usableScreen(store.data.ui?.screen)
    const after = edit.size === 'fill' ? null : ({ zoom: 'fixed', resolution: edit.size } as const)
    const same = after ? JSON.stringify(after) === JSON.stringify(before) : before?.zoom !== 'fixed'
    if (same || !store.setUi({ section: 'screen', value: after })) return
    report({
      undo: () => void store.setUi({ section: 'screen', value: before, before: after }),
      left: () => JSON.stringify(store.data?.ui?.screen),
    })
    return
  }
  const hud = usableHud(store.data.ui?.hud)
  const slots = offeredSlots(store.data).filter(({ id }) => edit.kind === 'default-displays' || id === edit.id)
  const before: Entries = new Map(slots.map(({ id }) => [id, hud[id]]))
  const after: Entries = new Map(
    slots.map((slot) => [slot.id, edit.kind === 'display' ? withDisplay(slot, hud[slot.id], edit) : undefined]),
  )
  if (JSON.stringify([...before]) === JSON.stringify([...after]) || !setEntries(store, after)) return
  // Only these displays go back: somebody else may have moved another one since.
  report({
    undo: () => void setEntries(store, before),
    left: () => JSON.stringify(slots.map(({ id }) => usableHud(store.data?.ui?.hud)[id])),
  })
}

/** Say something else about some displays; what is said about others stays, also about those of a system that is off. */
function setEntries(store: Store, entries: Entries): boolean {
  const next: UiHud = { ...usableHud(store.data?.ui?.hud) }
  for (const [id, entry] of entries) {
    if (entry) next[id] = entry
    else delete next[id]
  }
  return store.setUi({ section: 'hud', value: Object.keys(next).length > 0 ? next : null })
}
