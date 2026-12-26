import Adw from '@girs/adw-1'
import GLib from '@girs/glib-2.0'
import Gtk from '@girs/gtk-4.0'
import { gettext as _ } from 'gettext'

import { signalsOf } from '../../utils/discard.ts'
import { usesFinger } from '../../utils/input-kind.ts'
import { hasWord } from './picture-picker.model.ts'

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
  /** It holds a row that is no choice ("New routine…"), so it stays. */
  readonly stays?: boolean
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
 * Put a search field above the choices of `dialog`, once there are enough of
 * them. Whoever has a keyboard types at once, and Enter takes the first hit;
 * for a finger the focus starts on the list, because a focused field raises the
 * phone's keyboard over it. Words are found from their start, as with the
 * pictures: "end" is not in "friend". Answers what the focus starts on; a page
 * that is pushed later has to put it there itself.
 */
export function addSearch(
  dialog: Adw.Dialog,
  view: Adw.ToolbarView,
  page: Adw.PreferencesPage,
  groups: readonly SearchableGroup[],
  opener: Gtk.Widget,
): Gtk.Widget | null {
  const rows = groups.flatMap((group) => group.rows)
  if (rows.length < SEARCHABLE_FROM) return null
  const nothing = new Adw.PreferencesGroup({ description: _('Nothing found'), visible: false })
  page.add(nothing)

  const entry = searchField(() => dialog.close())
  const hits = () => rows.filter(({ row }) => row.get_visible())
  entry.connect('search-changed', () => {
    const typed = entry.get_text().trim()
    for (const { row, text } of rows) row.set_visible(!typed || hasWord(text, typed))
    for (const { widget, rows: held, stays } of groups) {
      widget.set_visible(stays === true || held.some(({ row }) => row.get_visible()))
    }
    nothing.set_visible(hits().length === 0)
  })
  entry.connect('activate', () => {
    const first = hits().find(({ row }) => row.get_sensitive())
    if (first && entry.get_text().trim()) first.row.activate()
  })
  view.add_top_bar(new Adw.Clamp({ child: entry, marginStart: 12, marginEnd: 12, marginBottom: 6 }))
  const start = usesFinger(opener) ? rows[0].row : entry
  dialog.set_focus(start)
  return start
}
