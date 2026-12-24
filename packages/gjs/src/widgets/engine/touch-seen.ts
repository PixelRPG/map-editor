import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/** Whether the display `widget` is on has a touchscreen; `false` where nobody can say. */
export function hasTouchscreen(widget: Gtk.Widget): boolean {
  const seat = widget.get_display()?.get_default_seat()
  return !!seat && (seat.get_capabilities() & Gdk.SeatCapabilities.TOUCH) !== 0
}

/** Called the first time a finger touches the widget. */
export type TouchSeenHandler = () => void

/**
 * Report the first touch `widget` or anything in it ever receives: from then
 * on a run shows its on-screen controls. The engine keeps the answer, so a
 * player who goes back to the trackpad keeps them; controls that vanish in a
 * run are worse than ones somebody does not need.
 *
 * `Gdk.EventType.TOUCH_BEGIN` rather than a device-source check on a
 * `Gtk.Gesture`: the event type is the device's own answer, and it arrives
 * for the very first contact, before any gesture has recognised something.
 *
 * CAPTURE phase and always `EVENT_PROPAGATE`: an observer must never change
 * what the gestures behind it see.
 */
export function watchTouchSeen(widget: Gtk.Widget, onSeen: TouchSeenHandler): Gtk.EventControllerLegacy {
  const controller = new Gtk.EventControllerLegacy()
  controller.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)

  let seen = false
  controller.connect('event', (_controller, event: Gdk.Event) => {
    if (!seen && event.get_event_type() === Gdk.EventType.TOUCH_BEGIN) {
      seen = true
      onSeen()
    }
    return Gdk.EVENT_PROPAGATE
  })

  widget.add_controller(controller)
  return controller
}
