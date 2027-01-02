/** The widget half of `keep-typing.probe.spec.ts`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { keepTypingBeside } from './keep-typing.ts'

export { hasDisplay } from '../../utils/has-display.ts'

type Place = 'field' | 'map' | 'button'

/** Right of this is nothing. */
const MAP_WIDTH = 100
const BESIDE = MAP_WIDTH + 50

export const ON_THE_MAP = MAP_WIDTH / 2
export { BESIDE }

/** Press the canvas at `from`, let go at `to`: who has the keyboard at the press and after it, and where is the cursor? */
export function pressCanvas(
  focus: Place,
  from: number,
  to = from,
): { atPress: Place | null; has: Place | null; cursor: number } {
  const window = new Gtk.Window()
  const entry = new Gtk.Entry({ text: 'Stefan' })
  const canvas = new Gtk.Button()
  const button = new Gtk.Button()
  const box = new Gtk.Box()
  for (const widget of [entry, canvas, button]) box.append(widget)
  window.set_child(box)
  const press = keepTypingBeside(canvas, (x) => x > MAP_WIDTH)
  window.present()
  ;({ field: entry, map: canvas, button })[focus].grab_focus()
  entry.set_position(3)

  const whoHasIt = (): Place | null => {
    const now = window.get_focus()
    if (now === canvas) return 'map'
    if (now === button) return 'button'
    return now?.is_ancestor(entry) ? 'field' : null
  }

  press.emit('drag-begin', from, 0)
  // As the canvas does with every press.
  canvas.grab_focus()
  const atPress = whoHasIt()
  for (let i = 0; i < 200 && GLib.MainContext.default().iteration(false); i++);
  press.emit('drag-end', to - from, 0)

  const has = whoHasIt()
  const cursor = entry.get_position()
  // It can take the keyboard again, as Tab does.
  const isReachable = canvas.canFocus
  window.destroy()
  if (!isReachable) throw new Error('the canvas no longer takes the keyboard')
  return { atPress, has, cursor }
}
