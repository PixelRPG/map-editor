import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { SlotId } from '@pixelrpg/engine'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import type { PictureSource } from './carried-pictures.ts'
import { type ChoiceMaker, choicePickerRow, type PickerRow, TARGET_PX } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import {
  cleanNewItemName,
  existingItemId,
  isUnseenOn,
  itemDisplayName,
  itemsFor,
  itemsLike,
} from './item-picker.model.ts'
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
 * With `slot` only the items for that place are listed, and the row says when there are none, or when nobody
 * sees the chosen one on the figure of the sheet `figure()`; a button leads to where one draws it.
 *
 * With `none` that is the first entry of the list, in place of a way to clear the row.
 */
export function itemPickerRow(
  refOptions: PictureSource &
    Pick<ComponentRefOptions, 'items' | 'createItem'> & {
      isWeapon?: boolean
      place?: string
      slot?: SlotId
      figure?: () => string | undefined
    },
  current: string,
  title: string,
  onPick: (itemId: string, created: boolean) => void,
  none?: string,
): Adw.ActionRow {
  const { items = [], pictureSheet, createItem, slot, figure } = refOptions
  let picked = current
  const listed = () => (slot ? itemsFor(items, slot, picked) : items)
  const isUnseen = (id: string) =>
    slot !== undefined &&
    isUnseenOn(
      items.find(({ value }) => value === id),
      slot,
      figure?.(),
    )
  const describe = (id: string): string => {
    if (!id) return none ?? (slot && listed().length === 0 ? nothingFor(slot) : _('Not chosen yet'))
    const name = itemDisplayName(items, id, _('Missing item'))
    return isUnseen(id) ? `${name}\n${_('Nobody sees it on this figure yet. Draw it for them.')}` : name
  }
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
  const draw = slot && figure ? drawButton() : null
  // The first `onRefresh` comes before there is a row.
  let shown: PickerRow | null = null
  const picker: PickerRow = choicePickerRow({
    title,
    current,
    place: refOptions.place,
    describe,
    choices: () => (none ? [{ value: '', label: none }, ...listed()] : listed()),
    emptyText: slot ? nothingFor(slot) : _('There are no items yet.'),
    suffixes: draw ? [draw] : [],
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
      picked = id
      draw?.set_visible(isUnseen(id))
      draw?.set_action_target_value(GLib.Variant.new_string(id))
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

/** What a row says in a game that has nothing for that place, above the way to make it. */
function nothingFor(slot: SlotId): string {
  const words: Readonly<Record<SlotId, string>> = {
    hand: _('Make something for the hand first'),
    head: _('Make something for the head first'),
    body: _('Make clothes first'),
    charm: _('Make a lucky charm first'),
  }
  return words[slot]
}

/** To the form of the item, where the figures are that have it on. */
function drawButton(): Gtk.Button {
  return new Gtk.Button({
    iconName: 'pencil-symbolic',
    tooltipText: _('Draw it for them'),
    valign: Gtk.Align.CENTER,
    cssClasses: ['flat', 'circular'],
    widthRequest: TARGET_PX,
    heightRequest: TARGET_PX,
    actionName: 'win.edit-item',
    actionTarget: GLib.Variant.new_string(''),
  })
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
  const { isWeapon = false, slot } = options
  const items = itemsLike(options.items ?? [], isWeapon, slot)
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
        const id = known ?? (cleanNewItemName(name, items) ? create(name, { picture, isWeapon, slot }) : null)
        if (!id) return
        onMade(id)
        picked(id)
        back()
      })
    },
  }
}
