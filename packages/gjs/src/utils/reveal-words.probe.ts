/** The widget half of `reveal-words.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { pumpUntil } from '../widgets/editor/pixel-probe.ts'
import { fillOnceOpen } from './fill-once-open.ts'
import { revealWords } from './reveal-words.ts'

export { hasDisplay } from '../widgets/editor/pixel-probe.ts'

const LINES = 40

/** A long page of closed rows with a line in each, `isLate`: made once the row opens. What is led to, and whether it is in sight with the focus. */
export function leadTo(words: string, isLate = false) {
  Adw.init()
  const list = new Gtk.ListBox()
  const rows = Array.from({ length: LINES }, (_none, i) => {
    const row = new Adw.ExpanderRow({ title: `Row ${i}` })
    const line = new Adw.EntryRow({ title: 'Says', text: `Line ${i}` })
    if (isLate) fillOnceOpen(row, () => row.add_row(line))
    else row.add_row(line)
    list.append(row)
    return { row, line }
  })
  const hidden = new Adw.EntryRow({ text: 'Only on the other page' })
  const pages = new Gtk.Stack()
  const scroller = new Gtk.ScrolledWindow({ child: list })
  pages.add_named(scroller, 'shown')
  pages.add_named(hidden, 'hidden')
  const window = new Adw.Window({ content: pages, defaultWidth: 360, defaultHeight: 480 })
  window.present()
  revealWords(() => window, [words])
  const at = rows.find(({ line }) => line.text === words)
  const isInSight = () => {
    if (!at) return false
    const [ok, bounds] = at.line.compute_bounds(scroller)
    return ok && bounds.get_y() >= 0 && bounds.get_y() + bounds.get_height() <= scroller.get_height()
  }
  const hasFocus = () => !!at && !!window.get_focus()?.is_ancestor(at.line)
  if (at) pumpUntil(() => hasFocus() && isInSight() && scroller.vadjustment.value > 0, 'the line')
  const answer = { open: rows.filter(({ row }) => row.expanded).map(({ row }) => row.title), focus: hasFocus() }
  window.destroy()
  return answer
}
