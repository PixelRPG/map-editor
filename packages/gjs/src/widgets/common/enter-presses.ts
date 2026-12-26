import Adw from '@girs/adw-1'
import Gdk from '@girs/gdk-4.0'
import Gtk from '@girs/gtk-4.0'

import { discardWhenClosed, signalsOf } from '../../utils/discard.ts'
import { projectFieldAt } from './project-field.ts'

const ENTER: ReadonlySet<number> = new Set([Gdk.KEY_Return, Gdk.KEY_KP_Enter, Gdk.KEY_ISO_Enter])

/**
 * Enter presses the blue button of `dialog`, also after a click on a size, a
 * picture or a number. GTK gives the key to whatever was clicked last, which
 * takes it and does nothing one can see. What needs Enter for itself keeps it,
 * and so does a field `takes` answers true for. The dialog is one that is made anew each time.
 */
export function enterPressesBlue<T extends Adw.Dialog>(dialog: T, takes?: (focus: Gtk.Widget) => boolean): T {
  const keys = new Gtk.EventControllerKey()
  keys.set_propagation_phase(Gtk.PropagationPhase.CAPTURE)
  signalsOf(dialog).connect(keys, 'key-pressed', (_keys, key: number, _code, state: Gdk.ModifierType) => {
    if (!ENTER.has(key) || state & (Gdk.ModifierType.CONTROL_MASK | Gdk.ModifierType.ALT_MASK)) return false
    const focus = dialog.get_root()?.get_focus()
    return !!focus?.is_ancestor(dialog) && (takes?.(focus) || pressBlue(dialog, focus))
  })
  dialog.add_controller(keys)
  return discardWhenClosed(dialog)
}

/** Enter while `focus` has the keyboard. `false`: it is for `focus` itself, or nothing is blue. */
export function pressBlue(root: Gtk.Widget, focus: Gtk.Widget): boolean {
  if (needsEnter(focus)) return false
  const button = blueButton(root)
  if (!button) return false
  // Digits that were typed count.
  const number = focus.get_ancestor(Gtk.SpinButton.$gtype) as Gtk.SpinButton | null
  number?.update()
  if (button.is_sensitive()) button.emit('clicked')
  return true
}

/** Whether Enter does something here that the person wants: opens a list, takes a choice, ends a line. */
function needsEnter(focus: Gtk.Widget): boolean {
  if (focus.get_ancestor(Gtk.Popover.$gtype) || focus.get_ancestor(Gtk.SearchEntry.$gtype)) return true
  if (projectFieldAt(focus)) return true
  if (focus instanceof Gtk.ToggleButton || focus instanceof Gtk.CheckButton) return !focus.get_active()
  // The − and + of a number: Space presses them.
  if (focus instanceof Gtk.Button) return focus.get_ancestor(Gtk.SpinButton.$gtype) === null
  if (focus instanceof Adw.SwitchRow || focus instanceof Adw.SpinRow || focus instanceof Adw.EntryRow) return false
  if (focus instanceof Gtk.ListBoxRow) return !isChosen(focus)
  if (focus instanceof Gtk.Switch || focus instanceof Gtk.ScrolledWindow || isPlain(focus)) return false
  // A sheet of tiles, a text of several lines: they have keys of their own.
  return !(focus instanceof Gtk.Text)
}

/** The dialog itself, which has the focus after a click beside everything. */
function isPlain(focus: Gtk.Widget): boolean {
  return focus instanceof Adw.Dialog || focus.has_css_class('background')
}

/** A row with a round mark that is set: choosing it again changes nothing. */
function isChosen(row: Gtk.ListBoxRow): boolean {
  const mark = row instanceof Adw.ActionRow ? row.get_activatable_widget() : null
  return mark instanceof Gtk.CheckButton && mark.get_active()
}

/** The blue button on screen; a dialog of several pages has one on each. */
function blueButton(root: Gtk.Widget): Gtk.Button | null {
  if (!root.get_mapped()) return null
  if (root instanceof Gtk.Button && root.has_css_class('suggested-action')) return root
  for (let child = root.get_first_child(); child; child = child.get_next_sibling()) {
    const found = blueButton(child)
    if (found) return found
  }
  return null
}
