/** For probes: waits until GTK has nothing left to do, beside `until` of `@pixelrpg/engine/until`, which waits for one thing. */

import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

/** Behind everything the app puts off itself, down to `PRIORITY_LOW`: it has its turn only when nothing else waits. */
const LAST = GLib.PRIORITY_LOW + 100

/** In milliseconds: many times what a probe puts off at once. */
const QUIET_LIMIT = 2000

/**
 * Until everything is done that the app put off to a quiet moment, and every promise that is answered was heard.
 *
 * It ends after {@link QUIET_LIMIT} all the same and says so: a window that asks for the next picture all the time,
 * is slow to draw it and shows nothing new in it has no quiet moment. Where the pictures change, as in a world that
 * plays, GTK waits for the screen after each of them, and what was put off has its turn there, also where drawing is
 * slow. After the limit it may not be done: who needs it then waits for it with `until`.
 */
export function quiet(): Promise<void> {
  return new Promise((resolve) => {
    const end = GLib.timeout_add(GLib.PRIORITY_DEFAULT, QUIET_LIMIT, () => {
      console.warn(`[quiet] no quiet moment within ${QUIET_LIMIT} ms: something draws or works without a pause`)
      GLib.source_remove(last)
      resolve()
      return GLib.SOURCE_REMOVE
    })
    const last = GLib.idle_add(LAST, () => {
      GLib.source_remove(end)
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

/**
 * Until what somebody did in the window of `widget` is all there: done in the next quiet moment,
 * laid out and drawn, and what the layout put off is done as well. What is still read from
 * somewhere, slides or has a timer is not waited for: that needs `until`. For a window that never rests
 * see {@link quiet}.
 */
export async function atRest(widget: Gtk.Widget): Promise<void> {
  await quiet()
  // The first frame lays out what is new, the second what its sizes led to.
  for (let i = 0; i < 2; i++) await drawn(widget)
  await quiet()
}

async function drawn(widget: Gtk.Widget): Promise<void> {
  let isDrawn = false
  widget.add_tick_callback(() => {
    isDrawn = true
    return GLib.SOURCE_REMOVE
  })
  await until(() => isDrawn)
}
