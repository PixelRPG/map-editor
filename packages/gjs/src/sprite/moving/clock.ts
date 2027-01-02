import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { StepsClock } from './steps-clock.ts'

/** The time of the clock, for what begins at a moment of its own. */
export const clockNow = (): number => GLib.get_monotonic_time() / 1000

const isStill = () => Gtk.Settings.get_default()?.gtk_enable_animations === false

/** The one clock of all pictures that move in lists, palettes and previews, see {@link StepsClock}. */
export const stepsClock = new StepsClock({
  now: clockNow,
  later(ms, then) {
    const timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, Math.ceil(ms), () => {
      then()
      return GLib.SOURCE_REMOVE
    })
    return () => void GLib.source_remove(timer)
  },
  isStill,
})
