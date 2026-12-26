import type { EntityDefinition, GameProjectData, LayerData, MapData } from '@pixelrpg/engine'
import { nearestFreePlace, type SceneRect, sceneRects } from '@pixelrpg/gjs/atlas-geometry'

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

/** Room for a name between two cards, in atlas space. */
const CARD_GAP = 12

/** `map` where it lies in the atlas, or beside `others` when one of them lies there too, where it would hide it. */
export function onFreeSpot(map: MapData, others: readonly MapData[]): MapData {
  // The place of a map that was never moved depends on how many come before it.
  const cards = sceneRects(buildAtlasScenes([...others, map]))
  const card = cards.pop()
  const isOver = (one: SceneRect, other: SceneRect) =>
    one.x < other.x + other.w && other.x < one.x + one.w && one.y < other.y + other.h && other.y < one.y + one.h
  if (!card || !cards.some((other) => isOver(card, other))) return map
  const middle = { x: card.x + card.w / 2, y: card.y + card.h / 2 }
  const free = nearestFreePlace({ w: card.w, h: card.h }, middle, cards, { gap: CARD_GAP, min: { x: 0, y: 0 } })
  const { x, y } = savedAtlasPlace(map, free)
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
