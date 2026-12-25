/** The widget half of `map-sidebar.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SampleScene } from '@pixelrpg/gjs'

import { MapSidebar } from './map-sidebar.ts'

export { hasDisplay } from '../display.probe.ts'

const scene = (id: string, name = id): SampleScene => ({ id, name, rows: ['..'], x: 0, y: 0, tilePx: 4, events: 0 })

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

/** What is left of the open menu of `cave` after a friend drew, renamed and added a map, and after they removed `cave`; whether its button has a tip meanwhile and afterwards. */
export function menuWhileAFriendWorks() {
  Adw.init()
  const sidebar = new MapSidebar()
  const window = new Gtk.Window({ child: sidebar, defaultWidth: 360, defaultHeight: 640 })
  window.present()
  sidebar.setWorld([scene('meadow'), scene('cave')], [], null, 'meadow')
  const list = sidebar._map_list
  const row = list.get_row_at_index(1) as Adw.ActionRow
  const menu = find(row, (w): w is Gtk.MenuButton => w instanceof Gtk.MenuButton)
  menu?.popup()
  const before = menu?.active
  const tipOverMenu = menu?.has_tooltip
  menu?.popdown()
  const tipAfterwards = menu?.has_tooltip
  menu?.popup()
  const titles = () =>
    [0, 1, 2].map((i) => (list.get_row_at_index(i) as Adw.ActionRow | null)?.title).filter((title) => title)
  sidebar.setWorld([scene('beach'), scene('meadow'), scene('cave', 'Den')], [], null, 'meadow')
  const after = { open: menu?.active, isThere: row.get_parent() === list, titles: titles() }
  sidebar.setWorld([scene('meadow')], [], null, 'meadow')
  const gone = { isThere: row.get_parent() !== null, titles: titles() }
  window.destroy()
  return { before, after, gone, tips: [tipOverMenu, tipAfterwards] }
}

function find<T extends Gtk.Widget>(root: Gtk.Widget, is: (widget: Gtk.Widget) => widget is T): T | null {
  if (is(root)) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const hit = find(child, is)
    if (hit) return hit
  }
  return null
}
