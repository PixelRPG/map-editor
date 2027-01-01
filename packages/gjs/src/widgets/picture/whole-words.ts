import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { signalsOf } from '../../utils/discard.ts'

/**
 * The words of `group` are never cut off: in large letters they stand below each other when `room` is too narrow for
 * them, also when somebody makes the letters larger while they look at it.
 */
export function keepWords(group: Adw.ToggleGroup, room: number): void {
  group.set_can_shrink(false)
  const stand = () => {
    group.set_orientation(Gtk.Orientation.HORIZONTAL)
    const [, width] = group.measure(Gtk.Orientation.HORIZONTAL, -1)
    if (width > room) group.set_orientation(Gtk.Orientation.VERTICAL)
  }
  const signals = signalsOf(group)
  signals.connect(group, 'realize', stand)
  signals.connect(group.get_settings(), 'notify::gtk-xft-dpi', () => {
    // The words have their new size only on the next frame.
    group.add_tick_callback(() => {
      stand()
      return GLib.SOURCE_REMOVE
    })
  })
}
