import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { fixupCells } from './terrain-define-dialog.model.ts'
import { TerrainDefineDialog, type TerrainDraft } from './terrain-define-dialog.ts'

/**
 * The brush dialog's "What is it?" row, driven as an author drives it:
 * open a brush, maybe pick, press Save, read the draft. Which tiles the
 * answer is for and whether there is one at all are only wired together
 * in the widget, so the model spec cannot see them.
 *
 * GTK-only; the spec loads this lazily.
 */

const COLUMNS = 4

/** Two cells of the sample asking for different pieces. */
function twoPieces(): [number, number] {
  const cells = fixupCells({})
  const first = cells.findIndex((cell) => cell.mask != null)
  return [first, cells.findIndex((cell) => cell.mask != null && cell.mask !== cells[first]?.mask)]
}

/** A brush of two tiles plus one that also counts as it. */
const BRUSH = { id: 'water', name: 'Water', tiles: { '255': 1, '0': 2 }, members: [3] }

export interface BrushDialogRun {
  /** The row's entries and marked one, when the brush opened. */
  entries: string[]
  marked: string
  subtitle: string
  walkOn: boolean
  walkSubtitle: string
  draft: TerrainDraft | null
}

export interface BrushDialogOptions {
  pick?: string
  save?: boolean
  /** Tiles that are walls when the brush opens. */
  walls?: readonly number[]
  /** Move the walk switch: each value in turn. */
  walk?: readonly boolean[]
  /** A new "tile by tile" brush instead of the existing one. */
  isNew?: boolean
}

/** `pick` names the entry to choose; `save: false` closes the dialog instead. */
export function runBrushDialog(
  surfaces: Readonly<Record<number, string>>,
  { pick, save = true, walls = [], walk, isNew = false }: BrushDialogOptions = {},
): BrushDialogRun {
  Adw.init()
  const pixels = new Uint8Array(COLUMNS * 4).fill(255)
  const texture = Gdk.MemoryTexture.new(COLUMNS, 1, Gdk.MemoryFormat.R8G8B8A8, new GLib.Bytes(pixels), COLUMNS * 4)
  const window = new Gtk.Window({ default_width: 360, default_height: 640 })
  const dialog = new TerrainDefineDialog()
  dialog.setSheet(
    {
      texture,
      grid: {
        columns: COLUMNS,
        rows: 1,
        tileWidth: 1,
        tileHeight: 1,
        margin: 0,
        spacing: 0,
        imageWidth: COLUMNS,
        imageHeight: 1,
      },
      paintable: () => null,
      surfaceOf: (id) => surfaces[id] ?? null,
      walkOf: (id) => (walls.includes(id) ? 'wall' : 'free'),
    },
    [BRUSH],
  )
  let draft: TerrainDraft | null = null
  dialog.connect('terrain-saved', (_d: TerrainDefineDialog, saved: TerrainDraft) => {
    draft = saved
  })
  window.present()
  dialog.present(window)
  if (isNew) {
    dialog.setFullView(true)
    dialog.openAt('tile-by-tile')
    // Two pieces: tap a cell of the sample, then the tile it should be.
    for (const [index, cell] of twoPieces().entries()) {
      dialog._fixup_sample.emit('cell-activated', cell)
      dialog._fixup_sheet.emit('tile-selected', index + 1)
    }
  } else dialog.openAt(BRUSH.id)

  // A brush without a block opens on the fix-up page, with its own row.
  const row = dialog._fixup_surface_row
  const model = row.model as Gtk.StringList
  const entries = Array.from({ length: model.get_n_items() }, (_unused, index) => model.get_string(index) ?? '')
  const marked = entries[row.selected] ?? ''
  const subtitle = row.subtitle ?? ''
  // Read again: a new brush fills its rows as its pieces arrive.
  const walkRow = dialog._fixup_walk_row
  const walkOn = walkRow.active
  const walkSubtitle = walkRow.subtitle ?? ''
  for (const value of walk ?? []) walkRow.active = value
  if (pick !== undefined) row.selected = entries.indexOf(pick)
  if (save) dialog._fixup_create_button.emit('clicked')
  else dialog.force_close()
  window.destroy()
  return { entries, marked, subtitle, walkOn, walkSubtitle, draft }
}
