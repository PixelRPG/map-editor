import { isInBounds, type MapData } from '@pixelrpg/engine'

import type { PlacedThing } from './placed-things.ts'
import type { ProjectStore } from './project-store.ts'
import { goneOnMaps } from './things-gone.ts'
import type { UndoOffer } from './undo-toasts.ts'

/** What was taken off, and the way back for all maps at once. */
export interface TakenOff {
  readonly count: number
  /** The names of the maps it lay on, in their order; never empty. */
  readonly mapNames: readonly string[]
  readonly offer: UndoOffer
}

type Store = Pick<ProjectStore, 'data' | 'mapDatas' | 'takeOffMap' | 'putOnMaps' | 'deletionSteps' | 'goneThings'>

/**
 * Take off every map what has no entry in the Library any more. `null` when
 * there is nothing. Not a step of any map: its arrow brings nothing back that
 * the Library does not have, so the offer here is the one way back.
 */
export function takeGoneOff(store: Store): TakenOff | null {
  const { data } = store
  const found = data ? goneOnMaps(data, store.mapDatas()) : []
  if (found.length === 0) return null
  const places = found.flatMap(({ map, placements }) =>
    placements.map(
      (placement): PlacedThing => ({
        mapId: map.id,
        placement,
        wasBeyond: !isInBounds(map, placement.tileX, placement.tileY),
      }),
    ),
  )
  // A new thing with such an id would stand where the Undo puts the old ones.
  for (const { placement } of places) if (placement.defId) store.goneThings.add(placement.defId)
  store.deletionSteps.leaveOut(places.map((place) => store.takeOffMap(place)))
  return {
    count: places.length,
    mapNames: found.map(({ map }) => map.name?.trim() || map.id),
    offer: {
      undo: () => store.deletionSteps.leaveOut(store.putOnMaps(places)),
      left: () => places.some((place) => isAway(place, store.mapDatas())),
    },
  }
}

/** Not where the map itself is gone: nothing goes back there. */
function isAway({ mapId, placement }: PlacedThing, maps: readonly MapData[]): boolean {
  const map = maps.find(({ id }) => id === mapId)
  return !!map && !map.objectPlacements?.some(({ id }) => id === placement.id)
}
