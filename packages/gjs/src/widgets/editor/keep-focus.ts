import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { projectFieldAt, takeTyping } from '../common/project-field.ts'

/**
 * Where the focus is inside `host`'s rows, as a call that puts it back after a
 * redraw: the row with the same key (or at the same place), the same widget in
 * it, the same cursor and the words being typed. An edit by a peer, or a name
 * changed elsewhere, must not take the focus or a letter from the person typing.
 * `focus` is another widget where the focus is about to leave the rows.
 */
export function rememberFocus(
  host: Gtk.Widget,
  rows: () => readonly Gtk.Widget[],
  keyOf: (row: Gtk.Widget) => string | undefined = () => undefined,
  focus: Gtk.Widget | null = host.get_root()?.get_focus() ?? null,
): () => void {
  const held = rows()
  const index = focus ? held.findIndex((row) => focus === row || focus.is_ancestor(row)) : -1
  if (!focus || index < 0) return () => {}
  const key = keyOf(held[index])
  // The child positions leading from the row down to the focused widget.
  const steps: number[] = []
  for (let widget: Gtk.Widget = focus; widget !== held[index]; ) {
    const parent = widget.get_parent()
    if (!parent) return () => {}
    let at = 0
    for (let s = widget.get_prev_sibling(); s; s = s.get_prev_sibling()) at++
    steps.unshift(at)
    widget = parent
  }
  const cursor = focus instanceof Gtk.Text ? focus.get_position() : null
  const state = projectFieldAt(focus)?.release() ?? null
  const words = state?.isTyped ? state.words : ''
  const digits = typedDigits(focus)

  return () => {
    const now = rows()
    const same = key ? now.find((row) => keyOf(row) === key) : undefined
    // Words typed for a row that is gone do not belong to the one in its place.
    const row = same ?? (key && words ? null : now[index]) ?? null
    let widget: Gtk.Widget | null = row
    for (const at of steps) {
      let child: Gtk.Widget | null = widget?.get_first_child() ?? null
      for (let i = 0; i < at && child; i++) child = child.get_next_sibling()
      widget = child
    }
    const field = projectFieldAt(widget)
    if (words && !field) sayGone(host, '', words, false)
    if (!widget) return
    widget.grab_focus()
    if (state && field) field.resume(state)
    else if (widget instanceof Gtk.Text) {
      if (digits !== null) widget.set_text(digits)
      if (cursor !== null) widget.set_position(cursor)
    }
  }
}

/** A widget that draws its rows anew, and finds the one again that took another's place. */
export interface PlaceKeeper {
  /** Where `widget` is in the rows now, as a call that puts the focus there. */
  holdPlace(widget: Gtk.Widget): () => void
}

function isPlaceKeeper(widget: Gtk.Widget): widget is Gtk.Widget & PlaceKeeper {
  return typeof (widget as Partial<PlaceKeeper>).holdPlace === 'function'
}

/**
 * For a row that opens a dialog whose answer draws the row anew: call it before
 * the dialog, and what it returns after the answer. GTK gives the focus back to
 * the old row, which is gone, and it would end up in the header.
 */
export function returnTo(row: Gtk.Widget): () => void {
  let keeper = row.get_parent()
  while (keeper && !isPlaceKeeper(keeper)) keeper = keeper.get_parent()
  const back = keeper && isPlaceKeeper(keeper) ? keeper.holdPlace(row) : () => {}
  return () => {
    // After the dialog closed and gave the focus back.
    GLib.idle_add(GLib.PRIORITY_LOW, () => {
      if (keeper && !isInClosedDialog(keeper)) back()
      return GLib.SOURCE_REMOVE
    })
  }
}

/** Whether the dialog around `widget` was closed meanwhile: the focus is where it belongs by now. */
function isInClosedDialog(widget: Gtk.Widget): boolean {
  const dialog = widget.get_ancestor(Adw.Dialog.$gtype)
  const window = widget.get_root() as (Gtk.Root & Partial<Pick<Adw.Window, 'get_visible_dialog'>>) | null
  return dialog !== null && window?.get_visible_dialog?.() !== dialog
}

/** The digits in a number field that it has not taken yet. */
function typedDigits(focus: Gtk.Widget): string | null {
  const spin = focus.get_ancestor(Gtk.SpinButton.$gtype) as Gtk.SpinButton | null
  if (!spin || !(focus instanceof Gtk.Text)) return null
  const text = focus.get_text()
  return Number(text) === Number(spin.get_value().toFixed(spin.get_digits())) ? null : text
}

/**
 * Whoever types on after what they typed in went away must not reach anything:
 * GTK gives the keyboard to the next button or field, and a space would press it.
 * A dialog that closes gives it to the widget it was opened from, so twice.
 */
export function restKeyboard(widget: Gtk.Widget): void {
  const window = widget.get_root()
  if (!(window instanceof Gtk.Window)) return
  window.set_focus(null)
  GLib.idle_add(GLib.PRIORITY_LOW, () => {
    window.set_focus(null)
    return GLib.SOURCE_REMOVE
  })
}

/**
 * Rows of `host` were drawn anew by a choice in the menu of one: the keyboard
 * goes to `target`. GTK gives it to the next field when the menu closes, marks
 * all the words there, and the next letter would write over them. So twice, and
 * the second time only where it is in a field of `host` or nowhere.
 */
export function putKeyboard(host: Gtk.Widget, target: () => Gtk.Widget): void {
  target().grab_focus()
  GLib.idle_add(GLib.PRIORITY_LOW, () => {
    const focus = host.get_root()?.get_focus() ?? null
    if (host.get_mapped() && (!focus || (focus instanceof Gtk.Text && focus.is_ancestor(host)))) target().grab_focus()
    return GLib.SOURCE_REMOVE
  })
}

/**
 * What `host` shows is gone. The window says so, by its `name` where it has
 * one, and hands out the words that were not stored yet: by default those being
 * typed in `host`. `byPeer`: a friend removed it, and is named. Call it while
 * `host` is still on screen.
 */
export function sayGone(host: Gtk.Widget, name: string, words = takeTyping(host), byPeer = true): void {
  const focus = host.get_root()?.get_focus()
  if (focus && (focus === host || focus.is_ancestor(host))) restKeyboard(host)
  // The widget's own method: on a window GJS would take the one of the action group, which knows no `win.`.
  Gtk.Widget.prototype.activate_action.call(host, 'win.say-gone', new GLib.Variant('(ssb)', [name, words, byPeer]))
}

/**
 * The same where it may have gone by our own hand: that needs no word, unless
 * words would be lost with it. Answers whether it was taken from somebody, who
 * must not find another thing in its place then.
 */
export function sayIfGone(host: Gtk.Widget, name: string, byPeer: boolean): boolean {
  const words = takeTyping(host)
  if (!byPeer && !words) return false
  sayGone(host, name, words, byPeer)
  return true
}
