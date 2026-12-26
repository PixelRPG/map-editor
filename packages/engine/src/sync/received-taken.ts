import { entryCheckOf } from '../format/map-entries.ts'
import type { TakenLayer, TakenOffMap } from '../services/friends-work.ts'
import type { MapData, ObjectPlacement, SpriteDataMap } from '../types/data/index.ts'

/**
 * What came with the copy of `map` as taken off it, without anything a map
 * could not be opened with: it goes onto the map later, past every other check.
 */
export function receivedTaken(value: unknown, map: MapData): TakenOffMap {
  const { layers, things, deleted } = (value ?? {}) as Partial<Record<keyof TakenOffMap, unknown>>
  const ids = listOf(deleted).filter((id): id is string => typeof id === 'string')
  return {
    layers: listOf(layers).filter((layer): layer is TakenLayer => isLayer(layer, map)),
    things: listOf(things).filter((thing): thing is ObjectPlacement => isThing(thing, map)),
    ...(ids.length > 0 ? { deleted: ids } : {}),
  }
}

function listOf(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

/** Its layer may be gone as well; that is asked when the thing comes back. */
function isThing(value: unknown, map: MapData): boolean {
  const layerId = (value as Partial<ObjectPlacement> | null)?.layerId
  const layers = typeof layerId === 'string' ? [{ id: layerId }] : []
  return entryCheckOf('objectPlacements', { ...map, layers } as MapData)(value, 0) === null
}

function isLayer(value: unknown, map: MapData): boolean {
  const { layer, index, placements, spot } = (value ?? {}) as Partial<Record<keyof TakenLayer, unknown>>
  if (entryCheckOf('layers', map)(layer, 0) !== null) return false
  const { id, sprites } = layer as { id?: unknown; sprites?: unknown }
  const { below, above } = (spot ?? {}) as { below?: unknown; above?: unknown }
  const isNeighbour = (other: unknown) => other === null || typeof other === 'string'
  return (
    typeof id === 'string' &&
    (sprites === undefined || (Array.isArray(sprites) && sprites.every(isTile))) &&
    Number.isInteger(index) &&
    isNeighbour(below) &&
    isNeighbour(above) &&
    Array.isArray(placements) &&
    placements.every((thing) => isThing(thing, map) && thing.layerId === id)
  )
}

function isTile(value: unknown): value is SpriteDataMap {
  const { x, y } = (value ?? {}) as Partial<SpriteDataMap>
  return Number.isInteger(x) && Number.isInteger(y)
}
