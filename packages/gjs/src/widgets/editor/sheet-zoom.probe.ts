/** The widget half of `sheet-zoom.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { atRest } from '../../utils/at-rest.probe.ts'
import { SignalScope } from '../../utils/signal-scope.ts'
import { SheetZoom } from './sheet-zoom.ts'
import { sheetGridOf, spanOfIndex, spanRect } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

export { hasDisplay } from './pixel-probe.ts'

const TILE = 16

/** An empty picture of `columns` × `rows` tiles of 16 px. */
function picture(columns: number, rows: number) {
  const [width, height] = [columns * TILE, rows * TILE]
  const bytes = new GLib.Bytes(new Uint8Array(width * height * 4))
  const texture = Gdk.MemoryTexture.new(width, height, Gdk.MemoryFormat.R8G8B8A8, bytes, width * 4)
  const layout = { columns, rows, spriteWidth: TILE, spriteHeight: TILE }
  return { texture, grid: sheetGridOf(layout, width, height) }
}

/** A sheet of 60 × 40 tiles in a scroller, as under Graphics; `isPage` as beside the map, where the page goes down. */
export async function openSheet({ width = 330, height = 300, isPage = false } = {}) {
  const sheet = new TileSheet()
  const inner = new Gtk.ScrolledWindow({ child: sheet, hexpand: true, vexpand: true })
  if (isPage) inner.set_policy(Gtk.PolicyType.EXTERNAL, Gtk.PolicyType.NEVER)
  const outer = isPage ? new Gtk.ScrolledWindow({ child: inner, hscrollbarPolicy: Gtk.PolicyType.NEVER }) : inner
  outer.set_size_request(width, height)
  const zoom = new SheetZoom(sheet, inner, isPage)
  const signals = new SignalScope()
  zoom.connect(signals)
  const show = async (columns: number, rows: number) => {
    const { texture, grid } = picture(columns, rows)
    sheet.setSheet(texture, grid)
    await settle()
  }
  // In a box: the window may be larger than the size that is asked for.
  const box = new Gtk.Box({ halign: Gtk.Align.START, valign: Gtk.Align.START })
  box.append(outer)
  const window = new Gtk.Window({ child: box })
  // The sheet has its size and its place, and "all of it" the factor of the new room.
  const settle = () => atRest(window)
  window.present()
  await until(() => outer.get_width() >= width)
  await show(60, 40)
  const adjustments = [inner.get_hadjustment(), outer.get_vadjustment()]
  type Place = { widget: Gtk.Widget; x: number; y: number }
  const inside = zoom as unknown as {
    _step(direction: 1 | -1, around: Place): void
    _spotAt(place: Place): readonly [number, number] | null
    _zoomTo(scale: number, around: Place, spot: readonly [number, number] | null): void
  }
  const middleOf = (tile: number): Place => {
    const { grid } = sheet
    const rect = grid && spanRect(grid, sheet.get_width() / grid.imageWidth, spanOfIndex(grid, tile))
    return { widget: sheet, x: rect ? rect.x + rect.width / 2 : 0, y: rect ? rect.y + rect.height / 2 : 0 }
  }
  return {
    zoom,
    show,
    scale: () => sheet.scale,
    /** In px of the picture: what is in the middle of the scroller. */
    middle: () =>
      adjustments.map((adj) => Math.round((adj.get_value() + adj.get_page_size() / 2) / sheet.scale)) as number[],
    async scrollTo(x: number, y: number) {
      adjustments[0].set_value(x)
      adjustments[1].set_value(y)
      await settle()
    },
    pick: (tile: number) => sheet.selectTile(tile),
    /** Where the middle of `tile` is in the scroller. */
    placeOf(tile: number) {
      const rect = sheet.rectOfSpan({ col: tile % 60, row: Math.floor(tile / 60), columns: 1, rows: 1 })
      if (!rect) return null
      const [x, y] = adjustments.map((adj) => adj.get_value())
      return [Math.round(rect.x + rect.width / 2 - x), Math.round(rect.y + rect.height / 2 - y)]
    },
    /** So many notches of the wheel within one frame, with the pointer over the middle of `tile`. */
    wheelOver(tile: number, direction: 1 | -1, notches = 1) {
      for (let i = 0; i < notches; i++) inside._step(direction, middleOf(tile))
    },
    /** Two fingers come down on `tile`, and mean one factor after the other before the next frame. */
    pinchOn(tile: number, scales: readonly number[]) {
      const start = middleOf(tile)
      const [x, y] = [start.x - adjustments[0].get_value(), start.y - adjustments[1].get_value()]
      const fingers = isPage ? start : { widget: inner as Gtk.Widget, x, y }
      const held = inside._spotAt(fingers)
      for (const scale of scales) inside._zoomTo(scale, fingers, held)
    },
    async setWidth(px: number) {
      outer.set_size_request(px, height)
      await until(() => outer.get_width() === px)
      await settle()
    },
    settle,
    close() {
      signals.disconnectAll()
      window.destroy()
    },
  }
}
