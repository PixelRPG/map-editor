/** The widget half of `without-a-mouse.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { appendCard } from '../../utils/flow-cards.ts'
import { SequenceStrip } from '../cast/sequence-strip.ts'
import { CardGallery } from '../common/card-gallery.ts'
import { type LayerDescriptor, LayersPage } from './layers-page.ts'
import { solidPaintableRect } from './pixel-probe.ts'
import { SheetGrabber } from './sheet-grabber.ts'
import { type SheetStampPick, sheetGridOf } from './tile-sheet.geometry.ts'
import { TilePalette } from './tile-palette.ts'
import { type SheetTakes, TileSheet } from './tile-sheet.ts'

const { ALT_MASK, SHIFT_MASK } = Gdk.ModifierType
const GREY = { r: 90, g: 90, b: 90 }

export type Key = 'Up' | 'Down' | 'Left' | 'Right' | 'Return' | 'Menu' | 'F10'
type Held = 'Alt' | 'Shift' | null

function onScreen<T>(child: Gtk.Widget, use: (window: Adw.Window) => T): T {
  Adw.init()
  const window = new Adw.Window({ content: child, defaultWidth: 500, defaultHeight: 500 })
  window.present()
  try {
    return use(window)
  } finally {
    window.set_focus(null)
    window.destroy()
  }
}

/** Press a key on the widget that has the focus, or on the nearest one around it that wants it. */
function press(window: Adw.Window, key: Key, held: Held = null): boolean {
  const state = held === 'Alt' ? ALT_MASK : held === 'Shift' ? SHIFT_MASK : 0
  for (let widget = window.get_focus(); widget; widget = widget.get_parent()) {
    const controllers = widget.observe_controllers()
    for (let i = 0; i < controllers.get_n_items(); i++) {
      const controller = controllers.get_item(i)
      // GTK's own have no handler of ours, and answer false.
      if (!(controller instanceof Gtk.EventControllerKey)) continue
      if (controller.emit('key-pressed', Gdk[`KEY_${key}`], 0, state) as unknown as boolean) return true
    }
  }
  return false
}

function letGoOfShift(widget: Gtk.Widget): void {
  const controllers = widget.observe_controllers()
  for (let i = 0; i < controllers.get_n_items(); i++) {
    const controller = controllers.get_item(i)
    if (controller instanceof Gtk.EventControllerKey) controller.emit('key-released', Gdk.KEY_Shift_L, 0, SHIFT_MASK)
  }
}

/** Walk a sheet of 4 × 3 tiles, with a tree two tiles tall at its lower right; what it picked, and what a screen reader heard. */
export function onTheSheet(
  steps: readonly (readonly [Key, Held?])[],
  takes: SheetTakes = 'block',
): { picked: string[]; said: string[] } {
  const sheet = new TileSheet()
  sheet.setSheet(
    solidPaintableRect(64, 48, GREY),
    sheetGridOf({ columns: 4, rows: 3, spriteWidth: 16, spriteHeight: 16 }, 64, 48),
  )
  sheet.setPieces([{ col: 3, row: 1, columns: 1, rows: 2 }])
  sheet.takes = takes
  sheet.markTiles([1, 5])
  sheet.setWords((index) => (index === 1 ? 'Water' : null))
  const picked: string[] = []
  const said: string[] = []
  sheet.announce = (words: string) => void said.push(words)
  sheet.connect('tile-selected', (_s: TileSheet, id: number) => void picked.push(`${id}`))
  sheet.connect('stamp-selected', (_s: TileSheet, { span }: SheetStampPick) => {
    picked.push(`${span.columns} × ${span.rows}`)
  })
  sheet.connect('tiles-painted', (_s: TileSheet, tiles: number[]) => void picked.push(tiles.join('+')))
  return onScreen(sheet, (window) => {
    sheet.grab_focus()
    for (const [key, held = null] of steps) press(window, key, held)
    if (steps.some(([, held]) => held === 'Shift')) letGoOfShift(sheet)
    return { picked, said }
  })
}

/** How many stops of Tab a grid with `count` tiles is. */
export function stopsInPalette(count: number): number {
  const palette = new TilePalette()
  palette.setTiles(Array.from({ length: count }, (_, id) => ({ id, color: '#888888' })))
  const box = new Gtk.Box()
  box.append(palette)
  box.append(new Gtk.Button())
  return onScreen(box, (window) => {
    window.set_focus(null)
    let stops = 0
    while (stops < 9 && box.child_focus(Gtk.DirectionType.TAB_FORWARD) && window.get_focus()?.is_ancestor(palette)) {
      stops++
    }
    return stops
  })
}

