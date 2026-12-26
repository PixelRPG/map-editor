import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { signalsOf } from './discard.ts'

/** What the closed rows wait for. The function reaches its row, so each entry is taken out with the row. */
const WAITING = new WeakMap<Gtk.Widget, () => void>()

/**
 * Call `fill`, which puts the rows into `row`, once it is open: nobody sees into a
 * closed one, and in a long list the fields in there are most of the work.
 * Whoever looks for a widget in a closed row by code calls {@link fillNow} first.
 */
export function fillOnceOpen(row: Adw.ExpanderRow, fill: () => void): void {
  if (row.get_expanded()) {
    fill()
    return
  }
  const signals = signalsOf(row)
  WAITING.set(row, fill)
  signals.onEnd(() => WAITING.delete(row))
  signals.connectUntil(row, 'notify::expanded', () => {
    fillNow(row)
    return true
  })
}

/** Fill `widget` if it is a row that still waits to be opened. */
export function fillNow(widget: Gtk.Widget): void {
  const fill = WAITING.get(widget)
  WAITING.delete(widget)
  fill?.()
}
