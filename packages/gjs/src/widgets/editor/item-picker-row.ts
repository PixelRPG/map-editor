import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import type { PictureSource } from './carried-pictures.ts'
import { type ChoiceMaker, choicePickerRow, type PickerRow } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { cleanNewItemName, existingItemId, itemDisplayName, itemsLike } from './item-picker.model.ts'
import { drawItemPicture, ITEM_PICTURE_PX, itemPictureImage } from './item-picture.ts'
import { returnTo } from './keep-focus.ts'
import { type NewItemOptions, promptNewItem } from './new-item-dialog.ts'

const pickers = new WeakMap<Adw.ActionRow, PickerRow>()

/**
 * The item picker row the action list, the condition editor and the
 * component inspector use: the chosen item with its picture, and on a tap
 * the project's items with a search, "New…" first. Picking "New…" asks for a
 * name and shows the picture that fits it, creates the item through the host
 * (a weapon with `isWeapon`) and picks it; the value handed to `onPick` is
 * always the item's id.
 *
 * `onPick(id, created)` runs for a pick from the list (`created` false)
 * and for an item made through "New…" (`created` true) — the latter is
 * when the host is about to re-send the options, so the caller rebuilds then.
 *
 * With `none` that is the first entry of the list, in place of a way to clear the row.
 */
export function itemPickerRow(
  refOptions: PictureSource &
    Pick<ComponentRefOptions, 'items' | 'createItem'> & { isWeapon?: boolean; place?: string },
  current: string,
  title: string,
  onPick: (itemId: string, created: boolean) => void,
  none?: string,
): Adw.ActionRow {
  const { items = [], pictureSheet, createItem } = refOptions
  const pictureOf = (id: string) => items.find(({ value }) => value === id)?.picture
  const isPictured = items.some(({ picture }) => picture)
  let made: string | null = null
  const chosen = new Gtk.Image({ pixelSize: ITEM_PICTURE_PX, valign: Gtk.Align.CENTER })
  const showChosen = (row: Adw.ActionRow, id: string) => {
    // Not only hidden: the row keeps a gap for whatever is in front of its title.
    if (chosen.get_parent()) row.remove(chosen)
    if (pictureOf(id)) row.add_prefix(chosen)
    void drawItemPicture(chosen, pictureOf(id), pictureSheet)
  }
  // The first `onRefresh` comes before there is a row.
  let shown: PickerRow | null = null
  const picker: PickerRow = choicePickerRow({
    title,
    current,
    place: refOptions.place,
    describe: (id) => (id ? itemDisplayName(items, id, _('Missing item')) : (none ?? _('Not chosen yet'))),
    choices: () => (none ? [{ value: '', label: none }, ...items] : items),
    emptyText: _('There are no items yet.'),
    add:
      createItem &&
      newItemMaker(
        () => picker.row,
        refOptions,
        createItem,
        (id) => (made = id),
      ),
    addFirst: true,
    clearable: none === undefined,
    ...(isPictured && { choicePicture: (id: string) => itemPictureImage(pictureOf(id), pictureSheet) }),
    onRefresh: (id) => {
      if (shown) showChosen(shown.row, id)
    },
    onPick: (id) => {
      const back = returnTo(picker.row)
      onPick(id, id === made)
      back()
    },
  })
  shown = picker
  pickers.set(picker.row, picker)
  // The entry reaches its own key, and GJS would keep both.
  signalsOf(picker.row).onEnd(() => pickers.delete(picker.row))
  showChosen(picker.row, current)
  return picker.row
}

/** Move a picker row to `value` without telling `onPick`. */
export function selectItemPickerValue(row: Adw.ActionRow, value: string): void {
  pickers.get(row)?.select(value)
}

/** "New…": `onMade` hears of an item before it is picked. */
function newItemMaker(
  row: () => Adw.ActionRow,
  options: NewItemOptions,
  create: NonNullable<ComponentRefOptions['createItem']>,
  onMade: (itemId: string) => void,
): ChoiceMaker {
  const { isWeapon = false } = options
  const items = itemsLike(options.items ?? [], isWeapon)
  return {
    title: _('New…'),
    run(anchor, picked) {
      void promptNewItem(anchor, options).then((made) => {
        if (!made) return
        const { name, picture } = made
        // Making one draws the rows anew before it is picked.
        const back = returnTo(row())
        // A name that is already an item picks that item: two items of one name would read as one.
        const known = existingItemId(name, items)
        const id = known ?? (cleanNewItemName(name, items) ? create(name, { picture, isWeapon }) : null)
        if (!id) return
        onMade(id)
        picked(id)
        back()
      })
    },
  }
}
