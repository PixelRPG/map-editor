/**
 * The widget half of `add-graphics-dialog.probe.spec.ts`, loaded lazily so no
 * other bundle sees `gi://`.
 */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { StarterPackCard } from '@pixelrpg/gjs'

import { AddGraphicsDialog } from './add-graphics-dialog.ts'

export { hasDisplay } from '../display.probe.ts'

const card = (id: string, state: StarterPackCard['state']): StarterPackCard => ({
  id,
  name: id,
  license: '',
  state,
  preview: null,
})

function buttons(widget: Gtk.Widget): Gtk.Button[] {
  const found = widget instanceof Gtk.Button && widget.has_css_class('card') ? [widget] : []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) found.push(...buttons(child))
  return found
}

/** Offer own `sheets` beside one pack that is on the map already, tap every card; what is asked for. */
export function tapsForMap(sheets: string[]) {
  const window = new Adw.Window({ defaultWidth: 360, defaultHeight: 640 })
  const dialog = new AddGraphicsDialog()
  dialog.offerForMap(
    sheets.map((id) => card(id, 'attach')),
    [card('pack', 'added')],
  )
  const asked: string[] = []
  dialog.connect('sheet-selected', (_d: AddGraphicsDialog, id: string) => asked.push(`sheet ${id}`))
  dialog.connect('pack-selected', (_d: AddGraphicsDialog, id: string) => asked.push(`pack ${id}`))
  const content = dialog.get_child()
  const cards = content ? buttons(content) : []
  const isShelfShown = dialog._own_shelf.get_visible()
  for (const button of cards) if (button.get_sensitive()) button.emit('clicked')
  window.destroy()
  return { isShelfShown, asked }
}
