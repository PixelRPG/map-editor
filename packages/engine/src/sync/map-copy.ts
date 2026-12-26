/**
 * One map as the host has it, for a guest whose own came out different. Small:
 * the tiles go as runs, so a big map is no more than some thousand numbers.
 */

import { isMapSize, packedTilesError } from '../commands/resize-map.check.ts'
import { MapFormat } from '../format/MapFormat.ts'
import { type TakenOffMap, takenOff } from '../services/friends-work.ts'
import { boundsOf, type MapBounds } from '../services/map-bounds.ts'
import { type PackedTiles, packTiles, unpackTiles } from '../services/map-cut.ts'
import { copyHistory, type TileHistoryCopy } from '../services/tile-history-copy.ts'
import { historyCopyError } from './received-history.ts'
import type { LayerData, MapData, ObjectPlacement, SpriteDataMap, ZoneData } from '../types/data/index.ts'

/** All that an edit of a map can change (`mapDigest`), and its past as in `ProjectSnapshot.maps`. */
export interface MapCopy extends MapBounds {
  /** Without their tiles, which are in {@link tiles}. */
  layers: LayerData[]
  tiles: PackedTiles[]
  objectPlacements?: ObjectPlacement[]
  zones?: ZoneData[]
  taken?: TakenOffMap
  history?: TileHistoryCopy
}

/** To be sent at once: it shares what is in it with the map. */
export function copyMap(map: MapData): MapCopy {
  const { objectPlacements, zones } = map
  const [taken, history] = [takenOff(map), copyHistory(map)]
  return {
    ...boundsOf(map),
    layers: map.layers.map(({ sprites: _, ...layer }) => layer),
    tiles: map.layers.map((layer) => packTiles(layer)).filter(({ runs }) => runs.length > 0),
    ...(objectPlacements ? { objectPlacements } : {}),
    ...(zones ? { zones } : {}),
    ...(taken ? { taken } : {}),
    ...(history ? { history } : {}),
  }
}

/** The layers of a sound copy, with their tiles. */
export function unpackLayers({ layers, tiles }: MapCopy): LayerData[] {
  const packed = new Map(tiles.map((entry) => [entry.layerId, entry]))
  return layers.map((layer) => {
    const its = packed.get(layer.id)
    if (!its) return layer
    const sprites = [...unpackTiles(its)].flatMap(({ x, y, stack }) =>
      stack.map((sprite): SpriteDataMap => ({ x, y, ...sprite })),
    )
    return { ...layer, sprites }
  })
}

/** What a map needs besides, and what no copy changes. */
const FRAME = { id: 'copy', name: 'copy', version: '1.0.0', tileWidth: 1, tileHeight: 1 }

/** Why `value` cannot take the place of what is on a map, or `null` when it can. It comes from somebody else. */
export function mapCopyError(value: unknown): string | null {
  const copy = value as MapCopy | null | undefined
  if (!copy || !isMapSize(copy)) return 'no map can have this size'
  const wrong = packedTilesError(copy.tiles)
  if (wrong) return wrong
  if (copy.history !== undefined) {
    const error = historyCopyError(copy.history)
    if (error) return error
  }
  const { columns, rows, origin, layers, objectPlacements, zones } = copy
  try {
    MapFormat.validate({ ...FRAME, columns, rows, origin, layers, objectPlacements, zones } as MapData)
  } catch (error) {
    return (error as Error).message
  }
  return null
}
