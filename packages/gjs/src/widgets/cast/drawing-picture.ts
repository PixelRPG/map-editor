import Gdk from '@girs/gdk-4.0'
import GdkPixbuf from '@girs/gdkpixbuf-2.0'
import Gio from '@girs/gio-2.0'
import GLib from '@girs/glib-2.0'
import { pngSize, shownCellSize } from '@pixelrpg/engine'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { firstSpriteId, visibleBox } from './drawing.model.ts'
import type { SheetPicture } from './sheet-profile.ts'
import type { Area } from './sheet-view.ts'

/** A figure as it stands in the game: its pixels without the air around them, and how tall they are there. */
export interface StandingFigure {
  readonly texture: Gdk.Texture
  readonly area: Area
  /** In map pixels. */
  readonly height: number
}

/** A picture file on the way into a project. */
export interface PictureFile {
  readonly texture: Gdk.Texture
  /** Projects hold PNG only: a file of another kind has to be written anew. */
  readonly isPng: boolean
}

/** Read a picture file of any kind this machine knows, `null` for one it cannot read. A photo stands as it was taken. */
export function readPictureFile(path: string): PictureFile | null {
  try {
    const [, bytes] = Gio.File.new_for_path(path).load_contents(null)
    if (pngSize(bytes)) return { texture: Gdk.Texture.new_from_bytes(new GLib.Bytes(bytes)), isPng: true }
    // The texture loader of GTK would leave a photo from a phone lying on its side.
    const read = GdkPixbuf.Pixbuf.new_from_file(path)
    const upright = read?.apply_embedded_orientation() ?? read
    if (!upright) return null
    const format = upright.get_has_alpha() ? Gdk.MemoryFormat.R8G8B8A8 : Gdk.MemoryFormat.R8G8B8
    const [width, height] = [upright.get_width(), upright.get_height()]
    const pixels = upright.read_pixel_bytes()
    return { texture: Gdk.MemoryTexture.new(width, height, format, pixels, upright.get_rowstride()), isPng: false }
  } catch (error) {
    console.warn('[readPictureFile] cannot read the picture:', error)
    return null
  }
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

export function pngOf(texture: Gdk.Texture): Uint8Array | undefined {
  return texture.save_to_png_bytes().get_data() ?? undefined
}

/** The first picture of a sheet as it stands in the game, `null` while it has none to look at. */
export function standingFigure(sheet: GdkSpriteSetResource | null): StandingFigure | null {
  const sprite = sheet?.getSprite(firstSpriteId(sheet.data))
  const texture = sprite?.sourceTexture
  if (!sheet || !sprite || !texture) return null
  const { x, y, width, height } = sprite
  const area = visibleBox(pixelsOf(texture), { x, y, width, height })
  return { texture, area, height: (area.height * shownCellSize(sheet.data).height) / height }
}
