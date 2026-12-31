import Adw from '@girs/adw-1'
import GObject from '@girs/gobject-2.0'

/** A phone with letters of the usual size is 360 wide, and 288 with GNOME's large ones. */
const NARROW = 'max-width: 320sp'

/**
 * Lets the title of `header` go where the letters are so large that it would push the button at the end
 * over the edge of a phone. For a dialog with a button on both sides.
 */
export function titleGivesWay(dialog: Adw.Dialog, header: Adw.HeaderBar): void {
  // A dialog with a breakpoint has to say how small it gets. The keyboard of a phone on its side leaves this much.
  dialog.set_size_request(300, 150)
  const narrow = new Adw.Breakpoint({ condition: Adw.BreakpointCondition.parse(NARROW) })
  const hidden = new GObject.Value()
  hidden.init(GObject.TYPE_BOOLEAN)
  hidden.set_boolean(false)
  narrow.add_setter(header, 'show-title', hidden)
  dialog.add_breakpoint(narrow)
}
