import Adw from '@girs/adw-1'
import type GObject from '@girs/gobject-2.0'
import type Gtk from '@girs/gtk-4.0'

// libadwaita 1.8.0 to 1.10.0, and still its main branch at the end of 2026: when an `Adw.BreakpointBin` switches, it asks
// GObject to clear its `last_focus` once the widget with the focus is gone, but never sets that field, and so never takes
// the request back. If the widget outlives the bin, which the garbage collector decides, GObject writes into memory that is
// somebody else's by then: GTK crashes later, in its CSS code. Every `Adw.Dialog` and Adwaita window has such a bin inside,
// also without a breakpoint of its own. Disposing the widget while the bin lives ends the request. TODO.md says when this
// can go.

/** On a wrapper: it is known here already. An own property also makes GJS keep the wrapper as long as its object, and no longer. */
const KNOWN = Symbol('known to last-focus')

type Marked<T> = T & { [KNOWN]?: true }

/** Who had the focus when a bin around them switched. Weak: remembering keeps nothing alive. */
const had = new Set<WeakRef<Gtk.Widget>>()

/** Remember from now on who in `window` has the focus when a breakpoint switches. Before {@link disposeLastFocus}. */
export function rememberLastFocus(window: Gtk.Root | null): void {
  if (!window || isKnown(window)) return
  const root = window as Gtk.Window
  // The handlers here reach nothing by name: one that knew its window would keep it.
  root.connect('notify::focus-widget', watchBins)
  watchBins(root)
}

/**
 * Dispose what in `owner` had the focus when a breakpoint switched. For a dialog or a window that is off the screen and
 * never comes back, while it still holds its bins. What was moved out of its bin or out of `owner` stays as it is.
 */
export function disposeLastFocus(owner: Gtk.Widget): void {
  const gone: Gtk.Widget[] = []
  for (const ref of had) {
    const widget = ref.deref()
    if (widget && !widget.is_ancestor(owner)) continue
    had.delete(ref)
    if (widget?.get_ancestor(Adw.BreakpointBin.$gtype)?.is_ancestor(owner)) gone.push(widget)
  }
  // The innermost first: one that is disposed drops its children, and they would be in no bin any more.
  gone.sort((a, b) => depthOf(b) - depthOf(a)).forEach(disposeInPlace)
}

function depthOf(widget: Gtk.Widget): number {
  let depth = 0
  for (let parent = widget.get_parent(); parent; parent = parent.get_parent()) depth++
  return depth
}

function watchBins(window: Gtk.Window): void {
  let bin = window.get_focus()?.get_ancestor(Adw.BreakpointBin.$gtype)
  for (; bin; bin = bin.get_parent()?.get_ancestor(Adw.BreakpointBin.$gtype)) {
    if (!isKnown(bin)) (bin as Adw.BreakpointBin).connect('notify::current-breakpoint', rememberFocusIn)
  }
}

function rememberFocusIn(bin: Adw.BreakpointBin): void {
  const focus = bin.get_root()?.get_focus()
  if (focus?.is_ancestor(bin) && !isKnown(focus)) had.add(new WeakRef(focus))
}

/** GTK wants no parent around a widget it disposes, and the parent, say the field around its text, still counts on its child. */
function disposeInPlace(widget: Gtk.Widget): void {
  const parent = widget.get_parent()
  if (!parent) return
  const next = widget.get_next_sibling()
  // The last moment at which GJS still lets us touch it.
  widget.connect('destroy', () => widget.insert_before(parent, next))
  widget.unparent()
  widget.run_dispose()
}

/** Whether `object` came by before; from now on it did. */
function isKnown(object: Marked<GObject.Object>): boolean {
  if (object[KNOWN]) return true
  object[KNOWN] = true
  return false
}
