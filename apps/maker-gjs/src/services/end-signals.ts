import GLib from '@girs/glib-2.0'

/** Asked to end: by the system monitor or `kill`, by a terminal that is closed, by Ctrl+C in it. */
const SIGHUP = 1
const SIGINT = 2
const SIGTERM = 15

/** `GLibUnix.signal_add`, the new place of the deprecated `GLib.unix_signal_add`. */
export type SignalAdd = (priority: number, signal: number, handler: () => boolean) => number

/**
 * Run `end` once when the system asks this process to end. It runs in the main
 * loop, so never in the middle of a write. GLib gives a signal back its own
 * meaning with its last handler: the second one ends the process at once.
 * Without `add`, on a system that has no such signals, nothing is listened to.
 */
export function onEndSignal(add: SignalAdd | undefined, end: () => void): void {
  if (!add) return
  let isEnding = false
  for (const signal of [SIGHUP, SIGINT, SIGTERM]) {
    add(GLib.PRIORITY_HIGH, signal, () => {
      if (!isEnding) {
        isEnding = true
        end()
      }
      return false
    })
  }
}
