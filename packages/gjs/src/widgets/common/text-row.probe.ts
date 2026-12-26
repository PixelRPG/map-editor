/** The widget half of `text-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { TextRow } from './text-row.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

/** Whether a row of `width` pixels shows `words` in two rows, and how much higher that makes it. Needs no frame. */
export function twoRows(words: string, width: number): { isInTwoRows: boolean; isHigher: boolean } {
  const row = new TextRow({ title: 'Line' })
  const height = () => row.measure(Gtk.Orientation.VERTICAL, width)[1]
  const before = height()
  row.allocate(width, before, -1, null)
  // Its width is known now, as when somebody goes on to the next person.
  row.set_text(words)
  const context = GLib.MainContext.default()
  for (let i = 0; i < 50 && context.iteration(false); i++);
  return { isInTwoRows: row.isInTwoRows, isHigher: height() > before }
}
