/**
 * The widget half of `new-thing-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { ENTITY_TEMPLATES } from '../../services/entity-templates.ts'
import { presentNewThingDialog } from './new-thing-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

function find<T extends Gtk.Widget>(root: Gtk.Widget, is: (widget: Gtk.Widget) => widget is T): T | null {
  if (is(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = find(child, is)
    if (found) return found
  }
  return null
}

/** Press Enter on the first card, as the grid reports it; answer the title of the page that is then open. */
export function enterOnFirstCard(): string | null {
  const window = new Adw.Window({ defaultWidth: 640, defaultHeight: 640 })
  window.set_content(new Gtk.Box())
  window.present()
  presentNewThingDialog(window, { templates: ENTITY_TEMPLATES, existingNames: [], keys: [] }, () => {})
  const pages = find(window, (widget) => widget instanceof Adw.NavigationView)
  const grid = pages && find(pages, (widget) => widget instanceof Gtk.FlowBox)
  const cell = grid?.get_child_at_index(0)
  if (cell) grid?.emit('child-activated', cell)
  const title = pages?.get_visible_page()?.get_title() ?? null
  window.destroy()
  return title
}
