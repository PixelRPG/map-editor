/** The widget half of `enter-presses.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { pressBlue } from './enter-presses.ts'
import { comboRow, entryRow, spinRow, switchRow } from './preference-rows.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

/** Enter on each kind of field of a small window: how often the blue button was pressed by it. */
export function enterOnEach(): Record<string, number> {
  const name = new Adw.EntryRow({ title: 'Name' })
  const number = spinRow('Columns', 3, { min: 1, max: 99, step: 1 }, () => {})
  const onOff = switchRow('Player', false, () => {})
  const list = comboRow('Kind', [{ value: 'a', label: 'A' }], 'a', () => {})
  const stored = entryRow('Text', '', () => {})
  const chosen = new Gtk.ToggleButton({ label: 'Small', active: true })
  const other = new Gtk.ToggleButton({ label: 'Large', group: chosen })
  const search = new Gtk.SearchEntry()
  const cancel = new Gtk.Button({ label: 'Cancel' })
  const create = new Gtk.Button({ label: 'Create', cssClasses: ['suggested-action'] })
  let pressed = 0
  create.connect('clicked', () => pressed++)

  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  const rows = new Gtk.ListBox()
  for (const row of [name, number, onOff, list, stored]) rows.append(row)
  for (const widget of [rows, chosen, other, search, cancel, create]) box.append(widget)
  const window = new Gtk.Window({ child: box })
  window.present()

  const enter = (focus: Gtk.Widget | null) => {
    pressed = 0
    if (focus) pressBlue(box, focus)
    return pressed
  }
  const text = (row: Gtk.Editable) => row.get_delegate() as unknown as Gtk.Widget
  const result: Record<string, number> = {
    name: enter(text(name)),
    number: enter(number),
    onOff: enter(onOff),
    chosen: enter(chosen),
    other: enter(other),
    list: enter(list),
    stored: enter(text(stored)),
    search: enter(text(search)),
    cancel: enter(cancel),
  }
  create.set_sensitive(false)
  result.greyedOut = enter(chosen)
  window.destroy()
  return result
}
