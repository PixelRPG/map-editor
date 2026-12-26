import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { usesFinger } from '../../utils/input-kind.ts'
import { findAmong } from '../../utils/find-words.ts'

/** A longer list gets a search field: scrolling past this many is slower than typing. */
export const SEARCHABLE_FROM = 12
/** A touch target: every button of a chooser and of its row is at least this big. */
export const TARGET_PX = 48

/** One choice of a dialog, and all the words it is found by. */
export interface SearchableRow {
  readonly row: Adw.ActionRow
  readonly text: string
}

/** Choices under one heading, which goes when none of them is left. */
export interface SearchableGroup {
  readonly widget: Adw.PreferencesGroup
  readonly rows: readonly SearchableRow[]
  /** It holds a row that is no choice ("New scene…"), so it stays. */
  readonly stays?: boolean
}

/** Something that is not among the choices: what it is called, and the sentence that says where it is. */
export interface Elsewhere {
  readonly name: string
  readonly way: string
}

/** A search field; `leave` ends the search or closes the dialog it is in. */
export function searchField(leave: () => void): Gtk.SearchEntry {
  const entry = new Gtk.SearchEntry({
    placeholderText: _('Search'),
    heightRequest: TARGET_PX,
    hexpand: true,
    searchDelay: 0,
  })
  entry.update_property([Gtk.AccessibleProperty.LABEL], [_('Search')])
  // The field takes Escape for itself: once to empty it, then to leave as from anywhere else.
  signalsOf(entry).connect(entry, 'stop-search', () => {
    if (entry.get_text()) entry.set_text('')
    else leave()
  })
  // Where the word is, the keyboard is. The cross in the field takes it away, and the next word would go
  // nowhere. A dialog hands on what is typed elsewhere, and Enter would still go to what had the focus.
  signalsOf(entry).connect(entry, 'changed', () => {
    const focus = entry.get_root()?.get_focus()
    if (!entry.get_mapped() || focus === entry || focus?.is_ancestor(entry)) return
    entry.grab_focus()
    // Without this it is all marked, and the next letter replaces the first.
    entry.set_position(-1)
  })
  return entry
}

/** The page for a word no picture is called by, with `examples` of words that find one. */
export function nothingFound(examples: readonly string[]): Adw.StatusPage {
  // Translators: %s is a list of words, like "Tree, House, Water".
  const hint = _('Not every picture has a name. You can look for: %s')
  return new Adw.StatusPage({
    iconName: 'system-search-symbolic',
    title: _('Nothing found'),
    // Markup, and a ground brush may be called "Gravel & Sand".
    description: GLib.markup_escape_text(
      hint.replace('%s', () => examples.join(', ')),
      -1,
    ),
  })
}

/**
 * Search the rows of one or more lists by their texts, see {@link findAmong}.
 * What it returns shows the rows that fit a word, the best first, and hands
 * them out in that order. A word that is in `others` is no slip for one of the rows.
 */
export function searchRows<R extends Gtk.ListBoxRow>(
  rows: readonly { readonly row: R; readonly text: string }[],
  others: readonly string[] = [],
): (typed: string) => R[] {
  const find = findAmong([...rows.map(({ text }) => text), ...others])
  const lists = new Set(rows.map(({ row }) => row.get_parent()).filter((list) => list instanceof Gtk.ListBox))
  // A row that is no choice ("New scene…") stays at the end.
  const place = new Map<Gtk.ListBoxRow, number>()
  const placeOf = (row: Gtk.ListBoxRow) => place.get(row) ?? rows.length
  rows.forEach(({ row }, i) => void place.set(row, i))
  for (const list of lists) list.set_sort_func((a, b) => placeOf(a) - placeOf(b))

  return (typed) => {
    const hits = find(typed).flatMap((i) => rows[i]?.row ?? [])
    const found = new Set(hits)
    hits.forEach((row, i) => void place.set(row, i))
    for (const { row } of rows) {
      row.set_visible(found.has(row))
      if (!found.has(row)) place.set(row, rows.length)
    }
    for (const list of lists) list.invalidate_sort()
    return hits
  }
}

/**
 * Put a search field above the choices of `dialog`, once there are enough of
 * them. Whoever has a keyboard types at once, and Enter takes the first hit;
 * for a finger the focus starts on the list, because a focused field raises the
 * phone's keyboard over it. Words are found from their start, as with the
 * pictures: "end" is not in "friend". See {@link searchRows} for their order;
 * a heading goes with its best one. Where nothing fits but something `elsewhere`
 * is called so, the way there is said. Answers what the focus starts on; a page
 * that is pushed later has to put it there itself.
 */
export function addSearch(
  dialog: Adw.Dialog,
  view: Adw.ToolbarView,
  page: Adw.PreferencesPage,
  groups: readonly SearchableGroup[],
  opener: Gtk.Widget,
  elsewhere: readonly Elsewhere[] = [],
): Gtk.Widget | null {
  const rows = groups.flatMap((group) => group.rows)
  if (rows.length < SEARCHABLE_FROM) return null
  const nothing = new Adw.PreferencesGroup({ description: _('Nothing found'), visible: false })
  page.add(nothing)

  const entry = searchField(() => dialog.close())
  const names = elsewhere.map(({ name }) => name)
  const find = searchRows(rows, names)
  const findElsewhere = findAmong(names)
  let hits = rows.map(({ row }) => row)
  let shown = groups
  const firstChoices = groups.findIndex((group) => group.rows.length > 0)
  const rankOf = (group: SearchableGroup): number => {
    // What holds no choice stays before or after them, as it is without a word.
    if (group.rows.length === 0) return groups.indexOf(group) < firstChoices ? -1 : hits.length + 1
    const own = new Set(group.rows.map(({ row }) => row))
    const best = hits.findIndex((hit) => own.has(hit))
    return best < 0 ? hits.length : best
  }
  signalsOf(entry).connect(entry, 'search-changed', () => {
    const typed = entry.get_text().trim()
    hits = find(typed)
    for (const { widget, rows: held, stays } of groups) {
      widget.set_visible(stays === true || held.some(({ row }) => row.get_visible()))
    }
    nothing.set_visible(hits.length === 0)
    if (hits.length === 0) nothing.set_description(elsewhere[findElsewhere(typed)[0]]?.way ?? _('Nothing found'))
    const order = typed ? groups.toSorted((a, b) => rankOf(a) - rankOf(b)) : groups
    if (order.some((group, i) => group !== shown[i])) {
      for (const { widget } of shown) page.remove(widget)
      page.remove(nothing)
      for (const { widget } of order) page.add(widget)
      page.add(nothing)
      shown = order
    }
  })
  signalsOf(entry).connect(entry, 'activate', () => {
    const first = hits.find((row) => row.get_sensitive())
    if (entry.get_text().trim()) first?.activate()
  })
  view.add_top_bar(new Adw.Clamp({ child: entry, marginStart: 12, marginEnd: 12, marginBottom: 6 }))
  const start = usesFinger(opener) ? rows[0].row : entry
  dialog.set_focus(start)
  return start
}
