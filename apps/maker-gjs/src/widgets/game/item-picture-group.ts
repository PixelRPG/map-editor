import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { sameJsonValue } from '@pixelrpg/engine'
import {
  type ComponentRefOptions,
  fewCarriedPictures,
  noPictureHasIt,
  type Picture,
  pictureFinder,
  pictureRow,
  signalsOf,
} from '@pixelrpg/gjs'
import { gettext as _ } from 'gettext'

import type { ItemDraft } from '../../services/items-edit.ts'

const NO_PICTURE: Picture = { spriteSetId: '', spriteId: 0 }

export interface ItemPictureGroup {
  readonly widget: Adw.PreferencesGroup
  /** The item is called something else now: its picture follows, unless somebody chose one. */
  nameChanged(): void
  /** The pictures of the game are other ones now. */
  refresh(): void
}

/**
 * The picture of an item in its form. That of a new item follows its name until
 * somebody chooses one, or takes it away; then it stays whatever the name becomes.
 * It is written into `draft`.
 */
export function itemPictureGroup(
  draft: Pick<ItemDraft, 'name' | 'spriteSetId' | 'spriteId'>,
  options: {
    readonly isNew: boolean
    readonly fullView: boolean
    readonly refOptions: () => ComponentRefOptions
    /** What the item is called with the letters typed so far. */
    readonly typedName: () => string
  },
): ItemPictureGroup {
  const { isNew, fullView, refOptions, typedName } = options
  const held = (): Picture => ({ spriteSetId: draft.spriteSetId, spriteId: draft.spriteId })
  const opened = held()
  /** Finds the picture for a name, as long as the picture follows it. */
  let find: ((name: string) => Picture | null) | null = null
  let isChosen = false

  const noPicture = new Gtk.Button({
    iconName: 'user-trash-symbolic',
    tooltipText: _('Take the picture away'),
    valign: Gtk.Align.CENTER,
  })
  noPicture.add_css_class('flat')
  const choose = (pick: Picture): void => {
    find = null
    isChosen = true
    show(pick)
  }
  const picture = pictureRow({
    refOptions,
    setKey: 'spriteSetId',
    isCarried: true,
    isStored: ({ spriteSetId, spriteId }) =>
      !isNew && opened.spriteSetId === spriteSetId && opened.spriteId === spriteId,
    fullView,
    onPick: choose,
  })
  picture.row.add_suffix(noPicture)
  const show = ({ spriteSetId, spriteId }: Picture, note?: string): void => {
    draft.spriteSetId = spriteSetId
    draft.spriteId = spriteId
    noPicture.set_visible(spriteSetId !== '')
    picture.show({ type: 'picture', spriteSetId, spriteId }, note)
  }
  const nameChanged = (): void => {
    if (!find) return
    const name = typedName().trim()
    const named = find(name)
    show(named ?? NO_PICTURE, name && !named ? noPictureHasIt(picture.row) : undefined)
  }
  signalsOf(noPicture).connect(noPicture, 'clicked', () => choose(NO_PICTURE))
  show(opened)

  const widget = new Adw.PreferencesGroup()
  widget.add(picture.row)
  if (isNew || !opened.spriteSetId) widget.add(fewCarriedPictures(refOptions(), choose))
  if (isNew) {
    void pictureFinder(refOptions()).then((finder) => {
      // The form comes back from the map as it was: a picture that is not the name's was chosen.
      const named = finder(draft.name) ?? NO_PICTURE
      if (isChosen || !sameJsonValue(named, held())) return
      find = finder
      nameChanged()
    })
  }
  return {
    widget,
    nameChanged,
    refresh: () => {
      if (find) nameChanged()
      else show(held())
    },
  }
}
