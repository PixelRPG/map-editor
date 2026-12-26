import { MapEditorComponent } from '../components/map-editor.component.ts'
import type { MapResource } from '../resource/MapResource.ts'
import type { TileCoord } from './actor-tile.ts'
import { isInBounds, type MapBounds, mapLeft, mapTop } from './map-bounds.ts'
import { getSpritesAt } from './map-editor-shadow.service.ts'
import { isTileOpen } from './tile-entry.ts'
import { tilePropertiesAt } from './tile-surface.ts'

/**
 * Where the hero begins on a map without a spawn point: the free tile nearest
 * to its middle, not a wall, not water, with nothing standing on it and, if
 * there is one, with some ground. Where no enemy sees the hero, if there is
 * such a tile. Asks only the map, never the view, so it is the same tile for
 * everybody who plays the game, in the maker and elsewhere.
 */
export function startTile(
  mapResource: MapResource,
  isTaken: (tile: TileCoord) => boolean,
  isSeen: (tile: TileCoord) => boolean = () => false,
): TileCoord {
  const map = mapResource.mapData
  if (!map) return { tileX: 0, tileY: 0 }
  const middle = {
    tileX: mapLeft(map) + Math.floor(map.columns / 2),
    tileY: mapTop(map) + Math.floor(map.rows / 2),
  }
  const isFree = (tile: TileCoord): boolean => {
    const { tileX, tileY } = tile
    if (isTaken(tile) || !isTileOpen(mapResource, tileX, tileY, true)) return false
    return tilePropertiesAt(mapResource, tileX, tileY).surface !== 'water'
  }
  // The nearest of each kind: painted and unseen, painted, unseen, any.
  const best: (TileCoord | undefined)[] = []
  for (const tile of nearestFirst(middle, map)) {
    if (!isFree(tile)) continue
    const kind = (isPainted(mapResource, tile) ? 0 : 2) + (isSeen(tile) ? 1 : 0)
    if (kind === 0) return tile
    best[kind] ??= tile
  }
  return best.find((tile) => tile !== undefined) ?? middle
}

/** Every tile of the map, in rings around `middle`; within a ring the closest first, then row by row. */
function* nearestFirst(middle: TileCoord, map: MapBounds): Iterable<TileCoord> {
  for (let ring = 0; ring <= Math.max(map.columns, map.rows); ring++) {
    const tiles: TileCoord[] = []
    for (let dy = -ring; dy <= ring; dy++) {
      const isEdge = Math.abs(dy) === ring
      for (let dx = -ring; dx <= ring; dx += isEdge ? 1 : Math.max(1, 2 * ring)) {
        const tileX = middle.tileX + dx
        const tileY = middle.tileY + dy
        if (isInBounds(map, tileX, tileY)) tiles.push({ tileX, tileY })
      }
    }
    const far = ({ tileX, tileY }: TileCoord) => (tileX - middle.tileX) ** 2 + (tileY - middle.tileY) ** 2
    yield* tiles.sort((a, b) => far(a) - far(b))
  }
}

function isPainted(mapResource: MapResource, { tileX, tileY }: TileCoord): boolean {
  return (mapResource.mapData?.layers ?? []).some((layer) => {
    const editor = mapResource.getTileMapForLayer(layer.id)?.get(MapEditorComponent)
    if (editor) return getSpritesAt(editor, tileX, tileY, layer.id).length > 0
    return layer.sprites?.some(({ x, y }) => x === tileX && y === tileY) ?? false
  })
}
