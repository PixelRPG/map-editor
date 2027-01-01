import {
  DEFAULT_LAYER_PLANE,
  fillOf,
  isLayerDataVisible,
  type MapData,
  type MapFloor,
  type MapResource,
  sameJsonValue,
  SetMapFloorCommand,
  terrainCatalogForMap,
  type TileSprite,
} from '@pixelrpg/engine'

import type { ProjectStore } from '../../services/project-store.ts'
import type { Asked } from '../asked.ts'
import { mapOnData, type Sheets, type Tile } from './map-canvas.ts'
import { floorAsked } from './new-maps.ts'
import type { Work } from './work.ts'

/** Another ground for a map, by the tile the eraser gives back; `null` where it names none. The tiles are in `PaintChange`. */
export interface FloorChange {
  readonly mapId: string
  readonly before: MapFloor | null
  readonly after: MapFloor | null
}

/**
 * Lays another ground on all of a map of the copy. It comes in the place of the old one under whatever lies or stands
 * there: a path with its edges stays a path.
 */
export function giveGround(map: MapData, asked: Asked, { names, ground, sheets }: Work): void {
  const old = fillOf(map)
  if (!old) asked.refuse('ground', `has nothing to take the place of: the ground of ${map.id} has holes. "paint" it`)
  const { spriteSetId, floorSpriteId: spriteId } = floorAsked(asked, sheets, map)
  const layers = map.layers.filter((layer) => (layer.plane ?? DEFAULT_LAYER_PLANE) === 'ground')
  const shut = layers.find((layer) => layer.locked || !isLayerDataVisible(layer))
  if (shut) asked.refuse('ground', `is on the layer "${shut.name}", which is locked in the maker, or hidden`)
  const isOld = oldGround(old.sprite, sheets)
  for (const layer of layers) {
    layer.sprites = layer.sprites?.map((sprite) => {
      if (!isOld(sprite)) return sprite
      // An animation would show the pictures it always had.
      const { animationId: _, ...kept } = sprite
      return { ...kept, spriteSetId, spriteId }
    })
  }
  map.floor = { layerId: old.layerId, spriteSetId, spriteId }
  const resource = mapOnData(map, sheets)
  ground.set(map.id, resource)
  const edged = withOwnEdges(
    layers.flatMap(({ sprites = [] }) => sprites),
    resource,
  )
  if (edged.length > 0) {
    names.draft.notes.push(
      `${edged.join(', ')} on ${map.id} ${edged.length > 1 ? 'have' : 'has'} edges drawn with a ground of their own, and they stay as they are.`,
    )
  }
}

/** Whether a tile is the old ground: that picture, or another one of the name, for a meadow has several. */
function oldGround({ spriteSetId, spriteId }: TileSprite, sheets: Sheets): (sprite: TileSprite) => boolean {
  const sprites = sheets.get(spriteSetId)?.data?.sprites ?? []
  const name = sprites.find(({ id }) => id === spriteId)?.name
  const ids = new Set([spriteId, ...sprites.filter((one) => name && one.name === name).map(({ id }) => id)])
  return (sprite) => sprite.spriteSetId === spriteSetId && ids.has(sprite.spriteId)
}

/** The grounds whose edge is among `sprites` and hides the floor, as a pond whose shore is drawn with grass. */
function withOwnEdges(sprites: readonly TileSprite[], resource: MapResource): string[] {
  const catalog = terrainCatalogForMap(resource)
  const edged = sprites.flatMap(({ spriteSetId, spriteId }) => {
    const terrain = catalog.terrainOfSprite(spriteSetId, spriteId)
    return terrain && !terrain.overlay && !terrain.members?.includes(spriteId) ? [terrain.name] : []
  })
  return [...new Set(edged)]
}

/** What is seen of `map` once `tiles` were painted and the letters do not show: the shore of a lake has a ground too. */
export function edgesSeen({ layers }: MapData, tiles: readonly Tile[], resource: MapResource): string[] {
  const painted = new Set(tiles.map(({ x, y }) => `${x},${y}`))
  const sprites = layers.flatMap((layer) => (layer.sprites ?? []).filter(({ x, y }) => painted.has(`${x},${y}`)))
  return withOwnEdges(sprites, resource).map(
    (name) => `${name} has an edge drawn with a ground of its own, and a strip of that is seen beside any other.`,
  )
}

const floorOf = ({ floor }: MapData): MapFloor | null => floor ?? null

export function floorBetween(before: MapData | undefined, after: MapData): FloorChange[] {
  if (!before || sameJsonValue(floorOf(before), floorOf(after))) return []
  return [{ mapId: after.id, before: floorOf(before), after: floorOf(after) }]
}

/** The same in the game, for friends as well. */
export const changeFloor = (store: ProjectStore, { mapId, before, after }: FloorChange): boolean =>
  store.editMap(mapId, () => new SetMapFloorCommand({ before, after }))

/** Gives a map of the copy the ground it named before `change`. `false`: it was changed again since. */
export function floorTakenBack(maps: readonly MapData[], { mapId, before, after }: FloorChange): boolean {
  const map = maps.find(({ id }) => id === mapId)
  if (!map || sameJsonValue(floorOf(map), before)) return true
  if (!sameJsonValue(floorOf(map), after)) return false
  if (before) map.floor = before
  else delete map.floor
  return true
}
