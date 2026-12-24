/** The widget half of `right-inspector.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'
import { RightInspector } from './right-inspector.ts'

export { hasDisplay } from './pixel-probe.ts'

/** Where the shared scroller stands after a scrolled page is left for another one. */
export function scrolledAfterPageChange(): number {
  Adw.init()
  const inspector = new RightInspector()
  const adjustment = (inspector as unknown as { _scroller: Gtk.ScrolledWindow })._scroller.get_vadjustment()
  adjustment.configure(400, 0, 1000, 1, 10, 100)
  inspector.visiblePage = 'layers'
  return adjustment.get_value()
}
