/** The widget half of `text-row.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'

import { TextRow } from './text-row.ts'

export { hasDisplay } from '../editor/pixel-probe.ts'

/** Whether a row of `width` pixels lets the end of `words` fade. Given its size by hand, so it needs no frame. */
export function fades(words: string, width: number): boolean {
  const row = new TextRow({ title: 'Line', text: words })
  const [, height] = row.measure(Gtk.Orientation.VERTICAL, width)
  row.allocate(width, height, -1, null)
  return row.fades
}
