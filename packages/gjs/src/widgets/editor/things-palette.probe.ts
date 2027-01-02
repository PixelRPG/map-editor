/** The widget half of `things-palette.probe.spec.ts`, loaded lazily so the node test bundle never sees `gi://`. */

import Adw from '@girs/adw-1'
import Gtk from '@girs/gtk-4.0'

import { BrushPage } from './brush-page.ts'
import { SEARCHABLE_FROM } from './searchable-choices.ts'

/** The Things page with a sign and a house that look the same. */
export function thingsPage() {
  Adw.init()
  const page = new BrushPage()
  const { _chosen_name: name, _palette: palette } = page._things
  page.setObjectBrushes([
    { id: 'sign', name: 'Sign', paintable: null, color: 'brown' },
    { id: 'house', name: 'House', paintable: null, color: 'brown' },
  ])
  const flow = palette.get_first_child() as Gtk.FlowBox
  // The page listens to its palette while it is shown.
  const window = new Adw.Window({ content: page })
  window.present()
  return {
    page,
    says: () => name.label,
    isShown: () => name.visible,
    hover: (index: number) => flow.get_child_at_index(index)?.get_tooltip_text(),
    below: (index: number) => {
      const caption = flow.get_child_at_index(index)?.get_child()?.get_last_child()
      return caption instanceof Gtk.Label ? caption.label : null
    },
    /** The least width of one cell, which decides how many stand in a row. */
    cellWidth: () => flow.get_child_at_index(0)?.measure(Gtk.Orientation.HORIZONTAL, -1)[1] ?? 0,
    tap: (index: number) => palette.emit('tile-selected', index),
    close: () => window.destroy(),
  }
}

/** The Things page with as many things as get a search, and what a word leaves of them. */
export function manyThings() {
  Adw.init()
  const page = new BrushPage()
  const { _chosen_name: name, _palette: palette, _search_place: place, _not_found: nothing } = page._things
  const names = ['Welcome sign', 'Sign', 'Signal fire', 'Chest', 'Old door', 'Doormat']
  const brushes = Array.from({ length: SEARCHABLE_FROM }, (_, i) => ({
    id: `t${i}`,
    name: names[i] ?? `Bush ${i}`,
    color: 'brown',
  }))
  page.setObjectBrushes(brushes)
  // One types and taps on a page that is on show.
  page.mode = 'things'
  const picked: string[] = []
  page.connect('object-brush-selected', (_page, id) => picked.push(id))
  const window = new Adw.Window({ content: page })
  window.present()
  const field = place.get_child() as Gtk.SearchEntry
  const flow = palette.get_first_child() as Gtk.FlowBox
  const shown = () => {
    const all: string[] = []
    for (let at = 0; ; at++) {
      const child = flow.get_child_at_index(at)
      if (!child) return all
      all.push(child.get_tooltip_text() ?? '')
    }
  }
  return {
    page,
    brushes,
    picked,
    shown,
    type: (word: string) => {
      field.set_text(word)
      // GTK says it a moment later.
      field.emit('search-changed')
    },
    typed: () => field.get_text(),
    enter: () => field.emit('activate'),
    /** Whether the keyboard is in the grid, where the letters are tools again. */
    isInGrid: () => window.get_focus()?.is_ancestor(palette) ?? false,
    tap: (index: number) => palette.emit('tile-selected', index),
    hasSearch: () => place.visible,
    findsNothing: () => nothing.visible,
    says: () => name.label,
    marked: () => flow.get_selected_children().map((child) => child.get_tooltip_text()),
    close: () => window.destroy(),
  }
}
