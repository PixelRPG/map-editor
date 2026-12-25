/** The widget half of `long-name.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { CastDetailPane } from './cast-detail-pane.ts'

export { hasDisplay } from '../display.probe.ts'

/** The least width the head of a character's page needs, with the preview above the name as on a phone. */
export function headWidth(name: string): number {
  Adw.init()
  const pane = new CastDetailPane()
  pane._detail_name.set_label(name)
  const head = pane._detail_name.get_ancestor(Gtk.Box.$gtype)!
  return head.measure(Gtk.Orientation.HORIZONTAL, -1)[0]
}
