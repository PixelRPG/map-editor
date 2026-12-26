/** The widget half of `coach-marks.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { pumpUntil } from '../editor/pixel-probe.ts'
import { CoachMarks, type CoachStep } from './coach-marks.ts'

/** The height a tip asked to have free, and whether it gave the room back when it went. */
export function roomForTip(): { px: number; tall: number; givenBack: boolean } {
  Adw.init()
  const target = new Gtk.Button({ label: 'Brush' })
  const root = new Gtk.Box()
  root.append(target)
  const window = new Gtk.Window({ default_width: 360, default_height: 640, child: root })
  window.present()
  pumpUntil(() => target.get_width() > 0, 'coach mark window')
  let px = 0
  let givenBack = false
  const step: CoachStep = {
    id: 'brush',
    text: 'Pick your brush here',
    target: () => target,
    position: () => Gtk.PositionType.TOP,
    makeRoom: (bubblePx) => {
      px = bubblePx
      return () => {
        givenBack = true
      }
    },
  }
  const marks = new CoachMarks(root, [step], { isSeen: () => false, markSeen: () => {}, markUnseen: () => {} })
  marks.start()
  pumpUntil(() => px > 0, 'room for the tip')
  const bubble = [...childrenOf(target)].find((child) => child instanceof Gtk.Popover)
  pumpUntil(() => (bubble?.get_height() ?? 0) > 0, 'the bubble')
  const tall = bubble?.get_height() ?? 0
  marks.stop()
  window.destroy()
  return { px, tall, givenBack }
}

function* childrenOf(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield child
}

/** One tour of two tips, held and let go; report the tip on screen after each step. */
export function heldTour(): (string | null)[] {
  Adw.init()
  const root = new Gtk.Box()
  const target = new Gtk.Button({ label: 'Play' })
  root.append(target)
  const window = new Gtk.Window({ default_width: 360, default_height: 640 })
  window.set_child(root)
  window.present()
  pumpUntil(() => target.get_width() > 0, 'coach mark window')
  const step = (id: string): CoachStep => ({
    id,
    text: id,
    target: () => target,
    position: () => Gtk.PositionType.TOP,
  })
  const marks = new CoachMarks(root, [step('brush'), step('play')], {
    isSeen: () => false,
    markSeen: () => {},
    markUnseen: () => {},
  })
  const seen: (string | null)[] = []
  const look = () => {
    // The bubble pops up on idle; where none is up there is nothing to wait for.
    const context = GLib.MainContext.default()
    for (let turn = 0; turn < 200 && context.iteration(false); turn++);
    seen.push(marks.visibleId)
  }
  marks.start()
  look()
  marks.hold(true)
  look()
  marks.dismiss()
  look()
  marks.hold(false)
  look()
  marks.dismiss()
  look()
  marks.point(step('asked'))
  marks.hold(true)
  look()
  marks.stop()
  window.destroy()
  return seen
}

/**
 * Press the map, then Play, with the finger's way in: the gesture on the root.
 * Reports the tip on screen and what counts as seen, before a run, in it and after.
 */
export function tourAndRun(): { tip: string | null; seen: string[] }[] {
  Adw.init()
  const root = new Gtk.Box({ homogeneous: true })
  const map = new Gtk.Button({ label: 'Map' })
  const play = new Gtk.Button({ label: 'Play' })
  root.append(map)
  root.append(play)
  const window = new Gtk.Window({ default_width: 360, default_height: 200, child: root })
  window.present()
  pumpUntil(() => play.get_width() > 0, 'coach mark window')
  const step = (id: string, target: Gtk.Widget): CoachStep => ({
    id,
    text: id,
    target: () => target,
    position: () => Gtk.PositionType.TOP,
  })
  const seen = new Set<string>()
  const store = {
    isSeen: (id: string) => seen.has(id),
    markSeen: (id: string) => void seen.add(id),
    markUnseen: (id: string) => void seen.delete(id),
  }
  const marks = new CoachMarks(root, [step('paint', map), step('play', play)], store, () => play)
  const gesture = [...listOf(root.observe_controllers())].find((c) => c instanceof Gtk.GestureClick) as Gtk.GestureClick
  const press = (widget: Gtk.Widget) => {
    const [, bounds] = widget.compute_bounds(root)
    gesture.emit('pressed', 1, bounds.get_x() + bounds.get_width() / 2, bounds.get_y() + bounds.get_height() / 2)
  }
  const told: { tip: string | null; seen: string[] }[] = []
  const look = () => {
    const context = GLib.MainContext.default()
    for (let turn = 0; turn < 200 && context.iteration(false); turn++);
    told.push({ tip: marks.visibleId, seen: [...seen] })
  }
  marks.start()
  look()
  press(play)
  marks.hold(true)
  look()
  marks.hold(false)
  look()
  press(map)
  look()
  press(play)
  marks.hold(true)
  marks.hold(false)
  look()
  window.destroy()
  return told
}

function* listOf(model: { get_n_items(): number; get_item(i: number): unknown }): Generator<unknown> {
  for (let i = 0; i < model.get_n_items(); i++) yield model.get_item(i)
}
