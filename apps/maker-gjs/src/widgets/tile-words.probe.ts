/** The widget half of `tile-words.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import { join } from 'node:path'
import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SpriteSetData } from '@pixelrpg/engine'
import type { TileInspector, TilePalette } from '@pixelrpg/gjs'

import { TEMPLATES_ROOT } from '../services/templates.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { TilesDetailPane } from './tiles/tiles-detail-pane.ts'
import { TilesView } from './tiles-view.ts'

export { hasDisplay } from '@pixelrpg/gjs'

interface Parts {
  _palette: TilePalette & { _flow: Gtk.FlowBox }
  _inspector: TileInspector & { _words_row: Adw.EntryRow; _title_label: Gtk.Label }
  _brush_group: Adw.ToggleGroup
}

/** The Library with the sheet of the blank starter open, and what is written for its tiles. */
export async function openSheet() {
  const project = await loadProjectAsAtlas(join(TEMPLATES_ROOT, 'blank-starter/game-project.json'))
  const view = new TilesView()
  const pane = new TilesDetailPane()
  const set = await project.resource.getSpriteSet('roguelike')
  const data = set?.data as SpriteSetData
  const saved: Record<number, readonly string[]>[] = []
  const nothing = () => {}
  view.bindCallbacks({
    setCollision: nothing,
    setCollisions: nothing,
    setShapes: nothing,
    setSurface: nothing,
    setTags: (_set, tags) => {
      saved.push(Object.fromEntries(tags))
      view.refreshInspectorForSelection()
    },
    setTerrain: nothing,
    removeTerrain: nothing,
    sheetUsers: () => ({ maps: [], things: [], characters: [] }) as never,
  })
  view.attachDetail(pane)
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, child: pane })
  window.present()
  await view.setProject(project.resource)
  const parts = pane as unknown as Parts
  return {
    saved,
    tagged: (tag: string) => data.sprites.filter(({ tags }) => tags?.includes(tag)).map(({ id }) => id),
    collect: () => parts._brush_group.set_active_name('words'),
    stop: () => parts._brush_group.set_active_name('select'),
    stroke: (ids: number[]) => parts._palette.emit('tiles-painted', ids),
    tap: (id: number) => parts._palette.emit('tile-selected', id),
    lit: () => parts._palette._flow.get_selected_children().map((child) => child.get_index()),
    title: () => parts._inspector._title_label.get_label(),
    words: () => parts._inspector._words_row.get_text(),
    typeOnly: (text: string) => parts._inspector._words_row.set_text(text),
    write(text: string) {
      parts._inspector._words_row.set_text(text)
      parts._inspector._words_row.emit('apply')
    },
    close: () => window.destroy(),
  }
}
