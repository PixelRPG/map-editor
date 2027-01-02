import { type ColourRamp, coloursIn, rampsOf, type Size } from '@pixelrpg/drawing'
import { EDITOR_CONSTANTS, floorSpriteIdOf } from '@pixelrpg/engine'
import { type GameAround, type GdkSpriteSetResource, pixelsOf } from '@pixelrpg/gjs'

import { LARGEST_DRAWING } from './drawing-sizes.ts'
import { pictureSizes } from './picture-sizes.ts'
import type { ProjectStore } from './project-store.ts'
import { sheetNow } from './sheet-now.ts'

/** What of the open game the drawing page shows around a picture, and the colours it has. */
export async function drawingAround(store: ProjectStore): Promise<{
  readonly ramps: readonly ColourRamp[]
  readonly around: GameAround
}> {
  const ids = [...(store.resource?.spriteSets.keys() ?? [])]
  const sheets = ids.flatMap((id) => sheetNow(store, id) ?? [])
  const pictures = sheets.flatMap(({ imageTexture }) => (imageTexture?.texture ? [pixelsOf(imageTexture.texture)] : []))
  return { ramps: rampsOf(coloursIn(pictures)), around: await gameAround(store, sheets, tileSize(store)) }
}

/** How large the tiles of the game are, and a picture that is drawn for one of them. */
export function tileSize(store: ProjectStore): Size {
  const startMapId = store.data?.startup.initialMapId
  const maps = store.mapDatas()
  const map = maps.find(({ id }) => id === startMapId) ?? maps[0]
  const usual = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  return {
    width: Math.min(LARGEST_DRAWING, map?.tileWidth ?? usual),
    height: Math.min(LARGEST_DRAWING, map?.tileHeight ?? usual),
  }
}

async function gameAround(
  store: ProjectStore,
  sheets: readonly GdkSpriteSetResource[],
  tile: Size,
): Promise<GameAround> {
  const floor = sheets.flatMap((sheet) => {
    const id = floorSpriteIdOf(sheet.data)
    const sprite = id === undefined ? null : sheet.getSprite(id)
    if (!sprite?.sourceTexture) return []
    const { x, y, width, height } = sprite
    return [{ texture: sprite.sourceTexture, area: { x, y, width, height } }]
  })[0]
  return { tile, ground: floor ?? null, hero: await pictureSizes(store).hero() }
}
