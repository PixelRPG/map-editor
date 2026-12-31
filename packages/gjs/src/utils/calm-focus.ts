import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { SignalScope } from './signal-scope.ts'

/**
 * Keep the keyboard of `window` out of fields nobody touched.
 *
 * When the widget with the focus leaves the screen, GTK gives the focus to the
 * first thing beside it that takes it. Where that is a field it marks all the
 * words there: the next letter writes over them, and on a phone the keyboard
 * comes up. It happens wherever a page is drawn anew, by a press on "Undo" or
 * by an edit of a friend. So where GTK would take a field the page around that
 * field has the focus instead: Tab goes on from there, and no letter does
 * anything. Code that puts the focus somewhere itself, right after it drew
 * something anew, has the last word.
 */
export function keepOutOfFields(window: Gtk.Window): void {
  const signals = new SignalScope()
  let place: Gtk.Widget | null = null
  window.connect('notify::focus-widget', () => {
    signals.disconnectAll()
    const widget = window.get_focus()
    place = widget
    if (!widget) return
    // Read now: whoever is taken out no longer knows where.
    const around = parentsOf(widget)
    signals.connect(widget, 'unmap', () =>
      afterThis(() => {
        if (place === widget) rest(window, widget, around)
      }),
    )
    // `disposeLastFocus` may take it with its dialog, and GJS lets nobody touch it after that.
    signals.connect(widget, 'destroy', () => {
      signals.disconnectAll()
      place = null
    })
  })
}

/** Once the code that runs now is done, and before GTK draws, which is when it moves the focus. */
function afterThis(then: () => void): void {
  GLib.idle_add(GLib.PRIORITY_HIGH, () => {
    then()
    return GLib.SOURCE_REMOVE
  })
}

function rest(window: Gtk.Window, gone: Gtk.Widget, around: readonly Gtk.Widget[]): void {
  if (window.get_focus() !== gone || gone.get_mapped()) return
  const next = around.find((widget) => widget.get_mapped() && widget.get_root() === window)
  const field = next && firstToFocus(next)
  if (!field || !isField(field)) return
  const page = field.get_ancestor(Gtk.ScrolledWindow.$gtype)
  if (!page?.grab_focus()) window.set_focus(null)
}

function parentsOf(widget: Gtk.Widget): Gtk.Widget[] {
  const parents: Gtk.Widget[] = []
  for (let at = widget.get_parent(); at; at = at.get_parent()) parents.push(at)
  return parents
}

/** What takes the focus when it is given to `widget`, as GTK looks for it. */
function firstToFocus(widget: Gtk.Widget): Gtk.Widget | null {
  if (!widget.get_mapped() || !widget.get_sensitive() || !widget.get_can_focus()) return null
  if (isField(widget)) return widget
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) {
    const found = firstToFocus(child)
    if (found) return found
  }
  return widget.get_focusable() ? widget : null
}

const isField = (widget: Gtk.Widget): boolean => widget instanceof Gtk.Text || widget instanceof Gtk.TextView
