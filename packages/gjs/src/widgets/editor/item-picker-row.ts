import type Adw from '@girs/adw-1'
import { gettext as _ } from 'gettext'
import { comboRow } from '../common/preference-rows.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { cleanNewItemName, existingItemId, isNewItemChoice, itemPickerOptions } from './item-picker.model.ts'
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
    none: _('(None)'),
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
  return row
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
