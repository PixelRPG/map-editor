/** The widget half of `ground-row.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { atRest } from '../../utils/at-rest.probe.ts'
import { controllersOf } from '../../utils/controllers.ts'
import { BrushPage, type TerrainChipDescriptor } from './brush-page.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { solidPaintableRect } from './pixel-probe.ts'
import { sheetGridOf } from './tile-sheet.geometry.ts'

export { hasDisplay } from './pixel-probe.ts'

const SHEET = { columns: 8, rows: 8, spriteWidth: 16, spriteHeight: 16 }
const SIDE = SHEET.columns * SHEET.spriteWidth

export const OF_SHEET = ['Path', 'Pond', 'Tilled soil', 'Fence'].map((name): TerrainChipDescriptor => ground(name))
export const OWN = ['Red carpet', 'Moss', 'Lava'].map(
  (name): TerrainChipDescriptor => ({ ...ground(name), isOwn: true }),
)

function ground(name: string): TerrainChipDescriptor {
  return { id: name, name, tiles: [], tilePx: 16 }
}

/** The page of the brushes, beside a map or `isSmall` on a phone, with the grounds it is told. */
export async function openRow(isSmall: boolean) {
  loadPackageStyles()
  const page = new BrushPage()
  const window = new Gtk.Window({ child: page, defaultWidth: isSmall ? 360 : 320, defaultHeight: 640 })
  const heard: string[] = []
  page.connect('terrain-selected', (_page: unknown, id: string) => void heard.push(id))
  page.setSmall(isSmall)
  page.setSheet(solidPaintableRect(SIDE, SIDE, { r: 60, g: 140, b: 80 }), sheetGridOf(SHEET, SIDE, SIDE))
  window.present()
  const { _terrain_row: row, _terrain_box: box } = page
  const groups = [page._terrain_chips, page._own_ground_chips]
  const plus = page._own_ground_button
  const edges = (widget: Gtk.Widget) => {
    const [, bounds] = widget.compute_bounds(box)
    return { from: Math.round(bounds.get_x()), to: Math.round(bounds.get_x() + bounds.get_width()) }
  }
  const chip = (id: string) => groups.flatMap((group) => group.get_toggle_by_name(id)?.get_child() ?? [])[0]
  return {
    heard,
    async show(grounds: readonly TerrainChipDescriptor[]) {
      page.setTerrains(grounds, null)
      await atRest(window)
    },
    /** What is there from left to right, and where. */
    places(grounds: readonly TerrainChipDescriptor[]) {
      const all = [{ name: '+', ...edges(plus) }, ...grounds.map(({ id }) => ({ name: id, ...edges(chip(id)) }))]
      return all.sort((one, other) => one.from - other.from)
    },
    height: () => row.get_height(),
    /** The row above it: what it begins with, whether its switch for the walls is there, and whether a bar lies over either. */
    above() {
      const first = page._tileset_row.get_first_child() as Gtk.Button
      const [, bounds] = first.compute_bounds(page._tileset_row)
      return {
        begins: first.get_action_name(),
        isWhole: first.get_width() > 0 && bounds.get_x() >= 0,
        hasWalls: page._walls_toggle.get_visible(),
        hasBars: [page._tileset_scroller, row].map((one) => one.hscrollbarPolicy === Gtk.PolicyType.AUTOMATIC),
      }
    },
    /** A picture that can be pulled larger comes into the hand, and the button for that into the row. */
    async holdLarge() {
      page.setCanPull(true)
      await atRest(window)
    },
    /** How much is free below the lowest chip, where the bar of the row lies. */
    roomForBar: () =>
      row.get_height() - Math.max(...groups.filter((one) => one.get_visible()).map((one) => one.get_height())),
    tap: (id: string) => groups.find((group) => group.get_toggle_by_name(id))?.set_active_name(id),
    arm: (id: string | null) => page.selectTerrain(id),
    active: () => groups.map((group) => group.get_active_name()),
    async bringIntoSight(id: string) {
      page.showTerrain(id)
      await atRest(window)
      const { from, to } = edges(chip(id))
      const at = row.get_hadjustment().get_value()
      return from >= at && to <= at + row.get_width()
    },
    /** One notch of a mouse wheel over the `tilesets` or the grounds: where the row is then, and whether the page does not get it. */
    async wheel(what: 'tilesets' | 'grounds', notches: number) {
      const over = what === 'grounds' ? row : page._tileset_scroller
      const [wheel] = controllersOf(over, Gtk.EventControllerScroll).filter(
        (one) => one.get_propagation_phase() === Gtk.PropagationPhase.CAPTURE,
      )
      const isTaken = wheel.emit('scroll', 0, notches) as unknown as boolean
      await atRest(window)
      return { at: over.get_hadjustment().get_value(), isTaken }
    },
    /** The arrow keys go through the chips to the last one: whether it is seen. */
    async keysToLast(id: string) {
      const group = groups.find((one) => one.get_toggle_by_name(id)) as Gtk.Widget
      group.child_focus(Gtk.DirectionType.TAB_FORWARD)
      const isThere = () => !!window.get_focus() && !!chip(id) && chip(id).is_ancestor(window.get_focus() as Gtk.Widget)
      for (let i = 0; i < 20 && !isThere(); i++) window.child_focus(Gtk.DirectionType.RIGHT)
      const isSeen = () => {
        const { from, to } = edges(chip(id))
        const at = row.get_hadjustment().get_value()
        return from >= at && to <= at + row.get_width()
      }
      // GTK slides there.
      await until(isSeen)
      return { isThere: isThere(), isSeen: isSeen() }
    },
    close: () => window.destroy(),
  }
}
