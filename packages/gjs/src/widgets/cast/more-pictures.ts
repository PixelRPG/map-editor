import type Gdk from '@girs/gdk-4.0'
import { freePictureIds, grownSheet } from '@pixelrpg/engine'

import { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { figurePage, picturesForCell } from './drawn-figure.model.ts'
import { firstSpriteId, visibleBox } from './drawing.model.ts'
import { type PictureFile, pixelsOf, textureOf } from './drawing-picture.ts'
import { relaidSheet } from './sheet-layout.ts'

/** A picture that goes onto a sheet. */
export interface NewPicture {
  /** The number it has in the animation that came with it; the project may give it another. */
  readonly id: number
  readonly png: Uint8Array
}

export interface MorePictures {
  /** The sheet as it would be with them. */
  readonly spriteSet: GdkSpriteSetResource
  readonly pictures: readonly NewPicture[]
}

/** The figures of `files` as more pictures of a sheet, as large as the figure on it. Nothing is stored yet. */
export function morePictures(spriteSet: GdkSpriteSetResource, files: readonly PictureFile[]): MorePictures | null {
  const { data } = spriteSet
  const texture = spriteSet.imageTexture?.texture
  const standing = spriteSet.getSprite(firstSpriteId(data))
  if (!texture || !standing || files.length === 0) return null
  const sheet = pixelsOf(texture)
  const { x, y, width, height } = standing
  const stands = visibleBox(sheet, { x, y, width, height })
  const pictures = picturesForCell(
    files.map((file) => figurePage(pixelsOf(file.texture))),
    {
      width,
      height,
      stands: { ...stands, x: stands.x - x, y: stands.y - y },
      isFixed: data.sprites.some(({ colliders }) => colliders?.length),
    },
  )
  const ids = freePictureIds(data, pictures.length)
  const grown = grownSheet(data, ids, Math.max(...pictures.map((picture) => picture.width)))
  const image = relaidSheet(sheet, data, grown, new Map(pictures.map((picture, i) => [ids[i], picture])))
  return {
    spriteSet: GdkSpriteSetResource.fromTexture(grown, textureOf(image)),
    pictures: pictures.flatMap((picture, i) => {
      const png = pngOf(textureOf(picture))
      return png ? [{ id: ids[i], png }] : []
    }),
  }
}

export function pngOf(texture: Gdk.Texture): Uint8Array | undefined {
  return texture.save_to_png_bytes().get_data() ?? undefined
}
