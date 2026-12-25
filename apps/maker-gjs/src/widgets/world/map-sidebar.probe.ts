/** The widget half of `map-sidebar.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SampleScene } from '@pixelrpg/gjs'

import { MapSidebar } from './map-sidebar.ts'

export { hasDisplay } from '../display.probe.ts'

const scene = (id: string): SampleScene => ({ id, name: id, rows: ['..'], x: 0, y: 0, tilePx: 4, events: 0 })

/** What the list says when `cave` is chosen, and then activated as Enter and a double click do. */
export function chooseThenActivate() {
  Adw.init()
  const sidebar = new MapSidebar()
  const window = new Gtk.Window({ child: sidebar })
  window.present()
  sidebar.setWorld([scene('meadow'), scene('cave')], [], null, 'meadow')
  const said: string[] = []
  sidebar.connect('map-selected', (_s, id) => {
    said.push(`chose ${id}`)
    sidebar.setSelected(id)
  })
  sidebar.connect('map-opened', (_s, id) => said.push(`opened ${id}`))
  const list = sidebar._map_list
  const row = list.get_row_at_index(1)
  list.select_row(row)
  const chosen = [...said]
  // The widget's, as the key does it; an action row has a method of the same name.
  if (row) Gtk.Widget.prototype.activate.call(row)
  const oneClickOpens = list.get_activate_on_single_click()
  window.destroy()
  return { chosen, said, oneClickOpens }
}
