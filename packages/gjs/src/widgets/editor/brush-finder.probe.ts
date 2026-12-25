/** The widget half of `brush-finder.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import type Adw from '@girs/adw-1'
import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import type { TerrainChipDescriptor, TilesetChipDescriptor } from './brush-page.ts'
import { EditorPages } from './editor-pages.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil, solidPaintableRect } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'
import { sheetGridOf } from './tile-sheet.geometry.ts'

export { hasDisplay } from './pixel-probe.ts'

const SHEET = { columns: 30, rows: 30, spriteWidth: 16, spriteHeight: 16 }
const SIDE = SHEET.columns * SHEET.spriteWidth
/** Where the tree of the first tileset is: far from the corner, both ways. */
const TREE = 20 * SHEET.columns + 12

const cell = (id: number, tag?: string) => ({
  id,
  col: id % SHEET.columns,
  row: Math.floor(id / SHEET.columns),
  ...(tag ? { tags: [tag] } : {}),
})

const TILESETS: TilesetChipDescriptor[] = [
  {
    id: 'outside',
    name: 'Outside',
    pictures: { columns: SHEET.columns, sprites: [cell(0), cell(3, 'water'), cell(TREE, 'tree')] },
    grounds: [
      { id: 'path', name: 'Path' },
      { id: 'water', name: 'Water' },
    ],
  },
  { id: 'inside', name: 'Inside', pictures: { columns: SHEET.columns, sprites: [cell(7, 'chair')] } },
]

/** A phone with the Brush page on show, and what the page says to the app. */
export function openPhone() {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = new EditorPages()
  pages.host(editor.pageSlots)
  const page = pages.brush
  const picture = solidPaintableRect(SIDE, SIDE, { r: 60, g: 140, b: 80 })
  const heard: string[] = []
  const load = (id: string) => {
    const tileset = TILESETS.find((one) => one.id === id)
    page.setSheet(picture, sheetGridOf(SHEET, SIDE, SIDE))
    page.selectTileset(id)
    const grounds = tileset?.grounds ?? []
    page.setTerrains(
      grounds.map((ground): TerrainChipDescriptor => ({ ...ground, tiles: [] })),
      null,
    )
  }
  page.setTilesets(TILESETS, null)
  load('outside')
  page.connect('tile-selected', (_p: unknown, id: number) => void heard.push(`tile ${id}`))
  page.connect('terrain-selected', (_p: unknown, id: string) => void heard.push(`ground ${id}`))
  page.connect('tileset-selected', (_p: unknown, id: string) => {
    heard.push(`tileset ${id}`)
    load(id)
  })
  editor.sheetPage = 'brush'
  window.present()
  pumpUntil(() => editor.get_width() > 0, 'editor window')
  editor.openSheet()
  pumpUntil(() => page._sheet.get_height() > 0, 'tile sheet')

  const finder = (page as unknown as { _finder: import('./brush-finder.ts').BrushFinder })._finder
  const outer = editor._sheet_scroller
  const chips = () => {
    const names: string[] = []
    for (let i = 0; i < page._terrain_chips.get_n_toggles(); i++)
      names.push(page._terrain_chips.get_toggle(i)?.get_name() ?? '')
    return names
  }
  return {
    page,
    finder,
    heard,
    chips,
    type(word: string) {
      finder.field.set_text(word)
      finder.field.emit('search-changed')
    },
    escape: () => finder.field.emit('stop-search'),
    enter: () => finder.field.emit('activate'),
    tap(index: number) {
      page._sheet.emit('tile-selected', index)
    },
    /** What is pale and what is not, as the sheet was told. */
    found: () => {
      const found = (page._sheet as unknown as { _found: ReadonlySet<number> | null })._found
      return found && [...found]
    },
    isTyping: () => window.get_focus()?.is_ancestor(finder.field) ?? false,
    raise: () => editor.fillWithSheet(),
    height: () => editor.detent,
    /** The rows around the tiles that are there. */
    rows: () =>
      [page._layer_row, page._mode_toggle, page._tileset_row, page._sheet_hint].map((row) => row.get_visible()),
    /** How far below the top of what scrolls the tree is, and how far from its left edge, once that has settled. */
    treeAt() {
      const rect = page._sheet.rectOfSpan({ col: 12, row: 20, columns: 1, rows: 1 })
      const at = (around: Gtk.Widget) =>
        page._sheet.compute_point(around, new Graphene.Point({ x: rect?.x ?? 0, y: rect?.y ?? 0 }))[1]
      const seen = () => at(outer).y >= 0 && at(outer).y < outer.get_height()
      pumpUntil(seen, 'the tree to come into view')
      return { below: at(outer).y, across: at(page._sheet_scroller).x, tile: rect?.height ?? 0 }
    },
    hint: () => (finder.answer.get_first_child() as Adw.StatusPage).get_description() ?? '',
    /** Height of all that stands above the tiles, with the page at its start. */
    aboveTiles() {
      const above = (widget: Gtk.Widget) => {
        let sum = 0
        for (let one = widget.get_prev_sibling(); one; one = one.get_prev_sibling())
          if (one.get_visible()) sum += one.measure(Gtk.Orientation.VERTICAL, 336)[1] + 12
        return sum
      }
      const head = page.head.measure(Gtk.Orientation.VERTICAL, 360)[1]
      return head + above(page._mode_stack) + above(page._sheet_scroller)
    },
    close: () => window.destroy(),
  }
}

export { TREE }
