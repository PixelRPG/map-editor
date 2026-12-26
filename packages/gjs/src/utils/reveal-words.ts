import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'

import { fillNow } from './fill-once-open.ts'
import { scrollIntoView } from './scroll-into-view.ts'
import { whenShown } from './when-shown.ts'

const TRY_EVERY_MS = 50
/** A page that was opened a moment ago fills itself, and a dialog comes up. */
const TRIES = 40

function* childrenOf(widget: Gtk.Widget): Generator<Gtk.Widget> {
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) yield child
}

function textIn(widget: Gtk.Widget): string | null {
  if (widget instanceof Gtk.TextView) {
    const { buffer } = widget
    return buffer.get_text(buffer.get_start_iter(), buffer.get_end_iter(), true)
  }
  // The text of an entry comes before the entry itself would be asked: one of the two is enough.
  return widget instanceof Gtk.Text ? widget.get_text() : null
}

/** The field below `root` that says one of `words`, also in a row that is closed, but on no hidden page. */
function fieldWith(root: Gtk.Widget, words: ReadonlySet<string>, isInRow = false): Gtk.Widget | null {
  const text = textIn(root)?.trim()
  if (text && words.has(text)) return root
  const below = isInRow || root instanceof Adw.ExpanderRow
  fillNow(root)
  for (const child of childrenOf(root)) {
    if (!child.get_visible() || (!below && !child.get_mapped())) continue
    const found = fieldWith(child, words, below)
    if (found) return found
  }
  return null
}

/** The one nearest to the focus: two may say the same, and the card of the right one was opened just now. */
function nearestWith(root: Gtk.Widget, words: ReadonlySet<string>): Gtk.Widget | null {
  const focus = root.get_root()?.get_focus()
  for (let from = focus?.is_ancestor(root) ? focus : root; from; from = from.get_parent() ?? root) {
    const found = fieldWith(from, words, from.get_ancestor(Adw.ExpanderRow.$gtype) !== null)
    if (found || from === root) return found
  }
  return null
}

/** Open every row around `widget`. */
export function openRowsAround(widget: Gtk.Widget): void {
  for (let around = widget.get_parent(); around; around = around.get_parent()) {
    if (around instanceof Adw.ExpanderRow) around.set_expanded(true)
  }
}

/** The row or button below `root` that goes by the widget name `name`, but on no hidden page. */
function namedIn(root: Gtk.Widget, name: string): Gtk.Widget | null {
  if (root.name === name) return root
  for (const child of childrenOf(root)) {
    const found = child.get_visible() ? namedIn(child, name) : null
    if (found) return found
  }
  return null
}

/** Lead somebody to the row or button that goes by the widget name `name`, as {@link revealWords} does to a text. */
export function revealNamed(root: () => Gtk.Widget | null, name: string, isWanted: () => boolean = () => true): void {
  revealFound(root, (from) => namedIn(from, name), isWanted)
}

/** {@link revealNamed} for one row of a long list, which opens: a focus alone is easily missed among fifty like it. */
export function openNamed(root: () => Gtk.Widget | null, name: string, isWanted: () => boolean = () => true): void {
  const find = (from: Gtk.Widget) => {
    const row = namedIn(from, name)
    if (row instanceof Adw.ExpanderRow) row.set_expanded(true)
    return row
  }
  revealFound(root, find, isWanted)
}

/**
 * Lead somebody to the field that says one of `words`, a text in all its languages:
 * the rows around it open, it is in sight and has the focus, with the cursor behind
 * the last letter. `root` is asked again until the field is there, because its page
 * may only be opening. `isWanted` ends that once the person has gone on.
 */
export function revealWords(
  root: () => Gtk.Widget | null,
  words: readonly string[],
  isWanted: () => boolean = () => true,
): void {
  const wanted = new Set(words.map((text) => text.trim()).filter((text) => text !== ''))
  if (wanted.size > 0) revealFound(root, (from) => nearestWith(from, wanted), isWanted)
}

function revealFound(
  root: () => Gtk.Widget | null,
  find: (from: Gtk.Widget) => Gtk.Widget | null,
  isWanted: () => boolean,
): void {
  let tries = 0
  GLib.timeout_add(GLib.PRIORITY_DEFAULT_IDLE, TRY_EVERY_MS, () => {
    tries += 1
    if (!isWanted()) return GLib.SOURCE_REMOVE
    const from = root()
    const field = from?.get_mapped() ? find(from) : null
    if (!field) return tries < TRIES ? GLib.SOURCE_CONTINUE : GLib.SOURCE_REMOVE
    openRowsAround(field)
    whenShown(field, () => {
      if (field instanceof Gtk.Text) {
        field.grab_focus_without_selecting()
        field.set_position(-1)
      } else field.grab_focus()
      // Once the row has its height: it is only opening.
      scrollIntoView(() => field)
    })
    return GLib.SOURCE_REMOVE
  })
}
