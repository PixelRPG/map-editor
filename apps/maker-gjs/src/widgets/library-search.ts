import Gtk from '@girs/gtk-4.0'
import { type CardGallery, findAmong, SEARCHABLE_FROM, searchField, signalsOf } from '@pixelrpg/gjs'

/** What the search knows of one entry. */
interface SearchedEntry {
  readonly id: string
  readonly name: string
  /** What finds it below everything that is called so: where a door leads. Asked anew, as it changes on the maps. */
  readonly also?: () => string
}

/** What is under one heading of a page of the Library, which goes when none of it is left. */
export interface FoundGroup {
  readonly widget: Gtk.Widget
  readonly entries: readonly SearchedEntry[]
  /** Whether it says itself that there is nothing in it; else it goes. */
  readonly saysEmpty?: boolean
  /** Show these of them, in this order. */
  show(ids: readonly string[]): void
  /** Put the keyboard on `id`. */
  focus(id: string): void
}

/** One entry of a list, by its row. */
export interface NamedRow extends SearchedEntry {
  readonly row: Gtk.ListBoxRow
}

/** The rows of `list`, which are in it already, under the heading of `widget`. */
export function groupOfRows(widget: Gtk.Widget, list: Gtk.ListBox, entries: readonly NamedRow[]): FoundGroup {
  const places = new Map<Gtk.ListBoxRow, number>()
  const placeOf = (row: Gtk.ListBoxRow) => places.get(row) ?? entries.length
  // Also where there are none: the list would keep the rows of before, by the order they had.
  list.set_sort_func(entries.length > 0 ? (a, b) => placeOf(a) - placeOf(b) : null)
  return {
    widget,
    entries,
    show(ids) {
      places.clear()
      for (const { id, row } of entries) {
        const place = ids.indexOf(id)
        row.set_visible(place >= 0)
        if (place >= 0) places.set(row, place)
      }
      list.invalidate_sort()
    },
    focus: (id) => void entries.find((entry) => entry.id === id)?.row.grab_focus(),
  }
}

/** The cards of a gallery under its heading. */
export function groupOfCards(widget: Gtk.Widget, gallery: CardGallery, entries: FoundGroup['entries']): FoundGroup {
  return {
    widget,
    entries,
    saysEmpty: true,
    show: (ids) => gallery.showOnly(ids),
    focus: (id) => gallery.focusCard(id),
  }
}

/** What a page does with the word of its search. */
export interface LibrarySearchActions {
  open(id: string): void
  /** After every change: the word, whether there is one, and whether it finds nothing. */
  shown(state: { readonly typed: string; readonly isTyped: boolean; readonly isNothing: boolean }): void
}

/** The search above a page of the Library: there from as many entries on as in every other list. */
export class LibrarySearch {
  readonly entry: Gtk.SearchEntry = searchField(() => this._focusFirst())
  private _groups: readonly FoundGroup[] = []
  private _find: (typed: string) => number[] = () => []
  private _admits: (id: string) => boolean = () => true
  /** What is shown, the best first. */
  private _hits: readonly string[] = []
  private _listed: readonly string[] = []

  constructor(private readonly _actions: LibrarySearchActions) {
    const signals = signalsOf(this.entry)
    signals.connect(this.entry, 'search-changed', () => this._filter())
    signals.connect(this.entry, 'activate', () => {
      if (this._typed && this._hits.length > 0) _actions.open(this._hits[0])
    })
  }

  /** The page was built anew. A word somebody typed goes on finding. */
  setGroups(groups: readonly FoundGroup[]): void {
    this._groups = groups
    const { _entries: entries } = this
    this._find = findAmong(entries.map(({ name }) => name))
    const isLong = entries.length >= SEARCHABLE_FROM
    if (!isLong) this.entry.set_text('')
    this.entry.set_visible(isLong)
    this._filter()
  }

  /** What else the page finds by the word is another now. */
  again(): void {
    this._filter()
  }

  /** Which entries are listed while nobody looks for one. A word finds all of them. */
  setAdmitted(admits: (id: string) => boolean): void {
    this._admits = admits
    this._filter()
  }

  /** `id` is to be seen, whatever was looked for. */
  reveal(id: string): void {
    if (this._hits.includes(id)) return
    this.entry.set_text('')
    this._filter()
  }

  /** What is shown, from top to bottom. */
  get listed(): readonly string[] {
    return this._listed
  }

  private get _typed(): string {
    return this.entry.get_text().trim()
  }

  private get _entries(): FoundGroup['entries'] {
    return this._groups.flatMap(({ entries }) => entries)
  }

  private _focusFirst(): void {
    const [first] = this._hits
    this._groups.find(({ entries }) => entries.some(({ id }) => id === first))?.focus(first)
  }

  private _filter(): void {
    const typed = this._typed
    const { _entries: entries } = this
    const found = this._find(typed).map((i) => entries[i].id)
    this._hits = typed ? [...new Set([...found, ...this._alsoFound(typed)])] : found.filter(this._admits)
    const ranks = new Map(this._hits.map((id, i) => [id, i]))
    const shown = this._groups.map((group) => {
      const own = new Set(group.entries.map(({ id }) => id))
      const ids = this._hits.filter((id) => own.has(id))
      group.show(ids)
      const isEmpty = group.entries.length === 0
      group.widget.set_visible(ids.length > 0 || (!typed && isEmpty && group.saysEmpty === true))
      return { widget: group.widget, rank: ranks.get(ids[0]) ?? entries.length, ids }
    })
    // A heading goes with its best one, as in every other search.
    const inOrder = typed ? shown.toSorted((a, b) => a.rank - b.rank) : shown
    this._putInOrder(inOrder.map(({ widget }) => widget))
    this._listed = inOrder.flatMap(({ ids }) => ids)
    this._actions.shown({ typed, isTyped: typed !== '', isNothing: entries.length > 0 && this._hits.length === 0 })
  }

  private _alsoFound(typed: string): string[] {
    const others = this._entries.flatMap(({ id, also }) => (also ? [{ id, text: also() }] : []))
    return findAmong(others.map(({ text }) => text))(typed).map((i) => others[i].id)
  }

  private _putInOrder(widgets: readonly Gtk.Widget[]): void {
    // The only list keeps its place among what else is on the page.
    if (widgets.length < 2) return
    let above: Gtk.Widget | null = null
    for (const widget of widgets) {
      const box = widget.get_parent()
      if (box instanceof Gtk.Box) box.reorder_child_after(widget, above)
      above = widget
    }
  }
}
