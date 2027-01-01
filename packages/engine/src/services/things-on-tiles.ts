import { getComponentData, resolvePlacementDefinition } from '../entity/data-access.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { EntityDefinition } from '../types/data/index.ts'
import { tileKey } from './blocked-tiles.ts'

/** The things on the tiles `keys`, each with its tile. */
export function thingsOn(
  map: MapResource,
  library: readonly EntityDefinition[] | undefined,
  keys: ReadonlySet<string>,
  without?: string,
): [string, EntityDefinition | null][] {
  return (map.mapData.objectPlacements ?? []).flatMap((placement) => {
    const key = tileKey(placement.tileX, placement.tileY)
    return keys.has(key) && placement.id !== without
      ? [[key, resolvePlacementDefinition(placement, library ?? [])]]
      : []
  })
}

/** Something solid, or something that goes off as soon as the hero stands there. "near" is not about the one tile. */
export function isInTheWay(thing: EntityDefinition | null): boolean {
  if (!thing) return false
  const collision = getComponentData(thing, 'collision')
  if (collision && collision.blocking !== false) return true
  const on = getComponentData(thing, 'trigger')?.on
  return on !== undefined && on !== 'action-button' && on !== 'near'
}
