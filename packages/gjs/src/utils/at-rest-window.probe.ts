/** The widget half of `at-rest.probe.spec.ts`, loaded lazily so no other bundle sees `gi://`. */

import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

import { atRest, quiet } from './at-rest.probe.ts'

export { hasDisplay } from './has-display.ts'

/** What was done of several things that are put off and take `ms` each: at once, and at rest. */
export async function putOff(ms: number) {
  const window = new Gtk.Window()
  window.present()
  const done: string[] = []
  const later = (what: string, next = () => {}) =>
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      const end = Date.now() + ms
      while (Date.now() < end);
      done.push(what)
      next()
      return GLib.SOURCE_REMOVE
    })
  later('a quiet moment', () => later('after that one'))
  void Promise.resolve().then(() => done.push('a promise'))
  const before = [...done]
  await atRest(window)
  window.destroy()
  return { before, after: done }
}

/** How wide something is that was told to be `width` px. */
export async function widthAfter(width: number): Promise<number> {
  const inner = new Gtk.Box({ halign: Gtk.Align.START })
  const window = new Gtk.Window({ child: inner })
  window.present()
  await atRest(window)
  inner.set_size_request(width, 10)
  await atRest(window)
  const found = inner.get_width()
  window.destroy()
  return found
}

/** Whether {@link quiet} comes back within `limitMs` in a window that asks for picture after picture, takes `ms` for each and changes nothing in it. */
export async function comesBackWhileDrawing(ms: number, limitMs: number): Promise<boolean> {
  const window = new Gtk.Window()
  window.present()
  await atRest(window)
  let pictures = 0
  const ticks = window.add_tick_callback(() => {
    const end = Date.now() + ms
    while (Date.now() < end);
    pictures++
    window.queue_draw()
    return GLib.SOURCE_CONTINUE
  })
  // Before that there still is a quiet moment.
  await until(() => pictures > 5)
  let isBack = false
  const resting = quiet().then(() => {
    isBack = true
  })
  await Promise.race([resting, new Promise<void>((done) => setTimeout(done, limitMs))])
  const found = isBack
  window.remove_tick_callback(ticks)
  await resting
  window.destroy()
  return found
}
