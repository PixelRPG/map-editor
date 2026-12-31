import type { WornSheet } from '@pixelrpg/engine'

import type { ProjectStore } from './project-store.ts'

/**
 * The form in which the sheets `drawn` were made is closed: what no item, thing or map uses goes again. What
 * it held last, `worn`, can be brought back for a while, for somebody may have closed it by mistake.
 */
export function clearDrawings(
  store: Pick<ProjectStore, 'deleteSpriteSet'>,
  drawn: readonly string[],
  worn: readonly WornSheet[],
): void {
  for (const id of drawn) {
    store.deleteSpriteSet(id, { isUndo: !worn.some(({ spriteSetId }) => spriteSetId === id) })
  }
}
