import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import { shownCellSize } from '@pixelrpg/engine'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { visibleBox } from './drawing.model.ts'
import type { SheetPicture } from './sheet-profile.ts'
import type { Area } from './sheet-view.ts'

/** A figure as it stands in the game: its pixels without the air around them, and how tall they are there. */
export interface StandingFigure {
  readonly texture: Gdk.Texture
  readonly area: Area
  /** In map pixels. */
  readonly height: number
}

/** The pixels of a texture, for whoever has to look at them one by one. */
export function pixelsOf(texture: Gdk.Texture): SheetPicture {
  const downloader = Gdk.TextureDownloader.new(texture)
  downloader.set_format(Gdk.MemoryFormat.R8G8B8A8)
  const [bytes, stride] = downloader.download_bytes()
  return { data: bytes.toArray(), width: texture.get_width(), height: texture.get_height(), stride }
}

/** The way back from {@link pixelsOf}. */
export function textureOf({ data, width, height, stride = width * 4 }: SheetPicture): Gdk.Texture {
  return Gdk.MemoryTexture.new(
    width,
    height,
    Gdk.MemoryFormat.R8G8B8A8,
    GLib.Bytes.new(data instanceof Uint8Array ? data : Uint8Array.from(data)),
    stride,
  )
}

/** The first picture of a sheet as it stands in the game, `null` while it has none to look at. */
export function standingFigure(sheet: GdkSpriteSetResource | null): StandingFigure | null {
  const down = sheet?.data.characterAnimations?.find(({ id }) => id === 'idle-down')
  const sprite = sheet?.getSprite(down?.frames[0]?.spriteId ?? 0)
  const texture = sprite?.sourceTexture
  if (!sheet || !sprite || !texture) return null
  const { x, y, width, height } = sprite
  const area = visibleBox(pixelsOf(texture), { x, y, width, height })
  return { texture, area, height: (area.height * shownCellSize(sheet.data).height) / height }
}
