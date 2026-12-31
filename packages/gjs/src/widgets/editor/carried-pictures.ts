import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import type { GdkSpriteSetResource } from '../../sprite/resource/GdkSpriteSetResource.ts'
import { signalsOf } from '../../utils/discard.ts'
import { forInput } from '../../utils/input-kind.ts'
import { appendCard } from '../../utils/flow-cards.ts'
import { TARGET_PX } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { carriedSprites, pictureForName, startSetOf } from './picture-for-name.model.ts'
import type { Picture, PictureSetData } from './picture-picker.model.ts'
import { pictureWords } from './picture-words.ts'
import { createSwatchWidget } from './tile-swatch.ts'

const CARRIED_PX = 32
/** Two rows of them, in a dialog and on a phone. */
const FEW = 10

/** A button for one picture of something to carry. */
export function carriedButton(
  { id, tags = [] }: PictureSetData['sprites'][number],
  sheet: GdkSpriteSetResource,
  onTake: (spriteId: number) => void,
): Gtk.Button {
  const words = tags.map(pictureWords).find(Boolean) ?? _('Picture')
  const button = new Gtk.Button({
    cssClasses: ['flat'],
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    tooltipText: words,
  })
  button.set_child(createSwatchWidget({ paintable: sheet.getSprite(id)?.createPaintable() }, CARRIED_PX, CARRIED_PX))
  signalsOf(button).connect(button, 'clicked', () => onTake(id))
  return button
}

/** Where the pictures of the game come from. */
export type PictureSource = Pick<
  ComponentRefOptions,
  'appearances' | 'spriteSets' | 'pictureSheet' | 'searchedPictures' | 'importPicture' | 'drawPicture' | 'drawOnPicture'
>

/** Every set of pictures of the game, with the words a search finds them by. */
async function pictureSetsOf({ appearances, spriteSets = [], pictureSheet, searchedPictures }: PictureSource) {
  const all = appearances ?? spriteSets
  const sheets = await Promise.all(all.map(({ value }) => pictureSheet?.(value) ?? null))
  return all.map(({ value }, i) => {
    const sheet = sheets[i]
    return { id: value, sheet, data: sheet && (searchedPictures?.(sheet) ?? sheet.data) }
  })
}

/** What finds the picture of the game that fits a name, once all of them are there. */
export async function pictureFinder(source: PictureSource): Promise<(name: string) => Picture | null> {
  const sets = (await pictureSetsOf(source)).flatMap(({ id, data }) => (data ? [{ id, data }] : []))
  return (name) => pictureForName(sets, name, pictureWords)
}

/** Said of a name somebody typed that no picture has. */
export function noPictureHasIt(entry: Gtk.Widget): string {
  return forInput(entry, {
    mouse: _('No picture has this name. Click to choose one.'),
    finger: _('No picture has this name. Tap to choose one.'),
  })
}

/**
 * A few pictures of the game to choose from at once, each of another kind of
 * thing to carry. Stays hidden where the game has none.
 */
export function fewCarriedPictures(source: PictureSource, onPick: (picture: Picture) => void): Gtk.FlowBox {
  const flow = new Gtk.FlowBox({
    selectionMode: Gtk.SelectionMode.NONE,
    minChildrenPerLine: 4,
    maxChildrenPerLine: FEW,
    homogeneous: true,
    marginTop: 6,
    visible: false,
  })
  const fill = async () => {
    const sets = await pictureSetsOf(source)
    const set = sets[startSetOf(sets, { own: '', isFor: 'thing', last: null })]
    if (!set?.sheet || !set.data) return
    // The form was closed meanwhile: a handler from now on would keep it for ever.
    if (!flow.get_root()) return
    const { id: spriteSetId, sheet } = set
    for (const sprite of carriedSprites(set.data).slice(0, FEW)) {
      appendCard(
        flow,
        carriedButton(sprite, sheet, (spriteId) => onPick({ spriteSetId, spriteId })),
      )
    }
    flow.set_visible(flow.get_first_child() !== null)
  }
  void fill()
  return flow
}
