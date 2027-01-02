/** The widget half of `piece-marking.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import { join } from 'node:path'
import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'
import type { SheetPiece, SpriteSetData } from '@pixelrpg/engine'
import type { SheetSpan, TileSheet } from '@pixelrpg/gjs'

import { loadProjectAsAtlas } from '../../services/project-loader.ts'
import { TEMPLATES_ROOT } from '../../services/templates.ts'
import { TilesView } from '../tiles-view.ts'
import { TilesDetailPane } from './tiles-detail-pane.ts'

export { hasDisplay } from '@pixelrpg/gjs'

interface Editor {
  _title_label: Gtk.Label
  _above_list: Gtk.ListBox
  _above_row: Adw.SpinRow
  _make_button: Gtk.Button
  _apart_button: Gtk.Button
}

interface Parts {
  _brush_group: Adw.ToggleGroup
  _sheet: TileSheet
  _piece_editor: Gtk.Widget & Editor
  _inspector: Gtk.Widget
}

/** The Graphics page with the starter's sheet, whose walls and pictures are `walls` and `pieces`. */
export async function openMarking(pieces: SheetPiece[], walls: number[] = []) {
  const project = await loadProjectAsAtlas(join(TEMPLATES_ROOT, 'blank-starter/game-project.json'))
  const [view, pane] = [new TilesView(), new TilesDetailPane()]
  const set = await project.resource.getSpriteSet('roguelike')
  if (!set?.data) throw new Error('no sheet')
  /** Like the store: every edit is a new descriptor. */
  const put = (edit: (data: SpriteSetData) => void) => {
    const next = structuredClone(set.data as SpriteSetData)
    edit(next)
    set.data = next
  }
  put((data) => {
    data.pieces = pieces
    for (const sprite of data.sprites) {
      delete sprite.solid
      delete sprite.colliders
      if (walls.includes(sprite.id)) sprite.solid = true
    }
  })
  const { columns } = set.data
  const edits: [did: string, walls: readonly number[] | undefined][] = []
  const nothing = () => {}
  view.bindCallbacks({
    setCollision: nothing,
    setCollisions: nothing,
    setBridges: nothing,
    changePieces: (_set, { did, change, walls: made }) => {
      edits.push([did, made])
      put((data) => {
        data.pieces = [...change(data.pieces)]
        for (const sprite of data.sprites) if (made?.includes(sprite.id)) sprite.solid = true
      })
      view.refreshTileCollision()
    },
    setShapes: nothing,
    setSurface: nothing,
    setTags: nothing,
    setTerrain: nothing,
    removeTerrain: nothing,
    drawOn: nothing,
    deletePicture: () => false,
    sheetUsers: () => ({ maps: [], things: [], characters: [] }) as never,
  })
  view.attachDetail(pane)
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, child: pane })
  window.present()
  await view.setProject(project.resource)
  const parts = pane as unknown as Parts
  const editor = parts._piece_editor
  return {
    edits,
    columns,
    pieces: () => set.data?.pieces,
    brush: (name: string) => parts._brush_group.set_active_name(name),
    /** Whether the inspector and the question about a picture are to be seen, and how many pictures are framed. */
    seen: () => [
      parts._inspector.get_visible(),
      editor.get_visible(),
      (parts._sheet as unknown as { _frames: unknown[] })._frames.length,
    ],
    mark(span: SheetSpan) {
      parts._sheet.emit('tile-selected', span.row * columns + span.col)
      parts._sheet.emit('stamp-selected', { span, indices: [] })
    },
    tapOne: (index: number) => parts._sheet.emit('tile-selected', index),
    title: () => editor._title_label.get_label(),
    above: () => editor._above_row.get_value(),
    setAbove: (rows: number) => editor._above_row.set_value(rows),
    offers: () => [editor._above_list, editor._make_button, editor._apart_button].map((part) => part.get_visible()),
    make: () => editor._make_button.emit('clicked'),
    takeApart: () => editor._apart_button.emit('clicked'),
    /** An Undo or a friend. */
    becomes(next: SheetPiece[]) {
      put((data) => {
        data.pieces = next
      })
      view.refreshTileCollision()
    },
    close: () => window.destroy(),
  }
}
