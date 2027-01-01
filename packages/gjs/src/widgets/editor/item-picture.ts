import Gtk from '@girs/gtk-4.0'
import type { SpriteRef } from '@pixelrpg/engine'
import { letMove } from '../../sprite/moving/let-move.ts'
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

/** How many pictures {@link itemPicturesImage} shows. */
const FEW = 4

/** The first pictures of several items, two in a row. */
export function itemPicturesImage(
  pictures: readonly SpriteRef[],
  pictureSheet: ComponentRefOptions['pictureSheet'],
): Gtk.Widget {
  const grid = new Gtk.Grid({ valign: Gtk.Align.CENTER, columnSpacing: 2, rowSpacing: 2 })
  // As wide as two, so that the names of all shops begin below each other.
  grid.set_size_request(2 * ITEM_PICTURE_PX + 2, -1)
  pictures.slice(0, FEW).forEach((picture, i) => {
    grid.attach(itemPictureImage(picture, pictureSheet), i % 2, Math.floor(i / 2), 1, 1)
  })
  return grid
}

/** The picture in front of the name of an item. */
export function itemPictureImage(
  picture: SpriteRef | undefined,
  pictureSheet: ComponentRefOptions['pictureSheet'],
): Gtk.Image {
  const image = new Gtk.Image({ pixelSize: ITEM_PICTURE_PX, valign: Gtk.Align.CENTER })
  letMove(image)
  void drawItemPicture(image, picture, pictureSheet)
  return image
}
