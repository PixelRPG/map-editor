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

/** The sheet's height in px, as GTK allocated it, before and after the window changed its height. */
export interface SheetResizeReport {
  half: number[]
  full: number[]
  /** Under a finger that has pulled the grabber up by 100 px from Half. */
  dragged: number
}

/** Window heights, in turn: opened tall, shorter, taller than at first. Broadway, the display of CI, is 768 high. */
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
  const drag = gestureOf(Gtk.GestureDrag)
  drag.emit('drag-begin', 0, 0)
  drag.emit('drag-update', 0, -100)
  pumpFor(2000, () => height() === sheetHeightAt('half', tall) + 100)
  // Time for a layout to pull it back, if one did.
  pumpFor(300, () => false)
  const report = { half, full, dragged: height() }
  window.destroy()
  return report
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
