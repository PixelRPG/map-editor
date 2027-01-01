import {
  type Command,
  DEFAULT_LAYER_PLANE,
  fillOf,
  isLayerDataVisible,
  type LayerData,
  type MapData,
  type MapFloor,
  type MapResource,
  PaintCellsCommand,
  SetMapFloorCommand,
  type SpriteDataMap,
  type SpriteSetData,
  type SpriteSetResource,
  terrainCatalogForMap,
  type TileSprite,
} from '@pixelrpg/engine'

import { paintedBetween } from './painted-between.ts'
import { floorCandidates, floorName, innerTileOf } from './project-store-maps.ts'
import type { ProjectStore } from './project-store.ts'
import type { PictureRef } from './sheet-users.ts'

type Sheets = ReadonlyMap<string, Pick<SpriteSetResource, 'data'>>

/** Why a map cannot get another ground. */
export type GroundProblem =
  /** There is no one ground that another could take the place of. */
  | { readonly kind: 'holes' }
  /** The layer of this name is locked, or hidden. */
  | { readonly kind: 'shut'; readonly layer: string }

const groundLayers = ({ layers }: MapData) => layers.filter(({ plane = DEFAULT_LAYER_PLANE }) => plane === 'ground')

export function groundProblem(map: MapData): GroundProblem | null {
  if (!fillOf(map)) return { kind: 'holes' }
  const shut = groundLayers(map).find((layer) => layer.locked || !isLayerDataVisible(layer))
  return shut ? { kind: 'shut', layer: shut.name } : null
}

/** What a sheet has that can lie everywhere, each name once. A sheet of furniture has none. */
export function groundsOfSheet(data: SpriteSetData): { readonly spriteId: number; readonly name: string }[] {
  const hasGround = data.floorSpriteId !== undefined || data.terrains?.some((one) => innerTileOf(one) !== undefined)
  if (data.kind === 'character' || !hasGround) return []
  const named = floorCandidates(data).flatMap((spriteId) => {
    const name = floorName(data, spriteId)
    return name ? [{ spriteId, name }] : []
  })
  return named.filter(({ name }, at) => named.findIndex((one) => one.name === name) === at)
}

/** Whether a tile shows the ground `ref`: that picture, or another one of the name, for a meadow has several. */
export function showsGround({ spriteSetId, spriteId }: PictureRef, sheets: Sheets): (tile: PictureRef) => boolean {
  const sprites = sheets.get(spriteSetId)?.data?.sprites ?? []
  const name = sprites.find(({ id }) => id === spriteId)?.name
  const ids = new Set([spriteId, ...sprites.filter((one) => name && one.name === name).map(({ id }) => id)])
  return (tile) => tile.spriteSetId === spriteSetId && ids.has(tile.spriteId)
}

/**
 * `map` with another ground everywhere, in the place of the old one under whatever lies or stands there: a path with
 * its edges stays a path. `map` stays as it is. Ask {@link groundProblem} first.
 */
export function withGround(map: MapData, { spriteSetId, spriteId }: PictureRef, sheets: Sheets): MapData {
  const old = fillOf(map)
  if (!old) return map
  const isOld = showsGround(old.sprite, sheets)
  const laid = (tile: SpriteDataMap): SpriteDataMap => {
    if (!isOld(tile)) return tile
    // An animation would show the pictures it always had.
    const { animationId: _, ...kept } = tile
    return { ...kept, spriteSetId, spriteId }
  }
  const changed = new Set(groundLayers(map))
  const layers = map.layers.map(
    (layer): LayerData =>
      changed.has(layer) && layer.sprites ? { ...layer, sprites: layer.sprites.map(laid) } : layer,
  )
  return { ...map, layers, floor: { layerId: old.layerId, spriteSetId, spriteId } }
}

/** The grounds whose edge is among `tiles` and hides the floor, as a pond whose shore is drawn with grass. */
export function withOwnEdges(tiles: readonly TileSprite[], resource: MapResource): string[] {
  const catalog = terrainCatalogForMap(resource)
  const edged = tiles.flatMap(({ spriteSetId, spriteId }) => {
    const terrain = catalog.terrainOfSprite(spriteSetId, spriteId)
    if (!terrain || terrain.overlay || terrain.members?.includes(spriteId)) return []
    return innerTileOf(terrain) === spriteId ? [] : [terrain.name]
  })
  return [...new Set(edged)]
}

/** The names of the grounds on a map that keep the edge they have, whatever is laid around them. */
export function edgesThatStay(resource: MapResource): string[] {
  resource.syncShadowToMapData()
  const tiles = groundLayers(resource.mapData).flatMap(({ sprites = [] }) => sprites)
  return withOwnEdges(tiles, resource)
}

/** The commands that lay another ground on a map: what is seen first, the rest belongs to it. None where it is there. */
export function groundSteps(map: MapData, ground: PictureRef, sheets: Sheets): Command[] {
  const after = withGround(map, ground, sheets)
  const cells = paintedBetween(map, after)?.cells ?? []
  const [first] = cells
  if (!first) return []
  const before: MapFloor | null = map.floor ?? null
  return [
    new PaintCellsCommand({ layerId: first.layerId, label: { verb: 'paint' }, cells: [...cells] }),
    new SetMapFloorCommand({ before, after: after.floor ?? null }),
  ]
}

/** Lay another ground on the open map, as one step; `null` when nothing was changed. */
export function layGround(
  store: Pick<ProjectStore, 'mapSheets' | 'resource' | 'stepOnOpenMap'>,
  mapId: string,
  ground: PictureRef,
): Command | null {
  const sheets: Sheets = store.resource?.spriteSets ?? new Map()
  return store.stepOnOpenMap(
    mapId,
    (map) => groundSteps(map, ground, sheets),
    () => store.mapSheets.attach(mapId, [ground.spriteSetId]),
  )
}
