import Gtk from '@girs/gtk-4.0'

/**
 * Tell a screen reader whether this one of several is the chosen one.
 * GTK reads this state as a number and drops a boolean with a warning.
 */
export function sayChosen(widget: Gtk.Widget, chosen: boolean): void {
  widget.update_state([Gtk.AccessibleState.SELECTED], [chosen ? 1 : 0])
}
