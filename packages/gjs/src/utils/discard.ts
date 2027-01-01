import type Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import type Gtk from '@girs/gtk-4.0'
import { disposeLastFocus, rememberLastFocus } from './last-focus.ts'
import { SignalScope } from './signal-scope.ts'

const SCOPES = new WeakMap<Gtk.Widget, SignalScope>()

/**
 * The connections that end when `widget`, a row or card that is built anew
 * again and again, is thrown away with {@link discard}.
 *
 * GJS keeps a wrapper alive while GTK holds its object. So a handler on a child,
 * a controller or an action of the row that reaches the row (through `this`, or
 * through a variable any closure beside it uses) keeps both for ever. Handlers
 * on the row itself and callbacks named in a `.blp` do not. But a row in a dialog,
 * or in a card, is a child there: its own handlers count for that one.
 *
 * Moving such a handler into a function of its own is no way out: a bundler may write
 * a function that is used once back into the place that calls it.
 *
 * A `WeakMap` whose value reaches its own key keeps both as well: take the entry out in `onEnd`.
 *
 * So does a getter in an object literal (`{ get at() { return page.at } }`): where one is read, SpiderMonkey remembers
 * the function for the next time and holds it, and a literal makes a new one each time. Give a function (`at: () => page.at`)
 * or a plain property. A getter of a class is one function for all and keeps nothing.
 */
export function signalsOf(widget: Gtk.Widget): SignalScope {
  let scope = SCOPES.get(widget)
  if (!scope) {
    scope = new SignalScope()
    SCOPES.set(widget, scope)
  }
  return scope
}

/** What takes a row out of its list. Not every GTK container shares a type for it. */
interface Container<T> {
  remove(child: T): void
}

/**
 * Take `widget` out of `container` for good and end every {@link signalsOf} in
 * it. The handlers go last: a field that leaves the screen still stores its words.
 */
export function discard<T extends Gtk.Widget>(container: Container<T>, widget: T): void {
  container.remove(widget)
  endSignals(widget)
}

/**
 * End every {@link signalsOf} in `dialog` once it is closed. For a dialog that is made anew
 * each time: the window lets go of it, but a handler on one of its parts keeps it for ever.
 * What had the focus while the dialog changed its shape is disposed then (`last-focus.ts`).
 */
export function discardWhenClosed<T extends Adw.Dialog>(dialog: T): T {
  dialog.connect('map', () => rememberLastFocus(dialog.get_root()))
  dialog.connect('closed', () => discardOnceGone(dialog, () => disposeLastFocus(dialog)))
  return dialog
}

/** {@link discard} for what slides away and is taken out by GTK itself: a closed dialog, a page that was left. */
export function discardOnceGone(widget: Gtk.Widget, whenGone?: () => void): void {
  if (!widget.get_mapped()) {
    endSignals(widget)
    if (whenGone) soon(whenGone)
    return
  }
  // A field in it stores its words only when it leaves the screen.
  signalsOf(widget).connectUntil(widget, 'unmap', () => {
    // An `Adw.MultiLayoutView` is empty once it is out of its window, so what is in it is noted before.
    const all = allIn(widget)
    soon(() => {
      for (const one of all) SCOPES.get(one)?.disconnectAll()
      endSignals(widget)
      whenGone?.()
    })
    return true
  })
}

/** {@link discard} every child of `container`. */
export function discardChildren(container: Gtk.Widget & Container<Gtk.Widget>): void {
  let child = container.get_first_child()
  while (child) {
    const next = child.get_next_sibling()
    discard(container, child)
    child = next
  }
}

/**
 * Take every toggle out of `group`. libadwaita (1.10) never lets go of the child
 * of a toggle that is removed with it, and the pictures on it stay with it.
 */
export function discardToggles(group: Adw.ToggleGroup): void {
  for (let index = group.get_n_toggles() - 1; index >= 0; index--) group.get_toggle(index)?.set_child(null)
  group.remove_all()
}

function soon(run: () => void): void {
  GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
    run()
    return GLib.SOURCE_REMOVE
  })
}

function endSignals(widget: Gtk.Widget): void {
  for (const one of allIn(widget)) SCOPES.get(one)?.disconnectAll()
}

/** `widget` and all that is in it. */
function allIn(widget: Gtk.Widget): Gtk.Widget[] {
  const all = [widget]
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) all.push(...allIn(child))
  return all
}
