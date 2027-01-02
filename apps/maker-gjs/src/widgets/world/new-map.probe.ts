/** The widget half of `new-map.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import Pango from '@girs/pango-1.0'
import { until } from '@pixelrpg/engine/until'
import { SheetThumbnail } from '@pixelrpg/gjs'

import { loadTilesetPacks } from '../../services/starter-pack-catalog.ts'
import { type NewMapRequest, presentNewMapDialog } from './map-dialogs.ts'
import { choicesOfPacks, type TilesetChoice } from './tileset-choice.ts'

export { hasDisplay } from '../display.probe.ts'

function all<T extends Gtk.Widget>(root: Gtk.Widget, is: (widget: Gtk.Widget) => widget is T): T[] {
  const found = is(root) ? [root] : []
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) found.push(...all(child, is))
  return found
}

function settle(): void {
  const context = GLib.MainContext.default()
  for (let i = 0; i < 300 && context.iteration(false); i++);
}

/** The packs with ground to begin a map with, whatever the game has. */
export const packs = () => choicesOfPacks(new Set()).map(({ id }) => id)

/** Those with things alone, which are only on the shelf beside an open map. */
export const packsWithoutGround = () =>
  loadTilesetPacks().flatMap(({ pack: { id } }) => (packs().includes(id) ? [] : id))

/** The packs without the part their card shows. */
export const withoutCover = () =>
  choicesOfPacks(new Set()).flatMap(({ id, sheet, cover }) => (sheet && cover ? [] : id))

/** "New map" with every pack, `picked` being the one the open map uses, in a window of this size and with letters so many times as large. */
export async function openNewMap(
  [width, height]: readonly [number, number],
  picked = 'roguelike',
  letters = 1,
  own: readonly TilesetChoice[] = [],
) {
  Adw.init()
  const settings = Gtk.Settings.get_default()
  const dpi = settings?.gtk_xft_dpi
  if (settings) settings.gtk_xft_dpi = 96 * Pango.SCALE * letters
  const window = new Adw.Window({ content: new Gtk.Box(), defaultWidth: width, defaultHeight: height })
  window.present()
  const tilesets = [...own, ...choicesOfPacks(new Set())]
  let request: NewMapRequest | null = null
  presentNewMapDialog(
    window,
    { suggestedName: 'Map 2', fullView: false, tilesets, selectedTilesetId: picked },
    (asked) => {
      request = asked
    },
  )
  const dialog = window.get_visible_dialog() as Adw.AlertDialog
  const names = tilesets.map(({ name }) => name)
  const isLabel = (w: Gtk.Widget): w is Gtk.Label => w instanceof Gtk.Label
  const isButton = (w: Gtk.Widget): w is Gtk.Button => w instanceof Gtk.Button
  const nameOf = (button: Gtk.Widget) => all(button, isLabel)[0]?.label ?? ''
  const cards = all(dialog, (w): w is Gtk.ToggleButton => w instanceof Gtk.ToggleButton && names.includes(nameOf(w)))
  const create = all(dialog, isButton).find((button) => nameOf(button) === dialog.get_response_label('create'))
  await until(() => cards[0]?.get_mapped() && (create?.get_height() ?? 0) > 0)
  settle()
  const box = (widget: Gtk.Widget) => {
    const [, rect] = widget.compute_bounds(window)
    return {
      x: rect.get_x(),
      y: rect.get_y(),
      right: rect.get_x() + rect.get_width(),
      bottom: rect.get_y() + rect.get_height(),
    }
  }
  const isToggle = (w: Gtk.Widget): w is Gtk.ToggleButton => w instanceof Gtk.ToggleButton
  /** The row that begins with "Empty". */
  const floorButtons = () => {
    const toggles = all(dialog, isToggle)
    return toggles.slice(toggles.findIndex((button) => nameOf(button) === 'Empty'))
  }
  const shown = () => cards.filter((card) => card.get_mapped())
  return {
    /** How many lie side by side in each row. */
    rows() {
      const tops = shown().map((card) => Math.round(box(card).y))
      return [...new Set(tops)].map((top) => tops.filter((one) => one === top).length)
    },
    areWithin: () => shown().every((card) => box(card).x >= 0 && box(card).right <= window.get_width()),
    haveCovers: () =>
      cards.every((card) => all(card, (w): w is SheetThumbnail => w instanceof SheetThumbnail).length === 1),
    /** Without scrolling: the button lies in the window. */
    isCreateInSight: () => create !== undefined && create.get_mapped() && box(create).bottom <= window.get_height(),
    /** What is free below the names of the floors, where the bar of their row lies. */
    roomBelowFloors() {
      const isScroller = (w: Gtk.Widget): w is Gtk.ScrolledWindow => w instanceof Gtk.ScrolledWindow
      const row = all(dialog, isScroller)
        .filter((one) => all(one, isLabel).some(({ label }) => label === 'Empty'))
        .at(-1)
      if (!row) throw new Error('there is no row of floors')
      return box(row).bottom - Math.max(...all(row, isLabel).map((label) => box(label).bottom))
    },
    more() {
      const button = all(dialog, isButton).find((one) => one.get_mapped() && nameOf(one) === 'More…')
      button?.emit('clicked')
      settle()
      return button !== undefined
    },
    floors: () => floorButtons().map(nameOf),
    /** What is chosen as it is, or with that floor. */
    create(floor?: string): NewMapRequest | null {
      if (floor)
        floorButtons()
          .find((button) => nameOf(button) === floor)
          ?.set_active(true)
      dialog.emit('response', 'create')
      return request
    },
    pick(name: string): NewMapRequest | null {
      cards.find((card) => nameOf(card) === name)?.set_active(true)
      dialog.emit('response', 'create')
      return request
    },
    close() {
      dialog.force_close()
      window.destroy()
      if (settings && dpi !== undefined) settings.gtk_xft_dpi = dpi
    },
  }
}
