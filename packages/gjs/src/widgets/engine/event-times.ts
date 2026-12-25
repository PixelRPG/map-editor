import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

/** An event is not older than this; a bigger age means a clock we cannot read. */
const OLDEST_MS = 2000
/** GTK hands an event on at once; what comes later was not made from it. */
const SAME_EVENT_MS = 20
/** `Gdk.Event.get_time()` counts milliseconds in 32 bits. */
const TIME_RANGE = 2 ** 32

const STAMPED = ['keydown', 'keyup', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel'] as const

/** How long ago an event with the time `eventMs` happened; 0 where its clock is not the system's. */
export function eventAge(eventMs: number, monotonicMs: number): number {
  if (eventMs === 0) return 0
  const age = (((monotonicMs - eventMs) % TIME_RANGE) + TIME_RANGE) % TIME_RANGE
  return age <= OLDEST_MS ? age : 0
}

/**
 * Give the DOM events of `targets` the time at which the key or finger moved.
 * They carry the time at which GTK handed them on, and on a slow device that is
 * a whole frame later: a short tap came up only after the frame and walked for
 * all of it. A browser stamps them right.
 *
 * Call it before the engine starts, whose listeners read the time, and close
 * what it returns with the engine: `window` stays when an editor goes.
 */
export function stampEventTimes(widget: Gtk.Widget, targets: readonly EventTarget[]): { close(): void } {
  const controller = new Gtk.EventControllerLegacy()
  controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  let handedOnAt = 0
  let age = 0
  controller.connect('event', (_controller, event: Gdk.Event) => {
    handedOnAt = Date.now()
    age = eventAge(event.get_time(), GLib.get_monotonic_time() / 1000)
    return Gdk.EVENT_PROPAGATE
  })
  widget.add_controller(controller)

  const listening = stampEvents(targets, () => ({ handedOnAt, age }))
  return {
    close: () => {
      listening.close()
      widget.remove_controller(controller)
    },
  }
}

/** The DOM half of {@link stampEventTimes}: `latest` tells about the last event GTK handed on. */
export function stampEvents(
  targets: readonly EventTarget[],
  latest: () => { readonly handedOnAt: number; readonly age: number },
): { close(): void } {
  const stamp = (event: Event): void => {
    const { handedOnAt, age } = latest()
    if (event.timeStamp - handedOnAt > SAME_EVENT_MS) return
    Object.defineProperty(event, 'timeStamp', { value: handedOnAt - age })
  }
  for (const target of targets) {
    for (const type of STAMPED) target.addEventListener(type, stamp, { capture: true })
  }
  return {
    close: () => {
      for (const target of targets) {
        for (const type of STAMPED) target.removeEventListener(type, stamp, { capture: true })
      }
    },
  }
}
