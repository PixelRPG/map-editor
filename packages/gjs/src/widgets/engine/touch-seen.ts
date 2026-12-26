import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/** Whether the display `widget` is on has a touchscreen; `false` where nobody can say. */
export function hasTouchscreen(widget: Gtk.Widget): boolean {
  const seat = widget.get_display()?.get_default_seat()
  return !!seat && (seat.get_capabilities() & Gdk.SeatCapabilities.TOUCH) !== 0
}

/** Told of every press on the widget: with a finger, or with something that has a pointer. */
export type HandHandler = (finger: boolean) => void

/**
 * Report what `widget`, or anything in it, is pressed with, so that a run has its
 * on-screen controls from the first frame after a finger on Play, and none after a click.
 *
 * `Gdk.EventType.TOUCH_BEGIN` rather than a `Gtk.Gesture`: it arrives for the very
 * first contact, before any gesture has recognised something. A click made of a touch
 * has the touchscreen for its device.
 *
 * CAPTURE phase and always `EVENT_PROPAGATE`: an observer must never change
 * what the gestures behind it see.
 */
export function watchHand(widget: Gtk.Widget, onPress: HandHandler): Gtk.EventControllerLegacy {
  const controller = new Gtk.EventControllerLegacy()
  controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  controller.connect('event', (_controller, event: Gdk.Event) => {
    const finger = pressedBy(event)
    if (finger !== null) onPress(finger)
    return Gdk.EVENT_PROPAGATE
  })
  widget.add_controller(controller)
  return controller
}

/** Whether `event` is a finger that comes down (`true`) or a button of a mouse (`false`); `null` for all else. */
export function pressedBy(event: Pick<Gdk.Event, 'get_event_type' | 'get_device'>): boolean | null {
  const type = event.get_event_type()
  if (type === Gdk.EventType.TOUCH_BEGIN) return true
  if (type !== Gdk.EventType.BUTTON_PRESS) return null
  return event.get_device()?.get_source() === Gdk.InputSource.TOUCHSCREEN
}
