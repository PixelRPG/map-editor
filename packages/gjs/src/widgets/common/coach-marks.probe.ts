/** The widget half of `coach-marks.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { pumpUntil } from '../editor/pixel-probe.ts'
import { CoachMarks, type CoachStep } from './coach-marks.ts'

/** The height a tip asked to have free, and whether it gave the room back when it went. */
export function roomForTip(): { px: number; givenBack: boolean } {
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
  const marks = new CoachMarks(root, [step], { isSeen: () => false, markSeen: () => {} })
  marks.start()
  pumpUntil(() => px > 0, 'room for the tip')
  marks.stop()
  window.destroy()
  return { px, givenBack }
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
  const marks = new CoachMarks(root, [step('brush'), step('play')], { isSeen: () => false, markSeen: () => {} })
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
