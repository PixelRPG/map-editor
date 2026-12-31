/** The widget half of `tile-reach.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Graphene from '@girs/graphene-1.0'
import Gsk from '@girs/gsk-4.0'
import Gtk from '@girs/gtk-4.0'

import { EditorPages } from './editor-pages.ts'
import { loadPackageStyles } from './phone-chrome.probe.ts'
import { pumpUntil, solidPaintableRect } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'
import { SheetDetentController } from './sheet-detent-controller.ts'
import type { SheetDetent } from './sheet-detents.ts'
import { type SheetStampPick, sheetGridOf, sheetSize } from './tile-sheet.geometry.ts'
import { TileSheet } from './tile-sheet.ts'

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
  /** Whether the three heights are on show above it, however far it is scrolled, and gone with the page. */
  heightsStay: boolean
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
  const chips = pages.brush.planeChips
  editor.sheetPage = 'layers'
  const onLayers = chips.get_mapped()
  editor.sheetPage = 'brush'
  const result: ReachReport = {
    upAndDown: vertical.length,
    lastRow: holds(sheet, height),
    firstRow: holds(pages.brush._layer_row, 1),
    heightsStay: chips.get_mapped() && !chips.is_ancestor(page) && !onLayers,
    sideways: horizontal.length,
    lastColumn: (horizontal[0]?.get_hadjustment().get_upper() ?? 0) >= width,
  }
  window.destroy()
  return result
}

interface SheetParts {
  _touch: boolean
  _drag: { set_state(state: Gtk.EventSequenceState): boolean }
  _onDragBegin(gesture: unknown, x: number, y: number): void
  _onHold(): void
  _onDragUpdate(dx: number, dy: number): void
  _onDragEnd(dx: number, dy: number): void
  _clearDrag(): void
}

export interface DragReport {
  /** Whether the sheet took the press away from everything around it. */
  claimed: boolean
  /** `columns × rows` of the block that was picked, `null` for one tile. */
  picked: string | null
}

/** Pull from the first tile two to the right and one down. */
export function pullOverTiles(by: 'mouse' | 'finger' | 'held finger'): DragReport {
  Adw.init()
  const sheet = new TileSheet()
  sheet.setSheet(solidPaintableRect(57 * 17 - 1, 31 * 17 - 1, BLUE), starterGrid())
  let claimed = false
  let picked: string | null = null
  sheet.connect('stamp-selected', (_s: TileSheet, { span }: SheetStampPick) => {
    picked = `${span.columns} × ${span.rows}`
  })
  const gesture = {
    get_current_event_device: () => null,
    set_state: (state: Gtk.EventSequenceState) => {
      claimed ||= state === Gtk.EventSequenceState.CLAIMED
      return true
    },
  }
  const parts = sheet as unknown as SheetParts
  parts._drag = gesture
  // No real finger in a test: the device a press came from is all that differs.
  const device = { get_source: () => Gdk.InputSource.TOUCHSCREEN }
  parts._onDragBegin(by === 'mouse' ? gesture : { ...gesture, get_current_event_device: () => device }, 10, 10)
  if (by === 'held finger') parts._onHold()
  const step = 17 * sheet.scale
  parts._onDragUpdate(2 * step, step)
  parts._onDragEnd(2 * step, step)
  return { claimed, picked }
}

/** A press of the right button on the lower half of the tree, after `taps` with the left one. */
export function rightClickOnTree(taps: number): string[] {
  const { sheet, taken, tap, at } = treeSheet()
  const window = new Gtk.Window({ child: sheet })
  window.present()
  pumpUntil(() => sheet.get_mapped(), 'tile sheet')
  for (let i = 0; i < taps; i++) tap()
  const controllers = sheet.observe_controllers()
  for (let i = 0; i < controllers.get_n_items(); i++) {
    const one = controllers.get_item(i)
    if (one instanceof Gtk.GestureClick && one.get_button() === Gdk.BUTTON_SECONDARY) one.emit('pressed', 1, ...at)
  }
  window.destroy()
  return taken
}

/** The blocks taken by one tap after the other on a tile, the lower half of a tree two tiles tall. */
export function tapOnTree(taps: number, by: 'mouse' | 'held finger' = 'mouse'): string[] {
  const { taken, tap } = treeSheet(by)
  for (let i = 0; i < taps; i++) tap()
  return taken
}

