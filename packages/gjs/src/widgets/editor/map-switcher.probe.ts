/** The widget half of `map-switcher.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */
import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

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
