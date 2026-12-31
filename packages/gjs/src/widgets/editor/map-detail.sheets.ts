import Gdk from '@girs/gdk-4.0'
import type { GameProjectResource, SpriteSetResource } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource'
import { type SheetPixels, SheetSprites } from './map-pieces.sheet.ts'

/** By the picture a sprite set has now: with another picture, or one that is back, it is read anew. */
const known = new WeakMap<object, Promise<SheetSprites | null>>()

/** The sheets a map is drawn with, by the id of their sprite set. One that cannot be read is left out. */
export async function sheetsOf(
  resource: GameProjectResource,
  refs: readonly { id: string }[],
): Promise<Map<string, SheetSprites>> {
  const sheets = new Map<string, SheetSprites>()
  for (const { id } of refs) {
    const set = await resource.getSpriteSet(id)
    if (!set) continue
    const picture = (set.data.image && set.getImageSource(set.data.image.id)) || set
    let reading = known.get(picture)
    if (!reading) {
      reading = read(set).catch((error: unknown) => {
        console.warn(`[MapDetail] Failed to read the sheet ${id}:`, error)
        return null
      })
      known.set(picture, reading)
    }
    const sheet = await reading
    if (sheet) sheets.set(id, sheet)
  }
  return sheets
}

async function read(set: SpriteSetResource): Promise<SheetSprites | null> {
  const { spriteSheet, imageTexture } = await GdkSpriteSetResource.fromEngineResource(set)
  const texture = imageTexture?.texture
  return spriteSheet && texture ? new SheetSprites(sheetPixels(texture), spriteSheet.sprites) : null
}

export function sheetPixels(texture: Gdk.Texture): SheetPixels {
  const downloader = Gdk.TextureDownloader.new(texture)
  downloader.set_format(Gdk.MemoryFormat.R8G8B8A8_PREMULTIPLIED)
  const [bytes, stride] = downloader.download_bytes()
  const data = bytes.toArray()
  const pixels = new Uint32Array(data.buffer, data.byteOffset, data.byteLength >> 2)
  return { pixels, stride: stride >> 2, width: texture.get_width(), height: texture.get_height() }
}
