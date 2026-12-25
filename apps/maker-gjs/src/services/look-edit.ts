import type { UiSkin } from '@pixelrpg/engine'

import { usableSkin } from './look-page.model.ts'
import type { ProjectStore } from './project-store.ts'
import type { UndoOffer } from './undo-toasts.ts'

/**
 * Change the project's skin through the store, which saves it, sends it to
 * everyone in the session and redraws a running game. `report` gets the way
 * back. A change that changes nothing is neither written nor reported.
 */
export function editSkin(
  store: Pick<ProjectStore, 'data' | 'setUi'>,
  change: (skin: UiSkin) => UiSkin,
  report: (offer: UndoOffer) => void,
): void {
  if (!store.data) return
  const stored = store.data.ui?.skin
  const before = usableSkin(stored)
  const after = change(before)
  if (JSON.stringify(after) === JSON.stringify(before)) return
  if (!store.setUi({ section: 'skin', value: after })) return
  type Key = keyof UiSkin
  const keys = (Object.keys({ ...before, ...after }) as Key[]).filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  )
  report({
    // Only what this step changed: somebody else may have chosen something since.
    undo: () => void store.setUi({ section: 'skin', value: stored ? before : null, before: after }),
    left: () => JSON.stringify(keys.map((key) => store.data?.ui?.skin?.[key])),
  })
}
