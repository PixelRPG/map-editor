/** The widget half of `deleted-maps.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import type Adw from '@girs/adw-1'
import { until } from '@pixelrpg/engine/until'

import type { ProjectStore } from '../services/project-store.ts'
import { openGame } from './names.probe.ts'

export { hasDisplay } from './display.probe.ts'

const MAP = 'kokiri-forest'

interface Parts {
  _projectStore: ProjectStore
  _loadedProject: { projectPath: string } | null
  _projects: { load(path: string): Promise<string> }
  _atlas_view: { _map_sidebar: { _deleted_row: Gtk.Widget } }
}

function buttonsIn(widget: Gtk.Widget): Gtk.Button[] {
  if (widget instanceof Gtk.Button) return [widget]
  const buttons: Gtk.Button[] = []
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) buttons.push(...buttonsIn(child))
  return buttons
}

/** Whether the row is there: in a new game, after a delete, after the game was opened again, and once the map is back. */
export async function rowThroughADelete(): Promise<{ row: boolean[]; isBack: boolean }> {
  const { window, parts: all, act, close } = await openGame()
  const parts = all as unknown as Parts
  const store = parts._projectStore
  const row: boolean[] = []
  const isRowThere = () => parts._atlas_view._map_sidebar._deleted_row.get_visible()
  const look = () => row.push(isRowThere())
  try {
    look()
    store.removeMap(MAP)
    look()
    await parts._projects.load(parts._loadedProject?.projectPath ?? '')
    look()
    act('deleted-maps')
    const dialog = (window as Adw.ApplicationWindow).get_visible_dialog()
    const child = dialog?.get_child()
    buttonsIn(child as Gtk.Widget)
      .find((button) => button.get_label() === 'Bring back')
      ?.emit('clicked')
    // The window reads the map first.
    await until(() => !isRowThere())
    look()
    return { row, isBack: store.mapDatas().some(({ id }) => id === MAP) }
  } finally {
    close()
  }
}
