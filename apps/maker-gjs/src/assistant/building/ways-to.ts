import {
  type Arrival,
  type EntityDefinition,
  findArrivals,
  getComponentData,
  isPerson,
  type MapData,
  type ObjectPlacement,
  resolvePlacementDefinition,
} from '@pixelrpg/engine'
import { readDoorTeleport } from '@pixelrpg/gjs/door-target'

import type { GameFacts } from '../game-facts.ts'

/** Something that takes the hero to a place. */
export interface Way {
  readonly to: Arrival
  /** Where it stands; absent for an item or a scene. */
  readonly from?: { readonly map: MapData; readonly placement: ObjectPlacement; readonly thing: EntityDefinition }
}

/** Whatever takes the hero to `mapId` from elsewhere: a door, a talk, an item, a scene. With `isMeant` only to some places, and also from there. */
export function waysTo(mapId: string, { data, maps }: GameFacts, isMeant?: (to: Arrival) => boolean): Way[] {
  const library = data.entityLibrary ?? []
  return findArrivals(data, maps)
    .filter((to) => to.mapId === mapId && (isMeant ? isMeant(to) : to.from?.mapId !== mapId))
    .map((to): Way => {
      const map = maps.find(({ id }) => id === to.from?.mapId)
      const placement = map?.objectPlacements?.find(({ id }) => id === to.from?.placementId)
      const thing = placement && resolvePlacementDefinition(placement, library)
      return map && placement && thing ? { to, from: { map, placement, thing } } : { to }
    })
}

/** Whether it is a door and nothing else, which is of no use without the place behind it. */
export const isOnlyDoor = ({ from }: Way): boolean =>
  !!from &&
  !isPerson(from.thing) &&
  readDoorTeleport(from.thing.components) !== null &&
  !from.thing.states?.length &&
  !hasActions(from.thing)

export function wayTold({ from }: Way): string {
  if (!from) return 'an item or a scene'
  const { map, placement, thing } = from
  return `"${thing.name}" at ${map.id} ${placement.tileX},${placement.tileY}`
}

function hasActions(thing: EntityDefinition): boolean {
  const actions = getComponentData(thing, 'actions')?.actions
  return Array.isArray(actions) && actions.length > 0
}
