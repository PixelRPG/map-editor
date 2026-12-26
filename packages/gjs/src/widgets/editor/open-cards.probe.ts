/** Helpers for probes that read what is in a card; loaded lazily with them. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

function each(widget: Gtk.Widget, act: (widget: Gtk.Widget) => void): void {
  act(widget)
  for (let child = widget.get_first_child(); child; child = child.get_next_sibling()) each(child, act)
}

/** Open every closed card in `widget` once and close it again: its fields are only there from then on. */
export function lookIntoCards<T extends Gtk.Widget>(widget: T): T {
  each(widget, (card) => {
    if (!(card instanceof Adw.ExpanderRow) || card.expanded) return
    card.set_expanded(true)
    card.set_expanded(false)
  })
  return widget
}

/** Open the menu of every "⋯" in `widget` once and close it again. It has to be on screen. */
export function lookIntoMenus<T extends Gtk.Widget>(widget: T): T {
  each(widget, (button) => {
    if (!(button instanceof Gtk.MenuButton) || button.menuModel) return
    button.popup()
    button.popdown()
  })
  return widget
}

/** Open the card that `row` is in, for good: the keyboard only gets into an open one. */
export function openCardOf<T extends Gtk.Widget>(row: T | null): T | null {
  ;(row?.get_ancestor(Adw.ExpanderRow.$gtype) as Adw.ExpanderRow | null | undefined)?.set_expanded(true)
  return row
}
