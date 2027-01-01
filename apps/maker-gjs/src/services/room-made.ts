import type { MapData } from '@pixelrpg/engine'

import type { GameMaps } from './game-maps.ts'
import type { MadeWithStep } from './made-with-steps.ts'
import { isSameRoom } from './room-behind.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What undo and redo of a room need of the project (`ProjectStore`). */
export interface RoomStore {
  mapDatas(): MapData[]
  readonly maps: Pick<GameMaps, 'mapsLeadingTo' | 'startMapId' | 'removeMap'>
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
  const mapNow = () => store.mapDatas().find(({ id }) => id === mapId)
  // As it was made, to see whether somebody has worked in it.
  const made = JSON.stringify(mapNow() ?? null)
  /** Brings it back; only while it is gone by an undo. */
  let gone: UndoOffer | null = null
  return {
    undone() {
      const map = mapNow()
      if (!map || store.maps.startMapId() === mapId || store.maps.mapsLeadingTo(mapId).length > 0) return
      if (!isSameRoom(map, JSON.parse(made) as MapData)) sayKept(map.name)
      // Not a map somebody deleted, so it is not kept for later.
      else gone = store.maps.removeMap(mapId, { isUndo: true })
    },
    beforeRedo() {
      if (gone?.left()) gone.undo()
      gone = null
    },
  }
}
