import Gtk from '@girs/gtk-4.0'
import type { SpriteRef } from '@pixelrpg/engine'
import type { ComponentRefOptions } from './component-inspector.ts'

export const ITEM_PICTURE_PX = 24

/** Show `picture` in `image`; without one, or while its sheet does not open, the place stays empty. */
export async function drawItemPicture(
  image: Gtk.Image,
  picture: SpriteRef | undefined,
  pictureSheet: ComponentRefOptions['pictureSheet'],
): Promise<void> {
  const key = picture ? `${picture.spriteSetId}/${picture.spriteId}` : ''
  image.set_name(key)
  image.clear()
  if (!picture) return
  const sprite = (await pictureSheet?.(picture.spriteSetId))?.getSprite(picture.spriteId)
  // Another item is shown here by now.
  if (sprite && image.get_name() === key) image.set_from_paintable(sprite.createPaintable({ keepAspectRatio: true }))
}

/** The picture in front of the name of an item. */
export function itemPictureImage(
  picture: SpriteRef | undefined,
  pictureSheet: ComponentRefOptions['pictureSheet'],
): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: ITEM_PICTURE_PX, valign: Gtk.Align.CENTER })
  void drawItemPicture(image, picture, pictureSheet)
  return image
}
