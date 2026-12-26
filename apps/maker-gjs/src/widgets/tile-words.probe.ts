/** The widget half of `tile-words.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import { join } from 'node:path'
import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SpriteSetData } from '@pixelrpg/engine'
import { finishTyping, type TileInspector, type TilePalette } from '@pixelrpg/gjs'

import { writeTileBridge } from '../services/project-store-sprite-sets.ts'
import { TEMPLATES_ROOT } from '../services/templates.ts'
import { loadProjectAsAtlas } from '../services/project-loader.ts'
import { TilesDetailPane } from './tiles/tiles-detail-pane.ts'
import { TilesView } from './tiles-view.ts'

export { hasDisplay } from '@pixelrpg/gjs'

interface Parts {
  _palette: TilePalette & { _flow: Gtk.FlowBox }
  _inspector: TileInspector & { _words_row: Adw.EntryRow; _title_label: Gtk.Label; _done_button: Gtk.Button }
  _brush_group: Adw.ToggleGroup
  _sheet_close: Gtk.Button
}

/** The Library with the sheet of the blank starter open, and what is written for its tiles. */
export async function openSheet() {
  const project = await loadProjectAsAtlas(join(TEMPLATES_ROOT, 'blank-starter/game-project.json'))
  const view = new TilesView()
  const pane = new TilesDetailPane()
  const set = await project.resource.getSpriteSet('roguelike')
  const data = set?.data as SpriteSetData
  const saved: Record<number, readonly string[]>[] = []
  const bridged: [ids: number[], on: boolean][] = []
  const nothing = () => {}
  /** What the store does: the sheet has the tags, and everybody who shows it hears so. */
  const call = (tags: ReadonlyMap<number, readonly string[]>) => {
    for (const [id, words] of tags) {
      const sprite = data.sprites.find((one) => one.id === id)
      if (sprite) sprite.tags = [...words]
    }
    view.refreshInspectorForSelection()
  }
  view.bindCallbacks({
    setCollision: nothing,
    setCollisions: nothing,
    setBridges: (_set, ids, on) => {
      bridged.push([ids, on])
      for (const sprite of data.sprites) if (ids.includes(sprite.id)) writeTileBridge(sprite, on)
      view.refreshInspectorForSelection()
      view.refreshTileCollision()
    },
    changePieces: nothing,
    setShapes: nothing,
    setSurface: nothing,
    setTags: (_set, tags) => {
      saved.push(Object.fromEntries(tags))
      call(tags)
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
  const { _words_row: row } = parts._inspector
  const type = (text: string) => {
    row.grab_focus()
    row.set_text(text)
  }
  return {
    saved,
    bridged,
    build: () => parts._brush_group.set_active_name('bridge'),
    bridges: () => data.sprites.filter(({ tileProperties }) => tileProperties?.carries).map(({ id }) => id),
    pressBridge: (on: boolean) => parts._inspector._bridge_row.set_active(on),
    tagged: (tag: string) => data.sprites.filter(({ tags }) => tags?.includes(tag)).map(({ id }) => id),
    collect: () => parts._brush_group.set_active_name('words'),
    stop: () => parts._brush_group.set_active_name('select'),
    paintWalls: () => parts._brush_group.set_active_name('wall'),
    openOther: () => (view as unknown as { _syncPalette(id: null): void })._syncPalette(null),
    /** What Play, saving and closing the app do first. */
    saveAll: () => finishTyping(window),
    stroke: (ids: number[]) => parts._palette.emit('tiles-painted', ids),
    tap: (id: number) => parts._palette.emit('tile-selected', id),
    lit: () => parts._palette._flow.get_selected_children().map((child) => child.get_index()),
    title: () => parts._inspector._title_label.get_label(),
    words: () => row.get_text(),
    type,
    enter: () => (row.get_delegate() as Gtk.Text).emit('activate'),
    /** The cursor goes from the field into the grid, as a tap there may take it. */
    async leave() {
      parts._palette._flow.get_child_at_index(0)?.grab_focus()
      await new Promise((resolve) => setTimeout(resolve, 60))
    },
    friendCalls: (id: number, tags: string[]) => call(new Map([[id, tags]])),
    closeSheet: () => parts._sheet_close.emit('clicked'),
    done: () => parts._inspector._done_button.emit('clicked'),
    /** The page goes away, for Play or for another one. */
    turnPage: () => pane.set_visible(false),
    close() {
      // A window that goes with the cursor in a field has it leave while the garbage is collected.
      window.set_focus(null)
      window.destroy()
    },
  }
}
