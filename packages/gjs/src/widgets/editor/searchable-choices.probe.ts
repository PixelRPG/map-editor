/**
 * The widget half of `searchable-choices.probe.spec.ts`, loaded lazily so
 * the node test bundle never sees `gi://`.
 */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { noteInput } from '../../utils/input-kind.ts'
import { pumpUntil } from './pixel-probe.ts'
import { presentAddActionDialog } from './add-action-dialog.ts'
import { type ChoiceListOptions, presentChoices } from './choice-picker-row.ts'
import type { ComponentRefOptions } from './component-inspector.ts'
import { flagPickerRow } from './flag-picker-row.ts'
import { soundPickerRow } from './sound-picker-row.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function all<T extends Gtk.Widget>(widget: Gtk.Widget | null, match: (w: Gtk.Widget) => w is T): T[] {
  const found: T[] = []
  for (let child = widget?.get_first_child() ?? null; child; child = child.get_next_sibling()) {
    if (match(child)) found.push(child)
    found.push(...all(child, match))
  }
  return found
}

/** The "Add action" chooser over a window. */
export function openActionChooser(finger: boolean, depth = 0) {
  return openChooser(finger, (anchor, chosen) => presentAddActionDialog(anchor, { depth }, (type) => chosen.push(type)))
}

/** A list of choices over a window. */
export function openList(options: ChoiceListOptions) {
  return openChooser(false, (anchor, chosen, window) => {
    presentChoices(anchor, options, '', (value) => chosen.push(value))
    return window.get_visible_dialog() as Adw.Dialog
  })
}

/** The list behind the row of a sound. */
export function openSounds(refOptions: ComponentRefOptions) {
  return openChooser(false, (_anchor, chosen, window) => {
    const { row } = soundPickerRow(refOptions, 'sfx', '', 'Sound', (id) => chosen.push(id))
    const list = new Gtk.ListBox()
    list.append(row)
    window.set_content(list)
    row.emit('activated')
    return window.get_visible_dialog() as Adw.Dialog
  })
}

/** The list behind the row of what the game remembers. */
export function openFlags(refOptions: ComponentRefOptions, current: string) {
  return openChooser(false, (_anchor, chosen, window) => {
    const list = new Gtk.ListBox()
    const row = flagPickerRow(refOptions, current, undefined, (id) => chosen.push(id))
    list.append(row)
    window.set_content(list)
    row.emit('activated')
    return window.get_visible_dialog() as Adw.Dialog
  })
}

function openChooser(
  finger: boolean,
  present: (anchor: Gtk.Widget, chosen: string[], window: Adw.Window) => Adw.Dialog,
) {
  Adw.init()
  noteInput(finger)
  const anchor = new Gtk.Box()
  const window = new Adw.Window({ content: anchor, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  settle()
  const chosen: string[] = []
  const dialog = present(anchor, chosen, window)
  settle()
  const content = dialog.get_child()
  const [entry] = all(content, (w) => w instanceof Gtk.SearchEntry)
  const shown = <T extends Gtk.Widget>(widgets: T[]) => widgets.filter((w) => w.get_visible())
  return {
    chosen,
    startsInField: () => {
      const focus = dialog.get_focus()
      return focus !== null && (focus === entry || focus.is_ancestor(entry))
    },
    /** The keyboard goes elsewhere, and a letter typed there is handed to the field. */
    typeFromList: (letter: string) => {
      pumpUntil(() => entry.get_mapped(), 'the dialog')
      all(content, (w) => w instanceof Adw.ActionRow)[0].grab_focus()
      entry.set_text(letter)
      settle()
    },
    isMarked: () => (entry.get_delegate() as Gtk.Text).get_selection_bounds()[0],
    /** The cross in the field. */
    clear: () => {
      all(content, (w) => w instanceof Adw.ActionRow)[0].grab_focus()
      entry.set_text('')
      settle()
    },
    type: (words: string) => {
      entry.set_text(words)
      entry.emit('search-changed')
      settle()
    },
    enter: () => {
      entry.emit('activate')
      settle()
    },
    rows: () => {
      const groups = shown(all(content, (w) => w instanceof Adw.PreferencesGroup))
      return groups.flatMap((group) => shown(all(group, (w) => w instanceof Adw.ActionRow))).map((row) => row.title)
    },
    headings: () =>
      shown(all(content, (w) => w instanceof Adw.PreferencesGroup)).map((group) => group.title || group.description),
    close: () => {
      dialog.force_close()
      window.destroy()
      settle()
    },
  }
}
