import type { EntityDefinition, GameProjectData, LayerData, MapData } from '@pixelrpg/engine'

import { savedAtlasPlace } from './project-loader.ts'
import { freeAtlasSlot } from './project-store-maps.ts'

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

/** `map` where it was in the atlas, or beside the others when a map lies there now. */
export function onFreeSlot(
  map: MapData,
  corner: { readonly x: number; readonly y: number },
  others: readonly { readonly x: number; readonly y: number }[],
): MapData {
  const isTaken = others.some(({ x, y }) => Math.abs(x - corner.x) < 40 && Math.abs(y - corner.y) < 40)
  if (!isTaken) return map
  const place = savedAtlasPlace(map, freeAtlasSlot(others))
  return { ...map, editorData: { ...map.editorData, atlasX: place.x, atlasY: place.y } }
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
