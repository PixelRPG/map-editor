import type { GameProjectData, MapData } from '@pixelrpg/engine'

import type { GameMaps } from './game-maps.ts'
import type { MadeWithStep } from './made-with-steps.ts'
import { mapsParting } from './step-maps.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What undo and redo of a room need of the project (`ProjectStore`). */
export interface RoomStore {
  readonly data: GameProjectData | null
  mapDatas(): MapData[]
  readonly maps: Pick<GameMaps, 'whole' | 'removeMap'>
}

/**
 * The room `mapId` that was just made with one tap, by the step that led a door to it. It is deleted
 * and brought back like any other map.
 */
export function roomMade(
  store: RoomStore,
  mapId: string,
  /** The door leads there no more, and the room stays: somebody has worked in it. */
  sayKept: (name: string) => void,
): MadeWithStep {
  // As it was made, to see whether somebody has worked in it.
  const made = structuredClone(store.maps.whole(mapId))
  /** Brings it back; only while it is gone by an undo. */
  let gone: UndoOffer | null = null
  return {
    undone() {
      if (!made || !store.data) return
      const { go, stay } = mapsParting([made], store.data, store.mapDatas())
      for (const { entry, why } of stay) if (why === 'changed') sayKept(entry.name ?? mapId)
      // Not a map somebody deleted, so it is not kept for later.
      if (go.length > 0) gone = store.maps.removeMap(mapId, { isUndo: true })
    },
    beforeRedo() {
      if (gone?.left()) gone.undo()
      gone = null
    },
  }
}
