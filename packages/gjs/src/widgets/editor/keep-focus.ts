import Gtk from '@girs/gtk-4.0'

/**
 * Where the focus is inside `host`'s rows, as a call that puts it back after a
 * redraw: the row with the same key (or at the same place), the same widget in
 * it and the same cursor. An edit by a peer, or a name changed elsewhere, must
 * not take the focus from the person typing.
 */
export function rememberFocus(
  host: Gtk.Widget,
  rows: () => readonly Gtk.Widget[],
  keyOf: (row: Gtk.Widget) => string | undefined = () => undefined,
): () => void {
  const focus = host.get_root()?.get_focus() ?? null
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

  return () => {
    const now = rows()
    const same = key ? now.find((row) => keyOf(row) === key) : undefined
    let widget: Gtk.Widget | null = same ?? now[index] ?? null
    for (const at of steps) {
      let child: Gtk.Widget | null = widget?.get_first_child() ?? null
      for (let i = 0; i < at && child; i++) child = child.get_next_sibling()
      widget = child
    }
    if (!widget) return
    widget.grab_focus()
    if (cursor !== null && widget instanceof Gtk.Text) widget.set_position(cursor)
  }
}
