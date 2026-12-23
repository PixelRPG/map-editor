import Gtk from '@girs/gtk-4.0'

/** Who knows which fingers are on a control of the run. */
export interface ControlTouchHost {
  /** Whether one of these fingers, widget pixels, is on a control of the run. */
  ownsFingers(points: ReadonlyArray<{ x: number; y: number }>): boolean
}

/** Where every finger of `gesture` is now. */
export function fingersOf(gesture: Gtk.Gesture): { x: number; y: number }[] {
  return gesture.get_sequences().flatMap((sequence) => {
    const [known, x, y] = gesture.get_point(sequence)
    return known ? [{ x, y }] : []
  })
}

/**
 * Keep a finger on a control of the run away from the gestures around the
 * canvas: a thumb pushing the stick up would otherwise pull the phone sheet
 * open. The engine reads the finger itself, from the raw touch stream, which
 * a claim does not cut off.
 *
 * One finger is all a single-finger gesture sees; `pinch` is grouped with it
 * and claims for two.
 */
export function attachControlTouch(widget: Gtk.Widget, host: ControlTouchHost, pinch: Gtk.Gesture): void {
  const gesture = new Gtk.GestureDrag({ touchOnly: true })
  gesture.connect('drag-begin', () => {
    // Left alone otherwise: a denial would count for the grouped pinch too.
    if (host.ownsFingers(fingersOf(gesture))) gesture.set_state(Gtk.EventSequenceState.CLAIMED)
  })
  widget.add_controller(gesture)
  gesture.group(pinch)
}
