import type Gtk from '@girs/gtk-4.0'

/**
 * Add a card that is a button to a grid. GTK lays a cell around it that takes the
 * keys as well: two stops of Tab for one card, and Enter on the cell does nothing.
 */
export function appendCard(flow: Gtk.FlowBox, card: Gtk.Widget): void {
  flow.append(card)
  card.get_parent()?.set_focusable(false)
}
