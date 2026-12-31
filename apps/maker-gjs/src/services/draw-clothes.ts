import type Gtk from '@girs/gtk-4.0'
import type { Picture } from '@pixelrpg/drawing'
import { loadPictureSheet, pixelsOf, pngOf, textureOf } from '@pixelrpg/gjs'
import { gettext as _, pgettext } from 'gettext'

import type { Wearer } from './clothes.ts'
import { canDrawClothes, CLOTHES_SIDES, clothesSheet, sidesAfter, standingCell } from './clothes-drawing.ts'
import { drawPicture } from './draw-picture.ts'
import type { ProjectStore } from './project-store.ts'

const SHEET_ID = 'own-clothes'

/** Somebody wants to draw what an item looks like on a figure. */
export interface ClothesWish {
  /** The id of the item, or of its form while it has none: an unfinished drawing comes back only there. */
  readonly itemId: string
  /** What the item is called now; may be empty. */
  readonly itemName: string
  readonly wearer: Pick<Wearer, 'figure' | 'name'>
  /** The sheet to go on with. */
  readonly spriteSetId: string | null
}

/** The names of the sides, in the order in which they are drawn. */
const sideNames = (): string[] => [
  // Translators: what a picture of clothes shows, on a small button: somebody seen from the front.
  pgettext('side of a figure', 'Front'),
  // Translators: what a picture of clothes shows, on a small button: somebody seen from the side.
  pgettext('side of a figure', 'Side'),
  // Translators: what a picture of clothes shows, on a small button: somebody seen from behind.
  pgettext('side of a figure', 'Back'),
]

/**
 * Let somebody draw clothes for a figure, which lies faintly below from three sides. `onDrawn` gets the
 * sheet, or `null` when everything was wiped. It is a new one each time: the form can still be
 * cancelled, somebody else may wear the one before, and an Undo has to find it.
 */
export async function drawClothes(
  store: ProjectStore,
  parent: Gtk.Widget,
  { itemId, itemName, wearer, spriteSetId }: ClothesWish,
  onDrawn: (spriteSetId: string | null) => void,
): Promise<void> {
  const { resource } = store
  const [figure, clothes] = await Promise.all(
    [wearer.figure, spriteSetId].map((id) => (id ? sheetWithPixels(store, id) : null)),
  )
  if (!figure || store.resource !== resource || !canDrawClothes(figure.data, clothes?.data)) return
  const seen = (sheet: typeof figure | null) =>
    CLOTHES_SIDES.map((side) => (sheet ? standingCell(sheet.data, sheet.image, side) : undefined))
  const [below, before] = [seen(figure), seen(clothes)]
  let isWiped = false
  await drawPicture(store, parent, (place) => onDrawn(isWiped ? null : place.spriteSetId), {
    id: `${itemId}/${wearer.figure}`,
    name: wearer.name,
    size: { width: figure.data.spriteWidth, height: figure.data.spriteHeight },
    pictures: sideNames().map((name, i) => ({ name, below: below[i], start: before[i] })),
    async keep(pictures) {
      const sides = sidesAfter(pictures, before)
      isWiped = !sides
      // Nothing to see any more: the item goes without, and nothing new is stored.
      if (!sides) return { spriteSetId: spriteSetId ?? wearer.figure, spriteId: 0 }
      // Translators: the name of a picture of clothes: the item, and in brackets who it was drawn for. "Hat (Child)".
      const name = _('%s (%s)')
        .replace('%s', () => itemName || _('Clothes'))
        .replace('%s', () => wearer.name)
      const { data, image } = clothesSheet(sides, { id: SHEET_ID, name, figure: figure.data })
      const png = pngOf(textureOf(image))
      const added = png && (await store.importSpriteSet({ sourcePath: '', image: png, data }, { isShown: true }))
      return added ? { spriteSetId: added.id, spriteId: 0 } : null
    },
  })
}

async function sheetWithPixels(store: ProjectStore, id: string) {
  const sheet = await loadPictureSheet(store.resource?.spriteSets.get(id))
  const texture = sheet?.imageTexture?.texture
  const image: Picture | null = texture ? pixelsOf(texture) : null
  return sheet && image ? { data: sheet.data, image } : null
}
