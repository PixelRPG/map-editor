import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

/** What a wheel moves with one notch: about a chip. */
const NOTCH_PX = 80

/**
 * Let the wheel of a mouse move a `row` that goes sideways and shows no bar: with neither, whoever has no finger
 * would not get to its end. At either end the page moves, as it does everywhere else.
 */
export function letWheelMoveRow(row: Gtk.ScrolledWindow): void {
  const wheel = Gtk.EventControllerScroll.new(Gtk.EventControllerScrollFlags.VERTICAL)
  // Before the page around it, which would take every notch.
  wheel.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  wheel.connect('scroll', (_wheel: Gtk.EventControllerScroll, _dx: number, dy: number) => {
    // Two fingers on a touchpad go sideways by themselves. Ctrl and the wheel are near and far.
    if (row.hscrollbarPolicy !== Gtk.PolicyType.EXTERNAL || wheel.get_unit() !== Gdk.ScrollUnit.WHEEL) return false
    if (wheel.get_current_event_state() & Gdk.ModifierType.CONTROL_MASK) return false
    const along = row.get_hadjustment()
    const before = along.get_value()
    along.set_value(before + dy * NOTCH_PX)
    return along.get_value() !== before
  })
  row.add_controller(wheel)
}
