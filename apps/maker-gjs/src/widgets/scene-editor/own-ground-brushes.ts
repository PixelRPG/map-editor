import type Gdk from '@girs/gdk-4.0'
import { type GameProjectResource, type TerrainData, terrainPreviewSpriteIds } from '@pixelrpg/engine'
import { GdkSpriteSetResource, terrainLabel } from '@pixelrpg/gjs'

import { isOwnGrounds } from '../../services/own-ground-ids.ts'
import type { GroundBrush } from './brush-hand.ts'

/**
 * The brush for a terrain of a sheet. Its picture is the 3×3 the engine would lay for a lone blob of it
 * (`terrainPreviewSpriteIds`), so it is what the brush paints.
 */
export function groundBrush(
  terrain: TerrainData,
  { spriteSetId, tilePx }: { readonly spriteSetId: string; readonly tilePx: number },
  pictureOf: (spriteId: number) => Gdk.Paintable | null,
): GroundBrush {
  return {
    id: terrain.id,
    spriteSetId,
    terrainId: terrain.id,
    name: terrainLabel(terrain.name ?? terrain.id),
    tiles: terrainPreviewSpriteIds(terrain).map((id) => (id == null ? null : pictureOf(id))),
    tilePx,
  }
}

/** The grounds somebody made in the app, for the tab of another sheet: the newest first. */
export async function ownGroundBrushes(
  resource: Pick<GameProjectResource, 'spriteSets' | 'getSpriteSet'>,
  openSheet: string,
): Promise<GroundBrush[]> {
  const sheets = [...resource.spriteSets.keys()].filter((id) => isOwnGrounds(id) && id !== openSheet)
  return (await Promise.all(sheets.reverse().map((id) => brushesOf(resource, id)))).flat()
}

async function brushesOf(resource: Pick<GameProjectResource, 'getSpriteSet'>, spriteSetId: string) {
  const engineSet = await resource.getSpriteSet(spriteSetId)
  const { terrains = [], spriteWidth: tilePx = 0 } = engineSet?.data ?? {}
  if (!engineSet || terrains.length === 0) return []
  const { spriteSheet } = await GdkSpriteSetResource.fromEngineResource(engineSet)
  const pictureOf = (id: number) => spriteSheet?.sprites[id]?.createPaintable() ?? null
  return terrains.toReversed().map((terrain) => ({
    ...groundBrush(terrain, { spriteSetId, tilePx }, pictureOf),
    id: `${spriteSetId}/${terrain.id}`,
    isOwn: true,
  }))
}
