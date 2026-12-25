import type Adw from '@girs/adw-1'
import type Gtk from '@girs/gtk-4.0'

/**
 * Open a dialog that asks for some words: `field` has the keyboard from the
 * start and its text is marked, so whatever is typed is the answer. A dialog
 * gives the keyboard to its blue button else, where the typing goes nowhere
 * and a space presses it. Grabbing the focus after `present` is too early: the
 * field is not on screen yet and loses it again.
 */
export function presentWithField(dialog: Adw.Dialog, field: Gtk.Entry | Adw.EntryRow, parent: Gtk.Widget): void {
  dialog.set_focus(field.get_delegate() as unknown as Gtk.Widget)
  dialog.present(parent)
  field.select_region(0, -1)
}
