/** For probes: waits until GTK has nothing left to do, beside `until` of `@pixelrpg/engine/until`, which waits for one thing. */

import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { until } from '@pixelrpg/engine/until'

/** Behind everything the app puts off itself, down to `PRIORITY_LOW`: it has its turn only when nothing else waits. */
const LAST = GLib.PRIORITY_LOW + 100

/** Until everything is done that the app put off to a quiet moment, and every promise that is answered was heard. */
export function quiet(): Promise<void> {
  return new Promise((resolve) => {
    GLib.idle_add(LAST, () => {
      resolve()
      return GLib.SOURCE_REMOVE
    })
  })
}

/**
 * Until what somebody did in the window of `widget` is all there: done in the next quiet moment,
 * laid out and drawn, and what the layout put off is done as well. What is still read from
 * somewhere, slides or has a timer is not waited for: that needs `until`.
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
