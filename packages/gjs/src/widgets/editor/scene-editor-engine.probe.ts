import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import type { UiRect } from '@pixelrpg/engine'

import { pumpUntil } from './pixel-probe.ts'
import { SceneEditor } from './scene-editor.ts'
import { detentHeight, type SheetDetent } from './sheet-detents.ts'

/** How often the slotted widget was unrealized by each step. GTK-only; the spec loads this lazily. */
export interface EngineSlotReport {
  afterSameWidget: number
  afterClear: number
  cleared: boolean
}

/** What the editor says it covers, in turn: editing, a run on wide, a run on phone, a narrower window, unmapped. */
export type CoveredAreasReport = Record<'editing' | 'wide' | 'phone' | 'resized' | 'hidden', readonly UiRect[]>

export function probeCoveredAreas(): CoveredAreasReport {
  Adw.init()
  const editor = new SceneEditor()
  const holder = new Gtk.Stack({ hhomogeneous: false, vhomogeneous: false })
  holder.add_named(editor, 'editor')
  holder.add_named(new Gtk.Box(), 'other')
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, decorated: false, child: holder })
  let pushed: readonly UiRect[] = []
  editor.connect('covered-areas-changed', () => {
    pushed = editor.coveredAreas
  })
  /** The list as the host hears it, once a step has changed it. */
  const after = (what: string, step: () => void): readonly UiRect[] => {
    const before = pushed
    step()
    pumpUntil(() => pushed !== before, what)
    return pushed
  }
  const report = {
    editing: after('the first layout', () => window.present()),
    wide: after('the run', () => editor.setPlaying(true)),
    phone: after('the phone layout', () => editor.setLayout('phone')),
    resized: after('the resize', () => window.set_default_size(700, 700)),
    hidden: after('the other page', () => holder.set_visible_child_name('other')),
  }
  window.destroy()
  return report
}

/** Whether the zoom readout is up: after a zoom in the editor, as a run begins, and after a step in it. */
export function probeZoomReadout(): boolean[] {
  Adw.init()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, child: editor })
  window.present()
  const up = () => editor._zoom_osd.get_reveal_child()
  const shown: boolean[] = []
  for (const step of [() => editor.setZoom(1.5), () => editor.setPlaying(true), () => editor.setZoom(4)]) {
    step()
    shown.push(up())
  }
  window.destroy()
  return shown
}

/** The sheet's height in px, as GTK allocated it, before and after the window changed its height. */
export interface SheetResizeReport {
  half: number[]
  full: number[]
  /** Under a finger that has pulled the grabber up by 100 px from Half. */
  dragged: number
}

/** Window heights, in turn: opened tall, shorter, taller than at first. */
export const SHEET_WINDOW_HEIGHTS = [700, 500, 760] as const

export function probeSheetResize(): SheetResizeReport {
  Adw.init()
  const [tall] = SHEET_WINDOW_HEIGHTS
  const editor = new SceneEditor()
  editor.setLayout('phone')
  const window = new Gtk.Window({ default_width: 400, default_height: tall, decorated: false, child: editor })
  window.present()
  const height = () => editor._sheet_view.get_height()
  const gestureOf = <T extends Gtk.Gesture>(type: new () => T): T => {
    const controllers = editor._sheet_grabber.observe_controllers()
    for (let i = 0; i < controllers.get_n_items(); i++) {
      const controller = controllers.get_item(i)
      if (controller instanceof type) return controller
    }
    throw new Error('the grabber has no such gesture')
  }
  const resize = (windowHeight: number) => {
    window.set_default_size(400, windowHeight)
    pumpUntil(() => editor.get_height() === windowHeight, `the window at ${windowHeight}`)
  }
  /** Tap the grabber, which takes the sheet one detent on. */
  const next = (detent: SheetDetent) => {
    gestureOf(Gtk.GestureClick).emit('released', 1, 0, 0)
    if (editor.detent !== detent) throw new Error(`expected ${detent}, got ${editor.detent}`)
    if (detent !== 'peek') pumpFor(2000, () => height() === sheetHeightAt(detent, tall))
  }
  const heights = (detent: SheetDetent) =>
    SHEET_WINDOW_HEIGHTS.map((windowHeight) => {
      resize(windowHeight)
      pumpFor(2000, () => height() === sheetHeightAt(detent, windowHeight))
      return height()
    })

  resize(tall)
  next('half')
  const half = heights('half')
  resize(tall)
  next('full')
  const full = heights('full')
  next('peek')
  resize(tall)
  next('half')
  // libadwaita opens the sheet with a spring, which makes it some pixels higher for a moment.
  pumpFrames(editor, SLIDE_US)
  const drag = gestureOf(Gtk.GestureDrag)
  drag.emit('drag-begin', 0, 0)
  drag.emit('drag-update', 0, -100)
  pumpFor(2000, () => height() === sheetHeightAt('half', tall) + 100)
  // Frames for a layout to pull it back, if one did.
  pumpFrames(editor, 300_000)
  const report = { half, full, dragged: height() }
  window.destroy()
  return report
}

