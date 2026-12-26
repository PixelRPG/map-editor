import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { gettext as _ } from 'gettext'
import { signalsOf } from '../../utils/discard.ts'
import { comboRow } from '../common/preference-rows.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import {
  cleanNewItemName,
  existingItemId,
  isNewItemChoice,
  type ItemChoice,
  itemPickerOptions,
} from './item-picker.model.ts'
import { drawItemPicture, ITEM_PICTURE_PX } from './item-picture.ts'
import { returnTo } from './keep-focus.ts'
import { promptNewItem } from './new-item-dialog.ts'

/** The stored id behind each entry of a picker row, in list order. */
const rowValues = new WeakMap<Adw.ComboRow, string[]>()

/**
 * The item picker row the action list, the condition editor and the
 * component inspector use: the project's items by name, "New…" last.
 * Picking "New…" asks for a name, creates the item through the host and
 * picks it; the value handed to `onPick` is always the item's id.
 *
 * `onPick(id, created)` runs for a pick from the list (`created` false)
 * and for an item made through "New…" (`created` true) — the latter is
 * when the host is about to re-send the options, so the caller rebuilds then.
 */
export function itemPickerRow(
  refOptions: ComponentRefOptions,
  current: string,
  title: string,
  onPick: (itemId: string, created: boolean) => void,
): Adw.ComboRow {
  const items = refOptions.items ?? []
  const options = itemPickerOptions(items, current, {
    none: _('Not chosen yet'),
    create: _('New…'),
    missing: _('Missing item'),
  })
  let settled = current
  const row = comboRow(title, options, current, (value) => {
    // Also what handing the row back below reports, which can come late.
    if (value === settled) return
    if (!isNewItemChoice(value)) {
      settled = value
      onPick(value, false)
      return
    }
    // Hand the row back to what it held while the name is asked for.
    row.set_selected(
      Math.max(
        0,
        options.findIndex((o) => o.value === settled),
      ),
    )
    void createItemFor(row, refOptions, items, (id) => {
      settled = id
      onPick(id, true)
    })
  })
  rowValues.set(
    row,
    options.map((o) => o.value),
  )
  if (options.some(({ picture }) => picture)) showPictures(row, options, refOptions.pictureSheet)
  return row
}

/** Put the picture of each item before its name, in the row and in its list. */
function showPictures(
  row: Adw.ComboRow,
  options: readonly ItemChoice[],
  pictureSheet: ComponentRefOptions['pictureSheet'],
): void {
  const chosen = new Gtk.Image({ pixelSize: ITEM_PICTURE_PX, valign: Gtk.Align.CENTER })
  const showChosen = () => {
    const picture = options[row.get_selected()]?.picture
    // Not only hidden: the row keeps a gap for whatever is in front of its title.
    if (chosen.get_parent()) row.remove(chosen)
    if (picture) row.add_prefix(chosen)
    void drawItemPicture(chosen, picture, pictureSheet)
  }
  showChosen()

  const lines = new Map<Gtk.ListItem, Gtk.Image>()
  const showTicks = () => {
    for (const [line, tick] of lines) tick.set_opacity(line.get_position() === row.get_selected() ? 1 : 0)
  }
  const factory = new Gtk.SignalListItemFactory()
  const signals = signalsOf(row)
  signals.connect(factory, 'setup', (_factory: Gtk.SignalListItemFactory, line: Gtk.ListItem) => {
    const box = new Gtk.Box({ spacing: 9 })
    const tick = new Gtk.Image({ iconName: 'object-select-symbolic' })
    box.append(new Gtk.Image({ pixelSize: ITEM_PICTURE_PX }))
    box.append(new Gtk.Label({ xalign: 0, hexpand: true, ellipsize: Pango.EllipsizeMode.END }))
    box.append(tick)
    line.set_child(box)
    lines.set(line, tick)
  })
  signals.connect(factory, 'bind', (_factory: Gtk.SignalListItemFactory, line: Gtk.ListItem) => {
    const { label, picture } = options[line.get_position()]
    const image = line.get_child()?.get_first_child() as Gtk.Image
    const name = image.get_next_sibling() as Gtk.Label
    void drawItemPicture(image, picture, pictureSheet)
    name.set_label(label)
    showTicks()
  })
  row.set_list_factory(factory)
  signals.connect(row, 'notify::selected', () => {
    showChosen()
    showTicks()
  })
}

/** Move a picker row to `value` without telling `onPick`; an id the list lacks leaves it where it is. */
export function selectItemPickerValue(row: Adw.ComboRow, value: string): void {
  const i = rowValues.get(row)?.indexOf(value) ?? -1
  if (i >= 0 && row.get_selected() !== i) row.set_selected(i)
}

async function createItemFor(
  row: Adw.ComboRow,
  refOptions: ComponentRefOptions,
  items: ReadonlyArray<{ value: string; label: string }>,
  onCreated: (itemId: string) => void,
): Promise<void> {
  const create = refOptions.createItem
  if (!create) return
  const back = returnTo(row)
  const name = await promptNewItem(row)
  if (!name) return
  // A name that is already an item picks that item: two items of one name would read as one.
  const id = existingItemId(name, items) ?? (cleanNewItemName(name, items) ? create(name) : null)
  if (!id) return
  onCreated(id)
  back()
}
