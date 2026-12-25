/** The widget half of `project-field.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { calmNumberRow, followNumber } from './number-row.ts'
import { finishTyping, ProjectField } from './project-field.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 200 && context.iteration(false); i++);
}

function inWindow(...rows: Gtk.Widget[]) {
  const window = new Adw.ApplicationWindow({ defaultWidth: 360, defaultHeight: 640 })
  const list = new Gtk.ListBox()
  for (const row of rows) list.append(row)
  window.set_content(list)
  window.present()
  settle()
  return { window, list }
}

/** Type `typed` into a row that shows "Sign" and leave it; what it stores, and what it shows then. */
export function typeAndLeave(typed: string, options: { isName: boolean; how: 'leave' | 'enter' | 'finish' | 'hide' }) {
  const row = new Adw.EntryRow({ text: 'Sign' })
  const stored: string[] = []
  new ProjectField(row, { isName: options.isName, write: (words) => stored.push(words) })
  const { window } = inWindow(row, new Gtk.Button())
  const text = row.get_delegate() as Gtk.Text
  text.grab_focus()
  row.set_text(typed)
  const whileTyping = stored.length
  if (options.how === 'leave') window.set_focus(null)
  if (options.how === 'enter') text.emit('activate')
  if (options.how === 'finish') finishTyping(window)
  if (options.how === 'hide') row.set_visible(false)
  settle()
  const shown = row.get_text()
  window.destroy()
  return { whileTyping, stored, shown }
}

/**
 * The project says "Post" while the cursor is in a row that shows "Sign": after
 * Enter on other words, after typing on, and where nothing was stored from here.
 */
export function wordsFromOutside(typed: string | null, more = ''): string {
  const row = new Adw.EntryRow({ text: 'Sign' })
  const field = new ProjectField(row, { write: () => {} })
  const { window } = inWindow(row, new Gtk.Button())
  const text = row.get_delegate() as Gtk.Text
  text.grab_focus()
  if (typed !== null) {
    row.set_text(typed)
    text.emit('activate')
    row.set_text(typed + more)
  }
  field.show('Post')
  const shown = row.get_text()
  field.forget()
  window.destroy()
  return shown
}

/**
 * Leave a field for a row of a list that is drawn anew by what the field
 * stores. Answers how often that was; GTK would hang in the middle of it.
 */
export function leaveForARowThatGoes(): number {
  const row = new Adw.EntryRow({ text: 'Sign' })
  let drawn = 0
  const target = new Gtk.ListBoxRow({ child: new Gtk.Label({ label: 'Sign' }) })
  const { window, list } = inWindow(row, target)
  new ProjectField(row, {
    write: () => {
      drawn++
      list.remove(target)
      list.append(new Gtk.ListBoxRow())
    },
  })
  row.get_delegate()?.grab_focus()
  row.set_text('Signpost')
  target.grab_focus()
  settle()
  window.destroy()
  return drawn
}

/** A number from outside while the cursor is in the row, and once it is left. */
export function numberFromOutside(): number[] {
  const row = calmNumberRow(new Adw.SpinRow({ adjustment: new Gtk.Adjustment({ upper: 99, stepIncrement: 1 }) }))
  const { window } = inWindow(row, new Gtk.Button())
  row.set_value(3)
  row.grab_focus()
  settle()
  followNumber(row, () => row.set_value(7))
  const seen = [row.get_value()]
  window.set_focus(null)
  settle()
  seen.push(row.get_value())
  window.destroy()
  return seen
}