/** The canvas and the docked bar on phone while a run starts and ends, in px. */
export interface RunCanvasReport {
  /** What the docked bar takes from the canvas while editing. */
  bar: number
  editing: number
  /** Right after Play, laid out before the clock moves: a bar that slides has not begun to give way. */
  atOnce: number
  /** Every height a frame showed from Play on, repeats left out; the first is the one while editing. */
  starting: number[]
  /** After Stop, once the bar has come up again. */
  stopped: number
  stoppedBar: number
}

/** The 360×640 phone, the smallest the chrome is made for. */
export const RUN_WINDOW = { width: 360, height: 640 } as const

/** Far more than a slow display needs: only a fault waits this long. */
const FRAMES_LIMIT_MS = 20_000
/** How far the frame clock has to go for the bar to have slid away, or the sheet to have come up, with room to spare. */
const SLIDE_US = 1_000_000

export function probeRunCanvas(): RunCanvasReport {
  Adw.init()
  const editor = new SceneEditor()
  editor.setLayout('phone')
  const canvas = new Gtk.Box({ hexpand: true, vexpand: true })
  editor.setEngine(canvas)
  const { width, height } = RUN_WINDOW
  const window = new Gtk.Window({ default_width: width, default_height: height, decorated: false, child: editor })
  window.present()
  const barHeight = () => editor._bottom_sheet.get_bottom_bar_height()
  const barIsUp = () => barHeight() > 0 && barHeight() === editor._phone_bar.get_parent()?.get_height()
  const settle = () => {
    pumpFor(FRAMES_LIMIT_MS, () => barIsUp() && canvas.get_height() === height - barHeight())
    return { canvas: canvas.get_height(), bar: barHeight() }
  }

  const editing = settle()
  const starting = [editing.canvas]
  const clock = canvas.get_frame_clock()
  if (!clock) throw new Error('the canvas has no frame clock')
  const watch = clock.connect('after-paint', () => {
    if (canvas.get_height() !== starting.at(-1)) starting.push(canvas.get_height())
  })
  editor.setPlaying(true)
  // On a slow display the whole slide fits between two frames, and frames alone
  // would not show it. So lay out by hand first: once for the bar, once for
  // the margin that follows it.
  for (let pass = 0; pass < 2; pass++) {
    editor.measure(Gtk.Orientation.VERTICAL, width)
    editor.allocate(width, height, -1, null)
  }
  const atOnce = canvas.get_height()
  // The clock only goes on while somebody asks for frames.
  const frames = canvas.add_tick_callback(() => GLib.SOURCE_CONTINUE)
  let first = 0
  pumpFor(FRAMES_LIMIT_MS, () => {
    if (starting.at(-1) !== height) return false
    first ||= clock.get_frame_time()
    return clock.get_frame_time() - first > SLIDE_US
  })
  canvas.remove_tick_callback(frames)
  clock.disconnect(watch)
  editor.setPlaying(false)
  const stopped = settle()
  window.destroy()
  return {
    bar: editing.bar,
    editing: editing.canvas,
    atOnce,
    starting,
    stopped: stopped.canvas,
    stoppedBar: stopped.bar,
  }
}

/** How high the sheet should rest in a window of `windowHeight`. */
export function sheetHeightAt(detent: SheetDetent, windowHeight: number): number {
  return Math.round(detentHeight(detent, { windowHeight, barHeight: 0 }))
}

/** Run the main loop until `done`, `ms` at most: what the sheet does instead is for the spec to say. */
function pumpFor(ms: number, done: () => boolean): void {
  const end = GLib.get_monotonic_time() + ms * 1000
  const wake = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 20, () => GLib.SOURCE_CONTINUE)
  while (!done() && GLib.get_monotonic_time() < end) GLib.MainContext.default().iteration(true)
  GLib.source_remove(wake)
}

/** Run the main loop until the frames of `widget` are `us` further on: on a slow display that takes longer than by the clock on the wall. */
function pumpFrames(widget: Gtk.Widget, us: number): void {
  const clock = widget.get_frame_clock()
  if (!clock) throw new Error('the widget has no frame clock')
  const from = clock.get_frame_time()
  // Asks for frames: one that is at rest draws none.
  const frames = widget.add_tick_callback(() => GLib.SOURCE_CONTINUE)
  pumpFor(FRAMES_LIMIT_MS, () => clock.get_frame_time() - from > us)
  widget.remove_tick_callback(frames)
}

export function probeEngineSlot(): EngineSlotReport {
  Adw.init()
  const editor = new SceneEditor()
  const window = new Gtk.Window({ default_width: 1000, default_height: 700, child: editor })
  // Any widget will do: unrealize is what costs a real canvas its GL context.
  const canvas = new Gtk.Box()
  let unrealized = 0
  canvas.connect('unrealize', () => {
    unrealized += 1
  })
  editor.setEngine(canvas)
  window.present()
  pumpUntil(() => canvas.get_realized(), 'the slotted widget to realize')

  editor.setEngine(canvas)
  const afterSameWidget = unrealized
  editor.setEngine(null)
  const report = { afterSameWidget, afterClear: unrealized, cleared: canvas.get_parent() === null }
  window.destroy()
  return report
}
