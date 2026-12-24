/** The widget half of `tile-reach.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Graphene from '@girs/graphene-1.0'
import Gtk from '@girs/gtk-4.0'

import { EditorPages } from './editor-pages.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil, solidPaintableRect } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'
import { sheetGridOf, sheetSize } from './tile-sheet.geometry.ts'

export { hasDisplay } from './pixel-probe.ts'

/** The starter's tileset: far bigger than a phone, both ways. */
const SHEET = { columns: 57, rows: 31, spriteWidth: 16, spriteHeight: 16, spacing: 1 }

const BLUE = { r: 53, g: 132, b: 228 }

function starterGrid() {
  const grid = sheetGridOf(SHEET, 57 * 17 - 1, 31 * 17 - 1)
  if (!grid) throw new Error('no grid for the starter sheet')
  return grid
}

export interface ReachReport {
  /** Scrollers around the tiles that go up and down. A finger only ever moves the outermost. */
  upAndDown: number
  /** Whether that scroller comes down to the last row of tiles. */
  lastRow: boolean
  /** Whether the page's first row is in the same scroller. */
  firstRow: boolean
  /** Scrollers around the tiles that go sideways, and whether they reach the last column. */
  sideways: number
  lastColumn: boolean
}

/** What a finger can scroll to on the phone sheet's Brush page. */
export function fingerReach(): ReachReport {
  loadPackageStyles()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 360, default_height: 640, decorated: false })
  window.set_child(editor)
  editor.setLayout('phone')
  const pages = new EditorPages()
  pages.host(editor.pageSlots)
  const sheet = pages.brush._sheet
  pages.brush.setSheet(solidPaintableRect(57 * 17 - 1, 31 * 17 - 1, BLUE), starterGrid())
  editor.sheetPage = 'brush'
  window.present()
  pumpUntil(() => editor.get_width() > 0, 'editor window')
  editor.openSheet()
  pumpUntil(() => sheet.get_height() > 0, 'tile sheet')

  const vertical: Gtk.ScrolledWindow[] = []
  const horizontal: Gtk.ScrolledWindow[] = []
  for (let widget = sheet.get_parent(); widget; widget = widget.get_parent()) {
    if (!(widget instanceof Gtk.ScrolledWindow)) continue
    const [across, along] = widget.get_policy()
    if (along !== Gtk.PolicyType.NEVER) vertical.push(widget)
    if (across !== Gtk.PolicyType.NEVER) horizontal.push(widget)
  }
  const [width, height] = sheetSize(starterGrid(), sheet.scale)
  const page = vertical[0]
  const holds = (widget: Gtk.Widget, tall: number): boolean => {
    const [ok, at] = widget.compute_point(page, new Graphene.Point({ x: 0, y: 0 }))
    const top = at.y + page.get_vadjustment().get_value()
    return ok && top >= 0 && top + tall <= page.get_vadjustment().get_upper()
  }
  const result: ReachReport = {
    upAndDown: vertical.length,
    lastRow: holds(sheet, height),
    firstRow: holds(pages.brush._plane_chips, 1),
    sideways: horizontal.length,
    lastColumn: (horizontal[0]?.get_hadjustment().get_upper() ?? 0) >= width,
  }
  window.destroy()
  return result
}
