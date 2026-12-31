import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import type { SlotId } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { fewCarriedPictures, noPictureHasIt, pictureFinder, type PictureSource } from './carried-pictures.ts'
import { existingItemId, type ItemChoice, itemsLike } from './item-picker.model.ts'
import { promptName } from './name-dialog.ts'
import type { Picture } from './picture-picker.model.ts'
import { pictureRow } from './picture-row.ts'

/** What somebody settled on for a new item. */
export interface NewItem {
  readonly name: string
  readonly picture?: Picture
}

export interface NewItemOptions extends PictureSource {
  /** The items there are: a name one of them has picks that one, and it looks as it does. */
  readonly items?: readonly ItemChoice[]
  /** It is held in the hand and makes every hit stronger. */
  readonly isWeapon?: boolean
  /** It is for this place on somebody. */
  readonly slot?: SlotId
}

interface Words {
  readonly heading: string
  readonly body: string
  readonly placeholder: string
}

const wordsFor = (slot: SlotId): Words => {
  const body = _('Give it a name.')
  const words: Readonly<Record<SlotId, Words>> = {
    hand: { heading: _('Something for the hand'), body, placeholder: _('Name, like “Lantern”') },
    head: { heading: _('Something for the head'), body, placeholder: _('Name, like “Hat”') },
    body: { heading: _('New clothes'), body, placeholder: _('Name, like “Cape”') },
    charm: { heading: _('New lucky charm'), body, placeholder: _('Name, like “Ring”') },
  }
  return words[slot]
}

const NEW_WEAPON = (): Words => ({
  heading: _('New weapon'),
  body: _('Whoever holds a weapon hits harder. Give it a name.'),
  placeholder: _('Name, like “Sword”'),
})

const NEW_ITEM = (): Words => ({
  heading: _('New item'),
  body: _('An item is something the player can pick up. Give it a name.'),
  placeholder: _('Name, like “Red potion”'),
})

/**
 * Ask for a new item's name over `parent`, and show the picture that fits it.
 * The kind and the price are left for Game › Items. Resolves `null` on cancel.
 */
export async function promptNewItem(parent: Gtk.Widget, options: NewItemOptions): Promise<NewItem | null> {
  const { slot, isWeapon } = options
  const words = slot ? wordsFor(slot) : isWeapon ? NEW_WEAPON() : NEW_ITEM()
  const look = options.pictureSheet ? new LookOfNewItem(options) : null
  const name = await promptName(parent, words, look ? (entry) => look.below(entry) : undefined)
  const picture = name && (await look?.pictureOf(name))
  return name ? { name, ...(picture && { picture }) } : null
}

/** What a new item looks like: as its name says, until somebody picks a picture. */
class LookOfNewItem {
  private _picked: Picture | null = null
  private readonly _finding: ReturnType<typeof pictureFinder>

  constructor(private readonly _options: NewItemOptions) {
    this._finding = pictureFinder(_options)
  }

  async pictureOf(name: string): Promise<Picture | null> {
    const find = await this._finding
    // Asked only now: somebody may have picked one while the sheets were read.
    return this._picked ?? find(name)
  }

  /** The row with the picture and a few others to choose from, below the field for the name. */
  below(entry: Gtk.Entry): Gtk.Widget {
    const take = (pick: Picture) => {
      this._picked = pick
      void show()
    }
    const row = pictureRow({
      refOptions: () => this._options,
      setKey: 'spriteSetId',
      isCarried: true,
      isStored: () => false,
      fullView: false,
      onPick: take,
    })
    const few = new Adw.Bin({ child: fewCarriedPictures(this._options, take) })
    const { items = [], isWeapon = false, slot } = this._options
    const known = () => {
      const among = itemsLike(items, isWeapon, slot)
      const id = existingItemId(entry.get_text(), among)
      return among.find(({ value }) => value === id)
    }
    const show = async () => {
      const name = entry.get_text().trim()
      const own = known()
      const picture = own ? own.picture : await this.pictureOf(name)
      // A slow sheet must not put the picture of an earlier name back.
      if (entry.get_text().trim() !== name) return
      row.show({ type: 'visual', ...picture }, !picture && !own && name ? noPictureHasIt(entry) : undefined)
      // An item there is already has its picture.
      few.set_visible(!own)
    }
    signalsOf(entry).connect(entry, 'changed', () => void show())
    void show()
    const group = new Adw.PreferencesGroup()
    group.add(row.row)
    group.add(few)
    return group
  }
}
