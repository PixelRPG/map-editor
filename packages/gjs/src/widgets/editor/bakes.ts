import GLib from '@girs/glib-2.0'

import { BakeQueue } from './bake-queue.ts'

/** How long one turn may take, in µs. A frame has 16,700, and it has other things to do. */
const TURN = 5000

/** All pictures of maps are made here, a few milliseconds at a time and only while nothing else waits. */
export const bakes = new BakeQueue(() => {
  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    const end = GLib.get_monotonic_time() + TURN
    return bakes.run(() => GLib.get_monotonic_time() >= end)
  })
})
