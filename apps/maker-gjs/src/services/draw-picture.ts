import type Gtk from '@girs/gtk-4.0'
import { coloursIn, type Picture, rampsOf, type Size } from '@pixelrpg/drawing'
import { EDITOR_CONSTANTS, floorSpriteIdOf } from '@pixelrpg/engine'
import {
  type ComponentRefOptions,
  type GameAround,
  type GdkSpriteSetResource,
  loadPictureSheet,
  pixelsOf,
  presentPictureDialog,
} from '@pixelrpg/gjs'

import { type DrawingPlace, keepDrawing } from './own-drawings.ts'
import { pictureSizes } from './picture-sizes.ts'
import type { ProjectStore } from './project-store.ts'
import { UnfinishedDrawing } from './unfinished-drawing.ts'

/** Larger ones are no pictures to draw pixel by pixel. */
const LARGEST = 64

type OnDrawn = Parameters<NonNullable<ComponentRefOptions['drawPicture']>>[1]

/** For who asks for a certain picture. */
export interface DrawingWish {
  /** As large as a tile of the game without it. */
  readonly size?: Size
  /** Whose picture it will be; it stands above the page. */
  readonly name?: string
  /** Puts the picture somewhere else than on the sheet of the drawings; `null` when that failed, and the page stays. */
  keep?(picture: Picture): Promise<DrawingPlace | null>
}

/** Let the person draw a picture, and put it into the game when they are done. */
export async function drawPicture(
  store: ProjectStore,
  parent: Gtk.Widget,
  onDrawn: OnDrawn,
  { size, name, keep = (picture) => keepDrawing(store, picture) }: DrawingWish = {},
): Promise<void> {
  const resource = store.resource
  if (!resource) return
  const tile = tileSize(store)
  const sheets = await sheetsOf(store)
  const around = await gameAround(store, sheets, tile)
  // Meanwhile another game was opened, or the place that asked is gone.
  if (store.resource !== resource || !parent.get_root()) return
  const unfinished = new UnfinishedDrawing(resource.path)
  const pictures = sheets.flatMap(({ imageTexture }) => (imageTexture?.texture ? [pixelsOf(imageTexture.texture)] : []))
  const { width, height } = size ?? tile
  presentPictureDialog(parent, {
    empty: { width, height, data: new Uint8Array(width * height * 4) },
    name,
    unfinished: unfinished.read({ width, height }),
    ramps: rampsOf(coloursIn(pictures)),
    around,
    onDrawn: (picture) => unfinished.write(picture),
    async onDone(picture) {
      if (!picture) {
        unfinished.forget()
        return true
      }
      // It stays kept beside its own game, and the page begins with it there.
      if (store.resource !== resource) return true
      const place = await keep(picture)
      if (!place) return false
      unfinished.forget()
      const sheet = await loadPictureSheet(store.resource?.spriteSets.get(place.spriteSetId))
      if (sheet && store.resource === resource) onDrawn(place, sheet)
      return true
    },
  })
}

function tileSize(store: ProjectStore): Size {
  const startMapId = store.data?.startup.initialMapId
  const maps = store.mapDatas()
  const map = maps.find(({ id }) => id === startMapId) ?? maps[0]
  const usual = EDITOR_CONSTANTS.DEFAULT_TILE_SIZE
  return {
    width: Math.min(LARGEST, map?.tileWidth ?? usual),
    height: Math.min(LARGEST, map?.tileHeight ?? usual),
  }
}

async function sheetsOf(store: ProjectStore): Promise<GdkSpriteSetResource[]> {
  const sets = [...(store.resource?.spriteSets.values() ?? [])]
  return (await Promise.all(sets.map(loadPictureSheet))).flatMap((sheet) => sheet ?? [])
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
