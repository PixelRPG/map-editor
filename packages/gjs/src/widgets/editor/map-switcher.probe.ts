/** The widget half of `map-switcher.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { MapSwitcher } from './map-switcher.ts'

export { hasDisplay } from './pixel-probe.ts'

const MAPS = [
  { id: 'a', name: 'Hut' },
  { id: 'b', name: 'Under the stairs' },
]

/** How wide the name is on each of two maps, and what it says there. */
export function widths(keepsWidth: boolean): { widths: number[]; names: string[] } {
  Adw.init()
  const switcher = new MapSwitcher()
  switcher.keepsWidth = keepsWidth
  const names: string[] = []
  const widths = MAPS.map(({ id, name }) => {
    switcher.mapName = name
    switcher.setMaps(MAPS, id, null)
    const button = switcher.get_child() as Gtk.MenuButton
    const label = (button.get_child() as Gtk.Stack).get_visible_child() as Gtk.Label
    names.push(label.label)
    return switcher.measure(Gtk.Orientation.HORIZONTAL, -1)[1]
  })
  return { widths, names }
}

/** The list of `count` maps with the one at `openAt` open: its names, which are marked, and whether the marked one is in sight. */
export async function openedList(count: number, openAt: number) {
  Adw.init()
  const maps = Array.from({ length: count }, (_none, i) => ({ id: `${i}`, name: `Map ${i}` }))
  const switcher = new MapSwitcher()
  switcher.mapName = maps[openAt].name
  switcher.setMaps(maps, maps[openAt].id, null)
  const window = new Adw.Window({ content: switcher, defaultWidth: 400, defaultHeight: 600 })
  window.present()
  await until(() => switcher.get_mapped())
  const { _button, _list } = switcher as unknown as { _button: Gtk.MenuButton; _list: Gtk.ListBox }
  _button.popup()
  const rows = maps.map((_map, i) => _list.get_row_at_index(i) as Gtk.ListBoxRow)
  const parts = rows.map((row) => row.get_child() as Gtk.Box)
  const viewport = _list.get_ancestor(Gtk.Viewport.$gtype) as Gtk.Viewport
  const isInSight = () => {
    const [ok, at] = rows[openAt].compute_bounds(viewport)
    return ok && at.get_height() > 0 && at.get_y() >= 0 && at.get_y() + at.get_height() <= viewport.get_height()
  }
  await until(isInSight)
  const result = {
    names: parts.map((box) => (box.get_first_child()?.get_next_sibling() as Gtk.Label).label),
    marked: parts.flatMap((box, i) => (box.get_last_child()?.opacity === 1 ? [i] : [])),
    hasKeyboard: rows[openAt].is_focus(),
  }
  window.destroy()
  return result
}
