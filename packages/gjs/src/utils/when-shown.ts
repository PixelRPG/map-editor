import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'

import { signalsOf } from './discard.ts'

/**
 * Run `then` once `widget` and what is in it are on screen: a parent is mapped before its children.
 * With `GLib.PRIORITY_HIGH_IDLE` before the next frame, for what cannot wait: a slow computer
 * draws one frame after the other, and the default waits until it rests.
 */
export function whenShown(widget: Gtk.Widget, then: () => void, priority: number = GLib.PRIORITY_DEFAULT_IDLE): void {
  const later = () =>
    GLib.idle_add(priority, () => {
      then()
      return GLib.SOURCE_REMOVE
    })
  if (widget.get_mapped()) {
    later()
    return
  }
  // Ends with the widget: one that never comes on screen would hold on to what `then` reaches.
  signalsOf(widget).connectUntil(widget, 'map', () => {
    later()
    return true
  })
}
