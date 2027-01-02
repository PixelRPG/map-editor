/** The widget half of `sheets-beside.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import type Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { atRest } from '../../utils/at-rest.probe.ts'
import { BrushPage, type TilesetChipDescriptor } from './brush-page.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { solidPaintableRect } from './pixel-probe.ts'
import type { PickBeside } from './sheets-beside.ts'
import { sheetGridOf } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

export { hasDisplay } from './pixel-probe.ts'

const ACROSS = 8
const PX = 16
const TREE = { col: 2, row: 0, columns: 2, rows: 3 }

function sheet(id: string, rows: number, more: Partial<TilesetChipDescriptor> = {}): TilesetChipDescriptor {
  const shape = { columns: ACROSS, rows, spriteWidth: PX, spriteHeight: PX }
  const [width, height] = [ACROSS * PX, rows * PX]
  const texture = solidPaintableRect(width, height, { r: 60, g: 140, b: 80 })
  return { id, name: id, sheet: texture, grid: sheetGridOf(shape, width, height), ...more }
}

const SHEETS = [
  sheet('small', 2, { chip: 'Drawn' }),
  sheet('large', 4, { chip: 'Drawn', pictures: { columns: ACROSS, sprites: [], pieces: [TREE] } as never }),
  sheet('forest', 6),
]

/** The page with two sheets of one chip and another one. It opens what it is asked for, as the app does. */
export async function openSheets() {
  loadPackageStyles()
  const page = new BrushPage()
  const window = new Gtk.Window({ child: page, defaultWidth: 320, defaultHeight: 640 })
  const heard: unknown[] = []
  const load = (id: string) => {
    const { sheet: texture = null, grid = null } = SHEETS.find((one) => one.id === id) ?? {}
    page.setSheet(texture, grid)
    page.selectTileset(id)
  }
  page.connect('tileset-selected', (_page: unknown, id: string) => {
    heard.push(id)
    load(id)
  })
  page.connect('picked-beside', (_page: unknown, { spriteSetId, indices }: PickBeside) => {
    heard.push([spriteSetId, ...indices])
  })
  page.setTilesets(SHEETS, null)
  load('small')
  window.present()
  await atRest(window)
  const chips = page._tileset_chips as Adw.ToggleGroup
  const sheets = () => {
    const found: TileSheet[] = []
    for (let one = page._sheets_box.get_first_child(); one; one = one.get_next_sibling())
      if (one instanceof TileSheet) found.push(one)
    return found
  }
  return {
    heard,
    chips: () => Array.from({ length: chips.get_n_toggles() }, (_one, i) => chips.get_toggle(i)?.get_tooltip()),
    active: () => chips.get_active_name(),
    tap: (id: string) => chips.set_active_name(id),
    /** The rows of each sheet from top to bottom, with a star at the one that is painted with. */
    shown: () =>
      sheets()
        .filter((one) => one.get_visible())
        .map((one) => `${one.grid?.rows}${one === page._sheet ? '*' : ''}`),
    scales: () => sheets().map(({ scale }) => scale),
    zoomIn: () => (page as unknown as { _sheetZoom: { step(by: 1): void } })._sheetZoom.step(1),
    /** The keyboard takes the tile it is on. */
    take(at: number, tile: number) {
      const one = sheets()[at]
      one.selectStamp(one.pieceAt(tile) ?? { col: tile % ACROSS, row: Math.floor(tile / ACROSS), columns: 1, rows: 1 })
      one.emit('tile-selected', tile)
    },
    load,
    search: () => page.openFind(),
    striped: () => {
      page._walls_toggle.set_active(true)
      return sheets().map((one) => one.showWalls)
    },
    close: () => window.destroy(),
  }
}
