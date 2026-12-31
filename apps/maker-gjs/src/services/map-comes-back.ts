import type { EntityDefinition, GameProjectData, LayerData, MapData } from '@pixelrpg/engine'
import { type SceneRect, sceneGeometry, sceneRects } from '@pixelrpg/gjs/atlas-geometry'
import { closeness, layMaps, newMapAt, savedCorner } from '@pixelrpg/gjs/atlas-layout'

import { withAtlasPosition } from './map-editor-data.ts'
import { buildAtlasScenes, savedAtlasPlace } from './project-loader.ts'

/** What of a map did not come back with it, because the game went on without it. */
export interface NotMended {
  /** Tiles of a sheet that was deleted since. */
  readonly tiles: number
  /** Things and people whose entry in the Library was deleted since. */
  readonly things: number
  /** What on it leads to a map that is not there. */
  readonly doorsNowhere: number
  /** Something led to it once, and nothing does now. */
  readonly isCutOff: boolean
}

export const isWhole = ({ tiles, things, doorsNowhere, isCutOff }: NotMended): boolean =>
  tiles + things + doorsNowhere === 0 && !isCutOff

const isKnown = (list: readonly { id: string }[] | undefined, id: string) => !!list?.some((entry) => entry.id === id)

/**
 * `map` without what the game no longer has. A tile without its sheet and a
 * thing without its entry would only be broken places nobody can repair.
 */
export function withoutWhatIsGone(
  map: MapData,
  { spriteSets, entityLibrary }: Pick<GameProjectData, 'spriteSets' | 'entityLibrary'>,
): { map: MapData; tiles: number; things: number } {
  let tiles = 0
  const layers = map.layers.map((layer): LayerData => {
    const sprites = layer.sprites?.filter(({ spriteSetId }) => !spriteSetId || isKnown(spriteSets, spriteSetId))
    tiles += (layer.sprites?.length ?? 0) - (sprites?.length ?? 0)
    return sprites ? { ...layer, sprites } : layer
  })
  const placed = map.objectPlacements
  const objectPlacements = placed?.filter(({ defId }) => !defId || isKnown(entityLibrary, defId))
  return {
    map: {
      ...map,
      layers,
      ...(map.spriteSets && { spriteSets: map.spriteSets.filter(({ id }) => isKnown(spriteSets, id)) }),
      ...(objectPlacements && { objectPlacements }),
    },
    tiles,
    things: (placed?.length ?? 0) - (objectPlacements?.length ?? 0),
  }
}

/** `map` where it lies in the atlas, or beside `others` when one of them lies there too, where it would hide it. */
export function onFreeSpot(map: MapData, others: readonly MapData[]): MapData {
  // The place of a map that was never moved depends on how many come before it.
  const scenes = buildAtlasScenes([...others, map])
  const cards = sceneRects(scenes)
  const [card, scene] = [cards.pop(), scenes.pop()]
  const isOver = (one: SceneRect, other: SceneRect) =>
    one.x < other.x + other.w && other.x < one.x + one.w && one.y < other.y + other.h && other.y < one.y + one.h
  if (!card || !scene || !cards.some((other) => isOver(card, other))) return map
  return nearTo(map, others, (_laid, closer) => middleOf(layMaps([scene], closer)[0]))
}

/**
 * A new `map` in World: as near as there is room to the door that leads there, or
 * to the middle of the world when none does. It is as far from `others` as is
 * usual there, because a map saved closer would draw them all apart.
 */
export function newInWorld(
  map: MapData,
  door: { readonly mapId: string; readonly tileX: number; readonly tileY: number } | undefined,
  others: readonly MapData[],
): MapData {
  return nearTo(map, others, (laid) => {
    const index = others.findIndex(({ id }) => id === door?.mapId)
    if (!door || index < 0) return middleOf(around(laid))
    const from = buildAtlasScenes(others)[index]
    const { x: left, y: top } = from.origin ?? { x: 0, y: 0 }
    return {
      x: laid[index].x + (door.tileX - left) * from.tilePx,
      y: laid[index].y + (door.tileY - top) * from.tilePx,
    }
  })
}

const middleOf = ({ x, y, w, h }: SceneRect) => ({ x: x + w / 2, y: y + h / 2 })

function around(rects: readonly SceneRect[]): SceneRect {
  const [x, y] = [Math.min(...rects.map((one) => one.x)), Math.min(...rects.map((one) => one.y))]
  const [right, bottom] = [
    Math.max(...rects.map((one) => one.x + one.w)),
    Math.max(...rects.map((one) => one.y + one.h)),
  ]
  return { x, y, w: right - x, h: bottom - y }
}

/** `map` as near to a place among `others` as they leave room, where both are as World draws them. */
function nearTo(
  map: MapData,
  others: readonly MapData[],
  middle: (laid: readonly SceneRect[], closer: number) => { x: number; y: number },
): MapData {
  const scenes = buildAtlasScenes([...others, map])
  const scene = scenes.pop()
  if (!scene || scenes.length === 0) return map
  const closer = closeness(scenes)
  const laid = layMaps(scenes, closer)
  const place = newMapAt(sceneGeometry(scene), middle(laid, closer), laid)
  const { x, y } = savedAtlasPlace(map, savedCorner(scene, place, closer))
  return { ...map, editorData: withAtlasPosition(map.editorData, Math.round(x), Math.round(y)) }
}

/** How many doors of `map` lead to a map that is not among `maps`. */
export function doorsToNowhere(
  map: MapData,
  maps: ReadonlySet<string>,
  resolve: (placement: NonNullable<MapData['objectPlacements']>[number]) => EntityDefinition | null | undefined,
): number {
  return (map.objectPlacements ?? []).filter((placement) => {
    const door = resolve(placement)?.components.find(({ type }) => type === 'teleport')
    const target = (door as { targetMapId?: unknown } | undefined)?.targetMapId
    return typeof target === 'string' && target !== '' && target !== map.id && !maps.has(target)
  }).length
}
