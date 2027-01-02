import Gdk from '@girs/gdk-4.0'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

/**
 * Whoever types in a field and clicks beside the map by mistake goes on typing.
 *
 * The canvas takes the keyboard with every press, and from then on a letter is
 * a tool and Space uses it. Beside the map a press does nothing, so there the
 * field keeps the keyboard. A press that is drawn onto the map is work on the
 * map and takes it after all.
 *
 * A finger is left alone: a tap beside a field is how the keyboard of a phone
 * is put away.
 */
export function keepTypingBeside(canvas: Gtk.Widget, isNothing: (x: number, y: number) => boolean): Gtk.GestureDrag {
  // Before the canvas hears of the press.
  const press = new Gtk.GestureDrag({ button: 0, propagationPhase: Gtk.PropagationPhase.CAPTURE })
  let from: { x: number; y: number } | null = null
  press.connect('drag-begin', (_press, x: number, y: number) => {
    from = null
    if (isFinger(press) || !isTyping(canvas) || !isNothing(x, y)) return
    from = { x, y }
    canvas.canFocus = false
    GLib.idle_add(GLib.PRIORITY_HIGH, () => {
      canvas.canFocus = true
      return GLib.SOURCE_REMOVE
    })
  })
  press.connect('drag-end', (_press, dx: number, dy: number) => {
    if (from && !isNothing(from.x + dx, from.y + dy)) canvas.grab_focus()
    from = null
  })
  canvas.add_controller(press)
  return press
}

function isFinger(gesture: Gtk.Gesture): boolean {
  return gesture.get_current_event()?.get_event_type() === Gdk.EventType.TOUCH_BEGIN
}

function isTyping(beside: Gtk.Widget): boolean {
  const focus = beside.get_root()?.get_focus()
  return (focus instanceof Gtk.Text || focus instanceof Gtk.TextView) && focus.editable
}