/** How many stops of Tab `count` cards in a grid are. */
export function stopsOnCards(count: number): number {
  const flow = new Gtk.FlowBox({ selectionMode: Gtk.SelectionMode.NONE })
  for (let i = 0; i < count; i++) appendCard(flow, new Gtk.Button())
  return onScreen(flow, (window) => {
    window.set_focus(null)
    let stops = 0
    while (stops < 9 && flow.child_focus(Gtk.DirectionType.TAB_FORWARD)) stops++
    return stops
  })
}

/** Move the card `from` with Alt and arrows; the order afterwards, and the card that has the keyboard. */
export function moveCard(from: string, keys: readonly Key[], reorderable = true): { order: string; focus: string } {
  const gallery = new CardGallery()
  gallery.reorderable = reorderable
  let order = ['a', 'b', 'c']
  const show = () => gallery.setItems(order.map((id) => ({ id, title: id, subtitle: '' })))
  show()
  gallery.connect('reorder-requested', (_g: CardGallery, dragged: string, target: string) => {
    order = order.filter((id) => id !== dragged)
    order.splice(order.indexOf(target), 0, dragged)
    show()
  })
  return onScreen(gallery, (window) => {
    const cards = () => (gallery as unknown as { _cardsById: Map<string, Gtk.Widget> })._cardsById
    ;(cards().get(from) as unknown as { takeFocus(): void }).takeFocus()
    for (const key of keys) press(window, key, 'Alt')
    const focus = window.get_focus()
    const has = [...cards()].find(([, card]) => focus instanceof Gtk.Button && focus.get_parent() === card)
    return { order: order.join(''), focus: has?.[0] ?? 'none' }
  })
}

/** Move the layer `from` with Alt and arrows, as the host does it; its place, and the layer that has the keyboard. */
export function moveLayer(from: string, keys: readonly Key[]): { asked: string[]; focus: string } {
  const page = new LayersPage()
  let layers: LayerDescriptor[] = ['a', 'b', 'c'].map((id) => ({ id, name: id, tileCount: 0 }))
  page.setLayers(layers)
  const asked: string[] = []
  page.connect('layer-move-requested', (_p: LayersPage, id: string, _plane: string, index: number) => {
    asked.push(`${id} ${index}`)
    const moved = layers.find((layer) => layer.id === id) as LayerDescriptor
    layers = layers.filter((layer) => layer !== moved)
    layers.splice(index, 0, moved)
    page.setLayers(layers)
  })
  return onScreen(page, (window) => {
    const rows = () => (page as unknown as { _layers: Map<string, { row: Gtk.Widget }> })._layers
    rows().get(from)?.row.grab_focus()
    for (const key of keys) press(window, key, 'Alt')
    const focus = [...rows()].find(([, { row }]) => window.get_focus() === row)?.[0] ?? 'none'
    return { asked, focus }
  })
}

/** Alt and an arrow on the picture `from` of three; the gap it asks to be moved to. */
export function movePicture(from: number, key: Key): string[] {
  const strip = new SequenceStrip()
  strip.setFrames([0, 1, 2].map((spriteId) => ({ spriteId, duration: 200 })))
  strip.select(from)
  const asked: string[] = []
  strip.connect('picture-moved', (_s: SequenceStrip, at: number, gap: number) => void asked.push(`${at} → ${gap}`))
  return onScreen(strip, (window) => {
    let chip = strip.get_first_child()
    for (let i = 0; i < from; i++) chip = chip?.get_next_sibling() ?? null
    chip?.grab_focus()
    press(window, key, 'Alt')
    return asked
  })
}

/** Where Tab goes in a sheet with its handle on top, one stop after the other. */
export function stopsInPhoneSheet(): string[] {
  const grabber = new SheetGrabber()
  grabber.append(new Adw.Bin())
  const box = new Gtk.Box({ orientation: Gtk.Orientation.VERTICAL })
  box.append(grabber)
  box.append(new Gtk.Button({ label: 'Brush' }))
  return onScreen(box, (window) => {
    window.set_focus(null)
    return [0, 1].map(() => {
      box.child_focus(Gtk.DirectionType.TAB_FORWARD)
      return window.get_focus() === grabber ? 'handle' : 'button'
    })
  })
}
