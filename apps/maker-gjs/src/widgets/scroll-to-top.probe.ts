/** The widget half of `scroll-to-top.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { ObjectDetailPane } from './objects/object-detail-pane.ts'

export { hasDisplay } from './display.probe.ts'

function scrollers(root: Gtk.Widget): Gtk.ScrolledWindow[] {
  if (root instanceof Gtk.ScrolledWindow) return [root]
  const found: Gtk.ScrolledWindow[] = []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...scrollers(child))
  return found
}

/** Scroll a thing's page down, show the same thing again, then another; report whether each stands at the top. */
export function atTop(): boolean[] {
  Adw.init()
  const pane = new ObjectDetailPane()
  const show = (id: string) =>
    pane.showObject({
      object: { id, name: id, components: [] },
      canBeCast: false,
      isCast: false,
      behaviour: null,
      level: null,
      refOptions: {},
    } as unknown as Parameters<ObjectDetailPane['showObject']>[0])
  show('chest')
  const ways = scrollers(pane).map((scroller) => scroller.get_vadjustment())
  for (const way of ways) way.configure(80, 0, 1000, 1, 1, 100)
  return ['chest', 'sign'].map((id) => {
    show(id)
    return ways.every((way) => way.get_value() === 0)
  })
}
