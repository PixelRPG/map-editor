import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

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

/** A brush of two tiles plus one that also counts as it. */
const BRUSH = { id: 'water', name: 'Water', tiles: { '255': 1, '0': 2 }, members: [3] }

export interface BrushDialogRun {
  /** The row's entries and marked one, when the brush opened. */
  entries: string[]
  marked: string
  subtitle: string
  draft: TerrainDraft | null
}

/** `pick` names the entry to choose; `save: false` closes the dialog instead. */
export function runBrushDialog(
  surfaces: Readonly<Record<number, string>>,
  { pick, save = true }: { pick?: string; save?: boolean } = {},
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
    },
    [BRUSH],
  )
  let draft: TerrainDraft | null = null
  dialog.connect('terrain-saved', (_d: TerrainDefineDialog, saved: TerrainDraft) => {
    draft = saved
  })
  window.present()
  dialog.present(window)
  dialog.openAt(BRUSH.id)

  // A brush without a block opens on the fix-up page, with its own row.
  const row = dialog._fixup_surface_row
  const model = row.model as Gtk.StringList
  const entries = Array.from({ length: model.get_n_items() }, (_unused, index) => model.get_string(index) ?? '')
  const marked = entries[row.selected] ?? ''
  const subtitle = row.subtitle ?? ''
  if (pick !== undefined) row.selected = entries.indexOf(pick)
  if (save) dialog._fixup_create_button.emit('clicked')
  else dialog.force_close()
  window.destroy()
  return { entries, marked, subtitle, draft }
}
