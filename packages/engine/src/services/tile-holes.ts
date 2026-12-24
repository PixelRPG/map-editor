import type { CellSprites } from '../commands/paint-tile.command.ts'
import type { MapResource } from '../resource/MapResource.ts'
import { DEFAULT_LAYER_PLANE } from '../types/data/LayerData.ts'
import type { TileSprite } from './map-editor-shadow.service.ts'

/** Whether what lies under a sprite shows through its picture. */
export type HoleTest = (sprite: TileSprite) => boolean

/**
 * The test for a stroke on `layerId`. Only on the ground: a tree at hero
 * height already has the ground of the layer below behind it, and keeping
 * the wall it replaces would leave a wall nobody sees.
 */
export function holesOnLayer(mapResource: MapResource | null | undefined, layerId: string): HoleTest {
  const layer = mapResource?.mapData?.layers?.find(({ id }) => id === layerId)
  if (!mapResource || !layer || (layer.plane ?? DEFAULT_LAYER_PLANE) !== 'ground') return () => false
  // A fill asks about the same few tiles once per cell.
  const known = new Map<string, boolean>()
  return ({ spriteSetId, spriteId }) => {
    const key = `${spriteSetId}#${spriteId}`
    let holes = known.get(key)
    if (holes === undefined) {
      holes = mapResource.getSpriteSetResource(spriteSetId)?.hasHoles(spriteId) ?? false
      known.set(key, holes)
    }
    return holes
  }
}

/**
 * A cell's sprites once `sprite` is painted on it: a tile with holes keeps
 * the ground tile it stands on, a full tile replaces everything. Without
 * the ground a flower would show the empty map around it.
 */
export function layTile(before: CellSprites, sprite: TileSprite, hasHoles: HoleTest): CellSprites {
  if (!hasHoles(sprite)) return [sprite]
  const ground = before.find((other) => !hasHoles(other))
  return ground ? [ground, sprite] : [sprite]
}
