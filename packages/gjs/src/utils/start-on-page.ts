import Gtk from '@girs/gtk-4.0'

/**
 * Let a dialog begin on its page instead of in its first field, which would raise a
 * phone's keyboard. `name` is what a screen reader then says first.
 */
export function canStartOn(page: Gtk.Widget, name: string): void {
  page.set_focusable(true)
  page.update_property([Gtk.AccessibleProperty.LABEL], [name])
}