/** What the same way says on a sheet that is painted on: the strokes. */
export function paintOverTiles(by: 'mouse' | 'finger' | 'held finger' | 'tapping finger'): string[] {
  const { sheet, taken } = treeSheet()
  sheet.takes = 'paint'
  sheet.connect('tiles-painted', (_s: TileSheet, tiles: number[]) => void taken.push(tiles.join('+')))
  const parts = sheet as unknown as SheetParts
  const device = { get_source: () => (by === 'mouse' ? Gdk.InputSource.MOUSE : Gdk.InputSource.TOUCHSCREEN) }
  const gesture = { get_current_event_device: () => device, set_state: () => true }
  parts._drag = gesture
  parts._onDragBegin(gesture, 10, 10)
  if (by === 'held finger') parts._onHold()
  const step = 17 * sheet.scale
  if (by === 'finger') parts._clearDrag()
  else if (by !== 'tapping finger') parts._onDragUpdate(2 * step, 0)
  parts._onDragEnd(by === 'tapping finger' ? 0 : 2 * step, 0)
  return taken
}

/** A tap on the lower half of the tree, and a way over three tiles, where only one tile is taken at a time. */
export function takeOneOfTree(): string[] {
  const { sheet, taken, tap } = treeSheet()
  sheet.takes = 'one'
  tap()
  const parts = sheet as unknown as SheetParts
  parts._onDragBegin(parts._drag, 10, 10)
  const step = 17 * sheet.scale
  parts._onDragUpdate(2 * step, 0)
  parts._onDragEnd(2 * step, 0)
  return taken
}

/** Whether the tile that was taken is meant by itself: tapped, by the right button or the menu key, and by a finger that held. */
export function aloneOfTree(): boolean[] {
  const alone = (by: 'mouse' | 'held finger', take: 'tap' | 'itself') => {
    const { sheet, tap } = treeSheet(by)
    sheet.takes = 'one'
    if (take === 'tap') tap()
    else (sheet as unknown as { _takeOne(index: number): void })._takeOne(57)
    return sheet.isTileAlone
  }
  return [alone('mouse', 'tap'), alone('mouse', 'itself'), alone('held finger', 'tap')]
}

function treeSheet(by: 'mouse' | 'held finger' = 'mouse') {
  Adw.init()
  const sheet = new TileSheet()
  sheet.setSheet(solidPaintableRect(57 * 17 - 1, 31 * 17 - 1, BLUE), starterGrid())
  sheet.setPieces([{ col: 0, row: 0, columns: 1, rows: 2 }])
  const taken: string[] = []
  sheet.connect('tile-selected', (_s: TileSheet, index: number) => void taken.push(`tile ${index}`))
  sheet.connect('stamp-selected', (_s: TileSheet, { indices }: SheetStampPick) => {
    taken[taken.length - 1] = indices.join('+')
  })
  const parts = sheet as unknown as SheetParts
  const device = { get_source: () => (by === 'mouse' ? Gdk.InputSource.MOUSE : Gdk.InputSource.TOUCHSCREEN) }
  const gesture = { get_current_event_device: () => device, set_state: () => true }
  const at = [10, 17 * sheet.scale + 10] as const
  const tap = () => {
    parts._drag = gesture
    parts._onDragBegin(gesture, ...at)
    if (by === 'held finger') parts._onHold()
    parts._onDragEnd(0, 0)
  }
  return { sheet, taken, tap, at }
}

/** Pull the sheet's handle with a finger that ends `travel` px lower, and report where the sheet comes to rest. */
export function pullHandle(from: SheetDetent, travel: number): SheetDetent {
  Adw.init()
  const HEIGHT = 640
  const canvas = new Gtk.Fixed()
  const grabber = new Gtk.Box()
  canvas.put(grabber, 0, 0)
  canvas.get_height = () => HEIGHT
  // The handle sits on the sheet's upper edge and moves with it, as in the window.
  const place = (height: number) => {
    grabber.measure(Gtk.Orientation.VERTICAL, -1)
    const down = new Gsk.Transform().translate(new Graphene.Point({ x: 0, y: HEIGHT - height }))
    grabber.allocate(360, 24, -1, down)
  }
  const controller = new SheetDetentController(
    {
      sheet: { connect: () => 0, set_open() {}, set_modal() {} },
      view: { set_size_request: (_width: number, height: number) => place(height) },
      grabber,
      scroller: new Gtk.ScrolledWindow(),
      canvas,
    } as unknown as ConstructorParameters<typeof SheetDetentController>[0],
    () => {},
  )
  controller.setDetent(from)
  const controllers = grabber.observe_controllers()
  const drag = Array.from({ length: controllers.get_n_items() }, (_, i) => controllers.get_item(i)).find(
    (controller) => controller instanceof Gtk.GestureDrag,
  ) as Gtk.GestureDrag
  const onGrabber = (y: number) => canvas.compute_point(grabber, new Graphene.Point({ x: 0, y }))[1].y
  const down = grabber.compute_point(canvas, new Graphene.Point({ x: 0, y: 12 }))[1].y
  drag.emit('drag-begin', 180, 12)
  const STEPS = 30
  for (let i = 1; i <= STEPS; i++) drag.emit('drag-update', 0, onGrabber(down + (travel * i) / STEPS) - 12)
  drag.emit('drag-end', 0, onGrabber(down + travel) - 12)
  return controller.detent
}
