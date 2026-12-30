/** The widget half of `condition-rows.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { Condition } from '@pixelrpg/engine'

import { ConditionEditor } from './condition-editor.ts'

function rowsOf(widget: Gtk.Widget, title: string): Gtk.Widget[] {
  const found: Gtk.Widget[] = widget instanceof Adw.PreferencesRow && widget.title === title ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling())
    found.push(...rowsOf(child, title))
  return found
}

function allRows(widget: Gtk.Widget): Adw.PreferencesRow[] {
  if (widget instanceof Adw.PreferencesRow) return [widget]
  const found: Adw.PreferencesRow[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...allRows(child))
  return found
}

function clearButtonOf(widget: Gtk.Widget): Gtk.Button | null {
  if (widget instanceof Gtk.Button && widget.label === 'Remove') return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = clearButtonOf(child)
    if (hit) return hit
  }
  return null
}

/** A condition on a page of a game for `players`, with one of everything to pick. */
export function openCondition(condition: Condition, players = 4) {
  Adw.init()
  const editor = new ConditionEditor()
  editor.setRefOptions({
    players,
    items: [
      { value: 'note', label: 'Note' },
      { value: 'key', label: 'Key' },
    ],
    flags: [
      { value: 'coins', label: 'Coins', kind: 'number' },
      { value: 'stars', label: 'Stars', kind: 'number' },
      { value: 'rain', label: 'Rain', kind: 'yes-no' },
      { value: 'snow', label: 'Snow', kind: 'yes-no' },
    ],
  })
  editor.setCondition(condition)
  const window = new Adw.Window({ content: editor })
  window.present()
  let stored: Condition | undefined
  editor.connect('condition-changed', (_e, json) => {
    stored = JSON.parse(json)
  })
  return {
    stored: () => stored,
    /** The title of every row, top to bottom. */
    titles: () => allRows(editor).map(({ title }) => title),
    /** What stands below the title of the row called `title`. */
    below: (title: string) => (rowsOf(editor, title).at(-1) as Adw.ActionRow | undefined)?.subtitle || null,
    /** Change the row called `title`: a word to pick, a number, a switch, or `null` for its “Clear”. The last one, if there are several. */
    async set(title: string, value: string | number | boolean | null) {
      const row = rowsOf(editor, title).at(-1)
      if (row instanceof Adw.ComboRow) {
        const model = row.model as Gtk.StringList
        const words = Array.from({ length: model.get_n_items() }, (_unused, i) => model.get_string(i))
        row.set_selected(words.indexOf(String(value)))
      } else if (row instanceof Adw.SpinRow) row.set_value(Number(value))
      else if (row instanceof Adw.SwitchRow) row.set_active(value === true)
      else if (row instanceof Adw.ActionRow && value === null) clearButtonOf(row)?.emit('clicked')
      else if (row instanceof Adw.ActionRow) {
        row.activate()
        const entry = rowsOf(window.get_visible_dialog() as Gtk.Widget, String(value))[0]
        ;(entry as Adw.ActionRow | undefined)?.activate()
      } else throw new Error(`no row “${title}”`)
      // Some picks draw the rows anew when the app is idle.
      await new Promise<void>((resolve) => {
        GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, 20, () => {
          resolve()
          return GLib.SOURCE_REMOVE
        })
      })
    },
  }
}
